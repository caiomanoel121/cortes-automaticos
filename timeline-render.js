'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const transitions=require('./transitions');
const {normalizeTransition}=require('./clip-time');

function graph(clips,enters=[]){
  const [w,h]=clips[0].square?[1080,1080]:clips[0].format==='horizontal'?[1920,1080]:[1080,1920];
  const filters=[],inputs=[];
  let image=clips.length;
  for(const [i] of clips.entries()){
    filters.push('['+i+':v]setpts=PTS-STARTPTS,scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v'+i+']');
    let picture='[v'+i+']';
    if(enters[i]){
      const shape='scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1,';
      picture=transitions.filters(filters,picture,[enters[i]],image++,shape);
      filters.push(picture+'format=yuv420p[e'+i+']');
      picture='[e'+i+']';
    }
    filters.push('['+i+':a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a'+i+']');
    inputs.push(picture+'[a'+i+']');
  }
  return filters.concat(inputs.join('')+'concat=n='+clips.length+':v=1:a=1[v][a]').join(';');
}

async function assemble({clips,output,downloadStage,runVideo,tool,signal,record}){
  const name='Montagem-'+randomUUID()+'.mp4';
  const target=path.join(downloadStage,name);
  const list=clips.map(c=>{
    if(path.basename(c.name)!==c.name || !/\.mp4$/i.test(c.name))throw Error('Arquivo inválido');
    return path.join(output,c.name);
  });
  const filter=path.join(downloadStage,'montagem.ffgraph');
  // Limit open decoders for long lists and keep intermediate groups on the same canvas.
  const length=async file=>{
    let value='';
    await runVideo(tool('ffprobe'),['-v','error','-show_entries','format=duration','-of','csv=p=0',file],line=>{value+=line;});
    return Number(value);
  };
  // Último quadro do corte anterior, para cada corte que entra com transição.
  const enters=[];
  for(const [i,clip] of clips.entries()){
    const chosen=i&&normalizeTransition(clip.transition);
    if(!chosen){enters.push(null);continue;}
    const before=await length(list[i-1]),seconds=Math.min(chosen.seconds,before/2,await length(list[i])/2);
    enters.push((await transitions.prepare([{type:chosen.type,seconds,at:0,from:before}],{file:list[i-1],folder:downloadStage,base:'montagem'+i,ffmpeg:tool('ffmpeg'),runVideo}))[0]);
  }
  const render=async(files,file,entering=[])=>{
    signal.throwIfAborted();
    fs.writeFileSync(filter,graph(files.map(()=>clips[0]),entering));
    await runVideo(tool('ffmpeg'),['-v','error','-n',...files.flatMap(f=>['-threads','1','-i',f]),...entering.flatMap(t=>t?['-i',t.file]:[]),
      '-filter_complex_threads','2','-/filter_complex',filter,'-map','[v]','-map','[a]',
      '-c:v','libx264','-preset','veryfast','-threads','3','-crf','18','-c:a','aac','-b:a','160k','-movflags','+faststart',file],()=>{});
  };
  let batch=list,entering=enters;
  while(batch.length>8){
    const next=[];
    for(let i=0;i<batch.length;i+=8){
      const part=path.join(downloadStage,randomUUID()+'.mp4');
      await render(batch.slice(i,i+8),part,entering.slice(i,i+8));
      next.push(part);
    }
    batch=next;
    entering=[];
  }
  await render(batch,target,entering);
  let data='';
  await runVideo(tool('ffprobe'),['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',target],line=>{data+=line+'\n';});
  const info=JSON.parse(data);
  if(!(Number(info.format.duration)>0) || !['video','audio'].every(k=>info.streams.some(s=>s.codec_type===k)))throw Error('Montagem incompleta');
  signal.throwIfAborted();
  if(record?.globalTracks?.length){
    const duration=Number(info.format.duration),speech=[];
    if(record.globalTracks.some(t=>t.duck))for(let i=0,at=0;i<list.length;i++){
      const seconds=await length(list[i]);
      for(const [a,b] of [...require('./studio-model').speechOf(require('./workflow-support').readableCaption(list[i])),...require('./duck').voices(clips[i].tracks,seconds)])speech.push([at+a,at+b]);
      at+=seconds;
    }
    await require('./tracks5').render({file:target,tracks:record.globalTracks,duration,speed:1,keep:[{start:0,end:duration,outputStart:0}],horizontal:clips[0].format==='horizontal',square:!!clips[0].square,signal,tool,runVideo,speech,resolve:a=>require('./studio-model').resolve(record,a)});
    signal.throwIfAborted();
  }
  fs.renameSync(target,path.join(output,name));
  return name;
}
module.exports={graph,assemble};
