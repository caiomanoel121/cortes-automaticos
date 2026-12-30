// Une a tela do editor: seleção, barra de ferramentas, painel que sobe, linha do tempo, menus e atalhos.
(() => {
  'use strict';
  const T = window.cortesTime, A = window.cortesActions, L = window.cortesTimeline, K = window.cortesKeys;
  const {DOCK,ICONS,kindOf} = window.cortesInspector;
  const store = cortesStore, FRAME = 1/30;
  const scroll = $('#timeline-scroll'), body = $('#timeline-body'), ruler = $('#timeline-ruler');
  const lanes = $('#timeline-lanes'), head = $('#clip-playhead'), zoom = $('#timeline-zoom');
  const dock = $('#editor-dock'), sheet = $('#editor-sheet'), library = $('#editor-library');
  const names = {video:'Vídeo',caption:'Legenda',text:'Texto',media:'Mídia',audio:'Áudio'};
  let items = [], total = 1, scale = 1, drag, board, shown, waves = false, frame, focused, group = null, dockKey;
  // Escala pedida em cada modo: o corte abre com blocos legíveis e a montagem abre inteira.
  const wanted = {clip:80,montage:null};
  let limits = {least:1,most:240}, placed = 0, sliding = false, idle, asked, opened;

  const clip = () => draftProject?.clips[draftIndex];
  const speed = (c = clip()) => c?.effects?.speed || 1;
  const montage = () => store.scope === 'montage';
  const locked = () => !clip() || draftSubmitting || store.busy || jobPollActive || clip().exported && !montage();
  const say = text => { $('#draft-message').textContent = text; };

  // Onde o corte aberto começa na montagem.
  function offset() {
    let at = 0;
    for (const c of draftProject.clips) {
      if (c === clip()) return at;
      if (c.selected) at += draftLength(c);
    }
    return 0;
  }
  const position = () => draftOutput(clip())/speed()+(montage() ? offset() : 0);
  function context() {
    const c = clip();
    return {project:draftProject,clip:c,scope:store.scope,selection:store.selection,kept:draftKept(c),
      output:montage() ? position() : draftOutput(c),cues:previewCues,media:draftMediaBounds(c),newId:() => crypto.randomUUID()};
  }

  function seek(at) {
    draftVideo.pause();
    window.studio5?.stop();
    at = Math.max(0,Math.min(total,at));
    if (montage()) {
      let from = 0;
      const list = draftProject.clips.filter(c => c.selected);
      const target = list.find(c => { const inside = at < from+draftLength(c); if (!inside) from += draftLength(c); return inside; }) || list.at(-1);
      if (!target) return;
      if (target !== clip()) openCut(target);
      if (at >= from+draftLength(target)) from = at-draftLength(target);
      at -= from;
    }
    if (draftPreviewMode.value !== 'clip') { draftPreviewMode.value = 'clip'; draftPreviewMode.onchange(); }
    seekDraftOutput(at*speed());
    window.cortesEditor?.updateTimeline();
    tick();
  }
  function openCut(target) {
    draftIndex = draftProject.clips.indexOf(target);
    loadDraftClip();
    renderDraftCuts();
  }

  // Recarrega o corte depois de uma mudança, sem tirar o cursor do lugar.
  function reload(at = draftOutput(clip())) {
    loadDraftClip();
    renderDraftCuts();
    seekDraftOutput(Math.min(at,T.duration(clip(),draftKept(clip()))));
  }

  function run(change,{keep = true} = {}) {
    if (locked()) return say(clip()?.exported ? 'Este corte já foi exportado. Duplique para editar.' : 'Aguarde a mudança anterior terminar.');
    draftVideo.pause();
    const ctx = context(), at = draftOutput(clip());
    let label;
    try {
      store.edit('Editar',() => label = change(ctx));
      say('');
      if (keep) settle();
      reload(at);
    } catch (error) { say(error.message); }
    return label;
  }
  // Depois de apagar ou dividir, a seleção some se o item não existe mais.
  function settle() {
    const {kind,ids} = store.selection;
    if (kind !== 'piece' || !ids.every(id => T.pieces(clip()).some(p => p.id === id))) store.select({kind:'clip',ids:[]});
  }
  const needsClip = () => {
    if (!montage() || store.selection.kind === 'track') return true;
    say('Abra o corte para editar os trechos. Dê dois cliques nele na linha do tempo.');
    return false;
  };

  const actions = {
    play() { if (montage()) window.studio5.toggle(); else $('#clip-toggle-play').click(); },
    split() { if (needsClip()) run(A.split); },
    'cut-left'() { if (needsClip()) { const at = position(); run(ctx => A.cutSide(ctx,'left')); if (!montage() && store.selection.kind !== 'track') back(at); } },
    'cut-right'() { if (needsClip()) run(ctx => A.cutSide(ctx,'right')); },
    delete() {
      if (montage() && store.selection.kind === 'cut' && draftProject.clips.filter(c => c.selected).length <= store.selection.ids.length) return say('A montagem precisa de pelo menos um corte.');
      run(A.remove);
    },
    copy() { try { board = A.copy(context()); say('Copiado.'); } catch (error) { say(error.message); } },
    paste() {
      if (montage() && board?.kind !== 'track') return say('Abra o corte para colar este item.');
      let pasted;
      run(ctx => { pasted = A.paste(ctx,board); return 'Colar'; },{keep:false});
      if (pasted) select(pasted.kind,pasted.ids);
    },
    undo:() => stepEditor(false),
    redo:() => stepEditor(true),
    'frame-back'() { seek(position()-FRAME); },
    'frame-forward'() { seek(position()+FRAME); },
    'second-back'() { seek(position()-1); },
    'second-forward'() { seek(position()+1); },
    'mark-in'() { if (needsClip()) { run(ctx => A.mark(ctx,'in')); seek(montage() ? offset() : 0); } },
    'mark-out'() { if (needsClip()) run(ctx => A.mark(ctx,'out')); },
    marker() { if (needsClip()) run(A.marker); },
    'pick-piece'() { const item = under('piece'); if (item) store.select({kind:'piece',ids:[item.id]}); },
    'pick-caption'() { const item = under('caption'); store.select({kind:'caption',ids:item ? [item.id] : []}); if (!item) openSheet('caption-style'); },
    speech() { openLibrary('text'); }
  };
  // O item debaixo do cursor ou, se não houver, o mais perto dele.
  function under(kind) {
    const at = position(), away = i => Math.max(i.left-at,at-i.left-i.width,0);
    return items.filter(i => i.kind === kind).reduce((best,i) => !best || away(i) < away(best) ? i : best,null);
  }
  // Apagar à esquerda encosta o que sobrou: o cursor vai para o começo do trecho aparado.
  function back(at) {
    const piece = items.filter(i => i.kind === 'piece' && i.left <= at+.01).at(-1);
    if (piece) seek(piece.left);
  }

  function select(kind,ids,scope = store.scope,panel) {
    if (scope !== store.scope) store.setScope(scope);
    store.select({kind,ids:ids.filter(Boolean)});
    // Item criado ou escolhido na prévia: os ajustes dele já abrem.
    if (clip() && DOCK[shown]?.items.some(i => i.tools)) openSheet(panel || DOCK[shown].items.find(i => i.tools).id);
  }

  function inspect() {
    const c = clip(), {kind,ids} = store.selection;
    if (!c) return;
    const next = kindOf(store.selection,c);
    if (next !== shown) {
      shown = next;
      closeSheet();
    }
    drawDock();
    if (kind === 'overlay' && ids.length) window.cortesEditor.pickOverlay(Number(ids[0]));
    if (kind === 'caption' && ids.length) window.captionStudio.pick(ids[0].startsWith('cue:') ? previewCues.findIndex(q => 'cue:'+q.id === ids[0]) : Number(ids[0]));
    if (kind === 'track' && ids.length) window.trackStudio.pick(montage(),ids[0]);
    else window.trackStudio.close();
    if (kind === 'cut' && ids.length) {
      const cut = draftProject.clips.find(x => String(x.id) === ids[0]);
      $('#cut-summary').textContent = cut ? (cut.title || 'Corte')+' · '+fmt(draftLength(cut)) : '';
      $('#cut-remove').disabled = !cut || cut.exported;
    }
    window.cortesEditor.updateBoxes();
    window.cortesEditor.repaint();
  }

  // ---- barra de ferramentas e painel que sobe ----
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg'), line = document.createElementNS('http://www.w3.org/2000/svg','path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    line.setAttribute('d',ICONS[name]);
    svg.append(line);
    return svg;
  }
  function drawDock() {
    if (!shown) return;
    const key = [shown,montage(),locked()].join('/');
    if (key !== dockKey) {
      dockKey = key;
      const nodes = DOCK[shown].items.filter(i => !(i.clipOnly && montage())).map(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.dock = item.id;
        button.append(icon(item.icon),Object.assign(document.createElement('span'),{textContent:item.label}));
        button.disabled = Boolean(item.edits && locked());
        button.onclick = () => {
          if (item.tools) return group === item.id ? closeSheet() : openSheet(item.id);
          closeSheet();
          if (item.menu) openMenu(button,$('#'+item.menu)); else actions[item.action]();
        };
        return button;
      });
      if (shown !== 'clip') {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'dock-back';
        back.setAttribute('aria-label','Voltar às ferramentas do corte');
        back.append(icon('back'));
        back.onclick = () => store.select({kind:'clip',ids:[]});
        nodes.unshift(back);
      }
      dock.replaceChildren(...nodes);
    }
    for (const button of dock.querySelectorAll('[data-dock]')) button.setAttribute('aria-pressed',String(button.dataset.dock === group));
  }
  function openSheet(id) {
    const item = DOCK[shown].items.find(i => i.id === id && i.tools);
    if (!item) return;
    group = id;
    const tools = new Map([...document.querySelectorAll('[data-tool]')].map(node => [node.dataset.tool,node]));
    $('#inspector-stock').append(...tools.values());
    $('#inspector-main').append(...item.tools.map(name => tools.get(name)));
    $('#inspector-title').textContent = item.label;
    const note = $('#inspector-note');
    note.textContent = shown === 'piece' && !['speed','transition'].includes(id) ? 'Vale para o corte inteiro.' : id === 'speed' ? 'A velocidade geral vale para o corte inteiro. O ritmo é só deste trecho.' : '';
    note.hidden = !note.textContent;
    sheet.hidden = false;
    draftReview.dataset.sheet = id;
    // Alguns painéis se desenham logo depois da seleção.
    const empty = $('#inspector-empty');
    empty.hidden = true;
    empty.textContent = shown === 'clip' ? 'Para usar esta opção, toque em Formato, escolha Vertical e defina a posição da câmera.' : 'Esta opção não vale para este item.';
    requestAnimationFrame(() => { if (group === id) empty.hidden = item.tools.some(name => tools.get(name).offsetHeight > 0); });
    sheet.querySelector('.editor-properties-body').scrollTop = 0;
    drawDock();
  }
  function closeSheet() {
    group = null;
    sheet.hidden = true;
    delete draftReview.dataset.sheet;
    drawDock();
  }
  function openLibrary(tab) {
    if (tab) $('#library-tab-'+tab).click();
    library.hidden = false;
    $('#library-toggle').setAttribute('aria-expanded','true');
  }
  function closeLibrary() {
    library.hidden = true;
    $('#library-toggle').setAttribute('aria-expanded','false');
  }

  // ---- linha do tempo ----
  function measure() {
    limits = L.fit(scroll.clientWidth,total,wanted[store.scope]);
    scale = limits.scale;
    const {least,most} = limits;
    zoom.value = String(most > least ? 100*Math.log(scale/least)/Math.log(most/least) : 0);
    zoom.disabled = most <= least;
  }
  const zoomTo = value => { wanted[store.scope] = limits.least*(limits.most/limits.least)**(Math.max(0,Math.min(100,value))/100); draw(); };
  function ticks() {
    const step = [.5,1,2,5,10,15,30,60,120,300,600,1800,3600].find(s => s*scale >= 70) || 3600;
    const marks = [];
    for (let at = 0; at*scale <= total*scale-34 && marks.length < 400; at += step) {
      const tick = document.createElement('span');
      tick.textContent = step < 1 ? at.toFixed(1).replace('.',',') : fmt(at);
      tick.style.left = at*scale+'px';
      marks.push(tick);
    }
    for (const m of montage() ? [] : clip().markers || []) for (const at of T.toOutput(clip(),m.time,draftKept(clip()))) {
      const mark = document.createElement('i');
      mark.className = 'timeline-marker';
      mark.title = 'Marcador';
      mark.style.left = at/speed()*scale+'px';
      marks.push(mark);
    }
    ruler.replaceChildren(...marks);
  }
  function normalizeSelection() {
    const {kind,ids} = store.selection, c = clip();
    if (kind === 'caption' && c.customCaptions && ids.some(id => id.startsWith('cue:')))
      store.select({kind,ids:ids.map(id => id.startsWith('cue:') ? String(previewCues.findIndex(q => 'cue:'+q.id === id)) : id)});
    if (kind === 'overlay' && ids.some(id => !c.effects?.overlays?.[Number(id)]) || kind === 'caption' && c.customCaptions && ids.some(id => !c.customCaptions[Number(id)]) ||
      kind === 'track' && ids.some(id => !((montage() ? draftProject.globalTracks : c.tracks) || []).some(t => t.id === id))) store.select({kind:'clip',ids:[]});
  }
  function draw() {
    const c = clip();
    if (!c || !lanes) return;
    normalizeSelection();
    items = L.layout(draftProject,c,store.scope,{kept:draftKept(c),cues:previewCues,lengthOf:draftLength});
    total = Math.max(1,montage() ? draftProject.clips.reduce((sum,x) => sum+(x.selected ? draftLength(x) : 0),0) : draftLength(c));
    measure();
    body.style.width = Math.ceil(total*scale+12)+'px';
    ticks();
    const active = document.activeElement?.closest?.('[data-item]');
    focused = active ? active.dataset.item : focused && drag ? focused : null;
    const nodes = [];
    for (const lane of L.LANES) {
      const own = items.filter(i => i.lane === lane);
      if (!own.length) continue;
      const row = document.createElement('div'), places = L.rows(own);
      row.className = 'timeline-lane';
      row.dataset.lane = lane;
      row.style.setProperty('--rows',Math.max(...places)+1);
      const name = document.createElement('span');
      name.className = 'timeline-lane-name';
      name.textContent = names[lane];
      row.append(name,...own.map((item,i) => block(item,places[i])));
      nodes.push(row);
    }
    if (montage() && !nodes.length) nodes.push(Object.assign(document.createElement('p'),{className:'timeline-empty',textContent:'Marque cortes na lista para montar a sequência.'}));
    lanes.replaceChildren(...nodes);
    if (focused) lanes.querySelector('[data-item="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
    $('#scope-clip').setAttribute('aria-pressed',String(!montage()));
    $('#scope-montage').setAttribute('aria-pressed',String(montage()));
    $('#sequence5').hidden = !montage();
    for (const node of document.querySelectorAll('[data-clip-only]')) node.hidden = montage();
    drawDock();
    const own = montage() && draftProject.hasFullVideo !== false ? draftProject.clips.filter(x => x.selected) : [c];
    if (!drag) window.cortesStrip.prepare(draftVideo,draftMediaStart,own.flatMap(x => T.pieces(x)),stripReady);
    tick();
  }
  let stripFrame;
  const stripReady = () => { cancelAnimationFrame(stripFrame); stripFrame = requestAnimationFrame(() => { if (!drag && clip()) for (const item of items) if (item.kind === 'piece' || item.kind === 'cut') {
    const node = lanes.querySelector('[data-item="'+CSS.escape(item.kind+'/'+item.id+'/'+(item.part || 0))+'"]');
    if (node) { node.querySelector('.timeline-strip')?.remove(); strip(node,item); }
  } }); };
  function strip(node,item) {
    const cut = item.kind === 'cut' && draftProject.clips.find(x => String(x.id) === item.id);
    if (item.kind === 'cut' && (!cut || draftProject.hasFullVideo === false)) return;
    window.cortesStrip.paint(node,cut || item,Math.max(3,item.width*scale-2));
  }
  const clock = s => { const t = Math.max(0,s); return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'); };
  function block(item,row) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'timeline-item is-'+item.kind;
    node.dataset.item = item.kind+'/'+item.id+'/'+(item.part || 0);
    node.style.left = item.left*scale+'px';
    node.style.width = Math.max(3,item.width*scale-2)+'px';
    node.style.setProperty('--row',row);
    const on = store.selection.kind === item.kind && store.selection.ids.includes(item.id);
    node.setAttribute('aria-pressed',String(on));
    node.setAttribute('aria-label',item.label+', de '+clock(item.left)+' a '+clock(item.left+item.width)+(item.locked ? ', travado' : ''));
    node.title = item.label;
    node.classList.toggle('is-locked',!!item.locked);
    node.classList.toggle('is-open',item.kind === 'cut' && item.id === String(clip().id));
    const label = document.createElement('span');
    label.textContent = (item.locked ? '🔒 ' : '')+(item.muted ? 'Mudo · ' : '')+item.label;
    node.append(label);
    if (!item.locked && item.kind !== 'cut' && !String(item.id).startsWith('cue:')) for (const edge of ['start','end']) {
      const grip = document.createElement('i');
      grip.dataset.edge = edge;
      node.append(grip);
    }
    marks(node,item);
    const enter = item.kind === 'piece' ? !item.part && T.pieces(clip()).findIndex(p => p.id === item.id) > 0 && T.pieces(clip()).find(p => p.id === item.id).transition
      : item.kind === 'cut' && item.left > 0 && draftProject.clips.find(x => String(x.id) === item.id)?.transition;
    if (enter) {
      const sign = document.createElement('b');
      sign.className = 'timeline-transition';
      node.append(sign);
      node.setAttribute('aria-label',node.getAttribute('aria-label')+', entra com '+window.cortesTransitions.NAMES[enter.type].toLowerCase());
    }
    if (item.kind === 'piece' || item.kind === 'cut') strip(node,item);
    if (!drag) {
      if (item.kind === 'piece' && waves) wave(node,item);
      if (item.kind === 'track' && !item.part) {
        const t = ((montage() ? draftProject.globalTracks : clip().tracks) || []).find(x => x.id === item.id);
        if (t) window.trackStudio.wave(node,t,Math.min(item.width*(t.linked ? speed() : 1),t.end-t.start));
      }
    }
    return node;
  }
  // Um ◆ em cada instante com ponto de movimento.
  function marks(node,item) {
    const c = clip();
    let thing, from, to;
    if (item.kind === 'piece') { thing = c.effects; from = item.start; to = item.end; }
    else if (item.kind === 'overlay') { thing = c.effects.overlays[Number(item.id)]; from = 0; to = thing.end-thing.start; }
    else if (item.kind === 'track') { thing = ((montage() ? draftProject.globalTracks : c.tracks) || []).find(t => t.id === item.id); from = thing?.offset || 0; to = from+(thing ? thing.end-thing.start : 0); }
    if (!thing?.keys || item.part) return;
    for (const t of new Set(Object.values(thing.keys).flat().map(k => k.t))) if (t >= from-.001 && t <= to+.001) {
      const mark = document.createElement('b');
      mark.className = 'timeline-key';
      mark.style.left = (t-from)/(to-from)*100+'%';
      node.append(mark);
    }
  }
  const peaks = new Map();
  // O servidor lê uma onda por vez.
  let reading = Promise.resolve();
  const load = fields => reading = reading.catch(() => {}).then(() => api('/api/projects/waveform',fields));
  function wave(node,item) {
    const c = clip(), from = item.start, to = Math.min(item.end,from+90), key = [draftProject.id,c.id,from,to].join('/');
    if (peaks.size > 48) peaks.clear();
    if (!peaks.has(key)) peaks.set(key,load({id:draftProject.id,clipId:c.id,from,to}).catch(() => { peaks.delete(key); return null; }));
    peaks.get(key).then(data => {
      if (!data?.peaks?.length || !node.isConnected) return;
      const canvas = document.createElement('canvas'), size = data.peaks.length;
      canvas.width = size*2; canvas.height = 40;
      canvas.style.width = (to-from)/(item.end-item.start)*100+'%';
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = getComputedStyle(node).color;
      data.peaks.forEach((p,i) => ctx.fillRect(i*2,20-p*20,1.5,Math.max(1,p*40)));
      node.prepend(canvas);
    });
  }

  function tick() {
    if (!clip()) return;
    const at = Math.max(0,Math.min(total,position())), x = at*scale;
    head.setAttribute('aria-valuemax',String(Math.round(total*10)/10));
    head.setAttribute('aria-valuenow',String(Math.round(at*10)/10));
    head.setAttribute('aria-valuetext',clock(at)+' de '+clock(total));
    // O cursor fica parado no meio e o conteúdo anda por baixo dele.
    head.style.left = scroll.offsetLeft+scroll.clientLeft+scroll.clientWidth/2+'px';
    head.style.top = scroll.offsetTop+'px';
    if (!drag && !sliding) { scroll.scrollLeft = x; placed = scroll.scrollLeft; }
  }
  function follow() {
    cancelAnimationFrame(frame);
    tick();
    if (!draftVideo.paused) frame = requestAnimationFrame(follow);
  }

  // ---- arrastar ----
  const timeAt = event => (event.clientX-body.getBoundingClientRect().left)/scale;
  function points(skip) {
    const list = [0,total,position()];
    for (const i of items) if (i.kind+i.id !== skip) list.push(i.left,i.left+i.width);
    if (!montage()) for (const m of clip().markers || []) list.push(...T.toOutput(clip(),m.time,draftKept(clip())).map(at => at/speed()));
    return list;
  }
  function start(event,item) {
    const edge = event.target.dataset.edge;
    drag = {item,edge,x:event.clientX,from:timeAt(event),moved:false,points:points(item.kind+item.id),group:store.selection,
      others:items.filter(i => i.kind === 'piece' && i.id !== item.id).map(i => i.left+i.width/2)};
    window.addEventListener('pointermove',move);
    window.addEventListener('pointerup',drop);
    window.addEventListener('pointercancel',cancel);
  }
  function release() {
    window.removeEventListener('pointermove',move);
    window.removeEventListener('pointerup',drop);
    window.removeEventListener('pointercancel',cancel);
    scroll.querySelector('.timeline-drop')?.remove();
    drag = null;
  }
  function move(event) {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.abs(event.clientX-drag.x) < 4 || locked()) return;
      drag.moved = true;
      draftVideo.pause();
      if (drag.item.kind !== 'cut') store.begin(drag.edge ? 'Aparar' : 'Mover');
    }
    const {item,edge} = drag, reach = event.altKey ? 0 : 8/scale;
    let delta = timeAt(event)-drag.from;
    const edges = edge === 'start' ? [item.left] : edge === 'end' ? [item.left+item.width] : [item.left,item.left+item.width];
    let best = null;
    for (const value of edges) {
      const hit = L.snap(value+delta,drag.points,reach);
      if (hit.point !== null && (best === null || Math.abs(hit.point-value-delta) < Math.abs(best))) best = hit.point-value-delta;
    }
    if (best !== null && !(item.kind === 'piece' && !edge)) delta += best;
    drag.delta = delta;
    if (item.kind === 'cut') return marker(timeAt(event));
    store.preview(project => place(project.clips[draftIndex],item,edge,delta,timeAt(event)));
    draw();
    window.cortesEditor.repaint();
  }
  function marker(at) {
    const cuts = items.filter(i => i.kind === 'cut' && i.id !== drag.item.id), before = cuts.filter(i => i.left+i.width/2 < at).length;
    drag.target = before;
    let line = scroll.querySelector('.timeline-drop');
    if (!line) body.append(line = Object.assign(document.createElement('div'),{className:'timeline-drop'}));
    line.style.left = (before < cuts.length ? cuts[before].left : total)*scale+'px';
  }
  // Muda o corte a partir do estado de antes do arraste.
  function place(c,item,edge,delta,pointer) {
    const rate = speed(c), kept = draftKept(c);
    if (item.kind === 'piece') {
      const media = draftMediaBounds(c);
      if (edge) {
        const piece = T.pieces(c).find(p => p.id === item.id);
        if (piece.freeze) return;
        const side = piece.reverse ? edge === 'start' ? 'end' : 'start' : edge;
        const pace = (piece.end-piece.start)/Math.max(.001,item.width*rate)*(piece.reverse ? -1 : 1);
        try { A.apply(c,T.trim(c,item.id,side,piece[side]+delta*rate*pace,media)); } catch { /* menor que o mínimo: fica como estava */ }
        return;
      }
      A.apply(c,T.move(c,item.id,drag.others.filter(center => center < pointer).length));
      return;
    }
    const ids = !edge && drag.group.kind === item.kind && drag.group.ids.includes(item.id) ? drag.group.ids : [item.id];
    const list = item.kind === 'track' ? (montage() ? draftProject.globalTracks : c.tracks) : item.kind === 'overlay' ? c.effects.overlays : c.customCaptions;
    const get = id => item.kind === 'track' ? list.find(t => t.id === id) : list[Number(id)];
    const main = get(item.id), free = item.kind === 'track' && (montage() || !main.linked);
    const base = item.kind === 'track' && !free ? c.start : 0;
    // Tempo da fonte para um ponto do vídeo final; fora do vídeo, continua em linha reta.
    const source = out => {
      if (free) return out;
      const length = T.duration(c,kept)/rate, inside = Math.max(0,Math.min(length-.001,out));
      return T.toSource(c,inside*rate,kept).time-base;
    };
    const right = item.left+item.width, to = (at,side) => L.travel(source,at,delta,rate,side);
    const shift = free ? delta : to(item.left,'start')-source(item.left);
    for (const id of ids) {
      const it = get(id);
      if (!it || it.locked) continue;
      const round = n => Math.round(n*1000)/1000;
      if (edge === 'end') it.end = round(Math.max(it.start+.05,free ? right+delta : to(right,'end')));
      else if (edge === 'start') {
        const at = round(Math.max(0,item.kind === 'track' ? it.start-(it.offset || 0) : 0,Math.min(it.end-.05,free ? it.start+delta : to(item.left,'start'))));
        if (item.kind === 'track') it.offset = round((it.offset || 0)+at-it.start);
        if (item.kind === 'overlay') A.trimStart(it,at); else it.start = at;
      } else {
        const by = Math.max(-it.start,shift);
        it.start = round(it.start+by);
        it.end = round(it.end+by);
      }
    }
  }
  async function drop() {
    const {moved,item,target} = drag || {};
    if (drag && item.kind === 'cut' && moved && target !== undefined) {
      release();
      const cuts = draftProject.clips.filter(c => c.selected && String(c.id) !== item.id), cut = draftProject.clips.find(c => String(c.id) === item.id);
      const rest = draftProject.clips.filter(c => c !== cut), before = cuts[target];
      const to = before ? rest.indexOf(before) : rest.length, step = to-draftProject.clips.indexOf(cut);
      if (!step) return;
      if (cut !== clip()) openCut(cut);
      await submitDraft('move-cut',step);
      return;
    }
    release();
    if (!moved) return;
    const at = draftOutput(clip());
    let changed = false;
    try { changed = store.end(); } catch (error) { say(error.message); }
    if (changed) reload(at); else draw();
  }
  function cancel() {
    const moved = drag?.moved && drag.item.kind !== 'cut';
    release();
    if (moved) store.cancel();
    draw();
  }

  lanes.addEventListener('pointerdown',event => {
    const node = event.target.closest('[data-item]');
    if (!node) return scrub(event);
    if (event.button !== 0) return;
    const [kind,...rest] = node.dataset.item.split('/'), part = rest.pop(), id = rest.join('/');
    const item = items.find(i => i.kind === kind && i.id === id && String(i.part || 0) === part);
    const keys = {ctrl:event.ctrlKey || event.metaKey,shift:event.shiftKey}, already = store.selection.kind === kind && store.selection.ids.includes(id);
    if (!already || keys.ctrl || keys.shift) store.select(L.select(store.selection,item,items,keys));
    focused = node.dataset.item;
    if (keys.ctrl || keys.shift || item.locked || id.startsWith('cue:')) return;
    start(event,item);
  });
  lanes.addEventListener('dblclick',event => {
    const id = event.target.closest('[data-item^="cut/"]')?.dataset.item.split('/')[1];
    if (id !== undefined) openFromMontage(id);
  });
  lanes.addEventListener('keydown',event => {
    if (!['ArrowUp','ArrowDown','Enter'].includes(event.key)) return;
    const all = [...lanes.querySelectorAll('[data-item]')], index = all.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    if (event.key !== 'Enter') return all[index+(event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    const [kind,...rest] = event.target.dataset.item.split('/');
    rest.pop();
    store.select({kind,ids:[rest.join('/')]});
  });
  lanes.addEventListener('contextmenu',event => {
    if (!event.target.closest('[data-item]')) return;
    event.preventDefault();
    openAt($('#item-menu'),event.clientX,event.clientY);
  });
  // Arrastar o fundo ou a régua anda no vídeo; um clique leva o cursor até o ponto.
  function scrub(event) {
    if (event.button !== 0) return;
    if (event.target.closest?.('#timeline-lanes') && store.selection.ids.length) store.select({kind:'clip',ids:[]});
    const x = event.clientX, from = scroll.scrollLeft;
    let moved = false;
    const go = e => { if (moved ||= Math.abs(e.clientX-x) > 3) scroll.scrollLeft = from+x-e.clientX; };
    const stop = e => {
      window.removeEventListener('pointermove',go); window.removeEventListener('pointerup',stop); window.removeEventListener('pointercancel',stop);
      if (!moved && e.type === 'pointerup') seek(timeAt(e));
    };
    window.addEventListener('pointermove',go);
    window.addEventListener('pointerup',stop);
    window.addEventListener('pointercancel',stop);
  }
  ruler.addEventListener('pointerdown',scrub);
  // Rolagem feita pela pessoa. A que o próprio cursor provoca termina em "placed" e é ignorada.
  scroll.addEventListener('scroll',() => {
    if (!clip() || drag || !scroll.clientWidth || Math.abs(scroll.scrollLeft-placed) < 1.5) return;
    sliding = true;
    placed = scroll.scrollLeft;
    clearTimeout(idle);
    idle = setTimeout(() => { sliding = false; tick(); },160);
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(() => seek(scroll.scrollLeft/scale));
  });
  zoom.oninput = () => zoomTo(Number(zoom.value));
  scroll.addEventListener('wheel',event => {
    if (event.ctrlKey) { event.preventDefault(); return zoomTo(Number(zoom.value)-Math.sign(event.deltaY)*8); }
    // Com todas as faixas à vista, a roda do mouse anda no tempo.
    if (event.shiftKey || !event.deltaY || scroll.scrollHeight > scroll.clientHeight+1) return;
    event.preventDefault();
    scroll.scrollLeft += event.deltaY;
  },{passive:false});

  function openFromMontage(id) {
    const cut = draftProject.clips.find(c => String(c.id) === id);
    if (!cut) return;
    store.setScope('clip');
    if (cut !== clip()) openCut(cut);
    else draw();
  }

  // ---- menus e botões ----
  function openAt(menu,x,y,source) {
    menu.showPopover(source ? {source} : undefined);
    const {width,height} = menu.getBoundingClientRect();
    menu.style.left = Math.max(8,Math.min(x,innerWidth-width-8))+'px';
    menu.style.top = Math.max(8,Math.min(y,innerHeight-height-8))+'px';
    menu.querySelector('button,label')?.focus();
  }
  function openMenu(button,menu) {
    if (menu.matches(':popover-open')) return menu.hidePopover();
    const box = button.getBoundingClientRect();
    openAt(menu,box.left,box.bottom+4,button);
    // Perto do rodapé o menu abre para cima, sem cobrir o botão.
    if (box.bottom+4+menu.offsetHeight > innerHeight-8) menu.style.top = Math.max(8,box.top-menu.offsetHeight-6)+'px';
  }
  for (const button of draftReview.querySelectorAll('[popovertarget]')) button.addEventListener('click',event => {
    event.preventDefault();
    openMenu(button,document.getElementById(button.getAttribute('popovertarget')));
  });
  for (const menu of draftReview.querySelectorAll('[popover]')) menu.addEventListener('click',event => { if (event.target.closest('button')) menu.hidePopover(); });
  for (const button of draftReview.querySelectorAll('[data-action]')) button.onclick = () => actions[button.dataset.action]();
  $('#sheet-close').append(icon('check'));
  $('#sheet-close').onclick = closeSheet;
  $('#library-toggle').onclick = () => library.hidden ? openLibrary() : closeLibrary();
  $('#library-close').onclick = () => { closeLibrary(); $('#library-toggle').focus(); };
  $('#scope-clip').onclick = () => { store.setScope('clip'); draw(); };
  $('#scope-montage').onclick = () => { store.setScope('montage'); draw(); };
  $('#add-track').onclick = $('#add-overlay').onclick = () => window.trackStudio.add(montage());
  $('#add-caption').onclick = () => window.captionStudio.add();
  $('#clip-add-image').addEventListener('change',() => $('#media-menu').hidePopover());
  $('#cut-open').onclick = () => openFromMontage(store.selection.ids[0]);
  $('#cut-remove').onclick = actions.delete;
  $('#timeline-wave-toggle').onclick = event => {
    waves = !waves;
    event.currentTarget.setAttribute('aria-pressed',String(waves));
    event.currentTarget.textContent = waves ? 'Esconder onda do áudio' : 'Mostrar onda do áudio';
    draw();
  };
  $('#export-captions').onchange = event => { draftCaptionBurn.checked = event.target.checked; draftCaptionBurn.onchange(); queueEditorSave(); };
  $('#export-menu').addEventListener('beforetoggle',() => {
    $('#export-captions').checked = draftCaptionBurn.checked;
    $('#export-captions').disabled = draftCaptionBurn.disabled;
  });
  const list = $('#editor-shortcuts-list');
  for (const {combo,label} of K.KEYS) list.append(Object.assign(document.createElement('dt'),{textContent:combo}),Object.assign(document.createElement('dd'),{textContent:label}));
  $('#editor-shortcuts-open').onclick = () => $('#editor-shortcuts').showModal();

  const tabs = [...draftReview.querySelectorAll('.editor-library [role="tab"]')];
  for (const [index,tab] of tabs.entries()) {
    tab.onclick = () => {
      for (const other of tabs) {
        other.setAttribute('aria-selected',String(other === tab));
        other.tabIndex = other === tab ? 0 : -1;
        document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab;
      }
    };
    tab.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const next = tabs[(index+1)%tabs.length];
      next.click();
      next.focus();
    };
  }

  $('#editor-back').onclick = async () => {
    draftVideo.pause();
    window.studio5?.stop();
    window.cortesResult?.close();
    try { await flushEditorSave(); await flushCaptionDrafts(); }
    catch (error) { return say('Não foi possível salvar: '+error.message); }
    draftReview.classList.add('hidden');
    setProjectStatusVisible(false);
    refreshStoredProjects();
    $('#review-title').focus({preventScroll:true});
  };

  window.addEventListener('keydown',event => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); return cancel(); }
    if (!draftProject || draftReview.classList.contains('hidden') || draftReview.closest('[hidden]') || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector(':popover-open')) {
      if (!sheet.hidden) return closeSheet();
      if (!library.hidden) return closeLibrary();
    }
    const action = K.actionFor(event);
    if (!action) return;
    event.preventDefault();
    actions[action]();
  });

  store.subscribe(type => {
    if (type === 'open' && draftProject?.id !== opened) { opened = draftProject?.id; wanted.clip = 80; wanted.montage = null; closeSheet(); closeLibrary(); }
    if (type === 'select' || type === 'open') { if (clip()) { inspect(); draw(); } }
    if (type === 'save') $('#editor-save-state').textContent = {saving:'Salvando…',error:'Não salvo'}[store.saveState] || 'Salvo';
  });
  for (const type of ['play','pause','seeked','timeupdate']) draftVideo.addEventListener(type,follow);
  new ResizeObserver(() => { if (clip() && !drag) draw(); }).observe(scroll);

  function seekItem(kind,item,t) {
    const c = clip(), kept = draftKept(c);
    if (kind === 'track' && (montage() || !item.linked)) return seek(item.start+t-(item.offset || 0));
    const time = kind === 'clip' ? t : kind === 'track' ? c.start+item.start+t-(item.offset || 0) : item.start+t;
    const out = T.toOutput(c,Math.max(c.start,Math.min(c.end,time)),kept)[0];
    if (out !== undefined) seek(out/speed()+(montage() ? offset() : 0));
  }
  window.cortesScreen = {context,run,seekItem,select,draw,refresh() { inspect(); draw(); },get kind() { return shown || 'clip'; }};
})();
