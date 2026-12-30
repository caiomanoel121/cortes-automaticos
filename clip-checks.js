const {overlap}=require('./timeline-index');
const kinds=['context','captions','repeat','frame','audio','hook'];
function profile(choice,title,segments) {
  if(choice==='Gameplay'||choice==='Podcast') return choice;
  if(/\b(podcast|entrevista)\b/i.test(title)) return 'Podcast';
  if(/\b(gameplay|jogando|partida)\b/i.test(title)) return 'Gameplay';
  const sample=title+' '+segments.slice(0,150).map(x=>x.text).join(' ');
  const games=sample.match(/\b(gameplay|respawn|partida|lobby|headshot|rushando|gta|valorant|fortnite|minecraft|ranked|live|streamer|chat)\b/gi);
  const talk=sample.match(/\b(podcast|entrevista|convidad[oa]|entrevistad[oa]|episódio)\b/gi);
  if(!games && !talk) return 'Geral';
  return (games?.length||0)>(talk?.length||0)?'Gameplay':'Podcast';
}
function limits(mode,min,max){
  if(mode==='variable-free') return {free:true,min:1,max:Number.MAX_SAFE_INTEGER,long:false};
  if(mode!=='variable-custom') return null;
  if(!Number.isInteger(min)||!Number.isInteger(max)||min<1||max<min||max>1800)
    throw Error('Escolha limites de 1 a 1800 segundos, com máximo igual ou maior que o mínimo.');
  return {min,max,long:max>=600};
}
function fixed(clip,duration,total,segments){
  const nearby=overlap(segments,clip.end-2,clip.end+12);
  const last=nearby.filter(s=>s.start<clip.end).at(-1);
  let end=Math.min(total,Math.max(duration,clip.end,last?.end??0));
  // A countdown or a question is often the setup, not the end of the story.
  const setup=/(?:\?|faltava[m]?\b.*\bsegundos?\b|contagem regressiva|olha (?:só )?o que aconteceu)/i;
  if(last && setup.test(last.text)){
    const next=nearby.find(s=>s.start>=last.end && s.start-last.end<2.5 && s.end<=clip.end+Math.min(12,duration/3));
    if(next && !setup.test(next.text)) end=Math.min(total,Math.max(end,next.end));
  }
  return {...clip,start:Math.max(0,+(end-duration).toFixed(6)),end};
}
function captionIssues(cues,speech){
  if(!cues.some(c=>c.text?.trim())) return Number.MAX_SAFE_INTEGER;
  const alerts=require('./workflow-support').auditCaptions(cues,speech);
  // The exported SRT shows single words, so sentence width is not a display limit.
  return alerts.filter(a=>a.reason!=='linha longa').length;
}
function thresholds(settings,entries) {
  return Object.fromEntries(kinds.map(k=>{
    const manual=settings?.[k];
    if(['off','strict','relaxed'].includes(manual)) return [k,{off:0,strict:3,relaxed:1}[manual]];
    const relevant=entries.filter(e=>e.checks?.includes(k)).slice(0,30);
    const rejected=relevant.filter(e=>e.decision==='descartado').length;
    return [k,relevant.length<4?2:rejected/relevant.length>.65?3:rejected/relevant.length<.35?1:2];
  }));
}
function assess(clip,segments,previous,levels,metrics) {
  const warnings={};
  const speech=overlap(segments,clip.start,clip.end);
  const duration=clip.end-clip.start;
  const edge=Math.max(clip.start-speech[0]?.start,speech.at(-1)?.end-clip.end);
  if(levels.context && (!speech.length || edge>[0,1,.35,.1][levels.context] || metrics.short))
    warnings.context='Fala cortada ou contexto incompleto';
  if(levels.captions && metrics.captionIssues>=[0,4,2,1][levels.captions])
    warnings.captions='Confira os tempos e a leitura das legendas';
  const words=text=>new Set(String(text||'').toLowerCase().match(/[\p{L}\d]{3,}/gu)||[]);
  const terms=words(clip.text);
  if(levels.repeat && previous.some(p=>{
    const overlap=(Math.min(p.end,clip.end)-Math.max(p.start,clip.start))/Math.min(duration,p.end-p.start);
    const other=words(p.text);
    const common=[...terms].filter(t=>other.has(t)).length;
    return Math.max(overlap,terms.size>=6?common/Math.max(terms.size,other.size):0)>[0,.92,.76,.6][levels.repeat];
  })) warnings.repeat='Conteúdo semelhante a outro corte';
  if(levels.frame && metrics.frameRisk>=[0,3,2,1][levels.frame]) warnings.frame='Confira o rosto no enquadramento vertical';
  if(levels.audio && (metrics.mean< -42+levels.audio*4 || metrics.silence/duration>.75-levels.audio*.12 ||
    (metrics.peak>=-.1 && metrics.mean> -6-levels.audio*2))) warnings.audio='Confira o volume e os silêncios';
  if(levels.hook && (clip.learnedScore??clip.aiScore??clip.score)<20+10*levels.hook)
    warnings.hook='Interesse estimado baixo';
  return warnings;
}
function faceRisk(face,box,framing) {
  if(!face) return undefined;
  const x=face.x+face.w/2, y=face.y+face.h/2;
  if(box){
    if(x<box.x || x>box.x+box.w || y<box.y || y>box.y+box.h) return 3;
    const margin=Math.min((x-box.x)/face.w,(box.x+box.w-x)/face.w,(y-box.y)/face.h,(box.y+box.h-y)/face.h);
    return margin<.2 ? 2 : margin<.4 ? 1 : 0;
  }
  const center=({left:.16,right:.84})[framing]??.5;
  return Math.min(3,Math.floor(Math.abs(x-center)*12));
}
function spaceError(freeBytes,appDisk) {
  if(!Number.isFinite(freeBytes)||freeBytes>=2*1024**3)return null;
  const free='Só há '+(Math.floor(freeBytes/1024**3*10)/10).toFixed(1).replace('.',',')+' GB livres ';
  return free+(appDisk ? 'no disco do aplicativo. Libere espaço para continuar.' : 'na pasta de vídeos. Libere espaço ou escolha outra pasta.');
}
function modelSpaceError(freeBytes,bytes) {
  if(!Number.isFinite(freeBytes)||freeBytes>=bytes+1e9)return null;
  const gb=value=>(value/1e9).toFixed(1).replace('.',',')+' GB';
  return 'A IA deste modo ocupa '+gb(bytes)+' e só há '+gb(freeBytes)+' livres na pasta dos modelos.';
}
// FFmpeg says this in English when the video has no sound to extract.
function friendlyAudioError(error) {
  return /does not contain any stream/i.test(error?.message) ? new Error('Este vídeo não tem som. O app precisa das falas para encontrar os cortes.',{cause:error}) : error;
}
module.exports={friendlyAudioError,spaceError,modelSpaceError,captionIssues,faceRisk,limits,profile,fixed,thresholds,assess};
