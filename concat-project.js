'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');

async function session(exe,work){
  const child=spawn(exe,['--mcp','headless'],{cwd:path.dirname(exe),windowsHide:true,stdio:['pipe','pipe','ignore']});
  let id=0,pending;
  const closed=new Promise(resolve=>child.once('close',resolve));
  const fail=e=>pending?.reject(e);
  child.on('error',fail);
  child.stdin.on('error',fail);
  child.on('close',()=>fail(Error('O Concat encerrou durante a importação.')));
  createInterface({input:child.stdout}).on('line',line=>{
    let msg;
    try {msg=JSON.parse(line);}catch{return;}
    if(!pending||msg.id!==id)return;
    if(msg.error||msg.result?.isError)fail(Error(msg.error?.message||msg.result.content?.[0]?.text||'Erro ao preparar o Concat.'));
    else pending.resolve(msg.result?.structuredContent||msg.result);
  });
  async function rpc(method,params){
    if(child.exitCode!==null)throw Error('O Concat encerrou.');
    let timer;
    try{return await new Promise((resolve,reject)=>{
      pending={resolve,reject};
      timer=setTimeout(()=>reject(Error('O Concat não respondeu a tempo.')),60000);
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    });}finally{clearTimeout(timer);pending=null;}
  }
  try {
    await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'Cortes Automaticos',version:'0.4.19'}});
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    return await work((name,args)=>rpc('tools/call',{name,arguments:args}));
  } finally {
    child.stdin.end();
    const timeout=setTimeout(()=>child.kill(),5000);
    await closed;
    clearTimeout(timeout);
  }
}

module.exports=async function prepareTimeline(project,exe){
  const files=[];
  for(const clip of project.clips){
    const name=clip.captionedName||clip.name;
    if(!name||path.basename(name)!==name||!/^.+\.mp4$/i.test(name))throw Error('Nome de corte inválido.');
    const file=path.resolve(project.output,name);
    const stat=await fs.stat(file).catch(()=>null);
    if(!stat?.isFile())throw Error('Corte ausente: '+name+'. Exporte novamente antes de editar.');
    files.push({file,size:stat.size,mtime:stat.mtimeMs});
  }
  if(!files.length)throw Error('Nenhum corte disponível.');
  const home=require('node:os').homedir();
  const relative=path.relative(home,project.output);
  const location=path.join(path.isAbsolute(relative)||relative.startsWith('..') ? path.join(home,'Documents','Cortes Automaticos') : project.output,'Projetos Concat');
  const key=createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0,16);
  await fs.mkdir(location,{recursive:true});
  const marker=path.join(location,key+'.json');
  const saved=await fs.readFile(marker,'utf8').catch(()=>null);
  if(saved){
    let name;
    try { name=JSON.parse(saved); } catch { /* Interrupted save: rebuild from exported clips. */ }
    if(typeof name === "string" && /^Cortes [a-f0-9]{16} [0-9]+$/.test(name) && await fs.stat(path.join(location,name,'concat.json')).catch(()=>false))return path.join(location,name);
  }
  const name='Cortes '+key+' '+Date.now();
  const dir=path.join(location,name);
  return session(exe,async call=>{
    await call('project_create',{location,name});
    const mediaIds=[];
    for(const {file} of files){
      const added=await call('media_import',{file,path:dir});
      const item=added.media.find(m=>m.id===added.createdId);
      if(!item)throw Error('O Concat não importou '+path.basename(file));
      if(!mediaIds.length)await call('project_set_video',{path:dir,video:{width:item.width,height:item.height,rateNum:30,rateDen:1}});
      mediaIds.push(item.id);
    }
    await call('clips_add_sequence',{path:dir,mediaIds,start:0});
    const state=await call('timeline_read',{path:dir});
    if(state.timeline.clips.length!==files.length)throw Error('A linha do tempo ficou incompleta.');
    const titles = new Map(mediaIds.map((id,index)=>[id,project.clips[index].title?.trim()]));
    for (const clip of state.timeline.clips) {
      const title = titles.get(clip.media);
      if (title && clip.name !== title) await call('clip_update',{path:dir,clipId:clip.id,patch:{name:title}});
    }
    await call('project_save',{path:dir});
    require('./project-store').writeAtomicJson(marker,name);
    return dir;
  });
};

