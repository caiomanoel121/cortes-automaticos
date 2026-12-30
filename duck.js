// Música mais baixa quando alguém fala: mesma conta na prévia e na exportação.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./clip-time'));
  else root.cortesDuck = factory(root.cortesTime);
})(typeof window === 'undefined' ? this : window, Time => {
  'use strict';
  // Pausas menores que GAP não fazem a música subir e descer.
  const GAP = .7, RAMP = .25;
  function merge(ranges) {
    const result = [];
    for (const [from,to] of ranges.filter(([a,b]) => b > a).sort((a,b) => a[0]-b[0])) {
      const last = result.at(-1);
      if (last && from-last[1] < GAP) last[1] = Math.max(last[1],to);
      else result.push([from,to]);
    }
    return result;
  }
  // Frases da gravação viram trechos no tempo do corte pronto.
  function speech(cues,keep,clipStart,speed = 1) {
    return merge(keep.flatMap(range => cues.flatMap(cue => {
      const from = Math.max(range.start,cue.start-clipStart), to = Math.min(range.end,cue.end-clipStart);
      if (range.freeze || to <= from) return [];
      const place = Time.across(range,from,to);
      return [[place.start/speed,place.end/speed]];
    })));
  }
  // Narrações de um corte, limitadas à duração dele.
  const voices = (tracks,duration) => (tracks || []).filter(t => t.voice && !t.muted && !t.linked && t.start < duration).map(t => [t.start,Math.min(t.end,duration)]);
  const level = (ranges,amount,time) => 1-amount*ranges.reduce((most,[a,b]) => Math.max(most,Math.min(1,(time-a+RAMP)/RAMP,(b+RAMP-time)/RAMP)),0);
  function filter(ranges,amount) {
    if (!ranges.length || !amount) return '';
    const n = value => value.toFixed(3);
    const parts = ranges.map(([a,b]) => `clip(min((t-(${n(a-RAMP)}))/${RAMP},(${n(b+RAMP)}-t)/${RAMP}),0,1)`);
    const sum = list => list.length === 1 ? list[0] : `(${sum(list.slice(0,list.length >> 1))}+${sum(list.slice(list.length >> 1))})`;
    return `volume='1-${amount}*${sum(parts)}':eval=frame`;
  }
  return {voices,merge,speech,level,filter};
});
