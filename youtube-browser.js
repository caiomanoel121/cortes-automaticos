const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const exec = promisify(execFile);
const YOUTUBE = 'https://www.youtube.com/';
const BROWSERS = [
  {id:'edge', name:'Microsoft Edge', registry:/^MSEdge/i, file:'Microsoft/Edge/Application/msedge.exe'},
  {id:'chrome', name:'Google Chrome', registry:/^ChromeHTML/i, file:'Google/Chrome/Application/chrome.exe'},
  {id:'brave', name:'Brave', registry:/^BraveHTML/i, file:'BraveSoftware/Brave-Browser/Application/brave.exe'},
  {id:'vivaldi', name:'Vivaldi', registry:/^Vivaldi/i, file:'Vivaldi/Application/vivaldi.exe'},
  {id:'firefox', name:'Firefox', registry:/^Firefox/i, file:'Mozilla Firefox/firefox.exe'}
];

async function defaultBrowserId() {
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  const key = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice';
  try {
    const {stdout} = await exec(reg, ['query', key, '/v', 'ProgId'], {windowsHide:true, timeout:2500});
    const registered = /ProgId\s+REG_SZ\s+(\S+)/i.exec(stdout)?.[1] || '';
    return BROWSERS.find(browser => browser.registry.test(registered))?.id;
  } catch { return undefined; }
}

function installedBrowsers() {
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
  if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
  return BROWSERS.flatMap(browser => {
    const executable = roots.filter(Boolean).map(root => path.join(root, browser.file))
      .find(file => fs.statSync(file, {throwIfNoEntry:false})?.isFile());
    return executable ? [{...browser, executable}] : [];
  });
}

function privateBrowserPipe(child) {
  const writer = child.stdio[3], reader = child.stdio[4];
  let sequence = 0, buffer = '', closed = false;
  const pending = new Map();
  const end = () => {
    closed = true;
    for (const handle of pending.values()) {
      clearTimeout(handle.timer);
      handle.reject(new Error('A sessão do navegador fechou. Feche a janela de login e tente de novo.'));
    }
    pending.clear();
  };
  writer.on('error', end);
  reader.on('error', end);
  reader.on('end', end);
  child.once('error', end);
  child.once('exit', end);
  reader.setEncoding('utf8').on('data', chunk => {
    if (closed) return;
    buffer += chunk;
    if (buffer.length > 2_000_000) { end(); return; }
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const raw of parts) {
      if (!raw) continue;
      let message;
      try { message = JSON.parse(raw); } catch { end(); return; }
      const request = pending.get(message.id);
      if (!request) continue;
      clearTimeout(request.timer);
      pending.delete(message.id);
      if (message.error) request.reject(new Error('O navegador não aceitou verificar a sessão do YouTube.'));
      else request.resolve(message.result);
    }
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (closed) return reject(new Error('A sessão do navegador fechou. Tente abrir o login novamente.'));
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('O navegador demorou para responder. Feche a janela de login e tente de novo.'));
    }, 8000);
    pending.set(id, {timer, resolve, reject});
    writer.write(JSON.stringify({id, method, params, sessionId}) + '\0');
  });
}

function loginCookies(cookies) {
  const rows = [], names = new Set();
  for (const cookie of cookies || []) {
    const {domain, path:cookiePath, name, value} = cookie;
    if (!/^\.?(?:www\.)?youtube\.com$/i.test(domain) || cookie.partitionKey || !name || !value || !cookiePath?.startsWith('/')) continue;
    const fields = [domain, cookiePath, name, value];
    if (fields.some(field => /[\x00-\x1f\x7f]/.test(field))) continue;
    const expires = cookie.session || cookie.expires <= 0 ? '' : Math.floor(cookie.expires);
    if (expires && expires <= Date.now() / 1000) continue;
    names.add(name);
    rows.push([
      (cookie.httpOnly ? '#HttpOnly_' : '') + domain,
      domain.startsWith('.') ? 'TRUE' : 'FALSE',
      cookiePath,
      cookie.secure ? 'TRUE' : 'FALSE',
      expires,
      name,
      value
    ].join('\t'));
  }
  if (!names.has('LOGIN_INFO') || !['SAPISID','__Secure-1PAPISID','__Secure-3PAPISID'].some(name => names.has(name))) {
    throw new Error('Entre no YouTube na janela que o app abriu. Feche essa janela depois de entrar e tente novamente.');
  }
  return ['# Netscape HTTP Cookie File', ...rows, ''].join('\r\n');
}

async function readChromiumSession(browser, profile) {
  const child = spawn(browser.executable, [
    '--headless', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--remote-debugging-pipe', 'about:blank'
  ], {windowsHide:true, stdio:['ignore','ignore','ignore','pipe','pipe']});
  const send = privateBrowserPipe(child);
  try {
    const {targetInfos} = await send('Target.getTargets');
    const blank = targetInfos.find(target => target.type === 'page' && target.url === 'about:blank');
    const targetId = blank?.targetId || (await send('Target.createTarget', {url:'about:blank'})).targetId;
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten:true});
    const {cookies} = await send('Network.getCookies', {urls:[YOUTUBE]}, sessionId);
    return {cookies:loginCookies(cookies)};
  } finally {
    const closing = send('Browser.close').catch(() => {});
    await Promise.race([closing, delay(1200)]);
    if (child.exitCode === null && child.signalCode === null) {
      await delay(300);
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  }
}

function createYoutubeBrowserSession(userData) {
  const profiles = path.join(userData, 'youtube-login');
  const detectedDefault = defaultBrowserId();
  let loginProcess = null, currentBrowser = null, reading = null;
  const profileFor = browser => path.join(profiles, browser.id);
  const profileExists = browser => (
    fs.lstatSync(profiles, {throwIfNoEntry:false})?.isDirectory() === true &&
    fs.lstatSync(profileFor(browser), {throwIfNoEntry:false})?.isDirectory() === true
  );

  async function selectBrowser() {
    const candidates = installedBrowsers();
    const preferred = await detectedDefault;
    return candidates.find(browser => browser.id === currentBrowser?.id)
      || candidates.find(browser => browser.id === preferred)
      || candidates.find(profileExists)
      || candidates[0];
  }

  async function status() {
    const browser = await selectBrowser();
    return {browser:browser?.name || '', browserProfile:Boolean(browser && profileExists(browser))};
  }

  async function open() {
    if (reading) throw new Error('Aguarde a verificação da sessão do YouTube terminar.');
    if (loginProcess) return status();
    const browser = await selectBrowser();
    if (loginProcess) return status();
    if (reading) throw new Error('Aguarde a verificação da sessão do YouTube terminar.');
    if (!browser) throw new Error('Não encontrei Edge, Chrome, Brave, Vivaldi ou Firefox já instalado. Você pode importar os cookies de um arquivo.');
    const profile = profileFor(browser);
    fs.mkdirSync(profile, {recursive:true, mode:0o700});
    if (!profileExists(browser)) throw new Error('O perfil separado do YouTube não ficou disponível.');
    const args = browser.id === 'firefox'
      ? ['-profile', profile, '-new-window', YOUTUBE]
      : ['--user-data-dir=' + profile,'--no-first-run','--no-default-browser-check','--disable-background-mode','--new-window',YOUTUBE];
    const child = spawn(browser.executable, args, {cwd:path.dirname(browser.executable), detached:true, stdio:'ignore'});
    loginProcess = child;
    const stopped = () => { if (loginProcess === child) loginProcess = null; };
    child.once('exit', stopped);
    await new Promise((resolve,reject) => {
      child.once('error', () => { stopped(); reject(new Error('Não consegui abrir o navegador para entrar no YouTube.')); });
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    currentBrowser = browser;
    return status();
  }

  function read() {
    if (reading) return reading;
    reading = (async () => {
      if (loginProcess) throw new Error('Depois de entrar no YouTube, feche a janela do navegador que o app abriu.');
      const browser = await selectBrowser();
      if (!browser || !profileExists(browser)) throw new Error('Clique em “Entrar no YouTube” para preparar a sessão neste computador.');
      const profile = profileFor(browser);
      if (browser.id === 'firefox') {
        if (!fs.lstatSync(path.join(profile, 'cookies.sqlite'), {throwIfNoEntry:false})?.isFile()) {
          throw new Error('Entre no YouTube na janela do navegador e feche-a antes de gerar os cortes.');
        }
        return {firefoxProfile:profile};
      }
      return readChromiumSession(browser, profile);
    })().finally(() => { reading = null; });
    return reading;
  }

  return {status, open, read};
}

module.exports = {createYoutubeBrowserSession};
