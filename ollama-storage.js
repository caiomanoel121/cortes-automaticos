const path = require('node:path').win32;
const fs = require('node:fs');

// Never create a missing Windows profile from copied settings.
function validFolder(value, exists = fs.existsSync) {
  if (typeof value !== 'string' || !/^(?:[a-z]:[\\/]|\\\\[^\\?.][^\\]*\\[^\\]+)/i.test(value)) return false;
  const dir = path.normalize(value);
  const match = /^([a-z]:\\Users)(?:\\([^\\]+))?(?:\\|$)/i.exec(dir);
  if (!match) return true;
  return Boolean(match[2] && exists(path.join(match[1],match[2])));
}

function defaults(home,local,appDir) {
  // Keep data outside the directory replaced by the app uninstaller.
  if (appDir && path.parse(appDir).root.toLowerCase() !== path.parse(home).root.toLowerCase()) {
    const root = path.join(path.dirname(appDir),path.basename(appDir)+' - IA');
    return {ollamaInstallDir:path.join(root,'Ollama'),aiModelsDir:path.join(root,'modelos')};
  }
  return {ollamaInstallDir:path.join(local,'Programs','Ollama'),aiModelsDir:path.join(home,'.ollama','models')};
}

// Older versions stored the default model path even after changing the executable folder.
function reconcile(saved,home,local,appDir) {
  const legacy = defaults(home,local);
  const current = defaults(home,local,appDir);
  const same = (a,b)=>path.relative(a,b)==='';
  const install = saved.ollamaInstallDir;
  if (saved.modelsFollowInstall === undefined && install && same(install,legacy.ollamaInstallDir)) {
    saved.ollamaInstallDir = current.ollamaInstallDir;
  }
  if (saved.modelsFollowInstall === undefined && (!saved.aiModelsDir || same(saved.aiModelsDir,legacy.aiModelsDir))) {
    saved.modelsFollowInstall = true;
    const dir = saved.ollamaInstallDir || current.ollamaInstallDir;
    saved.aiModelsDir = same(dir,current.ollamaInstallDir) ? current.aiModelsDir : path.join(dir,'modelos');
  }
}

function executable(dir,exists = fs.existsSync) {
  if (!validFolder(dir,exists)) return undefined;
  const file = path.join(dir,'ollama.exe');
  return exists(file) ? file : undefined;
}

function installerOptions(dir,temp) {
  if (!validFolder(dir)) throw Error('Escolha uma pasta válida para o Ollama.');
  return {args:['/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES','/DIR='+dir],
    env:{TEMP:temp,TMP:temp}};
}

function runtime(env,dir,exists=fs.existsSync) {
  return executable(env.CORTES_BUNDLED_OLLAMA,exists) || executable(dir,exists) ||
    (env.CORTES_REUSE_EXE && exists(env.CORTES_REUSE_EXE) ? env.CORTES_REUSE_EXE : undefined);
}

function privateEnvironment(modelsDir,host,env=process.env) {
  const home=path.join(modelsDir,'.runtime');
  const temp=path.join(home,'tmp');
  const local=path.join(home,'AppData','Local');
  const roaming=path.join(home,'AppData','Roaming');
  for(const folder of [temp,local,roaming]) fs.mkdirSync(folder,{recursive:true});
  return {...env,HOME:home,USERPROFILE:home,LOCALAPPDATA:local,APPDATA:roaming,
    TEMP:temp,TMP:temp,OLLAMA_TMPDIR:temp,OLLAMA_HOST:host,OLLAMA_MODELS:modelsDir,OLLAMA_NOPRUNE:'1'};
}

module.exports = {runtime,privateEnvironment,validFolder,defaults,reconcile,executable,installerOptions};
