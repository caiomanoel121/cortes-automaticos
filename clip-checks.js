const kinds=['context','captions','repeat','frame','audio','hook'];
function profile(choice,title,segments) {
  if(choice==='Gameplay'||choice==='Podcast') return choice;
  const sample=title+' '+segments.slice(0,150).map(x=>x.text).join(' ');
  const games=sample.match(/\b(gameplay|respawn|partida|lobby|headshot|rushando|gta|valorant|fortnite|minecraft|ranked|live|streamer|chat)\b/gi);
  const talk=sample.match(/\b(podcast|entrevista|convidad[oa]|entrevistad[oa]|episódio)\b/gi);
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
  const next=segments.find(s=>s.start<clip.end && s.end>clip.end);
  const end=Math.min(total,Math.max(duration,next?.end??clip.end));
  return {...clip,start:Math.max(0,end-duration),end};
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
  const speech=segments.filter(s=>s.end>clip.start && s.start<clip.end);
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
module.exports={limits,profile,fixed,thresholds,assess};
