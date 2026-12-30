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
      const {transition,speed,curve,freeze,reverse,...rest} = p, enter = normalizeTransition(transition), rhythm = pace(p);
      if (rhythm.reverse && p.end-p.start > MAX_REVERSE+EPS) throw new Error('O vídeo ao contrário vale para trechos de até 30 segundos. Divida o trecho antes.');
      return {...rest,start:round(p.start),end:round(p.end),...rhythm,...(enter ? {transition:enter} : {})};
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

  function withPieces(clip,list,least = MIN_CLIP) {
    if (total(list) < least-EPS) throw new Error('Deixe pelo menos um segundo de vídeo no corte.');
    if (list.length > MAX_PIECES) throw new Error('Este corte já tem o máximo de '+MAX_PIECES+' trechos.');
    const next = {...clip,manualBounds:true,start:Math.min(...list.map(p => p.start)),end:Math.max(...list.map(p => p.end))};
    const plain = list.length === 1 && Object.keys(list[0]).every(key => ['id','start','end'].includes(key));
    if (plain) delete next.pieces;
    else next.pieces = list;
    if (next.tracks) next.tracks = rebase(clip.tracks,round(next.start-clip.start));
    return next;
  }

  // Ritmo de um trecho: velocidade, curva de 5 pontos, quadro parado ou ao contrário.
  const RATE = [.25,4], MAX_REVERSE = 30, STEPS = 12;
  const clampRate = n => Math.min(RATE[1],Math.max(RATE[0],n));
  const curveAt = (curve,x) => { const p = x*(curve.length-1), i = Math.min(curve.length-2,Math.floor(p)); return curve[i]+(curve[i+1]-curve[i])*(p-i); };
  function pace(p) {
    if (Number.isFinite(p.freeze) && p.freeze > 0) return {freeze:Math.max(.1,Math.min(10,p.freeze))};
    const result = {};
    if (Array.isArray(p.curve) && p.curve.length === 5 && p.curve.every(Number.isFinite)) result.curve = p.curve.map(clampRate);
    else if (Number.isFinite(p.speed) && p.speed > 0 && p.speed !== 1) result.speed = clampRate(p.speed);
    if (p.reverse === true) result.reverse = true;
    return result;
  }
  // Uma parte da saída guarda `length` quando ele difere do tamanho na gravação.
  const lengthOf = r => r.length ?? r.end-r.start;
  const rateOf = r => r.length === undefined ? 1 : (r.end-r.start)/r.length;
  const outAt = (r,at) => r.length === undefined ? r.outputStart+at-r.start : r.outputStart+(r.reverse ? r.end-at : at-r.start)/rateOf(r);
  const inAt = (r,output) => r.length === undefined ? r.start+output-r.outputStart : r.reverse ? r.end-(output-r.outputStart)*rateOf(r) : r.start+(output-r.outputStart)*rateOf(r);
  // Um intervalo da gravação dentro de uma parte, já na saída.
  const across = (r,from,to) => r.reverse ? {start:outAt(r,to),end:outAt(r,from)} : {start:outAt(r,from),end:outAt(r,to)};

  // As partes tocadas, em ordem de saída. `kept` são as faixas que sobraram das pausas.
  function spans(clip,kept) {
    const result = [];
    const whole = clip.effects?.speed || 1;
    const add = (piece,start,end,rate,extra) => {
      const part = {pieceId:piece.id,start:round(start),end:round(end),outputStart:round(outputStart)};
      if (extra?.freeze || extra?.reverse || rate !== 1) Object.assign(part,{length:extra?.freeze ? extra.freeze : (part.end-part.start)/(clampRate(rate*whole)/whole)},extra);
      result.push(part);
      outputStart += lengthOf(part);
    };
    let outputStart = 0;
    for (const piece of pieces(clip)) {
      const {speed = 1,curve,freeze,reverse} = pace(piece);
      const from = piece.start-clip.start, to = piece.end-clip.start;
      if (freeze) { add(piece,from,to,1,{freeze:freeze*whole}); continue; }
      if (curve) {
        const step = (to-from)/STEPS;
        for (let i = 0; i < STEPS; i++) {
          const at = reverse ? STEPS-1-i : i;
          add(piece,from+at*step,from+(at+1)*step,curveAt(curve,(i+.5)/STEPS),reverse && {reverse:true});
        }
        continue;
      }
      if (reverse) { add(piece,from,to,speed,{reverse:true}); continue; }
      for (const range of kept || [{start:from,end:to}]) {
        const start = Math.max(from,range.start), end = Math.min(to,range.end);
        if (end-start < (kept ? .04 : EPS)) continue;
        add(piece,start,end,speed);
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

  const keep = (clip,kept = null) => spans(clip,kept).map(({pieceId,...range}) => range);
  // Segundos do vídeo pronto que passam abaixo da velocidade normal.
  const slowSeconds = clip => {
    const speed = clip.effects?.speed || 1;
    return round(spans(clip).reduce((sum,r) => sum+(!r.freeze && rateOf(r)*speed < 1-EPS ? lengthOf(r)/speed : 0),0));
  };
  const duration = (clip,kept = null) => round(spans(clip,kept).reduce((sum,r) => sum+lengthOf(r),0));

  function toOutput(clip,time,kept = null) {
    const at = time-clip.start, list = spans(clip,kept);
    const inside = list.filter(r => at >= r.start-EPS && at < r.end-EPS);
    // O fim de um trecho só conta quando nenhum outro começa ali.
    const found = inside.length ? inside : list.filter(r => Math.abs(at-r.end) <= EPS);
    return found.map(r => round(outAt(r,at)));
  }

  // Onde um intervalo da fonte aparece na saída. Uma parte por aparição.
  function mapRange(clip,from,to,kept = null) {
    const parts = [];
    for (const r of spans(clip,kept)) {
      const a = Math.max(from-clip.start,r.start), b = Math.min(to-clip.start,r.end);
      if (b-a < EPS) continue;
      const place = across(r,a,b), start = round(place.start), length = place.end-place.start, last = parts.at(-1);
      const [enter,leave] = r.reverse ? [b,a] : [a,b];
      if (last && Math.abs(last.start+last.length-start) < .002 && Math.abs(last.until-enter) < .002) { last.length = round(last.length+length); last.until = leave; }
      else parts.push({start,length:round(length),until:leave});
    }
    return parts.map(({start,length}) => ({start,length}));
  }

  // Um intervalo da gravação nas partes da exportação. Partes que se emendam contam como uma.
  function appear(keep,from,to) {
    const parts = [];
    for (const r of keep) {
      const a = Math.max(from,r.start), b = Math.min(to,r.end), last = parts.at(-1);
      if (b <= a) continue;
      const place = across(r,a,b), reverse = !!r.reverse;
      if (last && last.reverse === reverse && !r.freeze && !last.freeze && Math.abs(last.end-place.start) < .002 && Math.abs(reverse ? last.from-b : last.to-a) < .002) {
        last.end = place.end;
        if (reverse) last.from = a; else last.to = b;
      } else parts.push({...place,from:a,to:b,reverse,freeze:!!r.freeze});
    }
    return parts;
  }

  function toSource(clip,output,kept = null) {
    const list = spans(clip,kept);
    const range = list.find(r => output < r.outputStart+lengthOf(r)-EPS) || list.at(-1);
    if (!range) return {time:clip.start,pieceId:pieces(clip)[0].id};
    const at = inAt(range,Math.min(range.outputStart+lengthOf(range),Math.max(range.outputStart,output)));
    return {time:round(clip.start+at),pieceId:range.pieceId};
  }

  function change(clip,pieceId,edit) {
    const list = pieces(clip), index = list.findIndex(p => p.id === pieceId);
    if (index < 0) throw new Error('Este trecho não existe mais.');
    return withPieces(clip,list.flatMap((p,i) => i === index ? edit(p) : [p]));
  }

  function split(clip,pieceId,time,newId) {
    const at = round(time);
    return change(clip,pieceId,p => {
      const [before,after] = p.freeze ? [share(p,at)*p.freeze,(1-share(p,at))*p.freeze] : [at-p.start,p.end-at];
      if (before < MIN_PIECE-EPS || after < MIN_PIECE-EPS) throw new Error('Posicione o cursor mais para dentro do trecho.');
      return halves(p,at,newId);
    });
  }
  // Os dois lados de um trecho, na ordem em que tocam.
  function halves(p,at,newId) {
      const {transition,...rest} = p, left = {...p,end:at}, right = {...rest,id:newId,start:at};
      // Quadro parado: os dois lados mostram a mesma imagem e dividem o tempo.
      if (p.freeze) return [still(p,share(p,at)*p.freeze),{...still(rest,(1-share(p,at))*p.freeze),id:newId}];
      if (p.curve) {
        // Cada lado fica com o pedaço da curva que já tinha.
        const x = (at-p.start)/(p.end-p.start), sample = (from,to) => p.curve.map((_,i) => round(curveAt(p.curve,from+(to-from)*i/4)));
        [left.curve,right.curve] = p.reverse ? [sample(1-x,1),sample(0,1-x)] : [sample(0,x),sample(x,1)];
      }
      return p.reverse ? [{...right,id:p.id,...(transition ? {transition} : {})},{...left,id:newId,transition:undefined}].map(({transition,...x}) => transition ? {...x,transition} : x) : [left,right];
  }

  // Para a imagem no instante `time` por `seconds`, com o resto do trecho seguindo depois.
  const stillWidth = seconds => Math.max(MIN_PIECE,seconds*.0625);
  const share = (p,at) => (at-p.start)/(p.end-p.start);
  function still(p,seconds,limit = Infinity) {
    const length = Math.round(Math.max(.1,Math.min(10,seconds))*1000)/1000, width = stillWidth(length), start = Math.max(0,Math.min(p.start,Math.floor((limit-width)*1000)/1000));
    return {...p,start,end:round(start+width),freeze:length};
  }
  function setPace(clip,pieceId,value,limit = Infinity) {
    return change(clip,pieceId,p => {
      const {speed,curve,freeze,reverse,...rest} = p, next = {...rest,...pace(value)};
      if (next.freeze) return [still(next,next.freeze,limit)];
      if (next.reverse && next.end-next.start > MAX_REVERSE+EPS) throw new Error('O vídeo ao contrário vale para trechos de até 30 segundos. Divida o trecho antes.');
      return [next];
    });
  }
  function freeze(clip,pieceId,time,seconds,[stillId,restId],limit = Infinity) {
    const at = round(time);
    return change(clip,pieceId,p => {
      if (p.freeze) throw new Error('Este trecho já está congelado.');
      const held = still({id:stillId,start:at},seconds,limit);
      const before = at-p.start >= MIN_PIECE-EPS, after = p.end-at >= MIN_PIECE-EPS;
      if (!before || !after) return (p.reverse ? !after : !before) ? [held,p] : [p,held];
      const [a,b] = halves(p,at,restId);
      return [a,held,b];
    });
  }

  function trim(clip,pieceId,edge,time,bounds = {start:0,end:Infinity}) {
    return change(clip,pieceId,p => {
      const at = round(Math.min(bounds.end,Math.max(bounds.start,time)));
      return [cutEdge(p,edge,p.freeze ? at : edge === 'start' ? Math.min(at,round(p.end-MIN_PIECE)) : Math.max(at,round(p.start+MIN_PIECE)),bounds.end)];
    });
  }
  // Uma ponta nova, sem mudar o ritmo do que sobra.
  function cutEdge(p,edge,at,limit = Infinity) {
    if (p.freeze) return still(p,p.freeze*(edge === 'start' ? 1-share(p,at) : share(p,at)),limit);
    if (!p.curve || at <= p.start+EPS || at >= p.end-EPS) return {...p,[edge]:at};
    const {curve} = halves(p,at,'').find(side => Math.abs(side[edge]-at) < EPS);
    return {...p,[edge]:at,curve};
  }

  const remove = (clip,ids) => withPieces(clip,pieces(clip).filter(p => !ids.includes(p.id)));
  // Esquerda e direita do que se vê: no reverso, o lado esquerdo é o fim na gravação.
  const cutTo = (side,opposite) => (clip,pieceId,time) => { const p = pieces(clip).find(x => x.id === pieceId); return trim(clip,pieceId,p?.reverse ? opposite : side,time,p); };
  const cutLeft = cutTo('start','end'), cutRight = cutTo('end','start');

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
    const to = Math.min(all,from+length), list = [], seen = new Set();
    for (const span of played(clip,kept)) {
      const a = Math.max(from,span.outputStart), b = Math.min(to,span.outputStart+lengthOf(span));
      if (b-a < (span.length === undefined ? MIN_PIECE : .02)) continue;
      const [start,end] = [inAt(span,a),inAt(span,b)].sort((x,y) => x-y), part = {id:String(list.length),start:round(start),end:round(end)};
      if (span.freeze) Object.assign(part,{end:Math.max(part.end,round(part.start+MIN_PIECE)),freeze:(b-a)/speed});
      else if (span.length !== undefined) Object.assign(part,rateOf(span) !== 1 ? {speed:rateOf(span)} : {},span.reverse ? {reverse:true} : {});
      const enter = list.length && normalizeTransition(pieces(clip).find(p => p.id === span.pieceId)?.transition);
      if (enter && !seen.has(span.pieceId)) part.transition = enter;
      seen.add(span.pieceId);
      if (part.end-part.start >= (span.length === undefined ? MIN_PIECE-EPS : .001)) list.push(part);
    }
    const next = withPieces({...clip,tracks:(clip.tracks || []).flatMap(t => {
      if (t.linked) return [t];
      const start = round(t.start-from/speed), end = round(t.end-from/speed);
      return end < .01 ? [] : [start < 0 ? {...t,start:0,end,offset:round((t.offset || 0)-start)} : {...t,start,end}];
    })},list,0);
    if (from > 0 && next.layout?.title) next.layout = {...next.layout,title:{...next.layout.title,text:''}};
    if (next.effects) next.effects = {...next.effects,...(from > 0 ? {videoIn:0,audioIn:0} : {}),...(to < all-.01 ? {videoOut:0,audioOut:0} : {})};
    return {clip:next,from};
  }

  return {slowSeconds,appear,cutEdge,pace,halves,setPace,freeze,lengthOf,rateOf,outAt,inAt,across,MAX_REVERSE,normalizeTransition,excerpt,rebase,mapRange,pieces,openingRanges,normalize,withPieces,keep,played,locate,duration,toOutput,toSource,split,trim,remove,move,cutLeft,cutRight,insert,MIN_PIECE,MIN_CLIP,MAX_PIECES};
});
