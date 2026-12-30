// Painel e prévia das transições entre trechos e entre cortes da montagem.
(() => {
  'use strict';
  const X = window.cortesTransitions, T = window.cortesTime, A = window.cortesActions, panel = $('#transition-panel');
  const video = Object.assign(document.createElement('video'),{muted:true,preload:'auto'}), tails = new Map(), LIMIT = 12;
  let waiting = null;

  // Quadro parado do fim do trecho anterior, lido em um segundo player.
  function capture() {
    if (!waiting || video.seeking || video.readyState < 2) return;
    const {key,time,src} = waiting;
    if (video.dataset.src !== src) return;
    if (Math.abs(video.currentTime-time) > .05) { video.currentTime = time; return; }
    const still = document.createElement('canvas');
    still.width = video.videoWidth; still.height = video.videoHeight;
    if (!still.width) return;
    still.getContext('2d').drawImage(video,0,0);
    while (tails.size >= LIMIT) tails.delete(tails.keys().next().value);
    tails.set(key,still);
    waiting = null;
    window.cortesEditor?.repaint();
  }
  for (const type of ['seeked','loadeddata','canplay']) video.addEventListener(type,capture);
  function tail(from) {
    const src = draftVideo.getAttribute('src'), time = Math.max(0,from-draftMediaStart-.04), key = src+'/'+time.toFixed(2);
    if (!src || tails.has(key)) return tails.get(key);
    if (waiting?.key !== key) {
      waiting = {key,time,src};
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; }
      capture();
    }
    return null;
  }
  const items = c => T.pieces(c).some(p => p.transition) ? X.list(c,c.ownPauses ? null : draftKept(c)) : [];
  const mixed = document.createElement('canvas');
  // Devolve o quadro já com a passagem, ou o próprio quadro.
  function frame(source,c,seconds) {
    const all = source && c ? items(c) : [];
    // Prepara a próxima antes de chegar nela.
    const item = all.find(t => seconds < t.at+t.seconds && seconds > t.at-2), still = item && tail(item.from);
    if (!still || seconds < item.at) return source;
    const w = source.videoWidth, h = source.videoHeight;
    if (!w) return source;
    if (mixed.width !== w || mixed.height !== h) { mixed.width = w; mixed.height = h; }
    const ctx = mixed.getContext('2d');
    ctx.drawImage(source,0,0,w,h);
    X.paint(ctx,item.type,(seconds-item.at)/item.seconds,still,w,h);
    return mixed;
  }

  function target() {
    const c = draftProject?.clips[draftIndex], {kind,ids} = cortesStore.selection;
    if (!c || !ids.length) return null;
    if (kind === 'cut') {
      const list = draftProject.clips.filter(x => x.selected), at = list.findIndex(x => String(x.id) === ids[0]);
      return at < 0 ? null : {kind,id:list[at].id,first:!at,value:list[at].transition,locked:list[at].exported};
    }
    if (kind !== 'piece') return null;
    const list = T.pieces(c), at = list.findIndex(p => p.id === ids[0]);
    return at < 0 ? null : {kind,id:ids[0],first:!at,value:list[at].transition,locked:c.exported};
  }
  function put(value,everywhere) {
    const now = target();
    if (!now) return;
    const clean = T.normalizeTransition(value), mark = (item,first) => {
      const {transition,...rest} = item;
      return clean && !first ? {...rest,transition:{...clean}} : rest;
    };
    cortesScreen.run(ctx => {
      if (now.kind === 'piece') {
        const list = T.pieces(ctx.clip).map((p,i) => everywhere || p.id === now.id ? mark(p,!i) : p);
        A.apply(ctx.clip,T.withPieces(ctx.clip,list));
      } else {
        const list = ctx.project.clips.filter(x => x.selected);
        list.forEach((cut,i) => { if ((everywhere || cut.id === now.id) && !cut.exported) { if (clean && i) cut.transition = {...clean}; else delete cut.transition; } });
      }
      return 'Transição';
    });
  }
  function draw() {
    const now = target();
    if (!now) return panel.replaceChildren();
    if (now.first) {
      panel.textContent = now.kind === 'cut' ? 'O primeiro corte não tem transição de entrada.' : 'Divida o vídeo para pôr uma transição entre os trechos.';
      return;
    }
    const focus = panel.contains(document.activeElement) ? document.activeElement.dataset.part : null;
    const labelled = (text,input,part) => { const label = document.createElement('label'); input.dataset.part = part; input.disabled = !!now.locked; label.append(text,input); return label; };
    const type = document.createElement('select');
    type.append(new Option('Nenhuma',''),...X.TYPES.map(id => new Option(X.NAMES[id],id)));
    type.value = now.value?.type || '';
    const seconds = Object.assign(document.createElement('input'),{type:'number',min:.1,max:3,step:.1,value:now.value?.seconds || .5});
    const read = () => type.value ? {type:type.value,seconds:Number.isFinite(seconds.valueAsNumber) ? seconds.valueAsNumber : .5} : null;
    type.onchange = seconds.onchange = () => put(read());
    const nodes = [labelled('Transição de entrada',type,'type')];
    if (now.value) nodes.push(labelled('Duração (s)',seconds,'seconds'));
    const all = Object.assign(document.createElement('button'),{type:'button',className:'secondary',textContent:'Usar em todas as passagens',disabled:!!now.locked,onclick:() => put(read(),true)});
    all.dataset.part = 'all';
    nodes.push(all);
    if (now.kind === 'cut' && now.value) nodes.push(Object.assign(document.createElement('p'),{className:'view-hint',textContent:'A passagem entre cortes aparece no vídeo exportado.'}));
    panel.replaceChildren(...nodes);
    if (focus) panel.querySelector('[data-part="'+focus+'"]')?.focus({preventScroll:true});
  }
  cortesStore.subscribe(() => queueMicrotask(draw));
  window.cortesTransitionView = {frame,draw};
})();
