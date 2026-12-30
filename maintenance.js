'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const MiB = 1024 ** 2;
const projectId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

async function inspect(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function cacheUsage(dataRoot, budget = Infinity) {
  const root = path.join(dataRoot, 'miniaturas');
  const files = [];
  let bytes = 0, removed = 0, skipped = 0;
  for (const dir of [dataRoot, root]) {
    const info = await inspect(dir);
    if (!info) return { bytes, removed, skipped };
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Pasta de miniaturas inválida ou redirecionada.');
  }
  for (const id of await fs.readdir(root)) {
    if (!projectId.test(id)) continue;
    const directory = path.join(root, id);
    if (!(await inspect(directory))?.isDirectory()) continue;
    for (const name of await fs.readdir(directory)) {
      if (!/^[a-f0-9]{64}\.jpg$/.test(name)) continue;
      const file = path.join(directory, name);
      const stat = await inspect(file);
      if (!stat?.isFile() || stat.nlink !== 1) continue;
      bytes += stat.size;
      files.push({ file, stat });
    }
  }
  if (bytes > budget) {
    files.sort((a,b) => a.stat.mtimeMs - b.stat.mtimeMs);
    for (const { file, stat } of files) {
      if (bytes <= budget) break;
      try {
        const current = await inspect(file);
        if (current) {
          if (!current.isFile() || current.nlink !== 1 || current.ino !== stat.ino ||
              current.mtimeMs !== stat.mtimeMs || current.size !== stat.size ||
              !(await inspect(path.dirname(file)))?.isDirectory() ||
              !(await inspect(root))?.isDirectory() || !(await inspect(dataRoot))?.isDirectory()) {
            skipped++;
            continue;
          }
          await fs.unlink(file);
          removed += stat.size;
        }
        bytes -= stat.size;
      } catch { skipped++; }
    }
  }
  return { bytes, removed, skipped };
}

async function folder(label, directory) {
  try {
    if (!(await fs.stat(directory)).isDirectory()) throw new Error();
    await fs.access(directory, fs.constants.R_OK | fs.constants.W_OK);
    const disk = await fs.statfs(directory);
    return { label, directory, free: disk.bavail * disk.bsize };
  } catch { return { label, directory, free: null }; }
}

function validLimit(value) {
  return value === null || (Number.isInteger(value) && value >= 1 && value <= 10240);
}

const {readFileSync} = require('node:fs');
// The package lists its own tools. The fixed list only serves a run from the source folder.
function readManifest(resources) {
  try { return JSON.parse(readFileSync(path.join(resources,'tools-manifest.json'),'utf8')); }
  catch { return require('./tool-manifest'); }
}
const manifest = readManifest(process.resourcesPath || '');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');

async function auditTools(root, expected = manifest) {
  const failures = [];
  for (const [name, digest] of Object.entries(expected)) {
    try {
      let file = root;
      for (const part of name.split('/')) {
        if (!(await inspect(file))?.isDirectory()) throw new Error();
        file = path.join(file, part);
      }
      if (!(await inspect(file))?.isFile()) throw new Error();
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(file)) hash.update(chunk);
      if (hash.digest('hex') !== digest) failures.push(name);
    } catch { failures.push(name); }
  }
  return failures;
}

const toolsConfig = app => path.join(app.getPath('userData'), 'tools-location.json');
async function selectedTools(app, bundled) {
  try {
    const { directory } = JSON.parse(await fs.readFile(toolsConfig(app), 'utf8'));
    if (path.isAbsolute(directory) && /^Cortes-Tools-[a-z0-9]+$/i.test(path.basename(directory))) return directory;
  } catch { /* Default on first use or unreadable preference. */ }
  return bundled;
}

async function resolveTools(app, bundled, expected = manifest) {
  const selected = await selectedTools(app, bundled);
  if (selected !== bundled && !(await auditTools(selected, expected)).length) return selected;
  return bundled;
}

async function installTools(app, bundled, parent, expected = manifest) {
  const invalid = await auditTools(bundled, expected);
  if (invalid.length) throw new Error('Reinstale o pacote do Cortes. Arquivos inválidos na origem: ' + invalid.join(', '));
  let directory = bundled;
  if (parent) {
    for (const base of [bundled, await selectedTools(app, bundled)]) {
      const relative = path.relative(base, parent);
      if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)))
        throw new Error('Escolha uma pasta fora dos componentes atuais.');
    }
    directory = await fs.mkdtemp(path.join(parent, 'Cortes-Tools-'));
  }
  const config = toolsConfig(app);
  const temp = config + '.' + randomUUID();
  try {
    if (parent) {
      for (const name of Object.keys(expected)) {
        const target = path.join(directory, name);
        await fs.mkdir(path.dirname(target), {recursive:true});
        await fs.copyFile(path.join(bundled, name), target, fs.constants.COPYFILE_EXCL);
      }
      if ((await auditTools(directory, expected)).length) throw new Error('Falha ao verificar a cópia dos componentes.');
    }
    await fs.writeFile(temp, JSON.stringify({directory}), {flag:'wx'});
    await fs.rename(temp, config);
  } catch (error) {
    await fs.unlink(temp).catch(() => {});
    if (parent) await fs.rm(directory, {recursive:true, force:true}).catch(() => {});
    throw error;
  }
}

function register({ ipcMain, app, mainWindow, toolsDirectory, paths, dataRoot, dialog, bundledTools = toolsDirectory }) {
  const config = path.join(app.getPath('userData'), 'thumbnail-budget.json');
  async function readLimit() {
    try {
      const value = JSON.parse(await fs.readFile(config, 'utf8')).limit;
      if (validLimit(value)) return value;
    } catch (error) { if (error.code === 'ENOENT') return null; }
    throw new Error('Não foi possível ler o limite. Salve o limite novamente.');
  }
  async function execute(action, options) {
    let limit;
    if (action === 'save') {
      limit = options?.limit;
      if (!validLimit(limit)) throw new Error('Use um valor entre 1 e 10240 MiB.');
      const temp = config + '.' + randomUUID();
      await fs.writeFile(temp, JSON.stringify({ limit }), { flag: 'wx' });
      await fs.rename(temp, config);
    } else {
      limit = await readLimit();
    }
    if (action === 'startup' && limit === null) return;
    const budget = action === 'clear' ? 0 : !['startup','save'].includes(action) || limit === null ? Infinity : limit * MiB;
    const usage = await cacheUsage(dataRoot, budget);
    if (action === 'startup') return;
    const settings = typeof paths === 'function' ? paths() : paths;
    const folders = await Promise.all([
      folder('Dados', dataRoot), folder('Vídeos e cortes', settings.videosDir),
      folder('Modelos', settings.aiModelsDir)
    ]);
    let canceled = false;
    if (action === 'repair') {
      const selection = await dialog.showOpenDialog(mainWindow, {
        title:'Escolha onde criar a nova pasta de componentes do Cortes',
        properties:['openDirectory', 'createDirectory']
      });
      canceled = selection.canceled || !selection.filePaths.length;
      if (!canceled) await installTools(app, bundledTools, selection.filePaths[0]);
    }
    if (action === 'restore') await installTools(app, bundledTools, null);
    const selected = await selectedTools(app, bundledTools);
    const missing = await auditTools(toolsDirectory);
    const invalidSelection = selected !== toolsDirectory && (await auditTools(selected)).length > 0;
    const cpus = os.cpus();
    return { ...usage, limit, folders, missing, selected, canceled, invalidSelection, toolsDirectory, version: app.getVersion(),
      cpu: cpus[0]?.model || os.arch(), threads: cpus.length, memory: os.totalmem(), available: os.freemem() };
  }
  let queue = execute('startup').catch(error => console.warn('Miniaturas:', error.message));
  ipcMain.handle('app:maintenance', async (event, action, options) => {
    if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame ||
        !['check','clear','save','repair','restore'].includes(action)) throw new Error('Solicitação de manutenção inválida.');
    const next = queue.then(() => execute(action, options));
    queue = next.catch(() => {});
    return next;
  });
}
module.exports = { readManifest, register, cacheUsage, resolveTools, installTools, auditTools };

