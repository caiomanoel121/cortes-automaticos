const timeline=require('./timeline-index');
const checks=require('./clip-checks');
const {modelText,tags:clipTags,networks}=require('./clip-text');
const ollamaStorage = require('./ollama-storage');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { transcriptionChoice, alignmentPreset, WHISPER_SEARCH, GROQ_CAPTIONS, DEEPGRAM_CAPTIONS, models: captionModels, prepareModel, normalizeSrt, parakeetWordReader, clipWords, groupCaptionWords } = require('./subtitle-tools');
const {transcribeGroqChunk,MISSING_GROQ_KEY} = require('./groq-captions');
const {transcribeDeepgramChunk,MISSING_DEEPGRAM_KEY} = require('./deepgram-captions');
const {projectQueue,refusal} = require('./project-queue');
const {exportProblem,fileStamp,ownsFile,exportName,freeName,captionFile,readableCaption,prepareCaptionFolder,publishClip,parseSrt,rebaseCaptions,resumeChunks,auditCaptions,diagnosticFailure} = require('./workflow-support');
const {toAss:highlightCaptions,placedAss:placedCaptions} = require('./subtitle-highlight');

const { projectStore, prepareSelections, splitSelection, joinSelections, moveSelection, writeAtomicJson } = require('./project-store');
const {relatedClips,cleanTranscript,filterRecognitionLoops,groundClip,reviewTitle,openingTitle,spokenSentences,matchedSpeech} = require('./video-analysis');
const {isDeepStrictEqual} = require('node:util');
const {runTool,stopVideoProcess,createVideoEncoder} = require('./video-process');
const {frameSchema,scenePrompt,describeScenes} = require('./publication-context');
const {performanceMonitor} = require('./performance-monitor');
const {rankingContext,downloadOptions,processingTotals} = require('./performance-plan');
const {cutFeedbackStore,guideRanking,titleStyle,formatKey,sourceKey} = require('./cut-feedback');
const {trainingData,rankerStore,adjustRanking} = require('./trainable-ranker');
const {embeddingModel,semanticFeedback} = require('./feedback-embedding');
const {discardReasons,profileName} = require('./review-preferences');
const {subtitleMemory} = require('./subtitle-memory');
const composition = require('./editor-layout');
const looks = require('./caption-looks');
const choosing = require('./project-cards');
const {singleWords} = require('./caption-words');
const editorEffects = require('./clip-effects');
const clipTime = require('./clip-time');
const clipSource = require('./clip-source');
const voiceClean = require('./voice-clean');
const backdrop = require('./backdrop');
const transitions = require('./transitions');
const motion = require('./motion');
const renderEffects = require('./clip-render-effects');
const {promisify} = require('node:util');
const execLocal = promisify(execFile);
const {audioMetrics,findAudioHooks,scanWavEnergy} = require('./audio-hooks');

const ROOT = __dirname;
const diag=process.env.CORTES_LAB==='1'?require('./diagnostics.cjs'):null;
const DATA = process.env.CORTES_APP_DATA || ROOT;
const learnedSubtitles = subtitleMemory(path.join(DATA,'subtitle-corrections.json'));
const TOOLS = process.env.CORTES_TOOLS_DIR || path.join(ROOT, 'tools');
const run = runTool.bind(null,TOOLS);
const encodeVideo = createVideoEncoder();
let VIDEO_ARCHIVE = path.resolve(process.env.CORTES_VIDEOS_DIR || path.join(DATA, 'videos'));
let OUTPUT = path.join(VIDEO_ARCHIVE, 'cortes');
let ORIGINALS = path.join(VIDEO_ARCHIVE, 'originais');
const WORK = path.join(DATA, 'temporarios');
const THUMBNAILS = path.join(DATA,'miniaturas');
const EDITOR_ASSETS = path.join(DATA,'midias-editor');
const APP_VERSION = require('./package.json').version;
const CONFIG = path.join(DATA, 'config.json');
const dashboardConfig = path.join(DATA,'dashboard-settings.json');
const projects = projectStore(path.join(DATA, 'projetos'));
const feedback = cutFeedbackStore(path.join(DATA,'memoria-de-cortes.json'));
const rankers = rankerStore(path.join(DATA,'classificadores-locais.json'));
const embeddingCache = path.join(DATA,'memoria-vetores.json');
const inactivePhases = ['done', 'review', 'error', 'cancelled', 'paused'];
const pausablePhases = ['audio','transcribe','ranking','comparing','adding-cut'];
let OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_OLLAMA_MODEL = 'qwen3.5:9b';
const ALLOWED_MODELS = new Set(require('./qwen-catalog.json').map(m=>m.id));
const PORT = Number(process.env.CORTES_PORT || 8765);
const LONG_CLIP_DURATIONS = new Set([600, 1200]);
const CONTEXT_DURATIONS = {
  'variable-short': {min:15, max:180, long:false},
  'variable-long': {min:600, max:1800, long:true},
};
let monitor = performanceMonitor({ollamaPort:Number(new URL(OLLAMA_URL).port)});
let showOllamaUsage = false;
try { showOllamaUsage = JSON.parse(fs.readFileSync(dashboardConfig,'utf8'))?.showOllamaUsage === true; } catch {}
const studio5=require('./studio-model');
const UI_FILES = new Set(['settings-look.js','report-ui.js','clip-time.js','editor-store.js','editor-inspector.js','editor-strip.js','editor-actions.js','editor-timeline.js','editor-keys.js','editor-screen.js','caption-move.js','motion.js','motion-view.js','text-cut.js','text-view.js','transitions.js','transition-view.js','pace-view.js','look.js','look-view.js','enhance-view.js','backdrop-view.js','duck.js','caption-words.js','caption-looks.js','app-art.js','bold.css','library-ui.js','speech-ask.js','picker-ui.js','voice-view.js','templates-view.js','result-view.js','editor-theme.css','create-prefs.js','create-ui.js','auto-save.js','settings-ui.js','ui-theme.css','tracks-ui.js','captions5.js','captions5.css','studio5.js','maintenance-ui.js','pilot-ui.js','pilot.css','studio-cover.js','pix-qrcode.png','simple-mode.js','simple-mode.css','app-polish.css','editor-layout.js','clip-effects.js','clip-editor.js','dashboard.js','dashboard.css','workflow-ui.js','index.html','app.js','project-review.js','rank-training.js','workspace-layout.js','workspace.css','style.css','ai.css','review.css','studio.css','ai-api.css','comfort.css']);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.png': 'image/png' };
let job = null;
let selectedVideo = null;
let importedYoutubeCookies = null;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be']);
const VIDEO_HOSTS = new Set([...YOUTUBE_HOSTS,'twitch.tv','m.twitch.tv','kick.com']);
const KICK_ORIGIN = 'https://kick.com/';
const ADDITIONAL_COUNTS = new Set([1,3,5,10]);
const YOUTUBE_COOKIE_TEMP = '.youtube-session.txt';
const LOCAL_VIDEO_EXTENSIONS = ['mp4', 'mkv', 'webm', 'mov'];
let subtitleJob = null;
let adjustmentJob = null;
let activeOllamaSetup = null;
let ollamaPull = { phase: 'idle', model: '', percent: 0, message: '' };
let ollamaSetup = { phase: 'idle', percent: 0, message: '' };

function parseVideoLink(value) {
  let parsed;
  try { parsed = new URL(value); }
  catch { throw new Error('Cole um link válido do YouTube, da Twitch ou da Kick.'); }
  const host = parsed.hostname.replace(/^www\./,'');
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !VIDEO_HOSTS.has(host)) {
    throw new Error('Use um link HTTPS do YouTube, da Twitch ou da Kick.');
  }
  if (host === 'kick.com') {
    const replay = /^\/([\w-]+)\/videos\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\/?$/i.exec(parsed.pathname);
    if (replay) return {parsed,host,url:KICK_ORIGIN+replay[1]+'/videos/'+replay[2].toLowerCase()};
    const direct = /^\/([\w-]+)\/clips\/(clip_[\w-]+)\/?$/.exec(parsed.pathname);
    const channel = /^\/([\w-]+)\/?$/.exec(parsed.pathname);
    const clip = direct?.[2] || parsed.searchParams.get('clip');
    if ((direct || channel) && /^clip_[\w-]+$/.test(clip || '')) {
      return {parsed,host,url:KICK_ORIGIN+(direct || channel)[1]+'/clips/'+clip};
    }
    throw new Error('Na Kick, abra um replay na aba Vídeos do canal ou escolha um clipe e copie o link direto.');
  }
  if (parsed.pathname === '/') throw new Error('O link precisa apontar para um vídeo ou replay.');
  return {parsed,host,url:parsed.toString()};
}

function youtubeVideoUrl(parsed, host) {
  const video = host === 'youtu.be' ? parsed.pathname.slice(1) : parsed.pathname === '/watch'
    ? parsed.searchParams.get('v')
    : /^\/(?:live|shorts|embed)\/([^/]+)\/?$/.exec(parsed.pathname)?.[1];
  if (!/^[A-Za-z0-9_-]{11}$/.test(video || '') || parsed.username || parsed.password || parsed.port) return null;
  return 'https://www.youtube.com/watch?v=' + video;
}

async function readYoutubeCookies(file) {
  const limit = 1024 * 1024;
  const handle = await fs.promises.open(file, 'r');
  let text;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('Selecione um arquivo de cookies de até 1 MB.');
    const buffer = Buffer.alloc(stat.size);
    const {bytesRead} = await handle.read(buffer, 0, buffer.length, 0);
    text = new TextDecoder('utf-8', {fatal:true}).decode(buffer.subarray(0,bytesRead));
  } finally { await handle.close(); }
  const [header, ...lines] = text.split(/\r\n|\n|\r/);
  if (!/^# (?:Netscape HTTP Cookie File|HTTP Cookie File)$/.test(header.trim())) {
    throw new Error('Selecione um arquivo cookies.txt no formato Netscape.');
  }
  const rows = [];
  const now = Date.now() / 1000;
  for (const line of lines) {
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue;
    const fields = line.split('\t');
    if (fields.length !== 7 || fields.some(field => /[\x00-\x1f\x7f]/.test(field))) continue;
    const [domain, subdomains, cookiePath, secure, expiration, name] = fields;
    if (!/^(?:#HttpOnly_)?\.?([a-z0-9-]+\.)*youtube\.com$/i.test(domain)) continue;
    if (!/^(?:TRUE|FALSE)$/.test(subdomains) || (subdomains === 'TRUE') !== domain.replace(/^#HttpOnly_/, '').startsWith('.')) continue;
    if (!/^(?:TRUE|FALSE)$/.test(secure) || !cookiePath.startsWith('/') || !name) continue;
    const expiresAt = Number(expiration);
    if (!/^\d*$/.test(expiration) || !Number.isSafeInteger(expiresAt) || (expiresAt && expiresAt <= now)) continue;
    if (expiration === '0') fields[4] = '';
    rows.push(fields.join('\t'));
  }
  if (!rows.length) throw new Error('O arquivo não contém cookies válidos de youtube.com. Exporte os cookies novamente com sua conta conectada.');
  return ['# Netscape HTTP Cookie File', ...rows, ''].join(os.EOL);
}

function clearYoutubeCookieFile(file) {
  try { fs.unlinkSync(file); } catch {}
}

function clearStaleYoutubeCookies() {
  if (!fs.existsSync(WORK)) return;
  for (const entry of fs.readdirSync(WORK, {withFileTypes:true})) {
    if (entry.isDirectory() && /^\d{13}-[a-z0-9]{1,5}$/.test(entry.name)) {
      clearYoutubeCookieFile(path.join(WORK, entry.name, YOUTUBE_COOKIE_TEMP));
    }
  }
}

function supportedLocalModel(model) {
  return ALLOWED_MODELS.has(model) ? model : DEFAULT_OLLAMA_MODEL;
}
function selectedModel() {
  return supportedLocalModel(savedSettings()?.model);
}
function savedSettings() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; }
}
function aiSettings() {
  const saved = savedSettings();
  return {
    provider: saved.aiProvider === 'api' ? 'api' : 'ollama',
    apiEndpoint: typeof saved.apiEndpoint === 'string' ? saved.apiEndpoint : 'https://api.openai.com/v1',
    apiModel: typeof saved.apiModel === 'string' ? saved.apiModel : ''
  };
}
function videoEnhancementOptions() {
  try { return { sceneSnap:false, trimPauses:false, wordCaptions:false, preciseCaptions:false, framing:'center', speakerReframe:false, ...JSON.parse(process.env.CORTES_VIDEO_ENHANCEMENTS || '{}') }; }
  catch { return { sceneSnap:false, trimPauses:false, wordCaptions:false, preciseCaptions:false, framing:'center', speakerReframe:false }; }
}
function processingPreferences() {
  try { return JSON.parse(process.env.CORTES_AI_PERFORMANCE || '{}') || {}; }
  catch { return {}; }
}
const pilot=require('./pilot');
const scheduler = require('./scheduler');
const earlyAudio = require('./early-audio');
const speechPick = require('./speech-pick');
const eta = require('./eta'), speech = require('./speech-choice'), localAi = require('./local-ai');
const RHYTHM = () => path.join(DATA,'ritmo.json');
const cpuOnly = () => processingPreferences().gpuMode === 'cpu';
const report = require('./report');
const reportScrub = () => report.scrubber({secrets:['CORTES_AI_API_KEY','CORTES_CLIPSAI_TOKEN','CORTES_DEEPGRAM_CAPTIONS_KEY','CORTES_GROQ_CAPTIONS_KEY','CORTES_SESSION_TOKEN'].map(name => globalThis[name])});
const reports = report.store(path.join(DATA,'relatorio.json'),{scrub:reportScrub});
async function reportAction(action,value) {
  if (action === 'turn') reports.turn(value);
  if (action === 'clear') reports.clear();
  const saved = reports.read(), hardware = await require('./diagnostics.cjs').detect();
  if (action !== 'full' && action !== 'github') return {on:saved.on,pc:report.pc(hardware),videos:report.list(saved)};
  const base = {version:require('./package.json').version,windows:os.version() + ' ' + os.release(),hardware,videos:saved.videos};
  if (action === 'github') return report.githubLink(base);
  let log = [];
  try { log = fs.readFileSync(path.join(DATA,'logs','cortes.log'),'utf8').trim().split('\n').slice(-200); } catch {}
  return JSON.stringify(reportScrub()({...base,settings:{ai:JSON.parse(process.env.CORTES_AI_PERFORMANCE || '{}'),video:videoEnhancementOptions()},log}),null,1);
}
const speechPlan = async value => speech.plan(transcriptionChoice(value),await require('./diagnostics.cjs').detect(),{cpuOnly:cpuOnly(),rate:key => eta.rate(RHYTHM(),key)});
const speechModel = async settings => speech.resolve(transcriptionChoice(settings.transcriptionModel),await require('./diagnostics.cjs').detect(),cpuOnly());
const memoryPressure = scheduler.memoryMonitor();
const lowMemory = () => memoryPressure(processingPreferences(),os.freemem()/os.totalmem());
function batchCapacity() {
  const pref = processingPreferences();
  return scheduler.parallelism(pref,processingThreads(pref));
}
function exportCapacityNow() {
  return scheduler.exporting(processingPreferences(),{gpu:Boolean(diag?.plan().gpu),threads:os.availableParallelism(),low:lowMemory()}).together;
}
function processingThreads(pref = processingPreferences()) {
  if(!Number(pref.cpuThreads)&&pref.profile==='fast'&&!lowMemory())return os.availableParallelism();
  return pilot.threads(pref,os.availableParallelism(),lowMemory());
}
const modelBytes = model => require('./qwen-catalog.json').find(item => item.id === model)?.bytes;
function ollamaPerformanceOptions(model = selectedModel()) {
  const pref = processingPreferences();
  const options = { num_ctx: [2048,4096,8192,16384,32768].includes(Number(pref.contextTokens)) ? Number(pref.contextTokens) : 8192 };
  const threads = Number(pref.cpuThreads);
  if (pref.profile || threads>0) options.num_thread = processingThreads(pref);
  if (diag && scheduler.directRead(pref,os.totalmem(),modelBytes(model))) options.use_mmap = false;
  if (pref.gpuMode === 'cpu') options.num_gpu = 0;
  else if (pref.gpuMode === 'manual' && Number.isInteger(Number(pref.gpuLayers)) && Number(pref.gpuLayers) >= 1) options.num_gpu = Number(pref.gpuLayers);
  return options;
}
function saveAISettings(body) {
  const provider = body.provider === 'api' ? 'api' : body.provider === 'ollama' ? 'ollama' : '';
  if (!provider) throw new Error('Escolha IA local ou API compatível com OpenAI.');
  const apiEndpoint = String(body.apiEndpoint || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const apiModel = String(body.apiModel || '').trim();
  if (provider === 'api') {
    let parsed;
    try { parsed = new URL(apiEndpoint); } catch { throw new Error('Informe um endereço de API válido.'); }
    const localHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !localHttp) throw new Error('A API precisa usar HTTPS; HTTP só é permitido para um serviço neste computador.');
    if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('O endereço da API não pode conter credenciais, parâmetros ou fragmentos.');
    if (apiModel.length > 120) throw new Error('O nome do modelo da API pode ter até 120 caracteres.');
  }
  const saved = savedSettings();
  saved.aiProvider = provider;
  saved.apiEndpoint = apiEndpoint;
  saved.apiModel = apiModel;
  fs.mkdirSync(DATA, { recursive: true });
  writeAtomicJson(CONFIG,saved);
  return { provider, apiEndpoint, apiModel, apiKeyConfigured: Boolean(globalThis.CORTES_AI_API_KEY) };
}
function saveSelectedModel(model) {
  fs.mkdirSync(DATA, { recursive: true });
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch {}
  writeAtomicJson(CONFIG,{...saved,model});
}

let privateOllama;
let startingOllama;
function stopPrivateOllama() {
  if (privateOllama) privateOllama.kill();
  privateOllama = undefined;
  startingOllama = undefined;
}

function ollamaDirectory() {
  return process.env.OLLAMA_INSTALL_DIR || path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama');
}

function localOllamaExe() {
  return ollamaStorage.runtime(process.env,ollamaDirectory());
}

// A tray server may still have the old OLLAMA_MODELS, even after saving the same path again.
async function startPrivateOllama(exe, modelsDir) {
  if (!ollamaStorage.validFolder(modelsDir)) throw Error('Revise a pasta dos modelos.');
  fs.mkdirSync(modelsDir,{recursive:true});
  fs.accessSync(modelsDir,fs.constants.W_OK);
  const listener = require('node:net').createServer();
  listener.listen(0,'127.0.0.1');
  await require('node:events').once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  if (modelsDir !== process.env.OLLAMA_MODELS || closingOllama) throw Error('Configuração alterada.');
  const host = '127.0.0.1:'+port;
  if(diag)await diag.detect();
  const env=ollamaStorage.privateEnvironment(modelsDir,host);
  if(diag?.plan().amd && processingPreferences().gpuMode!=='cpu')env.OLLAMA_VULKAN='1';
  const child = spawn(exe,['serve'],{windowsHide:true,stdio:'ignore',
    env});
  privateOllama = child;
  let failure;
  child.on('error',err=>{ failure=err; });
  try {
    for(let i=0;i<100;i++) {
      if(failure) throw failure;
      if(child.exitCode!==null || child.killed) break;
      const reply=await fetch('http://'+host+'/api/version',{signal:AbortSignal.timeout(500),redirect:'error'}).catch(()=>null);
      if(reply?.ok && child.exitCode===null && !child.killed) {
        OLLAMA_URL='http://'+host;
        process.env.CORTES_OLLAMA_URL=OLLAMA_URL;
        monitor.close();
        monitor=performanceMonitor({ollamaPort:port});
        return;
      }
      await sleep(150);
    }
    throw Error('Não foi possível iniciar o Ollama em '+modelsDir);
  } catch(error) {
    if(privateOllama===child) stopPrivateOllama();
    throw error;
  }
}
let closingOllama=false;
async function connectOllama() {
  if(!process.env.OLLAMA_MODELS || process.platform!=='win32') return true;
  if(startingOllama) return startingOllama;
  if(privateOllama && privateOllama.exitCode===null && !privateOllama.killed) return true;
  const exe=localOllamaExe();
  if(!exe || closingOllama) return false;
  const pending=startPrivateOllama(exe,process.env.OLLAMA_MODELS).then(()=>true);
  startingOllama=pending;
  try { return await pending; }
  finally { if(startingOllama===pending) startingOllama=undefined; }
}

async function getOllamaStatus(model = selectedModel()) {
  try {
    if(!await connectOllama()) throw Error("Ollama ausente");
    const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const models = (data.models || []).map(item => item.name).filter(Boolean);
    return { available: true, models, selectedModel: model, selectedInstalled: models.includes(model), pull: ollamaPull, setup: ollamaSetup };
  } catch {
    return { available: false, models: [], selectedModel: model, selectedInstalled: false, pull: ollamaPull, setup: ollamaSetup };
  }
}
let transferControl;
async function pullOllamaModel(model) {
  const control=transferControl=require('./model-download').transfer();
  ollamaPull = { phase: 'pulling', model, percent: 0, message: 'Conectando ao Ollama…' };
  try {
    await control.run(interrupt=>require('./model-download').download({
      connect:connectOllama,closing:()=>closingOllama||interrupt.aborted,
      installed:async()=> (await getOllamaStatus(model)).selectedInstalled,
      request:signal=>fetch(OLLAMA_URL+'/api/pull',{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
        body:JSON.stringify({model,stream:true}),signal:AbortSignal.any([signal,interrupt])
      }),
      progress:(message,percent=ollamaPull.percent)=>{
        ollamaPull={phase:'pulling',model,percent,message};
      }
    }));
    ollamaPull = {phase:'done',model,percent:100,message:'Modelo instalado.'};
  } catch (error) {
    ollamaPull = { phase: 'error', model, percent: 0, message: error.message || 'Falha ao baixar o modelo.' };
  }finally{transferControl=null;}
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function ensureOllamaServer() {
  if(process.platform==='win32' && process.env.OLLAMA_MODELS) return connectOllama();
  if ((await getOllamaStatus()).available) return true;
  const guiFile = path.join(ollamaDirectory(),'ollama app.exe');
  const gui = fs.existsSync(guiFile) && guiFile;
  // Allow the tray app time to start its own server before launching anything else.
  for (let i = 0; i < 3; i++) { await sleep(1000); if ((await getOllamaStatus()).available) return true; }
  const executable = gui || localOllamaExe();
  if (!executable) return false;
  const child = spawn(executable, gui ? [] : ['serve'], { detached: true, windowsHide: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 45; i++) {
    if ((await getOllamaStatus()).available) return true;
    await sleep(1000);
  }
  return false;
}
async function runAutoOllamaSetup(model,repair=false) {
  ollamaPull={phase:'idle'};
  let verifyRepair=false;
  ollamaSetup = { phase: 'checking', percent: 0, message: 'Verificando a IA local…' };
  let available = (await getOllamaStatus()).available;
  if (!available) available = await ensureOllamaServer();
  if (!available) {
    if(process.env.CORTES_BUNDLED_OLLAMA)throw Error('O Ollama integrado está indisponível. Repare a instalação do aplicativo.');
    if(process.env.CORTES_PILOT)throw Error('Não consegui iniciar o Ollama isolado. Escolha uma pasta com a versão portátil do Ollama em Configurações → Avançado. A instalação global foi preservada.');
    const installDir = ollamaDirectory();
    if (!ollamaStorage.validFolder(installDir)) throw Error('Escolha uma pasta válida para o Ollama.');
    fs.mkdirSync(installDir,{recursive:true});
    const temp = fs.mkdtempSync(path.join(installDir,'.cortes-setup-'));
    try {
      ollamaSetup = { phase: 'downloading', percent: 0, message: 'Baixando o instalador oficial do Ollama…' };
      const response = await fetch('https://ollama.com/download/OllamaSetup.exe');
      if (!response.ok || !response.body) throw new Error(`Não foi possível baixar Ollama (HTTP ${response.status}).`);
      const installer = path.join(temp,'OllamaSetup.exe');
      const total = Number(response.headers.get('content-length') || 0);
      let loaded = 0;
      const meter = new Transform({ transform(chunk, encoding, callback) {
        loaded += chunk.length;
        ollamaSetup = { phase: 'downloading', percent: total ? Math.min(99, Math.floor(loaded / total * 100)) : 0, message: 'Baixando instalador oficial do Ollama…' };
        callback(null, chunk);
      } });
      await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(installer));
      if (fs.statSync(installer).size < 1_000_000) throw new Error('O instalador do Ollama baixado parece incompleto.');
      ollamaSetup = { phase: 'verifying', percent: 100, message: 'Verificando assinatura digital do instalador…' };
      const escapedInstaller = installer.replace(/'/g, "''");
      const verifyScript = `$sig=Get-AuthenticodeSignature -LiteralPath '${escapedInstaller}'; if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O=Ollama Inc[.](,|$)'){ Write-Error 'Assinatura do Ollama inválida.'; exit 2 }`;
      await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', verifyScript]);
      ollamaSetup = { phase:'installing', percent:100, message:'Instalando Ollama em '+installDir };
      const {args,env} = ollamaStorage.installerOptions(installDir,temp);
      await run(installer,args,null,env);
      if (!localOllamaExe()) throw Error('O instalador não criou ollama.exe em '+installDir+'. Confira as permissões da pasta.');
    } finally {
      await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
    }
    ollamaSetup = { phase: 'starting', percent: 100, message: 'Iniciando o serviço de IA local…' };
    if (!await ensureOllamaServer()) throw new Error('Ollama foi instalado, mas o serviço local não iniciou. Reinicie o computador e tente novamente.');
  }
  if(process.env.CORTES_PILOT){
    ollamaSetup={phase:'verifying',percent:0,message:'Verificando modelos existentes para reutilização local…'};
    const storage=require('./model-reuse');
    if(repair){
      const report=await storage.quarantine(process.env.OLLAMA_MODELS,model);
      verifyRepair=!report.ok;
    }else if(!(await storage.inspectModel(process.env.OLLAMA_MODELS,model,{full:false})).ok){
      await storage.quarantine(process.env.OLLAMA_MODELS,model);
    }
    await storage.reuse(model,process.env.OLLAMA_MODELS);
  }
  const status = await getOllamaStatus();
  if (!status.available) throw Error('O serviço de IA local não respondeu. Tente novamente.');
  if(diag && !status.models.includes(model) && process.env.CORTES_PRIOR_MODELS){
    ollamaSetup={phase:'verifying',percent:0,message:'Verificando os arquivos da versão anterior…'};
    await require('./model-reuse').reuse(model,process.env.OLLAMA_MODELS,process.env.CORTES_PRIOR_MODELS);
    Object.assign(status,await getOllamaStatus());
  }
  if (!status.models.includes(model)) {
    ollamaSetup = { phase: 'pulling_model', percent: 0, message: `Baixando o modelo ${model}…` };
    await pullOllamaModel(model);
    if (ollamaPull.phase === 'error') throw new Error(ollamaPull.message);
  }
  if(verifyRepair && !(await require('./model-reuse').inspectModel(process.env.OLLAMA_MODELS,model)).ok)
    throw Error('A verificação após o reparo falhou. Confira o disco e tente novamente.');
  ollamaSetup = { phase: 'done', percent: 100, message: 'IA local instalada e pronta.' };
}

function startOllamaSetup(model,repair=false) {
  const promise = runAutoOllamaSetup(model,repair).catch(error => {
    ollamaSetup = { phase: 'error', percent: 0, message: error.message || 'Falha ao configurar a IA local.' };
    throw error;
  }).finally(() => { activeOllamaSetup = null; });
  activeOllamaSetup = { model, promise };
  return promise;
}

function tool(name) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const local = path.join(TOOLS, name + ext);
  return fs.existsSync(local) ? local : name;
}
const ytdlp = require('./downloader-update').create({folder:path.join(DATA,'baixador'),bundled:() => tool('yt-dlp')});
// Downloads get one more try with the current yt-dlp when a site stops accepting the old one.
function runDownloader(exe,args,onLine,env,task,cwd) {
  if (exe !== tool('yt-dlp')) return run(exe,args,onLine,env,task,cwd);
  return ytdlp.attempt(program => run(program,args,onLine,env,task,cwd),{signal:task?.controller?.signal,
    onUpdate:() => { if (task) task.message = 'O site mudou. Atualizando o baixador de vídeos…'; }});
}
function whisperPath() {
  const candidates = [
    path.join(TOOLS, 'whisper', 'whisper-cli.exe'),
    path.join(TOOLS, 'whisper', 'Release', 'whisper-cli.exe')
  ];
  return candidates.find(fs.existsSync) || 'whisper-cli';
}
function json(res, code, value) {
  if(code>=500)require('./support-log').log('api',new Error(String(value?.error||'HTTP '+code)));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
function parseBody(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', part => {
      if (data === null) return;
      data = part.length > limit - data.length ? null : data + part;
    });
    req.on('end',() => {
      if (data === null) return reject(new Error('Requisição muito grande.'));
      try {
        const value = JSON.parse(data || '{}');
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Objeto JSON esperado.');
        resolve(value);
      } catch { reject(new Error('Dados inválidos.')); }
    });
    req.on('error', reject);
  });
}
async function probeWhisperVulkan(folder) {
  const executable = path.join(folder, 'whisper-cli.exe');
  if (!fs.existsSync(executable) || !fs.existsSync(path.join(folder, 'ggml-vulkan.dll'))) {
    throw new Error('O pacote Vulkan está incompleto. Reinstale a versão atualizada do Cortes Automáticos.');
  }
  const model = await prepareModel(path.join(DATA,'caption-models'),await speechModel(videoEnhancementOptions()),new AbortController().signal,()=>{});
  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cortes-vulkan-probe-'));
  const probe = { controller: new AbortController() };
  const timeout = setTimeout(() => {
    probe.controller.abort(new Error('O teste da GPU Vulkan demorou demais.'));
    stopVideoProcess(probe.child);
  }, 45000);
  try {
    const audio = path.join(temp, 'amostra.wav');
    const output = path.join(temp, 'transcricao');
    await run(tool('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono',
      '-t', '1', '-c:a', 'pcm_s16le', 'amostra.wav'], null, null, probe, temp);
    let usedVulkan = false;
    await runLocalTranscription(model, audio, output, ['-l', 'pt', '-t', '1', '-otxt'], line => {
      if (/whisper_backend_init_gpu: using Vulkan\d* backend/i.test(line)) usedVulkan = true;
    }, probe, executable);
    if (!usedVulkan) throw new Error('O Whisper abriu, mas a transcrição de teste não usou a GPU Vulkan.');
    await fs.promises.access(output + '.txt');
  } finally {
    clearTimeout(timeout);
    await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

function whisperGpu(settings) {
  const useVulkan = Boolean(diag ? (settings.whisperVulkan!==false || processingPreferences().profile === 'fast') && diag.plan().gpu : settings.whisperVulkan || processingPreferences().profile === 'fast');
  const folder = settings.vulkanDir || path.join(TOOLS,'whisper-vulkan','1.9.5');
  const binary = path.join(folder,'whisper-cli.exe');
  const available = useVulkan && path.isAbsolute(folder) && fs.existsSync(binary) && fs.existsSync(path.join(folder,'ggml-vulkan.dll'));
  return {useVulkan,binary:available ? binary : null};
}

// Shows what speech.exe reports while Whisper runs.
function whisperEvents(task,onProgress) {
  return event => {
    if (event.event === 'progress') onProgress?.(event.percent);
    else if (event.event === 'gpu-failed') {
      require('./support-log').log('whisper-gpu',new Error(event.message),task.percent,task.audioPart,task.audioTotal);
      task.message = 'Vulkan indisponível. Tentando transcrever pela CPU…';
    } else if (event.event === 'backend') {
      diag.active(event.gpu ? (event.confirmed?'Whisper · GPU Vulkan confirmada':'Whisper · GPU sem confirmação')
        : event.wanted ? 'Whisper · CPU após falha da GPU' : 'Whisper · CPU');
    }
  };
}

async function transcribeWithOptionalGpu(model,audio,output,options,onLine,task,settings,onBackend) {
  diag?.interrupt();
  const {useVulkan,binary} = whisperGpu(settings);
  if (binary) {
    let gpuSeen = false;
    try {
      await runLocalTranscription(model,audio,output,options,line => {
        if (/whisper_backend_init_gpu: using Vulkan\d* backend/i.test(line)) gpuSeen = true;
        onLine?.(line);
      },task,binary);
      diag?.active(gpuSeen?'Whisper · GPU Vulkan confirmada':'Whisper · GPU sem confirmação');
      onBackend?.(gpuSeen ? 'Whisper · GPU Vulkan' : 'Whisper · GPU sem confirmação');
      return;
    } catch (error) {
      task.controller.signal.throwIfAborted();
      require('./support-log').log('whisper-gpu',error,task.percent,task.audioPart,task.audioTotal);
      task.message='Tentando a transcrição pela CPU…';
      onLine?.('Vulkan indisponível. Tentando transcrever pela CPU…');
    }
  }
  diag?.active(useVulkan?'Whisper · CPU após falha da GPU':'Whisper · CPU');
  onBackend?.(useVulkan ? 'Whisper · CPU (Vulkan indisponível)' : 'Whisper · CPU');
  return runLocalTranscription(model,audio,output,[...options,'--no-gpu'],onLine,task);
}

async function runLocalTranscription(model, audio, output, options, onLine, task, executable = whisperPath()) {
  const sources = Array.isArray(audio) ? audio : [audio];
  const destinations = Array.isArray(output) ? output : [output];
  const argumentsFor = (modelArg,inputs,outputs) => ['-m',modelArg,...inputs.flatMap(file => ['-f',file]),
    ...options,...outputs.flatMap(file => ['-of',file])];
  const needsRelativePaths = process.platform === 'win32' && [model,...sources,...destinations].some(file => /[^\x20-\x7e]/.test(file));
  if (!needsRelativePaths) return run(executable,argumentsFor(model,sources,destinations),onLine,null,task);

  // Some Windows builds of whisper.cpp cannot open Unicode paths passed on the command line.
  const cwd = path.dirname(sources[0]);
  let modelArg = path.relative(cwd, model);
  if (path.isAbsolute(modelArg) || /[^\x20-\x7e]/.test(modelArg)) {
    modelArg = path.basename(model);
    const stagedModel = path.join(cwd, modelArg);
    if (!fs.existsSync(stagedModel)) {
      try { await fs.promises.link(model, stagedModel); }
      catch { await fs.promises.copyFile(model, stagedModel); }
    }
  }
  return run(executable,argumentsFor(modelArg,sources.map(file => path.basename(file)),destinations.map(file => path.basename(file))),onLine,null,task,cwd);
}

async function transcriptionAudioDuration(audio,task) {
  let length = '';
  await run(tool('ffprobe'), ['-v','error','-show_entries','format=duration','-of','csv=p=0',audio],
    line => { length += line; }, null, task);
  const duration = Number(length);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Não consegui medir a duração do áudio.');
  return duration;
}

async function transcribeParakeet(model,audio,threads,task,onProgress,checkpoint = {}) {
  const executable = path.join(path.dirname(whisperPath()),'parakeet-cli.exe');
  if (!fs.existsSync(executable)) throw new Error('O Parakeet não está disponível nesta instalação. Reinstale o Cortes Automáticos.');
  const duration = await transcriptionAudioDuration(audio,task);

  const words = [];
  // Limita a memória por trecho. A sobreposição dá contexto nas fronteiras.
  const block = duration <= 30.1 ? duration : 26;
  const cache = resumeChunks(checkpoint.file,JSON.stringify(['parakeet',duration,checkpoint.source]));
  const signal = task.controller.signal;
  // O binário aceita caminhos relativos curtos mesmo com acentos na pasta do usuário.
  const scratch = await fs.promises.mkdtemp(path.join(os.tmpdir(),'cortes-parakeet-'));
  const part = path.join(scratch,'audio.wav');
  const localModel = path.join(scratch,'parakeet.bin');
  const output = path.join(scratch,'transcricao');
  try {
    try { await fs.promises.link(model,localModel); }
    catch { await fs.promises.copyFile(model,localModel); }
    for (let index = 0; index*block < duration; index++) {
      signal.throwIfAborted();
      const start = index*block, end = Math.min(start+block,duration);
      const offset = Math.max(0,start-2);
      const span = Math.min(end+2,duration)-offset;
      let partWords = cache.get(index);
      if (!Array.isArray(partWords)) {
        await run(tool('ffmpeg'), ['-v','error','-y','-ss',String(offset),'-i',audio,'-t',String(span),
          '-c:a','pcm_s16le',part], null, null, task);
        const result = parakeetWordReader();
        let sawSegments = false;
        await runLocalTranscription(localModel,part,output,['-t',String(threads),'-ng','-ps'],line => {
          if (/^\s*Segments \(\d+\):/.test(line)) sawSegments = true;
          result.push(line);
        },task,executable);
        if (!sawSegments) throw new Error('O Parakeet não retornou os tempos das palavras.');
        signal.throwIfAborted();
        partWords = result.words;
        cache.save(index,partWords);
      }
      for (const word of partWords) {
        const midpoint = offset + (word.start+word.end)/2;
        const wordEnd = Math.min(duration,offset+Math.max(word.end,word.start+.04));
        const wordStart = offset+word.start;
        if (midpoint >= start && midpoint < end && wordEnd > wordStart) {
          words.push({start:wordStart,end:wordEnd,text:word.text});
        }
      }
      onProgress(Math.round(end/duration*100));
    }
    return {duration,words,phrases:groupCaptionWords(words)};
  } finally {
    await fs.promises.rm(scratch,{recursive:true,force:true,maxRetries:4});
  }
}

async function transcribeWhisperBlocks(model,audio,threads,task,onProgress,settings,{file,source,modelId,language,splitWords,pcmDuration,pcmPlan}) {
  const signal = task.controller.signal;
  const duration = pcmDuration>0 ? pcmDuration : await transcriptionAudioDuration(audio,task);
  const block = 180, overlap = 3;
  const chunked = duration > block;
  const signature = JSON.stringify(['whisper',duration,source,modelId,language,splitWords,block,overlap,...WHISPER_SEARCH]);
  const planned=diag ? (pcmPlan ?? await require('./speech-cache.cjs').plan(duration,signal)) : null;
  const available = planned?.length ?? Math.ceil(duration/block);
  const batchSize = available >= (diag?2:3) ? (diag ? (lowMemory()?1:diag.plan().batch) : 4) : 1;
  const audioDir = path.dirname(audio);
  const cues = [], nativeBlocks=[], backends = new Set();
  const options = ['-l',language,'-t',String(threads),...WHISPER_SEARCH,'-oj','--print-progress'];
  if (splitWords) options.push('--max-len','1','--split-on-word');
  if (diag) {
    diag.interrupt();
    const gpu = whisperGpu(settings);
    try {
      return await require('./speech-cache.cjs').transcribe({audio,duration,batch:batchSize,model,options,splitWords,signature,
        checkpoint:file,useGpu:gpu.useVulkan,gpuExe:gpu.binary,cpuExe:whisperPath()},run,task,whisperEvents(task,onProgress));
    } catch (error) {
      signal.throwIfAborted();
      if (error.whisper) throw error;
      require('./support-log').log('whisper-rust',error,task.percent,task.audioPart,task.audioTotal);
    }
  }
  // Opened after the native attempt so the fallback keeps the blocks it finished.
  const cache = resumeChunks(file,signature);
  for (let index = 0; index < available; index += batchSize) {
    signal.throwIfAborted();
    const batch = [];
    for (let i = index; i < Math.min(available,index+batchSize); i++) {
      const {start,end,offset,span}=planned?.[i] ?? {
        start:i*block,end:Math.min((i+1)*block,duration),offset:Math.max(0,i*block-overlap),
        span:Math.min((i+1)*block+overlap,duration)-Math.max(0,i*block-overlap)
      };
      const cached = cache.get(i);
      const inputFile = chunked ? path.join(audioDir,'bloco-'+i+'.wav') : audio;
      const output = path.join(audioDir,'transcricao-'+i);
      batch.push({i,start,end,offset,span,inputFile,output,cached});
    }
    const pending = batch.filter(item => !Array.isArray(item.cached?.cues));
    if (pending.length) {
      let sliced=false;
      if(diag && chunked){
        for(const item of pending)fs.rmSync(item.inputFile,{force:true});
        try{
          await require('./speech-cache.cjs').slice(audio,pending.map(item=>item.i),signal);
          sliced=true;
        }catch{signal.throwIfAborted()}
      }
      for (const item of pending) {
        fs.rmSync(item.output+'.json',{force:true});
        if (chunked && !sliced) await run(tool('ffmpeg'),['-v','error','-y','-ss',String(item.offset),'-i',audio,'-t',String(item.span),
          '-c:a','pcm_s16le',item.inputFile],null,null,task);
      }
      let backend, failure, finished = 0;
      try {
        await transcribeWithOptionalGpu(model,pending.map(item => item.inputFile),pending.map(item => item.output),options,line => {
          if (/output_json: saving output to/i.test(line)) finished = Math.min(pending.length-1,finished+1);
          const progress = line.match(/progress\s*=\s*(\d+)%/i);
          const item = pending[finished];
          if (progress && item) onProgress((item.start+(item.end-item.start)*Number(progress[1])/100)/duration*100);
          if (line.startsWith('Vulkan indisponível')) { finished = 0; task.message = line; }
        },task,settings,name => { backend = name.replace(/^Whisper · /,''); });
      } catch (error) { failure = error; }
      let parsed;
      if (diag && !failure) {
        signal.throwIfAborted();
        parsed=await require('./speech-cache.cjs').transcriptions(pending.map(item=>item.output+'.json'),signal)
          .catch(()=>{signal.throwIfAborted()});
      }
      for (const [index,item] of pending.entries()) {
        try {
          let rows=parsed?.[index];
          if (!rows) {
            const output=JSON.parse(fs.readFileSync(item.output+'.json','utf8'));
            if (!Array.isArray(output.transcription) && !Array.isArray(output.segments)) throw new Error('Formato de transcrição inválido.');
            rows=segmentArray(output);
          }
          item.cached = {backend,cues:rows};
          cache.save(item.i,item.cached);
        } catch (error) {
          if (!failure && !signal.aborted) throw new Error('Não consegui ler a transcrição do bloco ' + (item.i+1) + '.',{cause:error});
        }
      }
      if (failure) throw failure;
      signal.throwIfAborted();
      if (chunked) for (const item of pending) fs.rmSync(item.inputFile,{force:true});
    }
    for (const {cached,start,end,offset} of batch) {
      if (cached.backend) backends.add(cached.backend);
      if(diag)nativeBlocks.push({start,end,offset,cues:cached.cues});
      else if (!chunked) cues.push(...cached.cues);
      else for (const cue of cached.cues) {
        const midpoint = offset+(cue.start+cue.end)/2;
        const from = offset+cue.start, to = Math.min(duration,offset+cue.end);
        if (midpoint >= start && midpoint < end && to > from) cues.push({start:from,end:to,text:cue.text});
      }
      onProgress(end/duration*100);
    }
  }
  const stitched=diag ? await require('./speech-cache.cjs').stitch(nativeBlocks,duration,chunked,splitWords,signal) : {cues};
  return {...stitched,backend:[...backends].join(' / ')};
}

function cloudCaptionProvider(modelId) {
  if (modelId === GROQ_CAPTIONS) return {key:globalThis.CORTES_GROQ_CAPTIONS_KEY,missing:MISSING_GROQ_KEY,transcribe:transcribeGroqChunk};
  if (modelId === DEEPGRAM_CAPTIONS) return {key:globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY,missing:MISSING_DEEPGRAM_KEY,transcribe:transcribeDeepgramChunk};
  return null;
}

async function transcribeCloud(audio,task,onProgress,preferWordTimes,modelId,checkpoint = {}) {
  const {key,missing,transcribe} = cloudCaptionProvider(modelId);
  if (!key) throw new Error(missing);
  const signal = task.controller.signal;
  const duration = await transcriptionAudioDuration(audio,task);
  // Mesmo em PCM, dez minutos mono a 16 kHz ficam abaixo de 25 MB.
  const block = 600;
  const chunked = duration > block;
  const segments = [], captionSegments = [];
  const cache = resumeChunks(checkpoint.file,JSON.stringify([modelId,duration,preferWordTimes,checkpoint.source]));
  const scratch = await fs.promises.mkdtemp(path.join(path.dirname(audio),'groq-'));
  const part = path.join(scratch,'trecho.flac');
  try {
    for (let start = 0; start < duration; start += block) {
      const end = Math.min(start+block,duration);
      const offset = Math.max(0,start-2);
      const span = Math.min(end+2,duration)-offset;
      signal.throwIfAborted();
      const index = start/block;
      let response = cache.get(index);
      if (!response) {
        await run(tool('ffmpeg'),['-v','error','-y','-ss',String(offset),'-i',audio,'-t',String(span),
          '-vn','-ac','1','-ar','16000','-c:a','flac',part],null,null,task);
        const bytes = await fs.promises.readFile(part,{signal});
        response = await transcribe(bytes,{key,signal,wordTimes:preferWordTimes || chunked});
        cache.save(index,response);
      }
      const withinBlock = items => items.flatMap(item => {
        const midpoint = offset+(item.start+item.end)/2;
        const wordStart = offset+item.start, wordEnd = Math.min(duration,offset+item.end);
        return midpoint >= start && midpoint < end && wordEnd > wordStart
          ? [{start:wordStart,end:wordEnd,text:item.text}] : [];
      });
      const rawWords = withinBlock(response.words);
      const rawSegments = withinBlock(response.segments);
      const phrases = (chunked && rawWords.length) || !rawSegments.length ? groupCaptionWords(rawWords) : rawSegments;
      segments.push(...phrases);
      captionSegments.push(...(preferWordTimes && rawWords.length ? rawWords : phrases));
      onProgress(Math.round(end/duration*100));
    }
    return {duration,segments,captionSegments};
  } finally {
    await fs.promises.rm(scratch,{recursive:true,force:true,maxRetries:4});
  }
}

// New limits may leave the title or the description without support in the speech.
function retitle(clip,segments) {
  const {title,description,reason,grounding,evidence} = groundClip(clip,segments);
  Object.assign(clip,{title:grounding === 'neutral' ? openingTitle(clip,segments) || reviewTitle(clip,segments) : title,description,reason,grounding,evidence});
}

// Depois da revisão vale o título que a pessoa viu na tela, seja dela ou sugerido.
function exportTitle(clip,captions,segments,reviewed) {
  if (reviewed && clip.title) return clip.title;
  if (clip.titleEdited || clip.grounding && clip.grounding !== 'neutral' || !clip.grounding && clip.title) return clip.title;
  const source = captions?.words?.length ? captions.words : captions?.cues?.length ? captions.cues : segments;
  return reviewTitle(clip,source,segments);
}

function slug(s) {
  return (s || 'video').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'video';
}
function timecode(n) {
  const ms = Math.max(0, Math.round(n * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), milli = ms % 1000;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(milli).padStart(3,'0')}`;
}
function fromTime(v) {
  if (typeof v === 'number') return v;
  const n = String(v || '').split(':').reduce((a, x) => a * 60 + parseFloat(x.replace(',', '.')), 0);
  return Number.isFinite(n) ? n : 0;
}
function segmentArray(data) {
  const list = data.transcription || data.segments || data.result || [];
  return list.map(s => ({
    start: fromTime(s.timestamps?.from ?? s.start ?? s.offsets?.from / 1000),
    end: fromTime(s.timestamps?.to ?? s.end ?? s.offsets?.to / 1000),
    text: String(s.text || '').trim(),
    ...(s.tokens && {tokens:s.tokens})
  })).filter(s => s.end > s.start && s.text);
}
function mergeSpeechSegments(segments){const merged=[];for(const seg of segments){const last=merged.at(-1);if(last&&seg.start-last.end<0.9&&last.text.split(' ').length<24&&!/[.!?…][\"'’”)]?$/.test(last.text)){last.end=seg.end;last.text+=` ${seg.text}`;}else merged.push({...seg});}return merged;}
function snapToSpeech(value, segments, side) {
  const options = segments.map(s => side === 'start' ? s.start : s.end);
  let nearest = value, delta = Infinity;
  for (const option of options) {
    const d = Math.abs(option - value);
    if (d < delta) { nearest = option; delta = d; }
  }
  return delta <= 9 ? nearest : value;
}
function parseModelJson(text) {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('O modelo não retornou uma lista de cortes válida.');
  return JSON.parse(text.slice(start, end + 1));
}
async function rankingErrorDetail(response) {
  try {
    const {error} = await response.json();
    const message = typeof error === 'string' ? error : error?.message;
    return typeof message === 'string' ? message.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
  } catch { return ''; }
}

// Small models can ramble in `reason` until the answer is cut off, so its length is capped.
function rankingFormat(prompt,singleClip) {
  const [first,last] = prompt.includes('"start_id":inteiro') ? ['start_id','end_id'] : prompt.includes('{"first":1,"last":5') ? ['first','last'] : [];
  if (!first) return 'json';
  return {type:'object',required:['clips'],properties:{clips:{type:'array',...(singleClip ? {minItems:1,maxItems:1} : {}),items:{type:'object',required:[first,last,'score','reason'],
    properties:{[first]:{type:'integer',minimum:0},[last]:{type:'integer',minimum:0},score:{type:'number'},reason:{type:'string',maxLength:200}}}}}};
}

async function requestClipRanking(ai, messages, signal, maxTokens = 1400, localMaxTokens = 1800) {
  const isApi = ai.provider === 'api';
  const endpoint = isApi ? ai.apiEndpoint.replace(/\/+$/, '') + '/chat/completions' : OLLAMA_URL + '/api/chat';
  const headers = { 'Content-Type': 'application/json' };
  if (isApi) headers.Authorization = 'Bearer ' + globalThis.CORTES_AI_API_KEY;
  const requestBody = isApi
    ? { model: ai.model, stream: false, response_format: { type: 'json_object' }, messages, temperature: 0.15, max_tokens: maxTokens }
    // Sampling made equal requests pick different clips.
    : { model: ai.model, stream: false, think: false, messages, options: { ...ollamaPerformanceOptions(ai.model), temperature: 0, num_predict: localMaxTokens } };
  let contextLimit;
  if (!isApi) {
    contextLimit = rankingContext(messages,localMaxTokens,ai.plannedContext || requestBody.options.num_ctx,false);
    requestBody.options.num_ctx = rankingContext(messages,localMaxTokens,contextLimit,
      processingPreferences().adaptiveContext !== false && !ai.forceRankingContext);
    // Keep the shortlist and its contextual review on the same model allocation.
    if(ai.sharedContext) requestBody.options.num_ctx=Math.max(requestBody.options.num_ctx,Math.min(4096,contextLimit));
    // A smaller context makes Ollama load the whole model again, so one analysis never shrinks it.
    if (ai.diagnostics?.rankingContext) requestBody.options.num_ctx = Math.max(requestBody.options.num_ctx,Math.min(ai.diagnostics.rankingContext,contextLimit));
    if (ai.diagnostics) ai.diagnostics.rankingContext = Math.max(ai.diagnostics.rankingContext || 0,requestBody.options.num_ctx);
    if (!ai.rankingWithoutFormat) requestBody.format = ai.format || rankingFormat(messages[0]?.content || '',ai.singleClip);
  }
  if (!isApi && Number.isInteger(ai.seed)) requestBody.options.seed = ai.seed;
  const send = () => {
    if (!isApi) ai.onModelUsed?.(ai.model);
    if (!isApi) return localAi.post(endpoint,requestBody,signal);
    return fetch(endpoint,{method:'POST',headers,body:JSON.stringify(requestBody),signal:AbortSignal.any([signal,AbortSignal.timeout(300000)])});
  };
  let response = await send();
  if (!response.ok) {
    let detail = await rankingErrorDetail(response);
    const memoryError = /out of memory|not enough (?:available )?(?:system )?memory|requires more (?:system )?memory|failed to allocate|cannot allocate memory/i.test(detail);
    if (requestBody.format && response.status === 500 && !memoryError) {
      // Keep the same input and settings. The parser still validates the model's JSON.
      delete requestBody.format;
      ai.onRankingRetry?.();
      response = await send();
      if (response.ok) ai.rankingWithoutFormat = true;
      else detail = await rankingErrorDetail(response) || detail;
    }
    if (!response.ok) {
      const provider = isApi ? 'A API' : 'Ollama';
      const explanation = detail ? '. Detalhe: ' + detail : '.';
      throw new Error(provider + ' falhou ao analisar a transcrição (HTTP ' + response.status + ')' + explanation);
    }
  }
  let payload;
  try { payload = await response.json(); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!isApi && ai.diagnostics) {
    for (const [field,key] of [['load_duration','ollamaLoadNs'],['prompt_eval_duration','ollamaPromptNs'],
      ['eval_duration','generationNs'],['eval_count','tokens']]) {
      if (Number.isFinite(payload?.[field]) && payload[field] > 0) ai.diagnostics[key] = (ai.diagnostics[key] || 0) + payload[field];
    }
  }
  if (!isApi && !ai.forceRankingContext && requestBody.options.num_ctx < contextLimit &&
      (payload?.prompt_eval_count >= requestBody.options.num_ctx-256 || payload?.done_reason === 'length')) {
    ai.onRankingRetry?.();
    return requestClipRanking({...ai,forceRankingContext:true},messages,signal,maxTokens,localMaxTokens);
  }
  return isApi ? payload?.choices?.[0]?.message?.content : payload?.message?.content;
}

async function prepareSemanticScores(ai,queries,signal) {
  ai.onSemantic?.();
  try {
    const scores = await semanticFeedback({file:embeddingCache,examples:ai.feedbackExamples,queries,signal});
    if (scores) ai.diagnostics.feedbackSearch = 'Memória por significado · Qwen3-Embedding';
    return scores;
  } catch(error) {
    signal.throwIfAborted();
    ai.diagnostics.feedbackSearch = 'Memória por palavras · busca semântica indisponível';
    console.warn('Busca semântica indisponível:',error.message);
    return null;
  }
}

async function requestRankingItems(ai,messages,signal,key,scores,maxTokens,localMaxTokens,index) {
  signal.throwIfAborted();
  const guided = guideRanking(messages,ai.provider === 'ollama' ? ai.feedbackExamples : null,scores);
  messages = guided.messages;
  const extra = (ai.moments ? ' Dê prioridade a reações, humor, mudança de emoção, conflitos, jogadas e surpresas com preparação e consequência. Evite trechos que entreguem o desfecho na primeira frase. Explique sua escolha usando evidências da fala.' : '') + (ai.hook ? ' O título deve ser um gancho curto e chamativo, fiel ao que é dito.' : '') +
    (ai.request ? ' Pedido especial do criador, a respeitar quando a transcrição permitir: ' + ai.request : '');
  if (extra) messages = messages.map(message => message.role === 'system' ? {...message,content:message.content + extra} : message);
  const fingerprint = ai.rankingCache && createHash('sha256').update(JSON.stringify(messages)).digest('hex');
  const saved = ai.rankingCache?.get(index);
  if (saved?.fingerprint === fingerprint && Array.isArray(saved?.items)) {
    if (saved.items.length) for (const id of guided.ids) ai.usedFeedback.add(id);
    return saved.items;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const prompt = attempt ? [{...messages[0], content:messages[0].content +
      '\nRetorne somente um objeto JSON válido. Limite a lista a uma entrada. Use frases curtas e escape aspas dentro dos textos.'}, ...messages.slice(1)] : messages;
    const text = await requestClipRanking(ai,prompt,signal,maxTokens,localMaxTokens);
    let parsed;
    try { parsed = parseModelJson(typeof text === 'string' ? text : ''); }
    catch { continue; }
    if (!Array.isArray(parsed?.[key])) continue;
    const items = parsed[key].filter(item => item && typeof item === 'object' && !Array.isArray(item));
    signal.throwIfAborted();
    ai.rankingCache?.save(index,{fingerprint,items});
    if (items.length) for (const id of guided.ids) ai.usedFeedback.add(id);
    return items;
  }
  return null;
}

const editorialEvidence = 'Use somente acontecimentos sustentados pela transcrição. Em gameplay, priorize a ação da partida e as reações a ela. Dúvida, repetição ou reclamação sobre OBS, FPS, microfone e configuração da transmissão sem resolução não formam um desfecho. Pule trechos que só mostrem essa preparação.';

const oneStory = 'Cada corte traz uma história só. Quando o assunto muda, o corte acaba, e a próxima história é outro corte.';
const titleGuidance = 'title: ache a fala que mais desperta curiosidade, de preferência a que apresenta o problema, e nunca a que conta o final. Copie as palavras dela na mesma ordem. Você pode tirar palavras para ficar entre 20 e 70 caracteres, sem trocar nem acrescentar nenhuma. description: copie uma ou duas falas inteiras que apresentam a situação, com até 180 caracteres. tags: de 1 a 3 assuntos de uma palavra.';

function endsInSetupQuestion(speech) {
  const last = speech.at(-1);
  if (!last) return false;
  const asksForHelp = /\b(?:como|o que)\b.*\b(?:faço|fazer|resolvo|resolver|melhoro|melhorar|arrumo|arrumar|ajusto|ajustar|configuro|configurar)\b.*\?["'”’)]?\s*$/iu;
  const streamingSetup = /\b(?:obs studio|(?:abri|abrir|iniciei|iniciar|configurar) (?:a|o|uma|um) (?:live|transmissão|stream|obs)|fps (?:caiu|desceu|baixou|tá caindo))\b/iu;
  return asksForHelp.test(last.text) && speech.some(segment => segment.end >= last.end-25 && streamingSetup.test(segment.text));
}

function checkRankingResponses(candidates, invalid) {
  if (!candidates.length && invalid) {
    throw new Error('A IA enviou respostas incompletas ao sugerir cortes. O vídeo original foi guardado. Tente gerar novamente ou selecione outro modelo.');
  }
}

const maxCutGuidance = 'Modo Máximo. Inclua todos os momentos independentes com gancho, contexto e desfecho. Não preencha a lista por obrigação. Na escala de 0 a 100, use 65 ou mais para um corte publicável.';

function replayTimeline(heatmap) {
  if (!Array.isArray(heatmap)) return [];
  const points = [];
  let peak = 0;
  for (const item of heatmap) {
    const start = Number(item?.start_time), end = Number(item?.end_time), value = Number(item?.value);
    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(value) ||
        start < 0 || end <= start || value < 0) continue;
    points.push({start,end,value});
    peak = Math.max(peak,value);
  }
  return peak ? points.sort((a,b) => a.start-b.start).map(({start,end,value}) => ({start,end,score:100*value/peak})) : [];
}

function replayScore(heatmap,start,end) {
  let total = 0, weighted = 0;
  for (const point of heatmap) {
    if (point.start >= end) break;
    const seconds = Math.min(end,point.end)-Math.max(start,point.start);
    if (seconds <= 0) continue;
    total += seconds;
    weighted += seconds*point.score;
  }
  return total > 0 ? Math.min(100,Math.round(weighted/total)) : undefined;
}

function replayHint(heatmap,start,end) {
  const peaks = [];
  for (const point of heatmap) {
    if (point.start >= end) break;
    const from = Math.max(point.start,start), to = Math.min(point.end,end);
    if (point.score < 75 || to-from < 1) continue;
    const previous = peaks.at(-1);
    if (previous && from <= previous.end+1) {
      previous.end = Math.max(previous.end,to);
      previous.score = Math.max(previous.score,point.score);
    } else peaks.push({start:from,end:to,score:point.score});
  }
  if (!peaks.length) return '';
  const times = peaks.sort((a,b) => b.score-a.score).slice(0,4).sort((a,b) => a.start-b.start)
    .map(({start,end}) => start.toFixed(1)+'–'+end.toFixed(1)+' s');
  return '\nFaixas Mais reproduzidos do YouTube neste bloco: '+times.join(', ')+'.';
}

async function rankClips(segments, duration, count, ai, onProgress, heatmap, sourceDuration, signal) {
  if (!segments.length) throw new Error('A transcrição não trouxe falas suficientes para sugerir cortes.');
  const videoEnd = sourceDuration || segments.at(-1).end;
  const automatic = count === 'max';
  const dense = automatic || (ai.openRanges && count > 3);
  const limitPerBlock = dense ? 5 : 3;
  const chunkSeconds = dense ? Math.max(210,duration*3) : 600;
  const overlap = dense ? Math.max(30,duration/2) : 30;
  const chunks = [];
  const ranges = ai.openRanges || [{start:Math.max(0,segments[0].start-1),end:videoEnd}];
  for (const range of ranges) {
    for (let start = range.start; start < range.end; start += chunkSeconds - overlap) {
      const stop = Math.min(range.end, start + chunkSeconds);
      const inside = timeline.overlap(segments,start,stop);
      if (inside.length && stop-start >= 15) chunks.push({start,end:stop,inside});
      // The next overlapping window would repeat the tail already covered.
      if (stop >= range.end) break;
    }
  }
  const candidates = [];
  let invalid = false;
  const scores = ai.semanticSearch && chunks.length ? await prepareSemanticScores(ai,chunks.map(chunk =>
    chunk.inside.map(segment => segment.text).join(' ')),signal) : null;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const byId = ai.provider==='ollama' && Boolean(ai.plannedContext);
    const singleClip = byId && count === 1 && !ai.openRanges && chunks.length === 1 &&
      chunk.end - chunk.start <= 180 && /^qwen3\.5:9b(?:-q8_0)?$/i.test(ai.model);
    const seconds = value => byId ? Number(value.toFixed(2)) : value.toFixed(2);
    const transcript = chunk.inside.map((s,id) => `${byId?'#'+id+' ':''}${seconds(s.start)}–${seconds(s.end)}: ${s.text}`).join('\n');
    const system = singleClip
      ? `Escolha um único corte independente em português de 15 a ${duration} segundos. Prefira gancho forte, humor, surpresa, conflito ou revelação com conclusão. ${editorialEvidence} Retorne apenas JSON {"clips":[{"start_id":inteiro,"end_id":inteiro,"score":0,"reason":"evento concreto e desfecho em até 14 palavras"}]}. Nota de 0 a 100. Mesmo em explicações ou relatos, selecione a melhor sequência real disponível. Se faltar contexto, atribua nota baixa e indique a limitação. Nunca invente falas.`
      : `Você é um editor de vídeos curtos. Analise uma transcrição em português com tempos absolutos em segundos e selecione momentos que funcionem como cortes independentes. Prefira reações fortes, humor, surpresa, conflito, revelação, opinião marcante ou uma história que tenha payoff. Evite conversa genérica, cumprimentos, anúncios, repetição e trechos sem conclusão. Comece com o gancho ou a frase imediatamente anterior que dá contexto. Termine depois da reação ou desfecho. Descarte cenas de passagem e falas genéricas. ${editorialEvidence} Na justificativa, diga qual acontecimento concreto tem valor e como ele termina. Se faltar um momento completo, sugira menos cortes. Os tempos precisam cair perto de falas completas. Retorne JSON válido no formato {"clips":[{"start":numero,"end":numero,"reason":"por que funciona como corte","score":0}]} com no máximo ${limitPerBlock} sugestões. Justifique com até 14 palavras. score é um número de 0 a 100. Duração desejada: ${duration} segundos; cada corte deve ter entre 15 e ${duration} segundos. Os limites desta parte do vídeo são ${chunk.start.toFixed(2)} e ${chunk.end.toFixed(2)} segundos. Não invente falas nem tempos fora desse intervalo. ${automatic ? maxCutGuidance : ''}`;
    const hints = ai.audioPeaks ? audioHint(ai.audioPeaks,chunk.start,chunk.end) : automatic ? replayHint(heatmap,chunk.start,chunk.end) : '';
    const messages = [{role:'system',content:system},{role:'user',content:'Transcrição:\n'+transcript+hints}];
    if(byId)messages[0].content=system.replace('"start":numero,"end":numero','"start_id":inteiro,"end_id":inteiro')+
      ' '+require('./editorial.cjs').instructions;
    if(ai.diagnostics && singleClip)ai.diagnostics.compactRanking=true;
    const rankingAI = singleClip ? {...ai,singleClip} : ai;
    const ask = prompt => requestRankingItems(rankingAI,prompt,signal,'clips',scores?.[i],dense ? 840 : 520,singleClip ? 192 : dense ? 960 : 620,i);
    let items = await ask(messages);
    if(byId&&items?.length){
      const {resolve}=require('./model-engine.cjs');
      let resolved=await resolve(chunk.inside,items);
      if(!resolved.length){
        // The model sometimes answers with seconds. Equal requests repeat the mistake, and so does showing it.
        ai.onRankingRetry?.();
        items=await ask([messages[0],{...messages[1],content:messages[1].content+
          `\nHá somente as falas #0 a #${chunk.inside.length-1}. start_id e end_id são os números após #, nunca os segundos.`}]);
        resolved=items?.length ? await resolve(chunk.inside,items) : [];
      }
      if(!resolved.length)throw Error('A IA sugeriu identificadores de fala inválidos. Refaça a análise.');
      items=resolved;
    }
    if (!items) invalid = true;
    for (const item of (items || []).slice(0,limitPerBlock)) {
      let start = Number(item.start), end = Number(item.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
          end <= chunk.start || start >= chunk.end) continue;
      start = Math.max(chunk.start, snapToSpeech(start, chunk.inside, 'start'));
      end = Math.min(chunk.end, snapToSpeech(end, chunk.inside, 'end'));
      if (end <= start) continue;
      ({start,end} = checks.fixed({start,end},duration,videoEnd,chunk.inside));
      start = Math.max(chunk.start,start); end = Math.min(chunk.end,end);
      if (end - start < 15) continue;
      const speech = chunk.inside.filter(segment => segment.start < end && segment.end > start);
      if (!speech.length || endsInSetupQuestion(speech)) continue;
      const actualText = speech.map(segment => segment.text).join(' ').trim();
      if (!actualText) continue;
      candidates.push({
        start: Math.max(0, start), end: Math.min(videoEnd, end),
        title: modelText(item.title,90) || 'Momento destacado',
        description: modelText(item.description,220), tags: clipTags(item.tags),
        reason: String(item.reason || 'Momento selecionado pela IA local.').slice(0, 300),
        quote: actualText.slice(0, 220),
        text: actualText.slice(0, 220),
        score: Math.max(0, Math.min(100, Number(item.score) || 0))
      });
    }
    onProgress?.(i + 1, chunks.length);
  }
  checkRankingResponses(candidates,invalid);
  return selectRankedClips(candidates,count,heatmap,5,ai,signal);
}

function audioHint(peaks,start,end) {
  const times = (peaks || []).filter(t => t >= start && t < end);
  return times.length ? '\nPicos de energia do áudio em segundos: ' + times.join(', ') +
    '. Use apenas como pistas. Confirme o contexto e o desfecho nas falas.' : '';
}

async function selectRankedClips(candidates, count, heatmap, overlapTolerance, ai, signal) {
  const automatic = count === 'max';
  for (const candidate of candidates) {
    candidate.aiScore = candidate.score;
    candidate.heatmapScore = replayScore(heatmap,candidate.start,candidate.end);
    if (candidate.heatmapScore !== undefined) {
      candidate.score = Math.round(candidate.aiScore*.88 + candidate.heatmapScore*.12);
    }
  }
  // A weak moment only stays when there is nothing better to show.
  if (!automatic && candidates.some(c => c.aiScore >= 60)) candidates = candidates.filter(c => c.aiScore >= 60);
  if (automatic && !ai.provisional) {
    candidates = candidates.filter(({aiScore,heatmapScore}) => aiScore >= (heatmapScore >= 75 ? 55 : 65));
    if (!candidates.length) throw Object.assign(new Error('A IA não encontrou cortes com contexto e qualidade suficientes no modo Máximo.'),{code:'NO_CUTS'});
  }
  if (ai.trainedRanker) {
    for (const candidate of candidates) adjustRanking(candidate,ai.trainedRanker);
    ai.diagnostics.trainedRanking = 'Classificação treinada · ' + ai.trainedRanker.examples + ' cortes de treino';
  }
  candidates.sort((a,b) => (b.learnedScore ?? b.score)-(a.learnedScore ?? a.score));
  // Reserves replace a moment that the review finds weak.
  const limit = count + (ai.reserves || 0);
  const shortlist = candidates.slice(0,automatic ? 80 : Math.max(24,count*4));
  const allowedOverlap = automatic || ai.openRanges ? 0 : overlapTolerance;
  const related = ai.diverse && (automatic || count > 1) && shortlist.length > 1 ?
    await relatedClips(OLLAMA_URL,shortlist,ai.provider === 'ollama',signal,method => { ai.diagnostics.diversity = method; }) : null;
  const picked = [];
  const used = new Set();
  for (const applyDiversity of related ? [true,false] : [false]) {
    for (const [index,c] of candidates.entries()) {
      if (!automatic && picked.length >= limit) break;
      if (used.has(index) || picked.some(p => c.end > p.start + allowedOverlap && c.start < p.end - allowedOverlap)) continue;
      if (applyDiversity && (index >= shortlist.length || [...used].some(prior => related(prior,index)))) continue;
      picked.push(c);
      used.add(index);
    }
  }
  if (!picked.length) throw Object.assign(new Error(ai.openRanges
    ? 'A IA não encontrou outro trecho na duração escolhida.'
    : 'A IA não encontrou cortes válidos nesta transcrição. Tente outro modelo ou um vídeo com mais falas.'),{code:'NO_CUTS'});
  return picked.sort((a,b) => a.start-b.start);
}
function reviewContext(segments,{start,end}) {
  const excerpt = (from,to) => timeline.startsWithin(segments,from,to).map(s => s.text).join(' ');
  return {
    antes:excerpt(Math.max(0,start-25),start).slice(-300),
    depois:excerpt(end,end+25).slice(0,300)
  };
}

function sampleClipSpeech(segments, start, end, maxCharsPerPart) {
  const excerpts = [];
  for (let part = 0; part < 4; part++) {
    const from = start + (end - start) * part / 4;
    const to = start + (end - start) * (part + 1) / 4;
    const excerpt = timeline.startsWithin(segments,from,to)
      .map(segment => segment.text).join(' ').slice(0, maxCharsPerPart);
    if (excerpt) excerpts.push(Math.floor(from / 60) + ' min: ' + excerpt);
  }
  return excerpts.join('\n');
}

async function rankLongClips(segments, duration, count, ai, onProgress, heatmap, sourceDuration, signal) {
  if (!segments.length) throw new Error('A transcrição não trouxe falas suficientes para sugerir cortes.');
  const videoEnd = Number(sourceDuration) || segments.at(-1).end;
  if (videoEnd < duration) throw new Error('O vídeo tem menos de ' + duration / 60 + ' minutos. Escolha uma duração menor.');
  const ranges = ai.openRanges || [{start:0,end:videoEnd}];
  const windows = [];
  for (const range of ranges) {
    const lastStart = range.end - duration;
    const starts = [];
    for (let start = Math.min(Math.max(segments[0].start,range.start),lastStart); start <= lastStart; start += duration/2) {
      starts.push(start);
    }
    if (lastStart - starts.at(-1) > 30) starts.push(lastStart);
    for (const start of starts) {
      const from = Math.min(lastStart,Math.max(range.start,snapToSpeech(start,segments,'start')));
      const to = from + duration;
      const excerpts = sampleClipSpeech(segments,from,to,225);
      if (excerpts) windows.push({id:windows.length+1,start:from,end:to,excerpts});
    }
  }
  if (!windows.length) throw new Error('Não encontrei trechos falados para os cortes longos.');
  const candidates = [];
  const automatic = count === 'max';
  const system = 'Você é um editor de vídeos longos para YouTube. Cada opção é um trecho contínuo de ' + duration / 60 +
    ' minutos representado por amostras da transcrição em diferentes pontos. Avalie a coerência do tema e se o trecho tem contexto e desenvolvimento. Prefira trechos que funcionem como um vídeo independente. ' + editorialEvidence + ' Preserve os IDs e avalie todas as opções. Retorne apenas JSON no formato {"windows":[{"id":1,"title":"título em português","reason":"motivo em uma frase","score":85}]}. Use uma nota de 0 a 100 e nunca invente fatos.' + (automatic ? ' '+maxCutGuidance : '');
  let invalid = false;
  const batchSize = 2;
  const batches = Math.ceil(windows.length / batchSize);
  const scores = ai.semanticSearch ? await prepareSemanticScores(ai,Array.from({length:batches},(_,index) =>
    windows.slice(index*batchSize,(index+1)*batchSize).map(window => window.excerpts).join('\n')),signal) : null;
  for (let offset = 0; offset < windows.length; offset += batchSize) {
    signal.throwIfAborted();
    const batch = windows.slice(offset, offset + batchSize);
    const messages = [{role:'system',content:system},{role:'user',content:JSON.stringify(batch.map(window => ({
      id:window.id,amostras:window.excerpts,
      audio:audioHint(ai.audioPeaks,window.start,window.end) || undefined,
      maisReproduzidos:automatic ? replayScore(heatmap,window.start,window.end) : undefined,
      faixasDeReplay:automatic ? replayHint(heatmap,window.start,window.end).trim() || undefined : undefined
    })))}];
    const items = await requestRankingItems(ai,messages,signal,'windows',scores?.[offset/batchSize],500,500,offset/batchSize);
    if (!items) invalid = true;
    if (items) {
      for (const window of batch) {
        const item = items.find(item => Number(item?.id) === window.id && Number.isFinite(Number(item.score)));
        if (!item) continue;
        const {start, end, excerpts} = window;
        const text = excerpts.slice(0,220);
        candidates.push({start,end,text,quote:'',
          title:modelText(item.title,90) || 'Trecho da live', description:modelText(item.description,220), tags:clipTags(item.tags),
          reason:String(item.reason || 'Trecho selecionado pela IA.').trim().slice(0,300),
          score:Math.max(0,Math.min(100,Number(item.score)))});
      }
    }
    onProgress?.(Math.floor(offset / batchSize) + 1, batches);
  }
  checkRankingResponses(candidates,invalid);
  return selectRankedClips(candidates,count,heatmap,0,ai,signal);
}

function isSpeechBreak(before, after) {
  return !before || !after || after.start - before.end >= 0.55 || /[.!?…]["'’”)]?$/.test(before.text);
}

function contextUnits(segments, long) {
  const units = [];
  function add(first, last) {
    const whole = segments.slice(first, last + 1).map(segment => segment.text).join(' ');
    const edge = long ? 68 : 188;
    const text = whole.length > edge * 2 + 3 ? whole.slice(0,edge) + ' … ' + whole.slice(-edge) : whole;
    units.push({first,last,start:segments[first].start,end:segments[last].end,text});
  }
  let first = 0;
  for (let i = 0; i < segments.length; i++) {
    const current = segments[i], next = segments[i + 1];
    const elapsed = current.end - segments[first].start;
    if (!long || !next || (next.start - current.end >= 15) || elapsed >= 95 || (elapsed >= 65 && isSpeechBreak(current,next))) {
      add(first,i);
      first = i + 1;
    }
  }
  return units;
}

function contextWindows(units, range, automatic) {
  const windows = [];
  const characterBudget = range.long ? 4650 : 4300;
  const analysisSpan = range.long ? 2550 : automatic ? 210 : 330;
  for (let offset = 0; offset < units.length;) {
    let size = 0;
    const batch = [], transcript = [];
    for (let index = offset; index < units.length; index++) {
      const unit = units[index];
      const line = (batch.length + 1) + ' [' + unit.start.toFixed(1) + '–' + unit.end.toFixed(1) + ' s] ' + unit.text;
      if (batch.length && (size + line.length > characterBudget || unit.start - units[offset].start > analysisSpan)) break;
      transcript.push(line);
      batch.push(unit);
      size += line.length + 1;
    }
    if (batch.at(-1).end - batch[0].start >= range.min) windows.push({units:batch, text:transcript.join('\n')});
    if (offset + batch.length === units.length) break;
    offset += Math.max(1, Math.floor(batch.length / 2));
  }
  return windows;
}

function contextualCandidate(item, window, segments, range, videoEnd, loose) {
  const firstId = Number(item?.first), lastId = Number(item?.last);
  if (!Number.isInteger(firstId) || !Number.isInteger(lastId) || firstId < 1 || lastId < firstId || lastId > window.units.length) return null;
  let {first} = window.units[firstId - 1];
  let {last} = window.units[lastId - 1];
  const firstLimit = segments[first].start - 6, lastLimit = segments[last].end + 6;
  while (first > 0 && !isSpeechBreak(segments[first - 1],segments[first]) && segments[first - 1].start >= firstLimit) first--;
  while (last + 1 < segments.length && !isSpeechBreak(segments[last],segments[last + 1]) && segments[last + 1].end <= lastLimit) last++;
  if (loose) {
    const fitted = checks.fitLines(segments,first,last,range);
    if (!fitted) return null;
    ({first,last} = fitted);
  } else if (!isSpeechBreak(segments[first - 1],segments[first]) || !isSpeechBreak(segments[last],segments[last + 1])) return null;
  const start = Math.max(0,segments[first].start), end = Math.min(videoEnd,segments[last].end);
  if (end - start < range.min || end - start > range.max) return null;
  const speech = segments.slice(first,last + 1);
  if (!range.long && endsInSetupQuestion(speech)) return null;
  const text = speech.map(segment => segment.text).join(' ').slice(0,220);
  return {start,end,text,quote:text,
    title:modelText(item.title,90) || 'Trecho da live', description:modelText(item.description,220), tags:clipTags(item.tags),
    reason:String(item.reason || 'Trecho selecionado pelo contexto.').trim().slice(0,300),
    score:Math.max(0,Math.min(100,Number(item.score) || 0))};
}

async function rankContextClips(segments, range, count, ai, onProgress, heatmap, sourceDuration, signal) {
  if (!segments.length) throw new Error('A transcrição não trouxe falas suficientes para sugerir cortes.');
  const videoEnd = Number(sourceDuration) || segments.at(-1).end;
  const groups = ai.openRanges
    ? ai.openRanges.map(({start,end}) => segments.filter(segment => segment.start >= start && segment.end <= end))
    : [segments];
  const automatic = count === 'max';
  const dense = automatic || (ai.openRanges && count > 2);
  const windows = groups.flatMap(group => contextWindows(contextUnits(group,range.long),range,dense)
    .map(window => ({...window,segments:group})));
  const candidates = [], unpolished = [];
  let invalid = false;
  const limitPerBlock = dense ? (range.long ? 3 : 4) : 2;
  const rangeLabel = range.free ? 'com duração livre conforme o assunto' : range.custom ? 'de '+range.min+' a '+range.max+' segundos' : range.long ? 'de 10 a 30 minutos (600 a 1800 segundos)' : 'de 15 a 180 segundos';
  const focus = range.long
    ? 'Busque um tema que funcione como um vídeo para YouTube, com apresentação, desenvolvimento e conclusão. Cada linha pode resumir falas do mesmo bloco.'
    : 'Busque um momento curto que funcione sozinho. Em diálogo, inclua a pergunta ou a frase que explica a resposta ou reação.';
  const system = [
    'Você edita vídeos em português. Selecione até ' + limitPerBlock + ' faixas contínuas ' + rangeLabel + '. ' + focus,
    ...(automatic ? [maxCutGuidance] : []),
    'Comece onde o assunto é apresentado. Termine depois que a ideia ou reação estiver concluída. Preserve condições e ressalvas. Pule cenas de passagem, cumprimentos ou trechos sem contexto e desfecho. Em reason, diga em até 14 palavras o que acontece e como termina.',
    ...(range.long ? [] : [oneStory+' Percorra a transcrição do começo ao fim e devolva uma faixa para cada história completa que encontrar, até o máximo.']),
    editorialEvidence,
    'Use first e last como números das linhas fornecidas, incluindo as duas linhas. As durações são a diferença entre o início da primeira e o fim da última.',
    'Retorne somente JSON no formato {"clips":[{"first":1,"last":5,"reason":"por que o trecho se sustenta sozinho","score":90}]}. Se nenhuma faixa servir, retorne {"clips":[]}.',
  ].join(' ');
  const scores = ai.semanticSearch && windows.length ? await prepareSemanticScores(ai,windows.map(window => window.text),signal) : null;
  for (let i = 0; i < windows.length; i++) {
    signal.throwIfAborted();
    const window = windows[i];
    const hints = ai.audioPeaks ? audioHint(ai.audioPeaks,window.units[0].start,window.units.at(-1).end) : automatic ? replayHint(heatmap,window.units[0].start,window.units.at(-1).end) : '';
    const messages = [{role:'system',content:system},{role:'user',content:'Transcrição numerada:\n'+window.text+hints}];
    const items = await requestRankingItems(ai,messages,signal,'clips',scores?.[i],dense ? 760 : 500,dense ? 840 : 500,i);
    if (!items) invalid = true;
    if (items) {
      for (const item of items.slice(0,limitPerBlock)) {
        const candidate = contextualCandidate(item,window,window.segments,range,videoEnd);
        if (candidate) candidates.push(candidate);
        else {
          const fallback = contextualCandidate(item,window,window.segments,range,videoEnd,true);
          if (fallback) unpolished.push(fallback);
        }
      }
    }
    onProgress?.(i + 1,windows.length);
  }
  // Quem fala sem parar não deixa pausa nem ponto nas bordas. Ainda assim o momento vale.
  if (!candidates.length) candidates.push(...unpolished);
  checkRankingResponses(candidates,invalid);
  if (!candidates.length) throw Object.assign(new Error(ai.openRanges
    ? 'A IA não encontrou outro trecho com começo e conclusão na duração escolhida.'
    : 'A IA não encontrou um trecho com começo e conclusão dentro da duração escolhida.'),{code:'NO_CUTS'});
  return selectRankedClips(candidates,count,heatmap,0,ai,signal);
}

function subtitleFilter(file,horizontal,captionY,captionStyle,words=[],captionPos=null,look=null) {
  if (looks.isViral(captionStyle)) {
    const ass = file.replace(/\.srt$/i,'.ass');
    const pos = captionPos || (captionY !== undefined && captionY !== .9 ? {x:.5,y:captionY} : looks.placeOf('bottom',horizontal));
    fs.writeFileSync(ass,looks.script(parseSrt(fs.readFileSync(file,'utf8')),{name:captionStyle,look,horizontal,pos}),'utf8');
    return "subtitles='" + path.basename(ass) + "'";
  }
  if (captionStyle === 'pink') {
    const ass = file.replace(/\.srt$/i,'.ass');
    const y = captionY === .9 ? undefined : captionY;
    fs.writeFileSync(ass,highlightCaptions(fs.readFileSync(file,'utf8'),words,{horizontal,captionY:y,captionPos,look}),'utf8');
    return "subtitles='" + path.basename(ass) + "'";
  }
  // O FFmpeg abre a legenda na pasta de trabalho. O nome do arquivo é gerado pelo app.
  const name = path.basename(file);
  const margin = Math.round(288*composition.captionBottom(horizontal,captionY));
  const style = looks.legacyAss(captionStyle,look);
  if (captionPos) {
    const ass = file.replace(/\.srt$/i,'.ass');
    fs.writeFileSync(ass,placedCaptions(fs.readFileSync(file,'utf8'),{captionPos}),'utf8');
    return "subtitles='" + path.basename(ass) + "':force_style='FontName=Arial," + style + "'";
  }
  return "subtitles='" + name + "':force_style='FontName=Arial," + style + ",Alignment=2,MarginV=" + margin + "'";
}
function subtitleCues(segments, clip, keepRanges = null, wordCaptions = false, splitAtSilence = false) {
  const words = [];
  for (const s of segments) {
    const a=Math.max(s.start,clip.start), b=Math.min(s.end,clip.end); if(b<=a)continue;
    const parts=String(s.text).trim().split(/\s+/).filter(Boolean);
    if(!wordCaptions||parts.length<=1){words.push({start:a-clip.start,end:b-clip.start,text:parts.join(' ')});continue;}
    const weights=parts.map(w=>Math.max(1,w.replace(/[^\p{L}\p{N}]/gu,'').length)); const total=weights.reduce((sum,n)=>sum+n,0); let cursor=a-clip.start;
    parts.forEach((text,i)=>{const end=i===parts.length-1?b-clip.start:cursor+(b-a)*weights[i]/total;words.push({start:cursor,end,text});cursor=end;});
  }
  let mapped=words;
  if(keepRanges?.length){mapped=[];for(const word of words)for(const range of keepRanges){const a=Math.max(word.start,range.start),b=Math.min(word.end,range.end);if(b>a)mapped.push({...clipTime.across(range,a,b),text:word.text});}mapped.sort((a,b)=>a.start-b.start);}
  if(!wordCaptions)return mapped;
  const cues=[];let group=[];
  function flush() {
    if (group.length) cues.push({start:group[0].start,end:group.at(-1).end,text:group.map(x=>x.text).join(' ')});
    group = [];
  }
  for (const word of mapped) {
    if (splitAtSilence && group.length && word.start-group.at(-1).end > .5) flush();
    group.push(word);
    if (group.length >= 4 || /[.!?…]$/.test(word.text)) flush();
  }
  flush();
  return cues;
}
function singleWordSrt(text) {
  return text.trim() ? formatSrt(singleWords(parseSrt(text))) : '';
}

function formatSrt(cues) {
  return cues.filter(cue => cue.text && Math.round(cue.end*1000) > Math.round(cue.start*1000))
    .map((cue,index) => `${index+1}\r\n${timecode(cue.start)} --> ${timecode(cue.end)}\r\n${cue.text.trim()}\r\n`).join('\r\n');
}
function writeSrt(segments,clip,keepRanges=null,wordCaptions=false) {
  return formatSrt(subtitleCues(segments,clip,keepRanges,wordCaptions));
}

const sourceCaptionCache = new WeakMap();
function sourceCaptionCues(record,clip) {
  if (clip?.captionAlternative) {
    const {from,to,cues} = clip.captionAlternative;
    const outside = sourceCaptionCues(record).flatMap(cue => {
      const pieces = [];
      if (cue.start < from) pieces.push({...cue,end:Math.min(cue.end,from)});
      if (cue.end > to) pieces.push({...cue,start:Math.max(cue.start,to)});
      return pieces;
    });
    return [...outside,...cues].sort((a,b) => a.start-b.start || a.end-b.end);
  }
  const segments = record.captionSegments || record.segments || [];
  const wordCaptions = Boolean(record.input.enhancements?.wordCaptions);
  const splitAtSilence = record.captionTiming === 2;
  const cached = sourceCaptionCache.get(segments);
  if (cached?.duration === record.sourceDuration && cached.wordCaptions === wordCaptions &&
      cached.splitAtSilence === splitAtSilence) return cached.cues;
  const cues = subtitleCues(segments,{start:0,end:record.sourceDuration},null,wordCaptions,splitAtSilence)
    .filter(cue => cue.text && Math.round(cue.end*1000) > Math.round(cue.start*1000));
  sourceCaptionCache.set(segments,{duration:record.sourceDuration,wordCaptions,splitAtSilence,cues});
  return cues;
}

function clipCaptionCues(record,clip) {
  const choices = new Map((clip.captionTimes || []).map(([id,start,end]) => [id,{start,end}]));
  const cues=sourceCaptionCues(record,clip);
  const result=[];
  const add=(cue,id)=>{
    if(!cue) return;
    const timing = choices.get(id) || cue;
    const start = Math.max(timing.start,clip.start), end = Math.min(timing.end,clip.end);
    const fragment = (start > timing.start || end < timing.end) && end-start < .2;
    if(Math.round(end*1000)>Math.round(start*1000) && !(record.captionTiming===2 && fragment))
      result.push({id,start,end,text:cue.text});
  };
  timeline.visit(cues,clip.start,clip.end,(cue,id)=>{ if(!choices.has(id)) add(cue,id); });
  for(const id of choices.keys()) add(cues[id],id);
  return result.sort((a,b)=>a.start-b.start || a.end-b.end || a.id-b.id);
}

function draftCaptionCues(record,clip) {
  const cues = clipCaptionCues(record,clip);
  if (!cues.length) return cues;
  const edits = new Map(clip.captionEdits || []);
  const generated = learnedSubtitles.apply(record.input.memoryProfile,formatSrt(cues));
  const blocks = generated.trim().split(/\r?\n\r?\n/);
  return cues.map((cue,index) => {
    const original = blocks[index]?.split(/\r?\n/).slice(2).join('\n') || cue.text;
    return {...cue,original,text:edits.get(cue.id) ?? original};
  });
}

function learnDraftCaptions(record,clip,edits,keep) {
  const cues = clipCaptionCues(record,clip).filter(cue => !keep || keep.some(range =>
    cue.start-clip.start < range.end && cue.end-clip.start > range.start));
  // Compare com a transcrição original para atualizar uma correção já aprendida.
  const reviewed = cues.map(cue => ({...cue,text:edits.get(cue.id) ?? cue.text}));
  return learnedSubtitles.learn(record.input.memoryProfile,formatSrt(cues),formatSrt(reviewed),{automatic:Boolean(keep)});
}

function exportDraftCaptions(record,clip,keep) {
  const cues = draftCaptionCues(record,clip);
  const output = cues.flatMap(cue => clipTime.appear(keep,cue.start-clip.start,cue.end-clip.start).flatMap(part => {
    const fragment = (part.from > cue.start-clip.start || part.to < cue.end-clip.start) && part.to-part.from < .2;
    return record.captionTiming === 2 && fragment ? [] : [{start:part.start,end:part.end,text:cue.text}];
  }));
  return formatSrt(output.sort((a,b) => a.start-b.start));
}

async function silenceInRange(runVideo,video,{start,end}) {
  const pauses = [];
  let opened;
  await runVideo(tool('ffmpeg'),['-v','info','-hide_banner','-ss',start.toFixed(2),'-i',video,
    '-t',(end-start).toFixed(2),'-vn','-af','silencedetect=noise=-42dB:d=1.0','-f','null',process.platform === 'win32' ? 'NUL' : '/dev/null'],line => {
    const begins = line.match(/silence_start:\s*([0-9.]+)/);
    const ends = line.match(/silence_end:\s*([0-9.]+)/);
    if (begins) opened = start + Number(begins[1]);
    if (ends && opened !== undefined) {
      pauses.push({start:opened,end:Math.min(end,start+Number(ends[1]))});
      opened = undefined;
    }
  });
  if (opened !== undefined) pauses.push({start:opened,end});
  return pauses;
}

function keepOutsideSilences(clip,pauses) {
  const duration = clip.end-clip.start;
  let cursor = 0, outputStart = 0;
  const keep = [];
  for (const pause of pauses) {
    const from = Math.max(pause.start,clip.start)-clip.start;
    const to = Math.min(pause.end,clip.end)-clip.start;
    if (to-from <= 1.25) continue;
    const start = Math.max(cursor,from+.2), end = Math.min(duration,to-.2);
    if (start > cursor+.08) {
      keep.push({start:cursor,end:start,outputStart});
      outputStart += start-cursor;
    }
    cursor = Math.max(cursor,end);
  }
  if (duration > cursor+.08) keep.push({start:cursor,end:duration,outputStart});
  return keep.length ? keep : [{start:0,end:duration,outputStart:0}];
}

async function detectSilenceRanges(runVideo,video,clip) {
  return keepOutsideSilences(clip,await silenceInRange(runVideo,video,clip));
}

async function sharedSilenceRanges(runVideo,video,clips,signal) {
  const ranges = [];
  const output = new Map();
  for (const clip of clips.slice().sort((a,b) => a.start-b.start)) {
    const last = ranges.at(-1);
    if (last && clip.start <= last.end) {
      last.end = Math.max(last.end,clip.end);
      last.clips.push(clip);
    } else ranges.push({start:clip.start,end:clip.end,clips:[clip]});
  }
  await scheduler.batches(ranges,batchCapacity,async range => {
    const pauses = await silenceInRange(runVideo,video,range);
    for (const clip of range.clips) output.set(clip.id,keepOutsideSilences(clip,pauses));
  },signal);
  return output;
}
function exportFilter(keep, framing, horizontal, layout, titleFile, faceTrack, clipStart, cuts = keep, silentFor, passages, fx = {}, slow) {
  const parts = renderEffects.steady(clipSource.trimParts(cuts,silentFor,slow),fx), texture = renderEffects.texture(fx);
  const source = passages?.length ? transitions.filters(parts,'[vc]',passages,passages[0].input) : '[vc]';
  const x = framing === 'left' ? '0' : framing === 'right' ? 'iw-ow' : '(iw-ow)/2';
  const picture = horizontal
    ? 'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,pad=1920:1080:(ow-iw)/2:(oh-ih)/2'
    : faceTrack ? composition.faceCropFilter(faceTrack,clipStart,keep)
      : 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:' + x + ':0';
  if (layout) {
    const {parts:pictureParts,canvas} = composition.filters(source,layout);
    parts.push(...pictureParts);
    const effects = [];
    if (titleFile) {
      const {x,y} = layout.title;
      effects.push("drawtext=font=Arial:textfile='" + titleFile + "':expansion=none:fontsize=42:fontcolor=white:" +
        "box=1:boxcolor=black@0.7:boxborderw=12:x=max(12\\,min(w-tw-12\\,w*" + x +
        "-tw/2)):y=max(12\\,min(h-th-12\\,h*" + y + ")):enable='lt(t,4)'");
    }
    parts.push(canvas + [...texture,...effects,'format=yuv420p'].join(',') + '[picture]');
  } else {
    const bars = horizontal ? picture.indexOf(',pad=') : picture.length;
    parts.push(source + picture.slice(0,bars) + texture.map(filter => ','+filter).join('') + picture.slice(bars) + '[picture]');
  }
  return parts;
}
function concatSourceFilter(keep){const parts=[];keep.forEach((r,i)=>{parts.push(`[0:v]trim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);parts.push(`[0:a]atrim=start=${r.start.toFixed(3)}:end=${r.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);});parts.push(`${keep.map((_,i)=>`[v${i}][a${i}]`).join('')}concat=n=${keep.length}:v=1:a=1[vout][aout]`);return parts.join(';');}
async function trashGeneratedFile(file) {
  if (!server.trashItem) throw new Error('Abra o Cortes Automáticos para usar a Lixeira.');
  const entry = await fs.promises.lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!entry) return;
  if (!entry.isFile()) throw new Error('O caminho não aponta para um arquivo gerado.');
  await server.trashItem(file);
}

function speakerReframePython(enhancements) {
  const talkNet = enhancements.speakerEngine === 'talknet';
  const python = talkNet ? process.env.CORTES_TALKNET_PYTHON : process.env.CORTES_CLIPSAI_PYTHON;
  if (python && fs.existsSync(python) && (talkNet || globalThis.CORTES_CLIPSAI_TOKEN)) return python;
}

function scaleSrt(srt,rate) {
  return rate === 1 ? srt : formatSrt(parseSrt(srt).map(cue => ({...cue,start:cue.start*rate,end:cue.end*rate})));
}

function editorAsset(projectId,asset) {
  if (!editorEffects.assetId.test(projectId || '') || !editorEffects.assetId.test(asset || '')) return null;
  return path.join(EDITOR_ASSETS,projectId,asset+'.webp');
}

function stageClipLayers(fx,projectId,srt,horizontal) {
  const inputs = [];
  const layers = [];
  const directory = path.dirname(srt);
  for (const [index,layer] of fx.overlays.entries()) {
    if (!layer.opacity && !motion.isMoving(layer,'overlay') || (layer.kind === 'text' && !layer.text)) continue;
    const entry = {layer};
    if (layer.kind === 'image') {
      const file = editorAsset(projectId,layer.asset);
      if (!file || !fs.existsSync(file)) throw new Error('Uma imagem deste corte está ausente. Remova a camada ou importe a imagem novamente.');
      inputs.push('-i',file);
      entry.input = inputs.length/2;
    } else if (layer.kind === 'text') {
      entry.file = path.basename(srt,'.srt')+'.layer-'+index+'.txt';
      fs.writeFileSync(path.join(directory,entry.file),editorEffects.titleLines(layer,horizontal).join('\n'),'utf8');
    }
    layers.push(entry);
  }
  return {inputs,layers};
}

function mediaFileExists(file) {
  return typeof file === 'string' && Boolean(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile());
}

function fullVideo(record) {
  return mediaFileExists(record.video) ? {file:record.video,start:0,end:record.sourceDuration,full:true} : null;
}

function segmentVideo(record,clip) {
  if (!clip || !Number.isFinite(clip.sourceOffset) || !mediaFileExists(clip.sourceVideo)) return null;
  const end = Math.min(record.sourceDuration,clip.sourceEnd ?? Math.ceil((clip.suggestedEnd ?? clip.end)+8));
  return {file:clip.sourceVideo,start:clip.sourceOffset,end,full:false};
}

function coversRange(media,start,end) {
  return Boolean(media && Number.isFinite(start) && Number.isFinite(end) && start >= media.start-.001 && end <= media.end+.001);
}

function localBounds(clip,media) {
  return {...clip,start:Math.max(0,clip.start-media.start),end:clip.end-media.start};
}

function audioSource(record,clip) {
  return fullVideo(record) || (mediaFileExists(record.audioFile)
    ? {file:record.audioFile,start:0,end:record.sourceDuration}
    : segmentVideo(record,clip));
}

async function downloadSelectiveClipSections({proposals,url,destDir,key,sourceOptions,downloader,downloadArgs,duration,signal,onProgress}) {
  const targets = proposals.filter(p => !p.sourceVideo || !fs.existsSync(p.sourceVideo));
  // Two downloaders would write to the same cookie file.
  const width = sourceOptions.includes('--cookies') ? 1 : 2;
  let done = 0;
  await earlyAudio.sections(targets,width,async p => {
    const from = Math.max(0,Math.floor(p.start - 8));
    const to = Math.min(duration || (p.end + 8),Math.ceil(p.end + 8));
    const outPath = path.join(destDir, `${key}_trecho_${p.id}.mp4`);
    onProgress(done,targets.length);
    await runDownloadApart(downloader,[
      ...sourceOptions,
      ...downloadArgs,
      '--newline',
      '--download-sections',`*${from}-${to}`,
      '--force-keyframes-at-cuts',
      '-f','bv*+ba/b',
      '--merge-output-format','mp4',
      '-o',outPath,
      url
    ],() => {},signal);
    if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
      throw new Error('Download seletivo não gerou o arquivo do trecho.');
    }
    p.sourceVideo = outPath;
    p.sourceOffset = from;
    p.sourceEnd = to;
    done++;
  },signal);
}

async function renderClip({runVideo,signal,width=1,media,folder,base,mp4,srt,c,keep,captionSegments,input,reviewedSrt,alignedWords,onReframe,onEncoder,projectId}) {
  const {enhancements} = input;
  const {start:clipStart,end:clipEnd} = localBounds(c,media);
  const clipVideo = media.file;
  const fx = editorEffects.normalize(c.effects,c);
  const hasEffects = editorEffects.isEdited(fx);
  const duration = keep.reduce((total,range) => total+clipTime.lengthOf(range),0);
  const seconds = duration/fx.speed;
  const captions = singleWordSrt(scaleSrt(reviewedSrt ?? learnedSubtitles.apply(input.memoryProfile,writeSrt(captionSegments,c,keep,enhancements.wordCaptions)),1/fx.speed));
  const burn = input.burnSubtitles && Boolean(captions.trim());
  fs.writeFileSync(srt,captions,'utf8');
  const horizontal = composition.clipFormat(c,input.horizontal) === 'horizontal';
  const faceTrack = horizontal ? null : c.faceTrack;
  const layout = horizontal || faceTrack ? null : composition.normalize(c.layout);
  const words = burn && c.captionStyle === 'pink' ? (alignedWords || []).flatMap(word => keep.flatMap(range => {
    const start = Math.max(range.start,word.start-c.start);
    const end = Math.min(range.end,word.end-c.start);
    if (end <= start) return [];
    const place = clipTime.across(range,start,end);
    return [{text:word.text,start:place.start/fx.speed,end:place.end/fx.speed}];
  })).sort((a,b)=>a.start-b.start) : [];
  const captionFilter = burn ? subtitleFilter(srt,horizontal,layout?.captionY,c.captionStyle,words,c.captionPos,c.captionLook) : null;
  const ffmpeg = tool('ffmpeg');
  const preferences = processingPreferences();
  const encoder=preferences.profile==='custom'?preferences.encoder:(diag?.plan().encoder||'auto');
  const fast = scheduler.exporting(preferences,{low:lowMemory()}).hardware;
  const threads = Math.max(1,Math.floor(processingThreads(preferences)/width));
  const encodeClip = width > 1 ? createVideoEncoder() : encodeVideo;
  const render = (before,after,cwd) => encodeClip(
    (args,onLine) => runVideo(ffmpeg,args,onLine,null,cwd),before,after,{fast,encoder,device:preferences.device,threads,signal,onEncoder,limitCpu:true});
  const {inputs,layers} = stageClipLayers(fx,projectId,srt,horizontal);
  // O modelo guarda o som inteiro na memória; em vídeo muito longo fica o filtro do FFmpeg.
  const program = path.join(TOOLS,'deep-filter.exe');
  const cleaner = voiceClean.wanted(fx) && seconds <= (lowMemory() ? 600 : 1800) && fs.existsSync(program) ? program : null;
  const staged = path.join(folder,base+'_voz.mp4');
  const finishVoice = async length => {
    try {
      let cleaned;
      try { cleaned = await voiceClean.clean({program:cleaner,ffmpeg,video:staged,folder,base,limit:voiceClean.limit(fx),runVideo,signal}); }
      catch (error) {
        if (signal?.aborted) throw error;
        console.warn('Limpeza de voz pelo modelo falhou; usando o filtro do FFmpeg.',error.message);
      }
      const rest = renderEffects.audioGraph(fx,seconds,keep,c.start,cleaned ? 'cleaned' : 'after');
      await runVideo(ffmpeg,['-v','error','-y','-i',staged,...(cleaned ? ['-i',cleaned] : []),'-map','0:v','-map',cleaned ? '1:a' : '0:a','-c:v','copy',
        '-af','atrim=end='+length.toFixed(6)+(rest ? ','+rest : ''),'-c:a','aac','-b:a','160k','-movflags','+faststart',mp4]);
    } finally {
      voiceClean.discard(folder,base);
      try { fs.rmSync(staged,{force:true}); } catch {}
    }
  };
  let cutout;
  const renderGraph = async (before,parts,picture,audio,maxDuration,textured) => {
    // As imagens vêm depois de todas as leituras do vídeo de origem.
    const first = before.filter(arg => arg === '-i').length;
    if (first > 1) for (const layer of layers) if (layer.input) layer.input += first-1;
    if (backdrop.active(fx,layout)) {
      if (!backdrop.available()) throw new Error('O recorte de pessoas não foi instalado. Reinstale o app ou desligue “Remover fundo”.');
      const image = fx.backdrop === 'image' ? editorAsset(projectId,fx.backdropAsset) : null;
      if (fx.backdrop === 'image' && !fs.existsSync(image)) throw new Error('A imagem de fundo deste corte está ausente. Escolha outra.');
      const {rate,fps} = await backdrop.frameRate({runVideo,ffprobe:tool('ffprobe'),file:clipVideo,floor:slow && c.pieces?.length ? slow.fps : 0});
      signal?.throwIfAborted();
      cutout = await backdrop.mask({runVideo,ffmpeg,before,parts,picture,audio,rate,fps,seconds:duration,horizontal,folder,name:base,threads,signal,cwd:path.dirname(srt),onStatus:onReframe});
      const input = first+inputs.filter(arg => arg === '-i').length;
      inputs.push('-i',cutout,...(image ? ['-i',image] : []));
      picture = backdrop.compose(parts,picture,fx,{input,rate,horizontal});
    }
    if (hasEffects) picture = renderEffects.videoGraph(parts,picture,fx,{horizontal,seconds,ranges:keep,clipStart:c.start,layers,textured,slow});
    const subtitles = captionFilter ? captionFilter+',' : '';
    parts.push(picture+subtitles+'format=yuv420p[vout]');
    const audioFilters = hasEffects ? renderEffects.audioGraph(fx,seconds,keep,c.start,cleaner ? 'before' : undefined) : '';
    if (audioFilters) {
      parts.push(audio+audioFilters+'[aout]');
      audio = '[aout]';
    }
    const graph = parts.join(';');
    let filters = ['-filter_complex',graph];
    if (graph.length > 12000) {
      const file = path.join(folder,base+'.ffgraph');
      fs.writeFileSync(file,graph,'utf8');
      filters = ['-/filter_complex',file];
    }
    await render([...before,...inputs,'-t',maxDuration.toFixed(6),
      ...((fast || layout || hasEffects || preferences.profile==='custom' || lowMemory()) ? ['-filter_complex_threads',String(fast ? threads : Math.min(2,threads))] : []),
      ...filters,'-map','[vout]','-map',audio],
      cleaner ? ['-c:a','pcm_s16le',staged] : ['-c:a','aac','-b:a','160k','-movflags','+faststart',mp4],path.dirname(srt));
    if (cleaner) await finishVoice(maxDuration);
    if (cutout) fs.rmSync(cutout,{force:true});
  };
  const silentFor = input.silentSource ? clipEnd-clipStart : undefined;
  // Vídeo de 60 quadros continua com 60 nos trechos em que a curva volta à velocidade normal.
  const slow = fx.smooth ? await backdrop.frameRate({runVideo,ffprobe:tool('ffprobe'),file:clipVideo}).then(({fps}) => ({source:fps,fps:fps > 45 && c.pieces?.some(p => p.curve) ? 60 : 30})) : null;
  const plan = c.pieces?.length ? await clipSource.prepare({file:clipVideo,clipStart,keep,folder,base,ffmpeg,runVideo,threads,silentFor,slow}) : null;
  // Aqui os tempos são os da saída antes da velocidade.
  const sourceInputs = plan ? plan.before.filter(arg => arg === '-i').length : 1;
  const passages = plan ? (await transitions.prepare(transitions.fromKeep(c,keep),{file:clipVideo,clipStart:clipStart-c.start,folder,base,ffmpeg,runVideo}))
    .map((item,i) => ({...item,at:item.at*fx.speed,seconds:item.seconds*fx.speed,input:sourceInputs+i})) : [];
  const passageInputs = passages.flatMap(item => ['-i',item.file]);
  const reframePython = !horizontal && enhancements.speakerReframe && !layout && !faceTrack && c.faceTrack !== null && speakerReframePython(enhancements);
  if (reframePython) {
    const useTalkNet = enhancements.speakerEngine === 'talknet';
    const wide=path.join(folder,`${base}_wide.mp4`), reframed=path.join(folder,`${base}_reframed.mp4`);
    const joined=plan ? renderEffects.steady(clipSource.trimParts(plan.cuts,silentFor,slow),fx) : [];
    const sourceGraph=plan ? [...joined,transitions.filters(joined,'[vc]',passages,sourceInputs)+'format=yuv420p[vout]','[ac]anull[aout]'].join(';') : renderEffects.steady(concatSourceFilter(keep).split(';'),fx).join(';');
    await render(['-y',...(plan ? [...plan.before,...passageInputs,'-t',duration.toFixed(2)] : ['-ss',clipStart.toFixed(2),'-i',clipVideo,'-t',(clipEnd-clipStart).toFixed(2)]),
      ...(fast ? ['-filter_complex_threads',String(threads)] : []),'-filter_complex',sourceGraph,'-map','[vout]','-map','[aout]',...(useTalkNet ? ['-r','25'] : [])],
      ['-c:a','aac','-b:a','160k',wide]);
    onReframe?.();
    if (useTalkNet) {
      const encode = videoArgs => runVideo(reframePython,['-B',path.join(TOOLS,'talknet_reframe.py'),
        '--input',wide,'--output',hasEffects ? reframed : mp4,'--ffmpeg',ffmpeg,'--framing',enhancements.framing,
        '--threads',String(threads),...(burn && !hasEffects ? ['--subtitle-filter',captionFilter] : []),
        '--video-args',...videoArgs],line => {
        if (line.startsWith('TalkNet:')) onReframe?.(line);
      },null,burn ? path.dirname(srt) : undefined);
      await encodeClip(args => runVideo(ffmpeg,args),[],[],{fast,encoder,device:preferences.device,threads,signal,onEncoder,encode,limitCpu:true});
      if (!hasEffects) return Boolean(burn);
    } else {
      onEncoder?.('ClipsAI · codificação interna');
      await runVideo(reframePython,[path.join(TOOLS,'clipsai_reframe.py'),'--input',wide,'--output',reframed],undefined,{CORTES_CLIPSAI_TOKEN:globalThis.CORTES_CLIPSAI_TOKEN||''});
    }
    if (hasEffects) {
      await renderGraph(['-y','-i',reframed],['[0:v]scale=1080:1920,setsar=1[picture]','[0:a]anull[ac]'],'[picture]','[ac]',seconds);
    } else if (burn) {
      await render(['-y','-i',reframed,'-vf',captionFilter],
        ['-c:a','aac','-b:a','160k','-movflags','+faststart',mp4],path.dirname(srt));
    } else fs.copyFileSync(reframed,mp4);
  } else {
    const titleFile = layout?.title.text ? path.basename(srt,'.srt') + '.title.txt' : '';
    if (titleFile) fs.writeFileSync(path.join(path.dirname(srt),titleFile),wrapTitle(layout.title.text),'utf8');
    const graph = exportFilter(keep,enhancements.framing,horizontal,layout,titleFile,faceTrack,c.start,plan?.cuts,silentFor,passages,fx,slow);
    await renderGraph(['-y',...(plan?.before || ['-ss',clipStart.toFixed(3),'-i',clipVideo]),...passageInputs],graph,'[picture]','[ac]',
      hasEffects ? seconds : plan ? duration : clipEnd-clipStart,true);
  }
  return Boolean(burn);
}

function clipTranscript(segments, clip, long) {
  if (clip.pieces?.length) return clip.pieces.map(({start,end}) => clipTranscript(segments,{start,end},long && end-start >= 600)).join(' ').slice(0,4000);
  return long ? sampleClipSpeech(segments,clip.start,clip.end,850)
    : timeline.overlap(segments,clip.start,clip.end)
      .map(segment => segment.text).join(' ').slice(0,4000);
}

async function unloadModels(models) {
  await Promise.all([...models].map(async model => {
    try {
      const response = await fetch(OLLAMA_URL + '/api/generate',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model,keep_alive:0,stream:false}),
        signal:AbortSignal.timeout(3000)
      });
      await response.body?.cancel();
    } catch {}
  }));
}

// Whisper aligns captions slower while the local AI still fills the graphics card.
async function releasePrivateModels() {
  if (!privateOllama || privateOllama.exitCode !== null) return;
  try {
    const response = await fetch(OLLAMA_URL + '/api/ps',{signal:AbortSignal.timeout(2000)});
    await unloadModels((await response.json()).models.map(item => item.model));
  } catch {}
}

async function finishPause(project) {
  const models = new Set(project.ollamaModels);
  if (project.ollamaModel) models.add(project.ollamaModel);
  await unloadModels(models);
  project.ollamaModel = null;
  project.ollamaModels?.clear();
  Object.assign(project,{phase:'paused',message:'Processamento pausado. Continue quando quiser.'});
}

function downloadSourceOptions(input,session,cookieFile) {
  const opts = ['--no-playlist','--encoding','utf-8'];
  if (input.url?.startsWith(KICK_ORIGIN)) opts.push('--ignore-config','--no-plugin-dirs','--use-extractors','kick:vod,kick:clip');
  if (cookieFile || session?.firefoxProfile) opts.push('--ignore-config','--no-plugin-dirs','--use-extractors','youtube');
  if (session?.firefoxProfile) opts.push('--cookies-from-browser','firefox:'+session.firefoxProfile+'::none');
  if (cookieFile) {
    if (!fs.existsSync(cookieFile)) fs.writeFileSync(cookieFile,session.cookies,{flag:'wx',mode:0o600});
    opts.push('--cookies',cookieFile);
  }
  const node = tool('node'), ffmpeg = tool('ffmpeg');
  if (path.isAbsolute(node)) opts.push('--js-runtimes','node:'+node);
  if (path.isAbsolute(ffmpeg)) opts.push('--ffmpeg-location',ffmpeg);
  return opts;
}

// Each simultaneous download needs its own handle for cancellation.
async function runDownloadApart(exe,args,onLine,signal) {
  signal.throwIfAborted();
  const task = {controller:{signal}};
  const stop = () => stopVideoProcess(task.child);
  signal.addEventListener('abort',stop,{once:true});
  try { return await runDownloader(exe,args,onLine,null,task); }
  finally { signal.removeEventListener('abort',stop); }
}

async function sessionForSource(input) {
  if (!input.youtubeSessionSource) return undefined;
  if (input.youtubeSessionSource === 'browser' && server.readYoutubeBrowserSession) return server.readYoutubeBrowserSession();
  if (importedYoutubeCookies) return {cookies:importedYoutubeCookies};
  throw new Error('Entre no YouTube para baixar os novos trechos deste vídeo.');
}

async function screenProposals(record,runVideo,signal,energy) {
  const {input,segments,proposals}=record;
  const history=videoEnhancementOptions().learnFromCuts ? feedback.entriesForTraining(input.memoryProfile) : [];
  const levels=checks.thresholds(input.quality,history);
  const previous=[];
  for(const clip of proposals) {
    signal.throwIfAborted();
    const media=fullVideo(record)||segmentVideo(record,clip);
    if(!media || !clip.selected) continue;
    const local=localBounds(clip,media);
    const metrics={short:!clip.adjustment && input.fixed && clip.end-clip.start<Math.min(15,input.duration)-.01,silence:0};
    if(levels.captions){
      const speech=timeline.overlap(segments,clip.start,clip.end)
        .map(s=>({start:Math.max(clip.start,s.start),end:Math.min(clip.end,s.end)}));
      metrics.captionIssues=checks.captionIssues(draftCaptionCues(record,clip),speech);
    }
    const measured=levels.audio && audioMetrics(energy,clip.start,clip.end);
    if(measured) Object.assign(metrics,measured);
    else if(levels.audio) {
      await runVideo(tool('ffmpeg'),['-hide_banner','-nostats','-ss',String(local.start),'-i',media.file,
        '-t',String(local.end-local.start),'-vn','-af','silencedetect=n=-42dB:d=1,volumedetect','-f','null','-'],line=>{
        const volume=/(mean|max)_volume: ([-\d.]+)/.exec(line);
        if(volume) metrics[volume[1]==='mean'?'mean':'peak']=Number(volume[2]);
        const silence=/silence_duration: ([\d.]+)/.exec(line);
        if(silence) metrics.silence+=Number(silence[1]);
      }).catch(()=>{signal.throwIfAborted();metrics.audioFailed=true;});
    }
    clip.warnings=checks.assess(clip,segments,previous,levels,metrics);
    if(input.signals?.retention){
      clip.engagement=require('./engagement').assess(clip,segments,metrics);
      clip.estimate=clip.engagement.summary;
    }
    if(metrics.audioFailed) clip.warnings.audio='Não foi possível conferir o áudio';
    if(Object.keys(clip.warnings).length && !input.reviewBeforeExport) clip.selected=false;
    previous.push(clip);
  }
  record.screened=true;
}

async function executeJob(input, videoJob, youtubeSession) {
  const record = videoJob.record;
  const key = record.id;
  const attempt = key + '-' + randomUUID();
  diag?.interrupt();
  const folder = path.join(WORK, attempt);
  const downloadStage = path.join(record.archive, 'temporarios', attempt);
  const originals = path.join(record.archive, 'originais');
  const output = path.join(record.archive, 'cortes');
  const cookieFile = youtubeSession?.cookies ? path.join(folder, YOUTUBE_COOKIE_TEMP) : null;
  const firefoxProfile = youtubeSession?.firefoxProfile;
  const kickSource = input.url?.startsWith(KICK_ORIGIN);
  const signal = videoJob.controller.signal;
  const runVideo = (exe,args,onLine,env,cwd) => runDownloader(exe,args,onLine,env,videoJob,cwd);
  // Each simultaneous child needs its own handle for cancellation.
  const runBatchVideo = async (exe,args,onLine,env,cwd) => {
    const task = {controller:videoJob.controller};
    const stop = () => stopVideoProcess(task.child);
    signal.addEventListener('abort',stop,{once:true});
    try { return await run(exe,args,onLine,env,task,cwd); }
    finally { signal.removeEventListener('abort',stop); }
  };
  let pendingVideo, videoPercent = 0, waitingVideo = false;
  let timedPhase;
  let phaseStarted = performance.now();
  const update = (phase, message, percent) => {
    if (signal.aborted && record.pausedPhase) return;
    if (phase !== timedPhase) {
      const now = performance.now();
      if (timedPhase) record.diagnostics[timedPhase] = (record.diagnostics[timedPhase] || 0) + Math.round(now - phaseStarted);
      timedPhase = phase;
      phaseStarted = now;
      Object.assign(videoJob,{stageStarted:Date.now(),fraction:undefined,fractionFrom:undefined,audioPart:undefined,audioTotal:undefined});
    }
    Object.assign(videoJob, {phase, message, percent, updatedAt:Date.now()});
  };
  try {
    signal.throwIfAborted();
    videoJob.failure = null;
    for (const dir of [output, originals, folder, downloadStage]) fs.mkdirSync(dir, {recursive:true});
    const range = input.contextRange;
    const longClip = range?.long || LONG_CLIP_DURATIONS.has(input.duration);
    const audioFirstMode = Boolean(input.audioFirst && !longClip);
    const enhancements = input.enhancements;
    enhancements.speakerReframe = false;
    enhancements.sceneSnap = false;
    const downloader = tool('yt-dlp');
    const buildSourceOptions = () => downloadSourceOptions(input,youtubeSession,cookieFile);
    let {meta, video} = record;
    if (!video && record.downloadTarget && fs.lstatSync(record.downloadTarget,{throwIfNoEntry:false})?.isFile()) {
      record.video = video = record.downloadTarget;
      projects.save(record);
    }
    if (video && !fs.lstatSync(video,{throwIfNoEntry:false})?.isFile()) throw new Error('O vídeo original deste projeto foi movido ou apagado.');
    const hasAudioFirstReady = audioFirstMode && mediaFileExists(record.audioFile);
    const hasSectionPlan = Boolean(audioFirstMode && meta && record.segments?.length && record.proposals?.length);
    if (!video && !hasAudioFirstReady && !hasSectionPlan) {
      if (input.youtubeSessionSource && !youtubeSession) throw new Error('Entre novamente no YouTube e inicie o download do vídeo.');
      update('metadata', cookieFile || firefoxProfile ? 'Acessando o vídeo com a sessão do YouTube…' : 'Lendo informações do vídeo…', 3);
      const sourceOptions = buildSourceOptions();
      if (input.localVideo) {
        let output = '';
        await runVideo(tool('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', input.localVideo], line => { output += line + '\n'; });
        const probe = JSON.parse(output);
        const streams = probe.streams || [];
        if (!streams.some(stream => stream.codec_type === 'video')) throw new Error('O arquivo selecionado não tem uma faixa de vídeo.');
        if (!streams.some(stream => stream.codec_type === 'audio')) throw new Error('O arquivo selecionado não tem áudio para transcrever.');
        meta = {title:path.parse(input.localVideo).name, duration:Number(probe.format?.duration) || 0};
      } else {
        const metaFile = path.join(folder, 'metadata.json');
        await runVideo(downloader, [...sourceOptions, '--dump-single-json', '--skip-download', input.url], line => {
          if (line.startsWith('{')) { try { fs.writeFileSync(metaFile, line); } catch {} }
        });
        try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); }
        catch { throw new Error('Não consegui ler os dados do link. Confira se é um replay público compatível.'); }
        if (meta.is_live || meta.live_status === 'is_live') throw new Error('Este link é uma live em andamento. Esta versão trabalha com VODs e replays já encerrados.');
        if (kickSource && ['private','subscriber_only','needs_auth'].includes(meta.availability)) {
          throw new Error('Este vídeo da Kick tem o acesso restrito. Use um replay ou clipe público.');
        }
      }
      const minimum = range?.min || (longClip ? input.duration : 15);
      if (!input.fixed && (range || longClip) && Number(meta.duration) > 0 && meta.duration < minimum) {
        const size = minimum >= 60 ? minimum / 60 + ' minutos' : minimum + ' segundos';
        throw new Error('O vídeo tem menos de ' + size + '. Escolha outro vídeo.');
      }
      const title = meta.title || 'video';
      video = input.localVideo;
      // Kick usa HLS segmentado. Baixe o vídeo inteiro uma vez para manter os tempos da revisão e dos cortes.
      if (!video && audioFirstMode && !kickSource) {
        const audioDownloadPath = path.join(downloadStage, 'audio_origem.%(ext)s');
        update('download', `Baixando apenas o áudio: ${title}`, 8);
        await runVideo(downloader, [...sourceOptions, '--newline', '-f', 'ba/w/b', '-o', audioDownloadPath, input.url], line => {
          const match = line.match(/(\d+(?:\.\d+)?)%/);
          if (match) { videoJob.percent = Math.min(50, 8 + Math.round(Number(match[1]) * 0.42)); videoJob.message = `Baixando áudio da live… ${match[1]}%`; }
        });
        const downloadedAudio = fs.readdirSync(downloadStage).map(n => path.join(downloadStage,n)).find(p => /^audio_origem\./i.test(path.basename(p)));
        if (!downloadedAudio) throw new Error('O download do áudio terminou, mas não encontrei o arquivo.');
        const audioWav = path.join(originals, `${key}_audio.wav`);
        update('audio', 'Convertendo áudio para análise de picos…', 52);
        await runVideo(tool('ffmpeg'), ['-y', '-i', downloadedAudio, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioWav])
          .catch(error => { throw checks.friendlyAudioError(error); });
        fs.rmSync(downloadedAudio, {force:true});
        record.meta = meta = {title, duration:meta.duration, heatmap:meta.heatmap};
        record.audioFile = audioWav;
        record.sourceDuration = Number(meta.duration) || 0;
        projects.save(record);
      } else if (!video) {
        const videoPath = path.join(downloadStage, 'origem.%(ext)s');
        const early = earlyAudio.worth({duration:meta.duration,kick:kickSource,formats:meta.formats,segments:record.segments});
        update('download', early ? `Baixando o áudio: ${title}` : `Baixando: ${title}`, 8);
        const downloadArgs = [...sourceOptions,...downloadOptions(processingPreferences().profile,input.downloadResolution),
          '--newline','-f','bv*+ba/b','--merge-output-format','mp4','-o',videoPath,input.url];
        const keepVideo = downloaded => {
          if (cookieFile) clearYoutubeCookieFile(cookieFile);
          if (!downloaded) throw new Error('O download terminou, mas não encontrei o arquivo de vídeo.');
          const ext = path.extname(downloaded) || '.mp4';
          const target = path.join(originals, `${slug(title)}_${key}${ext}`);
          record.meta = {title,duration:meta.duration,heatmap:meta.heatmap};
          record.downloadTarget = target;
          projects.save(record);
          fs.renameSync(downloaded, target);
          record.video = video = target;
          delete record.downloadTarget;
          projects.save(record);
        };
        const fetchVideo = async (download,onPercent) => {
          await download(downloader, downloadArgs, line => {
            const match = line.match(/(\d+(?:\.\d+)?)%/);
            if (match) onPercent(match[1]);
          });
          keepVideo(fs.readdirSync(downloadStage).map(n => path.join(downloadStage,n)).find(p => /[\\/]origem\.(mp4|mkv|webm|mov)$/i.test(p)));
        };
        const showPercent = value => { videoJob.fraction = Number(value)/100; videoJob.percent = Math.min(53, 8 + Math.round(Number(value) * 0.45)); videoJob.message = `Baixando vídeo… ${value}%`; };
        if (!early) await fetchVideo(runVideo,showPercent);
        else {
          const part = id => fs.readdirSync(downloadStage).map(n => path.join(downloadStage,n)).find(p => path.basename(p).startsWith('parte-'+id+'.'));
          let audioReady;
          const audioArrived = new Promise(resolve => { audioReady = resolve; });
          pendingVideo = earlyAudio.background(signal,async own => {
            const apart = (exe,args,onLine) => runDownloadApart(exe,args,onLine,own);
            const onVideoPercent = value => {
              videoPercent = value;
              if (waitingVideo) videoJob.message = `Terminando de baixar o vídeo… ${value}%`;
            };
            try {
              let audioPart, videoPart;
              await apart(downloader,[...sourceOptions,...downloadOptions(processingPreferences().profile,input.downloadResolution),
                ...earlyAudio.downloadArgs(downloadStage,kickSource),input.url],earlyAudio.reader({
                onAudio:id => { audioPart = part(id); audioReady(audioPart); },
                onVideo:id => { videoPart = part(id); },
                onPercent:(kind,value) => {
                  if (kind === 'video') return onVideoPercent(value);
                  videoJob.percent = Math.min(50,8 + Math.round(Number(value) * 0.42));
                  videoJob.fraction = Number(value)/100;
                  videoJob.message = `Baixando o áudio… ${value}%`;
                }}));
              if (!audioPart || !videoPart) throw new Error('o site não separa áudio e vídeo');
              const joined = path.join(downloadStage,'juntos.mp4');
              await apart(tool('ffmpeg'),['-v','error','-y','-i',videoPart,'-i',audioPart,'-map','0:v:0','-map','1:a:0','-c','copy',joined]);
              keepVideo(joined);
            } catch (error) {
              own.throwIfAborted();
              console.warn('Download em partes indisponível, baixando de uma vez:',error.message);
              await fetchVideo(apart,onVideoPercent);
            } finally { audioReady(); }
          });
          const early = await audioArrived;
          signal.throwIfAborted();
          if (early && !pendingVideo.done()) {
            update('audio','Preparando áudio para transcrição…',52);
            const partial = path.join(folder,'audio-parcial.wav');
            await runVideo(tool('ffmpeg'),['-y','-i',early,'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',partial]);
            fs.renameSync(partial,path.join(folder,'audio.wav'));
            record.earlyAudio = true;
          } else await pendingVideo.wait();
        }
      }
      record.meta = meta = {title, duration:meta.duration, heatmap:meta.heatmap};
      if (video) record.video = video;
      if (!pendingVideo || pendingVideo.done()) delete record.downloadTarget;
      projects.save(record);
    }
    let {captionSegments, segments} = record;
    let energy;
    const transcriptCheckpoint = transcriptionCheckpoint(record);
    if (!segments) {
      const audio = audioFirstMode && record.audioFile && fs.existsSync(record.audioFile)
        ? record.audioFile
        : path.join(folder, 'audio.wav');
      if (!fs.existsSync(audio)) {
        update('audio', 'Preparando áudio para transcrição…', 55);
        await runVideo(tool('ffmpeg'), ['-y', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audio])
          .catch(error => { throw checks.friendlyAudioError(error); });
      }
      const selectedModel = enhancements.transcriptionModel;
      const modelId = cloudCaptionProvider(selectedModel) ? selectedModel : await speechModel(enhancements);
      const modelLabel = captionModels.get(modelId).label;
      const threads = processingThreads();
      update('transcribe', 'Preparando ' + modelLabel + '…', 59);
      const cloud = cloudCaptionProvider(modelId);
      const splitWords = enhancements.wordCaptions;
      const language = 'pt';
      // With early audio the source stays the same whether or not the video has arrived after a pause.
      const sourcePath = video || audio;
      const stat = fs.statSync(sourcePath);
      const checkpoint = {file:transcriptCheckpoint,source:record.earlyAudio ? [input.url,meta.duration] : [sourcePath,stat.size,stat.mtimeMs]};
      const alignFile = transcriptCheckpoint+'.alinhamento';
      const model = cloud ? null : await prepareModel(path.join(DATA,'caption-models'),modelId,signal,(message, percent) => {
        update('transcribe',message,59 + Math.round((percent || 0) * 0.05));
      });
      const resumedSpeech = fs.existsSync(transcriptCheckpoint);
      const recognitionStarted = performance.now();
      update('transcribe','Transcrevendo com ' + modelLabel + '…',65);
      videoJob.speechModel = modelId;
      videoJob.stageStarted = Date.now();
      videoJob.speechGuess = (await speechPlan(modelId)).options.find(option => option.id === modelId)?.pace;
      const showProgress = (percent,part,total) => {
        videoJob.fraction = percent/100;
        videoJob.fractionFrom ??= videoJob.fraction;
        videoJob.percent = Math.max(videoJob.percent,Math.min(72,65+Math.round(percent*.07)));
        videoJob.message = 'Transcrevendo áudio' + (part ? ' · trecho '+part+' de '+total : '') + ' · '+Math.floor(percent)+'% da etapa';
        if(part && part!==videoJob.audioPart)require('./support-log').log('whisper',null,videoJob.percent,part,total);
        videoJob.audioPart=part; videoJob.audioTotal=total;
      };
      energy = await scanWavEnergy(audio,signal);
      if (input.signals?.audio !== false) {
        update('transcribe','Localizando picos no áudio…',65);
        const windows = await findAudioHooks(audio,{energy,duration:meta?.duration,count:input.count});
        record.audioPeaks = windows.filter(w => w.score > 1 && w.start <= w.peakTime && w.peakTime < w.end).map(w => w.peakTime);
      }
      if (cloud) {
        const recognized = await transcribeCloud(audio,videoJob,showProgress,enhancements.preciseCaptions || splitWords,modelId,checkpoint);
        ({segments,captionSegments} = recognized);
        record.diagnostics.whisperBackend = modelLabel + ' · API';
      } else if (modelId === 'parakeet') {
        const recognized = await transcribeParakeet(model,audio,threads,videoJob,showProgress,checkpoint);
        segments = recognized.phrases;
        captionSegments = splitWords ? recognized.words : segments;
        record.diagnostics.whisperBackend = 'Parakeet v3 · CPU';
      } else {
        const compute = async (pcmDuration,pcmPlan) => {
          const prefs=processingPreferences();
          const overlap=diag && require('./speech-cache.cjs').canOverlap(input,prefs,pcmDuration,diag.plan().gpu,os.freemem(),lowMemory(),scheduler.directRead(prefs,os.totalmem(),modelBytes(input.ai?.model)));
          const cancel=new AbortController();
          const timer=overlap && setTimeout(async()=>{
            try{
              if(lowMemory() || os.freemem()<10*1024**3)return;
              const hw=await diag.detect();
              if(!hw.gpus.some(g=>g.freeGB>=4 && g.vramGB>=7))return;
              const warmSignal=AbortSignal.any([signal,cancel.signal,AbortSignal.timeout(45000)]);
              const ai=await checkRankingModel(input.ai,warmSignal);
              record.diagnostics.preparingModel=true;
              const response=await fetch(OLLAMA_URL+'/api/generate',{method:'POST',redirect:'error',
                headers:{'Content-Type':'application/json'},signal:warmSignal,
                body:JSON.stringify({model:ai.model,stream:false,options:{...ollamaPerformanceOptions(ai.model),num_ctx:2048}})});
              await response.text();
              record.diagnostics.modelPrepared=response.ok;
            }catch{record.diagnostics.modelPrepared=false}
          },100);
          try{
            // Without a graphics card, long silences stay out of the transcription.
            let parts = null;
            const lean = path.join(folder,'audio-enxuto.wav');
            if (splitWords && !whisperGpu(enhancements).useVulkan) {
              const total = pcmDuration > 0 ? pcmDuration : await transcriptionAudioDuration(audio,videoJob);
              parts = await require('./silence-skip').prepare(audio,lean,total,(args,onLine) => runVideo(tool('ffmpeg'),args,onLine))
                .catch(error => { signal.throwIfAborted(); console.warn('Silêncios mantidos:',error.message); return null; });
            }
            if (parts) {
              const {phrases,...found} = await transcribeWhisperBlocks(model,lean,threads,videoJob,showProgress,enhancements,
                {...checkpoint,source:[checkpoint.source,'sem-silencio',parts],modelId,language,splitWords});
              return {...found,cues:require('./silence-skip').restore(found.cues,parts)};
            }
            return await transcribeWhisperBlocks(model,audio,threads,videoJob,showProgress,enhancements,
              {...checkpoint,modelId,language,splitWords,pcmDuration,pcmPlan});
          }catch(error){cancel.abort();throw error}
          finally{if(timer)clearTimeout(timer)}
        };
        const recognized = process.env.CORTES_LAB === "1" ? await require("./speech-cache.cjs").recognize(
          DATA,audio,[model,whisperPath()],require("./speech-cache.cjs").keyOptions({modelId,language,splitWords,vulkan:enhancements.whisperVulkan,profile:processingPreferences().profile,gpu:diag.plan().gpu}),signal,compute
        ) : await compute();
        record.diagnostics.whisperBackend = modelLabel + " · " + recognized.backend + (recognized.cacheHit ? " · cache" : "");
        captionSegments = recognized.cues;
        segments = splitWords ? (recognized.phrases ?? mergeSpeechSegments(captionSegments)) : captionSegments;
      }
      const loops = !cloud && enhancements.recognitionCleanup !== false;
      const cleaned = await (diag ? require('./speech-cache.cjs').clean(segments,captionSegments,energy,loops,signal)
        .catch(error => {
          signal.throwIfAborted();
          require('./support-log').log('limpeza-rust',error);
        }) : null) || cleanTranscript(segments,captionSegments,energy,loops);
      ({segments,captionSegments} = cleaned);
      if (cleaned.silence) record.diagnostics.filteredSilence = cleaned.silence;
      if (cleaned.repeats) record.diagnostics.filteredRepeats = cleaned.repeats;
      record.diagnostics.whisperSpeech = Math.round(performance.now()-recognitionStarted);
      if (!resumedSpeech && !cloud) eta.learn(RHYTHM(),{['transcribe:'+modelId]:record.diagnostics.whisperSpeech},meta.duration);
      if (!segments.length) throw new Error('Não encontrei falas neste vídeo.');
      Object.assign(record,{segments,captionSegments});
      projects.save(record);
      fs.promises.rm(transcriptCheckpoint,{force:true}).catch(() => {});
      fs.promises.rm(alignFile,{force:true}).catch(() => {});
    }
    if (!record.proposals) {
      if(['auto','Gameplay','Podcast'].includes(input.profileChoice)) {
        input.memoryProfile=checks.profile(input.profileChoice,meta.title,segments);
      }
      input.ai = await checkRankingModel(input.ai,signal);
      videoJob.ollamaModel = input.ai.provider === 'ollama' ? input.ai.model : null;
      const label = input.ai.provider === 'api' ? 'API' : 'IA local';
      update('ranking',label + ' analisando a transcrição com ' + input.ai.model + '…',77);
      const examples = [];
      if (input.ai.provider === 'ollama' && videoEnhancementOptions().learnFromCuts === true) {
        try { examples.push(...feedback.examplesFor(record)); }
        catch (error) { console.warn('Não consegui ler a memória de cortes:',error.message); }
      }
      record.sourceDuration = Number(meta.duration) || segments.at(-1).end;
      const {proposals,used} = await analyzeProject(record,{examples,signal,checkpoint:'ranking',diagnostics:record.diagnostics,
        onModelUsed:model => (videoJob.ollamaModels ??= new Set()).add(model),
        progress:(done,total) => update('ranking',label + ' analisando parte ' + done + ' de ' + total + '…',77 + Math.round(done/total*7)),
        onSemantic:() => update('ranking','Buscando exemplos pelo significado…',77),
        retry:() => update('ranking','O Ollama falhou neste trecho. Tentando a análise novamente…',videoJob.percent)})
        .catch(error => {
          if (error.code !== 'NO_CUTS' || !input.reviewBeforeExport) throw error;
          const {start,end} = require('./engagement').reviewWindow(segments,record.sourceDuration,input);
          if (end < 1) throw error;
          record.reviewNotice = 'A IA não encontrou um bom corte. Confira a sugestão baseada na fala antes de exportar.';
          return {proposals:[{id:0,start,end,selected:false,title:'Trecho para revisar'}],used:new Set()};
        });
      if (input.simple) for (const proposal of proposals) Object.assign(proposal,simpleClip(input.simple,proposal.title));
      record.proposals = proposals;
      record.reviewNotice ||= checks.countNotice(proposals.length,input.count) || undefined;
      if(diag)prepareDetector();
      eta.learn(RHYTHM(),{download:record.earlyAudio ? 0 : record.diagnostics.download,metadata:record.diagnostics.metadata,audio:record.diagnostics.audio,
        ranking:Date.now()-videoJob.stageStarted},meta.duration);
      update('selected','Sugestões salvas.',85);
      if (used.size) record.diagnostics.feedbackExamples = used.size;
      projects.save(record);
      clearRankingCheckpoints(record,'ranking','shortlist');
      markFeedbackUsed(used);
    }
    if (pendingVideo) {
      if (!pendingVideo.done()) {
        waitingVideo = videoJob.finishing = true;
        update('download',`Terminando de baixar o vídeo… ${videoPercent}%`,85);
      }
      await pendingVideo.wait();
    }
    if (audioFirstMode && !input.localVideo && !video) {
      const needVideo = input.reviewBeforeExport ? record.proposals : record.proposals.filter(p => p.selected);
      if (needVideo.some(p => !p.sourceVideo || !fs.existsSync(p.sourceVideo))) {
        const sourceOptions = buildSourceOptions();
        const dlArgs = downloadOptions(processingPreferences().profile,input.downloadResolution);
        try {
          await downloadSelectiveClipSections({
            proposals:needVideo,url:input.url,destDir:originals,key,sourceOptions,downloader,downloadArgs:dlArgs,
            duration:record.sourceDuration,signal,
            onProgress:(done,total) => update('download',`Baixando os trechos em HD (${done + 1} de ${total})…`,85)
          });
          projects.save(record);
        } catch (error) {
          signal.throwIfAborted();
          console.warn('Download seletivo indisponível, baixando vídeo completo:',error.message);
          const videoPath = path.join(downloadStage,'origem.%(ext)s');
          update('download','Baixando vídeo completo…',85);
          await runVideo(downloader,[...sourceOptions,...dlArgs,'--newline','-f','bv*+ba/b','--merge-output-format','mp4','-o',videoPath,input.url],() => {});
          const downloaded = fs.readdirSync(downloadStage).map(n => path.join(downloadStage,n)).find(p => /\.(mp4|mkv|webm|mov)$/i.test(p));
          if (!downloaded) throw error;
          video = path.join(originals,`${slug(meta.title || 'video')}_${key}${path.extname(downloaded) || '.mp4'}`);
          fs.renameSync(downloaded,video);
          record.video = video;
          projects.save(record);
        }
        if (cookieFile) clearYoutubeCookieFile(cookieFile);
      }
    }
    await placeCamera(record,signal);
    if(input.quality && !record.screened && !record.exportRequested) {
      update('selected','Verificando a qualidade dos cortes…',85);
      await screenProposals(record,runVideo,signal,energy);
      energy=null;
      projects.save(record);
    }
    if (input.reviewBeforeExport && !record.exportRequested) {
      attachReviewSource(videoJob);
      videoJob.reviewNotice = record.reviewNotice;
      update('review', 'Revise e escolha os cortes que deseja exportar.', 85);
      record.diagnostics.toReviewMs ??= processingTotals(record.diagnostics).review;
      projects.save(record);
      return;
    }
    const selected = choosing.toExport(record);
    if (selected.length) update('export','Preparando os cortes selecionados…',85);
    const preparedAt = performance.now();
    const clips = [];
    const mediaByClip = new Map();
    const whole = fullVideo(record);
    for (const proposal of selected) {
      const {captionEdits,burnCaptions,captionAlternative,...clip} = proposal;
      const media = whole || segmentVideo(record,clip);
      if (!coversRange(media,clip.start,clip.end)) {
        throw new Error('O corte “'+(clip.title || 'Selecionado')+'” está fora do vídeo disponível. Confira os limites ou reabra o original.');
      }
      if (!media.full) clip.sourceEnd = media.end;
      clips.push(clip);
      mediaByClip.set(clip.id,media);
    }
    let silenceByClip = new Map();
    if (enhancements.trimPauses && !input.fixed && clips.length) {
      if (whole && !record.globalTracks?.length && !clips.some(c=>c.tracks?.length)) silenceByClip = await sharedSilenceRanges(runBatchVideo,whole.file,clips,signal);
      else await scheduler.batches(clips,batchCapacity,async clip => {
        const media = mediaByClip.get(clip.id);
        silenceByClip.set(clip.id,await detectSilenceRanges(runBatchVideo,media.file,localBounds(clip,media)));
      },signal);
    }
    record.diagnostics.exportPreparation = (record.diagnostics.exportPreparation || 0) + Math.round(performance.now()-preparedAt);
    const whisperXAuto = !input.manual && (input.whisperX === true || input.burnSubtitles || selected.some(c=>c.burnCaptions));
    const selectedTiming = whisperXAuto || (!input.manual && enhancements.preciseCaptions);
    const captionFallback = undefined;
    const aligned = new Map();
    if (selectedTiming) {
      const pending = clips.filter(clip => {
        const proposal = record.proposals.find(item => item.id === clip.id);
        return !proposal.captionEdits?.length && !proposal.captionTimes?.length && !proposal.captionAlternative;
      });
      if (diag && pending.length) await releasePrivateModels();
      for (let i = 0; i < pending.length; i += 3) {
        const group = pending.slice(i,i+3);
        const began = performance.now();
        let alignmentFolder;
        update('export',whisperXAuto ? 'Transcrevendo os cortes selecionados com Large-v3…' : 'Alinhando legendas dos cortes selecionados com Large-v3…',85);
        try {
          alignmentFolder = await fs.promises.mkdtemp(path.join(WORK,'al-'));
          for (const [id,words] of await alignCutBatch(record,group,alignmentFolder,videoJob,whisperXAuto)) aligned.set(id,words);
        } catch (error) {
          signal.throwIfAborted();
          console.warn('Preparação das legendas selecionadas:',error.message);
        } finally {
          record.diagnostics.whisperAlignment = (record.diagnostics.whisperAlignment || 0) + Math.round(performance.now()-began);
          if (alignmentFolder) await fs.promises.rm(alignmentFolder,{recursive:true,force:true,maxRetries:3}).catch(() => {});
        }
      }
    }
    const autoLearnCaptions = videoEnhancementOptions().learnFromSubtitleExports === true;

    const exportCapacity = () => enhancements.speakerReframe || autoLearnCaptions && selected.some(p=>p.captionEdits?.length)
      ? 1 : exportCapacityNow();
    // O mesmo corte com o mesmo título volta para o mesmo arquivo ao exportar de novo.
    const names = record.exportNames = record.exportNames?.project === record.id ? record.exportNames : {project:record.id,clips:{}};
    const outputName = (id,title) => {
      const wanted = exportName(title), before = names.clips[id];
      const mine = before && path.join(output,before.name + '.mp4');
      if (before?.title === wanted && (!fs.existsSync(mine) || before.stamp && ownsFile(mine,before.stamp,() => true))) return before.name;
      const name = freeName(output,title,new Set(Object.values(names.clips).map(item => item.name.toLowerCase())));
      names.clips[id] = {title:wanted,name};
      return name;
    };
    await scheduler.batches(selected,exportCapacity,async (proposal,index,width) => {
      signal.throwIfAborted();
      const {captionEdits,burnCaptions} = proposal;
      const c = clips[index];
      const alignedCaptions = aligned.get(c.id);
      const captionAlternative = proposal.captionAlternative || alignedCaptions;
      const titleSource = captionEdits?.length ? {cues:draftCaptionCues(record,{...c,captionAlternative,captionEdits})} : captionAlternative;
      c.title=exportTitle(c,titleSource,segments,input.reviewBeforeExport);
      if (input.simple?.hook && c.layout?.title && c.layout.title.text === proposal.title?.slice(0,72)) {
        c.layout = {...c.layout,title:{...c.layout.title,text:c.title.slice(0,72)}};
      }
      const base = slug(c.title || proposal.title || meta.title) + '_' + key + '_corte_' + String(record.proposals.indexOf(proposal) + 1).padStart(2,'0');
      const finalName = outputName(proposal.id,c.title || proposal.title || meta.title);
      const finalFile = path.join(output,finalName + '.mp4'), coverFile = path.join(output,finalName + '.jpg');
      const mp4 = path.join(downloadStage,base + '.mp4');
      const srt = path.join(downloadStage,base + '.srt');
      update('export','Exportando corte ' + (index + 1) + ' de ' + selected.length + '…',85 + Math.round(index / selected.length * 14));
      const full = [{start:0,end:c.end-c.start,outputStart:0}];
      const trimmed = silenceByClip.get(c.id) || full;
      const reordered = Boolean(c.pieces?.length || clipTime.openingRanges(c));
      const keep = clipSource.exportKeep(c,trimmed,{minimum:range?.min,fixed:input.fixed});
      const reviewedSrt = reordered || record.captionTiming === 2 || captionEdits || c.captionTimes || captionAlternative || burnCaptions !== undefined
        ? exportDraftCaptions(record,{...c,captionEdits,captionAlternative},keep) : undefined;
      const renderStarted = performance.now();
      let burnSubtitles = await renderClip({runVideo:runBatchVideo,signal,width,media:mediaByClip.get(c.id),folder,base,mp4,srt,c,keep,captionSegments,reviewedSrt,
        alignedWords:captionAlternative?.words,projectId:record.id,
        input:{...input,burnSubtitles:c.customCaptions?false:(burnCaptions ?? input.burnSubtitles)},
        onEncoder:name => { record.diagnostics.videoEncoder = name; },
        onReframe:message => { if (message) videoJob.message = message; }});
      signal.throwIfAborted();
      const applied=await studio5.processClip({file:mp4,srt,clip:{...c,captionAlternative},keep,runVideo:runBatchVideo,tool,record,signal,horizontal:composition.clipFormat(c,input.horizontal)==='horizontal',burn:burnCaptions??input.burnSubtitles});
      if(c.customCaptions)burnSubtitles=applied;
      signal.throwIfAborted();
      record.diagnostics.renderClips = (record.diagnostics.renderClips || 0) + Math.round(performance.now()-renderStarted);
      return async () => {
        publishClip(srt,mp4,captionFile(finalFile),finalFile);
        const stamp = names.clips[proposal.id].stamp = fileStamp(finalFile);
        const chosenCover = pilot.coverFile(DATA,{id:record.id,clipId:proposal.id});
        if (fs.existsSync(chosenCover)) {
          try { fs.copyFileSync(chosenCover,coverFile); } catch (error) { console.warn('Capa do corte:',error.message); }
        } else if (input.simple?.cover) {
          try { await runVideo(tool('ffmpeg'),['-y','-ss','1','-i',finalFile,'-frames:v','1','-update','1','-q:v','2',coverFile],() => {}); }
          catch (error) { signal.throwIfAborted(); console.warn('Capa do corte:',error.message); }
        }
        let learnedCaptions, captionLearningFailed;
        if (autoLearnCaptions && captionEdits?.length) {
          try { learnedCaptions = learnDraftCaptions(record,{...c,captionAlternative},new Map(captionEdits),keep).learned; }
          catch (error) {
            captionLearningFailed = true;
            console.warn('Não consegui aprender com a legenda exportada:',error.message);
          }
        }
        const excerpt = clipTranscript(segments,c,longClip);
        record.completed.push({...c,format:composition.clipFormat(c,input.horizontal),name:finalName + '.mp4',stamp,proposalId:proposal.id,burnSubtitles,learnedCaptions,captionLearningFailed,alignedCaptions,
          captionEngine:alignedCaptions ? 'Large-v3' : proposal.captionEngine,
          captionTimeline:enhancements.trimPauses || reordered ? keep : undefined,
          text:excerpt.slice(0,220),aiScore:c.aiScore ?? c.score,heatmapScore:c.heatmapScore ?? null});
        projects.save(record);
      };
    },signal);
    if (!input.reviewBeforeExport && record.proposals.some(c=>!c.selected && Object.keys(c.warnings||{}).length)) {
      input.reviewBeforeExport=true;
      record.reviewNotice=record.completed.length+' exportado(s). Revise os alertas e marque os cortes que deseja liberar.';
      attachReviewSource(videoJob);
      videoJob.reviewNotice=record.reviewNotice;
      update('review',record.reviewNotice,85);
      projects.save(record);
      return;
    }
    if (record.staying && choosing.pending(record).length) return returnToChoice(videoJob);
    delete record.staying;
    delete record.exportOnly;
    const formats = new Set(record.completed.map(clip => composition.clipFormat(clip,input.horizontal)));
    const format = formats.size > 1 ? 'mixed' : composition.clipFormat(record.completed[0],input.horizontal);
    const order=new Map(record.proposals.map((p,i)=>[p.id,i]));
    record.completed.sort((a,b)=>order.get(a.proposalId)-order.get(b.proposalId));
    let montageName,montageWarning;
    if(record.montage && (record.completed.length>1 || record.globalTracks?.length)){
      update('export','Montando a sequência final…',99);
      try{
        montageName=await require('./timeline-render').assemble({clips:record.completed,output,downloadStage,runVideo,tool,signal,record});
      }catch(error){
        signal.throwIfAborted();
        console.warn('Montagem:',error.message);
        montageWarning='Falha na montagem. Confira as fontes e faixas. Os cortes individuais foram preservados.';
      }
    }
    record.result = {id:key,manual:!!input.manual,montageName,montageWarning,originalCleanup:input.trashOriginal ? 'pending' : 'kept',
      sourceDuration:record.sourceDuration,title:meta.title,format,
      model:(input.ai.provider === 'api' ? 'API · ' : '') + input.ai.model,clips:record.completed,
      output,burnSubtitles:input.burnSubtitles,captionFallback:captionFallback || (whisperXAuto && selectedTiming && selected.some(clip => !aligned.has(clip.id) && !clip.captionEdits?.length && !clip.captionTimes?.length && !clip.captionAlternative) ? 'Alguns cortes mantiveram a legenda da transcrição. Confira as falas antes de postar.' : undefined),heatmapUsed:record.completed.some(clip => clip.heatmapScore != null)};
    update('done','Concluído: ' + record.completed.length + ' corte(s) exportado(s).',100);
    record.diagnostics.toExportMs = processingTotals(record.diagnostics).total;
    projects.save(record);
    attachReviewSource(videoJob);
  } catch (err) {
    if (record.pausedPhase && signal.aborted) {
      await finishPause(videoJob);
      return;
    }
    if (!signal.aborted) videoJob.failure = {phase:videoJob.phase,message:String(err.message || err),stack:String(err.stack || '')};
    if (record.staying) {
      if (!signal.aborted) {
        console.error('Exportação:',err.message);
        require('./support-log').log(videoJob.phase,err,videoJob.percent);
      }
      return returnToChoice(videoJob,signal.aborted ? 'Exportação cancelada.' : exportProblem(err));
    }
    if (!signal.aborted && videoJob.phase === 'ranking' && !err.keepProgress) clearRankingCheckpoints(record,'ranking','shortlist');
    if (!signal.aborted) require('./support-log').log(videoJob.phase,err,videoJob.percent,videoJob.audioPart,videoJob.audioTotal);
    record.lastDiagnostic = diagnosticFailure(signal.aborted ? signal.reason : err,videoJob.phase);
    if (signal.aborted) update('cancelled', signal.reason.message, videoJob.percent);
    else if (firefoxProfile && /(?:failed to load cookies|cookies database|database is locked)/i.test(err.message)) {
      videoJob.youtubeLoginRequired = true;
      update('error', 'Feche a janela de login aberta pelo app e tente de novo. Se a sessão expirou, entre no YouTube outra vez.', videoJob.percent);
    } else if (/\[youtube\].*(?:sign in to confirm|confirm you.re not a bot|login required|cookies.*(?:expired|no longer valid))/i.test(err.message)) {
      videoJob.youtubeLoginRequired = true;
      let message = 'O YouTube pediu login para baixar este vídeo. Clique em “Entrar no YouTube”.';
      if (cookieFile) message = 'O YouTube ainda exige login. Importe cookies recentes ou use um vídeo do PC.';
      if (input.youtubeSessionSource === 'browser') message = 'O YouTube ainda exige login. Entre novamente pelo app, feche a janela de login e tente de novo. Você também pode usar um vídeo do PC.';
      update('error', message, videoJob.percent);
    } else if (kickSource && /(?:\[kick:(?:vod|clip)\]|Kick API).*(?:subscription|private|video not found|clip not found|login required)/i.test(err.message)) {
      update('error','A Kick informou que o vídeo está indisponível ou tem o acesso restrito. Confira se o replay ou clipe está público.',videoJob.percent);
    } else update('error', err.message || 'Erro inesperado.', videoJob.percent);
  } finally {
    // After an error or a pause nothing keeps downloading behind the person's back.
    await pendingVideo?.stop();
    if (['error','cancelled','review','done'].includes(videoJob.phase)) try { reports.add(videoJob); } catch (error) { console.error('Relatório:',error.message); }
    if (['error','cancelled'].includes(videoJob.phase)) {
      delete record.result;
      try { projects.save(record); } catch {}
    }
    if (cookieFile) clearYoutubeCookieFile(cookieFile);
    fs.rm(folder, { recursive: true, force: true, maxRetries: 5 }, () => {});
    fs.rm(downloadStage, { recursive: true, force: true, maxRetries: 5 }, () => {});
  }
}

function returnToChoice(videoJob,notice) {
  const {record} = videoJob;
  choosing.keepChoosing(record);
  attachReviewSource(videoJob);
  Object.assign(videoJob,{phase:'review',message:notice || 'Corte exportado.',percent:100,reviewNotice:notice,updatedAt:Date.now()});
  projects.save(record);
}
// Pergunta curta à mesma IA que escolhe os cortes. Solta a memória logo depois.
async function askForText(messages) {
  const settings = aiSettings(), isApi = settings.provider === 'api';
  if (isApi && (!globalThis.CORTES_AI_API_KEY || !settings.apiModel)) throw Error('A IA online não está configurada.');
  const status = isApi ? null : await getOllamaStatus();
  // Um texto curto não precisa da IA pesada: a mais leve instalada responde antes e ocupa menos memória.
  const model = isApi ? settings.apiModel : require('./describe-clip').lightest(status.models,require('./qwen-catalog.json')) || (status.selectedInstalled && selectedModel());
  if (!model) throw Error('A IA local não está pronta.');
  const response = await fetch(isApi ? settings.apiEndpoint.replace(/\/+$/,'')+'/chat/completions' : OLLAMA_URL+'/api/chat',{
    method:'POST',headers:{'Content-Type':'application/json',...(isApi && {Authorization:'Bearer '+globalThis.CORTES_AI_API_KEY})},signal:AbortSignal.timeout(25000),
    body:JSON.stringify(isApi ? {model,messages,temperature:.8,max_tokens:200,response_format:{type:'json_object'}} :
      {model,messages,stream:false,think:false,format:'json',keep_alive:'90s',options:{...ollamaPerformanceOptions(model),temperature:.8,num_predict:120,num_ctx:2048}})});
  if (!response.ok) throw Error('A IA não respondeu (HTTP '+response.status+').');
  const reply = await response.json();
  return JSON.parse(isApi ? reply.choices?.[0]?.message?.content : reply.message?.content);
}
async function checkRankingModel(ai,signal) {
  if (ai.provider === 'api') {
    if (!globalThis.CORTES_AI_API_KEY) throw new Error('Salve a chave da API nas configurações de IA.');
    return ai;
  }
  if(diag&&!ALLOWED_MODELS.has(ai.model))throw Error('O modelo anterior não está no catálogo validado. Selecione o modelo para este projeto.');
  const model = supportedLocalModel(ai.model);
  const ollama = await getOllamaStatus(model);
  signal.throwIfAborted();
  if (!ollama.available || !ollama.selectedInstalled) {
    throw new Error('Este projeto usa a IA ' + model + ', que não está instalada. Escolha esse modelo em Configurações → Avançado → Modelo e pastas da IA, baixe em Inteligência e retome o projeto.');
  }
  if(diag && !require('./model-engine.cjs').isManual() && !require('./model-engine.cjs').installed(require('./qwen-catalog.json').find(item=>item.id===model)))throw Error('Pesos diferentes do catálogo validado. Confira a instalação do modelo.');
  return model === ai.model ? ai : {...ai,model};
}

function transcriptionCheckpoint(record) {
  return path.join(DATA,'transcricoes-parciais',record.id+'.json');
}

function rankingCheckpoint(record,phase) {
  return path.join(DATA,'analises-parciais',record.id+'-'+phase+'.json');
}

function clearRankingCheckpoints(record,...phases) {
  for (const phase of phases) {
    try { fs.rmSync(rankingCheckpoint(record,phase),{force:true}); } catch {}
  }
}

function naturalReviewBounds(clips,segments,duration,sourceDuration) {
  const endsSentence = segment => /[.!?…]["')\]”]*\s*$/.test(segment.text);
  const pause = (before,after) => !before || !after || after.start-before.end >= .58 || endsSentence(before);
  let lastAdjustedEnd = 0;
  return clips.map((clip,index) => {
    const first = segments.findIndex(segment => segment.end > clip.start && segment.start < clip.end);
    if (first < 0) return clip;
    let last = first;
    while (last+1 < segments.length && segments[last+1].start < clip.end) last++;
    const previous = clips[index-1];
    const next = clips[index+1];
    const minStart = Math.max(lastAdjustedEnd,clip.start-7,clip.end-duration,
      previous && previous.end > clip.start ? clip.start : previous?.end || 0);
    let start = clip.start, end = clip.end;
    for (let i=first; i>=0 && segments[i].start>=minStart; i--) {
      if (segments[i].start <= clip.start && pause(segments[i-1],segments[i])) { start=segments[i].start; break; }
    }
    const maxEnd = Math.min(sourceDuration,clip.end+5,start+duration,
      next && next.start < clip.end ? clip.end : next?.start ?? sourceDuration);
    if (!pause(segments[last],segments[last+1]) || segments[last].end > clip.end) {
      for (let i=last; i<segments.length && segments[i].end<=maxEnd; i++) {
        if (segments[i].end >= clip.end && pause(segments[i],segments[i+1])) { end=segments[i].end; break; }
      }
    }
    lastAdjustedEnd = end;
    return start === clip.start && end === clip.end ? clip : {...clip,start,end,contextAdjusted:true};
  });
}

const clipReviewFormat = {type:'object',required:['clips'],properties:{clips:{type:'array',items:{type:'object',required:['id','first','last','what','broken','empty','title','description','tags'],
  properties:{id:{type:'integer'},first:{type:'integer'},last:{type:'integer'},what:{type:'string'},broken:{type:'boolean'},empty:{type:'boolean'},title:{type:'string'},description:{type:'string'},tags:{type:'array',maxItems:3,items:{type:'string'}}}}}}};

const juryFormat = {type:'object',required:['clips'],properties:{clips:{type:'array',items:{type:'object',required:['id','what','approved','title','description','tags'],
  properties:{id:{type:'integer'},what:{type:'string'},approved:{type:'boolean'},title:{type:'string'},description:{type:'string'},tags:{type:'array',maxItems:3,items:{type:'string'}}}}}}};

// A transcrição escolhe os momentos e os limites. A IA local só aprova ou reprova, e dá nome ao que passou.
async function judgeSpeechClips(record,segments,{count,ai,heatmap,openRanges,signal,progress,diagnostics}) {
  const {input,sourceDuration} = record, range = input.contextRange, long = range?.long || LONG_CLIP_DURATIONS.has(input.duration);
  const videoEnd = Number(sourceDuration) || segments.at(-1)?.end || 0, automatic = count === 'max';
  if (LONG_CLIP_DURATIONS.has(input.duration) && !range && videoEnd < input.duration) throw new Error('O vídeo tem menos de ' + input.duration / 60 + ' minutos. Escolha uma duração menor.');
  const limit = automatic ? 80 : Math.min(Math.max(40,count+8),count*(input.quality?.mode === 'maximum' ? 5 : 3)+2);
  const started = performance.now();
  // "Cerca de 60 segundos" não pode virar 20: o corte fica perto do pedido. Na duração livre, a história costuma pedir uns 50 segundos.
  const max = range?.max ?? input.duration, near = !range && !long ? Math.max(15,Math.round(input.duration*.65)) : range?.min ?? 15;
  const search = min => speechPick.pick(segments,{words:record.captionSegments,min,max,ideal:long ? 0 : range ? Math.min(50,max) : input.duration*.9,exact:long && !range,limit,ranges:openRanges,videoEnd,
    peaks:ai.audioPeaks,request:ai.request,replay:(start,end) => heatmap.length ? replayScore(heatmap,start,end) : undefined})
    .filter(clip => long || !endsInSetupQuestion(timeline.overlap(segments,clip.start,clip.end)));
  let candidates = search(near);
  if (!candidates.length && near > 15 && !range) candidates = search(15);
  diagnostics.speechPickMs = Math.round(performance.now()-started);
  diagnostics.rankingMode = 'Transcrição escolhe · ' + ai.model + ' aprova';
  for (const clip of candidates) {
    Object.assign(clip,{aiScore:clip.score,heatmapScore:replayScore(heatmap,clip.start,clip.end)});
    if (ai.trainedRanker) adjustRanking(clip,ai.trainedRanker);
  }
  if (ai.trainedRanker) diagnostics.trainedRanking = 'Classificação treinada · ' + ai.trainedRanker.examples + ' cortes de treino';
  candidates.sort((a,b) => (b.learnedScore ?? b.score)-(a.learnedScore ?? a.score));
  // No automático a pessoa não disse quantos quer: só entra na fila o que a transcrição achou bom.
  if (automatic) candidates = candidates.filter((clip,i) => i < 3 || (clip.learnedScore ?? clip.score) >= 50);
  const system = 'Você é o jurado de cortes de vídeo. Os momentos já foram escolhidos pela transcrição e quase todos servem. A fala é espontânea e a transcrição tem erros e pouca pontuação: isso não é defeito. Cada item traz as falas de um corte. Para cada id responda: ' +
    'what: o assunto e o que acontece, em até 14 palavras. approved: true quando dá para entender um assunto, com notícia, caso, opinião forte, explicação, piada ou reação. ' +
    'approved: false somente quando o corte inteiro é cumprimento, pedido de inscrição, anúncio ou patrocínio, ajuste de equipamento, espera, falas soltas sem assunto ou frase feita sobre a vida sem contar caso nem motivo. ' + titleGuidance + titleStyle(ai.feedbackExamples) +
    ' Retorne somente JSON {"clips":[{"id":0,"what":"texto","approved":true,"title":"título","description":"descrição","tags":["assunto"]}]}.';
  const approved = [], size = 4;
  let answered = false;
  const scores = ai.semanticSearch && candidates.length ? await prepareSemanticScores(ai,Array.from({length:Math.ceil(candidates.length/size)},(_,i) =>
    candidates.slice(i*size,(i+1)*size).map(clip => clip.text.slice(0,2000)).join('\n')),signal) : null;
  for (let from = 0; from < candidates.length && (automatic || approved.length < count); from += size) {
    signal.throwIfAborted();
    const batch = candidates.slice(from,from+size);
    const falas = clip => long ? sampleClipSpeech(segments,clip.start,clip.end,400) : clip.text.length > 1600 ? clip.text.slice(0,800)+' […] '+clip.text.slice(-800) : clip.text;
    // Mesmo tamanho de contexto em todos os lotes: mudar no meio faz a IA ser carregada de novo.
    const items = await requestRankingItems({...ai,sharedContext:true,moments:false,hook:false,singleClip:false,format:juryFormat},
      [{role:'system',content:system},{role:'user',content:JSON.stringify(batch.map((clip,i) => ({id:from+i,falas:falas(clip)})))}],signal,'clips',scores?.[from/size],batch.length*200,batch.length*200,from/size);
    if (items?.some(item => Number.isInteger(item.id) && typeof item.approved === 'boolean')) answered = true;
    for (const [i,clip] of batch.entries()) {
      const item = items?.find(item => item.id === from+i);
      // Sem resposta válida, vale a nota da transcrição.
      if (item ? item.approved !== true : clip.score < 60) continue;
      const {before,after,text,...bounds} = clip;
      approved.push({...bounds,text:text.slice(0,220),quote:text.slice(0,220),title:modelText(item?.title,90) || 'Momento destacado',
        description:modelText(item?.description,220),tags:clipTags(item?.tags),reason:modelText(item?.what,300) || 'Momento escolhido pela transcrição.'});
    }
    diagnostics.judged = Math.min(from+size,candidates.length);
    progress?.(automatic ? diagnostics.judged : Math.min(count,approved.length),automatic ? candidates.length : count);
  }
  diagnostics.approved = approved.length;
  if (approved.length && !answered) record.reviewNotice = 'A IA local não respondeu direito. Estes cortes vieram só da transcrição. Confira antes de exportar.';
  if (!approved.length) throw Object.assign(new Error(openRanges ? 'Não encontrei outro trecho na duração escolhida.' : 'Nenhum trecho deste vídeo passou na avaliação.'),{code:'NO_CUTS'});
  return approved.slice(0,automatic ? undefined : count).sort((a,b) => a.start-b.start);
}

// Reads each clip on its own, the way a viewer meets it, and writes its text.
async function reviewClips(clips,count,segments,ai,signal,progress) {
  const best = (a,b) => (b.learnedScore ?? b.score)-(a.learnedScore ?? a.score);
  const finish = list => (count === 'max' ? list : [...list].sort(best).slice(0,count)).sort((a,b) => a.start-b.start);
  const system = 'Você revisa cortes de vídeo antes da publicação. Cada item traz as falas de um corte, numeradas. Quem assiste não viu o resto do vídeo. Para cada id responda: ' +
    'first e last: os números da primeira e da última fala da história principal, com a situação inicial e o desfecho. Deixe de fora a conversa anterior, anúncios e o assunto seguinte. ' +
    'what: o que acontece e como termina, em até 14 palavras. broken: true somente quando quem fala larga a história no meio, é interrompido ou diz que conta depois. Uma surpresa, uma piada ou uma lição no fim conta como final, e então broken é false. ' +
    'empty: true quando é só conversa genérica, opinião vaga, cumprimento, anúncio ou ajuste de equipamento. ' + titleGuidance + titleStyle(ai.feedbackExamples) +
    ' Retorne somente JSON {"clips":[{"id":0,"first":0,"last":9,"what":"texto","broken":false,"empty":false,"title":"título","description":"descrição","tags":["assunto"]}]}.';
  const lines = clips.map(clip => checks.sentenceLines(timeline.overlap(segments,clip.start+.05,clip.end-.05)));
  const speech = id => {
    const text = lines[id].map((line,n) => n+': '+line.text).join('\n');
    return text.length > 2600 ? text.slice(0,1300)+'\n[…]\n'+text.slice(-1300) : text;
  };
  const found = new Map();
  try {
    for (let from = 0; from < clips.length; from += 4) {
      const batch = clips.slice(from,from+4).map((clip,i) => ({id:from+i,falas:speech(from+i)}));
      const items = await requestRankingItems({...ai,moments:false,hook:false,request:null,feedbackExamples:null,rankingCache:null,singleClip:false,format:clipReviewFormat},
        [{role:'system',content:system},{role:'user',content:JSON.stringify(batch)}],signal,'clips',null,batch.length*220,batch.length*220,0);
      for (const item of items || []) if (batch.some(({id}) => id === item.id)) found.set(item.id,item);
      progress?.(Math.min(from+4,clips.length),clips.length);
    }
  } catch (error) {
    signal.throwIfAborted();
    console.warn('Revisão dos cortes:',error.message);
  }
  const reviewed = clips.map((clip,id) => {
    const item = found.get(id);
    return item ? {...checks.trimmed(clip,lines[id],item.first,item.last),storyStart:lines[id][item.first]?.start,weak:item.empty === true || item.broken === true && !(clip.score >= 90),title:modelText(item.title,74) || clip.title,
      description:modelText(item.description,220),tags:clipTags(item.tags)} : clip;
  });
  const good = reviewed.filter(clip => !clip.weak);
  return finish(good.length ? good : reviewed).map(({weak,...clip}) => clip);
}

async function analyzeProject(record,{examples,signal,seed,offset = 0,count = record.input.count,openRanges,checkpoint,progress,retry,onSemantic,onModelUsed,diagnostics = {},withLearning = true}) {
  const {input,meta,sourceDuration} = record;
  const segments = input.enhancements.recognitionCleanup === false ? record.segments : filterRecognitionLoops(record.segments).segments;
  if(input.fixed && sourceDuration>0 && sourceDuration<input.duration && !openRanges) {
    const notice='Duração ajustada de '+input.duration+' s para '+Number(sourceDuration.toFixed(2))+' s. O vídeo original é mais curto.';
    record.reviewNotice=notice;
    return {proposals:[{id:offset,start:0,end:sourceDuration,title:meta.title||'Vídeo completo',text:segments.map(s=>s.text).join(' ').slice(0,220),selected:true,adjustment:notice}],used:new Set()};
  }
  const range = input.contextRange;
  const rank = range ? rankContextClips : LONG_CLIP_DURATIONS.has(input.duration) ? rankLongClips : rankClips;
  const settings = videoEnhancementOptions();
  const active = withLearning && input.ai.provider === 'ollama' && settings.learnFromCuts === true;
  const trainedRanker = active && settings.useTrainedRanker !== false ?
    rankers.find(input.memoryProfile,formatKey(record),sourceKey(record)) : null;
  const prefs = processingPreferences();
  const maximum = input.quality?.mode === 'maximum';
  const signature = [input.audioOnly,record.audioPeaks,input.ai,range,input.duration,seed,ollamaPerformanceOptions().num_ctx,prefs.adaptiveContext !== false];
  if (maximum) signature.push('maximum');
  const rankingCache = checkpoint && resumeChunks(rankingCheckpoint(record,checkpoint),JSON.stringify(signature));
  const ai = {...input.ai, reserves:2, sharedContext:maximum && !!input.ai.plannedContext, moments:input.signals?.moments, hook:input.signals?.hooks??input.ai.hook, audioPeaks:record.audioPeaks, openRanges,rankingCache,diverse:input.enhancements.diverse,diagnostics,usedFeedback:new Set(),
    feedbackExamples:examples,onRankingRetry:retry,onSemantic,onModelUsed,seed,trainedRanker,
    semanticSearch:input.ai.provider === 'ollama' && examples.length > 1 && videoEnhancementOptions().semanticMemory === true};
  const work = [segments,range || input.duration];
  const heatmap = input.audioOnly || input.signals?.moments===false?[]:replayTimeline(meta.heatmap);
  let clips;
  const local = ai.provider === 'ollama';
  if (local) clips = await judgeSpeechClips(record,segments,{count,ai,heatmap,openRanges,signal,progress,diagnostics});
  const lightweight = !local && !maximum && prefs.twoPassRanking === true && checkpoint === 'ranking' && ai.provider === 'ollama' &&
      ai.model !== DEFAULT_OLLAMA_MODEL && (await getOllamaStatus(DEFAULT_OLLAMA_MODEL)).selectedInstalled;
  if (lightweight || (!local && maximum && checkpoint === 'ranking')) {
    const automatic = count === 'max';
    const firstModel = lightweight ? DEFAULT_OLLAMA_MODEL : ai.model;
    const list = {...ai,model:firstModel,provisional:automatic,rankingCache:resumeChunks(rankingCheckpoint(record,'shortlist'),
      JSON.stringify([...signature,firstModel])),diverse:false,trainedRanker:null};
    try {
      const candidates = await rank(...work,automatic ? count : Math.max(count,Math.min(count*2,16)),list,progress,
        automatic ? heatmap : [],sourceDuration,signal);
      const windows = candidates.map((clip,id) => ({id,amostras:sampleClipSpeech(segments,clip.start,clip.end,300),title:clip.title,
        ...(maximum ? reviewContext(segments,clip) : {}),
        audio:audioHint(ai.audioPeaks,clip.start,clip.end) || undefined,
        maisReproduzidos:automatic ? clip.heatmapScore : undefined}));
      const system = 'Avalie os candidatos a cortes. Preserve os IDs e avalie todos os candidatos. Dê uma nota de 0 a 100 conforme gancho, contexto e conclusão. ' +
        (maximum ? 'Use antes e depois apenas para verificar o contexto. Penalize cortes que dependam dessas falas externas para entender o assunto ou o desfecho. ' : '') +
        editorialEvidence + ' Responda apenas JSON {"windows":[{"id":0,"score":80,"reason":"até 12 palavras"}]}.' + (automatic ? ' '+maxCutGuidance : '');
      const final = {...ai,rankingCache:automatic || maximum ? rankingCache : null};
      const batchSize = maximum ? 2 : automatic ? 4 : Math.max(1,windows.length);
      const scored = new Map();
      for (let index = 0; index < windows.length; index += batchSize) {
        const batch = windows.slice(index,index+batchSize);
        const messages = [{role:'system',content:system},{role:'user',content:JSON.stringify(batch)}];
        const items = await requestRankingItems(final,messages,signal,'windows',null,700,900,index/batchSize);
        for (const item of items || []) {
          if (Number.isInteger(item.id) && item.id >= index && item.id < index+batch.length && Number.isFinite(item.score)) scored.set(item.id,item);
        }
        if (automatic || maximum) progress?.(Math.min(index+batch.length,windows.length),windows.length);
      }
      if (!scored.size || ((automatic || maximum) && scored.size !== windows.length)) {
        throw new Error('A segunda avaliação não retornou todas as notas esperadas.');
      }
      const finalists = candidates.flatMap((clip,id) => {
        const item = scored.get(id);
        if (!item) return [];
        const score = Math.round((clip.aiScore + 2*Math.max(0,Math.min(100,item.score)))/3);
        return [{...clip,score,reason:String(item.reason || clip.reason).slice(0,300)}];
      });
      const allowedOverlap = range || LONG_CLIP_DURATIONS.has(input.duration) ? 0 : 5;
      clips = await selectRankedClips(finalists,count,heatmap,allowedOverlap,ai,signal);
      diagnostics.rankingMode = (maximum ? 'Revisão contextual ampliada · ' : '') + (lightweight ? 'Triagem Qwen 3.5 9B + ' : '') + input.ai.model;
    } catch (error) {
      signal.throwIfAborted();
      if (maximum) console.warn('Revisão contextual:',error.message);
      if (error.code === 'NO_CUTS') throw error;
      if (maximum) throw new Error('A revisão contextual da Qualidade Máxima falhou. Tente novamente ou selecione Normal.', {cause:error});
      diagnostics.rankingMode = 'Avaliação direta com ' + input.ai.model;
      console.warn('Triagem em duas etapas:',error.message);
    }
  }
  if(ai.plannedContext && !clips && !diagnostics.rankingMode)diagnostics.rankingMode='Avaliação direta com '+ai.model;
  clips ??= await rank(...work,count,ai,progress,heatmap,sourceDuration,signal);
  signal.throwIfAborted();
  if (!clips.length) throw new Error('Não encontrei trechos falados suficientes. Tente uma duração menor ou outro VOD.');
  const limited = local || openRanges || (range?.long || LONG_CLIP_DURATIONS.has(input.duration))
    ? clips : naturalReviewBounds(clips,segments,range?.max || input.duration,sourceDuration);
  const adjusted = limited.map(clip => {
    const bounds = input.fixed && !openRanges ? checks.fixed(clip,input.duration,sourceDuration,segments) :
      {...clip,end:Math.min(clip.end,sourceDuration)};
    if(input.fixed && bounds.start!==clip.start) {
      bounds.text=clipTranscript(segments,bounds,false).slice(0,220);
      bounds.contextAdjusted=true;
    }
    return bounds;
  });
  const reviewed = local ? adjusted : await reviewClips(adjusted,count,segments,ai,signal,progress);
  const proposals = reviewed.map(({storyStart,headline:clipHeadline,...bounds},index) => {
    if(input.signals?.hooks && !input.enhancements.trimPauses){
      bounds.teaser=pilot.hook(bounds,timeline.overlap(segments,bounds.start,bounds.end));
    }
    if(input.signals?.hooks && bounds.contextAdjusted)bounds.adjustment='Limites ajustados para começar e terminar em frases inteiras.';
    const {title,description,reason,grounding,evidence} = groundClip(bounds,segments);
    const spoken = local && /^Trecho da live|^Momento destacado$|^Trecho para revisar$/.test(title) && clipHeadline;
    const draftTitle = spoken ? spoken : grounding === 'neutral' ? openingTitle({start:storyStart ?? bounds.start,end:bounds.end},segments) || reviewTitle(bounds,segments) : title;
    return {...bounds,title:draftTitle,description,reason,grounding,evidence,id:offset+index,selected:true};
  });
  return {proposals,used:ai.usedFeedback};
}

function markFeedbackUsed(used) {
  try { feedback.markUsed(used); }
  catch (error) { console.warn('Não consegui atualizar a contagem de exemplos:',error.message); }
}

const comparisonVariants = ['original','off','on'];

function rateComparison(clips) {
  const approved = clips.filter(clip => clip.selected);
  const adjusted = approved.filter(clip => Math.abs(clip.start-clip.suggestedStart) > 0.1 ||
    Math.abs(clip.end-clip.suggestedEnd) > 0.1);
  return {approved:approved.length,discarded:clips.length-approved.length,adjusted:adjusted.length};
}

async function compareProject(project,examples) {
  const {record} = project;
  const signal = project.controller.signal;
  const started = performance.now();
  let label = 'Sem aprendizado';
  const options = {signal,seed:106,
    retry:() => { project.message = label + ' · Ollama tentando novamente…'; }};
  try {
    const ai = await checkRankingModel(record.input.ai,signal);
    project.ollamaModel = ai.provider === 'ollama' ? ai.model : null;
    const rankingRecord = {...record,input:{...record.input,ai}};
    const off = await analyzeProject(rankingRecord,{...options,checkpoint:'comparison-off',examples:[],withLearning:false,offset:100,progress:(done,total) => {
      project.percent = Math.round(done/total*50);
      project.message = label + ' · parte ' + done + ' de ' + total;
    }});
    label = 'Com aprendizado';
    project.message = label + ' · analisando os mesmos trechos…';
    const comparisonDiagnostics = {};
    const on = await analyzeProject(rankingRecord,{...options,checkpoint:'comparison-on',examples,offset:200,diagnostics:comparisonDiagnostics,
      onSemantic:() => { project.message = 'Com aprendizado · buscando exemplos pelo significado…'; },progress:(done,total) => {
      project.percent = 50 + Math.round(done/total*48);
      project.message = label + ' · parte ' + done + ' de ' + total;
    }});
    const next = {...record,comparison:{active:'original',variants:{original:record.proposals,off:off.proposals,on:on.proposals},ratings:{}},
      diagnostics:{...record.diagnostics,comparison:Math.round(performance.now()-started)}};
    if (comparisonDiagnostics.feedbackSearch) next.diagnostics.feedbackSearch = comparisonDiagnostics.feedbackSearch;
    if (comparisonDiagnostics.trainedRanking) next.diagnostics.trainedRanking = comparisonDiagnostics.trainedRanking;
    if (on.used.size) next.diagnostics.feedbackExamples = Math.max(on.used.size,next.diagnostics.feedbackExamples || 0);
    projects.save(next);
    project.record = next;
    clearRankingCheckpoints(record,'comparison-off','comparison-on');
    markFeedbackUsed(on.used);
    project.reviewNotice = 'Comparação pronta. Revise e avalie cada grupo para comparar as escolhas.';
  } catch (error) {
    if (project.phase === 'pausing' && signal.aborted) return;
    if (!signal.aborted) clearRankingCheckpoints(record,'comparison-off','comparison-on');
    project.reviewNotice = signal.aborted ? 'Comparação cancelada. A revisão anterior foi preservada.' : error.message;
  } finally {
    if (project.phase === 'pausing') await finishPause(project);
    else Object.assign(project,{phase:'review',percent:85,message:'Revise os cortes antes de exportar.'});
  }
}

function extraClipRanges(record) {
  const {input,sourceDuration} = record;
  const minimum = input.contextRange?.min ?? (LONG_CLIP_DURATIONS.has(input.duration) ? input.duration : 15);
  const ranges = [];
  let cursor = 0;
  for (const clip of [...(record.previousRanges || []),...record.proposals].sort((a,b) => a.start-b.start)) {
    if (clip.start-cursor >= minimum) ranges.push({start:cursor,end:clip.start});
    cursor = Math.max(cursor,clip.end);
  }
  if (sourceDuration-cursor >= minimum) ranges.push({start:cursor,end:sourceDuration});
  return ranges;
}

function canGenerateMore(record) {
  return Boolean(fullVideo(record) || record.input?.url && record.segments?.length && record.proposals?.some(clip=>segmentVideo(record,clip)));
}

async function prepareAdditionalMedia(project,clips) {
  const {record,controller:{signal}} = project;
  if (fullVideo(record)) return [];
  const missing = clips.filter(clip => !coversRange(segmentVideo(record,clip),clip.start,clip.end));
  if (!missing.length) return [];
  const scratch = path.join(record.archive,'temporarios');
  await fs.promises.mkdir(scratch,{recursive:true});
  const temp = await fs.promises.mkdtemp(path.join(scratch,'mais-cortes-'));
  const moved = [];
  let cookieFile;
  try {
    const session = await sessionForSource(record.input);
    signal.throwIfAborted();
    if (session?.cookies) cookieFile = path.join(temp,YOUTUBE_COOKIE_TEMP);
    const sourceOptions = downloadSourceOptions(record.input,session,cookieFile);
    await downloadSelectiveClipSections({
      proposals:missing,url:record.input.url,destDir:temp,key:record.id+'_'+path.basename(temp),sourceOptions,downloader:tool('yt-dlp'),
      downloadArgs:downloadOptions(processingPreferences().profile,record.input.downloadResolution),
      duration:record.sourceDuration,signal,
      onProgress:(done,total) => {
        project.percent = 75 + Math.round(done/total*24);
        project.message = 'Baixando o trecho '+(done+1)+' de '+total+'…';
      }
    });
    signal.throwIfAborted();
    const originals = path.join(record.archive,'originais');
    await fs.promises.mkdir(originals,{recursive:true});
    for (const clip of missing) {
      const destination = path.join(originals,path.basename(clip.sourceVideo));
      await fs.promises.rename(clip.sourceVideo,destination);
      clip.sourceVideo = destination;
      moved.push(destination);
    }
    return moved;
  } catch (error) {
    await Promise.allSettled(moved.map(file => fs.promises.unlink(file)));
    throw error;
  } finally {
    if (cookieFile) clearYoutubeCookieFile(cookieFile);
    fs.rm(temp,{recursive:true,force:true,maxRetries:5},()=>{});
  }
}

async function addProjectCut(project) {
  const {record} = project;
  const signal = project.controller.signal;
  const count = record.extraCutRequest ?? 1;
  let newMedia = [];
  try {
    const openRanges = extraClipRanges(record);
    if (!openRanges.length) throw new Error('Não há espaço para outro trecho na duração escolhida.');
    const ai = await checkRankingModel(record.input.ai,signal);
    project.ollamaModel = ai.provider === 'ollama' ? ai.model : null;
    const withLearning = record.comparison?.active !== 'off';
    const examples = withLearning && ai.provider === 'ollama' && videoEnhancementOptions().learnFromCuts
      ? feedback.examplesFor(record) : [];
    const existing = record.comparison ? Object.values(record.comparison.variants).flat() : record.proposals;
    const offset = existing.reduce((max,clip) => Math.max(max,clip.id),-1)+1;
    const rankingRecord = {...record,input:{...record.input,ai}};
    const {proposals:additional,used} = await analyzeProject(rankingRecord,{examples,signal,count,openRanges,offset,withLearning,checkpoint:'adding-cut',
      progress:(done,total) => {
        project.percent = Math.round(done/total*(fullVideo(record) ? 98 : 73));
        project.message = 'Buscando '+count+' corte(s) · parte '+done+' de '+total+'…';
      }});
    const newClips = additional.map(clip => ({...clip,suggestedStart:clip.start,suggestedEnd:clip.end,manualBounds:false,
      ...(record.input.simple ? simpleClip(record.input.simple,clip.title,record.camera) : {})}));
    newMedia = await prepareAdditionalMedia(project,newClips);
    signal.throwIfAborted();
    const proposals = record.replaceBatch ? newClips : [...record.proposals,...newClips];
    const next = {...record,proposals};
    delete next.extraCutRequest;
    if (record.replaceBatch) {
      next.previousRanges = [...(record.previousRanges || []), ...record.proposals.map(({start,end})=>({start,end}))];
      delete next.replaceBatch;
      delete next.comparison;
    }
    if (next.comparison) {
      const {active,variants,ratings} = record.comparison;
      const updatedRatings = {...ratings};
      delete updatedRatings[active];
      next.comparison = {active,variants:{...variants,[active]:proposals},ratings:updatedRatings};
    }
    projects.save(next);
    project.record = next;
    newMedia = [];
    clearRankingCheckpoints(record,'adding-cut');
    project.addedClipId = newClips[0].id;
    project.reviewNotice = newClips.length === count ? newClips.length+' corte(s) adicionado(s).' :
      'Foram encontrados '+newClips.length+' de '+count+' cortes solicitados com duração e contexto suficientes.';
    markFeedbackUsed(used);
  } catch (error) {
    await Promise.allSettled(newMedia.map(file => fs.promises.unlink(file)));
    if (project.phase === 'pausing' && signal.aborted) return;
    if (!signal.aborted) clearRankingCheckpoints(record,'adding-cut');
    delete record.replaceBatch;
    delete record.extraCutRequest;
    try { projects.save(record); } catch (saveError) { console.warn('Busca de cortes:',saveError.message); }
    project.reviewNotice = signal.aborted ? 'Busca cancelada. Seus cortes e ajustes foram salvos.' : error.message;
  } finally {
    if (project.phase === 'pausing') await finishPause(project);
    else Object.assign(project,{phase:'review',percent:85,message:'Revise os cortes antes de exportar.'});
  }
}

function prepareDetector(){
  if(!diag)return;
  require('./face.cjs').prepare().catch(error=>require('./support-log').log('face-model',error));
}
function projectDraft(record,notice,addedClipId) {
  if(diag && record.proposals?.length)prepareDetector();
  const exported = new Set(record.completed.map(clip => clip.proposalId));
  const enhancements = videoEnhancementOptions();
  const whole = fullVideo(record);
  return {id:record.id,skipPauses:!!record.input.enhancements?.trimPauses&&!record.input.fixed,canSkipPauses:!record.input.fixed&&!record.input.silentSource,globalTracks:record.globalTracks||[],title:record.meta.title,duration:record.sourceDuration,hasFullVideo:Boolean(whole),manual:!!record.input.manual,canGenerateMore:!record.input.manual && canGenerateMore(record),
    learnFromSubtitleExports:enhancements.learnFromSubtitleExports === true,burnSubtitles:record.input.burnSubtitles === true,
    whisperAlignment:true,whisperX:record.input.whisperX ?? !record.input.manual,
    horizontal:record.input.horizontal === true,framing:record.input.enhancements?.framing || 'center',
    webcamDetection:Boolean(webcamPython()),
    faceTracking:Boolean(diag || speakerReframePython({speakerEngine:'talknet'})),
    faceDetector:diag?'YuNet':null,
    learning:enhancements.learnFromCuts === true,memoryProfile:profileName(record.input.memoryProfile),discardReasons,
    canCompare:Boolean(whole) && record.input.ai.provider === 'ollama' && !exported.size, notice,addedClipId,
    comparison:record.comparison && {active:record.comparison.active,ratings:record.comparison.ratings},clips:record.proposals.map(clip =>
    {
      const media = whole || segmentVideo(record,clip);
      const ready = record.completed.find(item => item.proposalId === clip.id);
      return {...clip,sourceOffset:media?.start,sourceEnd:media?.end,previewAvailable:Boolean(media),exported:exported.has(clip.id),...(ready ? {file:ready.name} : {})};
    })};
}

function reopenForEditing(record,forceCopy=false) {
  if (!record.proposals?.length) throw new Error('Este projeto não tem cortes para editar.');
  if (!forceCopy && !record.result && (!record.completed.length || record.screened && record.input.reviewBeforeExport)) return record;
  const id = randomUUID();
  const originals = path.resolve(record.archive,'originais');
  const previousId = record.id;
  const copied = new Set();
  const links = new Map(), voices = [];
  function keepSource(file) {
    if (!mediaFileExists(file)) return undefined;
    if (links.has(file)) return links.get(file);
    if (!path.resolve(file).startsWith(originals+path.sep)) return file;
    const target = path.join(originals,id+'-'+links.size+path.extname(file));
    fs.linkSync(file,target);
    links.set(file,target);
    return target;
  }
  try {
    if (!fullVideo(record) && !record.proposals.some(clip=>segmentVideo(record,clip))) {
      throw new Error('Restaure o vídeo original ou os trechos salvos para voltar ao editor.');
    }
    record.id = id;
    record.studioVersion=5;
    record.meta.title += ' · Edição';
    record.input = {...record.input,reviewBeforeExport:true,trashOriginal:false};
    if (!record.input.localVideo) record.video = keepSource(record.video);
    record.audioFile = keepSource(record.audioFile);
    // As narrações moram na pasta do projeto antigo; o som separado aponta para o vídeo dele.
    const own = path.join(EDITOR_ASSETS,previousId)+path.sep;
    for (const [asset,file] of Object.entries(record.trackSources || {})) {
      if (!fs.existsSync(file)) continue;
      let target = file;
      if (path.resolve(file).startsWith(own)) {
        target = path.join(EDITOR_ASSETS,id,path.basename(file));
        fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL);
        voices.push(target);
      } else target = keepSource(file) || file;
      record.trackSources = {...record.trackSources,[asset]:target};
    }
    for (const clip of record.proposals) {
      const last = record.completed.find(item=>item.proposalId===clip.id);
      if (last) {
        clip.start = last.start;
        clip.end = last.end;
        clip.layout = last.layout ?? clip.layout;
        clip.format = last.format ?? clip.format;
        clip.captionStyle = last.captionStyle ?? clip.captionStyle;
        clip.captionLook = last.captionLook ?? clip.captionLook;
        if (!clip.captionAlternative && last.alignedCaptions && !clip.captionEdits?.length && !clip.captionTimes?.length) {
          clip.captionAlternative = last.alignedCaptions;
        }
      }
      clip.sourceVideo = keepSource(last?.sourceVideo || clip.sourceVideo);
      for (const asset of editorEffects.images(clip.effects)) {
        if (copied.has(asset)) continue;
        const source = editorAsset(previousId,asset);
        if (!source || !fs.existsSync(source)) throw Error('Imagem ausente em '+clip.title);
        const dest = editorAsset(id,asset);
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.copyFileSync(source,dest,fs.constants.COPYFILE_EXCL);
        copied.add(asset);
      }
    }
    record.completed = [];
    record.exportRequested = false;
    delete record.result;
    delete record.pausedPhase;
    delete record.comparison;
    projects.save(record);
    return record;
  } catch (error) {
    for (const asset of copied) fs.rmSync(editorAsset(id,asset),{force:true});
    for (const target of [...links.values(),...voices]) fs.rmSync(target,{force:true});
    throw error;
  }
}

function attachReviewSource(project) {
  const record = project.record;
  project.result = record.result || null;
  const whole = fullVideo(record);
  const firstSegment = (record.proposals || []).find(clip => segmentVideo(record,clip));
  project.reviewSource = (whole || firstSegment) && record.result?.originalCleanup !== 'trashed'
    ? {whole,streams:new Set()} : null;
  if (project.result) {
    project.result.hasFullVideo = Boolean(project.reviewSource && whole);
    for (const clip of project.result.clips) {
      const media = project.reviewSource && (whole || segmentVideo(record,clip));
      if (media && !media.full) clip.sourceEnd = media.end;
      clip.previewAvailable = Boolean(media);
    }
  }
  const long = record.input.contextRange?.long || LONG_CLIP_DURATIONS.has(record.input.duration);
  project.clipTranscripts = new Map((record.result?.clips || []).map(clip =>
    [clip.name,clipTranscript(record.segments,clip,long)]));
}

function rememberReview(project) {
  try { projects.save(project.record); }
  catch (error) { console.error('Falha ao salvar revisão:',error.message); }
}

function rememberCutFeedback(record,clips) {
  if (videoEnhancementOptions().learnFromCuts !== true) return 0;
  return feedback.remember(record,clips);
}

function rememberCutFeedbackSafely(record,clips) {
  try { return rememberCutFeedback(record,clips); }
  catch (error) {
    console.warn('Não consegui salvar a memória de cortes:',error.message);
    return 0;
  }
}

// "Ver resultado": até 10 s do corte com os mesmos filtros da exportação. Não grava nada no projeto.
let resultTask = null, lastResult = null;
const resultFolder = base => path.join(WORK,'previa-'+base);
function cancelResultPreview() {
  if (!resultTask) return;
  resultTask.controller.abort(new Error('Resultado cancelado.'));
  stopVideoProcess(resultTask.child);
}
function dropResultPreview() {
  cancelResultPreview();
  // Um arquivo ainda aberto na tela sai na próxima limpeza.
  if (lastResult) fs.rm(resultFolder(lastResult.base),{recursive:true,force:true,maxRetries:5,retryDelay:200},() => {});
  lastResult = null;
}
function clearResultPreviews(except) {
  if (!fs.existsSync(WORK)) return;
  for (const entry of fs.readdirSync(WORK,{withFileTypes:true}))
    if (entry.isDirectory() && entry.name !== 'previa-'+except && /^previa-[a-f0-9-]{36}$/.test(entry.name)) fs.rmSync(path.join(WORK,entry.name),{recursive:true,force:true,maxRetries:3});
}
async function previewResult(res,project,{clipId,at,kept,plain}) {
  const {record} = project, saved = record.proposals.find(item => item.id === clipId);
  if (!saved || !Number.isFinite(at) || at < 0) return json(res,400,{error:'Escolha um ponto do corte.'});
  if (kept != null && (!Array.isArray(kept) || kept.length > 5000 || kept.some(r => !Number.isFinite(r?.start) || !Number.isFinite(r?.end) || r.end <= r.start)))
    return json(res,400,{error:'Confira as pausas deste corte.'});
  if (subtitleJob || adjustmentJob || waveformTask) return json(res,409,{error:'Aguarde a tarefa atual da revisão.'});
  const media = fullVideo(record) || segmentVideo(record,saved);
  if (!media) return json(res,409,{error:'O vídeo original não está disponível.'});
  cancelResultPreview();
  const before = resultTask?.done, task = {controller:new AbortController(),child:null}, {signal} = task.controller;
  let finish;
  task.done = new Promise(resolve => { finish = resolve; });
  resultTask = task;
  res.once('close',() => { if (!res.writableEnded && resultTask === task) cancelResultPreview(); });
  const base = randomUUID(), folder = resultFolder(base);
  let done = false;
  const mp4 = path.join(folder,base+'.mp4'), srt = path.join(folder,base+'.srt');
  try {
    await before;
    signal.throwIfAborted();
    const {clip,from} = clipTime.excerpt(saved,at,10,kept), keep = clipTime.keep(clip);
    // Comparação: o mesmo pedaço sem as melhorias de som e imagem.
    if (plain && clip.effects) clip.effects = editorEffects.withoutEnhance(clip.effects);
    const {captionEdits,burnCaptions,captionAlternative,...c} = clip, burn = burnCaptions ?? record.input.burnSubtitles;
    await fs.promises.mkdir(folder,{recursive:true});
    const runVideo = (exe,args,onLine,env,cwd) => run(exe,args,onLine,env,task,cwd);
    await renderClip({runVideo,signal,media,folder,base,mp4,srt,c,keep,captionSegments:record.captionSegments,
      reviewedSrt:exportDraftCaptions(record,clip,keep),alignedWords:captionAlternative?.words,projectId:record.id,
      input:{...record.input,enhancements:{...record.input.enhancements,speakerReframe:false},burnSubtitles:c.customCaptions ? false : burn}});
    await studio5.processClip({file:mp4,srt,clip:{...c,captionAlternative},keep,runVideo,tool,record,signal,horizontal:composition.clipFormat(c,record.input.horizontal) === 'horizontal',burn});
    signal.throwIfAborted();
    for (const name of await fs.promises.readdir(folder)) if (name !== base+'.mp4') await fs.promises.rm(path.join(folder,name),{force:true,recursive:true}).catch(() => {});
    // O resultado anterior só sai quando o novo está pronto.
    done = true;
    try { clearResultPreviews(base); } catch {}
    lastResult = {id:record.id,base};
    if (!res.destroyed) return json(res,200,{file:base,start:from,seconds:clipTime.duration(clip)/(clip.effects?.speed || 1)});
  } catch (error) {
    if (!res.destroyed) return json(res,signal.aborted ? 409 : 502,{error:error.message});
  } finally {
    if (!done) await fs.promises.rm(folder,{recursive:true,force:true}).catch(() => {});
    if (resultTask === task) resultTask = null;
    finish();
  }
}

let waveformTask = null;
async function readWaveform(res,record,from,to,clipId) {
  if (waveformTask) return json(res,409,{error:'Aguarde o carregamento da onda de áudio atual.'});
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from ||
      to > record.sourceDuration + 0.001 || to - from > 90.001) return json(res,400,{error:'Escolha até 90 segundos de áudio.'});
  const clip = record.proposals?.find(item => item.id === clipId);
  const media = audioSource(record,clip) || record.proposals?.map(item => segmentVideo(record,item))
    .find(candidate => coversRange(candidate,from,to));
  if (!coversRange(media,from,to)) return json(res,409,{error:'Este intervalo não está disponível no áudio salvo.'});
  const task = {controller:new AbortController(),child:null};
  waveformTask = task;
  res.once('close',() => { if (!res.writableEnded) { task.controller.abort(); stopVideoProcess(task.child); } });
  const peaks = [];
  try {
    await run(tool('ffmpeg'),['-hide_banner','-nostats','-ss',String(Math.max(0,from-media.start)),'-t',String(to-from),'-i',media.file,
      '-vn','-ac','1','-af','aformat=sample_rates=8000:channel_layouts=mono,asetnsamples=n=1600:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.Peak_level',
      '-f','null','-'],line => {
      const value = /Peak_level=(-?[0-9.]+|-inf)/.exec(line)?.[1];
      if (value) peaks.push(Math.min(1,10 ** (Number(value)/20)) || 0);
    },null,task);
    if (!res.destroyed) return json(res,200,{peaks});
  } catch(error) {
    if (!res.destroyed) return json(res,502,{error:error.message});
  } finally { waveformTask = null; }
}

function prepareDraftCaptionEdits(record,edits,clip) {
  const cueCount = sourceCaptionCues(record,clip).length;
  if (!Array.isArray(edits) || edits.length > cueCount) throw new Error('Confira as correções da legenda.');
  const unique = new Map();
  let size = 0;
  for (const edit of edits) {
    if (!Array.isArray(edit) || edit.length !== 2) throw new Error('Confira as correções da legenda.');
    const [id,text] = edit;
    if (!Number.isSafeInteger(id) || id < 0 || id >= cueCount || unique.has(id) ||
        typeof text !== 'string' || text.length > 2000 || text.includes('\0')) {
      throw new Error('Confira o texto das frases corrigidas.');
    }
    size += text.length;
    unique.set(id,text.replace(/\r\n?/g,'\n').replace(/\n[ \t]*\n+/g,'\n').trim());
  }
  if (size > 250_000) throw new Error('A legenda corrigida ultrapassa o tamanho permitido.');
  return unique;
}

function applyCaptionOptions(record,clip,changes) {
  const {captionEdits,captionTimes,captionStyle,captionLook,burnCaptions} = changes;
  if (burnCaptions !== undefined) {
    if (typeof burnCaptions !== 'boolean') throw new Error('Confira a opção de gravar legendas no MP4.');
    clip.burnCaptions = burnCaptions;
  }
  if (captionStyle !== undefined) {
    if (!looks.known(captionStyle)) throw new Error('Escolha um estilo de legenda disponível.');
    clip.captionStyle = captionStyle;
  }
  if (captionLook !== undefined) {
    const look = looks.normalizeLook(captionLook);
    if (look) clip.captionLook = look; else delete clip.captionLook;
  }
  if (captionEdits !== undefined) clip.captionEdits = [...prepareDraftCaptionEdits(record,captionEdits,clip)];
  if (captionTimes === undefined) return;
  const cueCount = sourceCaptionCues(record,clip).length;
  if (!Array.isArray(captionTimes) || captionTimes.length > cueCount) throw new Error('Confira os tempos da legenda.');
  const seen = new Set();
  clip.captionTimes = captionTimes.map(change => {
    if (!Array.isArray(change) || change.length !== 3) throw new Error('Confira os tempos da legenda.');
    const [id,start,end] = change;
    if (!Number.isSafeInteger(id) || id < 0 || id >= cueCount || seen.has(id) ||
        !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end-start < .059 || end > record.sourceDuration+.001) {
      throw new Error('Cada frase precisa de um intervalo válido no vídeo.');
    }
    seen.add(id);
    return [id,start,end];
  });
}

function persistDraftClip(project,record,clip,updated) {
  const proposals = record.proposals.map(item => item === clip ? updated : item);
  const next = {...record,proposals};
  if (record.comparison) {
    const {active,variants} = record.comparison;
    next.comparison = {...record.comparison,variants:{...variants,[active]:proposals}};
  }
  projects.save(next);
  project.record = next;
}

function projectDiagnostic(record,phase) {
  const failure = record.lastDiagnostic;
  const captions = String(record.diagnostics?.whisperBackend || '').replace(/[^\p{L}\p{N} .·()-]/gu,'').slice(0,110);
  return [
    'Cortes Automáticos ' + APP_VERSION,
    'Sistema: ' + process.platform + ' ' + process.arch,
    'Etapa atual: ' + phase,
    captions && 'Reconhecimento: ' + captions,
    failure && 'Última falha: ' + failure.phase + ' · ' + failure.cause + ' · ' + failure.at,
    failure?.http && 'Código HTTP: ' + failure.http,
    failure?.exit && 'Código de saída: ' + failure.exit,
    ...['download','audio','transcribe','ranking','export'].flatMap(stage =>
      Number.isFinite(record.diagnostics?.[stage]) ? [stage + ': ' + Math.round(record.diagnostics[stage]/1000) + ' s'] : [])
  ].filter(Boolean).join('\n');
}

function repeatedVoiceTranscript(cues) {
  const lines = cues.map(cue=>cue.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()).filter(Boolean);
  if (lines.length > 1 && new Set(lines).size === 1) return true;
  const words = lines.join(' ').split(' ');
  for (let width=1;width<=4;width++) {
    const tail = words.slice(-width).join(' ');
    if (words.length >= width*3 && words.slice(-width*3).join(' ') === [tail,tail,tail].join(' ')) return true;
  }
  return filterRecognitionLoops(cues).discarded.length > 0;
}

async function compareDraftCaptions(res,project,clip,bounds,modelId) {
  const isolate = modelId === 'large-voice';
  if (isolate) modelId = 'large-v3';
  if (subtitleJob || waveformTask || adjustmentJob) return json(res,409,{error:'Aguarde o trabalho em andamento.'});
  const modelChoice = captionModels.get(modelId), cloud = cloudCaptionProvider(modelId);
  if (!modelChoice) return json(res,400,{error:'Escolha um modelo de legenda.'});
  if (cloud && !cloud.key) return json(res,400,{error:cloud.missing});
  const media = audioSource(project.record,clip);
  if (!coversRange(media,bounds.start,bounds.end)) return json(res,409,{error:'O áudio destes limites não está disponível.'});
  const task = {project,clip,controller:new AbortController(),message:'Preparando a comparação…',percent:null};
  subtitleJob = task;
  const signal = task.controller.signal;
  res.once('close',() => {if (!res.writableEnded) cancelSubtitleWork(task);});
  let scratch;
  try {
    await fs.promises.mkdir(WORK,{recursive:true});
    scratch = await fs.promises.mkdtemp(path.join(WORK,'comparar-'));
    const audio = path.join(scratch,'audio.wav'), base = path.join(scratch,'transcricao');
    const threads = processingThreads();
    const update = (message,percent = null) => { task.message = message; task.percent = percent; };
    const model = cloud ? null : await prepareModel(path.join(DATA,'caption-models'),modelId,signal,update);
    const started = performance.now();
    await run(tool('ffmpeg'),['-v','error','-y','-ss',String(Math.max(0,bounds.start-media.start)),'-i',media.file,
      '-t',String(bounds.end-bounds.start),'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',audio],null,null,task);
    let speech = audio;
    if (isolate) {
      const python = whisperXExecutable();
      if (!python) throw new Error('Para isolar a voz, instale o ambiente WhisperX em Configurações.');
      update('Separando a voz com Demucs…');
      speech = path.join(scratch,'voz.wav');
      await run(python,['-B',path.join(TOOLS,'voice_track.py'),audio,speech],null,null,task);
      signal.throwIfAborted();
    }
    update('Transcrevendo o corte com ' + modelChoice.label + '…');
    let cues;
    if (cloud) {
      cues = (await transcribeCloud(audio,task,p => {task.percent=p;},false,modelId)).segments;
    } else if (modelId === 'parakeet') {
      cues = (await transcribeParakeet(model,audio,threads,task,p => {task.percent=p;})).phrases;
    } else {
      await transcribeWithOptionalGpu(model,speech,base,['-l','pt','-t',String(threads),'-oj'],null,task,videoEnhancementOptions());
      cues = segmentArray(JSON.parse(fs.readFileSync(base+'.json','utf8')));
    }
    signal.throwIfAborted();
    if (!cues.length) throw new Error('O modelo não encontrou falas no corte.');
    const token = randomUUID();
    const candidate = {from:bounds.start,to:bounds.end,cues:cues.flatMap(cue => {
      const start = bounds.start+cue.start, end = Math.min(bounds.end,bounds.start+cue.end);
      return end > start ? [{start,end,text:cue.text}] : [];
    })};
    if (isolate && repeatedVoiceTranscript(candidate.cues)) {
      throw new Error('A voz isolada gerou repetições. Mantivemos a legenda atual.');
    }
    project.captionCandidate = {token,clipId:clip.id,candidate};
    const text = formatSrt(candidate.cues.map(cue => ({...cue,start:cue.start-bounds.start,end:cue.end-bounds.start})));
    return json(res,200,{token,text,model:isolate ? "Whisper Large-v3 · voz isolada" : modelChoice.label,seconds:(performance.now()-started)/1000});
  } catch(error) {
    if (!res.destroyed) return json(res,signal.aborted ? 409 : 502,{error:error.message});
  } finally {
    subtitleJob = null;
    if (scratch) fs.rm(scratch,{recursive:true,force:true,maxRetries:5},() => {});
  }
}

async function saveThumbnail(directory,file,buffer) {
  const temporary = file + '.tmp';
  try {
    await fs.promises.mkdir(directory,{recursive:true});
    await fs.promises.writeFile(temporary,buffer);
    await fs.promises.rename(temporary,file);
    const entries = (await fs.promises.readdir(directory)).filter(name => /^[a-f0-9]{64}\.jpg$/.test(name));
    if (entries.length <= 72) return;
    const files = await Promise.all(entries.map(async name => {
      const filename = path.join(directory,name);
      return {filename,time:(await fs.promises.stat(filename)).mtimeMs};
    }));
    files.sort((a,b) => b.time-a.time);
    await Promise.all(files.slice(72).map(({filename}) => fs.promises.rm(filename,{force:true})));
  } catch {
    await fs.promises.rm(temporary,{force:true}).catch(() => {});
  }
}

function whisperXExecutable() {
  const python = process.env.CORTES_CLIPSAI_PYTHON;
  return python && fs.existsSync(python) ? python : null;
}

// Fallback of speech.exe --align.
async function recognizeClipWords(model,clip,prefix,input,options,task) {
  task.controller.signal.throwIfAborted();
  // Keep the entire decoded phrase. Word-split JSON may drop zero-length tokens.
  await transcribeWithOptionalGpu(model,input,prefix,options,null,task,videoEnhancementOptions());
  return clipWords(segmentArray(JSON.parse(fs.readFileSync(prefix+'.json','utf8'))),clip.start,clip.end);
}

async function alignCutBatch(record,clips,folder,task,recognize = false) {
  const signal = task.controller.signal;
  const aligned = new Map();
  const modelId = await speechModel(videoEnhancementOptions());
  const jobs=[];
  const sources=[];
  const model = await prepareModel(path.join(DATA,'caption-models'),modelId,signal,
    message => { task.message = message; });
  for (const [index,clip] of clips.entries()) {
    signal.throwIfAborted();
    const media = audioSource(record,clip);
    if (!coversRange(media,clip.start,clip.end)) continue;
    const prefix = path.join(folder,'aligned-'+index);
    const files = {input:prefix+'.wav'};
    await run(tool('ffmpeg'),['-v','error','-y','-ss',String(Math.max(0,clip.start-media.start)),'-i',media.file,
      '-t',String(clip.end-clip.start),'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',files.input],null,null,task);
    sources.push({clip,prefix,input:files.input});
  }
  const options = ['-l','pt','-t',String(processingThreads()),'-oj',...(diag ? ['-ojf','-dtw',alignmentPreset(modelId),'-nfa'] : [])];
  let native;
  if (diag && sources.length) {
    diag.interrupt();
    const gpu = whisperGpu(videoEnhancementOptions());
    try {
      native = await require('./speech-cache.cjs').align({dir:folder,model,options,useGpu:gpu.useVulkan,gpuExe:gpu.binary,cpuExe:whisperPath(),
        clips:sources.map(({clip,prefix,input})=>({input,output:prefix,from:clip.start,to:clip.end}))},run,task,whisperEvents(task));
    } catch (error) {
      signal.throwIfAborted();
      if (error.whisper) throw error;
      require('./support-log').log('alinhamento-rust',error);
    }
  }
  for (const [index,{clip,prefix,input}] of sources.entries()) {
    const words = native?.[index] ?? await recognizeClipWords(model,clip,prefix,input,options,task);
    aligned.set(clip.id,{from:clip.start,to:clip.end,cues:words,words,method:'large-v3'});
    if (words.length) jobs.push({audio:input,output:prefix+'.stable.json',id:clip.id,
      words:words.map(w=>({...w,start:w.start-clip.start,end:w.end-clip.start}))});
  }
  const python=whisperXExecutable();
  const script=path.join(TOOLS,'stable_align.py');
  if (jobs.length && python && /python(?:3)?(?:\.exe)?$/i.test(python) && fs.existsSync(script)) {
    const manifest=path.join(folder,'stable.json');
    fs.writeFileSync(manifest,JSON.stringify(jobs));
    task.message='Sincronizando cada palavra com Stable-ts e Large-v3…';
    try {
      await run(python,['-B',script,manifest],null,null,task);
      for(const item of jobs) {
        if(!fs.existsSync(item.output))continue;
        const a=aligned.get(item.id);
        const raw=JSON.parse(fs.readFileSync(item.output,'utf8'));
        if(raw.length!==item.words.length || raw.some((w,i)=>w.text!==item.words[i].text ||
          !Number.isFinite(w.start)||!Number.isFinite(w.end)||w.end<w.start || Math.abs(w.start-item.words[i].start)>6))continue;
        const duration=a.to-a.from;
        const minimum=Math.min(.065,duration/(raw.length*2));
        let cursor=0;
        const words=raw.map((w,i)=>{
          const latest=duration-(raw.length-i-1)*minimum;
          const start=Math.max(cursor,Math.min(w.end-w.start>1.5?w.end-Math.min(.85,.14+w.text.length*.055):w.start,latest-minimum));
          const end=Math.max(start+minimum,Math.min(latest,w.end,start+1.5,raw[i+1]?.start??duration));
          cursor=end;
          return {text:w.text,start:a.from+start,end:a.from+end};
        });
        Object.assign(a,{words,cues:words,method:'stable-ts'});
      }
    } catch(error) {
      signal.throwIfAborted();
      console.warn('Usando os tempos do Large-v3:',error.message);
    }
  }
  return aligned;
}

async function alignDraftCaptions(res,project,clip,bounds,recognize = false) {
  if (subtitleJob || adjustmentJob || waveformTask) return json(res,409,{error:'Aguarde a tarefa atual da revisão.'});
  if (clip.captionEdits?.length || clip.captionTimes?.length || clip.captionAlternative) {
    return json(res,409,{error:'Este corte já tem uma revisão de legenda. Os ajustes atuais foram preservados.'});
  }
  const task = {project,clip,controller:new AbortController(),child:null,message:'Alinhando este corte com Large-v3…'};
  subtitleJob = task;
  res.once('close',() => { if (!res.writableEnded) cancelSubtitleWork(task); });
  let folder;
  const started = performance.now();
  try {
    await fs.promises.mkdir(WORK,{recursive:true});
    folder = await fs.promises.mkdtemp(path.join(WORK,'alinhar-'));
    const aligned = (await alignCutBatch(project.record,[bounds],folder,task,recognize)).get(clip.id);
    if (!aligned?.cues.length) return json(res,422,{error:'O WhisperX não encontrou tempos de fala neste corte.'});
    if (project.record.proposals.find(item => item.id === clip.id) !== clip) {
      return json(res,409,{error:'O corte foi alterado durante o alinhamento. Tente novamente.'});
    }
    const record = project.record;
    record.diagnostics.whisperAlignment = (record.diagnostics.whisperAlignment || 0) + Math.round(performance.now()-started);
    persistDraftClip(project,record,clip,{...bounds,
      manualBounds:clip.manualBounds || bounds.start !== clip.start || bounds.end !== clip.end,
      captionAlternative:aligned,captionEngine:'Large-v3'});
    return json(res,200,{ok:true});
  } finally {
    subtitleJob = null;
    if (folder) fs.rm(folder,{recursive:true,force:true,maxRetries:5},() => {});
  }
}

function webcamPython() {
  return [process.env.CORTES_TALKNET_PYTHON,process.env.CORTES_CLIPSAI_PYTHON].find(exe => exe && fs.existsSync(exe));
}

async function followFace(res,project,body) {
  const {record} = project;
  const clip = record.proposals.find(item => item.id === body.clipId);
  const {from,to,anchor} = body;
  const vertical = composition.clipFormat({format:body.format ?? clip?.format},record.input.horizontal) === 'vertical';
  if (!clip || !vertical || record.completed.some(item => item.proposalId === clip.id) ||
      !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to-from < 1 || to > record.sourceDuration+.001 ||
      (anchor != null && (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) ||
        anchor.x < 0 || anchor.x > 1 || anchor.y < 0 || anchor.y > 1 ||
        !Number.isFinite(anchor.time) || anchor.time < from || anchor.time >= to))) {
    return json(res,400,{error:'Escolha um rosto ou um trecho válido na edição vertical.'});
  }
  const media = fullVideo(record) || segmentVideo(record,clip);
  if (!coversRange(media,from,to)) return json(res,409,{error:'Escolha limites dentro do vídeo disponível.'});
  const python = speakerReframePython({speakerEngine:'talknet'});
  if (!python && !diag) return json(res,409,{error:'Instale o TalkNet em Configurações → Avançado.'});
  if (subtitleJob || waveformTask || adjustmentJob) return json(res,409,{error:'Aguarde a tarefa atual da revisão.'});
  const task = {kind:'face',project,clip,controller:new AbortController(),child:null,message:'Analisando rostos no corte…'};
  const signal = task.controller.signal;
  const cancel = () => { task.controller.abort(new Error('Acompanhamento cancelado.')); stopVideoProcess(task.child); };
  task.cancel = cancel;
  subtitleJob = task;
  res.once('close',()=>{ if (!res.writableEnded) cancel(); });
  let folder;
  try {
    await fs.promises.mkdir(WORK,{recursive:true});
    if(diag && !python){
      const faces=require('./face.cjs');
      await faces.prepare();
      const points=await faces.track({file:media.file,from:from-media.start,to:to-media.start,
        anchor:anchor?{...anchor,time:anchor.time-from}:null,ffmpeg:tool('ffmpeg'),signal});
      signal.throwIfAborted();
      const track=composition.normalizeFaceTrack(points.map(([t,x,y])=>[Math.min(to,from+t),x,y]),record.sourceDuration);
      if(!track||!points.length)return json(res,422,{error:'Sem rosto ou falante confiável. Marque o rosto manualmente em um quadro nítido.'});
      return json(res,200,{track});
    }
    folder = await fs.promises.mkdtemp(path.join(WORK,'rosto-'));
    const input = path.join(folder,'video.mp4');
    const output = path.join(folder,'centros.json');
    const ffmpeg = tool('ffmpeg');
    const threads = Math.min(4,processingThreads());
    await run(ffmpeg,['-y','-ss',Math.max(0,from-media.start).toFixed(3),'-i',media.file,'-t',(to-from).toFixed(3),
      '-vf','scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,fps=25',
      '-c:v','libx264','-preset','ultrafast','-threads',String(threads),'-ac','1','-ar','16000','-c:a','aac',input],null,null,task);
    signal.throwIfAborted();
    const selection = anchor == null ? [] : ['--anchor',JSON.stringify({x:anchor.x,y:anchor.y,time:anchor.time-from})];
    await run(python,['-B',path.join(TOOLS,'talknet_reframe.py'),'--input',input,'--ffmpeg',ffmpeg,
      '--tracking-json',output,'--threads',String(threads),...selection],null,{PYTHONUTF8:'1'},task);
    signal.throwIfAborted();
    const points = JSON.parse(await fs.promises.readFile(output,'utf8')).map(([at,x,y]) =>
      [Math.min(to,Math.round((from+at)*1000)/1000),x,y]);
    const track = composition.normalizeFaceTrack(points,record.sourceDuration);
    if (!track) throw new Error('O acompanhamento não retornou posições válidas.');
    return json(res,200,{track});
  } catch(error) {
    if (res.destroyed) return;
    const explanation = /ValueError: ((?:Nenhum rosto|Clique sobre o rosto|Não consegui identificar)[^\r\n]+)/.exec(error.message)?.[1];
    return json(res,signal.aborted ? 409 : 422,{error:signal.aborted ? signal.reason.message :
      explanation || 'Não consegui acompanhar o rosto neste trecho. Teste outro quadro ou confira a instalação do TalkNet.'});
  } finally {
    subtitleJob = null;
    if (folder) fs.rm(folder,{recursive:true,force:true,maxRetries:4},()=>{});
  }
}

async function detectWebcam(res,project,body) {
  const {record} = project;
  const clip = record.proposals.find(item => item.id === body.clipId);
  const format = composition.clipFormat({format:body.format ?? clip?.format},record.input.horizontal);
  if (!clip || format !== 'vertical' || !Number.isFinite(body.from) || !Number.isFinite(body.to) ||
      body.from < 0 || body.to-body.from < 1 || body.to > record.sourceDuration + .001) {
    return json(res,400,{error:'Escolha um corte vertical.'});
  }
  const media = fullVideo(record) || segmentVideo(record,clip);
  if (!coversRange(media,body.from,body.to)) return json(res,409,{error:'Escolha limites dentro do vídeo disponível.'});
  const python = webcamPython();
  if (!python) return json(res,409,{error:'Instale o TalkNet em Configurações → Avançado para testar a detecção.'});
  if (project.detectingWebcam) return json(res,409,{error:'Aguarde a detecção atual.'});
  project.detectingWebcam = true;
  try {
    const {stdout} = await execLocal(python,['-B',path.join(TOOLS,'webcam_detect.py'),media.file,
      String(Math.max(0,body.from-media.start)),String(body.to-media.start)],{windowsHide:true,timeout:20000,maxBuffer:64*1024});
    return json(res,200,{source:JSON.parse(stdout)});
  } catch (error) {
    console.warn('Detecção de webcam:',error.stderr?.trim() || error.message);
    return json(res,422,{error:'A detecção não conseguiu ler o vídeo. Você pode ajustar a área manualmente.'});
  } finally { project.detectingWebcam = false; }
}

async function reviewThumbnail(res,project,params) {
  if (project?.phase !== 'review' || project.record.id !== params.get('id')) {
    return json(res,404,{error:'Projeto fora da revisão.'});
  }
  const clip = project.record.proposals.find(item => String(item.id) === params.get('clip'));
  if (!clip) return json(res,404,{error:'Corte não encontrado.'});
  const media = fullVideo(project.record) || segmentVideo(project.record,clip);
  if (!media) return json(res,404,{error:'Vídeo indisponível neste trecho.'});
  const thumbFile = media.file;
  const opening=!clip.manualBounds&&!clip.faceTrack&&pilot.ranges(clip,clip.teaser)?clip.teaser:clip;
  const stamp = Math.max(0,Math.min(media.end-.1,opening.end-.1,opening.start+1)-media.start).toFixed(3);
  try {
    const stat = await fs.promises.stat(thumbFile);
    const key = createHash('sha256').update(JSON.stringify([1,thumbFile,stat.size,stat.mtimeMs,stamp])).digest('hex');
    const directory = path.join(THUMBNAILS,project.record.id);
    const file = path.join(directory,key+'.jpg');
    const cache = project.thumbnails ??= new Map();
    if (!cache.has(key)) {
      if (cache.size >= 36) cache.delete(cache.keys().next().value);
      const pending = (async () => {
        try {
          const frame = await fs.promises.readFile(file);
          if (frame.length) return frame;
        } catch {}
        const work = (project.thumbnailQueue || Promise.resolve()).then(async () => {
          if (job !== project || project.phase !== 'review') throw new Error('Projeto fora da revisão.');
          const began = performance.now();
          const {stdout} = await execLocal(tool('ffmpeg'),['-v','error','-threads','1','-ss',stamp,'-i',thumbFile,
          '-map','0:v:0','-frames:v','1','-filter_threads','1','-vf','scale=480:480:force_original_aspect_ratio=decrease',
          '-an','-c:v','mjpeg','-q:v','4','-f','image2pipe','pipe:1'],
        {windowsHide:true,encoding:'buffer',timeout:10000,maxBuffer:512*1024});
          if (!stdout.length) throw new Error('Quadro indisponível.');
          const diagnostics = project.record.diagnostics ??= {};
          diagnostics.firstThumbnail ??= Math.round(performance.now()-began);
          if (job === project && project.phase === 'review') await saveThumbnail(directory,file,stdout);
          return stdout;
        });
        project.thumbnailQueue = work.catch(() => {});
        return work;
      })();
      cache.set(key,pending);
      pending.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
    }
    const frame = await cache.get(key);
    if (res.destroyed) return;
    res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':frame.length,
      'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
    res.end(frame);
  } catch {
    if (!res.destroyed) return json(res,404,{error:'Miniatura indisponível neste trecho.'});
  }
}

const cards = choosing.projectCards({read:id => projects.read(id),thumbnails:THUMBNAILS,isFile:mediaFileExists,
  frame:async (file,at) => {
    const {stdout} = await execLocal(tool('ffmpeg'),['-v','error','-threads','1','-ss',String(at),'-i',file,'-map','0:v:0','-frames:v','1',
      '-vf','scale=900:900:force_original_aspect_ratio=decrease','-an','-c:v','mjpeg','-q:v','4','-f','image2pipe','pipe:1'],
    {windowsHide:true,encoding:'buffer',timeout:15000,maxBuffer:4*1024*1024}).catch(() => ({stdout:''}));
    return stdout.length ? stdout : null;
  },
  duration:async file => {
    const {stdout} = await execLocal(tool('ffprobe'),['-v','error','-show_entries','format=duration','-of','csv=p=0',file],{windowsHide:true,timeout:20000});
    return Number(stdout);
  }});
// Tira da pasta só o que este projeto gravou. Com o app aberto, o vídeo vai para a Lixeira.
async function removeExported(record,clip,discard) {
  const output = path.join(record.archive,'cortes');
  const inside = name => typeof name === 'string' && path.basename(name) === name;
  const drop = async file => {
    if (!mediaFileExists(file)) return;
    if (discard) return trashGeneratedFile(file);
    try { await trashGeneratedFile(file); } catch { fs.rmSync(file,{force:true}); }
  };
  const mine = (name,stamp) => ownsFile(path.join(output,name),stamp,() => projects.claims(name,record.archive,record.id));
  if (inside(clip.captionedName) && mine(clip.captionedName,clip.captionedStamp)) await drop(path.join(output,clip.captionedName));
  if (!inside(clip.name) || !mine(clip.name,clip.stamp)) return;
  const mp4 = path.join(output,clip.name);
  for (const file of new Set([captionFile(mp4),readableCaption(mp4),mp4.replace(/\.mp4$/i,'') + '.jpg',mp4])) await drop(file);
}

async function handleProjects(req,res,action,params) {
  try {
    if (req.method === 'GET' && action === 'list') {
      const found = projects.list({page:Number(params.get('page'))});
      return json(res,200,{...found,projects:found.projects.map(cards.describe)});
    }
    if (req.method === 'GET' && action === 'clip-cover') {
      const clipId = Number(params.get('clip'));
      const image = await fs.promises.readFile(pilot.coverFile(DATA,{id:params.get('id'),clipId})).catch(() => null);
      if (!image) return json(res,404,{error:'Este corte usa a imagem do próprio vídeo.'});
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length,'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
      return res.end(image);
    }
    if (req.method === 'GET' && action === 'cover') {
      const image = await cards.cover(params.get('id')).catch(() => null);
      if (!image) return json(res,404,{error:'Este projeto ainda não tem capa.'});
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length,'Cache-Control':'private, max-age=60','Cross-Origin-Resource-Policy':'same-origin'});
      return res.end(image);
    }
    if (req.method !== 'POST') return json(res,404,{error:'Opção de projeto desconhecida.'});
    const capacities = ['restore-cuts','delete-cut','move-cut','pilot-history','covers','cover-save','save','feedback','export','compare','switch','rate','add-cut','split','manual-cut','duplicate-cut','join-cut'];
    const teachesCaptions = action === 'learn-captions';
    const body = await parseBody(req,teachesCaptions || action === 'caption-draft' || capacities.includes(action) ? 1_600_000 : undefined);
    const previous = job;
    if (action === 'cover-save') {
      const record = previous?.record.id === body.id ? previous.record : projects.read(body.id);
      const clip = record?.proposals?.find(item => item.id === body.clipId);
      if (!clip) return json(res,404,{error:'Corte não encontrado.'});
      const file = pilot.coverFile(DATA,{id:record.id,clipId:clip.id});
      if (body.image === null) fs.rmSync(file,{force:true});
      else pilot.saveCover(DATA,{id:record.id,clipId:clip.id},body.image);
      // Corte já exportado: a capa vai para a mesma pasta do vídeo.
      const folder = record.result?.output || path.join(record.archive,'cortes');
      let beside = false;
      for (const done of record.completed || []) {
        if (done.proposalId !== clip.id || body.image === null || !fs.existsSync(path.join(folder,done.name))) continue;
        fs.copyFileSync(file,path.join(folder,done.name.replace(/\.mp4$/i,'.jpg')));
        beside = true;
      }
      return json(res,200,{ok:true,beside});
    }
    if (action === 'describe') {
      if (server.isBusy({aiStarting:false})) return json(res,409,{error:'Aguarde o processamento atual terminar.'});
      const record = previous?.record.id === body.id ? previous.record : projects.read(body.id);
      const clip = [...(record?.proposals || []),...(record?.completed || [])].find(item => body.name ? item.name === body.name : item.id === body.clipId);
      if (!clip) return json(res,404,{error:'Corte não encontrado.'});
      const used = Array.isArray(body.used) ? body.used.filter(text => typeof text === 'string').slice(-12).map(text => text.slice(0,2000)) : [];
      const segments = record.segments?.length ? record.segments : record.captionSegments || [];
      const text = await require('./describe-clip').describeAgain({clip:{...clip,description:used.at(-1) || clip.description},segments,used,ask:askForText});
      if (!text) return json(res,409,{error:segments.length ? 'Não encontrei outra descrição para este corte. Escreva a sua no campo.' : 'Este corte não tem falas para descrever.'});
      return json(res,200,{description:text});
    }
    if (action === 'text') {
      // Texto de um corte já exportado: muda só o que a pessoa vai copiar para a rede.
      const record = previous?.record.id === body.id ? previous.record : projects.read(body.id);
      if (!record) return json(res,404,{error:'Projeto não encontrado.'});
      const clean = (value,size) => typeof value === 'string' ? value.slice(0,size) : undefined;
      const title = clean(body.title,100), description = clean(body.description,2000);
      const list = [...(record.completed || []),...(record.result?.clips || [])].filter(item => item.name === body.name);
      if (!list.length) return json(res,404,{error:'Corte não encontrado.'});
      for (const item of list) {
        if (title?.trim() && title.trim() !== item.title) Object.assign(item,{title:title.trim(),titleEdited:true});
        if (description !== undefined) Object.assign(item,{description,descriptionEdited:true});
        const proposal = record.proposals?.find(clip => clip.id === item.proposalId);
        if (proposal) Object.assign(proposal,{title:item.title,titleEdited:item.titleEdited,description:item.description,descriptionEdited:item.descriptionEdited});
      }
      projects.save(record);
      return json(res,200,{ok:true});
    }
    if (action === 'locate') {
      const record = projects.read(body.id);
      if (!record) return json(res,404,{error:'Projeto não encontrado.'});
      if (server.isBusy({aiStarting:false})) return json(res,409,{error:'Aguarde o processamento atual terminar.'});
      projects.save(await cards.locate(record,selectedVideo));
      if (previous?.record.id === record.id && previous.phase === 'review') job = null;
      return json(res,200,{ok:true});
    }
    if (action === 'open-folder') {
      const folder = cards.folder(body.id);
      if (!fs.existsSync(folder)) return json(res,404,{error:'Este projeto ainda não tem cortes exportados.'});
      if (process.platform === 'win32') execFile('explorer.exe',[folder],() => {});
      return json(res,200,{ok:true});
    }
    if(action==='pilot-history'){
      const file=path.join(DATA,'pilot-history.json');
      if(Array.isArray(body.items)){
        if(body.items.length>250 || Buffer.byteLength(JSON.stringify(body.items))>400000)return json(res,400,{error:'Histórico muito grande'});
        writeAtomicJson(file,body.items);
      }
      return json(res,200,{items:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]});
    }
    if(action==='covers'){
      const project=projects.read(body.id);
      if(!project?.proposals?.some(c=>c.id===body.clipId))return json(res,404,{error:'Corte não encontrado.'});
      return json(res,200,pilot.covers(DATA,body));
    }
    if (action === 'manual') {
      if (server.isBusy({aiStarting:false}) || queueStarting) return json(res,409,{error:'Aguarde o processamento atual terminar.'});
      const file = selectedVideo;
      if (!file) return json(res,400,{error:'Escolha um vídeo do computador.'});
      let output = '';
      await run(tool('ffprobe'),['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',file],
        line => { output += line+'\n'; },null,{controller:new AbortController()});
      const info = JSON.parse(output);
      const duration = Number(info.format?.duration);
      if (!Number.isFinite(duration) || duration<1 || !info.streams.some(s=>s.codec_type==='video'))
        return json(res,400,{error:'Escolha um vídeo com pelo menos um segundo.'});
      if (job!==previous || server.isBusy({aiStarting:false}) || selectedVideo!==file || queueStarting)
        return json(res,409,{error:'A seleção mudou. Escolha o vídeo novamente.'});
      const title = path.parse(file).name;
      const end = duration;
      const record = {version:1,studioVersion:5,id:randomUUID(),archive:VIDEO_ARCHIVE,video:file,sourceDuration:duration,meta:{duration,title},
        input:{localVideo:file,manual:true,silentSource:!info.streams.some(s=>s.codec_type==="audio"),reviewBeforeExport:true,ai:{provider:'manual',model:''},
          enhancements:{...videoEnhancementOptions(),speakerReframe:false,sceneSnap:false,trimPauses:false,preciseCaptions:false},
          horizontal:true,burnSubtitles:false,whisperX:false,count:1,duration:end,trashOriginal:false},
        segments:[],captionSegments:[],captionTiming:2,completed:[],diagnostics:{},
        proposals:[{id:0,start:0,end,suggestedStart:0,suggestedEnd:end,title,format:'horizontal',selected:true,manualBounds:true,burnCaptions:false}]};
      const project={record,phase:'review',source:'file',percent:85,controller:new AbortController(),child:null,downloads:0};
      attachReviewSource(project);
      const draft=projectDraft(record);
      projects.save(record);
      job=project;
      return json(res,200,{draft});
    }
    if (action === 'delete') {
      const record = projects.read(body.id);
      if (!record) return json(res,404,{error:'Projeto não encontrado.'});
      const current = previous?.record.id === record.id;
      if ((current && server.isBusy({aiStarting:false})) || queue.active?.projectId === record.id) {
        return json(res,409,{error:'Aguarde o processamento atual terminar ou pause antes de apagar.'});
      }
      try {
        fs.rmSync(transcriptionCheckpoint(record),{force:true});
        for (const phase of ['ranking','shortlist','comparison-off','comparison-on','adding-cut']) {
          fs.rmSync(rankingCheckpoint(record,phase),{force:true});
        }
        for (const {id:clipId} of record.proposals || []) fs.rmSync(pilot.coverFile(DATA,{id:record.id,clipId}),{force:true});
        queue.forgetProject(record.id);
        if (body.deleteFiles === true) {
          for (const stream of current ? previous.reviewSource?.streams || [] : []) stream.destroy();
          const originals = path.join(record.archive,'originais');
          const output = path.join(record.archive,'cortes');
          const removeIfSafe = (file, allowedDir) => {
            if (!file) return;
            const resolved = path.resolve(file);
            const base = path.resolve(allowedDir);
            if (resolved.startsWith(base + path.sep) && mediaFileExists(resolved)) fs.rmSync(resolved,{force:true});
          };
          if (record.audioFile) removeIfSafe(record.audioFile, originals);
          if (!record.input?.localVideo && record.video) removeIfSafe(record.video, originals);
          for (const p of [...(record.proposals || []),...(record.completed || []),...(record.result?.clips || [])]) {
            if (p.sourceVideo) removeIfSafe(p.sourceVideo, originals);
          }
          for (const clip of new Set([...(record.completed || []),...(record.result?.clips || [])])) await removeExported(record,clip);
        }
        projects.remove(record.id);
        Promise.resolve(current ? previous.thumbnailQueue : null)
          .then(() => fs.promises.rm(path.join(THUMBNAILS,record.id),{recursive:true,force:true})).catch(() => {});
        if (editorEffects.assetId.test(record.id)) {
          fs.promises.rm(path.join(EDITOR_ASSETS,record.id),{recursive:true,force:true}).catch(() => {});
        }
      } catch (error) {
        console.warn('Não consegui apagar o processamento:',error.message);
        return json(res,500,{error:'Não foi possível apagar o processamento. Tente novamente.'});
      }
      if (current) {
        for (const stream of previous.reviewSource?.streams || []) stream.destroy();
        job = null;
      }
      return json(res,200,{closed:current});
    }
    if (action === 'pause') {
      if (!previous || previous.record.id !== body.id || !pausablePhases.includes(previous.phase)) {
        return json(res,409,{error:'Escolha um processamento de transcrição ou análise em andamento.'});
      }
      previous.record.pausedPhase = previous.phase;
      try { projects.save(previous.record); }
      catch (error) {
        delete previous.record.pausedPhase;
        throw error;
      }
      queue.running = false;
      Object.assign(previous,{phase:'pausing',message:'Liberando CPU e GPU…'});
      previous.controller.abort(new Error('Processamento pausado.'));
      stopVideoProcess(previous.child);
      return json(res,202,{ok:true});
    }
    if (action === 'open' || action === 'editor') {
      queue.running = false;
      if (server.isBusy({aiStarting:false}) || queueStarting) return json(res,409,{error:'Aguarde o processamento atual terminar.'});
      let record = projects.read(body.id);
      if (!record) return json(res,404,{error:'Projeto não encontrado.'});
      if (previous?.record.id !== record.id && previous?.result?.originalCleanup === 'pending') {
        await finishProjectReview(previous);
        record = projects.read(body.id);
      }
      if (job !== previous || server.isBusy({aiStarting:false})) return json(res,409,{error:'Outro projeto já está em andamento.'});
      if (action === 'editor') {
        if (record.pausedPhase) return json(res,409,{error:'Continue o processamento antes de editar.'});
        record = reopenForEditing(record,!!body.migrate && !record.studioVersion);
      }
      if(action==='open' && body.migrate && !record.studioVersion && !record.result && record.proposals?.length && !record.pausedPhase)record=reopenForEditing(record,true);
      const project = {record,phase:'starting',source:record.input.localVideo ? 'file' : 'url',
        message:'Retomando projeto…',percent:0,controller:new AbortController(),child:null,downloads:0};
      const pausedPhase = record.pausedPhase;
      if (pausablePhases.includes(pausedPhase)) {
        if (!fullVideo(record) && !mediaFileExists(record.audioFile) && !(pausedPhase === 'adding-cut' && canGenerateMore(record))) {
          return json(res,409,{error:'O vídeo ou áudio original deste projeto foi movido ou apagado.'});
        }
        const examples = pausedPhase === 'comparing' ? feedback.examplesFor(record) : null;
        delete record.pausedPhase;
        try { projects.save(record); }
        catch (error) {
          record.pausedPhase = pausedPhase;
          throw error;
        }
        const queued = queue.snapshot().items.find(item => item.projectId === record.id && item.state === 'paused');
        if (queued && !queue.active) {
          try {
            queue.set(queued.id,{state:'running'});
            scheduleQueue();
          } catch (error) { console.warn('Não consegui atualizar a fila:',error.message); }
        }
        job = project;
        if (['comparing','adding-cut'].includes(pausedPhase)) {
          attachReviewSource(project);
          Object.assign(project,{phase:pausedPhase,message:'Retomando a análise…'});
          if (pausedPhase === 'comparing') compareProject(project,examples);
          else addProjectCut(project);
        } else executeJob(record.input,project);
        return json(res,202,{ok:true});
      }
      if (record.result) {
        attachReviewSource(project);
        project.phase = 'done';
        project.percent = 100;
      } else if (record.proposals && record.input.reviewBeforeExport) {
        attachReviewSource(project);
        if (!project.reviewSource) throw new Error('O vídeo original e os trechos salvos deste projeto não estão disponíveis.');
        project.phase = 'review';
        project.reviewNotice = record.reviewNotice;
        project.percent = 85;
      }
      job = project;
      if (action === 'editor') return json(res,200,{draft:projectDraft(record,'Edição do projeto salvo')});
      if (project.phase === 'starting') executeJob(record.input,project);
      return json(res,202,{ok:true});
    }
    if (action === 'diagnostic') {
      const record = body.id ? projects.read(body.id) : previous?.record;
      if (!record) return json(res,404,{error:'Selecione um projeto para gerar o diagnóstico.'});
      const phase = previous?.record.id === record.id ? previous.phase : record.result ? 'done' : record.pausedPhase ? 'paused' : record.proposals ? 'review' : 'resume';
      return json(res,200,{text:projectDiagnostic(record,phase)});
    }
    if (previous?.phase !== 'review' || previous.record.id !== body.id) return json(res,409,{error:'Abra a revisão deste projeto.'});
    const record = previous.record;
    if(action==='clip-audio'){
      const clip=record.proposals?.find(c=>c.id===body.clipId),media=clip&&(fullVideo(record)||segmentVideo(record,clip));
      if(!media)throw Error('O vídeo original deste corte não está disponível.');
      const sound=await studio5.register(previous,record.id,media.file,run,tool,()=>job,next=>projects.save(next),'audio');
      return json(res,200,{...sound,offset:Math.max(0,clip.start-(media.start||0))});
    }
    if(action==='track-peaks'){
      const file=studio5.resolve(record,body.asset);
      const {from,duration}=body;
      if(!Number.isFinite(from)||from<0||!Number.isFinite(duration)||duration<=0||duration>1800)throw Error('Intervalo inválido.');
      const task={controller:new AbortController()},peaks=[];
      res.once('close',()=>{if(!res.writableEnded){task.controller.abort();stopVideoProcess(task.child)}});
      const frame=Math.max(64,Math.ceil(duration*8000/480));
      await run(tool('ffmpeg'),['-hide_banner','-nostats','-ss',String(from),'-t',String(duration),'-i',file,'-vn','-ac','1','-af','aformat=sample_rates=8000:channel_layouts=mono,asetnsamples=n='+frame+':p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.Peak_level','-f','null','-'],line=>{
        const value=/Peak_level=(-?[0-9.]+|-inf)/.exec(line)?.[1];
        if(value)peaks.push(Math.min(1,10**(Number(value)/20))||0);
      },null,task);
      return json(res,200,{peaks});
    }
    if(action==='preview-ranges'){
      const c=record.proposals.find(c=>c.id===body.clipId);
      const media=c&&(fullVideo(record)||segmentVideo(record,c));
      const {start,end}=body;
      if(!media || !Number.isFinite(start)||!Number.isFinite(end)||end-start<1||!coversRange(media,start,end))throw Error('Confira o intervalo da prévia.');
      const task={controller:new AbortController()};
      res.once('close',()=>{if(!res.writableEnded){task.controller.abort();stopVideoProcess(task.child)}});
      const keep=await detectSilenceRanges((exe,args,cb)=>run(exe,args,cb,null,task),media.file,localBounds({start,end},media));
      const min=body.pieces===true ? 0 : record.input.contextRange?.min||0;
      return json(res,200,{keep:keep.reduce((s,r)=>s+r.end-r.start,0)<min?[{start:0,end:end-start,outputStart:0}]:keep});
    }
    if(action === 'preview-result') return await previewResult(res,previous,body);
    if(action === 'cancel-result') { dropResultPreview(record.id); return json(res,200,{ok:true}); }
    if(action === 'waveform') return await readWaveform(res,record,body.from,body.to,body.clipId);
    if (action === 'detect-webcam') return await detectWebcam(res,previous,body);
    if (action === 'follow-face') return await followFace(res,previous,body);
    if (action === 'cancel-follow-face') {
      if (subtitleJob?.kind === 'face' && subtitleJob.project === previous) subtitleJob.cancel();
      return json(res,200,{ok:true});
    }
    if (action === 'speech') {
      if (!Number.isFinite(body.from) || !Number.isFinite(body.to) || body.from < 0 || body.to <= body.from) {
        return json(res,400,{error:'Selecione um trecho do projeto.'});
      }
      return json(res,200,{text:clipTranscript(record.segments,{start:body.from,end:body.to},body.to-body.from >= 600)});
    }
    if (action === 'caption-draft') {
      queue.running = false;
      const clip = record.proposals.find(item => item.id === body.clipId);
      if (!clip || record.completed.some(item => item.proposalId === clip.id) ||
          (body.burnCaptions !== undefined && typeof body.burnCaptions !== 'boolean')) {
        return json(res,400,{error:'Selecione um corte pendente para salvar a legenda.'});
      }
      const revision = {...clip};
      applyCaptionOptions(record,revision,body);
      persistDraftClip(previous,record,clip,revision);
      return json(res,200,{ok:true});
    }
    if (action === 'audit-captions') {
      const proposals = prepareSelections(record.proposals,body.clips,record.sourceDuration);
      const results = proposals.flatMap(clip => {
        if (!clip.selected || record.completed.some(item => item.proposalId === clip.id)) return [];
        const speech = record.segments.flatMap(line => {
          const start = Math.max(line.start,clip.start), end = Math.min(line.end,clip.end);
          return end > start ? [{start,end}] : [];
        });
        const problems = auditCaptions(draftCaptionCues(record,clip),speech);
        return problems.length ? [{id:clip.id,count:problems.length,problems:problems.slice(0,15)}] : [];
      });
      return json(res,200,{results});
    }
    if (action === 'cancel-caption-compare') {
      if (subtitleJob?.project === previous && subtitleJob.clip.id === body.clipId) cancelSubtitleWork(subtitleJob);
      return json(res,200,{ok:true});
    }
    if (['captions','compare-captions','apply-caption-model','align-captions'].includes(action) || teachesCaptions) {
      const clip = record.proposals.find(item => item.id === body.clipId);
      if (!clip || record.completed.some(item => item.proposalId === clip.id) ||
          !Number.isFinite(body.from) || !Number.isFinite(body.to) ||
          body.from < 0 || body.to-body.from < 1 || body.to > record.sourceDuration + 0.001) {
        return json(res,400,{error:'Selecione um corte pendente com tempos válidos.'});
      }
      const bounds = {...clip,start:body.from,end:body.to};
      if (action === 'align-captions') return await alignDraftCaptions(res,previous,clip,bounds,body.recognize === true);
      if (action === 'compare-captions') return await compareDraftCaptions(res,previous,clip,bounds,body.model);
      if (action === 'apply-caption-model') {
        const {token,clipId,candidate} = previous.captionCandidate || {};
        if (subtitleJob || !candidate || body.token !== token || clip.id !== clipId ||
            candidate.from !== bounds.start || candidate.to !== bounds.end) {
          return json(res,409,{error:'Gere uma comparação para este corte com os tempos atuais.'});
        }
        persistDraftClip(previous,record,clip,{...clip,start:bounds.start,end:bounds.end,
          manualBounds:clip.manualBounds || clip.start !== bounds.start || clip.end !== bounds.end,
          captionAlternative:candidate,captionEdits:[],captionTimes:[]});
        delete previous.captionCandidate;
        return json(res,200,{ok:true});
      }
      if (!teachesCaptions) {
        // Palavras com tempo, quando a transcrição tem: do alinhamento do corte ou da própria legenda.
        const spoken = studio5.spoken(record,clip);
        return json(res,200,{cues:draftCaptionCues(record,bounds),words:spoken.filter(w => w.end > bounds.start && w.start < bounds.end).map(({start,end,text}) => ({start,end,text}))});
      }
      const edits = prepareDraftCaptionEdits(record,body.captionEdits,clip);
      return json(res,200,learnDraftCaptions(record,bounds,edits));
    }
    if (!capacities.includes(action)) return json(res,404,{error:'Opção de projeto desconhecida.'});
    if (action === 'feedback' && videoEnhancementOptions().learnFromCuts !== true) {
      return json(res,409,{error:'Ative “Aprender com meus cortes” em Configurações → Inteligência.'});
    }
    const proposals = prepareSelections(record.proposals,body.clips,record.sourceDuration);
    const exported = new Set(record.completed.map(clip => clip.proposalId));
    const whole = fullVideo(record);
    if (proposals.some((clip,index) => exported.has(clip.id) &&
        (!clip.selected || clip.start !== record.proposals[index].start || clip.end !== record.proposals[index].end))) {
      return json(res,400,{error:'Os cortes já exportados podem ser ajustados ao concluir a exportação.'});
    }
    for (const [index,clip] of proposals.entries()) {
      const changes = body.clips[index];
      if(!exported.has(clip.id)){
        if(changes.tracks!==undefined)clip.tracks=require('./tracks5').normalize(changes.tracks);
        if(changes.pieces!==undefined){
          const pieces=clipTime.normalize(changes.pieces);
          if(pieces)clip.pieces=pieces;
          else delete clip.pieces;
        }
        if(clip.pieces)Object.assign(clip,{start:Math.min(...clip.pieces.map(p=>p.start)),end:Math.max(...clip.pieces.map(p=>p.end)),manualBounds:true});
        if(clip.end>record.sourceDuration+.001)throw new Error('Os trechos deste corte passam do fim do vídeo.');
        if(changes.customCaptions!==undefined)clip.customCaptions=require('./captions-render').normalize(changes.customCaptions);
        if(changes.captionPos!==undefined){
          const pos=composition.normalizeCaptionPos(changes.captionPos);
          if(pos)clip.captionPos=pos;
          else delete clip.captionPos;
        }
        if(typeof changes.discarded==='boolean'){if(changes.discarded){clip.discarded=true;clip.selected=false;}else delete clip.discarded;}
        if(typeof changes.description==='string'&&changes.description!==clip.description){clip.description=changes.description.slice(0,2000);clip.descriptionEdited=true;}
        if(typeof changes.square==='boolean')clip.square=changes.square;
        if(typeof changes.ownPauses==='boolean'){if(changes.ownPauses)clip.ownPauses=true;else delete clip.ownPauses;}
        if(changes.transition!==undefined){
          const enter=clipTime.normalizeTransition(changes.transition);
          if(enter)clip.transition=enter;else delete clip.transition;
        }
        if(changes.markers!==undefined){
          const markers=(Array.isArray(changes.markers)?changes.markers:[]).filter(m=>Number.isFinite(m?.time)&&m.time>=0).slice(0,200)
            .map(m=>({id:String(m.id||'').slice(0,64),time:m.time,label:String(m.label||'').slice(0,80)}));
          if(markers.length)clip.markers=markers;else delete clip.markers;
        }
      }
      const media = whole || segmentVideo(record,clip);
      if (media && !media.full) {
        clip.sourceEnd = media.end;
        if (!coversRange(media,clip.start,clip.end)) throw new Error('Ajuste os limites do corte “'+(clip.title || 'Selecionado')+'” dentro do trecho salvo.');
      }
      const {format,layout,faceTrack,effects,title} = changes;
      if (title !== undefined) {
        if (exported.has(clip.id) || typeof title !== 'string' || !title.trim() || title.length > 90) {
          throw new Error('Informe um título de até 90 caracteres para o corte pendente.');
        }
        const editedTitle = title.replace(/\s+/g,' ').trim();
        if (editedTitle !== clip.title || changes.titleEdited === true) Object.assign(clip,{title:editedTitle,titleEdited:true});
      }
      if (clip.grounding && !clip.titleEdited && (clip.start !== record.proposals[index].start || clip.end !== record.proposals[index].end)) {
        retitle(clip,record.segments || []);
      }
      if (effects !== undefined) {
        if (exported.has(clip.id)) throw new Error('Os efeitos podem ser editados antes de exportar.');
        const normalized = editorEffects.normalize(effects,clip);
        if (editorEffects.images(normalized).some(asset => !fs.existsSync(editorAsset(record.id,asset)))) throw new Error('Uma imagem deste corte está ausente.');
        clip.effects = editorEffects.isEdited(normalized) ? normalized : null;
      }
      if (faceTrack !== undefined) {
        const validTrack = composition.normalizeFaceTrack(faceTrack,record.sourceDuration);
        if (exported.has(clip.id) || (faceTrack !== null && !validTrack)) throw new Error('O acompanhamento de rosto está inválido.');
        clip.faceTrack = validTrack;
      }
      if (format !== undefined) {
        if (exported.has(clip.id) || (format !== 'horizontal' && format !== 'vertical')) {
          throw new Error('Escolha Horizontal ou Vertical para um corte pendente.');
        }
        clip.format = format;
      }
      if (layout !== undefined) {
        const normalized = composition.normalize(layout);
        if (exported.has(clip.id) || (layout !== null && !normalized)) {
          throw new Error('Escolha um enquadramento válido para um corte pendente.');
        }
        clip.layout = normalized;
      }
      const priorTitle = record.proposals[index].title;
      if (record.input.simple?.hook && clip.layout?.title && clip.layout.title.text === priorTitle?.slice(0,72) && priorTitle !== clip.title) {
        clip.layout = {...clip.layout,title:{...clip.layout.title,text:clip.title.slice(0,72)}};
      }
      const captionKeys = ['captionEdits','captionTimes','captionStyle','captionLook','burnCaptions'];
      if (!captionKeys.some(key => changes[key] !== undefined)) continue;
      if (exported.has(clip.id)) throw new Error('Revise a legenda dos cortes já exportados na tela de resultados.');
      applyCaptionOptions(record,clip,changes);
    }
    const staying = action === 'export' && body.stay === true && body.montage !== true;
    if (staying && body.soloId !== undefined) {
      const only = proposals.find(clip => clip.id === body.soloId);
      if (!only || exported.has(only.id)) return json(res,400,{error:'Este corte já foi exportado.'});
      only.selected = true;
      delete only.discardReason;
      delete only.discarded;
    }
    if (action === 'export' && body.soloId===undefined && !proposals.some(clip => clip.selected)) return json(res,400,{error:'Marque pelo menos um corte.'});
    if (action === 'export') dropResultPreview(record.id);
    if (['export','add-cut','split','manual-cut','join-cut'].includes(action) && (waveformTask || subtitleJob)) return json(res,409,{error:'Aguarde o carregamento da forma de onda ou a comparação de legendas.'});
    const input = typeof body.whisperX === 'boolean' ? {...record.input,whisperX:body.whisperX} : record.input;
    const next = {...record,input,proposals,exportRequested:action === 'export',montage:action==='export' && body.montage===true};
    if(body.globalTracks!==undefined)next.globalTracks=require('./tracks5').normalize(body.globalTracks);
    if(typeof body.skipPauses==='boolean'&&!input.fixed&&!input.silentSource)next.input={...input,enhancements:{...input.enhancements,trimPauses:body.skipPauses}};
    next.studioVersion=5;
    if (record.comparison) {
      const {active,variants,ratings} = record.comparison;
      next.comparison = {active,variants:{...variants,[active]:proposals},ratings:{...ratings}};
    }
    delete next.staying;
    delete next.exportOnly;
    if (staying) Object.assign(next,{staying:true,...(body.soloId !== undefined ? {exportOnly:body.soloId} : {})});
    if(action==='export' && body.soloId!==undefined && !staying){
      const active=proposals.find(c=>c.id===body.soloId);
      if(!active || exported.has(active.id))throw Error('Selecione um corte pendente.');
      // Preserve the working draft and its checkboxes. Render a single independent revision.
      next.exportRequested=false;
      next.montage=false;
      projects.save(next);
      previous.record=next;
      const copy=reopenForEditing(structuredClone({...next,proposals:[{...active,selected:true,discardReason:undefined}]}),true);
      copy.exportRequested=true;
      projects.save(copy);
      const task={record:copy,phase:'starting',source:previous.source,percent:0,controller:new AbortController(),child:null,downloads:0};
      job=task;
      executeJob(copy.input,task);
      return json(res,200,{ok:true});
    }
    const cutStates=previous.cutStates??=new Map();
    const keepCuts=list=>{
      const state=randomUUID();
      cutStates.set(state,structuredClone(list));
      if(cutStates.size>160)cutStates.delete(cutStates.keys().next().value);
      return state;
    };
    const undoable=['move-cut','delete-cut','split','manual-cut','duplicate-cut','join-cut'].includes(action);
    const before=undoable?structuredClone(proposals):null;
    let cutState;
    const commitEdit=()=>{
      projects.save(next);
      if(before)cutState={before:keepCuts(before),after:keepCuts(proposals)};
      previous.record=next;
    };
    if(action==='restore-cuts'){
      if(exported.size)return json(res,409,{error:'Reabra uma cópia para editar os cortes exportados.'});
      const restored=cutStates.get(body.state);
      if(!restored)return json(res,409,{error:'Este passo não está mais disponível para desfazer.'});
      // A transcrição refeita depois deste passo continua valendo.
      const live=new Map(proposals.map(c=>[c.id,c]));
      next.proposals=structuredClone(restored).map(c=>{
        const now=live.get(c.id);
        return !now||isDeepStrictEqual(now.captionAlternative,c.captionAlternative)?c
          :{...c,captionAlternative:now.captionAlternative,captionEdits:now.captionEdits,captionTimes:now.captionTimes};
      });
      if(next.comparison)next.comparison.variants[next.comparison.active]=next.proposals;
      projects.save(next);
      previous.record=next;
      return json(res,200,{draft:projectDraft(next,'Cortes atualizados.')});
    }
    if(action==='delete-cut'){
      const index=proposals.findIndex(c=>c.id===body.clipId);
      if(exported.size||index<0||proposals.length<2)throw Error('Mantenha pelo menos um corte no projeto.');
      proposals.splice(index,1);
      commitEdit();
      return json(res,200,{cutState,draft:projectDraft(next,'Corte removido. O arquivo original foi preservado.',proposals[Math.min(index,proposals.length-1)].id)});
    }
    if(action==='move-cut'){
      if(exported.size)return json(res,400,{error:'Este corte não pode ser movido depois de uma exportação.'});
      proposals.splice(0,proposals.length,...moveSelection(proposals,body.clipId,body.step));
      commitEdit();
      previous.addedClipId=body.clipId;
      return json(res,200,{cutState,draft:projectDraft(next,'Ordem da montagem atualizada.',body.clipId)});
    }
    if (['compare','switch','rate'].includes(action) && (exported.size || waveformTask)) {
      return json(res,409,{error:'A comparação exige uma revisão antes da exportação e nenhuma análise de onda em andamento.'});
    }
    if (['split','manual-cut','duplicate-cut','join-cut'].includes(action)) {
      const index = proposals.findIndex(clip => clip.id === body.clipId);
      if (action !== 'manual-cut' && (index < 0 || exported.has(body.clipId))) return json(res,409,{error:'Escolha um corte que ainda não foi exportado.'});
      const variants = next.comparison ? Object.values(next.comparison.variants).flat() : proposals;
      const nextId = action === 'join-cut' ? body.clipId : variants.reduce((highest,clip) => Math.max(highest,clip.id),-1)+1;
      if (action === 'split') {
        const parts = splitSelection(proposals[index],body.at,nextId,body.pieceId);
        studio5.split(proposals[index],parts);
        for (const part of parts) {
          if (part.grounding && !part.titleEdited) {
            retitle(part,record.segments || []);
          }
        }
        proposals.splice(index,1,...parts);
      } else if (action === 'join-cut') {
        const adjacent = proposals[index+1];
        if (exported.has(adjacent?.id)) throw new Error('O próximo corte já foi exportado.');
        const joined = joinSelections(proposals[index],adjacent);
        if(proposals[index].customCaptions || adjacent.customCaptions){
          for(const part of [proposals[index],adjacent]){
            if(!part.customCaptions)part.customCaptions=draftCaptionCues(record,part).map(({start,end,text})=>({start,end,text}));
          }
        }
        studio5.join(proposals[index],adjacent,joined);
        if (!coversRange(whole || segmentVideo(record,joined),joined.start,joined.end)) {
          throw new Error('Para juntar estes cortes, é preciso ter o vídeo completo ou os dois trechos no mesmo arquivo.');
        }
        if (joined.grounding && !joined.titleEdited) joined.title=reviewTitle(joined,record.segments || []);
        proposals.splice(index,2,joined);
      } else if (action === 'duplicate-cut') {
        const clip = proposals[index];
        proposals.splice(index+1,0,{...clip,id:nextId,...(record.completed.some(item => item.proposalId === clip.id) ? {title:clip.title,titleEdited:true} : {title:(clip.title || 'Corte').slice(0,78)+' · Cópia'}),
          manualBounds:true,selected:false,discardReason:undefined});
      } else {
        if (!Number.isFinite(body.at) || body.at < 0 || record.sourceDuration < 1) {
          throw new Error('Posicione o cursor no vídeo original.');
        }
        const media = whole || segmentVideo(record,proposals[index]);
        if (!media || body.at < media.start || body.at > media.end) throw new Error('Posicione o cursor dentro do trecho disponível.');
        const start = Math.max(media.start,Math.min(Math.round(body.at*1000)/1000,media.end-1));
        const end = Math.min(media.end,start+30);
        proposals.push({id:nextId,start,end,suggestedStart:start,suggestedEnd:end,
          ...(!media.full ? {sourceVideo:media.file,sourceOffset:media.start,sourceEnd:media.end} : {}),
          manualBounds:true,selected:true,title:'Trecho manual'});
      }
      if (next.comparison) delete next.comparison.ratings[next.comparison.active];
      delete next.reviewNotice;
      commitEdit();
      previous.addedClipId = nextId;
      previous.reviewNotice = null;
      return json(res,200,{cutState,draft:projectDraft(next,action === 'split' ? 'Corte dividido em duas partes.' : action === 'duplicate-cut' ? 'Cópia adicionada à revisão.' : action === 'join-cut' ? 'Trechos unidos.' : 'Trecho manual adicionado.',nextId)});
    }
    if (action === 'add-cut') {
      const count = body.count ?? 1;
      if (!ADDITIONAL_COUNTS.has(count)) return json(res,400,{error:'Escolha 1, 3, 5 ou 10 cortes adicionais.'});
      if (!canGenerateMore(record)) return json(res,409,{error:'O vídeo original está indisponível para buscar mais cortes.'});
      if (queueStarting || ollamaPull.phase === 'pulling' || activeOllamaSetup) {
        return json(res,409,{error:'Aguarde o processamento ou a preparação da IA terminar.'});
      }
      previous.cutStates=null;
      next.replaceBatch = body.variant === 'replace-batch' && !record.completed.length;
      next.extraCutRequest = count;
      projects.save(next);
      queue.running = false;
      Object.assign(previous,{record:next,phase:'adding-cut',percent:0,message:'Buscando outro trecho na transcrição…',
        addedClipId:undefined,reviewNotice:null,controller:new AbortController()});
      addProjectCut(previous);
      return json(res,202,{ok:true});
    }
    if (action === 'compare') {
      if (!whole) return json(res,409,{error:'A comparação exige o vídeo completo para revisar os novos trechos.'});
      if (ollamaPull.phase === 'pulling' && ollamaPull.model === embeddingModel) return json(res,409,{error:'Aguarde o download do modelo de busca semântica.'});
      if (next.comparison) return json(res,409,{error:'Este projeto já tem uma comparação.'});
      if (record.input.ai.provider !== 'ollama' || videoEnhancementOptions().learnFromCuts !== true) {
        return json(res,409,{error:'A comparação exige Ollama e aprendizado ativo.'});
      }
      const examples = feedback.examplesFor(next);
      if (!examples.length) return json(res,409,{error:'Registre escolhas em outro vídeo deste perfil, formato e duração antes de comparar.'});
      projects.save(next);
      Object.assign(previous,{record:next,phase:'comparing',percent:0,message:'Sem aprendizado · preparando a comparação…',
        reviewNotice:null,controller:new AbortController()});
      compareProject(previous,examples);
      return json(res,202,{ok:true});
    }
    if (action === 'switch') {
      if (!next.comparison || !comparisonVariants.includes(body.variant)) return json(res,400,{error:'Selecione um grupo da comparação.'});
      previous.cutStates=null;
      next.comparison.active = body.variant;
      next.proposals = next.comparison.variants[body.variant];
    }
    if (action === 'rate') {
      const variant = next.comparison?.active;
      if (!['off','on'].includes(variant)) return json(res,400,{error:'Abra um dos grupos da comparação para avaliar.'});
      next.comparison.ratings[variant] = rateComparison(proposals);
    }
    projects.save(next);
    previous.record = next;
    if (action === 'switch' || action === 'rate') return json(res,200,{draft:projectDraft(next)});
    const reviewed = proposals.filter(clip => !exported.has(clip.id));
    if (action === 'feedback') return json(res,200,{ok:true,examples:rememberCutFeedback(next,reviewed)});
    if (action === 'export') {
      rememberCutFeedbackSafely(next,reviewed);
      previous.phase = 'starting';
      previous.controller = new AbortController();
      executeJob(next.input,previous);
    }
    return json(res,200,{ok:true});
  } catch(error) {
    return json(res,error.code === 'ENOENT' ? 404 : 400,{error:error.message});
  }
}

function finishProjectReview(project) {
  if (!project?.reviewSource || project.result?.originalCleanup !== 'pending') return Promise.resolve(null);
  if (project.reviewClosing) return project.reviewClosing;
  if (subtitleJob || adjustmentJob || project.downloads || project.cleaningClips) return Promise.reject(new Error('Aguarde a operação da revisão terminar.'));
  const source = project.reviewSource;
  const releases = [...source.streams].map(stream => new Promise(resolve => { stream.once('close',resolve); stream.destroy(); }));
  const record = project.record;
  const folder = path.resolve(record.archive,'originais');
  const files = new Set([record.audioFile,...(!record.input.localVideo ? [record.video] : []),
    ...(record.proposals || []).map(clip => clip.sourceVideo),...record.completed.map(clip => clip.sourceVideo)]
    .filter(file => typeof file === 'string').map(file => path.resolve(file)).filter(file => file.startsWith(folder+path.sep)));
  project.reviewClosing = Promise.all(releases).then(async () => {
    for (const file of files) await trashGeneratedFile(file);
  }).then(() => {
    project.reviewSource = null;
    project.result.sourceDuration = 0;
    project.result.hasFullVideo = false;
    for (const clip of project.result.clips) clip.previewAvailable = false;
    project.result.originalCleanup = 'trashed';
    rememberReview(project);
    return 'trashed';
  }).catch(() => {
    project.result.originalCleanup = 'failed';
    attachReviewSource(project);
    rememberReview(project);
    return 'failed';
  }).finally(() => { project.reviewClosing = null; });
  return project.reviewClosing;
}

function streamReviewSource(req,res,project,clipId) {
  const source = project?.reviewSource;
  if (!source || project.reviewClosing) return json(res,404,{error:'O vídeo original não está disponível.'});
  const clip = clipId == null ? null : (project.record.proposals?.find(item => String(item.id) === clipId) ||
    project.result?.clips.find(item => String(item.proposalId) === clipId));
  const targetFile = (fullVideo(project.record) || segmentVideo(project.record,clip))?.file;
  if (!targetFile) return json(res,404,{error:'O vídeo original ou o trecho não está disponível.'});
  const stat = fs.lstatSync(targetFile,{throwIfNoEntry:false});
  if (!stat?.isFile() || !stat.size) return json(res,404,{error:'O vídeo original não está disponível.'});
  const mime = {'.mp4':'video/mp4','.webm':'video/webm','.mkv':'video/x-matroska','.mov':'video/quicktime'};
  return streamVideo(req,res,targetFile,stat.size,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin',
    'Content-Type':mime[path.extname(targetFile).toLowerCase()] || 'application/octet-stream'},source.streams);
}

function streamVideo(req,res,file,size,headers,streams) {
  headers['Accept-Ranges'] = 'bytes';
  let start = 0, end = size - 1;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end,Number(match[2]));
    }
    if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
      res.writeHead(416,{...headers,'Content-Range':'bytes */' + size});
      return res.end();
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(req.headers.range ? 206 : 200,headers);
  if (req.method === 'HEAD' || !size) return res.end();
  const stream = fs.createReadStream(file,{start,end});
  streams?.add(stream);
  stream.on('close', () => {
    streams?.delete(stream);
    if (!res.writableEnded) res.destroy();
  });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function handleReviewAdjustment(req,res,action) {
  let body;
  try { body = await parseBody(req); } catch (error) { return json(res,400,{error:error.message}); }
  const project = job;
  if (project?.phase !== 'done' || body?.projectId !== project.result.id) return json(res,409,{error:'Abra a revisão do projeto atual.'});
  if (action === 'finish') {
    try { return json(res,200,{originalCleanup:await finishProjectReview(project)}); }
    catch (error) { return json(res,409,{error:error.message}); }
  }
  const clip = findReviewClip(project,body.projectId,body.name);
  if (!clip) return json(res,409,{error:'Selecione o corte que deseja ajustar.'});
  if (action === 'cancel') {
    const cancelled = Boolean(adjustmentJob?.project === project && adjustmentJob.clip === clip);
    if (cancelled) {
      adjustmentJob.controller.abort(new Error('Ajuste cancelado.'));
      stopVideoProcess(adjustmentJob.child);
    }
    return json(res,200,{cancelled});
  }
  if (adjustmentJob || subtitleJob || project.downloads || project.reviewClosing) {
    return json(res,409,{error:'Aguarde a operação atual da revisão terminar.'});
  }
  const record = project.record;
  if (clip.pieces?.length) return json(res,409,{error:'Este corte tem vários trechos. Abra uma cópia no editor para mudar os limites.'});
  const media = project.reviewSource && (fullVideo(record) || segmentVideo(record,clip));
  if (!media) return json(res,409,{error:'O vídeo ou trecho original não está disponível para ajustar este corte.'});
  const {start,end} = body;
  if (!coversRange(media,start,end) || end-start < 1) {
    return json(res,400,{error:'Escolha início e fim dentro do vídeo disponível, com pelo menos um segundo de duração.'});
  }
  if (Math.abs(start-clip.start)<0.005 && Math.abs(end-clip.end)<0.005) return json(res,200,{result:project.result,name:clip.name});
  const task = {project,clip,controller:new AbortController(),child:null};
  adjustmentJob = task;
  const cancel = () => { task.controller.abort(new Error('Ajuste cancelado.')); stopVideoProcess(task.child); };
  res.once('close',()=>{ if (!res.writableEnded) cancel(); });
  let stage;
  try {
    const output = project.result.output;
    const scratch = path.join(path.dirname(output),'temporarios');
    await fs.promises.mkdir(scratch,{recursive:true});
    stage = await fs.promises.mkdtemp(path.join(scratch,'ajuste-'));
    const base = 'ajuste';
    const mp4 = path.join(stage,base + '.mp4'), srt = path.join(stage,base + '.srt');
    const c = {start,end,tracks:clip.tracks,square:clip.square,customCaptions:clip.customCaptions,format:clip.format,layout:clip.layout,captionStyle:clip.captionStyle,captionLook:clip.captionLook,captionPos:clip.captionPos,
      captionTimes:clip.captionTimes,faceTrack:clip.faceTrack,effects:clip.effects};
    const runVideo = (exe,args,onLine,env,cwd) => run(exe,args,onLine,env,task,cwd);
    const originalProposal = project.record.proposals?.find(proposal => proposal.id === clip.proposalId);
    const keep = [{start:0,end:end-start,outputStart:0}];
    const oldSrt = readableCaption(path.join(output,clip.name));
    let reviewedSrt;
    if (fs.existsSync(oldSrt)) {
      const previousBounds = {start:clip.start,end:clip.end};
      const full = [{start:0,end:clip.end-clip.start,outputStart:0}];
      let timeline = clip.captionTimeline || full;
      if (!clip.captionTimeline && !clip.manualAdjustment && record.input.enhancements?.trimPauses) {
        const trimmed = await detectSilenceRanges(runVideo,media.file,localBounds(previousBounds,media));
        const range = record.input.contextRange;
        timeline = range && trimmed.reduce((sum,item) => sum + item.end-item.start,0) < range.min ? full : trimmed;
      }
      const baseline = draftCaptionCues(project.record,{...c,captionEdits:originalProposal?.captionEdits,captionAlternative:originalProposal?.captionAlternative || clip.alignedCaptions});
      const oldCaptions = scaleSrt(fs.readFileSync(oldSrt,'utf8'),editorEffects.normalize(clip.effects,clip).speed);
      reviewedSrt = formatSrt(rebaseCaptions(oldCaptions,clip,c,timeline,baseline));
    }
    const keepBurnedSubtitles = Boolean(clip.captionedName || (clip.burnSubtitles ?? project.result.burnSubtitles));
    let burnSubtitles = await renderClip({runVideo,signal:task.controller.signal,media,folder:stage,base,mp4,srt,c,keep,reviewedSrt,projectId:record.id,
      captionSegments:record.captionSegments,input:{...record.input,burnSubtitles:c.customCaptions?false:keepBurnedSubtitles}});
    const applied=await studio5.processClip({file:mp4,srt,clip:{...c,captionAlternative:originalProposal?.captionAlternative || clip.alignedCaptions},keep,runVideo,tool,record,signal:task.controller.signal,horizontal:c.format==='horizontal',burn:keepBurnedSubtitles});
    if(c.customCaptions)burnSubtitles=applied;
    task.controller.signal.throwIfAborted();
    const nextName = freeName(output,clip.title || clip.name.replace(/\.mp4$/,''),new Set(Object.values(record.exportNames?.clips || {}).map(item => item.name.toLowerCase()))) + '.mp4';
    publishClip(srt,mp4,captionFile(path.join(output,nextName)),path.join(output,nextName));
    const excerpt = clipTranscript(record.segments,c,end-start >= 600);
    const next = {...clip,start,end,name:nextName,stamp:fileStamp(path.join(output,nextName)),saved:false,manualAdjustment:true,
      text:excerpt.slice(0,220),quote:excerpt.slice(0,220),reason:'Limites ajustados na revisão.',burnSubtitles};
    delete next.captionedName;
    delete next.captionRevision;
    delete next.captionTimeline;
    delete next.publication;
    project.clipTranscripts.set(next.name,excerpt);
    project.result.clips[project.result.clips.indexOf(clip)] = next;
    rememberReview(project);
    rememberCutFeedbackSafely(project.record,[next]);
    return json(res,200,{result:project.result,name:next.name});
  } catch(error) {
    if (!res.destroyed) return json(res,task.controller.signal.aborted ? 409 : 502,{error:error.message});
  } finally {
    adjustmentJob = null;
    if (stage) fs.rm(stage,{recursive:true,force:true,maxRetries:5},() => {});
  }
}
const subtitleActions = new Set(['read','transcribe','save','burn','cancel','learn']);

function cancelSubtitleWork(task) {
  if (task.controller.signal.aborted) return;
  task.message = 'Cancelando…';
  task.controller.abort(new Error('Trabalho com legendas cancelado.'));
  stopVideoProcess(task.child);
}

async function handleSubtitleReview(req, res, action) {
  let body;
  try { body = await parseBody(req, 1_600_000); }
  catch (error) { return json(res,400,{error:error.message}); }
  const project = job;
  const clip = findReviewClip(project, body?.projectId, body?.name);
  if (!clip) return json(res,409,{error:'Selecione um corte da revisão atual.'});
  if (action === 'cancel') {
    const cancelled = Boolean(subtitleJob?.project === project && subtitleJob.clip === clip);
    if (cancelled) cancelSubtitleWork(subtitleJob);
    return json(res,200,{cancelled});
  }

  const output = project.result.output;
  const source = path.join(output, clip.name);
  const sidecar = readableCaption(source);
  if (action === 'read') {
    try {
      const text = fs.existsSync(sidecar) ? fs.readFileSync(sidecar,'utf8') : '';
      return json(res,200,{text, canBurn:!(clip.burnSubtitles ?? project.result.burnSubtitles)});
    } catch (error) { return json(res,409,{error:error.message}); }
  }
  if (subtitleJob || adjustmentJob || project.downloads || project.reviewClosing) {
    return json(res,409,{error:'Aguarde a operação atual com os cortes terminar.'});
  }
  if (action === 'burn' && (clip.burnSubtitles ?? project.result.burnSubtitles)) {
    return json(res,409,{error:'As legendas já estão fixas no vídeo original deste corte. Você pode salvar o SRT revisado.'});
  }
  const profile = project.record.input.memoryProfile;
  if (action === 'learn') {
    try { return json(res,200,learnedSubtitles.learn(profile,body.original,body.text)); }
    catch (error) { return json(res,400,{error:error.message}); }
  }
  const modelChoice = captionModels.get(body.model);
  if (action === 'transcribe' && !modelChoice) return json(res,400,{error:'Escolha um modelo de transcrição disponível.'});
  const cloud = cloudCaptionProvider(body.model);
  if (action === 'transcribe' && cloud && !cloud.key) return json(res,400,{error:cloud.missing});
  let text;
  if (action !== 'transcribe') {
    try { text = normalizeSrt(body.text); } catch (error) { return json(res,400,{error:error.message}); }
  }

  const task = {project,clip,controller:new AbortController(),message:'Preparando…',percent:null,child:null};
  const signal = task.controller.signal;
  subtitleJob = task;
  const update = (message, percent = null) => { task.message = message; task.percent = percent; };
  const runTool = (exe,args,onLine,cwd) => run(exe,args,onLine,null,task,cwd);
  res.once('close', () => { if (!res.writableEnded) cancelSubtitleWork(task); });
  let stage;
  try {
    if (!fs.lstatSync(source, { throwIfNoEntry:false })?.isFile()) throw new Error('O MP4 deste corte não está disponível.');
    const scratch = path.join(path.dirname(output),'temporarios');
    await fs.promises.mkdir(scratch,{recursive:true});
    stage = await fs.promises.mkdtemp(path.join(scratch,'legendas-'));
    const threads = processingThreads();
    if (action === 'transcribe') {
      const model = cloud ? null : await prepareModel(path.join(DATA,'caption-models'),body.model,signal,update);
      const audio = path.join(stage,'audio.wav');
      const transcript = path.join(stage,'transcricao');
      update('Extraindo o áudio do corte selecionado…');
      await runTool(tool('ffmpeg'),['-v','error','-y','-i',source,'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',audio]);
      update('Transcrevendo com ' + modelChoice.label + '…');
      let captionBackend, draft;
      const startTime = performance.now();
      if (cloud) {
        const recognized = await transcribeCloud(audio,task,percent => { task.percent = percent; },false,body.model);
        draft = writeSrt(recognized.segments,{start:0,end:recognized.duration});
        if (!draft.trim()) throw new Error('O modelo online não encontrou falas neste corte.');
        captionBackend = modelChoice.label + ' · API';
      } else if (body.model === 'parakeet') {
        const recognized = await transcribeParakeet(model,audio,threads,task,percent => { task.percent = percent; });
        draft = writeSrt(recognized.phrases,{start:0,end:recognized.duration});
        if (!draft.trim()) throw new Error('O Parakeet não encontrou falas neste corte.');
        captionBackend = 'Parakeet v3 · CPU';
      } else {
        await transcribeWithOptionalGpu(model,audio,transcript,['-l','pt','-t',String(threads),'--print-progress','-osrt'],line => {
          const progress = line.match(/progress\s*=\s*(\d+)%/i);
          if (progress) task.percent = Number(progress[1]);
        },task,videoEnhancementOptions(),backend => { captionBackend = backend; });
        draft = await fs.promises.readFile(transcript + '.srt','utf8').catch(error => {
          if (error.code === 'ENOENT') throw new Error('O Whisper não encontrou falas neste corte.');
          throw error;
        });
      }
      signal.throwIfAborted();
      return json(res,200,{backend:captionBackend,seconds:(performance.now()-startTime)/1000,text:learnedSubtitles.apply(profile,normalizeSrt(draft))});
    }

    const stagedSrt = path.join(stage,'revisada.srt');
    fs.writeFileSync(stagedSrt,text,'utf8');
    if (action === 'save') {
      signal.throwIfAborted();
      prepareCaptionFolder(sidecar);
      fs.renameSync(stagedSrt,sidecar);
      return json(res,200,{text});
    }

    const rendered = path.join(stage,'legendado.mp4');
    const horizontal = composition.clipFormat(clip,project.result.format === 'horizontal') === 'horizontal';
    const filter = subtitleFilter(stagedSrt,horizontal,horizontal || clip.faceTrack ? undefined : clip.layout?.captionY,clip.captionStyle,[],clip.captionPos,clip.captionLook);
    update('Gravando a legenda revisada em um novo MP4…');
    const fast = processingPreferences().profile === 'fast';
    await encodeVideo(args => runTool(tool('ffmpeg'),args,null,stage),
      ['-v','error','-y','-i',source,'-filter_threads',String(fast ? threads : Math.min(2,threads)),'-vf',filter],
      ['-c:a','copy','-movflags','+faststart',rendered],{fast,threads,signal,limitCpu:true});
    signal.throwIfAborted();
    const captionedName = clip.name.replace(/\.mp4$/, ' (legendado).mp4');
    publishClip(stagedSrt,rendered,sidecar,path.join(output,captionedName));
    clip.captionedName = captionedName;
    clip.captionedStamp = fileStamp(path.join(output,captionedName));
    clip.captionRevision = Date.now();
    rememberReview(project);
    return json(res,200,{text,captionedName,captionRevision:clip.captionRevision});
  } catch (error) {
    if (!res.destroyed) return json(res,signal.aborted ? 409 : 502,{error:signal.aborted ? signal.reason.message : error.message});
  } finally {
    subtitleJob = null;
    if (stage) fs.rm(stage,{recursive:true,force:true,maxRetries:5},() => {});
  }
}


const queue = projectQueue(path.join(DATA,'fila-de-videos.json'),projects.read);
let queueTimer, queueStarting = false;

function scheduleQueue() {
  if (queueTimer || (!queue.running && !queue.active)) return;
  queueTimer = setTimeout(async () => {
    queueTimer = null;
    try {
      const active = queue.active;
      if (active) {
        if (job?.record.id === active.projectId) {
          if (!inactivePhases.includes(job.phase)) return;
          const state = job.phase === 'review' || job.phase === 'done' ? 'ready' : job.phase === 'paused' ? 'paused' : job.phase === 'cancelled' ? 'interrupted' : 'error';
          queue.set(active.id,{state,error:state === 'error' ? job.message.slice(0,220) : undefined});
        } else {
          let record;
          try { record = projects.read(active.projectId); } catch {}
          queue.set(active.id,{state:record?.pausedPhase ? 'paused' : record?.proposals ? 'ready' : 'interrupted'});
        }
      }
      const next = queue.next;
      if (!queue.running || !next || queueStarting || server.isBusy()) return;
      queueStarting = true;
      const projectId = randomUUID();
      let accepted = false;
      try {
        queue.set(next.id,{state:'running',projectId,error:undefined,notice:undefined});
        await generateProject(next.request,(status,body) => {
          accepted = status === 202;
          if (accepted) { if (body.notice) queue.set(next.id,{notice:body.notice}); return; }
          const {pause,...fields} = refusal(status,body);
          queue.set(next.id,{...fields,projectId:undefined});
          if (pause) queue.running = false;
        },{...next,projectId});
      } catch(error) {
        if (!accepted) queue.set(next.id,{state:'error',error:'Não foi possível iniciar este vídeo.'});
      } finally { queueStarting = false; }
    } catch(error) {
      queue.running = false;
      console.warn('Fila de vídeos pausada:',error.message);
    } finally {
      if (!queue.active && !queue.next) queue.running = false;
      scheduleQueue();
    }
  },750);
  queueTimer.unref();
}

async function handleQueue(req,res) {
  if (req.method === 'GET') return json(res,200,queue.snapshot());
  if (req.method !== 'POST') return json(res,405,{error:'Operação da fila inválida.'});
  try {
    const body = await parseBody(req);
    if (body.action === 'add') {
      if (!Array.isArray(body.sources) || !body.sources.length || body.sources.length > 50 || !body.options) {
        return json(res,400,{error:'Adicione entre 1 e 50 vídeos por vez.'});
      }
      const entries = body.sources.map(source => {
        if (!source || typeof source.value !== 'string' || source.value.length > 4096) throw new Error('Confira as origens da fila.');
        const {value} = source, opts = body.options;
        const request = {audioFirst:opts.audioFirst === true,simple:opts.simple,signals:opts.signals,quality:opts.quality,profileChoice:opts.profileChoice,minSeconds:opts.minSeconds,maxSeconds:opts.maxSeconds,duration:opts.duration,durationMode:opts.durationMode,count:opts.count,format:opts.format,
          downloadResolution:opts.downloadResolution,reviewBeforeExport:true,burnSubtitles:opts.burnSubtitles === true,whisperX:opts.whisperX,standardCaptions:opts.standardCaptions === true,fixedFrame:opts.fixedFrame === true,
          useYoutubeSession:opts.useYoutubeSession === true,youtubeSessionSource:opts.youtubeSessionSource};
        if (source.kind === 'file') {
          if (!path.isAbsolute(value) || !LOCAL_VIDEO_EXTENSIONS.includes(path.extname(value).slice(1).toLowerCase()) ||
              !fs.lstatSync(value,{throwIfNoEntry:false})?.isFile()) throw new Error('Confira os arquivos de vídeo selecionados.');
          return {title:path.basename(value),localVideo:value,request:{...request,source:'file'}};
        }
        if (source.kind !== 'url') throw new Error('Origem da fila inválida.');
        const {parsed,host,url} = parseVideoLink(value);
        return {title:host+parsed.pathname.slice(0,58),request:{...request,url}};
      });
      queue.add(entries);
    } else if (body.action === 'start' && !queue.next && !queue.active) {
      return json(res,400,{error:'Adicione um vídeo à fila.'});
    } else if (body.action === 'start') queue.running = true;
    else if (body.action === 'pause') queue.running = false;
    else if (body.action === 'remove') queue.remove(body.id);
    else return json(res,400,{error:'Opção de fila desconhecida.'});
    scheduleQueue();
    return json(res,200,queue.snapshot());
  } catch(error) {return json(res,400,{error:error.message});}
}
// Andamento mostrado na tela: porcentagem e tempo restante pelo ritmo deste PC.
function jobView(job) {
  const duration = Number(job.record.meta?.duration);
  // Depois da escolha dos cortes a barra só não pode voltar.
  if (job.phase === 'selected' || job.finishing && job.phase === 'download') return {percent:Math.max(job.percent || 0,job.shownPercent || 0)};
  if (!eta.STAGES.includes(job.phase) || !(duration > 0) || !job.stageStarted) return {};
  const file = RHYTHM(), rates = {};
  for (const stage of eta.STAGES) rates[stage] = eta.rate(file,stage);
  rates.transcribe = eta.rate(file,'transcribe:'+job.speechModel) ?? job.speechGuess;
  const view = eta.estimate({stage:job.phase,fraction:job.fraction,from:job.fractionFrom,elapsed:Date.now()-job.stageStarted,duration,rates});
  if (!view) return {};
  job.shownPercent = Math.max(job.shownPercent || 0,view.percent);
  return {percent:job.shownPercent,left:view.left,late:view.left === null,...(job.phase === 'transcribe' && job.audioTotal > 1 ? {part:job.audioPart,parts:job.audioTotal} : {})};
}

function simpleOptions(value) {
  const pick = (v,list) => list.includes(v) ? v : list[0];
  return {layout:pick(value.layout,['full','split','webcam','wide']),corner:pick(value.corner,['tl','tr','bl','br']),
    captionStyle:pick(value.captionStyle,looks.names),captionLook:looks.normalizeLook(value.captionLook),
    captionPlace:Object.hasOwn(looks.places,value.captionPlace) ? value.captionPlace : null,hook:value.hook !== false,cover:value.cover !== false,
    request:String(value.request || '').replace(/\s+/g,' ').trim().slice(0,300)};
}

// Procura a câmera uma vez por vídeo. Sem certeza, fica o recorte do canto escolhido.
async function placeCamera(record,signal) {
  const options = record.input.simple, media = fullVideo(record);
  if (record.camera !== undefined || record.exportRequested || !media || !['split','webcam'].includes(options?.layout)) return;
  record.camera = null;
  try {
    record.camera = await require('./webcam-find').find({file:media.file,duration:record.sourceDuration,corner:options.corner,ffmpeg:tool('ffmpeg'),signal});
  } catch (error) {
    signal.throwIfAborted();
    console.warn('Câmera não localizada:',error.message);
  }
  if (record.camera) for (const proposal of record.proposals) if (proposal.layout?.webcam) proposal.layout.webcam.source = {...record.camera};
  projects.save(record);
}

function simpleClip(options,title,camera) {
  const caption = {captionStyle:options.captionStyle,...(options.captionLook ? {captionLook:options.captionLook} : {}),
    ...(options.captionPlace ? {captionPos:looks.placeOf(options.captionPlace,options.layout === 'wide')} : {})};
  if (options.layout === 'wide') return {format:'horizontal',...caption};
  const layout = composition.preset(options.layout === 'full' ? 'gameplay' : 'split');
  layout.webcam.source = camera ? {...camera} : {x:options.corner[1] === 'r' ? .75 : 0,y:options.corner[0] === 'b' ? .75 : 0,w:.25,h:.25};
  if (options.layout === 'webcam') { layout.gameplay.visible = false; layout.webcam.box = {x:0,y:0,w:1,h:1}; }
  layout.title.text = options.hook ? String(title || '').slice(0,72) : '';
  if (options.captionStyle === 'pink') layout.captionY = .39;
  return {format:'vertical',...caption,layout};
}

function wrapTitle(text) {
  return text.replace(/(.{1,34})(\s+|$)/g,'$1\n').trim();
}

async function freeBytes(folder) {
  for (;;) {
    try { const disk = await fs.promises.statfs(folder); return disk.bavail*disk.bsize; }
    catch (error) {
      const parent = path.dirname(folder);
      if (error.code !== 'ENOENT' || parent === folder) return NaN;
      folder = parent;
    }
  }
}
async function generateProject(body,respond,item) {
    if (waveformTask) return respond(409,{error:'Aguarde o carregamento da forma de onda.'});
    if (ollamaPull.phase === 'pulling' && ollamaPull.model === embeddingModel) return respond(409,{error:'Aguarde o download do modelo de busca semântica.'});
    if (job && !inactivePhases.includes(job.phase)) return respond(409,{ error:'Já existe um processamento em andamento.' });
    if (job?.downloads || job?.cleaningClips) return respond(409,{error:'Aguarde a conclusão do salvamento ou da limpeza dos cortes.'});
    if (subtitleJob || adjustmentJob || job?.reviewClosing) return respond(409,{error:'Aguarde a operação da revisão terminar.'});
    const localInput = body?.source === 'file';
    const localVideo = localInput ? (item?.localVideo || selectedVideo) : null;
    let downloadUrl, youtubeSession, youtubeSessionSource;
    if (localInput) {
      if (!localVideo || !fs.lstatSync(localVideo, {throwIfNoEntry:false})?.isFile()) return respond(400,{error:'Selecione de novo o arquivo de vídeo no PC.'});
    } else {
      let link;
      try { link = parseVideoLink(body?.url); }
      catch (error) { return respond(400,{error:error.message}); }
      const {parsed,host,url} = link;
      downloadUrl = url;
      if (body.useYoutubeSession === true && YOUTUBE_HOSTS.has(host)) {
        downloadUrl = youtubeVideoUrl(parsed, host);
        if (!downloadUrl) return respond(400,{error:'Cole o link direto do vídeo, Short ou replay para usar a sessão do YouTube.'});
        youtubeSessionSource = body.youtubeSessionSource;
        if (youtubeSessionSource === 'browser' && server.readYoutubeBrowserSession) {
          try { youtubeSession = await server.readYoutubeBrowserSession(); }
          catch (error) { return respond(400,{error:error.message,youtubeLoginRequired:true}); }
        } else {
          if (!importedYoutubeCookies) return respond(400,{error:'Entre no YouTube pelo app ou importe os cookies.',youtubeLoginRequired:true});
          youtubeSession = {cookies:importedYoutubeCookies};
        }
      }
    }
    const videoSpace = checks.spaceError(await freeBytes(VIDEO_ARCHIVE));
    if (videoSpace) return respond(409,{error:videoSpace,code:'space'});
    const appSpace = checks.spaceError(await freeBytes(WORK),true);
    if (appSpace) return respond(409,{error:appSpace,code:'app-space'});
    const requestedDuration = Number(body.duration);
    let contextRange = CONTEXT_DURATIONS[body.durationMode] && Object.hasOwn(CONTEXT_DURATIONS,body.durationMode) ? CONTEXT_DURATIONS[body.durationMode] : null;
    if(!contextRange){
      try { contextRange=checks.limits(body.durationMode,body.minSeconds,body.maxSeconds); }
      catch(error){ return respond(400,{error:error.message}); }
      if(contextRange) contextRange.custom=true;
    }
    const longClip = Boolean(contextRange?.long || (!contextRange && LONG_CLIP_DURATIONS.has(requestedDuration)));
    const duration = contextRange?.free ? 180 : contextRange ? contextRange.max : longClip ? requestedDuration : Math.min(90, Math.max(15, requestedDuration || 45));
    const horizontal = longClip || body.format !== 'vertical';
    const count = body.count === 'max' ? 'max' : Math.min(10,Math.max(1,Math.trunc(Number(body.count)||5)));
    const enhancementSettings=videoEnhancementOptions();
    if (body.standardCaptions === true) enhancementSettings.preciseCaptions = false;
    enhancementSettings.speakerReframe = false;
    enhancementSettings.sceneSnap = false;
    const cloud = cloudCaptionProvider(enhancementSettings.transcriptionModel);
    if (cloud && !cloud.key) return respond(400,{error:cloud.missing});
    const settings = aiSettings();
    if (settings.provider === 'api') {
      if (!globalThis.CORTES_AI_API_KEY) return respond(400,{error:'Salve a chave da API em Configurações → Inteligência antes de gerar os cortes.',code:'ai'});
      if (!settings.apiModel) return respond(400,{error:'Informe o modelo da API na configuração de IA.',code:'ai'});
    }
    let modelPlan;
    if(diag&&settings.provider==='ollama'){
      try{modelPlan=await require('./model-engine.cjs').plan(body.quality?.mode,server,{strong:body.strongAi===true})}
      catch(error){return respond(400,{error:error.message,code:'ai'})}
    }
    const ollama = settings.provider === 'ollama' ? await getOllamaStatus(modelPlan?.model) : null;
    const ai = settings.provider === 'api'
      ? { provider:'api', model:settings.apiModel, apiEndpoint:settings.apiEndpoint }
      : { provider:'ollama', model:ollama.selectedModel, ...(modelPlan?{plannedContext:modelPlan.context}:{} ) };
    const trashOriginal = body.trashOriginal ?? (process.env.CORTES_TRASH_ORIGINAL === '1');
    const input = {audioOnly:true,signals:body.signals,quality:body.quality,profileChoice:body.profileChoice,fixed:body.durationMode==='fixed',url:downloadUrl, localVideo, youtubeSessionSource, duration, count, horizontal, contextRange, ai,
      downloadResolution:body.downloadResolution ?? enhancementSettings.downloadResolution,enhancements: enhancementSettings, memoryProfile:profileName(enhancementSettings.memoryProfile), reviewBeforeExport: body.reviewBeforeExport !== false, burnSubtitles: body.burnSubtitles === true, trashOriginal: !localVideo && trashOriginal === true };
    if (job && !inactivePhases.includes(job.phase)) return respond(409,{ error:'Já existe um processamento em andamento.' });
    if (job?.downloads || job?.cleaningClips) return respond(409,{error:'Aguarde a conclusão do salvamento ou da limpeza dos cortes.'});
    if (subtitleJob || adjustmentJob || job?.reviewClosing) return respond(409,{error:'Aguarde a operação da revisão terminar.'});
    if (ollamaPull.phase === 'pulling' && ollamaPull.model === embeddingModel) return respond(409,{error:'Aguarde o download do modelo de busca semântica.'});
    if(process.env.CORTES_PILOT && settings.provider==='ollama' && ollama.selectedInstalled){
      const inspected=await require('./model-reuse').inspectModel(process.env.OLLAMA_MODELS,ai.model,{full:false});
      if(!inspected.ok)return respond(409,{error:'O modelo está incompleto. Em Configurações → Avançado → Diagnóstico, use Conferir a IA.',code:'ai-check'});
    }
    const needsSetup = settings.provider === 'ollama' && !(ollama.available && ollama.selectedInstalled);
    if (needsSetup && !activeOllamaSetup) {
      const item = require('./qwen-catalog.json').find(model => model.id === ai.model);
      const modelSpace = item && process.env.OLLAMA_MODELS && checks.modelSpaceError(await freeBytes(process.env.OLLAMA_MODELS),item.bytes-require('./model-engine.cjs').downloadedBytes(item,process.env.OLLAMA_MODELS));
      if (modelSpace) return respond(409,{error:modelSpace,code:'ai-space'});
    }
    if (needsSetup && ollamaPull.phase==='pulling' && !activeOllamaSetup)
      return respond(409,{error:'O modelo ainda está sendo baixado. Aguarde a conclusão para gerar cortes.'});
    if (needsSetup && activeOllamaSetup && activeOllamaSetup.model !== ai.model) {
      return respond(409,{error:'Aguarde a configuração do outro modelo de IA terminar.'});
    }
    input.whisperX = typeof body.whisperX === 'boolean' ? body.whisperX : Boolean(whisperXExecutable());
    if (body.audioFirst === true && !longClip && !contextRange?.custom) {
      input.audioFirst = true;
    }
    if (body.simple && !longClip) {
      input.simple = simpleOptions(body.simple);
      input.horizontal = input.simple.layout === 'wide';
      input.ai = {...ai,hook:input.simple.hook,request:input.simple.request};
    }
    const videoJob = {
      phase: needsSetup ? 'ai_setup' : 'starting',
      source: localVideo ? 'file' : 'url',
      message: settings.provider === 'api' ? 'Preparando análise pela API…' : 'Preparando IA local…',
      percent: 0, result: null, child: null, downloads: 0, cleaningClips: false, controller: new AbortController(), updatedAt: Date.now()
    };
    const previous = job;
    if (previous?.result?.originalCleanup === 'pending') await finishProjectReview(previous);
    if (job !== previous) return respond(409,{error:'Já existe outro projeto em andamento.'});
    videoJob.record = {version:1,studioVersion:5,captionTiming:2,id:item?.projectId || randomUUID(),archive:VIDEO_ARCHIVE,input,completed:[],diagnostics:{}};
    try { projects.save(videoJob.record); }
    catch (error) { return respond(500,{error:'Falha ao salvar o projeto. ' + error.message}); }
    job = videoJob;
    if (needsSetup) {
      const setup = activeOllamaSetup?.promise || startOllamaSetup(ai.model);
      setup.then(() => {
        if (!videoJob.controller.signal.aborted) return executeJob(input, videoJob, youtubeSession);
      }).catch(error => {
        if (!videoJob.controller.signal.aborted) {
          videoJob.phase = 'error';
          videoJob.message = error.message || 'Falha ao preparar a IA local.';
        }
      });
    } else {
      executeJob(input, videoJob, youtubeSession);
    }
    return respond(202,{ok:true,notice:modelPlan?.notice});
}

const server = http.createServer(async (req,res) => {
  const localPort=server.address()?.port ?? PORT;
  const origin='http://127.0.0.1:'+localPort;
  const host=req.headers.host;
  if(host && host!==origin.slice(7) && host!=='localhost:'+localPort)
    return json(res,403,{error:'Use o endereço local do aplicativo.'});
  if(req.headers.origin && req.headers.origin!==origin && req.headers.origin!=='http://localhost:'+localPort)
    return json(res,403,{error:'Origem não autorizada.'});
  let url;
  try { url=new URL(req.url,origin); }
  catch { return json(res,400,{error:'Endereço inválido.'}); }
  if (process.env.CORTES_EMBEDDED === '1' && req.method === 'POST' && (!globalThis.CORTES_SESSION_TOKEN || req.headers['x-cortes-token'] !== globalThis.CORTES_SESSION_TOKEN)) {
    return json(res,403,{error:'Sessão local inválida. Reabra o app e tente novamente.'});
  }
  if(process.env.CORTES_LAB==='1' && process.env.CORTES_EMBEDDED==='1' && req.method==='POST' && url.pathname==='/api/lab'){
    try{
      const {action,args}=await parseBody(req,65536);
      if(typeof action!=='string'||!Array.isArray(args))throw Error('Requisição inválida');
      if(action==='uiReady'||action==='uiError'){
        fs.appendFileSync(path.join(DATA,'logs','desktop.log'),new Date().toISOString()+' '+action+' '+Number(args[0]||0)+'\n');
        return json(res,200,{});
      }
      if(process.versions.electron && !['modelPlan','modelManual','speechPlan','report','diagnostics','benchmark'].includes(action))throw Error('Ação indisponível.');
      const value=await require('./lab-bridge.cjs').handle(action,args,server);
      return json(res,200,{value});
    }catch(e){return json(res,400,{error:e.message})}
  }
  if (['GET','HEAD'].includes(req.method) && url.pathname === '/api/review/original') {
    if (!['done','review'].includes(job?.phase) || job.record.id !== url.searchParams.get('id')) return json(res,404,{error:'Original fora da revisão atual.'});
    return streamReviewSource(req,res,job,url.searchParams.get('clip'));
  }
  if (['GET','HEAD'].includes(req.method) && url.pathname === '/api/review/result') {
    const id = url.searchParams.get('id'), name = url.searchParams.get('file') || '', file = lastResult?.id === id && lastResult.base === name ? path.join(resultFolder(name),name+'.mp4') : '';
    if (job?.phase !== 'review' || job.record.id !== id || !file || !fs.existsSync(file)) return json(res,404,{error:'Resultado indisponível.'});
    return streamVideo(req,res,file,fs.statSync(file).size,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','Content-Type':'video/mp4'},job.reviewSource?.streams);
  }
  if(['GET','HEAD'].includes(req.method)&&url.pathname==='/api/review/track'){
    try{
      if(!job || job.record.id!==url.searchParams.get('id'))throw Error();
      const file=studio5.resolve(job.record,url.searchParams.get('asset'));
      return streamVideo(req,res,file,fs.statSync(file).size,{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','Content-Type':studio5.type(file)},job.reviewSource?.streams);
    }catch{return json(res,404,{error:'Mídia de faixa indisponível.'})}
  }
  if (req.method === 'GET' && url.pathname === '/api/review/backdrop') {
    if (!backdrop.available()) return json(res,404,{error:'O recorte de pessoas não foi instalado.'});
    const task = {controller:new AbortController()};
    const runVideo = (exe,args,onLine,env) => run(exe,args,onLine,env,task);
    try { return json(res,200,await backdrop.measure({runVideo,fps:(await backdrop.frameRate({runVideo,ffprobe:tool('ffprobe'),file:job?.record?.video || ''})).fps,folder:os.tmpdir(),threads:processingThreads(processingPreferences())})); }
    catch (error) { return json(res,502,{error:error.message}); }
  }
  if (url.pathname === '/api/review/overlay-image') {
    try {
      if (req.method === 'POST') {
        const {id,data} = await parseBody(req,2_000_000);
        if (job?.phase !== 'review' || job.record.id !== id) return json(res,409,{error:'Abra o projeto em revisão.'});
        const bytes = typeof data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data) && Buffer.from(data,'base64');
        if (!bytes || bytes.subarray(0,4).toString() !== 'RIFF' || bytes.subarray(8,12).toString() !== 'WEBP') {
          return json(res,400,{error:'Escolha uma imagem compatível.'});
        }
        const asset = randomUUID();
        const file = editorAsset(id,asset);
        await fs.promises.mkdir(path.dirname(file),{recursive:true});
        await fs.promises.writeFile(file,bytes,{flag:'wx'});
        return json(res,201,{asset});
      }
      if (req.method === 'GET') {
        const id = url.searchParams.get('id');
        const file = job?.record.id === id && editorAsset(id,url.searchParams.get('asset'));
        if (!file) return json(res,404,{error:'Imagem fora da revisão atual.'});
        const bytes = await fs.promises.readFile(file);
        res.writeHead(200,{'Content-Type':'image/webp','Content-Length':bytes.length,'Cache-Control':'private, max-age=3600'});
        return res.end(bytes);
      }
      return json(res,405,{error:'Operação indisponível.'});
    } catch (error) {
      const missing = error.code === 'ENOENT';
      return json(res,missing ? 404 : 400,{error:missing ? 'Imagem ausente.' : 'Não consegui abrir ou guardar esta imagem.'});
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/review/thumbnail') {
    return await reviewThumbnail(res,job,url.searchParams);
  }
  if (req.method === 'POST' && ['/api/review/adjust','/api/review/cancel','/api/review/finish'].includes(url.pathname)) {
    return handleReviewAdjustment(req,res,url.pathname.split('/').at(-1));
  }
  if (req.method === 'GET' && url.pathname === '/api/subtitles/status') {
    return json(res,200,subtitleJob ? { message:subtitleJob.message, percent:subtitleJob.percent } : {});
  }
  if (req.method === 'POST' && url.pathname.startsWith('/api/subtitles/')) {
    const action = url.pathname.slice('/api/subtitles/'.length);
    if (!subtitleActions.has(action)) return json(res,404,{error:'Opção de legenda desconhecida.'});
    return handleSubtitleReview(req,res,action);
  }
  if (url.pathname === '/api/feedback/semantic') {
    if (req.method === 'GET') {
      const status = await getOllamaStatus(embeddingModel);
      return json(res,200,{available:status.available,installed:status.selectedInstalled,
        pull:ollamaPull.model === embeddingModel ? ollamaPull : null});
    }
    if (req.method === 'POST') {
      if (server.isBusy()) return json(res,409,{error:'Aguarde o processamento atual terminar.'});
      ollamaPull = {phase:'pulling',model:embeddingModel,percent:0,message:'Iniciando o Ollama…'};
      ensureOllamaServer().then(async available => {
        if (!available) throw new Error('Prepare a IA local antes de baixar o modelo de busca semântica.');
        const status = await getOllamaStatus(embeddingModel);
        if (status.selectedInstalled) {
          ollamaPull = {phase:'done',model:embeddingModel,percent:100,message:'Modelo instalado.'};
        } else await pullOllamaModel(embeddingModel);
      }).catch(error => {
        ollamaPull = {phase:'error',model:embeddingModel,percent:0,message:error.message};
      });
      return json(res,202,{ok:true});
    }
  }
  if (url.pathname.startsWith('/api/feedback/train/')) {
    const action = url.pathname.slice('/api/feedback/train/'.length);
    try {
      if (req.method === 'GET' && action === 'status') {
        const profile = profileName(url.searchParams.get('profile'));
        return json(res,200,{profile,model:rankers.summary(profile)});
      }
      if (req.method !== 'POST' || !['start','save'].includes(action)) return json(res,404,{error:'Opção de treino desconhecida.'});
      const body = await parseBody(req);
      if (server.isBusy()) return json(res,409,{error:'Aguarde o processamento atual terminar antes de treinar.'});
      const profile = profileName(body.profile);
      const {groups,snapshot} = trainingData(feedback.entriesForTraining(profile),profile);
      if (action === 'start') {
        if (!groups.length) return json(res,409,{error:'Registre pelo menos um corte aprovado e um descartado do mesmo perfil e formato.'});
        return json(res,200,{profile,snapshot,groups:groups.map(({format,rows}) => ({format,rows}))});
      }
      if (body.snapshot !== snapshot) return json(res,409,{error:'Suas revisões mudaram durante o treino. Execute novamente.'});
      return json(res,200,{model:rankers.save(profile,groups,body.groups,body.backend)});
    } catch(error) {
      return json(res,400,{error:error.message});
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/feedback/stats') {
    try { return json(res,200,feedback.stats()); }
    catch (error) {
      console.warn('Não consegui ler a contagem de exemplos:',error.message);
      return json(res,500,{error:'Não foi possível ler a memória de cortes.'});
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/ai/config') {
    const settings = aiSettings();
    return json(res,200,{ ...settings, apiKeyConfigured: Boolean(globalThis.CORTES_AI_API_KEY) });
  }
  if (req.method === 'POST' && url.pathname === '/api/ai/config') {
    if (job && !inactivePhases.includes(job.phase)) return json(res,409,{error:'Não dá para trocar a IA enquanto há um vídeo sendo processado.'});
    let body; try { body=await parseBody(req); } catch(e) { return json(res,400,{error:e.message}); }
    try { return json(res,200,{ok:true,...saveAISettings(body)}); }
    catch(e) { return json(res,400,{error:e.message || 'Configuração de IA inválida.'}); }
  }
  if (req.method === 'POST' && url.pathname === '/api/clip-publication-text') {
    let body; try { body = await parseBody(req); } catch (error) { return json(res,400,{error:error.message}); }
    const project = job;
    const clip = findReviewClip(project, body?.projectId, body?.name);
    if (!clip) return json(res,409,{error:'Selecione um corte do projeto atual.'});
    const originalTranscript = project.record.segments || [];
    const transcript = ['WhisperX','Large-v3'].includes(clip.captionEngine) && clip.alignedCaptions
      ? matchedSpeech(clip,originalTranscript,clip.alignedCaptions.cues) : originalTranscript;
    const phrases = spokenSentences(clip,transcript).slice(0,32).map(item => item.text);
    const fallbackTitle = phrases.find(phrase => phrase.length <= 74) || '';
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const ollama = await getOllamaStatus();
    // The analysis already wrote a checked text. The model is only asked again on a second request.
    const ready = !clip.publication && ['checked','quote'].includes(clip.grounding) && clip.description ? groundClip(clip,transcript) : null;
    const visual = !ready && phrases.length < 3 && ollama.available && !controller.signal.aborted
      ? await publicationFromFrames(project,clip,ollama,controller) : null;
    let suggestion, fromModel = false;
    if (!ready && !visual && phrases.length && ollama.available && ollama.selectedInstalled && !controller.signal.aborted) {
      const messages = [
        {role:'system',content:'Escreva o texto de publicação de um vídeo curto a partir das falas dele. '+titleGuidance+' Retorne somente JSON {"title":"título","description":"descrição","tags":["assunto"]}.'+(clip.publication ? ' Traga um título diferente de: '+clip.publication.title : '')},
        {role:'user',content:JSON.stringify({frases:phrases})}
      ];
      try {
        const response = await fetch(OLLAMA_URL+'/api/chat',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({model:ollama.selectedModel,messages,stream:false,think:false,format:'json',
            options:{...ollamaPerformanceOptions(),temperature:0,num_predict:256}}),
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
        });
        if (response.ok) {
          const data = await response.json();
          suggestion = parseModelJson(String(data.message?.content || ''));
          fromModel = typeof suggestion?.title === 'string' && typeof suggestion?.description === 'string';
        }
      } catch {}
    }
    if (controller.signal.aborted || res.destroyed) return;
    if (job !== project || findReviewClip(project,body.projectId,clip.name) !== clip) {
      return json(res,409,{error:'O corte já não está na revisão atual.'});
    }
    const {title,description,grounding,frames} = visual || ready || groundClip(clip,transcript,fromModel ? suggestion.title : fallbackTitle,
      fromModel ? suggestion.description : undefined);
    const publication = {title:clip.titleEdited ? clip.title : title,description,grounding,frames,
      tags:fromModel ? clipTags(suggestion.tags) : clip.tags || [],
      fromModel:Boolean(visual || ready) || fromModel && ['quote','checked'].includes(grounding)};
    publication.networks = networks(publication);
    clip.publication = publication;
    rememberReview(project);
    return json(res,200,publication);
  }
  if (req.method === 'POST' && url.pathname === '/api/assistant') {
    if (!job || job.phase !== 'done' || !job.result?.clips?.length) return json(res,409,{error:'Gere os cortes antes de conversar com a IA.'});
    let body; try { body=await parseBody(req); } catch(e) { return json(res,400,{error:e.message}); }
    const message = String(body.message || '').trim();
    const clipIndex = Math.max(0, Math.min(job.result.clips.length - 1, Number(body.clipIndex) || 0));
    if (!message || message.length > 1200) return json(res,400,{error:'Escreva uma pergunta de até 1.200 caracteres.'});
    const clip = job.result.clips[clipIndex];
    const settings = aiSettings();
    const system = `Você é um assistente de edição de cortes curtos. Ajude em português brasileiro com sugestões de título, gancho, legenda, ritmo e ajustes para o corte selecionado. Não afirme que editou o arquivo: você apenas orienta. Contexto do corte: título=${clip.title}; trecho=${clip.start.toFixed(1)}-${clip.end.toFixed(1)}s; motivo=${clip.reason}; fala=${clip.text}.`;
    const history = Array.isArray(body.history) ? body.history.slice(-10).filter(x => ['user','assistant'].includes(x?.role) && typeof x.content === 'string').map(x => ({ role:x.role, content:x.content.slice(0,1200) })) : [];
    const messages = [{ role:'system', content:system }, ...history, { role:'user', content:message }];
    const isApi = settings.provider === 'api';
    if (isApi && (!globalThis.CORTES_AI_API_KEY || !settings.apiModel)) return json(res,400,{error:'Configure a chave e o modelo da API antes de conversar.'});
    if (!isApi && !(await getOllamaStatus()).available) return json(res,503,{error:'Não consegui iniciar o Ollama. Verifique a pasta dos modelos.'});
    const endpoint = isApi ? `${settings.apiEndpoint.replace(/\/+$/, '')}/chat/completions` : `${OLLAMA_URL}/api/chat`;
    const headers = { 'Content-Type':'application/json' };
    if (isApi) headers.Authorization = `Bearer ${globalThis.CORTES_AI_API_KEY}`;
    try {
      const response = await fetch(endpoint, { method:'POST', headers, body:JSON.stringify(isApi ? { model:settings.apiModel, messages, temperature:0.4, max_tokens:700 } : { model:selectedModel(), messages, stream:false, think:false, options:{ ...ollamaPerformanceOptions(), temperature:0.4, num_predict:700 } }), signal:AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error(`A IA respondeu HTTP ${response.status}.`);
      const payload = await response.json();
      const reply = String(isApi ? payload.choices?.[0]?.message?.content || '' : payload.message?.content || '').trim();
      if (!reply) throw new Error('A IA não retornou uma resposta.');
      return json(res,200,{reply});
    } catch(error) { return json(res,502,{error:error.message || 'Não consegui conversar com a IA.'}); }
  }
  if(process.env.CORTES_PILOT && req.method==='POST' && ['/api/ollama/inspect','/api/ollama/repair'].includes(url.pathname)){
    try{
      const {model}=await parseBody(req,200);
      if(!ALLOWED_MODELS.has(model))return json(res,400,{error:'Modelo inválido.'});
      if(server.isBusy()||activeOllamaSetup||ollamaPull.phase==='pulling')return json(res,409,{error:'Aguarde o processamento em curso.'});
      if(url.pathname.endsWith('/inspect'))return json(res,200,await require('./model-reuse').inspectModel(process.env.OLLAMA_MODELS,model));
      startOllamaSetup(model,true).catch(()=>{});
      return json(res,202,{ok:true});
    }catch(e){return json(res,400,{error:e.message})}
  }
  if(req.method==='POST'&&url.pathname==='/api/ollama/transfer'){
    if(!transferControl)return json(res,409,{error:'Nenhum download em andamento.'});
    const {pause}=await parseBody(req,100);
    if(typeof pause!=='boolean'||!transferControl)return json(res,400,{error:'Ação indisponível.'});
    if(pause) transferControl.pause(); else transferControl.resume();
    return json(res,200,{paused:transferControl.paused});
  }
  if (req.method === 'GET' && url.pathname === '/api/ollama/status') {
    const status = await getOllamaStatus();
    return json(res,200,{ ...status, paused:!!transferControl?.paused, modelsDir:process.env.OLLAMA_MODELS, recommendedModel: DEFAULT_OLLAMA_MODEL });
  }
  if (req.method === 'POST' && url.pathname === '/api/ollama/model') {
    if (job && !inactivePhases.includes(job.phase)) return json(res,409,{error:'Não dá para trocar o modelo enquanto há um vídeo sendo processado.'});
    let body; try { body=await parseBody(req); } catch(e) { return json(res,400,{error:e.message}); }
    if (!ALLOWED_MODELS.has(body.model)) return json(res,400,{error:'Escolha um dos modelos disponíveis no app.'});
    if(activeOllamaSetup || ollamaPull.phase==='pulling') return json(res,409,{error:'Aguarde o download terminar.'});
    saveSelectedModel(body.model);
    ollamaSetup={phase:'idle'};
    ollamaPull={phase:'idle'};
    return json(res,200,{ok:true,model:body.model});
  }
  if (req.method === 'POST' && url.pathname === '/api/ollama/auto-setup') {
    let body; try { body=await parseBody(req); } catch(e) { return json(res,400,{error:e.message}); }
    if (!ALLOWED_MODELS.has(body.model)) return json(res,400,{error:'Escolha um dos modelos disponíveis no app.'});
    if (['checking','downloading','verifying','installing','starting','pulling_model'].includes(ollamaSetup.phase)) return json(res,409,{error:'A configuração automática já está em andamento.'});
    if (ollamaPull.phase === 'pulling') return json(res,409,{error:'Já há um modelo sendo baixado.'});
    saveSelectedModel(body.model);
    ollamaSetup = { phase: 'checking', percent: 0, message: 'Iniciando configuração da IA local…' };
    startOllamaSetup(body.model).catch(() => {});
    return json(res,202,{ok:true});
  }
  if (req.method === 'POST' && url.pathname === '/api/ollama/pull') {
    let body; try { body=await parseBody(req); } catch(e) { return json(res,400,{error:e.message}); }
    if (!ALLOWED_MODELS.has(body.model)) return json(res,400,{error:'Modelo não permitido.'});
    if (ollamaPull.phase === 'pulling') return json(res,409,{error:'Já há um modelo sendo baixado.'});
    const ollama = await getOllamaStatus();
    if (!ollama.available) return json(res,400,{error:'O serviço de IA local está indisponível. Tente a configuração automática.'});
    if (ollamaPull.phase === 'pulling' || activeOllamaSetup) return json(res,409,{error:'Já há um modelo sendo preparado.'});
    saveSelectedModel(body.model);
    ollamaSetup={phase:'idle'};
    if(process.env.CORTES_PILOT) startOllamaSetup(body.model).catch(()=>{});
    else pullOllamaModel(body.model);
    return json(res,202,{ok:true});
  }
  if (req.method === 'POST' && url.pathname === '/api/dashboard/preferences') {
    try {
      const body = await parseBody(req,1000);
      if (typeof body.showOllamaUsage !== 'boolean') return json(res,400,{error:'Escolha exibir ou ocultar o Ollama.'});
      writeAtomicJson(dashboardConfig,{showOllamaUsage:body.showOllamaUsage});
      showOllamaUsage = body.showOllamaUsage;
      return json(res,200,{showOllamaUsage});
    } catch(error) {
      return json(res,400,{error:error.message});
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/dashboard/live') {
    // O piloto só mede o processo privado que ele iniciou.
    const ollamaAnalyzing = ['ranking','comparing','adding-cut'].includes(job?.phase) && job.record.input.ai.provider === 'ollama';
    const reading = monitor.sample({includeOllama:showOllamaUsage && ollamaAnalyzing && (!process.env.CORTES_PILOT || !!privateOllama?.pid)});
    return json(res,200,{...reading,showOllamaUsage,ollamaAnalyzing});
  }
  if (req.method === 'GET' && url.pathname === '/api/dashboard/projects') {
    let subtitleCorrections = null;
    try { subtitleCorrections = learnedSubtitles.total(); } catch {}
    try {
      const {projects: recent} = projects.list({metrics:true});
      return json(res,200,{projects:recent,activeId:job?.record.id,subtitleCorrections});
    }
    catch { return json(res,500,{error:'Não foi possível ler o histórico de desempenho.'}); }
  }
  if (url.pathname === '/api/queue') return handleQueue(req,res);
  if (url.pathname === '/api/editor/templates') {
    const templates = require('./templates'), file = path.join(DATA,'modelos-editor.json');
    if (req.method === 'GET') return json(res,200,{items:templates.list(file)});
    try {
      const body = await parseBody(req);
      return json(res,200,{items:body.remove ? templates.remove(file,body.remove) : templates.save(file,body)});
    } catch (error) { return json(res,400,{error:error.message}); }
  }
  if (url.pathname.startsWith('/api/projects/')) return handleProjects(req,res,url.pathname.slice('/api/projects/'.length),url.searchParams);
  if (req.method === 'GET' && url.pathname === '/api/status') {
    const available = ['yt-dlp','ffmpeg'].map(n => ({ name:n, ok: fs.existsSync(path.join(TOOLS, n + '.exe')) })).every(x => x.ok)
      && fs.existsSync(whisperPath());
    if (job?.phase === 'ai_setup') {
      // During model transfer the setup counter stays at zero.
      const stage = ollamaSetup.phase==='pulling_model' ? ollamaPull : ollamaSetup;
      job.message = stage.message || 'Preparando a IA local…';
      job.percent = stage.percent || 0;
    }
    return json(res,200,{ ready: available, lowMemory:lowMemory(), job: job && { id:job.record.id, title:job.record.meta?.title || path.basename(job.record.input.localVideo || ''), staying:job.record.staying === true, exportOnly:job.record.exportOnly, phase:job.phase, canPause:pausablePhases.includes(job.phase), pausedPhase:job.record.pausedPhase, message:job.message, percent:job.percent, ...jobView(job), source:job.source, draft:job.phase === 'review' ? projectDraft(job.record,job.reviewNotice,job.addedClipId) : null, diagnostics:job.record?.diagnostics, youtubeLoginRequired:job.youtubeLoginRequired === true, result:job.result || null } });
  }
  if (req.method === 'POST' && url.pathname === '/api/generate') {
    let body; try { body = await parseBody(req); } catch (error) { return json(res,400,{error:error.message}); }
    queue.running = false;
    if (queueStarting) return json(res,409,{error:'Aguarde a fila iniciar o projeto atual.'});
    return await generateProject(body,(status,result) => json(res,status,result));
  }
  if (req.method === 'POST' && url.pathname === '/api/cancel') {
    queue.running = false;
    const active = job && ![...inactivePhases,'pausing','cancelling','finalizing'].includes(job.phase);
    const setupContinues = active && job.phase === 'ai_setup';
    if (active) {
      job.phase = setupContinues ? 'cancelled' : 'cancelling';
      job.message = setupContinues ? 'Vídeo cancelado. A configuração da IA continua.' : 'Cancelando processamento…';
      job.controller.abort(new Error('Processamento cancelado.'));
      stopVideoProcess(job.child);
    }
    return json(res,200,{ok:true, phase:job?.phase, setupContinues: Boolean(setupContinues)});
  }
  if (req.method === 'POST' && url.pathname === '/api/trash-unsaved-clips') {
    let body; try { body = await parseBody(req); } catch (error) { return json(res,400,{error:error.message}); }
    const project = job;
    if (project?.phase !== 'done' || body?.projectId !== project.result.id) {
      return json(res,409,{error:'Abra a revisão do projeto atual para apagar os cortes.'});
    }
    if (project.downloads || project.cleaningClips || subtitleJob || adjustmentJob || project.reviewClosing) {
      return json(res,409,{error:'Aguarde a conclusão do salvamento ou da limpeza dos cortes.'});
    }
    project.cleaningClips = true;
    const kept = [];
    const discarded = [];
    let removed = 0;
    let failed = 0;
    try {
      for (const clip of project.result.clips) {
        if (clip.saved) { kept.push(clip); continue; }
        try {
          await removeExported(project.record,clip,true);
          project.record.completed = (project.record.completed || []).filter(item => item.name !== clip.name);
          discarded.push({...clip,selected:false});
          removed++;
        } catch {
          failed++;
          kept.push(clip);
        }
      }
      project.result.clips = kept;
    } finally {
      project.cleaningClips = false;
    }
    rememberReview(project);
    rememberCutFeedbackSafely(project.record,discarded);
    return json(res,200,{result:project.result, removed, failed});
  }
  if (req.method === 'POST' && url.pathname === '/api/open-output') {
    const output = job?.result?.output || OUTPUT;
    fs.mkdirSync(output,{recursive:true});
    if (process.platform==='win32') execFile('explorer.exe',[output]);
    else if (process.platform==='darwin') execFile('open',[output]);
    else execFile('xdg-open',[output]);
    return json(res,200,{ok:true});
  }
  const isOutput=url.pathname.startsWith('/exportados/');
  let rel;
  try { rel=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(isOutput ? '/exportados/'.length : 1)); }
  catch { return json(res,400,{error:'Endereço inválido.'}); }
  if (!isOutput && !UI_FILES.has(rel)) return json(res,404,{error:'Não encontrado.'});
  const base=isOutput?(job?.result?.output || (job?.phase==='review' && job.record.completed.length ? path.join(job.record.archive,'cortes') : OUTPUT)):ROOT;
  if (rel.toLowerCase().split(/[\\/]/).some(part => ['youtube-login','youtube-firefox-profile'].includes(part.replace(/[. ]+$/, '')))) return json(res,404,{error:'Não encontrado.'});
  const file=path.resolve(base,rel);
  if (path.basename(file).toLowerCase().replace(/[. ]+$/, '') === YOUTUBE_COOKIE_TEMP || !file.startsWith(base+path.sep)) return json(res,404,{error:'Não encontrado.'});
  const stat = fs.statSync(file,{throwIfNoEntry:false});
  if (!stat?.isFile()) return json(res,404,{error:'Não encontrado.'});
  const extension = path.extname(file).toLowerCase();
  const headers = {'Content-Type':MIME[extension] || 'application/octet-stream','X-Content-Type-Options':'nosniff'};
  if (isOutput && extension === '.mp4' && ['GET','HEAD'].includes(req.method)) {
    return streamVideo(req,res,file,stat.size,headers);
  }
  res.writeHead(200,headers);
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  res.once('close', () => stream.destroy());
  stream.pipe(res);
});

if (process.env.CORTES_EMBEDDED === '1') {
  try { clearStaleYoutubeCookies(); } catch {}
  try { clearResultPreviews(); } catch {}
}

server.listen(PORT,'127.0.0.1',()=>{
  const address=`http://127.0.0.1:${server.address().port}`;
  console.log(`Cortes Automáticos aberto em ${address}`);
  if (!process.env.CORTES_EMBEDDED && process.platform==='win32') execFile('cmd.exe',['/c','start','',address]);
});
server.stopOllama = () => { closingOllama=true; transferControl?.resume(); stopPrivateOllama(); };
server.once('close',()=>{ server.stopOllama(); monitor.close(); });
server.on('error',err=>{ console.error('Não foi possível iniciar o app:',err.message); process.exitCode=1; });
async function publicationFromFrames(project,clip,ollama,controller) {
  const {signal} = controller;
  const file = server.getReviewClipPath(project.result.id,clip.name);
  if (!file) return null;
  const task = {controller,child:null};
  const stop = () => stopVideoProcess(task.child);
  signal.addEventListener('abort',stop,{once:true});
  let folder;
  try {
    const candidates = [...new Set([ollama.selectedModel,DEFAULT_OLLAMA_MODEL])].filter(model => ollama.models.includes(model));
    let model;
    for (const name of candidates) {
      const info = await fetch(OLLAMA_URL+'/api/show',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model:name}),signal:AbortSignal.any([signal,AbortSignal.timeout(2500)])});
      if (info.ok && (await info.json()).capabilities?.includes('vision')) { model = name; break; }
    }
    if (!model) return null;
    const seconds = await transcriptionAudioDuration(file,task);
    const frameTimes = [.17,.40,.59,.79,.91].map(fraction => Number((seconds*fraction).toFixed(3)));
    await fs.promises.mkdir(WORK,{recursive:true});
    folder = await fs.promises.mkdtemp(path.join(WORK,'contexto-'));
    const images = [];
    for (const [index,time] of frameTimes.entries()) {
      const image = path.join(folder,'quadro-'+index+'.jpg');
      await run(tool('ffmpeg'),['-nostdin','-v','error','-y','-ss',String(time),'-i',file,
        '-frames:v','1','-vf','scale=544:-2','-q:v','4',image],null,null,task);
      images.push((await fs.promises.readFile(image)).toString('base64'));
    }
    const response = await fetch(OLLAMA_URL+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,stream:false,think:false,format:frameSchema,
        options:{...ollamaPerformanceOptions(),num_ctx:4608,temperature:0,num_predict:250},
        messages:[{role:'system',content:scenePrompt},{role:'user',content:'Imagens de 0 a 4 em ordem cronológica.',images}]}),
      signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
    if (!response.ok) return null;
    const payload = await response.json();
    return describeScenes(parseModelJson(String(payload.message?.content || '')),frameTimes);
  } catch (error) {
    if (!signal.aborted) console.warn('Contexto visual:',error.message);
    return null;
  } finally {
    signal.removeEventListener('abort',stop);
    if (folder) await fs.promises.rm(folder,{recursive:true,force:true,maxRetries:3}).catch(() => {});
  }
}

function findReviewClip(project, projectId, name) {
  if (project?.phase !== 'done' || project.cleaningClips || project.result.id !== projectId) return null;
  if (typeof name !== 'string' || !name) return null;
  return project.result.clips.find(item => item.name === name || item.captionedName === name) || null;
}
server.getReviewClipPath = (projectId, name) => {
  const project = job;
  const choosingNow = project?.phase === 'review' && project.record.id === projectId;
  const clip = choosingNow ? project.record.completed.find(item => item.name === name) : findReviewClip(project, projectId, name);
  if (!clip) return null;
  const file = path.join(choosingNow ? path.join(project.record.archive,'cortes') : project.result.output, clip.captionedName || clip.name);
  if (!fs.lstatSync(file, { throwIfNoEntry:false })?.isFile()) return null;
  return file;
};
server.beginClipDownload = (projectId, name) => {
  const project = job;
  const clip = findReviewClip(project, projectId, name);
  if (!clip || subtitleJob?.clip === clip || adjustmentJob?.clip === clip || project.reviewClosing) return null;
  project.downloads++;
  return saved => {
    project.downloads--;
    if (saved) {
      clip.saved = true;
      rememberReview(project);
      rememberCutFeedbackSafely(project.record,[clip]);
    }
  };
};
server.setStoragePaths = (settings, persist) => {
  if (job && !inactivePhases.includes(job.phase)) throw new Error('Espere o processamento atual terminar antes de alterar as pastas.');
  if (job?.downloads || job?.cleaningClips) throw new Error('Aguarde a conclusão do salvamento ou da limpeza dos cortes.');
  if (subtitleJob || adjustmentJob || job?.reviewClosing) throw new Error('Aguarde a operação da revisão terminar.');
  const videoDir = path.resolve(String(settings.videosDir || ''));
  const modelsDir = path.resolve(String(settings.aiModelsDir || ''));
  const installDir = path.resolve(String(settings.ollamaInstallDir || ''));
  if (![videoDir, modelsDir, installDir].every(path.isAbsolute)) throw new Error('Os locais escolhidos precisam ser pastas absolutas.');
  const cuts = path.join(videoDir,'cortes');
  const originals = path.join(videoDir,'originais');
  for (const dir of [modelsDir,cuts,originals]) {
    fs.mkdirSync(dir,{recursive:true});
    fs.accessSync(dir,fs.constants.W_OK);
  }
  persist?.();
  VIDEO_ARCHIVE = videoDir;
  OUTPUT = cuts;
  ORIGINALS = originals;
  process.env.CORTES_VIDEOS_DIR = videoDir;
  if(process.env.OLLAMA_MODELS!==modelsDir || process.env.OLLAMA_INSTALL_DIR!==installDir) stopPrivateOllama();
  ollamaPull={phase:'idle'};
  ollamaSetup={phase:'idle'};
  process.env.OLLAMA_MODELS = modelsDir;
  process.env.OLLAMA_INSTALL_DIR = installDir;
  return { videosDir: VIDEO_ARCHIVE, cutsDir: OUTPUT, originalsDir: ORIGINALS };
};
server.hasPendingOriginal = () => job?.result?.originalCleanup === 'pending';
server.finishReview = () => finishProjectReview(job);
server.isUpdatingUnsafe = () => server.isBusy() || queueStarting || Boolean(queue.running && queue.active);
server.isBusy = ({aiStarting = true} = {}) => Boolean((aiStarting && startingOllama) || resultTask || waveformTask || adjustmentJob || job?.reviewClosing || subtitleJob || job?.downloads || job?.cleaningClips || (job && !inactivePhases.includes(job.phase)) || ollamaPull.phase === 'pulling' || ['checking', 'downloading', 'verifying', 'installing', 'starting', 'pulling_model'].includes(ollamaSetup.phase));
server.youtubeSessionStatus = () => ({imported:Boolean(importedYoutubeCookies)});
server.importYoutubeSession = async file => {
  importedYoutubeCookies = await readYoutubeCookies(file);
  return server.youtubeSessionStatus();
};
server.forgetYoutubeSession = () => {
  importedYoutubeCookies = null;
  return server.youtubeSessionStatus();
};
server.speechPlan = speechPlan;
server.report = reportAction;
server.speechFile = async () => captionModels.get(await speechModel(videoEnhancementOptions())).file;
server.probeWhisperVulkan = probeWhisperVulkan;
server.localVideoExtensions = LOCAL_VIDEO_EXTENSIONS;
server.saveNarration=(id,bytes)=>studio5.narrate(job,id,bytes,path.join(EDITOR_ASSETS,String(job?.record.id)),run,tool,()=>job,record=>projects.save(record));
server.chooseTrack=(id,file)=>studio5.register(job,id,file,run,tool,()=>job,record=>projects.save(record));
server.selectLocalVideo = file => {
  if (!path.isAbsolute(file) || !LOCAL_VIDEO_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase()) || !fs.lstatSync(file, {throwIfNoEntry:false})?.isFile()) {
    throw new Error('Escolha um arquivo de vídeo válido do PC.');
  }
  selectedVideo = file;
  return {name:path.basename(file)};
};
if(diag){
  UI_FILES.add('diag-ui.js'); UI_FILES.add('diag-ui.css'); UI_FILES.add('engine-client.js');
  server.labModel=selectedModel;
  server.labSelect=saveSelectedModel;
  server.labOllama=async()=>await connectOllama()?OLLAMA_URL:null;
}
module.exports = server;
