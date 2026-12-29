'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const valid=v=>v && typeof v.backend==='string' && Array.isArray(v.cues) &&
 v.cues.length>0 && v.cues.every((c,i,a)=>typeof c.text==='string' && Number.isFinite(c.start)&&
 Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&(!i||a[i-1].start<=c.start));
function program(){
 const local=path.join(__dirname,'speech.exe');
 return fs.existsSync(local)?local:path.join(__dirname,'desktop/target/release/speech.exe');
}
function native(request,signal){
 signal.throwIfAborted();
 const exe=program();
 return new Promise((resolve,reject)=>{
  const input=JSON.stringify(request);
  const child=execFile(exe,[],{windowsHide:true,signal,timeout:180000,maxBuffer:(['stitch','clean'].includes(request.action)?64:12)*1024*1024},(err,out)=>{
   if(err)return reject(err);
   try{resolve(JSON.parse(out))}catch(e){reject(e)}
  });
  child.stdin.on('error',reject);
  child.stdin.end(input);
 });
}
// Threads change speed, not text, and vary when hardware detection fails.
const keyOptions=({modelId,language,splitWords,vulkan,profile,gpu})=>[modelId,language,splitWords,vulkan,profile,gpu];
async function slice(file,ids,signal){
 const result=await native({action:'slice',file,ids},signal);
 if(result.count!==ids.length)throw Error('Blocos incompletos');
}
async function recognize(dir,file,dependencies,options,signal,compute){
 let id,hit,duration,plan;
 signal.throwIfAborted();
 try{
  const stamp=dependencies.map(p=>{const s=fs.statSync(p,{bigint:true});return [p,String(s.size),String(s.mtimeNs),String(s.ctimeNs)]});
  ({id,hit,duration,plan}=await native({action:'lookup',dir,file,prefix:JSON.stringify([1,stamp,options])},signal));
 }catch{signal.throwIfAborted()}
 signal.throwIfAborted();
 if(valid(hit))return {...hit,cacheHit:true};
 const fresh=await compute(duration,plan);
 signal.throwIfAborted();
 if(id&&valid(fresh)){
  try{
   await native({action:'save',dir,id,entry:fresh},signal);
  }catch{signal.throwIfAborted()}
 }
 return fresh;
}
const transcriptions=(paths,signal)=>native({action:'transcriptions',paths},signal);
const stitch=(batches,duration,chunked,splitWords,signal)=>native({action:'stitch',batches,duration,chunked,splitWords},signal);
// With direct reads the model loads in seconds and would only take the GPU from Whisper.
function canOverlap(input,prefs,duration,gpu,free,pressure,direct){
 return !direct && input.ai?.provider==='ollama' && input.ai.model==='qwen3.5:9b' &&
   input.quality?.mode!=='maximum' && Number(input.count)===1 && duration>0 && duration<=90 &&
   prefs.gpuMode!=='manual' && prefs.gpuMode!=='cpu' && prefs.adaptiveContext!==false &&
   gpu && !pressure && free>14*1024**3;
}
// run() keeps task.child, so cancelling a job also ends Whisper, a child of speech.exe.
async function whisper(mode,base,request,run,task,onEvent){
 const input=base+'-pedido.json',result=base+'-resultado.json';
 let failed,done=false;
 try{
  fs.writeFileSync(input,JSON.stringify({...request,result}));
  await run(program(),[mode,input],line=>{
   if(line[0]!=='{')return;
   const event=JSON.parse(line);
   if(event.event==='failed')failed=event.message;
   else if(event.event==='done')done=true;
   else onEvent(event);
  },null,task);
  if(failed)throw Object.assign(Error(failed),{whisper:true});
  if(!done)throw Error('Transcrição nativa incompleta');
  return JSON.parse(fs.readFileSync(result,'utf8'));
 }finally{for(const file of [input,result])fs.rmSync(file,{force:true})}
}
async function transcribe(request,run,task,onEvent){
 const value=await whisper('--transcribe',path.join(path.dirname(request.audio),'transcricao-rust'),request,run,task,onEvent);
 if(!Array.isArray(value.cues)||typeof value.backend!=='string')throw Error('Transcrição nativa inválida');
 return value;
}
// Returns the timed words of each clip, in the order of request.clips.
async function align(request,run,task,onEvent){
 const {clips}=await whisper('--align',path.join(request.dir,'alinhamento-rust'),request,run,task,onEvent);
 if(!Array.isArray(clips)||clips.length!==request.clips.length||clips.some(words=>!Array.isArray(words)))throw Error('Alinhamento nativo inválido');
 return clips;
}
async function clean(segments,captions,energy,loops,signal){
 const same=captions===segments;
 const value=await native({action:'clean',segments,captions:same?null:captions,peaks:energy.map(row=>row.peak),loops},signal);
 if(!Array.isArray(value.segments)||!(same||Array.isArray(value.captions)))throw Error('Limpeza nativa inválida');
 return {segments:value.segments,captionSegments:same?value.segments:value.captions,silence:value.silence,repeats:value.repeats};
}
const plan=(duration,signal)=>native({action:"plan",duration},signal);
module.exports={align,clean,transcribe,keyOptions,plan,canOverlap,recognize,slice,transcriptions,stitch};
