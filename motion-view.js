// Painel "Movimento": animações prontas e pontos (◆) no instante do cursor.
(() => {
  'use strict';
  const M = window.cortesMotion, A = window.cortesActions, panel = $('#motion-panel');
  const names = {x:'Posição horizontal (%)',y:'Posição vertical (%)',size:'Tamanho (%)',rotate:'Giro (°)',opacity:'Opacidade (%)',
    volume:'Volume (%)',zoom:'Zoom (%)',panX:'Mover para os lados',panY:'Mover para cima ou baixo'};
  const percent = new Set(['x','y','size','opacity','volume']);
  const node = (tag,props = {},...children) => { const n = Object.assign(document.createElement(tag),props); n.append(...children); return n; };

  // Item selecionado: o objeto que guarda os pontos, seu tipo e o instante do cursor no relógio dele.
  function target() {
    const c = draftProject?.clips[draftIndex], {kind,ids} = cortesStore.selection;
    if (!c || ids.length !== 1) return null;
    const ctx = cortesScreen.context();
    if (kind === 'overlay') return {kind,item:c.effects?.overlays?.[Number(ids[0])],...A.motionTime(ctx,kind,c.effects?.overlays?.[Number(ids[0])])};
    if (kind === 'track') {
      const item = (cortesStore.scope === 'montage' ? draftProject.globalTracks : c.tracks || []).find(t => t.id === ids[0]);
      return {kind,item,...A.motionTime(ctx,kind,item)};
    }
    return kind === 'piece' ? {kind:'clip',item:c.effects,...A.motionTime(ctx,'clip',c)} : null;
  }
  const propsOf = ({kind,item}) => kind === 'clip' ? ['zoom','panX','panY','volume'] : kind === 'overlay' ? ['x','y','size','rotate','opacity'] :
    [...(item.kind === 'video' ? ['x','y','size','rotate','opacity'] : []),...(item.hasAudio === false ? [] : ['volume'])];
  const factor = (kind,prop) => kind === 'track' && percent.has(prop) ? 100 : 1;
  const base = (item,prop) => prop === 'size' && item.w !== undefined ? 'w' : prop;

  // Muda um valor: com pontos, grava no cursor; sem pontos, vale para o item inteiro.
  function put(item,kind,prop,value,at) {
    const [min,max] = M.limits[kind][prop];
    value = Math.max(min,Math.min(max,value));
    if (item.keys?.[prop]) { M.setKey(item,prop,at,value); return; }
    if (prop === 'size' && item.w !== undefined) { item.h = Math.min(1,item.h*value/item.w); item.w = value; }
    else item[prop] = value;
  }
  function change(label,run) {
    try {
      cortesStore.edit(label,() => {
        const c = draftProject.clips[draftIndex];
        if (cortesStore.selection.kind === 'piece' && !c.effects) c.effects = window.cortesEffects.normalize({},c);
        run(target());
      });
      $('#draft-message').textContent = '';
    } catch (error) { $('#draft-message').textContent = error.message; }
    window.cortesEditor?.reloadFields();
    window.trackStudio?.refresh();
    window.cortesScreen.refresh();
    draw();
  }

  function draw() {
    if (!panel || panel.closest('[hidden]')) return;
    const found = target();
    if (!found || !found.item && found.kind !== 'clip') { panel.replaceChildren(); return; }
    const {kind,at,from,length} = found, item = found.item || window.cortesEffects.normalize({},draftProject.clips[draftIndex]);
    const locked = !!item.locked || draftProject.clips[draftIndex].exported && cortesStore.scope !== 'montage';
    const focus = document.activeElement?.dataset?.motion;
    const inside = at >= from-.001 && at <= from+length+.001, parts = [];
    if (kind !== 'clip' && (kind === 'overlay' || item.kind === 'video')) {
      const grid = node('div',{className:'editor-fx-grid'});
      for (const [side,label] of [['in','Entrada'],['out','Saída']]) {
        const select = node('select',{disabled:locked},new Option('Nenhuma',''),...Object.entries(M.entrances).map(([value,name]) => new Option(name,value)));
        select.value = item.anim?.[side]?.type || '';
        select.dataset.motion = side;
        select.onchange = () => change('Animação',({item}) => {
          const anim = {...item.anim};
          if (select.value) anim[side] = {type:select.value,seconds:anim[side]?.seconds || .4}; else delete anim[side];
          if (Object.keys(anim).length) item.anim = anim; else delete item.anim;
        });
        const seconds = node('input',{type:'number',min:.1,max:5,step:.1,value:item.anim?.[side]?.seconds ?? .4,disabled:locked || !item.anim?.[side]});
        seconds.dataset.motion = side+'-seconds';
        seconds.onchange = () => { if (seconds.checkValidity() && seconds.value) change('Duração da animação',({item}) => { item.anim[side] = {...item.anim[side],seconds:seconds.valueAsNumber}; }); };
        grid.append(node('label',{},label,select),node('label',{},'Duração (s)',seconds));
      }
      const loop = node('select',{disabled:locked},new Option('Nenhum',''),...Object.entries(M.loops).map(([value,name]) => new Option(name,value)));
      loop.value = item.anim?.loop || '';
      loop.dataset.motion = 'loop';
      loop.onchange = () => change('Animação',({item}) => {
        const anim = {...item.anim};
        if (loop.value) anim.loop = loop.value; else delete anim.loop;
        if (Object.keys(anim).length) item.anim = anim; else delete item.anim;
      });
      parts.push(grid,node('label',{},'Movimento contínuo',loop));
    }
    parts.push(node('p',{className:'view-hint',textContent:'Para criar movimento: marque ◆ aqui, leve o cursor a outro instante e mude o valor.'}));
    if (!inside) parts.push(node('p',{className:'view-hint',textContent:'Leve o cursor para dentro do item.'}));
    let current;
    for (const prop of propsOf({kind,item})) {
      const key = M.keyAt(item,prop,at), many = factor(kind,prop), [min,max] = M.limits[kind][prop], animated = !!item.keys?.[prop];
      if (key) current = key;
      const input = node('input',{type:'number',min:min*many,max:max*many,step:prop === 'size' || kind === 'track' ? .5 : 1,
        value:Math.round(M.valueAt(item,prop,at)*many*10)/10,disabled:locked || animated && !inside});
      input.dataset.motion = prop;
      input.onchange = () => { if (Number.isFinite(input.valueAsNumber)) change(names[prop].replace(/ \(.*/,''),t => put(t.item,t.kind,prop,input.valueAsNumber/many,t.at)); else draw(); };
      const mark = node('button',{type:'button',className:'secondary motion-key',textContent:key ? '◆' : '◇',disabled:locked || !inside});
      mark.dataset.motion = prop+'-key';
      mark.setAttribute('aria-pressed',String(!!key));
      mark.setAttribute('aria-label',(key ? 'Tirar' : 'Marcar')+' ponto de '+names[prop].replace(/ \(.*/,'').toLowerCase());
      mark.title = mark.getAttribute('aria-label');
      mark.classList.toggle('has-keys',animated);
      mark.onclick = () => change(key ? 'Tirar ponto' : 'Marcar ponto',t => key ? M.removeKey(t.item,prop,t.at) : M.setKey(t.item,prop,t.at,M.valueAt(t.item,prop,t.at)));
      parts.push(node('div',{className:'motion-row'},node('label',{},names[prop],input),mark));
    }
    const times = [...new Set(Object.values(item.keys || {}).flat().map(k => k.t))].sort((a,b) => a-b);
    if (times.length) {
      const go = t => () => { cortesScreen.seekItem(kind,item,t); draw(); };
      const before = times.filter(t => t < at-.05).at(-1), after = times.find(t => t > at+.05);
      const previous = node('button',{type:'button',className:'secondary',textContent:'‹ Ponto anterior',disabled:before === undefined,onclick:go(before)});
      const next = node('button',{type:'button',className:'secondary',textContent:'Próximo ponto ›',disabled:after === undefined,onclick:go(after)});
      previous.dataset.motion = 'previous'; next.dataset.motion = 'next';
      const ease = node('select',{disabled:locked || !current},...Object.entries(M.eases).map(([value,name]) => new Option(name,value)));
      ease.value = current?.ease || 'linear';
      ease.dataset.motion = 'ease';
      ease.onchange = () => change('Ritmo do movimento',t => { for (const prop of propsOf(t)) { const k = M.keyAt(t.item,prop,t.at); if (k) k.ease = ease.value; } });
      const clear = node('button',{type:'button',className:'secondary',textContent:'Tirar todos os pontos',disabled:locked,
        onclick:() => change('Tirar pontos',t => { for (const prop of Object.keys(t.item.keys || {})) t.item[base(t.item,prop)] = M.valueAt(t.item,prop,t.at); delete t.item.keys; })});
      clear.dataset.motion = 'clear';
      parts.push(node('div',{className:'editor-fx-grid'},previous,next),node('label',{},'Ritmo até o próximo ponto',ease),clear);
    }
    panel.replaceChildren(...parts);
    if (focus) panel.querySelector('[data-motion="'+focus+'"]')?.focus({preventScroll:true});
  }
  cortesStore.subscribe(() => queueMicrotask(draw));
  for (const event of ['seeked','pause']) draftVideo.addEventListener(event,draw);
  panel?.closest('details')?.addEventListener('toggle',draw);
  window.cortesMotionView = {draw,put};
})();
