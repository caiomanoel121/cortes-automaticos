(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const {make,guard,cover} = window.cortesLibrary, art = window.cortesArt;
  const screen = $('#picker'), stage = $('#picker-screen'), film = $('#picker-video'), strip = $('#picker-strip');
  const titleBox = $('#picker-title'), textBox = $('#picker-text'), actions = $('#picker-actions');
  const player = $('#clip-player'), home = player.nextElementSibling;
  // `result` é um projeto que já terminou; sem ele a tela mostra o projeto em revisão.
  let result = null, at = 0, busy = null, undo = null, undoTimer = null, textTimer = null;

  const clipText = clip => [clip.description,clip.descriptionEdited ? '' : (clip.tags || []).join(' ')].filter(Boolean).join('\n\n');
  const clips = () => result ? result.clips : (draftProject?.clips || []).filter(clip => !clip.discarded);
  const current = () => clips()[at];
  const isReady = clip => Boolean(result || clip.exported);
  const fileOf = clip => clip.captionedName || clip.file || clip.name;
  const projectId = () => result ? result.id : draftProject.id;
  const length = clip => result ? clip.end-clip.start : draftLength(clip);
  const clock = seconds => Math.floor(Math.round(seconds)/60) + ':' + String(Math.round(seconds)%60).padStart(2,'0');
  const button = (text,className,task) => make('button',{type:'button',textContent:text,className,onclick:guard(task)});

  function grade(clip) {
    const score = clip.aiScore ?? clip.score;
    if (!Number.isFinite(score)) return null;
    return score >= 85 ? [3,'Um dos melhores'] : score >= 70 ? [2,'Muito bom'] : [1,'Bom'];
  }
  function thumb(clip) {
    const box = make('span',{className:'thumb'});
    const chosen = make('img',{className:'chosen',alt:'',src:window.cortesCover.url(projectId(),clip.id)});
    chosen.onerror = () => chosen.remove();
    if (result) box.append(Object.assign(document.createElement('video'),{muted:true,preload:'metadata',src:'/exportados/' + encodeURIComponent(fileOf(clip)) + '#t=1'}));
    else {
      const image = make('img',{alt:'',src:'/api/review/thumbnail?id=' + encodeURIComponent(draftProject.id) + '&clip=' + encodeURIComponent(clip.id)});
      image.onerror = () => image.remove();
      box.append(image);
    }
    box.append(chosen);
    return box;
  }

  function show(done) {
    const same = !screen.hidden && (done ? result?.id === done.id : !result && screen.dataset.id === draftProject.id);
    // Depois do "+", a tela vai para o corte que acabou de chegar.
    const keep = same && !(busy?.adding && draftProject.addedClipId !== undefined) ? current()?.id : null;
    if (!same) clearNotices();
    result = done || null;
    busy = null;
    screen.dataset.id = projectId();
    screen.hidden = false;
    document.body.classList.add('is-picking');
    if (!result) stage.prepend(player);
    const list = clips(), wanted = result ? -1 : list.indexOf(draftProject.clips[draftIndex]);
    const next = list.findIndex(clip => clip.id === keep);
    at = Math.max(0,next >= 0 ? next : wanted);
    paint();
    if (!same && !screen.closest('[data-page-panel]').hidden) stage.focus({preventScroll:true});
  }
  function hide() {
    if (screen.hidden) return;
    flushText();
    clearNotices();
    film.pause();
    film.removeAttribute('src');
    film.load();
    if (player.parentElement === stage) home.before(player);
    screen.hidden = true;
    document.body.classList.remove('is-picking');
  }

  function paint(from) {
    const list = clips();
    at = Math.max(0,Math.min(at,list.length-1));
    const clip = list[at], empty = !clip;
    screen.classList.toggle('is-empty',empty);
    $('#picker-empty').hidden = !empty;
    $('#picker-project').textContent = result ? result.title : draftProject.title;
    $('#picker-place').textContent = empty ? '' : at+1 + ' de ' + list.length;
    const left = list.filter(item => !isReady(item)).length, all = $('#picker-all');
    all.hidden = !left || list.length < 2 || Boolean(busy);
    all.textContent = left === list.length ? 'Exportar os ' + left : left === 1 ? 'Exportar o que falta' : 'Exportar os ' + left + ' que faltam';
    $('#picker-before').disabled = !at || Boolean(busy);
    $('#picker-next').disabled = at >= list.length-1 || Boolean(busy);
    strip.replaceChildren(...list.map((item,index) => {
      const mini = make('button',{type:'button',className:'mini',onclick:() => go(index)},thumb(item));
      mini.setAttribute('aria-label','Corte ' + (index+1) + (isReady(item) ? ', exportado' : ''));
      if (index === at) mini.setAttribute('aria-current','true');
      if (isReady(item)) mini.insertAdjacentHTML('beforeend','<em><svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true"><path d="M1.5 6l4 4 7-8" fill="none" stroke="currentColor" stroke-width="2.6"/></svg></em>');
      return mini;
    }));
    if (!result && draftProject.canGenerateMore) {
      const more = make('button',{type:'button',className:'mini mini-more',title:'Gerar outro corte',disabled:Boolean(busy),onclick:guard(addClip)});
      more.setAttribute('aria-label','Gerar outro corte');
      more.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>';
      strip.append(more);
    }
    if (empty) { film.pause(); draftVideo.pause(); return; }
    screen.style.setProperty('--cor',art.colors[(result ? at : draftProject.clips.indexOf(clip)) % art.colors.length]);
    const mini = strip.children[at];
    strip.scrollLeft = mini.offsetLeft-strip.clientWidth/2+32;

    const ready = isReady(clip);
    const wide = result ? clip.format === 'horizontal' : window.cortesComposition.clipFormat(clip,draftProject.horizontal) === 'horizontal';
    stage.classList.toggle('is-wide',wide && !clip.square);
    stage.classList.toggle('is-square',Boolean(clip.square));
    player.hidden = ready;
    film.hidden = !ready;
    if (!ready) film.pause();
    else {
      draftVideo.pause();
      const url = '/exportados/' + encodeURIComponent(fileOf(clip));
      if (film.getAttribute('src') !== url) film.src = url;
    }
    if (!result) {
      const index = draftProject.clips.indexOf(clip);
      if (index !== draftIndex) { window.studio5?.stop(); draftIndex = index; loadDraftClip(); }
    }
    if (from) slice(from);
    $('#picker-length').textContent = clock(length(clip));
    const note = grade(clip);
    $('#picker-note').hidden = !note;
    if (note) $('#picker-note').innerHTML = '<i aria-hidden="true">' + [1,2,3].map(n => '<b' + (n <= note[0] ? ' class="on"' : '') + '></b>').join('') + '</i>' + note[1];
    const warning = Object.values(clip.warnings || {}).join(' ');
    $('#picker-warning').textContent = ready ? '' : warning;
    paintCover(clip);
    $('#picker-describe').hidden = Boolean(busy);
    titleBox.value = clip.title || '';
    textBox.value = clipText(clip);
    paintActions(clip,ready);
    paintPlay();
  }
  // A capa escolhida fica por cima até a pessoa tocar o corte.
  const poster = $('#picker-cover');
  function paintCover(clip) {
    poster.hidden = true;
    poster.onload = () => { poster.hidden = !active().paused; };
    poster.onerror = () => { poster.hidden = true; };
    poster.src = window.cortesCover.url(projectId(),clip.id);
  }
  document.addEventListener('cortes:cover-change',() => { if (!screen.hidden) paint(); });
  function changeCover(clip) {
    film.pause();
    if (!result) return $('#draft-cover').click();
    window.cortesCover.open({id:result.id,clip,url:'/exportados/' + encodeURIComponent(fileOf(clip)),offset:0,start:0,end:film.duration || length(clip),
      format:film.videoWidth === film.videoHeight ? 'square' : film.videoWidth > film.videoHeight ? 'horizontal' : 'vertical'});
  }
  function paintActions(clip,ready) {
    titleBox.readOnly = textBox.readOnly = Boolean(busy && !busy.adding);
    if (busy) {
      const progress = make('div',{className:'export-progress'},make('span',{textContent:busy.text}));
      progress.setAttribute('role','status');
      progress.style.setProperty('--done',busy.percent + '%');
      actions.replaceChildren(progress,button('Cancelar','bold-plain',() => api('/api/cancel',{})));
      return;
    }
    if (ready) {
      const nets = make('div',{className:'networks'},...[['youtube','YouTube'],['instagram','Instagram'],['tiktok','TikTok']].map(([key,name]) => button(name,'network',() => send(key,name,clip))));
      actions.replaceChildren(nets,button('Copiar título','bold-plain',() => copy(titleBox.value,'Título copiado.')),
        button('Copiar descrição','bold-plain',() => copy(textBox.value,'Descrição copiada.')),button('Trocar capa','bold-plain',() => changeCover(clip)),button('Editar','bold-plain',() => edit(clip)));
      return;
    }
    actions.replaceChildren(button('Exportar','bold-action',() => exportClips('solo')),button('Editar','bold-plain',() => edit(clip)),
      button('Trocar capa','bold-plain',() => changeCover(clip)),button('Descartar','bold-plain',() => discard(clip)));
  }
  // O corte que sai se parte na diagonal do logo.
  function slice(image) {
    stage.querySelector('.leaving')?.remove();
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const leaving = make('div',{className:'leaving'},...['top','low'].map(side => make('div',{className:side},image.cloneNode(true))));
    leaving.lastChild.onanimationend = () => leaving.remove();
    stage.append(leaving);
    setTimeout(() => leaving.remove(),600);
  }

  const active = () => current() && isReady(current()) ? film : draftVideo;
  function toggle() {
    if (!current()) return;
    if (active() === film) { if (film.paused) film.play().catch(() => {}); else film.pause(); }
    else $('#clip-toggle-play').click();
  }
  function paintPlay() {
    const clip = current();
    if (!clip || screen.hidden) return;
    const video = active(), playing = !video.paused;
    if (playing) poster.hidden = true;
    stage.classList.toggle('is-playing',playing);
    stage.setAttribute('aria-label',playing ? 'Pausar o corte' : 'Tocar o corte');
    const part = video === film ? film.currentTime/(film.duration || 1) : draftOutput(clip)/(draftLength(clip) || 1);
    $('#picker-time').style.width = Math.max(0,Math.min(100,part*100)) + '%';
  }
  for (const video of [film,draftVideo]) for (const type of ['play','pause','timeupdate','ended','seeked']) video.addEventListener(type,paintPlay);
  // O arquivo pronto manda no formato da moldura.
  film.addEventListener('loadedmetadata',() => {
    stage.classList.toggle('is-wide',film.videoWidth > film.videoHeight);
    stage.classList.toggle('is-square',film.videoWidth === film.videoHeight);
  });
  stage.onclick = event => { if (!event.target.closest('.leaving')) toggle(); };

  function clearNotices() {
    $('#picker-hint').textContent = '';
    clearTimeout(undoTimer);
    undo = null;
    $('#picker-undo').hidden = true;
  }
  function go(index) {
    const list = clips();
    if (busy || index < 0 || index >= list.length || index === at) return;
    flushText();
    clearNotices();
    const old = strip.children[at]?.querySelector('.thumb');
    at = index;
    paint(old);
  }
  $('#picker-before').onclick = () => go(at-1);
  $('#picker-next').onclick = () => go(at+1);
  screen.onkeydown = event => {
    if (event.target.closest('textarea') || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const inStrip = strip.contains(document.activeElement);
      go(at+(event.key === 'ArrowRight' ? 1 : -1));
      if (inStrip) strip.children[at]?.focus();
    } else if ((event.key === ' ' || event.key === 'Enter') && event.target === stage) { event.preventDefault(); toggle(); }
    else if (event.key === 'Delete' && current() && !isReady(current()) && !busy) discard(current());
  };

  // Título e descrição são gravados sozinhos.
  function flushText() {
    if (!textTimer) return;
    clearTimeout(textTimer.id);
    const {clip,title,description} = textTimer;
    textTimer = null;
    if (isReady(clip)) {
      Object.assign(clip,{title:title.trim() || clip.title,description,descriptionEdited:true});
      api('/api/projects/text',{id:projectId(),name:clip.file || clip.name,title,description}).catch(error => toast(error.message));
      return;
    }
    if (title.trim() && title.trim() !== clip.title) Object.assign(clip,{title:title.trim().slice(0,90),titleEdited:true});
    if (description !== clipText(clip)) Object.assign(clip,{description,descriptionEdited:true});
    cortesStore.commit();
    cortesStore.queue();
  }
  for (const box of [titleBox,textBox]) {
    box.oninput = () => {
      if (box === titleBox && /\n/.test(box.value)) box.value = box.value.replace(/\s*\n\s*/g,' ');
      if (textTimer) clearTimeout(textTimer.id);
      textTimer = {clip:current(),title:titleBox.value,description:textBox.value,id:setTimeout(flushText,700)};
    };
    box.onblur = flushText;
  }

  // Guarda as descrições já vistas para nunca repetir.
  const seen = new Map();
  $('#picker-describe').onclick = guard(async () => {
    flushText();
    const clip = current(), key = projectId() + ' ' + clip.id, used = seen.get(key) || [], label = $('#picker-describe');
    used.push(textBox.value);
    seen.set(key,used);
    label.textContent = 'Escrevendo outra…';
    try {
      const {description} = await api('/api/projects/describe',{id:projectId(),clipId:clip.id,...(isReady(clip) ? {name:clip.file || clip.name} : {}),used});
      if (current() !== clip) return;
      const tags = clip.descriptionEdited ? used.at(-1).match(/(?:#[\p{L}\p{N}_]+\s*)+$/u)?.[0].trim() : (clip.tags || []).join(' ');
      textBox.value = [description,tags].filter(Boolean).join('\n\n');
      textBox.dispatchEvent(new Event('input'));
      flushText();
    } finally { label.textContent = 'Gerar outra descrição'; }
  });

  const copy = async (text,done) => { await navigator.clipboard.writeText(text); toast(done); };
  async function send(key,name,clip) {
    flushText();
    await window.cortesSecure.openClipUpload(key,projectId(),fileOf(clip));
    $('#picker-hint').textContent = 'Arraste o vídeo da pasta para a página do ' + name + '. Depois cole o título e a descrição.';
  }
  async function edit(clip) {
    flushText();
    if (result) return openInternalEditor(result.id);
    if (clip.exported) {
      // O arquivo já exportado continua igual. A edição acontece em uma cópia.
      await submitDraft('duplicate-cut');
      if (current() === clip) return;
    }
    showReviewView('editor');
  }
  function discard(clip) {
    flushText();
    const old = strip.children[at]?.querySelector('.thumb');
    Object.assign(clip,{discarded:true,selected:false});
    cortesStore.commit();
    cortesStore.queue();
    clearTimeout(undoTimer);
    undo = clip;
    $('#picker-undo').hidden = false;
    undoTimer = setTimeout(() => { $('#picker-undo').hidden = true; undo = null; },8000);
    paint(old);
    stage.focus({preventScroll:true});
  }
  function bringBack(list) {
    for (const clip of list) Object.assign(clip,{discarded:false,selected:true});
    cortesStore.commit();
    cortesStore.queue();
    $('#picker-undo').hidden = true;
    at = Math.max(0,clips().indexOf(list[0]));
    paint();
  }
  $('#picker-undo button').onclick = () => { if (undo) bringBack([undo]); };
  $('#picker-empty button').onclick = () => bringBack(draftProject.clips.filter(clip => clip.discarded));

  async function exportClips(kind) {
    flushText();
    if (kind === 'rest') for (const clip of clips()) if (!clip.exported) clip.selected = true;
    busy = {text:'Exportando…',percent:0,id:draftProject.id};
    paint();
    if (!await submitDraft('export',kind)) { busy = null; paint(); $('#picker-hint').textContent = $('#draft-message').textContent; }
  }
  async function addClip() {
    flushText();
    $('#picker-hint').textContent = '';
    busy = {text:'Procurando outro corte…',percent:0,id:draftProject.id,adding:true};
    paint();
    if (!await submitDraft('add-cut','one')) { busy = null; paint(); $('#picker-hint').textContent = $('#draft-message').textContent; }
  }
  $('#picker-all').onclick = guard(() => exportClips('rest'));
  $('#picker-back').onclick = guard(leaveProject);

  // Enquanto exporta, a pessoa continua vendo o corte.
  function progress(job) {
    const adding = job.phase === 'adding-cut' || job.phase === 'cancelling' && Boolean(busy?.adding);
    if (screen.hidden || result || !job.staying && !adding || job.id !== screen.dataset.id) return false;
    if (adding) {
      busy = {id:job.id,adding:true,percent:Math.max(0,Math.min(100,job.percent || 0)),text:job.phase === 'cancelling' ? 'Cancelando…' : 'Procurando outro corte…'};
      paintActions(current(),false);
      $('#picker-all').hidden = true;
      return true;
    }
    const percent = Math.max(0,Math.min(100,Math.round(((job.percent || 85)-85)/.15)));
    const count = /corte (\d+) de (\d+)/.exec(job.message || '');
    busy = {id:job.id,percent,text:job.phase === 'cancelling' ? 'Cancelando…' : count && count[2] !== '1' ? 'Exportando ' + count[1] + ' de ' + count[2] : count || job.phase === 'finalizing' ? 'Exportando…' : 'Preparando…'};
    paintActions(current(),false);
    $('#picker-hint').textContent = '';
    $('#picker-all').hidden = true;
    return true;
  }
  window.cortesPicker = {show,hide,progress,get active() { return !screen.hidden && !result; },get open() { return !screen.hidden; },get adding() { return Boolean(busy?.adding); },grade,hint:text => { $('#picker-hint').textContent = text || ''; }};
})();
