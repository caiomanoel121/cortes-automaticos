'use strict';
// Escolhe o que ler do vídeo de origem para montar um corte.
const path = require('node:path');
const clipTime = require('./clip-time');
const MAX_INPUTS = 8, FAR = 10, EPS = 1e-6;

function exportKeep(clip,trimmed,{minimum = 0,fixed = false} = {}) {
  const full = clipTime.keep({start:clip.start,end:clip.end});
  if (clip.pieces?.length || clip.ownPauses) return clipTime.keep(clip,fixed || clip.ownPauses ? null : trimmed);
  if (clipTime.openingRanges(clip)) return clipTime.keep(clip);
  const length = trimmed.reduce((sum,r) => sum+r.end-r.start,0);
  return fixed || length < minimum ? full : trimmed;
}

// Junta em uma leitura só o que está em ordem e perto. Voltar no tempo pede outra leitura:
// com uma só, o FFmpeg guardaria na memória tudo o que vem antes.
function sourceRuns(keep) {
  const runs = [];
  for (const part of keep) {
    const {start,end,length,reverse,freeze} = part, paced = length === undefined ? {} : {length,...(freeze ? {freeze} : {})};
    const run = runs.at(-1);
    if (reverse) { runs.push({start,end,length,reverse:true,ranges:[{start,end}]}); continue; }
    if (!run || run.reverse || start < run.end-EPS || start-run.end > FAR) {
      runs.push({start,end,ranges:[{start,end,...paced}]});
      continue;
    }
    const last = run.ranges.at(-1);
    if (start-last.end <= EPS && last.length === undefined && length === undefined) last.end = end;
    else run.ranges.push({start,end,...paced});
    run.end = end;
  }
  return runs;
}

const tempo = rate => {
  const steps = [];
  while (rate < .5) { steps.push('atempo=0.5'); rate /= .5; }
  while (rate > 2) { steps.push('atempo=2'); rate /= 2; }
  return [...steps,'atempo='+Number(rate.toFixed(6))].join(',');
};
// As partes seguidas de uma curva viram um vídeo só: emendar cada uma somaria sobras de quadro.
function joinCurves(cuts) {
  const result = [];
  for (const cut of cuts) {
    const last = result.at(-1), step = {start:cut.start,end:cut.end,length:cut.length};
    if (last && cut.length !== undefined && !cut.freeze && last.steps?.length < 40 && last.input === cut.input && Math.abs(last.end-cut.start) < .0015) {
      last.steps.push(step); last.end = cut.end; last.length += cut.length;
    } else result.push({...cut,...(cut.length !== undefined && !cut.freeze ? {steps:[step]} : {})});
  }
  return result;
}
// Cria os quadros que faltam entre os que existem, até ficar fluido de novo.
const glide = (slow,rate,seconds) => slow && rate < 1 && slow.source*rate < slow.fps-1 ?
  ',tpad=stop_mode=clone:stop=6,minterpolate=fps='+slow.fps+':mi_mode=mci:mc_mode=obmc,trim=duration='+seconds.toFixed(6) : '';
// slow: {source, fps} quando a câmera lenta suave está ligada.
function trimParts(all,silentFor,slow) {
  const parts = [], cuts = joinCurves(all);
  cuts.forEach(({input = 0,start,end,ready,length,freeze,steps},i) => {
    const at = 'start='+start.toFixed(3)+':end='+end.toFixed(3);
    const audio = silentFor && !ready ? 'anullsrc=r=48000:cl=stereo:d='+silentFor.toFixed(6)+',' : '['+input+':a]';
    if (steps?.length > 1) {
      let clock = '', out = 0;
      const close = steps.map(step => {
        const from = step.start-start, rate = (step.end-step.start)/step.length, piece = out.toFixed(6)+'+(T-'+from.toFixed(6)+')/'+rate.toFixed(6);
        out += step.length;
        clock += step === steps.at(-1) ? piece : 'if(lt(T,'+(step.end-start).toFixed(6)+'),'+piece+',';
        return step === steps.at(-1) ? '' : ')';
      }).join('');
      parts.push('['+input+':v]trim='+at+",setpts=PTS-STARTPTS,setpts='("+clock+close+")/TB'"+glide(slow,Math.min(...steps.map(step => (step.end-step.start)/step.length)),out)+'[v'+i+']');
      steps.forEach((step,n) => {
        const seconds = step.length.toFixed(6);
        parts.push((silentFor && !ready ? 'anullsrc=r=48000:cl=stereo:d='+silentFor.toFixed(6)+',' : '['+input+':a]')+'atrim=start='+step.start.toFixed(3)+':end='+step.end.toFixed(3)+
          ',asetpts=PTS-STARTPTS,'+tempo((step.end-step.start)/step.length)+',apad,atrim=duration='+seconds+'[a'+i+'_'+n+']');
      });
      parts.push(steps.map((_,n) => '[a'+i+'_'+n+']').join('')+'concat=n='+steps.length+':v=0:a=1[a'+i+']');
      return;
    }
    let picture = '', sound = '';
    if (length !== undefined) {
      const seconds = length.toFixed(6), rate = (end-start)/length;
      picture = freeze ? ',loop=loop=-1:size=1,setpts=N/(30*TB),trim=duration='+seconds : ',setpts=PTS/'+rate.toFixed(6)+glide(slow,rate,length);
      sound = (freeze ? ',volume=0' : ','+tempo(rate))+',apad,atrim=duration='+seconds;
    }
    parts.push('['+input+':v]trim='+at+',setpts=PTS-STARTPTS'+picture+'[v'+i+']',audio+'atrim='+at+',asetpts=PTS-STARTPTS'+sound+'[a'+i+']');
  });
  parts.push(cuts.map((_,i) => '[v'+i+'][a'+i+']').join('')+'concat=n='+cuts.length+':v=1:a=1[vc][ac]');
  return parts;
}

const open = items => ({
  before:items.flatMap(item => [...(item.ready ? [] : ['-ss',item.start.toFixed(3),'-t',(item.end-item.start).toFixed(3)]),'-i',item.file]),
  cuts:items.flatMap((item,input) => item.ranges.map(r => ({input,ready:item.ready,start:r.start-item.start,end:r.end-item.start,...(r.length === undefined ? {} : {length:r.length,freeze:r.freeze})})))
});

// Vira o vídeo um segundo por vez: inteiro, ele encheria a memória.
async function backwards(item,{part,ffmpeg,runVideo,threads,silentFor}) {
  const pieces = [];
  for (let to = item.end, i = 0; to-item.start > EPS; i++) {
    const from = to-item.start > 1.5 ? to-1 : item.start, file = part+'_'+i+'.mkv', seconds = (to-from).toFixed(3);
    const audio = silentFor ? 'anullsrc=r=48000:cl=stereo:d='+seconds : '[0:a]asetpts=PTS-STARTPTS,areverse';
    await runVideo(ffmpeg,['-v','error','-y','-ss',from.toFixed(3),'-t',seconds,'-i',item.file,'-filter_complex','[0:v]setpts=PTS-STARTPTS,reverse[v];'+audio+'[a]','-map','[v]','-map','[a]',
      '-c:v','libx264','-preset','veryfast','-crf','12','-threads',String(threads),'-c:a','pcm_s16le',file],() => {});
    pieces.push({file,ready:true,start:0,end:to-from,ranges:[{start:0,end:to-from,length:(to-from)*item.length/(item.end-item.start)}]});
    to = from;
  }
  return pieces;
}

async function prepare({file,clipStart,keep,folder,base,ffmpeg,runVideo,threads = 2,silentFor,slow}) {
  let items = [];
  for (const [index,run] of sourceRuns(keep).entries()) {
    const item = {file,start:clipStart+run.start,end:clipStart+run.end,ranges:run.ranges.map(r => ({...r,start:clipStart+r.start,end:clipStart+r.end}))};
    if (run.reverse) items.push(...await backwards({...item,length:run.length},{part:path.join(folder,base+'_reverso_'+index),ffmpeg,runVideo,threads,silentFor}));
    else items.push(item);
  }
  for (let round = 0; items.length > MAX_INPUTS; round++) {
    const next = [];
    for (let i = 0; i < items.length; i += MAX_INPUTS) {
      const group = items.slice(i,i+MAX_INPUTS);
      if (group.length === 1) { next.push(group[0]); continue; }
      const {before,cuts} = open(group), part = path.join(folder,base+'_trechos_'+round+'_'+i+'.mkv');
      await runVideo(ffmpeg,['-v','error','-y',...before,'-filter_complex',trimParts(cuts,silentFor,slow).join(';'),'-map','[vc]','-map','[ac]',
        '-c:v','libx264','-preset','veryfast','-crf','12','-threads',String(threads),'-c:a','pcm_s16le',part],() => {});
      const length = cuts.reduce((sum,cut) => sum+clipTime.lengthOf(cut),0);
      next.push({file:part,ready:true,start:0,end:length,ranges:[{start:0,end:length}]});
    }
    items = next;
  }
  return open(items);
}

module.exports = {glide,tempo,exportKeep,sourceRuns,trimParts,prepare,MAX_INPUTS};
