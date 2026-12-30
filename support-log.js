
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {diagnosticFailure}=require('./workflow-support');
function folder(){
 const root=path.join(process.env.CORTES_APP_DATA||__dirname,'logs');
 fs.mkdirSync(root,{recursive:true});
 return root;
}
function log(phase,error,percent,part,total){
 try{
  const event={version:process.env.CORTES_LAB==='1'?'0.6.0-alpha.12':'0.5.0',platform:process.platform,arch:process.arch,...diagnosticFailure(error,phase)};
  if(phase==='whisper'&&!error)event.cause='Trecho em processamento';
  for(const [key,value] of Object.entries({percent,part,total}))if(Number.isFinite(value))event[key]=value;
  const file=path.join(folder(),'cortes.log');
  if(fs.existsSync(file)&&fs.statSync(file).size>=524288){
   fs.copyFileSync(file,file+'.1');fs.truncateSync(file);
  }
  fs.appendFileSync(file,JSON.stringify(event)+'\n');
 }catch{}
}
function batchProgress(offset,size,total,onProgress){
 let done=0,high=0;
 return line=>{
  if(line.startsWith('Vulkan indisponível'))done=0;
  const saved=/output_json: saving output to/i.test(line);
  if(saved)done=Math.min(size,done+1);
  const match=line.match(/progress\s*=\s*(\d+)%/i);
  if(!match&&!saved)return;
  high=Math.max(high,Math.min(size,done+(match?Number(match[1])/100:0)));
  onProgress(100*(offset+high)/total,Math.min(total,offset+done+1),total);
 };
}
module.exports={folder,log,batchProgress};
