'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {writeAtomicJson}=require('./project-store');
const hwExe=require('./engine-path').program('hardware.exe');
const tools=process.env.CORTES_TOOLS_DIR||path.join(__dirname,'tools');
const bin=(...parts)=>path.join(tools,...parts);
const cpu=bin('whisper','Release','whisper-cli.exe');
const vk=bin('whisper-vulkan','1.9.5','whisper-cli.exe');
const ff=bin('ffmpeg.exe');
const encoders={AMD:'amf',NVIDIA:'nvenc',Intel:'qsv'};
const limit=(n,a,b)=>Math.min(b,Math.max(a,n));
const state={phase:'idle',tests:[],active:'',percent:0};
let controller,detecting,hw,server;
function policy(h,tests=[]){
 const gpu=h.gpus.some(g=>Object.hasOwn(encoders,g.vendor));
 const best=tests.filter(t=>t.encoder&&t.status==='ok').sort((a,b)=>a.ms-b.ms)[0];
 const whisper=tests.find(t=>t.name==='Whisper · Vulkan');
 return {gpu:whisper&&whisper.status!=='skipped'?whisper.status==='ok':gpu||!!h.partial,encoder:best?.encoder||'auto',
 threads:limit(Math.min(h.cores||4,(h.threads||4)-1),1,16),
 batch:h.ramGB<12?1:h.ramGB<24?2:4,
 amd:h.gpus.some(g=>g.vendor==='AMD')&&!h.gpus.some(g=>g.vendor==='NVIDIA')};
}
let measuredAt=0;
// A failed refresh must not erase a GPU that was already found.
const fallback=(previous,gpus=[])=>previous&&!previous.partial?previous:{cpu:os.cpus()[0]?.model,threads:os.availableParallelism(),ramGB:Math.round(os.totalmem()/2**30),gpus,partial:true};
// Segunda chance pelo Windows, quando o leitor de hardware não abre (antivírus, por exemplo).
function cards(text){
 try{
  const makers={'1002':'AMD','10DE':'NVIDIA','8086':'Intel'};
  return [].concat(JSON.parse(text)).flatMap(({name,id,bytes})=>{
   const vendor=makers[/VEN_([0-9A-F]{4})/i.exec(id||'')?.[1]?.toUpperCase()];
   if(!vendor||!name)return [];
   const vramGB=Number(bytes)/2**30||0;
   return [{name,vendor,vramGB,freeGB:Math.max(0,vramGB-1.5)}];
  });
 }catch{return []}
}
async function windowsCards(){
 if(process.platform!=='win32')return [];
 const shell=path.join(process.env.SystemRoot||'C:/Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const query="Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Select-Object @{n='name';e={$_.DriverDesc}},@{n='id';e={$_.MatchingDeviceId}},@{n='bytes';e={$_.'HardwareInformation.qwMemorySize'}} | ConvertTo-Json -Compress";
 return exec(shell,['-NoProfile','-NonInteractive','-Command',query],{windowsHide:true,timeout:8000}).then(({stdout})=>cards(stdout),()=>[]);
}
function detect(refresh=false){
 if(refresh && measuredAt && Date.now()-measuredAt>=10000){detecting=null;measuredAt=0}
 // Uma leitura que falhou não vale para sempre.
 if(hw?.partial && Date.now()-measuredAt>=60000)detecting=null;
 const previous=hw;
 if(!detecting)detecting=exec(hwExe,[],{windowsHide:true,timeout:15000}).then(({stdout})=>{
  const found=JSON.parse(stdout.trim().replace(/^\uFEFF/,''));
  if(!Array.isArray(found.gpus))throw Error('GPU');
  return hw=found;
 }).catch(async error=>{
  require('./support-log').log('hardware',error);
  return hw=fallback(previous,previous&&!previous.partial?[]:await windowsCards());
 }).finally(()=>{measuredAt=Date.now();state.hardware=hw});
 return detecting;
}
function plan(){return hw?policy(hw,state.tests):{gpu:true,encoder:'auto',batch:1}}
function stamp(file){const s=file&&fs.statSync(file,{throwIfNoEntry:false});return s?[s.size,s.mtimeMs]:null}
function fingerprint(h,files,model){
 return createHash('sha256').update(JSON.stringify([7,h.cpu,h.threads,h.cores,h.ramGB,h.gpus.map(({freeGB,...g})=>g),files.map(stamp),model])).digest('hex');
}
async function bench(force,signal){
 const h=await detect(force);
 state.hardware=h;
 const data=process.env.CORTES_APP_DATA;
 const cache=path.join(data,'diagnostico.json');
 // Testar com um modelo que não cabe na placa fazia o app desistir dela e usar só o processador.
 const speechFile=await server.speechFile();
 const voice=[path.join(data,'caption-models'),process.env.CORTES_LEGACY_CAPTIONS].filter(Boolean)
 .map(p=>path.join(p,speechFile)).find(fs.existsSync);
 const model=server.labModel();
 const models=process.env.OLLAMA_MODELS;
 const manifest=/^[\w.-]+:[\w.-]+$/.test(model)?path.join(models,'manifests','registry.ollama.ai','library',...model.split(':')):null;
 const candidates=require('./qwen-catalog.json').filter(c=>!c.manualOnly&&require('./model-engine.cjs').installed(c));
 const key=fingerprint(h,[process.env.CORTES_REUSE_EXE,ff,cpu,vk,path.join(path.dirname(vk),'ggml-vulkan.dll'),voice,manifest,...candidates.map(c=>path.join(models,'manifests','registry.ollama.ai','library',...c.id.split(':'))),path.join(process.env.OLLAMA_INSTALL_DIR,'ollama.exe')],model);
 if(!force&&!h.partial){
  try{const old=JSON.parse(fs.readFileSync(cache,'utf8'));if(old.key===key&&old.phase==='done'&&Array.isArray(old.tests)&&Date.now()-Date.parse(old.updatedAt)<30*86400000){
   Object.assign(state,old,{hardware:h});return;
  }}catch{}
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-diag-'));
 const wav=path.join(dir,'fala.wav'),video=path.join(dir,'teste.mp4');
 const run=(file,args,timeout=20000,extra={})=>exec(file,args,{windowsHide:true,signal,timeout,maxBuffer:2097152,...extra});
 const jobs=[];
 function test(name,fn,encoder){jobs.push(async()=>{
  state.step=name;
  const start=performance.now();
  const item={name,encoder,status:'ok'};
  try{const value=await fn();Object.assign(item,typeof value==='string'?{detail:value}:value)}
  catch(e){signal.throwIfAborted();item.status='failed';item.detail=e.killed?'Tempo limite excedido':e.code==='ENOENT'?'Motor ausente':'Não foi possível executar o teste';}
  if(item.status!=='skipped')item.ms=Math.round(performance.now()-start);
  state.tests.push(item);
  state.percent=Math.round(state.tests.length/jobs.length*100);
 })}
 const skip=detail=>({status:'skipped',detail});
 test('CPU · H.264',async()=>{
  await run(ff,['-v','error','-f','lavfi','-i','testsrc2=size=1920x1080:rate=30','-frames:v','30','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p',video]);
  return '30 quadros em 1080p';
 });
 for(const encoder of new Set(h.gpus.map(g=>encoders[g.vendor]).filter(Boolean))){
  test('GPU · '+encoder.toUpperCase(),async()=>{
   await run(ff,['-v','error','-f','lavfi','-i','testsrc2=size=1920x1080:rate=30','-frames:v','30','-c:v','h264_'+encoder,'-pix_fmt','nv12','-f','null','-']);
   return '30 quadros em 1080p';
  },encoder);
 }
 test('Decodificação · D3D11VA',async()=>{
  await run(ff,['-v','error','-hwaccel','d3d11va','-hwaccel_output_format','d3d11','-i',video,'-vf','hwdownload,format=nv12','-f','null','-']);
  return 'H.264 · 1080p';
 });
 test('Áudio · PCM 16 kHz',async()=>{
  const source=path.join(dir,'voz.wav');
  await run(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',
   'Add-Type -AssemblyName System.Speech; $v=New-Object System.Speech.Synthesis.SpeechSynthesizer; $v.SetOutputToWaveFile($env:LAB_WAVE); $v.Speak("Teste de processamento de áudio e vídeo. Um dois três."); $v.Dispose()'],15000,{env:{...process.env,LAB_WAVE:source}});
  await run(ff,['-v','error','-i',source,'-ar','16000','-ac','1',wav]);
  return 'Amostra de voz sintetizada no computador';
 });
 for(const [title,exe] of [['Vulkan',vk],['CPU',cpu]]){
  test('Whisper · '+title,async()=>{
   if(!voice)return skip('O teste será feito após baixar o modelo de transcrição.');
   if(!fs.existsSync(wav))return skip('Sem voz de teste');
   if(title==='Vulkan'&&!h.gpus.length&&!h.partial)return skip('GPU ausente');
   const {stderr,stdout}=await run(exe,['-m',voice,'-f',wav,'-t',String(policy(h).threads),'-l','pt','-oj','-of',path.join(dir,title),...(title==='CPU'?['--no-gpu']:[])],150000);
   const log=stderr+stdout;
   if(title==='Vulkan'&&!/using Vulkan\d* backend/i.test(log))return {status:'failed',detail:'A GPU não confirmou a execução'};
   const out=JSON.parse(fs.readFileSync(path.join(dir,title+'.json'),'utf8'));
   if(!out.transcription?.length)throw Error('sem saída');
   return (speechFile.includes('turbo')?'Turbo Q8':'Large-v3')+' · inclui carregamento do modelo';
  });
 }
 for(const candidate of new Set([model,...candidates.map(c=>c.id)]))test('IA local · '+candidate,async()=>{
  const model=candidate;
  if(!stamp(path.join(models,'manifests','registry.ollama.ai','library',...model.split(':'))))return skip('Modelo ainda não disponível na biblioteca do laboratório');
  const url=await server.labOllama();
  if(!url)return skip('Ollama indisponível');
  const req=async(endpoint,body)=>{
   const r=await fetch(url+'/api/'+endpoint,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(90000)]),
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
   if(!r.ok)throw Error('HTTP');return r.json();
  };
  const info=(await req('tags')).models.find(m=>m.name===model);
  if(!info||info.size>os.freemem()*.65+Math.max(0,...h.gpus.map(g=>g.vramGB||0))*2**30*.75)return skip('Memória livre insuficiente para o teste');
  const engine=require('./model-engine.cjs');
  const item=require('./qwen-catalog.json').find(c=>c.id===model);
  if(!item||!engine.installed(item)||!engine.compatible((await req('version')).version,item.requires))return skip('Instalação ou versão do motor incompatível');
  const result=await require('./semantic-bench.cjs').benchmark(url,model,8192,signal);
  result.runtime=(await req('version')).version;
  engine.savePerf(h,result);
  const loaded=(await req('ps')).models.find(m=>m.name===model);
  const speed=result.correct+'/'+result.cases+' cortes exatos · '+result.promptRate+' tokens/s de entrada · '+result.rate+' tokens/s de geração';
  return speed+' · '+(loaded?.size_vram>0?(loaded.size_vram/2**30).toFixed(2)+' GiB na GPU':loaded?'CPU':'GPU não confirmada');
 });
 try{
  for(const job of jobs){signal.throwIfAborted();await job()}
  const p=plan();
  Object.assign(state,{key,updatedAt:new Date().toISOString(),phase:'done',recommendation:
   'Whisper '+(p.gpu?'Vulkan':'CPU')+' · '+p.threads+' threads · lote de até '+p.batch+' · vídeo '+(p.encoder==='auto'?'automático':p.encoder.toUpperCase())+
   (h.partial?' · Detecção parcial':'')});
  if(!h.partial)writeAtomicJson(cache,state);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
function start(s,force=false){
 server=s;
 if(state.phase==='running')return state;
 if(s.isBusy())throw Error('Aguarde a conclusão do processamento.');
 controller=new AbortController();
 if(force){detecting=null;state.active='';}
 Object.assign(state,{phase:'running',percent:0,tests:[],step:'Identificando o hardware',recommendation:''});
 bench(force,controller.signal).catch(e=>{state.phase='error';state.step=controller.signal.aborted?'Teste interrompido para liberar recursos. Refaça quando quiser.':'Falha no diagnóstico';});
 return state;
}
function interrupt(){if(state.phase==='running')controller.abort()}
function watch(s){
 let previous;
 let speechFile='ggml-large-v3.bin';
 function signature(){
  s.speechFile?.().then(file=>{speechFile=file}).catch(()=>{});
  const model=s.labModel();
  const file=path.join(process.env.CORTES_APP_DATA,'caption-models',speechFile);
  const manifest=path.join(process.env.OLLAMA_MODELS,'manifests','registry.ollama.ai','library',...model.split(':'));
  return JSON.stringify([model,stamp(file),stamp(manifest)]);
 }
 previous=signature();
 const timer=setInterval(()=>{
  if(s.isBusy()||state.phase==='running')return;
  const now=signature();
  if(now!==previous||state.phase==='error'&&controller?.signal.aborted){
   previous=now;start(s);
  }
 },15000);
 timer.unref();
 return ()=>clearInterval(timer);
}
function report(){
 const prefs=JSON.parse(process.env.CORTES_AI_PERFORMANCE||'{}');
 const settings=JSON.parse(process.env.CORTES_VIDEO_ENHANCEMENTS||'{}');
 return {...state,active:state.active||('Whisper · '+(settings.whisperVulkan&&plan().gpu?'GPU prioritária':'CPU')+' · Ollama '+(prefs.gpuMode==='cpu'?'CPU':plan().amd?'Vulkan preferencial':'automático'))};
}
module.exports={fallback,cards,watch,start,report,interrupt,plan,detect,policy,fingerprint,active:label=>{state.active=label}};
