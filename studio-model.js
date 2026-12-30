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
async function register(project,id,file,run,tool,current,save,only){
 if(!project||project.phase!=='review'||project.record.id!==id||!path.isAbsolute(file)||!type(file)||!fs.lstatSync(file).isFile())throw Error('Escolha uma mídia local na revisão ativa.');
 let raw='';
 await run(tool('ffprobe'),['-v','error','-show_entries','format=duration:stream=codec_type:stream_disposition=attached_pic','-of','json',file],line=>{raw+=line+'\n'});
 const data=JSON.parse(raw),duration=Number(data.format?.duration);
 const kind=only||(data.streams?.some(s=>s.codec_type==='video'&&!s.disposition?.attached_pic)?'video':'audio');
 if(!Number.isFinite(duration)||duration<=0||!data.streams?.some(s=>s.codec_type===kind))throw Error('Arquivo sem duração ou faixa compatível.');
 if(current()!==project||project.phase!=='review')throw Error('O projeto mudou durante a seleção.');
 const sources=project.record.trackSources||{};
 const asset=Object.keys(sources).find(k=>sources[k]===file)||randomUUID();
 const next={...project.record,trackSources:{...sources,[asset]:file}};
 save(next);project.record=next;
 return {asset,name:path.basename(file),kind,duration,hasAudio:data.streams.some(s=>s.codec_type==='audio')};
}
// Gravação do microfone, guardada na pasta do projeto.
async function narrate(project,id,bytes,folder,run,tool,current,save){
 if(!project||project.phase!=='review'||project.record.id!==id)throw Error('Abra o projeto em revisão para gravar.');
 const data=Buffer.from(bytes);
 if(data.length<100)throw Error('A gravação ficou vazia.');
 if(data.length>100e6)throw Error('A gravação passou do limite de tamanho.');
 fs.mkdirSync(folder,{recursive:true});
 const base=path.join(folder,'narracao-'+randomUUID()),file=base+'.m4a';
 try{
  fs.writeFileSync(base+'.webm',data,{flag:'wx'});
  await run(tool('ffmpeg'),['-nostdin','-v','error','-i',base+'.webm','-vn','-ac','1','-ar','48000','-c:a','aac','-b:a','160k',file]);
  return {...await register(project,id,file,run,tool,current,save,'audio'),name:'Narração'};
 }catch(error){fs.rmSync(file,{force:true});throw error;}
 finally{fs.rmSync(base+'.webm',{force:true});}
}
// Palavras com tempo, quando a transcrição tem.
const spoken=(record,clip)=>clip.captionAlternative?.words||(record.captionSegments||[]).filter(w=>!/\s/.test(w.text?.trim()||' '));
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
// A legenda do corte já está no tempo final.
function speechOf(srt){
 if(!srt||!fs.existsSync(srt))return [];
 return require('./duck').merge(require('./workflow-support').parseSrt(fs.readFileSync(srt,'utf8')).map(c=>[c.start,c.end]));
}
async function processClip({file,srt,clip,keep,runVideo,tool,record,signal,horizontal,burn}){
 const speed=clip.effects?.speed||1;
 const duration=keep.reduce((a,t)=>a+Time.lengthOf(t),0)/speed;
 if(clip.tracks?.length||clip.square)await require('./tracks5').render({file,tracks:clip.tracks||[],duration,keep,speed,horizontal,square:!!clip.square,signal,tool,runVideo,resolve:a=>resolve(record,a),speech:speechOf(srt)});
 if(clip.customCaptions)return require('./captions-render').render({file,srt,clip,customCaptions:clip.customCaptions,keep,speed,tool,runVideo,burn,signal,words:spoken(record,clip)});
}
module.exports={type,resolve,register,narrate,spoken,speechOf,split,join,processClip,extensions:Object.keys(mime)};
