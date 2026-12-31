'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');
const {writeAtomicJson}=require('./project-store');
const catalog=require('./qwen-catalog.json');
const base='qwen3.5:9b';
const file=()=>path.join(process.env.CORTES_APP_DATA,'model-plan.json');
const read=()=>{try{return JSON.parse(fs.readFileSync(file(),'utf8'))}catch{return {}}};
function manual(value){
 if(typeof value!=='boolean')throw Error('Seleção manual inválida');
 writeAtomicJson(file(),{...read(),manual:value});return value;
}
function compatible(version,required){
 if(!/^\d+\.\d+\.\d+/.test(version))return false;
 const nums=version.split('.').map(n=>parseInt(n,10));
 for(const [i,n] of required.split('.').entries())if(nums[i]!==Number(n))return nums[i]>Number(n);
 return true;
}
function installed(item){
 try{
 const root=process.env.OLLAMA_MODELS;
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifests','registry.ollama.ai','library',...item.id.split(':')),'utf8'));
 return manifest.layers.some(l=>l.digest===item.digest)&&manifest.layers.every(l=>/^sha256:[a-f0-9]{64}$/.test(l.digest)&&fs.statSync(path.join(root,'blobs',l.digest.replace(':','-'))).size===l.size);
 }catch{return false}
}
function stamp(hw){return JSON.stringify(["editorial-v2",hw.cpu,hw.ramGB,hw.gpus.map(g=>[g.name,g.driver,g.pci])])}
function savePerf(hw,perf){
 const state=read(),item=catalog.find(c=>c.id===perf.model);
 if(!item||!installed(item))return;
 state.results={...state.results,[item.id]:{...perf,stamp:stamp(hw),digest:item.digest}};
 writeAtomicJson(file(),state);
}
function run(input){
 return new Promise((resolve,reject)=>{
 const child=execFile(require('./engine-path').program('selector.exe'),[],{windowsHide:true,timeout:10000},(err,stdout)=>{
  if(err)return reject(Error('Modelo incompatível com o motor instalado. Verifique a versão do Ollama.'));
  try{resolve(JSON.parse(stdout))}catch(e){reject(e)}
 });
 child.stdin.on('error',reject);child.stdin.end(JSON.stringify(input));
 });
}
function availableVRAM(gpu){
 const total=Number.isFinite(gpu.vramGB)?Math.max(0,gpu.vramGB):null;
 if(!Number.isFinite(gpu.freeGB))return (total??0)*.7;
 return Math.max(0,Math.min(gpu.freeGB,total??Infinity));
}
const GB=2**30;
function memoryNeed(item){const weights=item.bytes/GB;return weights+.65+.55*Math.sqrt(weights/6)}
// Uses the PC's total memory, so the pair stays the same whatever is open.
function choosePair(hw,list,cpuOnly){
 const vram=cpuOnly?0:Math.max(0,...(hw.gpus||[]).map(g=>g.vramGB||0));
 const budget=(vram>1?vram*.92:0)+(hw.ramGB||0)*.6;
 const first=(...ids)=>{
  const found=ids.map(id=>list.find(c=>c.id===id)).filter(Boolean);
  return found.find(c=>memoryNeed(c)<=budget)||found.at(-1);
 };
 const light=list.find(c=>c.id==='qwen3.5:4b'),full=list.find(c=>c.id===base);
 // Fora da placa de vídeo, a completa escreve até 8 vezes mais devagar e, na régua de cortes, não escolhe melhor.
 // A reserva de 1,5 GB é o que Windows e navegador costumam ocupar.
 const fits=full&&vram-1.5>=memoryNeed(full);
 const quick=light&&!fits&&(light.installed||!full?.installed);
 return light||full?{normal:quick?light:first(base,'qwen3.5:4b'),
  maximum:first('qwen4:35b-a3b-q4_K_M','qwen3.5:35b-a3b','qwen3.5:9b-q8_0',base,'qwen3.5:4b')}:null;
}
// Ollama reserves the whole file while downloading, so a partial already took its space.
function downloadedBytes(item,root){
 const blob=path.join(root,'blobs',item.digest.replace(':','-'));
 for(const file of [blob,blob+'-partial']){try{return Math.min(item.bytes,fs.statSync(file).size)}catch{}}
 return 0;
}
// Free memory is only an estimate, so it picks a lighter model but never stops the person.
async function lighter(wanted,list,ask){
 const smaller=list.filter(c=>c.id!==wanted.id&&c.bytes<wanted.bytes&&(c.installed||c.id==='qwen3.5:4b'))
  .sort((a,b)=>Number(b.installed)-Number(a.installed)||b.bytes-a.bytes);
 for(const item of smaller){
  const plan=await ask(item.id);
  if(!plan.limited)return {...plan,notice:'Pouca memória livre agora. Este vídeo usa uma IA mais leve. Feche outros programas para usar a completa.'};
 }
 const last=[wanted,...smaller].filter(c=>c.installed).sort((a,b)=>a.bytes-b.bytes)[0]||smaller.at(-1)||wanted;
 return {...await ask(last.id),limited:false,notice:'Pouca memória livre agora. A análise pode demorar. Feche outros programas para ir mais rápido.'};
}
const heavy='Pouca memória livre agora. A IA mais forte pode deixar o PC lento, demorar muito ou parar no meio.';
// The person may insist on the complete model. It runs, with a warning.
async function underPressure(result,{strong,manual,wanted,list,ask}){
 if(!result.limited)return result;
 if(strong||manual)return {...result,limited:manual,notice:heavy,...(manual?{}:{memory:'strong'})};
 const light=await lighter(wanted,list,ask);
 return light.model===wanted.id?light:{...light,memory:'light'};
}
// 0.7.0 starts everyone on the automatic pair once. A later manual choice stays.
const automatic=state=>state.pair===1?state:{...state,manual:false,pair:1};
async function plan(mode,server,{strong=false}={}){
 const diag=require('./diagnostics.cjs');
 const hw=await diag.detect(true);
 const url=await server.labOllama().catch(()=>null);
 const version=url?await fetch(url+'/api/version',{redirect:'error',signal:AbortSignal.timeout(3000)}).then(r=>r.json()).then(x=>x.version).catch(()=>null):null;
 const stored=read(),state=automatic(stored);
 if(state!==stored)writeAtomicJson(file(),state);
 const prefs=JSON.parse(process.env.CORTES_AI_PERFORMANCE||'{}');
 const list=catalog.filter(c=>!version||compatible(version,c.requires)).map(c=>{
  const perf=state.results?.[c.id];
  return {...c,installed:installed(c),perf:perf?.stamp===stamp(hw)&&perf.digest===c.digest&&(!perf.runtime||perf.runtime===version)?perf:null};
 });
 const current=server.labModel();
 const pair=choosePair(hw,list,prefs.gpuMode==='cpu');
 if(!pair)throw Error('O Ollama deste PC é antigo para as IAs do app. Atualize o Ollama e tente de novo.');
 const wanted=mode==='maximum'?pair.maximum:pair.normal;
 const choice=state.manual?current:wanted.id;
 const gpu=prefs.gpuMode==='cpu'?null:hw.gpus.slice().sort((a,b)=>availableVRAM(b)-availableVRAM(a))[0];
 const backend=gpu?.vendor==='NVIDIA'?'CUDA automático':gpu?.vendor==='AMD'?'Vulkan preferencial':'Ollama automático';
 const ask=manual=>run({mode,copyMBs:hw.copyMBs,cpuMops:hw.cpuMops,manual,catalog:list,ram:os.freemem()/2**30,vram:gpu?availableVRAM(gpu):0,backend,cpuOnly:prefs.gpuMode==='cpu',context:prefs.profile==='custom'?prefs.contextTokens:null});
 let result=await ask(choice);
 result=await underPressure(result,{strong,manual:Boolean(state.manual),wanted,list,ask});
 result.manual=Boolean(state.manual);
 if(!state.manual&&!result.limited)result.reason=result.notice||'Escolhida pelo tamanho que cabe na memória deste PC.';
 const brief=({id,bytes,installed})=>({id,bytes,installed});
 result.pair={normal:brief(pair.normal),maximum:brief(pair.maximum)};
 result.hardware=hw.ramGB+' GB de memória'+(gpu?.name?' e '+gpu.name:'');
 result.catalog=list.map(({id,quant,bytes,manualOnly})=>({id,quant,bytes,manualOnly}));
 if(!version)result.reason+=' Validação local pendente até instalar o Ollama.';
 if(gpu&&gpu.freeGB==null)result.reason+=' VRAM livre não disponível. Foi aplicada uma reserva conservadora.';
 if(!result.limited&&result.model!==current&&!state.manual&&!server.isBusy())server.labSelect(result.model);
 return result;
}
const isManual=()=>read().manual===true;
module.exports={lighter,underPressure,isManual,downloadedBytes,choosePair,automatic,availableVRAM,resolve:(segments,items)=>run({segments:segments.map(s=>[s.start,s.end,s.text]),items}),plan,manual,savePerf,installed,compatible};
