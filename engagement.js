'use strict';
const {overlap}=require('./timeline-index');

const clamp=value=>Math.round(Math.max(0,Math.min(100,value)));

// Editorial heuristic only. Keep it independent from selection and export gates.
function assess(clip,segments=[],metrics={}) {
  const {start,end,heatmapScore}=clip;
  const duration=end-start;
  const unknown={score:null,cues:[],summary:'Dados insuficientes para estimar o interesse'};
  if(!Number.isFinite(duration)||duration<=0) return unknown;
  const speech=overlap(segments,start,end).filter(row=>row.end>row.start && row.text?.trim());
  const base=[clip.aiScore,clip.score].find(Number.isFinite);
  if(!speech.length && base===undefined && !Number.isFinite(heatmapScore)) return unknown;

  let score=base===undefined?50:clamp(base);
  const cues=[base===undefined?'Base neutra 50':'Seleção '+score];
  function adjust(points,label){
    score+=points;
    cues.push(label+(points?' ('+(points>0?'+':'')+points+')':''));
  }

  if(speech.length){
    const first=speech[0], last=speech.at(-1);
    const delay=first.start-start;
    if(delay>=2) adjust(-6,'Fala após '+delay.toFixed(1).replace('.',',')+' s');
    else if(delay>=-.35 && delay<=1){
      const question=first.text.trim().slice(0,70).includes('?');
      adjust(question?6:3,question?'Pergunta na abertura':'Fala no primeiro segundo');
    }
    if(delay<-.35 || last.end>end+.35) adjust(-9,'Possível fala cortada');
    else if(/[.!]$/.test(last.text.trim())) adjust(3,'Frase pontuada no fim');
  }
  // A fallback selection score may already include replays.
  if(Number.isFinite(heatmapScore)){
    const replay=clamp(heatmapScore);
    adjust(Number.isFinite(clip.aiScore)||base===undefined?Math.round((replay-50)*.16):0,
      'Replay '+replay+'/100');
  }
  if(!metrics.audioFailed){
    if(Number.isFinite(metrics.mean) && metrics.mean< -34) adjust(-7,'Volume médio baixo');
    else if(Number.isFinite(metrics.silence) && metrics.silence/duration>.35)
      adjust(-7,'Silêncio em mais de 35% do corte');
    else if(Number.isFinite(metrics.mean) && Number.isFinite(metrics.peak)){
      if(metrics.peak>=-.1 && metrics.mean> -10) adjust(-5,'Picos próximos do limite');
      else adjust(0,'Áudio médio '+Math.round(metrics.mean)+' dB');
    }
  }
  if(Number.isFinite(metrics.frameRisk)){
    if(metrics.frameRisk>=2) adjust(-6,'Risco de cortar o rosto');
    else adjust(0,metrics.frameRisk?'Revisar enquadramento':'Rosto dentro do quadro');
  }
  score=clamp(score);
  return {score,cues,summary:'Interesse estimado '+score+'/100 · '+cues.join(' · ')};
}

// Propose one contiguous interval for human review when ranking yields no clips.
function reviewWindow(rows,total,input) {
  const range=input.contextRange;
  const length=Math.min(total,range ? Math.min(range.max,Math.max(range.min,30)) : Number(input.duration)||30);
  const speech=rows.filter(r=>r.text?.trim() && r.end>r.start && r.end<=total && r.start>=0);
  // Integrate speech coverage once, including partial phrases without counting overlaps twice.
  const spans=[];
  for(const row of speech.sort((a,b)=>a.start-b.start)) {
    const tail=spans.at(-1);
    if(tail && tail.end>=row.start) tail.end=Math.max(tail.end,row.end);
    else spans.push({start:row.start,end:row.end});
  }
  function integral() {
    let i=0,sum=0;
    return time=>{
      while(i<spans.length && spans[i].end<=time) {
        sum+=spans[i].end-spans[i].start;
        i++;
      }
      return sum+(i<spans.length?Math.max(0,time-spans[i].start):0);
    };
  }
  const left=integral(),right=integral();
  let best={start:0,end:length},score=-1;
  for(const row of speech) {
    const start=Math.min(row.start,total-length),end=Math.min(total,start+length);
    const rank=right(end)-left(start);
    if(rank>score+1e-6){best={start,end};score=rank;}
    if(end>=total)break;
  }
  return best;
}

module.exports={assess,reviewWindow};
