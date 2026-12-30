// Painel Texto: seleciona palavras, apaga do vídeo, traz de volta e revisa pausas e repetições.
(() => {
  'use strict';
  const X = window.cortesText, A = window.cortesActions;
  const box = $('#draft-speech'), remove = $('#speech-remove'), restore = $('#speech-restore'), open = $('#speech-clean');
  const review = $('#speech-review'), list = $('#speech-review-list'), apply = $('#speech-review-apply'), hint = $('#speech-hint');
  let tokens = [], nodes = [], request = 0, owner = null, loaded = null, anchor = 0, focus = 0, picked = false, found = [], playing = -1;
  const seen = new Map();
  const clip = () => draftProject?.clips[draftIndex];
  const range = () => picked ? Array.from({length:Math.abs(focus-anchor)+1},(_,i) => Math.min(anchor,focus)+i) : [];
  const message = text => { $('#draft-message').textContent = text; };

  async function load() {
    const project = draftProject, c = clip(), mine = ++request;
    if (!c) return;
    // Depois de apagar o começo ou o fim, as palavras que saíram continuam na lista.
    const id = project.id+'/'+c.id, wide = seen.get(id) || [c.start,c.end];
    wide[0] = Math.min(wide[0],c.start); wide[1] = Math.max(wide[1],c.end);
    seen.set(id,wide);
    const key = id+'/'+wide+'/'+c.exported;
    if (owner !== id) { owner = id; loaded = null; tokens = []; clear(); closeReview(); box.textContent = 'Carregando…'; }
    if (loaded?.key === key) return refresh();
    if (c.exported) {
      loaded = null;
      try { const {text} = await api('/api/projects/speech',{id:project.id,from:c.start,to:c.end}); if (mine === request) { tokens = []; nodes = []; box.textContent = text || 'Nenhuma fala reconhecida neste trecho.'; buttons(); } }
      catch (error) { if (mine === request) box.textContent = error.message; }
      return;
    }
    try {
      const data = await api('/api/projects/captions',{id:project.id,clipId:c.id,from:wide[0],to:wide[1]});
      if (mine !== request) return;
      loaded = {key,...data};
      refresh();
    } catch (error) { if (mine === request) box.textContent = error.message; }
  }
  function refresh() {
    const c = clip();
    if (!loaded || !c) return;
    const next = X.tokens(loaded.cues,loaded.words,new Map(c.captionEdits || []));
    if (JSON.stringify(next) !== JSON.stringify(tokens) || nodes.length !== next.length) {
      tokens = next;
      if (picked && Math.max(anchor,focus) >= tokens.length) clear();
      nodes = tokens.map((token,i) => {
        const node = document.createElement('span');
        node.id = 'speech-'+i;
        node.dataset.word = i;
        node.setAttribute('role','option');
        node.textContent = token.text;
        return node;
      });
      box.replaceChildren(...nodes.flatMap(node => [node,' ']));
      if (!nodes.length) box.textContent = 'Nenhuma fala reconhecida neste trecho.';
    }
    hint.hidden = !tokens.length || !tokens.some(t => /\s/.test(t.text));
    draw();
  }
  function draw() {
    const c = clip(), chosen = new Set(range());
    nodes.forEach((node,i) => {
      const out = X.isOut(c,tokens[i]);
      node.classList.toggle('is-out',out);
      node.setAttribute('aria-selected',String(chosen.has(i)));
      if (out) node.setAttribute('aria-label',tokens[i].text+', apagado'); else node.removeAttribute('aria-label');
    });
    if (picked) box.setAttribute('aria-activedescendant','speech-'+focus); else box.removeAttribute('aria-activedescendant');
    buttons();
  }
  function buttons() {
    const c = clip(), chosen = range(), free = c && !c.exported;
    remove.disabled = !free || !chosen.some(i => !X.isOut(c,tokens[i]));
    restore.hidden = !free || !chosen.some(i => X.isOut(c,tokens[i]));
    open.disabled = !free || !tokens.length;
  }
  function clear() { picked = false; anchor = focus = 0; }
  function pick(index,extend) {
    focus = Math.max(0,Math.min(tokens.length-1,index));
    if (!extend || !picked) anchor = focus;
    picked = tokens.length > 0;
    draw();
    nodes[focus]?.scrollIntoView({block:'nearest'});
  }
  const goto = index => { if (tokens[index] && !X.isOut(clip(),tokens[index])) { draftVideo.pause(); resetDraftRange(); seekDraftTime(tokens[index].start); } };
  const change = (label,make) => cortesScreen.run(ctx => { A.apply(ctx.clip,make(ctx.clip,ctx.newId)); return label; });
  remove.onclick = () => { const chosen = range(); change('Apagar pelo texto',(c,id) => X.cut(c,tokens,chosen,id)); box.focus({preventScroll:true}); };
  restore.onclick = () => {
    const chosen = range().filter(i => X.isOut(clip(),tokens[i])), media = draftMediaBounds(clip());
    change('Trazer de volta',(c,id) => {
      const next = X.restore(c,tokens,chosen,id);
      if (next.start < media.start-.001 || next.end > media.end+.001) throw new Error('Esta fala está fora do vídeo disponível.');
      return next;
    });
    box.focus({preventScroll:true});
  };

  const wordAt = event => event.target.closest?.('[data-word]') || document.elementFromPoint(event.clientX,event.clientY)?.closest?.('#draft-speech [data-word]');
  let dragging = false;
  box.addEventListener('pointerdown',event => {
    const node = wordAt(event);
    if (!node || event.button !== 0) return;
    event.preventDefault();
    box.focus({preventScroll:true});
    dragging = true;
    pick(Number(node.dataset.word),event.shiftKey);
    if (!event.shiftKey) goto(focus);
  });
  box.addEventListener('pointermove',event => { const node = dragging && event.buttons && wordAt(event); if (node && Number(node.dataset.word) !== focus) pick(Number(node.dataset.word),true); });
  window.addEventListener('pointerup',() => { dragging = false; });
  box.addEventListener('keydown',event => {
    const step = {ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
    if (!tokens.length || event.ctrlKey || event.metaKey || event.altKey) return;
    if (step) pick(picked ? focus+step : 0,event.shiftKey);
    else if (event.key === 'Home') pick(0,event.shiftKey);
    else if (event.key === 'End') pick(tokens.length-1,event.shiftKey);
    else if (event.key === 'Enter') goto(focus);
    else if (event.key === 'Delete' || event.key === 'Backspace') { if (!remove.disabled) remove.click(); else if (!restore.hidden) restore.click(); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  });

  const names = {pause:'Silêncio de',repeat:'Repetição:',filler:'Hesitação:'};
  function closeReview() { review.hidden = true; list.replaceChildren(); found = []; }
  open.onclick = () => {
    found = X.suggest(clip(),tokens);
    list.replaceChildren(...found.map((item,i) => {
      const label = document.createElement('label'), input = document.createElement('input'), go = document.createElement('button'), row = document.createElement('div');
      label.className = 'editor-check'; row.className = 'speech-suggestion';
      Object.assign(input,{type:'checkbox',checked:true});
      input.dataset.index = i;
      input.onchange = count;
      label.append(input,' '+names[item.type]+' '+item.text);
      Object.assign(go,{type:'button',className:'secondary',textContent:formatBound(Math.max(0,item.at-clip().start)),title:'Ir até aqui',onclick:() => { draftVideo.pause(); resetDraftRange(); seekDraftTime(item.at); }});
      row.append(label,go);
      return row;
    }));
    if (!found.length) list.textContent = 'Nada para remover neste corte.';
    review.hidden = false;
    count();
    (list.querySelector('input') || $('#speech-review-close')).focus();
  };
  const chosen = () => [...list.querySelectorAll('input:checked')].map(input => found[Number(input.dataset.index)]);
  function count() { const n = chosen().length; apply.disabled = !n; apply.textContent = n ? 'Remover '+n : 'Remover'; }
  apply.onclick = () => { const selected = chosen(); change('Remover pausas e repetições',(c,id) => X.apply(c,tokens,selected,id)); closeReview(); open.focus(); };
  $('#speech-review-close').onclick = () => { closeReview(); open.focus(); };

  draftVideo.addEventListener('timeupdate',() => {
    if (!nodes.length || box.closest('[hidden]')) return;
    const at = draftTime(), now = tokens.findIndex(t => at >= t.start && at < t.end);
    if (now === playing) return;
    nodes[playing]?.classList.remove('is-now');
    nodes[playing = now]?.classList.add('is-now');
    if (!draftVideo.paused) nodes[now]?.scrollIntoView({block:'nearest'});
  });
  cortesStore.subscribe(type => { if (type === 'open') { closeReview(); seen.clear(); owner = null; } if (['change','restore'].includes(type)) queueMicrotask(() => { if (!review.hidden) closeReview(); refresh(); }); });
  window.cortesTextView = {load,reset() { loaded = null; load(); }};
})();
