'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const valid=v=>v && typeof v.backend==='string' && Array.isArray(v.cues) &&
 v.cues.length>0 && v.cues.every((c,i,a)=>typeof c.text==='string' && Number.isFinite(c.start)&&
 Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&(!i||a[i-1].start<=c.start));
function native(request,signal){
 signal.throwIfAborted();
 const local=path.join(__dirname,'speech.exe');
 const exe=fs.existsSync(local)?local:path.join(__dirname,'desktop/target/release/speech.exe');
 return new Promise((resolve,reject)=>{
  const input=JSON.stringify(request);
  const child=execFile(exe,[],{windowsHide:true,signal,timeout:180000,maxBuffer:(request.action==='stitch'?64:12)*1024*1024},(err,out)=>{
   if(err)return reject(err);
   try{resolve(JSON.parse(out))}catch(e){reject(e)}
  });
  child.stdin.on('error',reject);
  child.stdin.end(input);
 });
}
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
function canOverlap(input,prefs,duration,gpu,free,pressure){
 return input.ai?.provider==='ollama' && input.ai.model==='qwen3.5:9b' &&
   input.quality?.mode!=='maximum' && Number(input.count)===1 && duration>0 && duration<=90 &&
   prefs.gpuMode!=='manual' && prefs.gpuMode!=='cpu' && prefs.adaptiveContext!==false &&
   gpu && !pressure && free>14*1024**3;
}
const plan=(duration,signal)=>native({action:"plan",duration},signal);
module.exports={plan,canOverlap,recognize,slice,transcriptions,stitch};
