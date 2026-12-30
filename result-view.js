// "Ver resultado": mostra até 10 s já renderizados, com os efeitos que a prévia ao vivo não consegue mostrar.
(() => {
  'use strict';
  const button = $('#result-open'), view = $('#result-view'), video = $('#result-video'), back = $('#result-close'), note = $('#result-note');
  const compare = $('#result-before');
  const hidden = {enhanceAudio:'melhoria do áudio',enhanceImage:'nitidez da melhoria de imagem',eq:'equalizador',sharpen:'nitidez',grain:'granulado',deflicker:'redução da luz piscando',denoise:'redução de ruído',voice:'realce da voz',normalizeAudio:'volume igualado',stabilize:'estabilização',backdrop:'fundo trocado',smooth:'câmera lenta suave',skin:'pele suavizada'};
  let request = 0, working = false, before = false, place = null;
  const clip = () => draftProject?.clips[draftIndex];

  function refresh() {
    const c = clip(), fx = c?.effects || {}, list = Object.keys(hidden).filter(key => fx[key] && !['flat','none'].includes(fx[key])).map(key => hidden[key]);
    const unknown = window.cortesEffects.unknown(fx);
    button.disabled = !c || c.exported || c.previewAvailable === false;
    button.textContent = working ? 'Cancelar' : 'Ver resultado';
    note.textContent = [list.length ? 'Só no resultado: '+list.join(', ')+'.' : '',
      unknown.length ? 'Este projeto usa um efeito que esta versão não conhece. Ele foi mantido.' : ''].filter(Boolean).join(' ');
    note.hidden = !note.textContent;
    compare.hidden = !list.length && !before;
    compare.textContent = before ? 'Ver depois' : 'Ver antes';
    compare.disabled = working;
  }
  function close(cancel = true) {
    request++;
    if (working) $('#draft-message').textContent = '';
    if (cancel && draftProject && (working || !view.hidden)) api('/api/projects/cancel-result',{id:draftProject.id}).catch(() => {});
    working = before = false;
    place = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    view.hidden = true;
    refresh();
  }
  button.onclick = () => { if (working) { close(); return; } before = false; place = null; return show(); };
  // O mesmo pedaço, com e sem as melhorias, no mesmo ponto.
  compare.onclick = () => { const seen = video.currentTime; video.pause(); before = !before; show(seen); };
  async function show(seen = 0) {
    const c = clip(), id = draftProject.id, mine = ++request;
    draftVideo.pause();
    // O campo que ainda estava em edição entra no corte antes de começar.
    const saved = flushEditorSave();
    working = true;
    refresh();
    $('#draft-message').textContent = 'Preparando o resultado de até 10 segundos…';
    try {
      await saved;
      await flushCaptionDrafts();
      if (mine !== request) return;
      const {file} = await api('/api/projects/preview-result',{id,clipId:c.id,at:place ??= draftOutput(c),kept:draftKept(c),plain:before});
      if (mine !== request) return;
      $('#draft-message').textContent = '';
      video.src = '/api/review/result?id='+encodeURIComponent(id)+'&file='+encodeURIComponent(file);
      view.hidden = false;
      if (seen) video.currentTime = seen; else back.focus();
      video.play().catch(() => {});
    } catch (error) {
      if (mine === request && !view.hidden) before = !before;
      if (mine === request) $('#draft-message').textContent = 'Não foi possível montar o resultado: '+error.message;
    } finally {
      if (mine === request) { working = false; refresh(); }
    }
  }
  back.onclick = () => { close(); button.focus(); };
  view.addEventListener('keydown',event => { if (event.key === 'Escape') { event.stopPropagation(); back.click(); } });
  // Qualquer mudança no corte deixa o resultado velho.
  cortesStore.subscribe(type => {
    if (['change','restore','open'].includes(type) && (working || !view.hidden)) close();
    else refresh();
  });
  window.cortesResult = {close,refresh};
})();
