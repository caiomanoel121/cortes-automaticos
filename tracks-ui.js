(() => {
  'use strict';
  const panel = $('#tracks-panel'), more = $('#tracks-more');
  if (!panel || !more) return;
  const stage = $('#clip-stage'), player = $('#clip-player');
  const clip = () => draftProject?.clips[draftIndex];
  const speed = c => c.effects?.speed || 1;
  const length = draftLength;
  const motion = window.cortesMotion;
  const clamp = (n,min,max) => Math.min(max, Math.max(min,n));
  const round = n => Math.round(n * 1000) / 1000;
  const pct = n => n * 100 + '%';
  const cache = new Map();
  let global = false, selected, project, active = false, frame, context, bus;
  const list = () => global ? draftProject.globalTracks : clip().tracks;
  function edit(change) {
    if(draftSubmitting)return;
    change();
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
  const toOutput = source => draftOutput(clip(),clip().start+source)/speed(clip());
  // Trechos com fala no tempo do corte pronto: frases do vídeo e narrações da mesma lista.
  let talkKey, talk = [];
  function talking(scope,time) {
    const c = clip(), items = scope ? draftProject.globalTracks || [] : c.tracks || [], kept = draftKept(c);
    const key = JSON.stringify([scope,c.id,c.start,time.offset,speed(c),kept,c.pieces,previewCues.length,previewCues[0]?.start,items.filter(t => t.voice),scope && c.tracks?.filter(t => t.voice)]);
    if (key !== talkKey) {
      talkKey = key;
      const shift = scope ? time.offset : 0;
      talk = window.cortesDuck.merge([
        ...window.cortesDuck.speech(previewCues,window.cortesTime.spans(c,kept),c.start,speed(c)).map(([a,b]) => [a+shift,b+shift]),
        ...(scope ? window.cortesDuck.voices(c.tracks,length(c)).map(([a,b]) => [a+shift,b+shift]) : []),
        ...items.filter(t => t.voice && !t.muted).map(t => t.linked ? [toOutput(t.start),toOutput(t.end)] : [t.start,t.end])]);
    }
    return talk;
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
    active = true;
    window.cortesScreen?.select('track',[id],scope ? 'montage' : 'clip');
    refresh();
  }
  function close() {
    active = false;
    sync();
  }
  async function choose(old,target = global) {
    const current = clip(), scope = target;
    global = scope;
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
          // Imagem em vídeo acompanha a fala; música e narração seguem o tempo final.
          const linked = !scope && kind === 'video';
          const start = round(Math.max(0, cursor({linked})));
          selected = crypto.randomUUID();
          list().push({id:selected,asset,name,kind,hasAudio:media.hasAudio,start,end:round(start+duration),offset:0,
            x:.05,y:.05,w:.4,h:.4,opacity:1,volume:1,hidden:false,locked:false,muted:false,linked});
        }
      });
      show(scope,old ? old.id : selected);
    } catch (error) {
      $('#draft-message').textContent = error.message;
    }
  }
  function inspector() {
    panel.replaceChildren();
    more.replaceChildren();
    const row = () => el(more,'div','tr-row');
    const items = list(), t = items.find(item => item.id === selected);
    if (!t) return;
    el(panel,'strong','',t.name);
    el(panel,'small','',global ? 'Toca só na montagem.' : 'Acompanha este corte em todas as exportações.');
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
    const mix = el(panel,'div','tr-row');
    if (t.end > span(t)+.001) el(panel,'small','tr-warning','A parte além do limite será preservada no projeto.');
    function field(parent,label,key,min,max,factor=1) {
      const input = el(el(parent,'label','',label),'input');
      Object.assign(input,{type:'number',min,max,step:factor === 1 ? .001 : 1,value:round(t[key]*factor),disabled:locked});
      input.onchange = () => {
        if (!Number.isFinite(input.valueAsNumber)) { input.value = round(t[key]*factor); return; }
        edit(() => {
          const value = round(clamp(input.valueAsNumber,min,max)/factor);
          if (t.keys?.[key]) window.cortesMotionView.put(t,'track',key,value,window.cortesActions.motionTime(window.cortesScreen.context(),'track',t).at);
          else t[key] = value;
          t.x = Math.min(t.x,1-t.w);
          t.y = Math.min(t.y,1-t.h);
        });
      };
    }
    const times = row();
    field(times,'Início (s)','start',0,t.end-.01);
    field(times,'Fim (s)','end',t.start+.01,864000);
    field(times,'Pular (s)','offset',0,864000);
    if (t.hasAudio !== false) field(mix,'Volume (%)','volume',0,200,100);
    if (t.hasAudio !== false) {
      const speech = row();
      if (!t.voice) button(speech,'Abaixar na fala',() => edit(() => { if (t.duck) delete t.duck; else t.duck = .75; }),locked,Boolean(t.duck));
      button(speech,'É uma voz',() => edit(() => { if (t.voice) delete t.voice; else { t.voice = true; delete t.duck; } }),locked,Boolean(t.voice));
      if (t.duck) field(speech,'Abaixar (%)','duck',5,100,100);
    }
    if (video) field(row(),'Opacidade (%)','opacity',0,100,100);
    if (!global) {
      button(more,t.linked ? 'Soltar da fala' : 'Prender à fala e à velocidade',() => edit(() => {
        const ratio = t.linked ? 1/speed(clip()) : speed(clip());
        t.start = round(t.start * ratio);
        t.end = round(t.end * ratio);
        t.linked = !t.linked;
      }),locked,t.linked);
      el(more,'small','',t.linked ? 'Tempos na mídia original.' : 'Tempo de saída · desvio da origem '+round(t.start-t.offset)+' s');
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
    function copy(props) {
      selected = crypto.randomUUID();
      items.splice(i+1,0,{...t,...props,id:selected});
    }
    if (video) {
      const silent = t.hasAudio === false;
      button(more,silent ? 'Vídeo sem áudio' : 'Separar áudio',() => edit(() => {
        copy({name:'Áudio · '+t.name.slice(0,192),kind:'audio',hidden:false,muted:false});
        t.muted = true;
      }),locked || silent);
    }
    if(!t.locked){
      const sameClock=items.filter(x=>x.linked===t.linked);
      const previousEnd=Math.max(0,...sameClock.filter(x=>x!==t&&x.start<t.start).map(x=>x.end));
      const gap=t.start-previousEnd;
      const later=sameClock.filter(x=>x.start>=t.start);
      button(more,'Fechar espaço e mover seguintes',()=>edit(()=>{
        for(const item of later){item.start=round(item.start-gap);item.end=round(item.end-gap);}
      }),locked||gap<=.001||later.some(x=>x.locked));
    }
    button(panel,'Trocar ou localizar arquivo',() => choose(t),locked);
  }

  function drag(event,t,move) {
    if (draftSubmitting || event.button !== 0 || t.locked || (!global && clip().exported)) return;
    event.preventDefault();
    event.stopPropagation();
    draftVideo.pause();
    const node = event.currentTarget, old = {...t};
    node.setPointerCapture(event.pointerId);
    node.onpointermove = e => {
      move(e.clientX-event.clientX,e.clientY-event.clientY,old,e);
      sync();
    };
    node.onlostpointercapture = () => {
      node.onpointermove = node.onlostpointercapture = null;
      if (!list().includes(t)) return;
      selected = t.id;
      if (JSON.stringify(old) !== JSON.stringify(t)) queueEditorSave();
      show(global,t.id);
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
  function mix(entry,t,volume) {
    const {media} = entry;
    media.muted = draftVideo.muted || t.muted;
    if (volume > 1 && !entry.gain && window.AudioContext) {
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
      entry.gain.gain.value = volume;
      if (!draftVideo.paused && context.state === 'suspended') context.resume().catch(()=>{});
    } else media.volume = Math.max(0,Math.min(1,volume));
  }
  function sync() {
    cancelAnimationFrame(frame);
    const c = clip();
    if (!c || !cache.size) {
      if (!c) for (const {media} of cache.values()) media.pause();
      return;
    }
    const time = timing();
    for (const entry of cache.values()) {
      const {media,box,t,scope} = entry;
      const at = scope ? time.offset+time.local : t.linked ? time.source : time.local;
      const pos = t.offset+at-t.start;
      const live = !media.error && (!scope || c.selected) && time.source >= 0 && time.source < c.end-c.start &&
        at >= t.start && at < t.end && !(pos >= media.duration);
      const editable = active && scope === global && !t.locked && (scope || !c.exported);
      if (scope === global && t.id === selected && active) {
        const warning = panel.querySelector('#tr-source');
        if (warning && media.error) warning.textContent = 'Arquivo ausente ou incompatível. Localize a mídia novamente.';
      }
      box.hidden = !live || t.hidden || t.kind !== 'video';
      if (!box.hidden) {
        box.classList.toggle('tr-edit',editable);
        box.classList.toggle('tr-selected',editable && t.id === selected);
        const nodes = motion.isMoving(t,'track') && motion.nodes(t,'track',t.end-t.start,t.offset);
        const size = nodes ? nodes.scale.f(pos) : 1, w = t.w*size, h = t.h*size;
        Object.assign(box.style,{left:pct(nodes ? nodes.x.f(pos)-w/2 : t.x),top:pct(nodes ? nodes.y.f(pos)-h/2 : t.y),width:pct(w),height:pct(h),
          transform:nodes ? 'rotate('+nodes.rotate.f(pos)+'deg)' : ''});
        window.cortesLookView?.style(box,media,t);
        media.style.opacity = nodes ? Math.max(0,Math.min(1,nodes.opacity.f(pos))) : t.opacity;
      }
      if (!live || draftVideo.paused || draftVideo.seeking || draftVideo.readyState < 3) media.pause();
      if (!live || !media.readyState) continue;
      // Presa à fala, fica muda no quadro parado e ao contrário, como no arquivo final.
      const still = !scope && t.linked && c.pieces && ['freeze','reverse'].some(key => window.cortesTime.locate(c,draftTime(),draftKept(c)).range?.[key]);
      mix(entry,t,still ? 0 : motion.valueAt(t,'volume',pos)*(t.duck && !t.voice ? window.cortesDuck.level(talking(scope,time),t.duck,scope ? time.offset+time.local : time.local) : 1));
      media.playbackRate = t.linked ? draftVideo.playbackRate || speed(c) : 1;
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
    if (active && list()?.some(t => t.id === selected)) inspector();
    else active = false;
    if (c.previewAvailable === false) { prune(new Set()); return; }
    const used = new Set();
    let z = 0;
    for (const scope of [false,true]) for (const t of scope ? project.globalTracks : c.tracks) {
      const key = [project.id,scope,t.id,t.asset].join('/');
      used.add(key);
      if (!cache.has(key)) cache.set(key,mediaFor(t));
      const entry = cache.get(key);
      Object.assign(entry,{t,scope});
      entry.box.style.zIndex = ++z;
      entry.box.onpointerdown = e => {
        const resize = e.target.matches('i');
        drag(e,t,(dx,dy,old) => {
          dx /= layer.clientWidth;
          dy /= layer.clientHeight;
          const at = window.cortesActions.motionTime(window.cortesScreen.context(),'track',old).at, was = prop => motion.valueAt(old,prop,at);
          const put = (prop,value) => window.cortesMotionView.put(t,'track',prop,value,at);
          if (resize && t.keys?.size) put('size',clamp(was('size')+dx,.05,1));
          else if (resize) {
            t.w = clamp(old.w+dx,.05,1-old.x);
            t.h = clamp(old.h+dy,.05,1-old.y);
          } else {
            put('x',clamp(was('x')+dx,0,1-old.w));
            put('y',clamp(was('y')+dy,0,1-old.h));
          }
        });
      };
    }
    prune(used);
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
  function put(track,start,duration,{also,clipId = clip()?.id} = {}) {
    const owner = draftProject?.clips.find(c => c.id === clipId);
    if (!owner || owner.exported || draftSubmitting) return false;
    global = false;
    edit(() => {
      also?.();
      selected = crypto.randomUUID();
      (owner.tracks ??= []).push({x:0,y:0,w:1,h:1,opacity:1,volume:1,offset:0,hidden:false,locked:false,muted:false,...track,id:selected,start:round(start),end:round(start+duration)});
    });
    if (owner === clip()) show(false,selected);
    return true;
  }
  // No fim do corte, volta ao começo.
  const rewind = () => { if (timing().local >= length(clip())-.1) seekDraftOutput(0); };
  // O som do vídeo vira uma faixa presa à fala; o vídeo fica mudo.
  function detach({asset,offset}) {
    const c = clip(), fx = c.effects, loud = (fx?.volume ?? 100)/100;
    if (c.tracks?.some(t => t.kind === 'audio' && t.linked && t.asset === asset)) return false;
    // Os pontos de volume vão junto, no tempo da mídia.
    const keys = fx?.keys?.volume?.map(k => ({...k,t:round(k.t+offset-c.start),v:Math.min(2,k.v/100)}));
    const done = put({asset,offset:round(offset),name:'Som do vídeo',kind:'audio',hasAudio:true,linked:true,muted:!!fx?.mute,volume:Math.min(2,loud),...(keys?.length ? {keys:{volume:keys}} : {})},0,c.end-c.start,{also:() => {
      c.effects = window.cortesEffects.normalize({...fx,volume:0},c);
      if (c.effects.keys?.volume) delete c.effects.keys.volume;
    }});
    window.cortesEditor?.reloadFields();
    return done;
  }
  window.trackStudio = {put,rewind,detach,outputTime:() => timing().local,refresh,close,release,wave:waveform,
    add:scope => choose(undefined,scope),
    pick(scope,id) { global = scope; selected = id; active = true; refresh(); }};
})();
