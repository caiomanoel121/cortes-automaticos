'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto'),Time=require('./clip-time');
const mime={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',aac:'audio/aac',m4a:'audio/mp4',opus:'audio/ogg'};
function type(file){return mime[path.extname(file).slice(1).toLowerCase()]}
function resolve(record,asset){
 const items=record.trackSources||{};
 const file=Object.hasOwn(items,asset)&&items[asset];
 if(!file || !type(file) || !fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())throw Error('Mídia de faixa ausente. Selecione o arquivo novamente no painel Faixas.');
 return file;
}
async function register(project,id,file,run,tool,current,save){
 if(!project||project.phase!=='review'||project.record.id!==id||!path.isAbsolute(file)||!type(file)||!fs.lstatSync(file).isFile())throw Error('Escolha uma mídia local na revisão ativa.');
 let raw='';
 await run(tool('ffprobe'),['-v','error','-show_entries','format=duration:stream=codec_type:stream_disposition=attached_pic','-of','json',file],line=>{raw+=line+'\n'});
 const data=JSON.parse(raw),duration=Number(data.format?.duration);
 const kind=data.streams?.some(s=>s.codec_type==='video'&&!s.disposition?.attached_pic)?'video':'audio';
 if(!Number.isFinite(duration)||duration<=0||!data.streams?.some(s=>s.codec_type===kind))throw Error('Arquivo sem duração ou faixa compatível.');
 if(current()!==project||project.phase!=='review')throw Error('O projeto mudou durante a seleção.');
 const sources=project.record.trackSources||{};
 const asset=Object.keys(sources).find(k=>sources[k]===file)||randomUUID();
 const next={...project.record,trackSources:{...sources,[asset]:file}};
 save(next);project.record=next;
 return {asset,name:path.basename(file),kind,duration,hasAudio:data.streams.some(s=>s.codec_type==='audio')};
}
function split(clip,parts){
 if(!clip.tracks?.length)return;
 for(const [i,part] of parts.entries()){
  part.tracks=clip.tracks.flatMap(t=>{
   // Presa ao vídeo: tempo da gravação. Solta: tempo do corte pronto.
   const cut=Time.duration(parts[0])/(clip.effects?.speed||1);
   const from=t.linked?part.start-clip.start:i?cut:0,to=t.linked?part.end-clip.start:i?Infinity:cut;
   if(t.start>=to||t.end<=from)return [];
   return [{...t,...(i?{id:randomUUID()}:{}),start:Math.max(0,t.start-from),end:Math.min(t.end,to)-from,offset:(t.offset||0)+Math.max(0,from-t.start)}];
  });
 }
}
function join(first,second,out){
 const place=(clip,after,fresh)=>(clip.tracks||[]).map(t=>{
  const shift=t.linked?clip.start-out.start:after;
  return {...t,...(fresh?{id:randomUUID()}:{}),start:t.start+shift,end:t.end+shift};
 });
 out.tracks=[...place(first,0),...place(second,Time.duration(first)/(first.effects?.speed||1),true)];
 if(first.customCaptions||second.customCaptions){
  const rows=[...(first.customCaptions||[]),...(second.customCaptions||[])];
  out.customCaptions=[...new Map(rows.map(r=>[JSON.stringify(r),r])).values()].sort((a,b)=>a.start-b.start);
 }
}
async function processClip({file,srt,clip,keep,runVideo,tool,record,signal,horizontal,burn}){
 const speed=clip.effects?.speed||1;
 const duration=keep.reduce((a,t)=>a+t.end-t.start,0)/speed;
 if(clip.tracks?.length||clip.square)await require('./tracks5').render({file,tracks:clip.tracks||[],duration,keep,speed,horizontal,square:!!clip.square,signal,tool,runVideo,resolve:a=>resolve(record,a)});
 if(clip.customCaptions)return require('./captions-render').render({file,srt,clip,customCaptions:clip.customCaptions,keep,speed,tool,runVideo,burn,signal});
}
module.exports={type,resolve,register,split,join,processClip,extensions:Object.keys(mime)};
