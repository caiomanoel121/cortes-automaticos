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
  for (const {start,end} of keep) {
    const run = runs.at(-1);
    if (!run || start < run.end-EPS || start-run.end > FAR) {
      runs.push({start,end,ranges:[{start,end}]});
      continue;
    }
    const last = run.ranges.at(-1);
    if (start-last.end <= EPS) last.end = end;
    else run.ranges.push({start,end});
    run.end = end;
  }
  return runs;
}

function trimParts(cuts,silentFor) {
  const parts = [];
  cuts.forEach(({input = 0,start,end,ready},i) => {
    const at = 'start='+start.toFixed(3)+':end='+end.toFixed(3);
    const audio = silentFor && !ready ? 'anullsrc=r=48000:cl=stereo:d='+silentFor.toFixed(6)+',' : '['+input+':a]';
    parts.push('['+input+':v]trim='+at+',setpts=PTS-STARTPTS[v'+i+']',audio+'atrim='+at+',asetpts=PTS-STARTPTS[a'+i+']');
  });
  parts.push(cuts.map((_,i) => '[v'+i+'][a'+i+']').join('')+'concat=n='+cuts.length+':v=1:a=1[vc][ac]');
  return parts;
}

const open = items => ({
  before:items.flatMap(item => [...(item.ready ? [] : ['-ss',item.start.toFixed(3),'-t',(item.end-item.start).toFixed(3)]),'-i',item.file]),
  cuts:items.flatMap((item,input) => item.ranges.map(r => ({input,ready:item.ready,start:r.start-item.start,end:r.end-item.start})))
});

async function prepare({file,clipStart,keep,folder,base,ffmpeg,runVideo,threads = 2,silentFor}) {
  let items = sourceRuns(keep).map(run => ({file,start:clipStart+run.start,end:clipStart+run.end,
    ranges:run.ranges.map(r => ({start:clipStart+r.start,end:clipStart+r.end}))}));
  for (let round = 0; items.length > MAX_INPUTS; round++) {
    const next = [];
    for (let i = 0; i < items.length; i += MAX_INPUTS) {
      const group = items.slice(i,i+MAX_INPUTS);
      if (group.length === 1) { next.push(group[0]); continue; }
      const {before,cuts} = open(group), part = path.join(folder,base+'_trechos_'+round+'_'+i+'.mkv');
      await runVideo(ffmpeg,['-v','error','-y',...before,'-filter_complex',trimParts(cuts,silentFor).join(';'),'-map','[vc]','-map','[ac]',
        '-c:v','libx264','-preset','veryfast','-crf','12','-threads',String(threads),'-c:a','pcm_s16le',part],() => {});
      const length = cuts.reduce((sum,cut) => sum+cut.end-cut.start,0);
      next.push({file:part,ready:true,start:0,end:length,ranges:[{start:0,end:length}]});
    }
    items = next;
  }
  return open(items);
}

module.exports = {exportKeep,sourceRuns,trimParts,prepare,MAX_INPUTS};
