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
async function plan(mode,server){
 const diag=require('./diagnostics.cjs');
 const hw=await diag.detect(true);
 const url=await server.labOllama().catch(()=>null);
 const version=url?await fetch(url+'/api/version',{redirect:'error',signal:AbortSignal.timeout(3000)}).then(r=>r.json()).then(x=>x.version).catch(()=>null):null;
 const state=read();
 // Someone updating from 0.5.0 keeps the model already in use.
 if(typeof state.manual!=='boolean'&&server.labKeepModel){state.manual=server.labKeepModel(installed);writeAtomicJson(file(),{...read(),manual:state.manual})}
 const prefs=JSON.parse(process.env.CORTES_AI_PERFORMANCE||'{}');
 const list=catalog.filter(c=>version?compatible(version,c.requires):c.id===base).map(c=>{
  const perf=state.results?.[c.id];
  return {...c,installed:installed(c),perf:perf?.stamp===stamp(hw)&&perf.digest===c.digest&&(!perf.runtime||perf.runtime===version)?perf:null};
 });
 const current=server.labModel();
 const choice=state.manual?current:null;
 const gpu=prefs.gpuMode==='cpu'?null:hw.gpus.slice().sort((a,b)=>availableVRAM(b)-availableVRAM(a))[0];
 const backend=gpu?.vendor==='NVIDIA'?'CUDA automático':gpu?.vendor==='AMD'?'Vulkan preferencial':'Ollama automático';
 const result=await run({mode,copyMBs:hw.copyMBs,cpuMops:hw.cpuMops,manual:choice,catalog:list,ram:os.freemem()/2**30,vram:gpu?availableVRAM(gpu):0,backend,cpuOnly:prefs.gpuMode==='cpu',context:prefs.profile==='custom'?prefs.contextTokens:null});
 result.manual=Boolean(state.manual);
 result.catalog=list.map(({id,quant,bytes,manualOnly})=>({id,quant,bytes,manualOnly}));
 if(!version)result.reason+=' Validação local pendente até instalar o Ollama.';
 if(gpu&&gpu.freeGB==null)result.reason+=' VRAM livre não disponível. Foi aplicada uma reserva conservadora.';
 if(!result.limited&&result.model!==current&&!state.manual&&!server.isBusy())server.labSelect(result.model);
 return result;
}
const isManual=()=>read().manual===true;
module.exports={isManual,availableVRAM,resolve:(segments,items)=>run({segments:segments.map(s=>[s.start,s.end,s.text]),items}),plan,manual,savePerf,installed,compatible};
