// Apagar vídeo pelo texto: palavras com tempo viram cortes nos trechos.
(function (factory) {
  const common = typeof module !== 'undefined' && module.exports;
  const api = factory(common ? require('./clip-time') : window.cortesTime);
  if (common) module.exports = api;
  else window.cortesText = api;
})(function (time) {
  const BREATH = .08, PAUSE = .8, KEEP = .2, JOIN = .35;
  const round = n => Math.round(n*1000)/1000;
  const split = text => String(text || '').trim().split(/\s+/).filter(Boolean);
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'');
  // Com acento: "há" e "à" são palavras.
  const heard = text => text.toLowerCase().normalize('NFC').replace(/[^\p{L}]/gu,'');
  const filler = /^(h+u+m+|[aã]+h+m*|[aã]+h?n+|h+ã+|h+a+n+|u+h+m*|e{2,}h*|e+h+)$/;

  // Cada item é uma palavra com tempo. Sem tempo por palavra, é a frase.
  function tokens(cues,words,edits) {
    return cues.flatMap(cue => {
      const text = edits.get(cue.id) ?? cue.original ?? cue.text, shown = split(text);
      const timed = (words || []).filter(w => (w.start+w.end)/2 >= cue.start && (w.start+w.end)/2 < cue.end && w.text.trim());
      if (timed.length < 2) return shown.length ? [{start:cue.start,end:cue.end,text:shown.join(' ')}] : [];
      return timed.map((w,i) => ({start:w.start,end:w.end,text:timed.length === shown.length ? shown[i] : w.text.trim()}));
    }).sort((a,b) => a.start-b.start);
  }
  const isOut = (clip,token) => {
    const middle = (token.start+token.end)/2;
    return !time.pieces(clip).some(p => middle >= p.start && middle < p.end);
  };

  // Palavras vizinhas viram um intervalo só, com um respiro curto de cada lado.
  function ranges(list,picked) {
    const order = [...new Set(picked)].sort((a,b) => a-b), result = [];
    for (let i = 0; i < order.length; i++) {
      const first = order[i];
      while (order[i+1] === order[i]+1) i++;
      const last = order[i], before = list[first-1], after = list[last+1];
      const gap = (a,b) => Math.min(BREATH,Math.max(0,b-a)/2);
      result.push({start:round(Math.max(0,list[first].start-(before ? gap(before.end,list[first].start) : BREATH))),
        end:round(list[last].end+(after ? gap(list[last].end,after.start) : BREATH))});
    }
    return result;
  }
  function take(clip,gone,newId) {
    let pieces = time.pieces(clip);
    for (const {start,end} of gone) pieces = pieces.flatMap(p => {
      if (end <= p.start || start >= p.end) return [p];
      let parts = [p];
      if (!p.freeze) for (const at of [start,end]) parts = parts.flatMap(x => at > x.start && at < x.end ? time.halves(x,at,newId()) : [x]);
      parts = parts.filter(x => { const middle = (x.start+x.end)/2; return (middle < start || middle > end) && x.end-x.start >= time.MIN_PIECE; });
      // Se o começo saiu, a transição passa para o que sobrou.
      if (parts.length) { parts[0] = {...parts[0],id:p.id}; if (p.transition) parts[0].transition = p.transition; }
      return parts;
    });
    return time.withPieces(clip,pieces);
  }
  const cut = (clip,list,picked,newId) => take(clip,ranges(list,picked),newId);

  // Trecho com ritmo próprio não se mistura com o que volta.
  const plainPace = p => !Object.keys(time.pace(p)).length;
  function restore(clip,list,picked,newId) {
    let pieces = time.pieces(clip).map(p => ({...p}));
    for (let {start,end} of ranges(list,picked)) {
      if (pieces.some(p => p.start <= start && p.end >= end)) continue;
      // Entra depois do trecho que termina mais perto; se não houver, antes do primeiro que vem depois.
      let index = -1;
      const apart = (a,b) => list.some((token,i) => { const middle = (token.start+token.end)/2; return middle > a && middle < b && !picked.includes(i) && !pieces.some(p => middle >= p.start && middle < p.end); });
      pieces.forEach((p,i) => { if (p.end <= end && p.start < start && (index < 0 || p.end > pieces[index].end)) index = i; });
      const at = index >= 0 ? index+1 : Math.max(0,pieces.findIndex(p => p.end > start));
      const before = pieces[at-1], after = pieces[at];
      const added = {id:newId(),start,end};
      if (before && plainPace(before) && before.end <= end && start-before.end < JOIN && !apart(before.end,start)) { added.start = before.start; added.id = before.id; if (before.transition) added.transition = before.transition; }
      if (after && plainPace(after) && after.start >= start && after.start-end < JOIN && !apart(end,after.start)) added.end = after.end;
      pieces.splice(at-(added.id === before?.id ? 1 : 0),(added.id === before?.id ? 1 : 0)+(added.end === after?.end ? 1 : 0),added);
    }
    return time.withPieces(clip,pieces);
  }

  function suggest(clip,list) {
    const live = list.map((token,index) => ({...token,index,key:plain(token.text)})).filter(t => !isOut(clip,t)), found = [];
    for (let i = 0; i < live.length; i++) {
      const token = live[i], next = live[i+1];
      let size = 0;
      for (let n = 6; n && !size; n--) {
        const a = live.slice(i,i+n), b = live.slice(i+n,i+2*n);
        if (b.length === n && a.every((t,k) => t.key && t.key === b[k].key) && b[0].start-a.at(-1).end < 1.5 && a.map(t => t.key).join('').length > 1) size = n;
      }
      if (size) {
        const same = live.slice(i,i+size);
        found.push({type:'repeat',text:same.map(t => t.text).join(' '),at:token.start,picked:same.map(t => t.index)});
        i += size-1;
        continue;
      }
      if (filler.test(heard(token.text))) found.push({type:'filler',text:token.text,at:token.start,picked:[token.index]});
      // Só conta silêncio que ainda está inteiro no corte.
      const from = next && round(token.end+KEEP), to = next && round(next.start-KEEP);
      if (next && next.start-token.end >= PAUSE && time.pieces(clip).some(p => p.start <= from && p.end >= to))
        found.push({type:'pause',text:(next.start-token.end).toFixed(1).replace('.',',')+' s',at:token.end,range:{start:from,end:to}});
    }
    return found;
  }
  function apply(clip,list,chosen,newId) {
    const gone = [...chosen.filter(s => s.range).map(s => s.range),...ranges(list,chosen.flatMap(s => s.picked || []))];
    return {...take(clip,gone,newId),ownPauses:true};
  }
  return {tokens,isOut,cut,restore,suggest,apply};
});
