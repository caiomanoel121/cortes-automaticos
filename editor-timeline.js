// Linha do tempo do editor. As contas ficam em funções puras; o desenho só existe na tela.
(function (factory) {
  const common = typeof module !== 'undefined' && module.exports;
  const api = factory(common ? require('./clip-time') : window.cortesTime);
  if (common) module.exports = api;
  else window.cortesTimeline = api;
})(function (time) {
  const LANES = ['video','caption','text','media','audio'];
  const round = n => Math.round(n*1000)/1000;
  const trackLane = track => track.kind === 'audio' ? 'audio' : 'media';

  function layout(project,clip,scope,{kept = null,cues = [],lengthOf} = {}) {
    const items = [];
    const add = (lane,kind,id,left,width,label,extra) => items.push({lane,kind,id:String(id),left:round(left),width:round(width),label,...extra});
    if (scope === 'montage') {
      let left = 0;
      for (const cut of project.clips) {
        if (!cut.selected) continue;
        const width = lengthOf(cut);
        add('video','cut',cut.id,left,width,cut.title || 'Corte',{locked:!!cut.exported});
        left += width;
      }
      for (const t of project.globalTracks || []) add(trackLane(t),'track',t.id,t.start,t.end-t.start,t.name,{locked:!!t.locked});
    } else if (clip) {
      const speed = clip.effects?.speed || 1, locked = !!clip.exported;
      const mapped = (lane,kind,id,from,to,label,extra) => time.mapRange(clip,from,to,kept)
        .forEach((part,index) => add(lane,kind,id,part.start/speed,part.length/speed,label,{locked,part:index,...extra}));
      const spans = time.played(clip,kept);
      time.pieces(clip).forEach((piece,index) => {
        const own = spans.filter(s => s.pieceId === piece.id);
        if (own.length) add('video','piece',piece.id,own[0].outputStart/speed,own.reduce((sum,s) => sum+time.lengthOf(s),0)/speed,'Trecho '+(index+1)+rhythm(piece),{locked,start:piece.start,end:piece.end});
      });
      if (clip.customCaptions) clip.customCaptions.forEach((c,i) => mapped('caption','caption',i,c.start,c.end,c.text || 'Sem texto'));
      else {
        const edits = new Map(clip.captionEdits || []);
        for (const cue of cues) {
          const text = edits.get(cue.id) ?? cue.original ?? cue.text;
          if (text) mapped('caption','caption','cue:'+cue.id,cue.start,cue.end,text);
        }
      }
      (clip.effects?.overlays || []).forEach((o,i) => mapped(o.kind === 'text' ? 'text' : 'media','overlay',i,o.start,o.end,
        o.kind === 'text' ? o.text || 'Texto' : o.kind === 'image' ? 'Imagem' : 'Forma'));
      const total = time.duration(clip,kept)/speed;
      for (const t of clip.tracks || []) {
        const extra = {locked:locked || !!t.locked,muted:!!t.muted,hidden:!!t.hidden};
        if (t.linked) mapped(trackLane(t),'track',t.id,clip.start+t.start,clip.start+t.end,t.name,extra);
        else if (t.start < total) add(trackLane(t),'track',t.id,t.start,Math.min(total,t.end)-t.start,t.name,extra);
      }
    }
    return items.sort((a,b) => LANES.indexOf(a.lane)-LANES.indexOf(b.lane));
  }

  function snap(at,points,distance) {
    let point = null, best = distance;
    for (const p of points) if (Math.abs(p-at) < best) { best = Math.abs(p-at); point = p; }
    return {time:point ?? at,point};
  }

  function select(selection,item,items,{ctrl,shift} = {}) {
    const same = selection.kind === item.kind && selection.ids.length;
    if (!same || !ctrl && !shift) return {kind:item.kind,ids:[item.id]};
    if (shift) {
      const order = [...new Set(items.filter(i => i.kind === item.kind).map(i => i.id))];
      const [a,b] = [order.indexOf(selection.ids[0]),order.indexOf(item.id)].sort((x,y) => x-y);
      const range = order.slice(a,b+1);
      return {kind:item.kind,ids:[selection.ids[0],...range.filter(id => id !== selection.ids[0])]};
    }
    const ids = selection.ids.includes(item.id) ? selection.ids.filter(id => id !== item.id) : [...selection.ids,item.id];
    return ids.length ? {kind:item.kind,ids} : {kind:'clip',ids:[]};
  }

  // Linhas dentro de uma faixa: itens que se cruzam não ficam um sobre o outro.
  function rows(items) {
    const ends = [], result = [];
    const order = items.map((_,i) => i).sort((a,b) => items[a].left-items[b].left);
    for (const i of order) {
      let row = ends.findIndex(end => end <= items[i].left+.001);
      if (row < 0) row = ends.length;
      ends[row] = items[i].left+items[i].width;
      result[i] = row;
    }
    return result;
  }

  // Leva um ponto da linha do tempo para outro lugar e devolve o tempo na gravação.
  // Se o trecho vizinho volta no tempo, segue em linha reta.
  const rhythm = p => p.freeze ? ' · parado' : (p.curve ? ' · curva' : p.speed ? ' · '+String(p.speed).replace('.',',')+'×' : '')+(p.reverse ? ' · ao contrário' : '');
  function travel(source,at,delta,rate,edge) {
    const nudge = edge === 'end' ? .001 : 0, from = source(at-nudge)+nudge, to = source(at+delta-nudge)+nudge;
    const straight = (to-from)*delta < 0;
    return Math.round((straight ? from+delta*rate : to)*1e6)/1e6;
  }

  // Pontos por segundo. O cursor fica no meio, então o zoom mínimo cabe na metade direita.
  function fit(width,total,wanted) {
    const least = Math.max(80,width/2-40)/total, most = Math.max(least,240);
    return {least,most,scale:Math.min(most,Math.max(least,wanted ?? least))};
  }

  return {LANES,layout,snap,select,rows,travel,fit};
});
