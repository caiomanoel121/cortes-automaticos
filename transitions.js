// Transições: o último quadro do trecho anterior sai por cima do começo do próximo. A duração não muda.
(function (factory) {
  const common = typeof module !== 'undefined' && module.exports;
  const api = factory(common ? require('./clip-time') : window.cortesTime);
  if (common) module.exports = api;
  else window.cortesTransitions = api;
})(function (time) {
  const NAMES = {fade:'Dissolver',slide:'Deslizar',zoom:'Zoom',wipe:'Varrer'}, TYPES = Object.keys(NAMES), FRAMES = 30;
  const round = n => Math.round(n*1000)/1000;

  // Tempos em segundos do vídeo final; `from` é o fim do trecho anterior na gravação.
  const list = (clip,kept = null) => fromSpans(clip,time.played(clip,kept));
  // A exportação já tem as partes, sem o nome do trecho: ele sai da ordem.
  function fromKeep(clip,keep) {
    const all = time.pieces(clip);
    let index = 0, last = null, before = null;
    return fromSpans(clip,keep.map(range => {
      const start = clip.start+range.start, end = clip.start+range.end;
      const fits = p => start >= p.start-.002 && end <= p.end+.002;
      // Passos de uma curva ao contrário andam para trás dentro do mesmo trecho.
      const step = range.reverse && before !== null && Math.abs(end-before) < .002;
      if (last !== null && start < last-.002 && !step && index < all.length-1) index++;
      before = range.reverse ? start : null;
      while (index < all.length-1 && !fits(all[index])) index++;
      last = end;
      return {pieceId:all[index].id,start,end,outputStart:range.outputStart,...(range.length === undefined ? {} : {length:range.length,reverse:range.reverse,freeze:range.freeze})};
    }));
  }
  function fromSpans(clip,spans) {
    const speed = clip.effects?.speed || 1, all = time.pieces(clip), groups = [];
    for (const span of spans) {
      const last = groups.at(-1);
      // Último instante mostrado: no reverso é o começo; no congelado, o próprio quadro.
      const length = time.lengthOf(span), end = span.reverse || span.freeze ? round(span.start+.04) : span.end;
      if (last?.id === span.pieceId) { last.length += length; last.end = end; }
      else groups.push({id:span.pieceId,at:span.outputStart,length,end});
    }
    return groups.flatMap((group,i) => {
      const chosen = i && time.normalizeTransition(all.find(p => p.id === group.id)?.transition);
      if (!chosen) return [];
      const seconds = round(Math.min(chosen.seconds,Math.min(groups[i-1].length,group.length)/2/speed));
      return seconds < .05 ? [] : [{at:round(group.at/speed),seconds,type:chosen.type,from:groups[i-1].end}];
    });
  }

  // Desenha `tail` (o quadro que sai) por cima do que já está no canvas. `p` vai de 0 a 1.
  function paint(ctx,type,p,tail,width,height) {
    if (p < 0 || p >= 1) return;
    const e = p*p*(3-2*p);
    ctx.save();
    if (type === 'fade' || type === 'zoom') ctx.globalAlpha = 1-p;
    if (type === 'zoom') { const s = 1+.5*e; ctx.drawImage(tail,width*(1-s)/2,height*(1-s)/2,width*s,height*s); }
    else {
      if (type === 'wipe') { ctx.beginPath(); ctx.rect(width*e,0,width*(1-e),height); ctx.clip(); }
      ctx.drawImage(tail,type === 'slide' ? -width*e : 0,0,width,height);
    }
    ctx.restore();
  }

  // Um quadro por transição. O último da parte lida é o último antes do corte.
  async function prepare(items,{file,clipStart = 0,folder,base,ffmpeg,runVideo}) {
    const result = [];
    for (const [i,item] of items.entries()) {
      const until = clipStart+item.from, start = Math.max(0,until-.6), name = require('node:path').join(folder,base+'_passagem_'+i+'.png');
      await runVideo(ffmpeg,['-v','error','-y','-ss',start.toFixed(3),'-t',(until-start-.002).toFixed(3),'-i',file,'-an','-update','1',name],() => {});
      result.push({...item,file:name});
    }
    return result;
  }
  function filters(parts,source,items,firstInput,shape = '') {
    items.forEach((item,i) => {
      const {type,at,seconds} = item, id = firstInput+i, next = '[passed'+id+']';
      const p = 'clip((t-'+at.toFixed(6)+')/'+seconds.toFixed(6)+',0,1)', ease = 'st(0,'+p+');st(1,ld(0)*ld(0)*(3-2*ld(0)));';
      const chain = [shape+'format=rgba','loop=loop=-1:size=1','setpts=N/('+FRAMES+'*TB)','trim=duration='+seconds.toFixed(6),'setpts=PTS+'+at.toFixed(6)+'/TB'];
      if (type === 'fade' || type === 'zoom') chain.push('fade=t=out:alpha=1:st='+at.toFixed(6)+':d='+seconds.toFixed(6));
      let x = '0', y = '0';
      if (type === 'zoom') {
        chain.push("scale=w='"+ease+"2*trunc(iw*(1+0.5*ld(1))/2)':h='"+ease+"2*trunc(ih*(1+0.5*ld(1))/2)':eval=frame");
        x = '(W-w)/2'; y = '(H-h)/2';
      }
      if (type === 'slide') x = ease+'-W*ld(1)';
      if (type === 'wipe') {
        // Corta a parte que já saiu e põe o resto no mesmo lugar.
        chain.push('pad=iw*2:ih:0:0:color=black@0',"crop=w=iw/2:h=ih:y=0:x='"+ease+"iw/2*ld(1)'");
        x = ease+'floor(W*ld(1))';
      }
      parts.push('['+id+':v]'+chain.join(',')+'[pass'+id+']',
        source+'[pass'+id+"]overlay=x='"+x+"':y='"+y+"':eval=frame:eof_action=pass:enable='gte(t,"+at.toFixed(6)+')*lt(t,'+(at+seconds).toFixed(6)+")'"+next);
      source = next;
    });
    return source;
  }
  return {NAMES,TYPES,list,fromKeep,paint,prepare,filters};
});
