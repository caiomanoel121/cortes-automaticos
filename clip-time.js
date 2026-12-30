// Trechos de um corte e conversão entre tempo da fonte e tempo de saída (antes da velocidade).
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesTime = api;
})(function () {
  const MIN_PIECE = .1, MIN_CLIP = 1, MAX_PIECES = 200, EPS = 1e-6;
  const round = n => Math.round(n*1000)/1000;
  const total = list => list.reduce((sum,p) => sum+p.end-p.start,0);

  function openingRanges(clip) {
    const hook = clip.teaser;
    if (clip.manualBounds || clip.faceTrack || !hook ||
        !(clip.start < hook.start && hook.start < hook.end && hook.end < clip.end)) return null;
    return [{start:hook.start,end:hook.end},{start:clip.start,end:hook.start},{start:hook.end,end:clip.end}];
  }

  function pieces(clip) {
    if (clip.pieces?.length) return clip.pieces;
    return (openingRanges(clip) || [{start:clip.start,end:clip.end}]).map((r,i) => ({id:String(i),...r}));
  }

  // Entrada de um trecho a partir do anterior.
  function normalizeTransition(value) {
    return ['fade','slide','zoom','wipe'].includes(value?.type) ? {type:value.type,seconds:Math.max(.1,Math.min(3,Number.isFinite(value.seconds) ? value.seconds : .5))} : undefined;
  }

  function normalize(value) {
    if (value == null) return undefined;
    const invalid = () => { throw new Error('Os trechos deste corte estão inválidos.'); };
    if (!Array.isArray(value) || !value.length || value.length > MAX_PIECES) invalid();
    const ids = new Set();
    const list = value.map(p => {
      if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 64 || ids.has(p.id) ||
          !Number.isFinite(p.start) || !Number.isFinite(p.end) || p.start < 0 || p.end-p.start < MIN_PIECE-EPS) invalid();
      ids.add(p.id);
      const {transition,...rest} = p, enter = normalizeTransition(transition);
      return {...rest,start:round(p.start),end:round(p.end),...(enter ? {transition:enter} : {})};
    });
    if (total(list) < MIN_CLIP-EPS) invalid();
    return list;
  }

  // Os tempos das faixas presas contam do início do corte: se ele muda, elas continuam na mesma fala.
  function rebase(tracks,shift) {
    if (!tracks?.length || !shift) return tracks;
    return tracks.flatMap(t => {
      if (!t.linked) return [t];
      const start = round(t.start-shift), end = round(t.end-shift);
      if (end < .01) return [];
      return [start < 0 ? {...t,start:0,end,offset:round((t.offset || 0)-start)} : {...t,start,end}];
    });
  }

  function withPieces(clip,list) {
    if (total(list) < MIN_CLIP-EPS) throw new Error('Deixe pelo menos um segundo de vídeo no corte.');
    if (list.length > MAX_PIECES) throw new Error('Este corte já tem o máximo de '+MAX_PIECES+' trechos.');
    const next = {...clip,manualBounds:true,start:Math.min(...list.map(p => p.start)),end:Math.max(...list.map(p => p.end))};
    const plain = list.length === 1 && Object.keys(list[0]).every(key => ['id','start','end'].includes(key));
    if (plain) delete next.pieces;
    else next.pieces = list;
    if (next.tracks) next.tracks = rebase(clip.tracks,round(next.start-clip.start));
    return next;
  }

  // As partes tocadas, em ordem de saída. `kept` são as faixas que sobraram das pausas.
  function spans(clip,kept) {
    const result = [];
    let outputStart = 0;
    for (const piece of pieces(clip)) {
      const from = piece.start-clip.start, to = piece.end-clip.start;
      for (const range of kept || [{start:from,end:to}]) {
        const start = Math.max(from,range.start), end = Math.min(to,range.end);
        if (end-start < (kept ? .04 : EPS)) continue;
        result.push({pieceId:piece.id,start:round(start),end:round(end),outputStart:round(outputStart)});
        outputStart += end-start;
      }
    }
    return result;
  }

  // Os mesmos trechos no tempo da fonte, para tocar.
  const played = (clip,kept = null) => spans(clip,kept).map(r => ({...r,start:round(clip.start+r.start),end:round(clip.start+r.end)}));
  // Trecho tocado que contém o instante; numa parte apagada, o próximo na fonte; depois do fim, o primeiro.
  function locate(clip,time,kept = null) {
    const list = played(clip,kept);
    let index = list.findIndex(r => time >= r.start-EPS && time < r.end-.025);
    if (index >= 0) return {index,time,range:list[index]};
    index = list.reduce((best,r,i) => r.start > time && (best < 0 || r.start < list[best].start) ? i : best,-1);
    index = Math.max(0,index);
    return {index,time:list[index]?.start ?? clip.start,range:list[index]};
  }

  const keep = (clip,kept = null) => spans(clip,kept).map(({start,end,outputStart}) => ({start,end,outputStart}));
  const duration = (clip,kept = null) => round(total(spans(clip,kept)));

  function toOutput(clip,time,kept = null) {
    const at = time-clip.start, list = spans(clip,kept);
    const inside = list.filter(r => at >= r.start-EPS && at < r.end-EPS);
    // O fim de um trecho só conta quando nenhum outro começa ali.
    const found = inside.length ? inside : list.filter(r => Math.abs(at-r.end) <= EPS);
    return found.map(r => round(r.outputStart+at-r.start));
  }

  // Onde um intervalo da fonte aparece na saída. Uma parte por aparição.
  function mapRange(clip,from,to,kept = null) {
    const parts = [];
    for (const r of spans(clip,kept)) {
      const a = Math.max(from-clip.start,r.start), b = Math.min(to-clip.start,r.end);
      if (b-a < EPS) continue;
      const start = round(r.outputStart+a-r.start), last = parts.at(-1);
      if (last && Math.abs(last.start+last.length-start) < .002 && Math.abs(last.until-a) < .002) { last.length = round(last.length+b-a); last.until = b; }
      else parts.push({start,length:round(b-a),until:b});
    }
    return parts.map(({start,length}) => ({start,length}));
  }

  function toSource(clip,output,kept = null) {
    const list = spans(clip,kept);
    const range = list.find(r => output < r.outputStart+r.end-r.start-EPS) || list.at(-1);
    if (!range) return {time:clip.start,pieceId:pieces(clip)[0].id};
    const inside = Math.min(range.end-range.start,Math.max(0,output-range.outputStart));
    return {time:round(clip.start+range.start+inside),pieceId:range.pieceId};
  }

  function change(clip,pieceId,edit) {
    const list = pieces(clip), index = list.findIndex(p => p.id === pieceId);
    if (index < 0) throw new Error('Este trecho não existe mais.');
    return withPieces(clip,list.flatMap((p,i) => i === index ? edit(p) : [p]));
  }

  function split(clip,pieceId,time,newId) {
    const at = round(time);
    return change(clip,pieceId,p => {
      if (at-p.start < MIN_PIECE-EPS || p.end-at < MIN_PIECE-EPS) throw new Error('Posicione o cursor mais para dentro do trecho.');
      const {transition,...rest} = p;
      return [{...p,end:at},{...rest,id:newId,start:at}];
    });
  }

  function trim(clip,pieceId,edge,time,bounds = {start:0,end:Infinity}) {
    return change(clip,pieceId,p => {
      const at = round(Math.min(bounds.end,Math.max(bounds.start,time)));
      const next = {...p,[edge]:edge === 'start' ? Math.min(at,round(p.end-MIN_PIECE)) : Math.max(at,round(p.start+MIN_PIECE))};
      return [next];
    });
  }

  const remove = (clip,ids) => withPieces(clip,pieces(clip).filter(p => !ids.includes(p.id)));
  const cutLeft = (clip,pieceId,time) => trim(clip,pieceId,'start',time,pieces(clip).find(p => p.id === pieceId));
  const cutRight = (clip,pieceId,time) => trim(clip,pieceId,'end',time,pieces(clip).find(p => p.id === pieceId));

  function move(clip,pieceId,index) {
    const list = pieces(clip).slice(), from = list.findIndex(p => p.id === pieceId);
    if (from < 0) throw new Error('Este trecho não existe mais.');
    const [piece] = list.splice(from,1);
    list.splice(index,0,piece);
    return withPieces(clip,list);
  }

  function insert(clip,index,added,newIds) {
    const list = pieces(clip).slice();
    list.splice(index,0,...added.map((p,i) => ({...p,id:newIds[i]})));
    return withPieces(clip,list);
  }

  // Um pedaço do corte em volta de um instante da saída, para renderizar só ele.
  function excerpt(clip,at,seconds,kept = null) {
    const speed = clip.effects?.speed || 1, all = duration(clip,kept), length = Math.min(all,seconds*speed);
    let from = Math.max(0,Math.min(at-length/2,all-length));
    // O título de abertura dura 4 s: ou aparece inteiro, ou não aparece.
    if (from > 0 && from < 4) from = at < length ? 0 : Math.min(4,all);
    from = round(from);
    const to = Math.min(all,from+length), list = [];
    for (const span of played(clip,kept)) {
      const a = Math.max(from,span.outputStart), b = Math.min(to,span.outputStart+span.end-span.start);
      if (b-a >= MIN_PIECE) list.push({id:String(list.length),start:round(span.start+a-span.outputStart),end:round(span.start+b-span.outputStart)});
    }
    const next = withPieces({...clip,tracks:(clip.tracks || []).flatMap(t => {
      if (t.linked) return [t];
      const start = round(t.start-from/speed), end = round(t.end-from/speed);
      return end < .01 ? [] : [start < 0 ? {...t,start:0,end,offset:round((t.offset || 0)-start)} : {...t,start,end}];
    })},list);
    if (from > 0 && next.layout?.title) next.layout = {...next.layout,title:{...next.layout.title,text:''}};
    if (next.effects) next.effects = {...next.effects,...(from > 0 ? {videoIn:0,audioIn:0} : {}),...(to < all-.01 ? {videoOut:0,audioOut:0} : {})};
    return {clip:next,from};
  }

  return {normalizeTransition,excerpt,rebase,mapRange,pieces,openingRanges,normalize,withPieces,keep,played,locate,duration,toOutput,toSource,split,trim,remove,move,cutLeft,cutRight,insert,MIN_PIECE,MIN_CLIP,MAX_PIECES};
});
