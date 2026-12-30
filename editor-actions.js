// Operações do editor sobre o corte aberto. Alteram o objeto recebido; o estado cuida do desfazer.
(function (factory) {
  const common = typeof module !== 'undefined' && module.exports;
  const api = factory(common ? require('./clip-time') : window.cortesTime,common ? require('./motion') : window.cortesMotion);
  if (common) module.exports = api;
  else window.cortesActions = api;
})(function (time,motion) {
  const round = n => Math.round(n*1000)/1000;
  const speed = clip => clip.effects?.speed || 1;
  function apply(clip,next) {
    Object.assign(clip,next);
    if (!next.pieces) delete clip.pieces;
  }
  const tracksOf = ctx => ctx.scope === 'montage' ? ctx.project.globalTracks ??= [] : ctx.clip.tracks ??= [];
  // O relógio de cada faixa: presa conta na fonte; solta, no vídeo final.
  function trackTime(ctx,track) {
    if (ctx.scope === 'montage') return round(ctx.output);
    return track.linked ? round(source(ctx).time-ctx.clip.start) : round(ctx.output/speed(ctx.clip));
  }
  const source = ctx => time.toSource(ctx.clip,ctx.output,ctx.kept);
  // Cursor no relógio dos pontos do item, e o pedaço desse relógio que o item ocupa.
  function motionTime(ctx,kind,item) {
    if (!item) return {at:0,from:0,length:0};
    const length = item.end-item.start;
    if (kind === 'clip') return {at:round(source(ctx).time),from:item.start,length};
    if (kind === 'track') return {at:round((item.offset || 0)+trackTime(ctx,item)-item.start),from:item.offset || 0,length};
    return {at:round(source(ctx).time-item.start),from:0,length};
  }
  // Apara o começo de um texto ou imagem sem tirar os pontos do lugar no vídeo.
  function trimStart(item,at) {
    motion.shift(item,item.start-at);
    item.start = at;
  }
  function half(item,side) {
    if (!item.anim) return item;
    const {[side]:gone,...anim} = item.anim, {anim:old,...rest} = item;
    return Object.keys(anim).length ? {...rest,anim} : rest;
  }
  const outside = () => { throw new Error('Posicione o cursor dentro do item selecionado.'); };
  const single = ctx => ctx.selection.ids.length === 1 ? ctx.selection.kind : null;

  function split(ctx) {
    const {clip,selection} = ctx, kind = single(ctx), id = selection.ids[0];
    if (kind === 'track') {
      const list = tracksOf(ctx), index = list.findIndex(t => t.id === id), track = list[index];
      if (track.locked) throw new Error('Esta faixa está travada.');
      const at = trackTime(ctx,track);
      if (at-track.start < .05 || track.end-at < .05) outside();
      list.splice(index,1,half({...track,end:at},'out'),{...half(structuredClone(track),'in'),id:ctx.newId(),start:at,offset:round((track.offset || 0)+at-track.start)});
      return 'Dividir faixa';
    }
    const list = kind === 'overlay' ? clip.effects.overlays : kind === 'caption' && clip.customCaptions;
    if (list) {
      const item = list[Number(id)], at = source(ctx).time;
      if (at-item.start < .05 || item.end-at < .05) outside();
      const rest = half(structuredClone(item),'in');
      if (kind === 'overlay') trimStart(rest,at); else rest.start = at;
      list.splice(Number(id),1,half({...item,end:at},'out'),rest);
      return kind === 'overlay' ? 'Dividir elemento' : 'Dividir legenda';
    }
    const at = source(ctx);
    apply(clip,time.split(clip,at.pieceId,at.time,ctx.newId()));
    return 'Dividir trecho';
  }

  // Lugar da legenda, em fração do quadro. Sem posição, volta ao padrão. Sem índice, vale para todas do corte.
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  function placeCaption(clip,pos,{index} = {}) {
    const place = pos && {x:round(clamp(pos.x,.2,.8)),y:round(clamp(pos.y,.05,.95))};
    if (!clip.customCaptions) {
      if (place) clip.captionPos = place; else delete clip.captionPos;
      return;
    }
    clip.customCaptions = clip.customCaptions.map((item,i) => {
      if (index !== undefined && i !== index) return item;
      const {x,...rest} = item;
      return place ? {...rest,x:round(place.x*100),y:round(place.y*100)} : {...rest,y:80};
    });
  }
  function captionPlaceOf(clip,index = 0) {
    const item = clip.customCaptions?.[index];
    return item ? {x:(item.x ?? 50)/100,y:item.y/100} : clip.customCaptions ? null : clip.captionPos || null;
  }
  function spreadCaption(project,clip,index) {
    const place = captionPlaceOf(clip,index);
    for (const other of project.clips) if (other !== clip && !other.exported) placeCaption(other,place);
    if (clip.customCaptions) placeCaption(clip,place);
  }

  function remove(ctx) {
    const {clip,selection:{kind,ids}} = ctx;
    if (kind === 'piece') { apply(clip,time.remove(clip,ids)); return 'Apagar trecho'; }
    if (kind === 'track') {
      const list = tracksOf(ctx);
      if (list.some(t => ids.includes(t.id) && t.locked)) throw new Error('Esta faixa está travada. Destrave para apagar.');
      list.splice(0,list.length,...list.filter(t => !ids.includes(t.id)));
      return 'Apagar faixa';
    }
    if (kind === 'overlay') {
      clip.effects.overlays = clip.effects.overlays.filter((_,i) => !ids.includes(String(i)));
      return 'Apagar elemento';
    }
    if (kind === 'caption') {
      if (clip.customCaptions) clip.customCaptions = clip.customCaptions.filter((_,i) => !ids.includes(String(i)));
      else {
        const edits = new Map(clip.captionEdits || []);
        for (const id of ids) edits.set(Number(id.slice(4)),'');
        clip.captionEdits = [...edits];
      }
      return 'Apagar legenda';
    }
    if (kind === 'cut') {
      const cuts = ctx.project.clips.filter(c => ids.includes(String(c.id)));
      if (cuts.some(c => c.exported)) throw new Error('Este corte já foi exportado.');
      for (const cut of cuts) cut.selected = false;
      return 'Tirar da montagem';
    }
    throw new Error('Selecione um item na linha do tempo para apagar.');
  }

  function cutSide(ctx,side) {
    const {clip} = ctx, kind = single(ctx), id = ctx.selection.ids[0];
    if (kind === 'track') {
      const track = tracksOf(ctx).find(t => t.id === id), at = trackTime(ctx,track);
      if (track.locked) throw new Error('Esta faixa está travada.');
      if (at-track.start < .05 || track.end-at < .05) outside();
      if (side === 'left') Object.assign(track,{start:at,offset:round((track.offset || 0)+at-track.start)});
      else track.end = at;
      return 'Aparar faixa';
    }
    const list = kind === 'overlay' ? clip.effects.overlays : kind === 'caption' && clip.customCaptions;
    const at = source(ctx);
    if (list) {
      const item = list[Number(id)];
      if (at.time-item.start < .05 || item.end-at.time < .05) outside();
      if (side === 'left' && kind === 'overlay') trimStart(item,at.time);
      else item[side === 'left' ? 'start' : 'end'] = at.time;
      return 'Aparar item';
    }
    apply(clip,time[side === 'left' ? 'cutLeft' : 'cutRight'](clip,at.pieceId,at.time));
    return side === 'left' ? 'Apagar à esquerda' : 'Apagar à direita';
  }

  function mark(ctx,edge) {
    const {clip} = ctx, at = source(ctx), list = time.pieces(clip), index = list.findIndex(p => p.id === at.pieceId);
    const kept = edge === 'in' ? list.slice(index) : list.slice(0,index+1);
    const base = kept[edge === 'in' ? 0 : kept.length-1], cut = time.cutEdge(base,(edge === 'in') !== !!base.reverse ? 'start' : 'end',at.time);
    if (cut.end-cut.start < time.MIN_PIECE) {
      if (kept.length < 2) throw new Error('Deixe pelo menos um segundo de vídeo no corte.');
      kept.splice(edge === 'in' ? 0 : kept.length-1,1);
    } else kept.splice(edge === 'in' ? 0 : kept.length-1,1,cut);
    apply(clip,time.withPieces(clip,kept));
    return edge === 'in' ? 'Marcar início' : 'Marcar fim';
  }

  function copy(ctx) {
    const {clip,selection:{kind,ids}} = ctx;
    const all = kind === 'piece' ? time.pieces(clip) : kind === 'track' ? tracksOf(ctx) :
      kind === 'overlay' ? clip.effects.overlays : kind === 'caption' ? clip.customCaptions : null;
    const items = all?.filter((item,i) => ids.includes(kind === 'piece' || kind === 'track' ? item.id : String(i)));
    if (!items?.length) throw new Error(kind === 'caption' ? 'Edite a legenda uma vez para poder copiar.' : 'Selecione um item na linha do tempo para copiar.');
    return {kind,project:ctx.project.id,items:structuredClone(items)};
  }

  function paste(ctx,board) {
    const {clip} = ctx;
    if (!board) throw new Error('Copie um item antes de colar.');
    if (board.project !== ctx.project.id) throw new Error('Este item é de outro projeto.');
    const items = structuredClone(board.items), first = Math.min(...items.map(i => i.start));
    if (board.kind === 'piece') {
      if (items.some(p => p.start < ctx.media.start-.001 || p.end > ctx.media.end+.001)) throw new Error('Este trecho está fora do vídeo disponível para este corte.');
      const ids = items.map(() => ctx.newId()), list = time.pieces(clip);
      apply(clip,time.insert(clip,list.findIndex(p => p.id === source(ctx).pieceId)+1,items,ids));
      return {kind:'piece',ids};
    }
    if (board.kind === 'track') {
      const list = tracksOf(ctx), ids = [];
      for (const item of items) {
        if (ctx.scope === 'montage') item.linked = false;
        const at = round(trackTime(ctx,item)+item.start-first);
        ids.push(ctx.newId());
        list.push({...item,id:ids.at(-1),end:round(at+item.end-item.start),start:at,locked:false});
      }
      return {kind:'track',ids};
    }
    const at = source(ctx).time, moved = items.map(item => ({...item,start:round(at+item.start-first),end:round(at+item.end-first)}));
    let list;
    if (board.kind === 'overlay') list = (clip.effects ??= {overlays:[]}).overlays ??= [];
    else list = clip.customCaptions ??= [];
    list.push(...moved);
    return {kind:board.kind,ids:moved.map((_,i) => String(list.length-moved.length+i))};
  }

  function marker(ctx) {
    const at = source(ctx).time, list = ctx.clip.markers ??= [];
    const near = list.findIndex(m => Math.abs(m.time-at) < .05);
    if (near >= 0) { list.splice(near,1); return 'Tirar marcador'; }
    list.push({id:ctx.newId(),time:at,label:''});
    return 'Marcador';
  }

  return {motionTime,trimStart,placeCaption,captionPlaceOf,spreadCaption,apply,split,remove,cutSide,mark,copy,paste,marker};
});
