(() => {
  'use strict';
  const panel = $('#tracks-panel'), open = $('#open-tracks'), lanes = $('#tracks-lanes');
  if (!panel || !open || !lanes) return;
  const stage = $('#clip-stage'), player = $('#clip-player');
  const clip = () => draftProject?.clips[draftIndex];
  const speed = c => c.effects?.speed || 1;
  const length = c => (window.studio5?.ranges(c)?.reduce((sum,r)=>sum+r.end-r.start,0) ?? (c.end-c.start))/speed(c);
  const clamp = (n,min,max) => Math.min(max, Math.max(min,n));
  const round = n => Math.round(n * 1000) / 1000;
  const pct = n => n * 100 + '%';
  const cache = new Map(), history = new WeakMap();
  let global = false, selected, project, zoom = 1, snap = true, frame, context, bus;
  const list = () => global ? draftProject.globalTracks : clip().tracks;
  const stacks = () => {
    const owner = global ? draftProject : clip();
    if (!history.has(owner)) history.set(owner,{past:[], future:[]});
    return history.get(owner);
  };
  function snapshot() {
    return {items:list().map(t => ({...t})), selected};
  }
  function save(before) {
    const {past,future} = stacks();
    past.push(before);
    if (past.length > 80) past.shift();
    future.length = 0;
    updateDraftSelection();
    queueEditorSave();
    refresh();
  }
  function edit(change) {
    if(draftSubmitting)return;
    const before = snapshot();
    change();
    save(before);
  }
  function restore(redo) {
    const {past,future} = stacks();
    const state = (redo ? future : past).pop();
    if (!state) return;
    (redo ? past : future).push(snapshot());
    list().splice(0,list().length,...state.items);
    selected = state.selected;
    updateDraftSelection();
    queueEditorSave();
    refresh();
  }
  function timing() {
    const c = clip(), source = draftTime() - c.start;
    let offset = 0, total = 0;
    for (const item of draftProject.clips) {
      if (item === c) offset = total;
      if (item.selected) total += length(item);
    }
    return {source, local:toOutput(source), offset, total};
  }
  function toOutput(source) {
    const c = clip(), hook = draftOpening(c);
    const ranges=window.studio5?.ranges(c);
    if(ranges)return ranges.reduce((sec,r)=>sec+clamp(source-r.start,0,r.end-r.start),0)/speed(c);
    if (hook) {
      const a = hook.start - c.start, b = hook.end - c.start;
      if (source >= a && source < b) source -= a;
      else if (source < a && source >= 0) source += b-a;
    }
    return source / speed(c);
  }
  function cursor(t, time = timing()) {
    return global ? time.offset + time.local : t?.linked ? time.source : time.local;
  }
  function span(t) {
    return global ? timing().total : t?.linked ? clip().end-clip().start : length(clip());
  }
  function el(parent, tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }
  function button(parent,label,action,disabled = false,active) {
    const b = el(parent,'button','secondary',label);
    b.type = 'button';
    b.disabled = disabled;
    b.onclick = action;
    if (active !== undefined) b.setAttribute('aria-pressed',String(active));
    return b;
  }
  function show(scope,id) {
    global = scope;
    selected = id;
    panel.hidden = false;
    panel.scrollTop = 0;
    refresh();
  }
  function close() {
    panel.hidden = true;
    open.setAttribute('aria-pressed','false');
    sync();
  }
  open.onclick = () => panel.hidden ? show(global,selected) : close();
  document.querySelectorAll('[data-editor-tab]').forEach(tab => tab.addEventListener('click',close));
  async function choose(old) {
    const current = clip(), scope = global;
    draftVideo.pause();
    try {
      if (!window.cortesSecure?.chooseTrack) throw Error('Abra o aplicativo para escolher uma mídia local.');
      const media = await window.cortesSecure.chooseTrack(draftProject.id);
      if (!media || clip() !== current || scope !== global) return;
      const {asset,name,kind,duration} = media;
      if (old && old.kind !== kind && !(old.kind === 'audio' && media.hasAudio)) throw Error('Escolha uma mídia do mesmo tipo.');
      if (!(duration > 0)) throw Error('Não foi possível ler a duração da mídia.');
      edit(() => {
        if (old) Object.assign(old,{asset,name,hasAudio:media.hasAudio});
        else {
          const start = round(Math.max(0, cursor(null)));
          selected = crypto.randomUUID();
          list().push({id:selected,asset,name,kind,hasAudio:media.hasAudio,start,end:round(start+duration),offset:0,
            x:.05,y:.05,w:.4,h:.4,opacity:1,volume:1,hidden:false,locked:false,muted:false,linked:false});
        }
      });
    } catch (error) {
      const note = el(panel,'div','tr-warning',error.message);
      note.setAttribute('role','alert');
      note.scrollIntoView({block:'nearest'});
    }
  }
  function inspector() {
    panel.replaceChildren();
    const row = () => el(panel,'div','tr-row');
    const head = row(), {past,future} = stacks();
    el(head,'strong','','Faixas');
    button(head,'Desfazer',() => restore(false),!past.length);
    button(head,'Refazer',() => restore(true),!future.length);
    button(head,'Fechar',close);
    const tabs = row();
    button(tabs,'Corte',() => show(false),false,!global);
    button(tabs,'Montagem',() => show(true),false,global);
    el(panel,'small','',global ? 'Tempo absoluto · somente no vídeo da montagem.' : 'Acompanha este corte em todas as exportações.');
    button(panel,'+ Adicionar vídeo ou áudio',() => choose(),!global && clip().exported).classList.add('tr-add');
    const items = list();
    if (!items.length) {
      el(panel,'small','','Posicione o cursor onde a nova faixa deve começar.');
      return;
    }
    const t = items.find(item => item.id === selected) || items.at(-1);
    selected = t.id;
    const pick = el(panel,'select');
    pick.setAttribute('aria-label','Faixa selecionada');
    for (const item of [...items].reverse()) {
      const option = el(pick,'option','',(item.kind === 'video' ? 'Vídeo · ' : 'Áudio · ') + item.name);
      option.value = item.id;
    }
    pick.value = t.id;
    pick.onchange = () => show(global,pick.value);
    const i = items.indexOf(t), video = t.kind === 'video', locked = t.locked || (!global && clip().exported);
    const controls = row();
    function toggle(key,label,alt) {
      button(controls,t[key] ? alt : label,() => edit(() => t[key] = !t[key]),
        key === 'locked' ? !global && clip().exported : locked, t[key]);
    }
    toggle('locked','Bloquear','Desbloquear');
    if (t.hasAudio !== false) toggle('muted','Silenciar','Ativar som');
    if (video) toggle('hidden','Ocultar','Mostrar');
    const warning = el(panel,'small','tr-warning');
    warning.id = 'tr-source';
    if (t.end > span(t)+.001) el(panel,'small','tr-warning','A parte além do limite será preservada no projeto.');
    function field(parent,label,key,min,max,factor=1) {
      const input = el(el(parent,'label','',label),'input');
      Object.assign(input,{type:'number',min,max,step:factor === 1 ? .001 : 1,value:round(t[key]*factor),disabled:locked});
      input.onchange = () => {
        if (!Number.isFinite(input.valueAsNumber)) { input.value = round(t[key]*factor); return; }
        edit(() => {
          t[key] = round(clamp(input.valueAsNumber,min,max)/factor);
          t.x = Math.min(t.x,1-t.w);
          t.y = Math.min(t.y,1-t.h);
        });
      };
    }
    const times = row();
    field(times,'Início (s)','start',0,t.end-.01);
    field(times,'Fim (s)','end',t.start+.01,864000);
    field(times,'Pular (s)','offset',0,864000);
    const mix = row();
    if (t.hasAudio !== false) field(mix,'Volume (%)','volume',0,200,100);
    if (video) field(mix,'Opacidade (%)','opacity',0,100,100);
    if (!global) {
      button(panel,t.linked ? 'Vinculada à fala · desvincular' : 'Vincular à fala e à velocidade',() => edit(() => {
        const ratio = t.linked ? 1/speed(clip()) : speed(clip());
        t.start = round(t.start * ratio);
        t.end = round(t.end * ratio);
        t.linked = !t.linked;
      }),locked,t.linked);
      el(panel,'small','',t.linked ? 'Tempos na mídia original.' : 'Tempo de saída · desvio da origem '+round(t.start-t.offset)+' s');
    }
    if (video) {
      const box = row();
      for (const [key,label] of [['x','X %'],['y','Y %'],['w','Larg. %'],['h','Alt. %']])
        field(box,label,key,key === 'w' || key === 'h' ? 5 : 0,100,100);
      const order = row();
      const move = n => edit(() => items.splice(i+n,0,...items.splice(i,1)));
      button(order,'↑ Subir',() => move(1),locked || i === items.length-1);
      button(order,'↓ Descer',() => move(-1),locked || i === 0);
      button(order,'Tela cheia',() => edit(() => Object.assign(t,{x:0,y:0,w:1,h:1})),locked);
    }
    const actions = row();
    function copy(props) {
      selected = crypto.randomUUID();
      items.splice(i+1,0,{...t,...props,id:selected});
    }
    if (video) {
      const silent = t.hasAudio === false;
      button(panel,silent ? 'Vídeo sem áudio' : 'Separar áudio',() => edit(() => {
        copy({name:'Áudio · '+t.name.slice(0,192),kind:'audio',hidden:false,muted:false});
        t.muted = true;
      }),locked || silent);
    }
    button(actions,'Dividir',() => {
      const at = round(cursor(t));
      if (at <= t.start+.01 || at >= t.end-.01) {
        warning.textContent = 'Posicione o cursor dentro da faixa.';
        return;
      }
      edit(() => { copy({start:at,offset:round(t.offset+at-t.start)}); t.end = at; });
    },locked);
    button(actions,'Duplicar',() => edit(() => copy({})),locked);
    button(actions,'Excluir',() => edit(() => items.splice(i,1)),locked).classList.add('tr-delete');
    if(!t.locked){
      const sameClock=items.filter(x=>x.linked===t.linked);
      const previousEnd=Math.max(0,...sameClock.filter(x=>x!==t&&x.start<t.start).map(x=>x.end));
      const gap=t.start-previousEnd;
      const later=sameClock.filter(x=>x.start>=t.start);
      button(panel,'Fechar espaço e mover seguintes',()=>edit(()=>{
        for(const item of later){item.start=round(item.start-gap);item.end=round(item.end-gap);}
      }),locked||gap<=.001||later.some(x=>x.locked));
    }
    button(panel,'Localizar ou substituir arquivo',() => choose(t),locked);
  }

  function drag(event,t,move) {
    if (draftSubmitting || event.button !== 0 || t.locked || (!global && clip().exported)) return;
    event.preventDefault();
    event.stopPropagation();
    draftVideo.pause();
    const node = event.currentTarget, before = snapshot(), old = {...t};
    node.setPointerCapture(event.pointerId);
    node.onpointermove = e => {
      move(e.clientX-event.clientX,e.clientY-event.clientY,old,e);
      sync();
    };
    node.onlostpointercapture = () => {
      node.onpointermove = node.onlostpointercapture = null;
      if (!list().includes(t)) return;
      selected = t.id;
      panel.hidden = false;
      if (JSON.stringify(old) !== JSON.stringify(t)) save(before);
      else refresh();
    };
  }
  const waveCache=new Map();
  let peakQueue=Promise.resolve();
  function waveform(block,t,duration){
    if(t.hasAudio===false||duration<=0||duration>1800)return;
    const id=draftProject.id, key=[id,t.asset,t.offset,duration].join('/');
    if(!waveCache.has(key)){
      const data=peakQueue.then(()=>{
        if(draftProject?.id!==id||draftSubmitting)return;
        return api('/api/projects/track-peaks',{id,asset:t.asset,from:t.offset,duration});
      }).catch(()=>null);
      peakQueue=data;
      if(waveCache.size>=64)waveCache.delete(waveCache.keys().next().value);
      waveCache.set(key,data);
    }
    waveCache.get(key).then(data=>{
      if(!data?.peaks?.length){waveCache.delete(key);return}
      if(!block.isConnected)return;
      const canvas=el(block,'canvas','tr-wave5');
      canvas.width=data.peaks.length*2;canvas.height=48;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#76f9df';
      data.peaks.forEach((p,i)=>ctx.fillRect(i*2,24-p*24,1.5,Math.max(1,p*48)));
    });
  }
  function timeline() {
    const scroll = lanes.querySelector('.tr-scroll')?.scrollLeft || 0;
    lanes.replaceChildren();
    if (!list().length && panel.hidden) return;
    const tools = el(lanes,'div','tr-row');
    button(tools,global ? 'Montagem' : 'Faixas do corte',() => show(global,selected));
    button(tools,'−',() => {zoom /= 2; timeline();},zoom <= 1);
    el(tools,'span','',zoom+'×');
    button(tools,'+',() => {zoom *= 2; timeline();},zoom >= 16);
    button(tools,'Encaixar',() => {snap = !snap; timeline();},false,snap);
    el(tools,'small','',round(span(null))+' s');
    const scroller = el(lanes,'div','tr-scroll');
    const body = el(scroller,'div','tr-body');
    body.style.width = pct(zoom);
    for (const t of [...list()].reverse()) {
      const duration = Math.max(.01,span(t));
      const row = el(body,'div','tr-lane');
      const block = button(row,'',() => show(global,t.id),false,t.id === selected);
      block.className = 'tr-block tr-'+t.kind;
      block.title = t.name+' · '+t.start+' – '+t.end+' s';
      el(block,'i','tr-in');
      el(block,'span','',(t.locked ? '▣ ' : '')+(t.muted ? 'M · ' : '')+t.name);
      el(block,'i','tr-out');
      const position = () => {
        block.style.left = pct(Math.min(.985,t.start/duration));
        block.style.width = pct(Math.max(.015,(Math.min(duration,t.end)-t.start)/duration));
      };
      position();
      waveform(block,t,Math.min(duration,t.end)-t.start);
      const mark = el(row,'i','tr-mark');
      mark.dataset.linked = t.linked ? '1':'0';
      block.onpointerdown = e => {
        const width = row.clientWidth, start = e.target.matches('.tr-in'), end = e.target.matches('.tr-out');
        const points = [0,duration,cursor(t),...list().filter(o => o !== t && o.linked === t.linked).flatMap(o => [o.start,o.end])];
        drag(e,t,(dx,dy,old,ev) => {
          let delta = duration * dx / width;
          if (snap && !ev.altKey) {
            let best = 6*duration/width, shift = 0;
            for (const p of points) for (const edge of start ? [old.start] : end ? [old.end] : [old.start,old.end]) {
              const diff = p-edge-delta;
              if (Math.abs(diff)<best) {best = Math.abs(diff); shift = diff;}
            }
            delta += shift;
          }
          if (start) {
            t.start = round(clamp(old.start+delta,Math.max(0,old.start-old.offset),old.end-.01));
            t.offset = Math.max(0,round(old.offset+t.start-old.start));
          } else if (end) t.end = round(Math.max(old.start+.01,old.end+delta));
          else {
            t.start = round(Math.max(0,old.start+delta));
            t.end = round(old.end+t.start-old.start);
          }
          position();
        });
      };
    }
    scroller.scrollLeft = scroll;
    sync();
  }
  const layer = el(player,'div','tr-layer');
  function fit() {
    const bounds = player.getBoundingClientRect();
    const canvas = $('#clip-canvas-area').getBoundingClientRect();
    const ratio = clip()?.square ? 1 : 16/9;
    const width = Math.min(bounds.width,bounds.height*ratio);
    const area = !stage.hidden && canvas.width && !clip()?.square ?
      [canvas.left-bounds.left,canvas.top-bounds.top,canvas.width,canvas.height] :
      [(bounds.width-width)/2,(bounds.height-width/ratio)/2,width,width/ratio];
    ['left','top','width','height'].forEach((key,i) => layer.style[key] = area[i]+'px');
  }
  const observer = new ResizeObserver(fit);
  observer.observe(player);
  observer.observe($('#clip-canvas-area'));
  function mediaFor(t) {
    const box = el(layer,'div','tr-box');
    const media = el(box,t.kind);
    media.preload = 'metadata';
    media.playsInline = true;
    media.src = '/api/review/track?id='+encodeURIComponent(draftProject.id)+'&asset='+encodeURIComponent(t.asset);
    media.onloadedmetadata = media.onerror = () => sync();
    media.onseeked = () => { if (draftVideo.paused && media.retrySeek) sync(); };
    el(box,'i');
    return {box,media};
  }
  function mix(entry,t) {
    const {media} = entry;
    media.muted = draftVideo.muted || t.muted;
    if (t.volume > 1 && !entry.gain && window.AudioContext) {
      if (!context) {
        context = new AudioContext();
        bus = context.createDynamicsCompressor();
        bus.threshold.value = -2;
        bus.knee.value = 0;
        bus.ratio.value = 20;
        bus.connect(context.destination);
      }
      entry.gain = context.createGain();
      entry.source = context.createMediaElementSource(media);
      entry.source.connect(entry.gain).connect(bus);
    }
    if (entry.gain) {
      media.volume = 1;
      entry.gain.gain.value = t.volume;
      if (!draftVideo.paused && context.state === 'suspended') context.resume().catch(()=>{});
    } else media.volume = Math.min(1,t.volume);
  }
  function sync() {
    cancelAnimationFrame(frame);
    const c = clip();
    if (!c || !cache.size) {
      if (!c) for (const {media} of cache.values()) media.pause();
      return;
    }
    const time = timing();
    for (const mark of lanes.querySelectorAll('.tr-mark')) {
      const linked = mark.dataset.linked === '1';
      const duration = global ? time.total : linked ? c.end-c.start : length(c);
      mark.style.left = pct(clamp(cursor({linked},time)/Math.max(.01,duration),0,1));
    }
    for (const entry of cache.values()) {
      const {media,box,t,scope} = entry;
      const at = scope ? time.offset+time.local : t.linked ? time.source : time.local;
      const pos = t.offset+at-t.start;
      const active = !media.error && (!scope || c.selected) && time.source >= 0 && time.source < c.end-c.start &&
        at >= t.start && at < t.end && !(pos >= media.duration);
      const editable = !panel.hidden && scope === global && !t.locked && (scope || !c.exported);
      if (scope === global && t.id === selected && !panel.hidden) {
        const warning = panel.querySelector('#tr-source');
        if (warning && media.error) warning.textContent = 'Arquivo ausente ou incompatível. Localize a mídia novamente.';
      }
      box.hidden = !active || t.hidden || t.kind !== 'video';
      if (!box.hidden) {
        box.classList.toggle('tr-edit',editable);
        box.classList.toggle('tr-selected',editable && t.id === selected);
        Object.assign(box.style,{left:pct(t.x),top:pct(t.y),width:pct(t.w),height:pct(t.h)});
        media.style.opacity = t.opacity;
      }
      if (!active || draftVideo.paused || draftVideo.seeking || draftVideo.readyState < 3) media.pause();
      if (!active || !media.readyState) continue;
      mix(entry,t);
      media.playbackRate = t.linked ? speed(c) : 1;
      media.retrySeek = media.seeking;
      if (Math.abs(media.currentTime-pos) > (draftVideo.paused ? .012 : .065) && !media.seeking)
        media.currentTime = Math.max(0,pos);
      if (!draftVideo.paused && !draftVideo.seeking && draftVideo.readyState >= 3 && media.paused && !entry.pending) {
        entry.pending = media.play().catch(()=>{}).finally(() => entry.pending = null);
      }
    }
    if (!draftVideo.paused) frame = requestAnimationFrame(sync);
  }
  function refresh() {
    const c = clip();
    if (!c) return release();
    if (project !== draftProject) {project = draftProject; global = false; selected = null;}
    project.globalTracks ??= [];
    c.tracks ??= [];
    open.setAttribute('aria-pressed',String(!panel.hidden));
    if (!panel.hidden) inspector();
    if (c.previewAvailable === false) { prune(new Set()); timeline(); return; }
    const active = new Set();
    let z = 0;
    for (const scope of [false,true]) for (const t of scope ? project.globalTracks : c.tracks) {
      const key = [project.id,scope,t.id,t.asset].join('/');
      active.add(key);
      if (!cache.has(key)) cache.set(key,mediaFor(t));
      const entry = cache.get(key);
      Object.assign(entry,{t,scope});
      entry.box.style.zIndex = ++z;
      entry.box.onpointerdown = e => {
        const resize = e.target.matches('i');
        drag(e,t,(dx,dy,old) => {
          dx /= layer.clientWidth;
          dy /= layer.clientHeight;
          if (resize) {
            t.w = clamp(old.w+dx,.05,1-old.x);
            t.h = clamp(old.h+dy,.05,1-old.y);
          } else {
            t.x = clamp(old.x+dx,0,1-old.w);
            t.y = clamp(old.y+dy,0,1-old.h);
          }
        });
      };
    }
    prune(active);
    timeline();
    fit();
    sync();
  }
  function prune(active) {
    for (const [key,{media,box,source,gain}] of cache) if (!active.has(key)) {
      media.pause();
      media.onloadedmetadata = media.onerror = media.onseeked = null;
      media.removeAttribute('src');
      media.load();
      source?.disconnect();
      gain?.disconnect();
      box.remove();
      cache.delete(key);
    }
  }
  function release() {
    cancelAnimationFrame(frame);
    prune(new Set());
    if (context) context.close().catch(()=>{});
    context = bus = null;
    project = null;
  }
  for (const event of ['play','pause','seeking','seeked','timeupdate','volumechange','ratechange','waiting'])
    draftVideo.addEventListener(event,sync);
  draftReview.addEventListener('keydown',e => {
    if (panel.hidden || e.target.closest('textarea,input,select,[contenteditable]') || !(e.ctrlKey || e.metaKey)) return;
    if (!['z','y'].includes(e.key.toLowerCase())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    restore(e.shiftKey || e.key.toLowerCase() === 'y');
  },true);
  window.trackStudio = {refresh,close,release};
})();
