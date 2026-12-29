'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

function graph(clips){
  const [w,h]=clips[0].square?[1080,1080]:clips[0].format==='horizontal'?[1920,1080]:[1080,1920];
  const filters=[],inputs=[];
  for(const [i] of clips.entries()){
    filters.push('['+i+':v]setpts=PTS-STARTPTS,scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v'+i+']');
    filters.push('['+i+':a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a'+i+']');
    inputs.push('[v'+i+'][a'+i+']');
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
  const render=async(files,file)=>{
    signal.throwIfAborted();
    fs.writeFileSync(filter,graph(files.map(()=>clips[0])));
    await runVideo(tool('ffmpeg'),['-v','error','-n',...files.flatMap(f=>['-threads','1','-i',f]),
      '-filter_complex_threads','2','-/filter_complex',filter,'-map','[v]','-map','[a]',
      '-c:v','libx264','-preset','veryfast','-threads','3','-crf','18','-c:a','aac','-b:a','160k','-movflags','+faststart',file],()=>{});
  };
  let batch=list;
  while(batch.length>8){
    const next=[];
    for(let i=0;i<batch.length;i+=8){
      const part=path.join(downloadStage,randomUUID()+'.mp4');
      await render(batch.slice(i,i+8),part);
      next.push(part);
    }
    batch=next;
  }
  await render(batch,target);
  let data='';
  await runVideo(tool('ffprobe'),['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',target],line=>{data+=line+'\n';});
  const info=JSON.parse(data);
  if(!(Number(info.format.duration)>0) || !['video','audio'].every(k=>info.streams.some(s=>s.codec_type===k)))throw Error('Montagem incompleta');
  signal.throwIfAborted();
  if(record?.globalTracks?.length){
    const duration=Number(info.format.duration);
    await require('./tracks5').render({file:target,tracks:record.globalTracks,duration,speed:1,keep:[{start:0,end:duration,outputStart:0}],horizontal:clips[0].format==='horizontal',square:!!clips[0].square,signal,tool,runVideo,resolve:a=>require('./studio-model').resolve(record,a)});
    signal.throwIfAborted();
  }
  fs.renameSync(target,path.join(output,name));
  return name;
}
module.exports={graph,assemble};
