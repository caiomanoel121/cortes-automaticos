'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {promisify} = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const {writeAtomicJson} = require('./project-store');
const {validFolder} = require('./ollama-storage');
const {profileName} = require('./review-preferences');

const unavailable = 'Recurso indisponível no laboratório Tauri.';
function installBridge() {
  const api = {sessionToken:async () => window.labToken};
  for (const method of [
    'enableWhisperVulkan','openLogs','chooseLocalVideo','chooseQueueVideos','chooseTrack','chooseStorageFolder',
    'getStorageSettings','saveStorageSettings','getAiPerformance','saveAiPerformance',
    'getVideoEnhancements','saveVideoEnhancements','saveSubtitleLearning','saveTrashOriginal',
    'youtubeSessionStatus','forgetYoutubeSession','appUpdateStatus','checkForAppUpdate',
    'keyStatus','groqCaptionsKeyStatus','clipsAiTokenStatus','deepgramCaptionsKey'
  ]) api[method] = (...args) => window.labCall(method,args);
  for (const method of [
    'maintenance','saveNarration','openClipUpload','openYoutubeInBrowser','importYoutubeSession',
    'installUpdate','saveReport','openReport','saveApiKey','clearApiKey','saveGroqCaptionsKey',
    'clearGroqCaptionsKey','saveClipsAiToken','clearClipsAiToken','choosePython','setupClipsAi'
  ]) api[method] = async () => { throw Error('Recurso indisponível no laboratório Tauri.'); };
  api.onAppUpdateStatus = api.onClipSave = () => console.info('Eventos do Electron indisponíveis no laboratório Tauri.');
  window.cortesSecure = Object.freeze(api);
}
const script = ';(' + installBridge.toString() + ')();';

// The command is constant. Neither renderer arguments nor paths become PowerShell code.
const dialog = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
if ($env:LAB_PICK -eq 'folder') {
  $picker = New-Object System.Windows.Forms.FolderBrowserDialog
} else {
  $picker = New-Object System.Windows.Forms.OpenFileDialog
  $picker.Filter = 'Media|' + $env:LAB_FILTER
  $picker.Multiselect = $env:LAB_PICK -eq 'queue'
  $picker.CheckFileExists = $true
}
try {
  $items = @()
  if ($picker.ShowDialog() -eq 'OK') {
    if ($env:LAB_PICK -eq 'folder') { $items = @($picker.SelectedPath) }
    else { $items = @($picker.FileNames) }
  }
  ConvertTo-Json -InputObject $items -Compress
} finally { $picker.Dispose() }
`;
let picking = false;
async function pick(mode, extensions = []) {
  if (process.platform !== 'win32' || picking) throw Error('Seletor de arquivos indisponível ou já aberto.');
  picking = true;
  try {
    const shell = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const {stdout} = await execFile(shell,['-NoProfile','-NonInteractive','-STA','-Command',dialog],{
      windowsHide:true, env:{...process.env, LAB_PICK:mode, LAB_FILTER:extensions.map(ext => '*.'+ext).join(';')}
    });
    return JSON.parse(stdout);
  } finally { picking = false; }
}

function defaults(root) {
  return {
    videosDir:process.env.CORTES_VIDEOS_DIR || path.join(root,'videos'),
    ollamaInstallDir:process.env.OLLAMA_INSTALL_DIR || path.join(root,'ollama'),
    aiModelsDir:process.env.OLLAMA_MODELS || path.join(root,'models'),
    modelsFollowInstall:false, trashOriginal:false,
    aiPerformance:{profile:'fast', cpuThreads:0, gpuMode:'auto', gpuLayers:20, contextTokens:8192,
      adaptiveContext:true, twoPassRanking:false, device:-1, concurrency:1, memoryLimitPercent:92, encoder:'auto', priority:'normal'},
    videoEnhancements:{learnFromCuts:false, learnFromSubtitleExports:false, semanticMemory:false,
      useTrainedRanker:true, memoryProfile:'Geral', diverse:false, whisperVulkan:true, vulkanDir:'',
      sceneSnap:false, trimPauses:false, wordCaptions:true, recognitionCleanup:true, preciseCaptions:false,
      preciseScope:'selected', downloadResolution:0, transcriptionModel:'auto', framing:'center',
      speakerReframe:false, speakerEngine:'talknet', pythonPath:'', advancedAiDir:path.join(root,'advanced-ai'), autoPython:true}
  };
}
function apply(settings) {
  process.env.CORTES_AI_PERFORMANCE = JSON.stringify(settings.aiPerformance);
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify(settings.videoEnhancements);
  process.env.CORTES_VIDEOS_DIR = settings.videosDir;
  process.env.OLLAMA_INSTALL_DIR = settings.ollamaInstallDir;
  process.env.OLLAMA_MODELS = settings.aiModelsDir;
  process.env.CORTES_TRASH_ORIGINAL = '0';
}
function performanceSettings(value) {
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
  return aiPerformance;
}
function enhancements(before,value) {
  if (value?.pythonPath || value?.speakerReframe) throw Error(unavailable);
  const result = {...before};
  for (const key of Object.keys(before)) {
    if (typeof before[key] === 'boolean' && typeof value?.[key] === 'boolean') result[key] = value[key];
  }
  if (!['left','center','right'].includes(value?.framing)) throw Error('Enquadramento inválido.');
  result.framing = value.framing;
  result.memoryProfile = profileName(value.memoryProfile);
  result.preciseScope = value.preciseScope === 'full' ? 'full' : 'selected';
  result.downloadResolution = [720,1080,1440].includes(value.downloadResolution) ? value.downloadResolution : 0;
  result.speakerEngine = value.speakerEngine === 'clipsai' ? 'clipsai' : 'talknet';
  return result;
}

async function handle(action,args,server) {
  if (!Array.isArray(args)) throw Error('Argumentos inválidos.');
  const [value] = args;
  switch (action) {
    case 'modelManual': return require('./model-engine.cjs').manual(value);
    case 'modelPlan': return require('./model-engine.cjs').plan(value,server);
    case 'speechPlan': return server.speechPlan(value);
    case 'report': return server.report(value,args[1]);
    case 'diagnostics': return require('./diagnostics.cjs').report();
    case 'benchmark': return require('./diagnostics.cjs').start(server,true);
    case 'openLogs': {
      const explorer=path.join(process.env.SystemRoot,'explorer.exe');
      require('node:child_process').execFile(explorer,[require('./support-log').folder()],{windowsHide:true},()=>{});
      return true;
    }
    case 'chooseStorageFolder': return (await pick('folder'))[0] || null;
    case 'chooseQueueVideos': return pick('queue',server.localVideoExtensions);
    case 'chooseLocalVideo': {
      const [file] = await pick('video',server.localVideoExtensions);
      return file ? server.selectLocalVideo(file) : null;
    }
    case 'chooseTrack': {
      const [file] = await pick('track',require('./studio-model').extensions);
      return file ? server.chooseTrack(value,file) : null;
    }
    case 'forgetYoutubeSession': server.forgetYoutubeSession(); return server.youtubeSessionStatus();
    case 'youtubeSessionStatus': return server.youtubeSessionStatus();
    case 'appUpdateStatus':
    case 'checkForAppUpdate': return {phase:'unavailable',currentVersion:'Tauri Lab'};
    case 'deepgramCaptionsKey':
      if (value !== 'status') throw Error(unavailable);
      return {configured:false,encryptionAvailable:false};
    case 'keyStatus':
    case 'groqCaptionsKeyStatus':
    case 'clipsAiTokenStatus': return {configured:false,encryptionAvailable:false,installed:false,talkNetInstalled:false};
  }
  const root = process.env.CORTES_APP_DATA;
  if (!root || !path.isAbsolute(root)) throw Error('Diretório do laboratório ausente.');
  const file = path.join(root,'lab-settings.json');
  const settings = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : defaults(root);
  if (!settings.hardwareVersion) {
    if(settings.aiPerformance.profile==='light' && settings.aiPerformance.gpuMode==='auto')settings.aiPerformance.profile='fast';
    settings.videoEnhancements.whisperVulkan=settings.aiPerformance.gpuMode!=='cpu';
    settings.hardwareVersion=2;
  }
  const persist = () => {
    fs.mkdirSync(root,{recursive:true});
    writeAtomicJson(file,settings);
  };
  switch (action) {
    case 'getStorageSettings':
      if (!server) apply(settings);
      return settings;
    case 'getAiPerformance': return settings.aiPerformance;
    case 'getVideoEnhancements': return settings.videoEnhancements;
    case 'saveTrashOriginal':
      if (value !== false) throw Error(unavailable);
      return false;
  }
  if (server?.isBusy?.()) throw Error('Aguarde o processamento terminar.');
  let result;
  switch (action) {
    case 'saveStorageSettings': {
      const previous = {...settings};
      for (const key of ['videosDir','aiModelsDir','ollamaInstallDir']) {
        const dir = value?.[key];
        if (!validFolder(dir) || dir.length > 500) throw Error('Escolha uma pasta válida.');
        settings[key] = path.resolve(dir);
      }
      // Changing the executable directory would let the renderer choose a binary.
      if (settings.ollamaInstallDir !== previous.ollamaInstallDir) throw Error(unavailable);
      settings.modelsFollowInstall = value.modelsFollowInstall === true;
      server.setStoragePaths(settings,persist);
      return {...settings,modelsRegistered:false,videosDirChanged:previous.videosDir !== settings.videosDir,
        ollamaRestartRequired:previous.aiModelsDir !== settings.aiModelsDir};
    }
    case 'enableWhisperVulkan':
      if(!require('./diagnostics.cjs').report().tests.some(t=>t.name==='Whisper · Vulkan'&&t.status==='ok'))throw Error('Refaça o teste de GPU em Diagnóstico antes de ativar.');
      settings.videoEnhancements.whisperVulkan=true; result=settings.videoEnhancements;break;
    case 'saveAiPerformance': result = settings.aiPerformance = performanceSettings(value); break;
    case 'saveVideoEnhancements': result = settings.videoEnhancements = enhancements(settings.videoEnhancements,value); break;
    case 'saveSubtitleLearning':
      if (typeof value !== 'boolean') throw Error('Opção inválida.');
      result = settings.videoEnhancements.learnFromSubtitleExports = value;
      break;
    default: throw Error(unavailable);
  }
  persist();
  apply(settings);
  return result;
}
module.exports = {handle,script};
