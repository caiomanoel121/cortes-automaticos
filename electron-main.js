const ollamaStorage = require('./ollama-storage');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { app, BrowserWindow, clipboard, dialog, shell, ipcMain, safeStorage } = require('electron');
const {profileName} = require('./review-preferences');
const {writeAtomicJson} = require('./project-store');
const { createYoutubeBrowserSession } = require('./youtube-browser');

app.setPath('userData',path.join(app.getPath('appData'),'cortes-automaticos'));
app.setPath('sessionData',app.getPath('userData'));
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let mainWindow;
let localServer;
let youtubeBrowser;
let apiKeyFile = '';
let groqCaptionsKeyFile = '';
let deepgramCaptionsKeyFile = '';
let clipsaiTokenFile = '';
let storageSettingsFile = '';
let storageSettings = null;
let probingWhisperVulkan = false;
let startupWindow;
let updater;
let updateCheck;
let lastUpdateCheck = 0;
let preparingTools = false;
let updateState = {phase:'idle'};
const sessionToken = crypto.randomBytes(32).toString('hex');
globalThis.CORTES_SESSION_TOKEN = sessionToken;

function loadEncryptedApiKey() {
  if (!apiKeyFile || !safeStorage.isEncryptionAvailable()) return;
  try {
    const encrypted = fs.readFileSync(apiKeyFile);
    globalThis.CORTES_AI_API_KEY = safeStorage.decryptString(encrypted);
  } catch { globalThis.CORTES_AI_API_KEY = ''; }
}
function loadGroqCaptionsKey() {
  if (!safeStorage.isEncryptionAvailable()) return;
  try {
    globalThis.CORTES_GROQ_CAPTIONS_KEY = safeStorage.decryptString(fs.readFileSync(groqCaptionsKeyFile));
  } catch { globalThis.CORTES_GROQ_CAPTIONS_KEY = ''; }
}

function loadClipsAiToken() {
  if (!clipsaiTokenFile || !safeStorage.isEncryptionAvailable()) return;
  try { globalThis.CORTES_CLIPSAI_TOKEN = safeStorage.decryptString(fs.readFileSync(clipsaiTokenFile)); }
  catch { globalThis.CORTES_CLIPSAI_TOKEN = ''; }
}
function runHidden(executable, args, onStatus) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide:true, stdio:['ignore','pipe','pipe'], env:{ ...process.env, PIP_DISABLE_PIP_VERSION_CHECK:'1' } });
    let output='';
    const collect=stream=>stream.on('data',chunk=>{output=(output+chunk.toString()).slice(-12000);});
    collect(child.stdout); collect(child.stderr);
    if (onStatus) {
      const lines = require('node:readline').createInterface({input:child.stdout});
      lines.on('line',line => { if (line.trim()) onStatus(line.trim()); });
    }
    child.on('error',error=>reject(new Error(`Não consegui iniciar ${path.basename(executable)}: ${error.message}`)));
    child.on('close',code=>code===0?resolve():reject(new Error((output.trim().split(/\r?\n/).slice(-8).join(' ')||`Processo terminou com código ${code}`).slice(0,1600))));
  });
}
async function findInstalledPython312() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Python312', 'python.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Python312', 'python.exe')
  ];
  for (const key of [
    'HKCU\\Software\\Python\\PythonCore\\3.12\\InstallPath',
    'HKLM\\Software\\Python\\PythonCore\\3.12\\InstallPath',
    'HKLM\\Software\\WOW6432Node\\Python\\PythonCore\\3.12\\InstallPath'
  ]) {
    const output = await new Promise(resolve => execFile('reg.exe', ['query', key, '/ve'], { windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout || ''))));
    const valueLine = output.split(/\\r?\\n/).find(line => /REG_SZ/i.test(line));
    if (valueLine) {
      const directory = valueLine.replace(/^.*?REG_SZ\\s*/i, '').trim();
      if (directory) candidates.push(path.join(directory, 'python.exe'));
    }
  }
  return candidates.find(candidate => candidate && fs.existsSync(candidate)) || '';
}
async function installBundledPython(pythonRoot) {
  const pythonExe = path.join(pythonRoot, 'python.exe');
  if (fs.existsSync(pythonExe)) return pythonExe;
  const installed = await findInstalledPython312();
  if (installed) return installed;
  fs.mkdirSync(pythonRoot, { recursive: true });
  const installer = path.join(app.getPath('temp'), 'cortes-python-3.12.10-amd64.exe');
  try { fs.rmSync(installer, { force: true }); } catch {}
  const response = await fetch('https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe');
  if (!response.ok) throw new Error(`Download do Python falhou (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 5_000_000 || bytes.length > 80_000_000) throw new Error('O instalador do Python baixado parece incompleto ou inválido.');
  fs.writeFileSync(installer, bytes);
  const escaped = installer.replace(/'/g, "''");
  const verify = `$sig=Get-AuthenticodeSignature -LiteralPath '${escaped}'; if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Python Software Foundation'){ Write-Error 'Assinatura do Python inválida.'; exit 2 }`;
  try {
    await runHidden('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', verify]);
    await runHidden(installer, ['/quiet', 'InstallAllUsers=0', `TargetDir=${pythonRoot}`, 'Include_pip=1', 'Include_test=0', 'Include_launcher=0', 'PrependPath=0', 'Shortcuts=0', 'AssociateFiles=0']);
  } finally { try { fs.rmSync(installer, { force: true }); } catch {} }
  if (!fs.existsSync(pythonExe)) {
    const existingPython = await findInstalledPython312();
    if (existingPython) return existingPython;
    throw new Error(`O instalador terminou, mas não encontrei Python 3.12. O log do instalador está em %TEMP% (Python 3.12.10 (64-bit)_*.log). Verifique se o antivírus ou as permissões do Windows bloquearam a instalação.`);
  }
  return pythonExe;
}

ipcMain.handle('secure-ai:key-status', () => ({ configured: Boolean(globalThis.CORTES_AI_API_KEY), encryptionAvailable: safeStorage.isEncryptionAvailable() }));
ipcMain.handle('app:session-token', () => sessionToken);
ipcMain.handle('secure-ai:save-key', (_event, value) => {
  const key = String(value || '').trim();
  if (!key || key.length > 5000) throw new Error('Informe uma chave de API válida.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia segura do Windows não está disponível neste momento.');
  fs.mkdirSync(path.dirname(apiKeyFile), { recursive: true });
  fs.writeFileSync(apiKeyFile, safeStorage.encryptString(key));
  globalThis.CORTES_AI_API_KEY = key;
  return { configured: true };
});
ipcMain.handle('secure-ai:clear-key', () => {
  globalThis.CORTES_AI_API_KEY = '';
  if (apiKeyFile) { try { fs.rmSync(apiKeyFile, { force: true }); } catch {} }
  return { configured: false };
});
ipcMain.handle('secure-captions:groq-key-status', () => ({
  configured: Boolean(globalThis.CORTES_GROQ_CAPTIONS_KEY),
  encryptionAvailable: safeStorage.isEncryptionAvailable()
}));
ipcMain.handle('secure-captions:save-groq-key', (_event,value) => {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!/^[\x21-\x7e]{8,500}$/.test(key)) throw new Error('Cole uma chave de API da Groq válida.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia segura do Windows está indisponível.');
  fs.mkdirSync(path.dirname(groqCaptionsKeyFile),{recursive:true});
  fs.writeFileSync(groqCaptionsKeyFile,safeStorage.encryptString(key));
  globalThis.CORTES_GROQ_CAPTIONS_KEY = key;
  return {configured:true,encryptionAvailable:true};
});
ipcMain.handle('secure-captions:clear-groq-key', () => {
  fs.rmSync(groqCaptionsKeyFile,{force:true});
  globalThis.CORTES_GROQ_CAPTIONS_KEY = '';
  return {configured:false,encryptionAvailable:safeStorage.isEncryptionAvailable()};
});
ipcMain.handle('secure-captions:deepgram', (event,action,value) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Abra o Cortes Automáticos.');
  const encryptionAvailable = safeStorage.isEncryptionAvailable();
  if (action === 'save') {
    const key = typeof value === 'string' ? value.trim() : '';
    if (!/^[\x21-\x7e]{8,500}$/.test(key)) throw new Error('Cole uma chave da Deepgram válida.');
    if (!encryptionAvailable) throw new Error('A criptografia segura do Windows está indisponível.');
    fs.writeFileSync(deepgramCaptionsKeyFile,safeStorage.encryptString(key));
    globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY = key;
  } else if (action === 'clear') {
    fs.rmSync(deepgramCaptionsKeyFile,{force:true});
    globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY = '';
  }
  return {configured:Boolean(globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY),encryptionAvailable};
});
let setupStage = '';
let setupStep = 1;
let setupEngine = '';
function activateTalkNet(root) {
  delete process.env.CORTES_TALKNET_PYTHON;
  const folder = path.join(root, 'talknet-env');
  const python = path.join(folder, 'Scripts', 'python.exe');
  const assets = path.join(folder, 'talknet-assets');
  if (![python, path.join(folder, 'ready.json'), path.join(assets, 'talknet.model'),
    path.join(assets, 'yunet.onnx'), path.join(assets, 'model', 'talkNetModel.py')].every(file => fs.existsSync(file))) return false;
  process.env.CORTES_TALKNET_PYTHON = python;
  return true;
}
function activateEnvironment(root) {
  delete process.env.CORTES_CLIPSAI_PYTHON;
  const dirs = [path.join(root,'clipsai-env')];
  if (root === defaultStorageSettings().videoEnhancements.advancedAiDir) dirs.push(path.join(root,'clipsai'));
  for (const dir of dirs) {
    const exe = path.join(dir,'Scripts','python.exe');
    if (fs.existsSync(exe) && fs.existsSync(path.join(dir,'ready.json'))) {
      process.env.CORTES_CLIPSAI_PYTHON = exe;
      return true;
    }
  }
  return false;
}
ipcMain.handle('clipsai:token-status', () => ({
  configured: Boolean(globalThis.CORTES_CLIPSAI_TOKEN),
  encryptionAvailable: safeStorage.isEncryptionAvailable(),
  installed: setupEngine !== 'clipsai' && activateEnvironment(readStorageSettings().videoEnhancements.advancedAiDir),
  talkNetInstalled: setupEngine !== 'talknet' && activateTalkNet(readStorageSettings().videoEnhancements.advancedAiDir),
  stage: setupStage, step: setupStep, engine: setupEngine
}));
ipcMain.handle('clipsai:save-token',(_event,value)=>{const token=String(value||'').trim();if(!token||token.length>5000)throw new Error('Informe um token Hugging Face válido.');if(!safeStorage.isEncryptionAvailable())throw new Error('A criptografia segura do Windows não está disponível.');fs.mkdirSync(path.dirname(clipsaiTokenFile),{recursive:true});fs.writeFileSync(clipsaiTokenFile,safeStorage.encryptString(token));globalThis.CORTES_CLIPSAI_TOKEN=token;return {configured:true};});
ipcMain.handle('clipsai:clear-token',()=>{globalThis.CORTES_CLIPSAI_TOKEN='';if(clipsaiTokenFile)try{fs.rmSync(clipsaiTokenFile,{force:true});}catch{}return {configured:false};});
ipcMain.handle('clipsai:choose-python',async()=>{const result=await dialog.showOpenDialog(mainWindow,{title:'Selecionar Python 3.10 ou superior',properties:['openFile'],filters:[{name:'Python',extensions:['exe']}]});return result.canceled?null:result.filePaths[0];});
ipcMain.handle('clipsai:setup', async (_event, options = {}) => {
  if (setupStage) throw new Error(setupStage);
  setupStep = 1;
  setupEngine = options.engine === 'talknet' ? 'talknet' : 'clipsai';
  setupStage = 'Preparando o Python e o ambiente isolado…';
  try { return await setupAdvanced(options); }
  finally { setupStage = ''; setupEngine = ''; }
});
async function setupAdvanced(options) {
  if (localServer?.isBusy?.()) throw new Error('Aguarde o processamento atual terminar.');
  const saved = readStorageSettings();
  const enhancements = saved.videoEnhancements || {};
  const root = path.resolve(String(options.installDir || enhancements.advancedAiDir || path.join(app.getPath('userData'), 'advanced-ai')));
  if (!path.isAbsolute(root) || root.length > 500) throw new Error('Escolha uma pasta válida para as dependências.');
  fs.mkdirSync(root, { recursive: true });
  const pythonRoot = path.join(root, 'python-runtime');
  const talkNet = setupEngine === 'talknet';
  const envDir = path.join(root, talkNet ? 'talknet-env' : 'clipsai-env');
  const autoPython = options.autoPython === true;
  saved.videoEnhancements = { ...enhancements, advancedAiDir: root, autoPython };
  fs.mkdirSync(path.dirname(storageSettingsFile), { recursive: true });
  fs.writeFileSync(storageSettingsFile, JSON.stringify(saved, null, 2), 'utf8');
  storageSettings = saved;
  let basePython = String(options.pythonPath || '').trim();
  if (autoPython) basePython = await installBundledPython(pythonRoot);
  if (!path.isAbsolute(basePython) || !fs.existsSync(basePython) || path.basename(basePython).toLowerCase() !== 'python.exe') {
    throw new Error('Selecione python.exe ou marque a instalação automática do Python.');
  }
  const venvPython = path.join(envDir, 'Scripts', 'python.exe');
  if (!fs.existsSync(venvPython)) await runHidden(basePython, ['-m', 'venv', envDir]);
  fs.rmSync(path.join(envDir,'ready.json'), {force:true});
  setupStep = 2;
  setupStage = 'Atualizando o pip…';
  await runHidden(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
  setupStep = 3;
  if (talkNet) {
    setupStage = 'Instalando PyTorch para CPU e as dependências do TalkNet…';
    await runHidden(venvPython, ['-m', 'pip', 'install', '--index-url', 'https://download.pytorch.org/whl/cpu', 'torch>=2.8,<3']);
    await runHidden(venvPython, ['-m', 'pip', 'install', 'opencv-python-headless==4.12.0.88', 'python_speech_features==0.6', 'scipy>=1.12,<2']);
  } else {
    setupStage = 'Instalando Stable-ts, ClipsAI, WhisperX e PyTorch. O download pode levar vários minutos…';
    await runHidden(venvPython, ['-m', 'pip', 'install', 'clipsai', 'whisperx','stable-ts==2.19.1']);
  }
  if (!talkNet && process.platform === 'win32') {
    setupStage = 'Preparando a biblioteca de arquivos do Windows (libmagic)…';
    const runtime = path.join(envDir, 'magic-runtime');
    await runHidden(venvPython, ['-m','pip','install','--only-binary=:all:','--no-deps','--upgrade','--target',runtime,'python-magic-standalone==0.4.29']);
    // Keep the bundled native library separate from ClipsAI's python-magic package.
    fs.writeFileSync(path.join(envDir,'Lib','site-packages','cortes_magic.pth'),
      "import os, sys; sys.path.insert(0, os.path.join(sys.prefix, 'magic-runtime'))\n", 'utf8');
  }
  setupStep = 4;
  setupStage = 'Conferindo os componentes instalados…';
  if (talkNet) {
    setupStage = 'Baixando os modelos públicos e testando o TalkNet…';
    await runHidden(venvPython, ['-B', path.join(process.env.CORTES_TOOLS_DIR, 'talknet_reframe.py'), '--setup']);
  } else {
    await runHidden(venvPython, ['-c', 'import magic, whisperx, torch; from clipsai import Transcriber, resize, AudioVideoFile, MediaEditor']);
  }
  const latest = readStorageSettings();
  const next = {...latest,videoEnhancements:{...latest.videoEnhancements,pythonPath:basePython,advancedAiDir:root,autoPython}};
  writeAtomicJson(storageSettingsFile,next);
  storageSettings = next;
  fs.writeFileSync(path.join(envDir, 'ready.json'), JSON.stringify({ ready: true, installedAt: new Date().toISOString() }));
  activateEnvironment(root);
  activateTalkNet(root);
  return { installed: true, pythonPath: basePython, installDir: root };
}

function pilotRoot(){
  return app.isPackaged ? path.join(path.dirname(path.dirname(process.execPath)),'Cortes Automáticos - Dados') : app.getPath('userData');
}
function defaultStorageSettings() {
  return {
    ...ollamaStorage.defaults(app.getPath('home'),process.env.LOCALAPPDATA || path.join(app.getPath('home'),'AppData','Local'),
      app.isPackaged ? path.dirname(process.execPath) : null),
    videosDir:path.join(app.getPath('videos'),'Cortes Automáticos'),
    trashOriginal: false,
    aiPerformance: { profile: 'light', cpuThreads: 0, gpuMode: 'auto', gpuLayers: 20, contextTokens: 8192, adaptiveContext: true, twoPassRanking: false },
    videoEnhancements: { learnFromCuts:false, learnFromSubtitleExports:false, semanticMemory:false, useTrainedRanker:true, memoryProfile:'Geral', diverse:false, whisperVulkan:false, vulkanDir:'', sceneSnap: false, trimPauses: false, wordCaptions: true, recognitionCleanup:true, preciseCaptions:false, preciseScope:'selected', downloadResolution:0, transcriptionModel:'auto', speechAsked:1, framing: 'center', speakerReframe:false, speakerEngine:'talknet', pythonPath:'', advancedAiDir:path.join(app.getPath('userData'),'advanced-ai'), autoPython:true }
  };
}
function readStorageSettings() {
  if (storageSettings) return storageSettings;
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(storageSettingsFile, 'utf8')); } catch {}
  const defaults = defaultStorageSettings();
  for (const key of ['ollamaInstallDir','aiModelsDir','videosDir']) {
    if (!ollamaStorage.validFolder(saved[key])) delete saved[key];
  }
  if (!ollamaStorage.validFolder(saved.videoEnhancements?.advancedAiDir) && saved.videoEnhancements) {
    delete saved.videoEnhancements.advancedAiDir;
  }

  storageSettings = { ...defaults, ...saved, trashOriginal:saved.trashOriginal === true, aiPerformance: { ...defaults.aiPerformance, ...(saved.aiPerformance || {}) }, videoEnhancements: { ...defaults.videoEnhancements, ...(saved.videoEnhancements || {}) } };
  const {transcriptionChoice} = require('./subtitle-tools');
  // Até a 0.13 a precisa era o padrão de todos. A troca para a escolha pelo PC acontece uma vez.
  const oldSpeech = saved.videoEnhancements?.transcriptionModel;
  storageSettings.videoEnhancements.transcriptionModel = transcriptionChoice(oldSpeech === 'large-v3' && !saved.videoEnhancements.speechAsked ? 'auto' : oldSpeech);
  storageSettings.videoEnhancements.speechAsked = 1;
  // Sem o tempo de cada palavra, a IA recebia blocos de até 29 segundos e errava o começo e o fim dos cortes.
  storageSettings.videoEnhancements.wordCaptions = true;
  storageSettings.videoEnhancements.preciseCaptions = false;
  if (saved.videoEnhancements?.speakerReframe === true && !saved.videoEnhancements.speakerEngine) {
    storageSettings.videoEnhancements.speakerEngine = 'clipsai';
  }
  // The new engine tests the GPU and returns to the CPU by itself when it fails.
  if (!saved.engineVersion) {
    storageSettings.engineVersion = 6;
    const vulkanDir = path.join(process.resourcesPath,'tools','whisper-vulkan','1.9.5');
    if (storageSettings.aiPerformance.gpuMode !== 'cpu' && !storageSettings.videoEnhancements.whisperVulkan &&
        fs.existsSync(path.join(vulkanDir,'ggml-vulkan.dll'))) {
      Object.assign(storageSettings.videoEnhancements,{whisperVulkan:true,vulkanDir});
    }
  }
  return storageSettings;
}
function runFile(exe, args) {
  return new Promise((resolve, reject) => execFile(exe, args, { windowsHide: true }, error => error ? reject(error) : resolve()));
}
ipcMain.handle('video:choose-queue-files',async event => {
  if (event.sender !== mainWindow?.webContents || !localServer) return [];
  const result = await dialog.showOpenDialog(mainWindow,{title:'Escolher vídeos para a fila',
    properties:['openFile','multiSelections'],filters:[{name:'Vídeos',extensions:localServer.localVideoExtensions}]});
  return result.canceled ? [] : result.filePaths;
});
ipcMain.handle('studio:narration',(event,id,bytes)=>{
  if(!localServer||event.sender!==mainWindow?.webContents||event.senderFrame!==event.sender.mainFrame||!(bytes instanceof Uint8Array))return null;
  return localServer.saveNarration(id,bytes);
});
ipcMain.handle('studio:track',async(event,id)=>{
  if(!localServer||event.sender!==mainWindow?.webContents||event.senderFrame!==event.sender.mainFrame)return null;
  const choice=await dialog.showOpenDialog(mainWindow,{title:'Adicionar vídeo ou áudio',properties:['openFile'],filters:[{name:'Mídia',extensions:require('./studio-model').extensions}]});
  return choice.canceled?null:localServer.chooseTrack(id,choice.filePaths[0]);
});
ipcMain.handle('video:choose-file', async event => {
  if (event.sender !== mainWindow?.webContents || !localServer) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Escolher vídeo do PC',
    properties: ['openFile'],
    filters: [{name:'Vídeos', extensions:localServer.localVideoExtensions}]
  });
  return result.canceled ? null : localServer.selectLocalVideo(result.filePaths[0]);
});
ipcMain.handle('youtube:session', async (event, action) => {
  if (!localServer || event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return null;
  const status = async () => ({...localServer.youtubeSessionStatus(), ...await youtubeBrowser.status()});
  if (action === 'status') return status();
  if (action === 'forget') { localServer.forgetYoutubeSession(); return status(); }
  if (action === 'open-browser') {
    const browser = await youtubeBrowser.open();
    return {...localServer.youtubeSessionStatus(), ...browser, opened:true};
  }
  if (action !== 'import') return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar cookies da sua sessão do YouTube',
    properties: ['openFile'],
    filters: [{name:'Arquivo de cookies', extensions:['txt']}]
  });
  if (result.canceled) return null;
  await localServer.importYoutubeSession(result.filePaths[0]);
  return status();
});
ipcMain.handle('storage:get', () => {
  const settings = readStorageSettings();
  const linked = settings.modelsFollowInstall ?? settings.aiModelsDir === defaultStorageSettings().aiModelsDir;
  return {...settings,modelsFollowInstall:linked};
});
ipcMain.handle('report:save',async event=>{
  if(!localServer||event.sender!==mainWindow?.webContents||event.senderFrame!==event.sender.mainFrame)return false;
  const day=new Date().toLocaleDateString('sv');
  const choice=await dialog.showSaveDialog(mainWindow,{title:'Salvar relatório',defaultPath:path.join(app.getPath('desktop'),'relatorio-cortes-'+day+'.json'),filters:[{name:'Relatório',extensions:['json']}]});
  if(choice.canceled||!choice.filePath)return false;
  fs.writeFileSync(choice.filePath,await localServer.report('full'),'utf8');
  shell.showItemInFolder(choice.filePath);
  return true;
});
ipcMain.handle('report:github',async event=>{
  if(!localServer||event.sender!==mainWindow?.webContents||event.senderFrame!==event.sender.mainFrame)return;
  await shell.openExternal(await localServer.report('github'));
});
ipcMain.handle('storage:trash-original', (event,enabled) => {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame || typeof enabled !== 'boolean') {
    throw new Error('Abra as opções do Cortes Automáticos para alterar a Lixeira.');
  }
  const next = {...readStorageSettings(),trashOriginal:enabled};
  writeAtomicJson(storageSettingsFile,next);
  storageSettings = next;
  process.env.CORTES_TRASH_ORIGINAL = enabled ? '1' : '0';
  return enabled;
});
ipcMain.handle('storage:browse', async (_event, currentPath) => {
  let defaultPath = typeof currentPath === 'string' && path.isAbsolute(currentPath) ? currentPath : app.getPath('home');
  while (!fs.existsSync(defaultPath) && path.dirname(defaultPath) !== defaultPath) defaultPath = path.dirname(defaultPath);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Escolher pasta',
    defaultPath,
    properties: ['openDirectory', 'createDirectory']
  });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('storage:save', async (event, value) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Abra as configurações do Cortes Automáticos.');
  if (localServer?.isBusy?.()) throw new Error('Espere o processamento atual terminar antes de alterar as pastas.');
  const before = readStorageSettings();
  const next = {...before};
  for (const key of ['ollamaInstallDir', 'aiModelsDir', 'videosDir']) {
    const candidate = String(value?.[key] || '').trim();
    if (!ollamaStorage.validFolder(candidate) || candidate.length > 500) throw new Error('Escolha uma pasta válida para cada local.');
    next[key] = path.resolve(candidate);
  }

  next.modelsFollowInstall = value.modelsFollowInstall === true;
  localServer.setStoragePaths(next,()=>writeAtomicJson(storageSettingsFile,next));
  storageSettings = next;
  const ollamaRestartRequired = next.aiModelsDir !== before.aiModelsDir;
  return {...next,ollamaRestartRequired,modelsRegistered:true,videosDirChanged:next.videosDir !== before.videosDir};
});
ipcMain.handle('ai-performance:get', () => readStorageSettings().aiPerformance);
ipcMain.handle('video-enhancements:get', () => readStorageSettings().videoEnhancements);
ipcMain.handle('video-enhancements:subtitle-learning', (event, enabled) => {
  if (event.sender !== mainWindow?.webContents || typeof enabled !== 'boolean') {
    throw new Error('Abra a revisão no Cortes Automáticos para mudar essa opção.');
  }
  const saved = readStorageSettings();
  const next = {...saved,videoEnhancements:{...saved.videoEnhancements,learnFromSubtitleExports:enabled}};
  writeAtomicJson(storageSettingsFile,next);
  storageSettings = next;
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify(next.videoEnhancements);
  return next.videoEnhancements.learnFromSubtitleExports;
});
ipcMain.handle('whisper-vulkan:enable', async () => {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('O Whisper Vulkan incluído é para Windows x64.');
  }
  if (probingWhisperVulkan) throw new Error('O teste da GPU já está em andamento.');
  if (!localServer || setupStage || localServer.isBusy()) {
    throw new Error('Aguarde o processamento ou a instalação em andamento terminar.');
  }
  const vulkanDir = path.join(process.env.CORTES_TOOLS_DIR, 'whisper-vulkan', '1.9.5');
  probingWhisperVulkan = true;
  try {
    if (app.isPackaged && !fs.existsSync(path.join(vulkanDir,'whisper-cli.exe'))) {
      await runToolsSetup('setup-whisper-vulkan.ps1',process.env.CORTES_TOOLS_DIR);
    }
    await localServer.probeWhisperVulkan(vulkanDir);
    if (setupStage || localServer.isBusy()) {
      throw new Error('A GPU passou no teste. Aguarde o processamento atual e clique novamente para ativá-la.');
    }
    const saved = readStorageSettings();
    const next = { ...saved, videoEnhancements: { ...saved.videoEnhancements, whisperVulkan: true, vulkanDir } };
    const temporary = storageSettingsFile + '.vulkan-tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2), 'utf8');
      fs.renameSync(temporary, storageSettingsFile);
    } finally {
      try { fs.rmSync(temporary, { force: true }); } catch {}
    }
    storageSettings = next;
    process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify(next.videoEnhancements);
    return next.videoEnhancements;
  } finally {
    probingWhisperVulkan = false;
  }
});
ipcMain.handle('video-enhancements:save', (_event, value) => {
  if (probingWhisperVulkan || setupStage || localServer?.isBusy?.()) throw new Error('Aguarde o processamento ou o teste terminar antes de mudar estas opções.');
  const framing = ['left','center','right'].includes(value?.framing) ? value.framing : '';
  if (!framing) throw new Error('Escolha uma posição de enquadramento.');
  const pythonPath=String(value?.pythonPath||'').trim();
  const advancedAiDir=String(value?.advancedAiDir||path.join(app.getPath('userData'),'advanced-ai')).trim();
  if(pythonPath&&(!path.isAbsolute(pythonPath)||pythonPath.length>500))throw new Error('O caminho do Python deve ser absoluto.');
  if(process.env.CORTES_PILOT)require('./model-reuse').check({aiModelsDir:advancedAiDir,ollamaInstallDir:advancedAiDir,videosDir:advancedAiDir});
  if(!path.isAbsolute(advancedAiDir)||advancedAiDir.length>500)throw new Error('Escolha uma pasta válida para Python e dependências.');
  const vulkanDir = String(value?.vulkanDir || '').trim();
  if (vulkanDir && (!path.isAbsolute(vulkanDir) || vulkanDir.length > 500)) throw new Error('Escolha uma pasta válida para o Whisper Vulkan.');
  if (value?.whisperVulkan && (!vulkanDir || !fs.existsSync(path.join(vulkanDir,'whisper-cli.exe')) ||
      !fs.existsSync(path.join(vulkanDir,'ggml-vulkan.dll')))) {
    throw new Error('Selecione a pasta que contém whisper-cli.exe e ggml-vulkan.dll.');
  }
  const saved = readStorageSettings();
  saved.videoEnhancements = { ...saved.videoEnhancements, learnFromCuts:value?.learnFromCuts === true,semanticMemory:value?.semanticMemory === true,useTrainedRanker:value?.useTrainedRanker !== false,memoryProfile:profileName(value?.memoryProfile), diverse:value?.diverse === true, whisperVulkan:value?.whisperVulkan === true,vulkanDir, sceneSnap: value?.sceneSnap === true, trimPauses: value?.trimPauses === true, wordCaptions: true,recognitionCleanup:value?.recognitionCleanup !== false, preciseCaptions:value?.preciseCaptions===true,preciseScope:value?.preciseScope === 'full' ? 'full' : 'selected',downloadResolution:[720,1080,1440].includes(Number(value?.downloadResolution)) ? Number(value.downloadResolution) : 0, transcriptionModel:require('./subtitle-tools').transcriptionChoice(value?.transcriptionModel), framing, speakerReframe:value?.speakerReframe===true, speakerEngine:value?.speakerEngine==='clipsai'?'clipsai':'talknet', pythonPath, advancedAiDir:path.resolve(advancedAiDir), autoPython:value?.autoPython!==false };
  fs.writeFileSync(storageSettingsFile, JSON.stringify(saved, null, 2), 'utf8');
  storageSettings = saved;
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify(saved.videoEnhancements);
  activateEnvironment(saved.videoEnhancements.advancedAiDir);
  activateTalkNet(saved.videoEnhancements.advancedAiDir);
  return saved.videoEnhancements;
});
ipcMain.handle('ai-performance:save', (_event, value) => {
  if (localServer?.isBusy?.()) throw new Error('Espere o processamento atual terminar antes de alterar o uso de hardware.');
  const profile = ['fast','custom'].includes(value?.profile)?value.profile:'light';
  const cpuThreads = Number(value?.cpuThreads);
  const contextTokens = Number(value?.contextTokens);
  const gpuMode = ['auto', 'cpu', 'manual'].includes(value?.gpuMode) ? value.gpuMode : '';
  const gpuLayers = Number(value?.gpuLayers);
  if (!Number.isInteger(cpuThreads) || cpuThreads < 0 || cpuThreads > 128) throw new Error('Threads da CPU: use 0 para automático ou um valor entre 1 e 128.');
  if (!gpuMode) throw new Error('Escolha o modo de uso da GPU.');
  if (gpuMode === 'manual' && (!Number.isInteger(gpuLayers) || gpuLayers < 1 || gpuLayers > 256)) throw new Error('Camadas de GPU: escolha um número entre 1 e 256.');
  if (![2048, 4096, 8192, 16384, 32768].includes(contextTokens)) throw new Error('Escolha um contexto de memória válido.');
  const encoder=['amf','nvenc','qsv','cpu'].includes(value?.encoder)?value.encoder:'auto';
  const priority=value?.priority==='low'?'low':'normal';
  const concurrency=Number(value?.concurrency??1),memoryLimitPercent=Number(value?.memoryLimitPercent??92);
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4)throw Error('Escolha entre 1 e 4 operações.');
  if(!Number.isInteger(memoryLimitPercent)||memoryLimitPercent<50||memoryLimitPercent>95)throw Error('Escolha um limite de 50 a 95% de RAM.');
  const device=Number.isInteger(value?.device)&&value.device>=0&&value.device<16?value.device:-1;
  const aiPerformance = {profile,device,concurrency,memoryLimitPercent,encoder,priority,cpuThreads,gpuMode,gpuLayers:gpuMode === 'manual' ? gpuLayers : 0,contextTokens,adaptiveContext:value?.adaptiveContext !== false,twoPassRanking:value?.twoPassRanking === true};
  const next = {...readStorageSettings(),aiPerformance};
  writeAtomicJson(storageSettingsFile,next);
  storageSettings = next;
  process.env.CORTES_AI_PERFORMANCE = JSON.stringify(aiPerformance);
  return aiPerformance;
});

const uploadPages = new Map([
  ['youtube', 'https://www.youtube.com/upload'],
  ['instagram', 'https://www.instagram.com/'],
  ['tiktok', 'https://www.tiktok.com/tiktokstudio/upload'],
]);

ipcMain.handle('clips:open-upload', async (event, platform, projectId, name) => {
  const uploadPage = uploadPages.get(platform);
  if (event.sender !== mainWindow?.webContents || !uploadPage) throw new Error('Plataforma de publicação inválida.');
  const file = localServer?.getReviewClipPath(projectId, name);
  if (!file) throw new Error('O arquivo do corte selecionado não está mais disponível.');
  shell.showItemInFolder(file);
  await shell.openExternal(uploadPage);
});

// Windows keeps old pictures of the .exe, so the taskbar gets the icon from its own file.
const APP_ID = 'br.cortesautomaticos.app';
const APP_ICON = app.isPackaged ? path.join(process.resourcesPath,'logo-c-fatiado.ico') : path.join(__dirname,'build','icon.ico');
if (process.platform === 'win32') app.setAppUserModelId('br.cortesautomaticos.app');
function useOwnTaskbarIcon(window) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  require('./taskbar-icon').refreshPinned({shell,exe:process.execPath,icon:APP_ICON,appId:APP_ID,
    folder:path.join(app.getPath('appData'),'Microsoft','Internet Explorer','Quick Launch','User Pinned','TaskBar')});
  window.setAppDetails({appId:APP_ID,appIconPath:APP_ICON,appIconIndex:0,
    relaunchCommand:'"'+path.join(path.dirname(process.execPath),'Iniciar.exe')+'"',relaunchDisplayName:'Cortes Automáticos'});
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    icon:APP_ICON,
    width: 1180,
    height: 820,
    minWidth: 780,
    minHeight: 640,
    backgroundColor: '#f5f7f5',
    title: 'Cortes Automáticos · '+app.getVersion(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  useOwnTaskbarIcon(mainWindow);
  // Só o microfone, e só para a tela do app: a câmera nunca é liberada.
  mainWindow.webContents.session.setPermissionRequestHandler((contents,permission,callback,details)=>{
    if(permission!=='media')return callback(true);
    callback(contents===mainWindow?.webContents && details.isMainFrame && details.mediaTypes?.length===1 && details.mediaTypes[0]==='audio');
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}/`)) event.preventDefault();
  });
  mainWindow.on('page-title-updated',event=>event.preventDefault());
  const bootMark=process.env.CORTES_BOOT_MARK;
  if(bootMark && require('./engine-path').sameFolder(path.dirname(bootMark),app.getPath('temp')) && /^cortes-[0-9a-f]{32}[.]ready$/.test(path.basename(bootMark))){
    mainWindow.webContents.once('did-finish-load',async()=>{
      try {
        const ok=await mainWindow.webContents.executeJavaScript("Boolean(window.pilotUI && window.cortesEditor && document.getElementById('create-form'))");
        if(!ok)throw Error('Interface indisponível');
        fs.writeFileSync(bootMark,'ok',{flag:'wx'});
        if(process.env.CORTES_BOOT_STATE==='reparado')dialog.showMessageBox(mainWindow,{message:'A instalação foi reparada e abriu normalmente.'});
      } catch {app.exit(31)}
    });
    mainWindow.webContents.once('did-fail-load',(_e,_code,_desc,_url,main)=>{if(main)app.exit(32);});
  }
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  startupWindow?.destroy();
  startupWindow = null;
  mainWindow.on('focus',() => {
    if (Date.now()-lastUpdateCheck >= 10*60*1000) checkAppUpdates();
  });
  const origin = 'http://127.0.0.1:' + port;
  const contents = mainWindow.webContents;
  const browserSession = contents.session;
  const trackDownload = (event, item, downloadContents) => {
    if (downloadContents !== contents) return;
    const url = new URL(item.getURL());
    const projectId = url.searchParams.get('saveProject');
    if (url.origin !== origin || !projectId || !url.pathname.startsWith('/exportados/')) return;
    let name;
    try { name = decodeURIComponent(url.pathname.slice('/exportados/'.length)); }
    catch { event.preventDefault(); return; }
    const finish = localServer.beginClipDownload(projectId, name);
    if (!finish) {
      event.preventDefault();
      contents.send('clips:save-result', { projectId, name, state: 'unavailable' });
      return;
    }
    item.once('done', (_event, state) => {
      finish(state === 'completed');
      if (!contents.isDestroyed()) contents.send('clips:save-result', { projectId, name, state });
    });
  };
  browserSession.on('will-download', trackDownload);
  contents.once('destroyed', () => browserSession.removeListener('will-download', trackDownload));
  mainWindow.on('closed', () => { mainWindow = null; });
}

function runToolsSetup(script,directory,onStatus) {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  return runHidden(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
    path.join(process.resourcesPath,script),'-ToolsDirectory',directory],onStatus);
}

async function appToolsDirectory() {
  if (!app.isPackaged) return path.join(__dirname,'tools');
  const supplied = path.join(process.resourcesPath,'tools');
  if (fs.existsSync(path.join(supplied,'ffmpeg.exe'))) return supplied;
  const directory = path.join(pilotRoot(),'componentes');
  const ready =
    ['ffmpeg.exe','ffprobe.exe','ffplay.exe','yt-dlp.exe','node.exe'].every(file => fs.existsSync(path.join(directory,file))) &&
    ['whisper/whisper-cli.exe','whisper/Release/whisper-cli.exe'].some(file => fs.existsSync(path.join(directory,file)));
  if (!ready) {
    startupWindow = new BrowserWindow({icon:APP_ICON,width:520,height:200,resizable:false,closable:false,autoHideMenuBar:true,
      title:'Cortes Automáticos',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
    useOwnTaskbarIcon(startupWindow);
    const html = '<!doctype html><meta charset="utf-8"><style>body{font:16px Segoe UI,sans-serif;background:#181722;color:#f0edf9;margin:26px}h1{font-size:21px}progress{width:100%}</style><h1>Preparando o Cortes Automáticos</h1><progress aria-label="Instalando dependências"></progress><p id="step">Baixando os componentes do primeiro uso…</p>';
    await startupWindow.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    preparingTools = true;
    try {
      for (;;) {
        try {
          await runToolsSetup('setup.ps1',directory,line => {
            startupWindow?.webContents.executeJavaScript('document.getElementById("step").textContent='+JSON.stringify(line)).catch(() => {});
          });
          break;
        } catch (error) {
          const {response} = await dialog.showMessageBox(startupWindow,{
            type:'error',title:'Cortes Automáticos',message:'O download de um componente foi interrompido.',
            detail:error.message,buttons:['Tentar novamente','Fechar'],defaultId:0,cancelId:1
          });
          if (response !== 0) { app.quit(); return null; }
        }
      }
    } finally { preparingTools = false; }
  }
  for (const file of fs.readdirSync(supplied).filter(name => name.endsWith('.py'))) {
    fs.copyFileSync(path.join(supplied,file),path.join(directory,file));
  }
  return directory;
}

function updateBusy() {
  return !localServer || Boolean(localServer.isUpdatingUnsafe() || setupStage || probingWhisperVulkan || preparingTools);
}
let updated=false;
function updateReceipt(){return path.join(app.getPath('userData'),'update-receipt.json');}
function updateStatus() {
  return {...updateState,currentVersion:app.getVersion(),busy:updateBusy(),updated};
}

function reportUpdate(phase,details = {}) {
  updateState = {phase,...details};
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:update-status',updateStatus());
}

function checkAppUpdates() {
  if (!updater || ['ready','installing','download'].includes(updateState.phase)) return Promise.resolve(updateStatus());
  if (updateCheck) return updateCheck;
  lastUpdateCheck = Date.now();
  updateCheck = Promise.resolve().then(() => updater.checkForUpdates())
    .catch(error => {
      console.warn('Atualização do app:',error.message);
      reportUpdate('error');
    }).then(updateStatus)
    .finally(() => { updateCheck = undefined; });
  return updateCheck;
}

ipcMain.handle('app:update', async (event,action) => {
  if (event.sender !== mainWindow?.webContents) throw new Error('Abra o Cortes Automáticos.');
  if (action === 'install' && updater && updateState.phase==='ready') {
    if (updateBusy()) return updateStatus();
    if (localServer.hasPendingOriginal?.()) await localServer.finishReview();
    if (updateBusy() || updateState.phase!=='ready') return updateStatus();
    reportUpdate('installing',{version:updateState.version});
    try { updater.quitAndInstall(true,true); }
    catch { reportUpdate('error'); }
    return updateStatus();
  }
  return action === 'check' ? checkAppUpdates() : updateStatus();
});

function startAppUpdates() {
  if (updater) return;
  if (!app.isPackaged) { reportUpdate('unavailable'); return; }
  try {
    const receipt=JSON.parse(fs.readFileSync(updateReceipt(),'utf8'));
    updated=receipt.version===app.getVersion();
    if(updated) fs.unlinkSync(updateReceipt());
  } catch(error){ if(error.code!=='ENOENT') console.warn('Confirmação da atualização:',error.message); }
  const electronUpdater = require('electron-updater');
  if (fs.existsSync(path.join(process.resourcesPath,'app-update.yml'))) {
    updater = electronUpdater.autoUpdater;
  } else {
    const fallback = path.join(app.getPath('userData'),'update-feed.json');
    try {
      writeAtomicJson(fallback,{provider:'github',owner:'caiomanoel121',repo:'cortes-automaticos',
        updaterCacheDirName:'cortes-automaticos-updater'});
      updater = new electronUpdater.NsisUpdater();
      updater.updateConfigPath = fallback;
    } catch (error) {
      console.warn('Atualização do app:',error.message);
      reportUpdate('error');
      return;
    }
  }
  // The Windows app can outlive the console that started it.
  updater.logger = null;
  updater.disableWebInstaller = true;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update',() => reportUpdate('checking'));
  updater.on('update-not-available',() => reportUpdate('current'));
  updater.on('update-available',({version}) => reportUpdate('download',{version,percent:0}));
  updater.on('download-progress',({percent}) => reportUpdate('download',{version:updateState.version,percent:Math.round(percent)}));
  updater.on('update-downloaded',({version}) => {
    try { writeAtomicJson(updateReceipt(),{version}); }
    catch(error){ console.warn('Registro da atualização:',error.message); }
    reportUpdate('ready',{version});
  });
  updater.on('error',() => reportUpdate('error'));
  setTimeout(checkAppUpdates,2500).unref();
  setInterval(checkAppUpdates,30*60*1000).unref();
}

app.whenReady().then(async () => {
  const dataRoot = path.join(app.getPath('userData'), 'workspace');
  storageSettingsFile = path.join(app.getPath('userData'), 'storage-settings.json');
  apiKeyFile = path.join(app.getPath('userData'), 'ai-api-key.bin');
  clipsaiTokenFile = path.join(app.getPath('userData'), 'clipsai-token.bin');
  groqCaptionsKeyFile = path.join(app.getPath('userData'), 'groq-captions-key.bin');
  deepgramCaptionsKeyFile = path.join(app.getPath('userData'),'deepgram-captions-key.bin');
  if (safeStorage.isEncryptionAvailable()) {
    try { globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY = safeStorage.decryptString(fs.readFileSync(deepgramCaptionsKeyFile)); } catch {}
  }
  loadGroqCaptionsKey();
  loadEncryptedApiKey();
  loadClipsAiToken();
  const paths = readStorageSettings();
  process.env.CORTES_VIDEOS_DIR = paths.videosDir;
  process.env.CORTES_TRASH_ORIGINAL = paths.trashOriginal ? '1' : '0';
  process.env.OLLAMA_MODELS = paths.aiModelsDir;
  process.env.OLLAMA_INSTALL_DIR = paths.ollamaInstallDir;
  process.env.CORTES_AI_PERFORMANCE = JSON.stringify(paths.aiPerformance);
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify(paths.videoEnhancements);
  const advancedAiDir=paths.videoEnhancements.advancedAiDir||path.join(app.getPath('userData'),'advanced-ai');
  activateEnvironment(advancedAiDir);
  activateTalkNet(advancedAiDir);
  process.env.CORTES_APP_DATA = dataRoot;
  const support=require('./support-log');
  ipcMain.handle('support:logs',()=>shell.openPath(support.folder()));
  try{support.folder()}catch{}
  app.on('render-process-gone',()=>support.log('renderer'));
  process.on('uncaughtExceptionMonitor',error=>support.log('main',error));
  delete process.env.CORTES_PILOT;
  startAppUpdates();
  const bundledTools=await appToolsDirectory();
  if(!bundledTools)return;
  const toolsDirectory=await require('./maintenance').resolveTools(app,bundledTools);
  process.env.CORTES_TOOLS_DIR = toolsDirectory;
  process.env.CORTES_PORT = '0';
  process.env.CORTES_EMBEDDED = '1';
  process.env.CORTES_LAB = '1';
  localServer = require(path.join(app.getAppPath(), 'server.js'));
  youtubeBrowser = createYoutubeBrowserSession(app.getPath('userData'));
  localServer.readYoutubeBrowserSession = youtubeBrowser.read;
  localServer.trashItem = file => shell.trashItem(file);
  localServer.once('listening', () => {
    createWindow(localServer.address().port);
    require('./maintenance').register({ipcMain,app,mainWindow,toolsDirectory,bundledTools,dialog,paths:readStorageSettings,dataRoot});
    try {
      const diagnostics = require('./diagnostics.cjs');
      diagnostics.start(localServer);
      diagnostics.watch(localServer);
    } catch (error) { support.log('main',error); }
  });
  localServer.once('error', async error => {
    if(process.env.CORTES_BOOT_MARK)return app.exit(33);
    await dialog.showMessageBox({ type: 'error', title: 'Cortes Automáticos', message: `Não consegui iniciar o app local.\n${error.message}` });
    app.quit();
  });
}).catch(async error => {
  console.error('Falha ao iniciar o Cortes Automáticos:',error);
  if(process.env.CORTES_BOOT_MARK)return app.exit(34);
  await dialog.showMessageBox({type:'error',title:'Cortes Automáticos',
    message:'Não foi possível preparar os componentes. Abra o app novamente para tentar de novo.',
    detail:error.message});
  app.quit();
});

function showMainWindow() {
  if (!mainWindow) {
    if (startupWindow && !startupWindow.isDestroyed()) startupWindow.focus();
    if (localServer?.listening) createWindow(localServer.address().port);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
app.on('activate',showMainWindow);
app.on('second-instance',showMainWindow);

let finishingReviewOnQuit = false;
app.on('before-quit', event => {
  if (updater) updater.autoInstallOnAppQuit = !updateBusy();
  if (!finishingReviewOnQuit && localServer?.hasPendingOriginal()) {
    event.preventDefault();
    finishingReviewOnQuit = true;
    localServer.finishReview().catch(() => {}).finally(() => app.quit());
    return;
  }
  if (localServer) require('./diagnostics.cjs').interrupt();
  localServer?.stopOllama?.();
  if (localServer?.listening) localServer.close();
});

