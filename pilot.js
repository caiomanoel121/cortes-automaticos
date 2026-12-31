'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {writeAtomicJson}=require('./project-store');
// A capa que a pessoa escolheu para o corte, pronta para acompanhar o vídeo.
function coverFile(root,{id,clipId}){
  return path.join(root,'covers',crypto.createHash('sha256').update(JSON.stringify([id,clipId])).digest('hex')+'.jpg');
}
function saveCover(root,key,image){
  const data=typeof image==='string' && image.startsWith('data:image/jpeg;base64,') ? Buffer.from(image.slice(23),'base64') : null;
  if(!data || data.length>1_150_000 || data.length<100 || data[0]!==0xff || data[1]!==0xd8)throw Error('Não deu para guardar esta capa. Tente de novo.');
  const file=coverFile(root,key);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+'.tmp',data);
  fs.renameSync(file+'.tmp',file);
  return file;
}
function covers(root,{id,clipId,action,version}){
  const name=crypto.createHash('sha256').update(JSON.stringify([id,clipId])).digest('hex');
  const file=path.join(root,'covers',name+'.json');
  let versions=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
  if(action==='list')return {versions};
  if(typeof version?.key!=='string'||!version.key||version.key.length>150||Buffer.byteLength(JSON.stringify(version))>32768)throw Error('Versão de capa inválida.');
  if(action==='put'){
    if(versions.some(v=>v.key===version.key))throw Error('Esta versão já existe.');
    if(versions.length>=100)throw Error('Exclua uma versão antes de criar outra.');
    versions.push(version);
  }else if(action==='delete') versions=versions.filter(v=>v.key!==version.key);
  else throw Error('Operação inválida.');
  writeAtomicJson(file,versions);
  return {versions};
}
function pressure(){
  const check=require('./scheduler').memoryMonitor();
  return free=>check({},free);
}
function threads(pref,available,low){
  if(low)return 1;
  if(pref.profile==='light')return Math.max(1,Math.min(4,Math.floor(available/4)));
  if(pref.profile==='fast')return Math.max(1,Math.ceil(available*.75));
  return Math.min(available,Number.isInteger(pref.cpuThreads)&&pref.cpuThreads>0?pref.cpuThreads:4);
}
module.exports={covers,coverFile,saveCover,pressure,threads};
function hook(clip,speech){
  const length=clip.end-clip.start;
  if(length<14||speech[0]?.text?.includes('?'))return null;
  const candidate=speech.find((s,i)=>s.start>=clip.start+2 && s.end<=clip.start+Math.min(15,length*.48)
    && s.end-s.start>=1.2 && s.end-s.start<=4.5 && /\?\s*$/.test(s.text)
    && !/morreu|perdeu|venceu|ganhou|final|resultado|resposta/i.test(s.text)
    && (speech[i-1]?.end??clip.start)<=s.start && (speech[i+1]?.start??clip.end)>=s.end);
  return candidate?{start:candidate.start,end:candidate.end}:null;
}
function ranges(clip,teaser){
  if(!teaser||teaser.start<=clip.start||teaser.end>=clip.end||teaser.end<=teaser.start)return null;
  const start=teaser.start-clip.start,end=teaser.end-clip.start;
  return [{start,end,outputStart:0},{start:0,end:start,outputStart:end-start},{start:end,end:clip.end-clip.start,outputStart:end}];
}
module.exports.hook=hook;
module.exports.ranges=ranges;
