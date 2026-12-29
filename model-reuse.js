'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {writeAtomicJson}=require('./project-store');
let original;
function discover(appData,home,paths){
  let settings={};
  for(const name of ['Cortes Automaticos','cortes-automaticos']){
    try{settings=JSON.parse(fs.readFileSync(path.join(appData,name,'storage-settings.json'),'utf8'));break;}catch{}
  }
  stablePaths=[path.join(home,'.ollama','models'),settings.videosDir,settings.ollamaInstallDir,settings.videoEnhancements?.advancedAiDir,path.join(appData,'cortes-automaticos'),path.join(appData,'Cortes Automaticos')];
  original=settings.aiModelsDir||path.join(home,'.ollama','models');
  delete process.env.CORTES_REUSE_EXE;
  const standard=path.join(process.env.LOCALAPPDATA||path.join(home,'AppData','Local'),'Programs','Ollama');
  stablePaths.push(standard);
  for(const folder of [settings.ollamaInstallDir,standard]){
    if(!folder||!path.isAbsolute(folder))continue;
    const file=path.join(folder,'ollama.exe');
    if(fs.existsSync(file)){process.env.CORTES_REUSE_EXE=file;break;}
  }
  const legacy=path.join(appData,'cortes-automaticos','workspace','caption-models');
  if(fs.existsSync(legacy))process.env.CORTES_LEGACY_CAPTIONS=legacy;
}
async function valid(file,layer){
  try{
    const stat=await fs.promises.lstat(file);
    if(!stat.isFile()||stat.size!==layer.size)return false;
    const h=crypto.createHash('sha256');
    for await(const part of fs.createReadStream(file))h.update(part);
    return 'sha256:'+h.digest('hex')===layer.digest;
  }catch{return false}
}
async function reuse(model,target,source=original){
  if(!source||!target||!path.isAbsolute(source)||path.relative(source,target)==='')return false;
  const m=/^([a-z0-9][a-z0-9_.-]*):([a-z0-9][a-z0-9_.-]*)$/i.exec(model);
  if(!m)return false;
  const relative=path.join('manifests','registry.ollama.ai','library',m[1],m[2]);
  const out=path.join(target,relative);
  if(fs.existsSync(out))return false;
  separate(target,[source]);
  let manifest;
  try{manifest=JSON.parse(await fs.promises.readFile(path.join(source,relative),'utf8'));}catch{return false}
  if(!Array.isArray(manifest.layers)||!manifest.layers.length)return false;
  const layers=[manifest.config,...manifest.layers];
  if(!layers.every(x=>/^sha256:[a-f0-9]{64}$/.test(x?.digest)&&Number.isSafeInteger(x.size)&&x.size>=0))return false;
  let complete=true;
  for(const layer of layers){
    const name=layer.digest.replace(':','-');
    const src=path.join(source,'blobs',name),dst=path.join(target,'blobs',name);
    if(await valid(dst,layer))continue;
    if(fs.existsSync(dst)||!(await valid(src,layer))){complete=false;continue;}
    await fs.promises.mkdir(path.dirname(dst),{recursive:true});
    const tmp=dst+'.'+crypto.randomUUID()+'.tmp';
    try{
      await fs.promises.copyFile(src,tmp,fs.constants.COPYFILE_FICLONE|fs.constants.COPYFILE_EXCL);
      if(!await valid(tmp,layer)){complete=false;continue;}
      await fs.promises.rename(tmp,dst);
    }finally{await fs.promises.rm(tmp,{force:true});}
  }
  if(complete)writeAtomicJson(out,manifest);
  return complete;
}
module.exports={discover,reuse};
function physical(value){
  let folder=path.resolve(value),tail=[];
  while(!fs.existsSync(folder)){
    // A link that exists but cannot be followed may point at a protected folder.
    if(fs.lstatSync(folder,{throwIfNoEntry:false}))throw Error('Não foi possível confirmar o destino desta pasta. Escolha outra.');
    const next=path.dirname(folder);
    if(next===folder)throw Error('Unidade indisponível para a edição de testes.');
    tail.unshift(path.basename(folder));folder=next;
  }
  return path.join(fs.realpathSync.native(folder),...tail);
}
function separate(candidate,stable){
  const location=physical(candidate);
  for(const other of stable.filter(Boolean)){
    let root;
    try{root=physical(other)}catch{root=path.resolve(other)}
    for(const [a,b] of [[location,root],[root,location]]){
      const rel=path.relative(a,b);
      if(!rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)))
        throw Error('Escolha uma pasta separada da instalação estável e dos modelos originais.');
    }
  }
}
module.exports.separate=separate;
module.exports.check=paths=>{
  const protectedPaths=[original,process.env.CORTES_REUSE_EXE&&path.dirname(process.env.CORTES_REUSE_EXE),...stablePaths];
  for(const k of ['aiModelsDir','ollamaInstallDir','videosDir'])separate(paths[k],protectedPaths);
};
let stablePaths=[];
// Verification is read-only, including when inspecting the stable library.
async function inspectModel(root,model,{full=true}={}){
  const part=/^([a-z0-9][a-z0-9_.-]*):([a-z0-9][a-z0-9_.-]*)$/i.exec(model);
  if(!part||!root)throw Error('Nome de modelo ou diretório inválido.');
  const file=path.join(root,'manifests','registry.ollama.ai','library',part[1],part[2]);
  let metadata;
  try{metadata=JSON.parse(await fs.promises.readFile(file,'utf8'))}catch{return {ok:false,reason:'Manifesto indisponível',bytes:0,bad:[]}}
  const all=[metadata?.config,...(Array.isArray(metadata?.layers)?metadata.layers:[])];
  if(all.length<2||!all.every(v=>/^sha256:[a-f0-9]{64}$/.test(v?.digest)&&Number.isSafeInteger(v.size)&&v.size>=0))return {ok:false,reason:'Manifesto incompleto',bad:[],bytes:0};
  const bad=[];let bytes=0;
  for(const layer of all){
    const name=layer.digest.replace(':','-'),file=path.join(root,'blobs',name);
    const stat=await fs.promises.lstat(file).catch(()=>null);
    if(!stat?.isFile()||stat.size!==layer.size||(full&&!await valid(file,layer)))bad.push(name);
    else bytes+=stat.size;
  }
  return {ok:!bad.length,bad,bytes,layers:all.length};
}
module.exports.inspectModel=inspectModel;
// Keep damaged data for diagnosis. Only the pilot library is eligible.
async function quarantine(root,model){
  if(!original||!root)throw Error('Biblioteca de testes indisponível.');
  separate(root,[original,...stablePaths]);
  const report=await inspectModel(root,model);
  if(report.ok)return report;
  const [name,tag]=model.split(':');
  const files=[path.join(root,'manifests','registry.ollama.ai','library',name,tag),...report.bad.map(x=>path.join(root,'blobs',x))];
  for(const file of files){
    const stat=await fs.promises.lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(!stat)continue;
    const rel=path.relative(physical(root),physical(file));
    if(!stat.isFile()||path.isAbsolute(rel)||rel.startsWith('..'))throw Error('Arquivo redirecionado. Selecione outra pasta.');
  }
  if(!files.some(file=>fs.existsSync(file)))return report;
  const dir=path.join(root,'recuperacao-'+crypto.randomUUID());
  await fs.promises.mkdir(dir);
  for(const file of files){
    if(fs.existsSync(file))await fs.promises.rename(file,path.join(dir,path.basename(file)));
  }
  return report;
}
module.exports.quarantine=quarantine;
