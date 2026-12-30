// Escolher onde a legenda fica: arrastar na prévia, setas, posições prontas.
(() => {
  'use strict';
  const {placeCaption,captionPlaceOf,spreadCaption} = window.cortesActions, store = cortesStore;
  const player = $('#clip-player'), nudge = $('#caption-nudge'), scope = $('#caption-place-scope');
  const clip = () => draftProject?.clips[draftIndex];
  let drag;

  const frame = () => ($('#clip-stage').hidden ? $('.clip-native-caption-frame') : $('#clip-canvas')).getBoundingClientRect();
  // Qual legenda se mexe: a escolhida, ou todas as do corte.
  const target = index => clip().customCaptions && scope.value === 'one' ? {index} : {};
  const chosen = () => Math.max(0,Number(store.selection.kind === 'caption' && store.selection.ids[0]) || 0);
  function current() {
    const place = captionPlaceOf(clip(),chosen());
    if (place) return place;
    const box = $('#clip-stage').hidden ? $('#clip-caption-on-video') : $('#clip-caption-on-frame'), area = frame(), at = box.getBoundingClientRect();
    return at.height && area.height ? {x:.5,y:(at.top+at.height/2-area.top)/area.height} : {x:.5,y:.8};
  }
  function repaint() {
    updateDraftCaptionPreview();
    window.captionStudio.refresh();
    refresh();
  }
  function change(label,make,group) {
    if (!clip() || clip().exported) return;
    if (store.edit(label,() => { make(); },{group})) repaint();
  }

  function snap(value,points,reach) {
    const near = points.find(point => Math.abs(point-value) <= reach);
    return near ?? value;
  }
  player.addEventListener('pointerdown',event => {
    const box = event.target.closest('.clip-caption-on-frame,.c5-overlay span');
    if (!box || event.button !== 0 || !clip() || clip().exported) return;
    const area = frame(), at = box.getBoundingClientRect();
    const index = box.dataset.index === undefined ? undefined : Number(box.dataset.index);
    drag = {x:event.clientX,y:event.clientY,area,index,moved:false,
      from:{x:(at.left+at.width/2-area.left)/area.width,y:(at.top+at.height/2-area.top)/area.height}};
    window.addEventListener('pointermove',move);
    window.addEventListener('pointerup',drop);
    window.addEventListener('pointercancel',cancel);
  });
  function move(event) {
    const {area,from} = drag;
    if (!drag.moved) {
      if (Math.hypot(event.clientX-drag.x,event.clientY-drag.y) < 4) return;
      drag.moved = true;
      draftVideo.pause();
      store.begin('Mover legenda');
    }
    let x = from.x+(event.clientX-drag.x)/area.width, y = from.y+(event.clientY-drag.y)/area.height;
    if (!event.altKey) {
      x = snap(x,[.5],8/area.width);
      y = snap(y,[.1,.5,.9],8/area.height);
    }
    store.preview(project => placeCaption(project.clips[draftIndex],{x,y},drag.index === undefined ? {} : target(drag.index)));
    player.classList.toggle('is-centered',x === .5);
    updateDraftCaptionPreview();
  }
  function release() {
    window.removeEventListener('pointermove',move);
    window.removeEventListener('pointerup',drop);
    window.removeEventListener('pointercancel',cancel);
    player.classList.remove('is-centered');
    const last = drag;
    drag = null;
    return last;
  }
  function drop() {
    const {moved,index} = release();
    if (!moved) return;
    // O clique que vem depois do arraste não abre o texto.
    const swallow = event => { event.stopPropagation(); event.preventDefault(); };
    window.addEventListener('click',swallow,{capture:true,once:true});
    setTimeout(() => window.removeEventListener('click',swallow,true));
    store.end();
    window.cortesScreen.select('caption',index === undefined ? [] : [String(index)]);
    repaint();
  }
  function cancel() {
    if (release()?.moved) { store.cancel(); repaint(); }
  }
  window.addEventListener('keydown',event => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); cancel(); }
  },true);

  nudge.addEventListener('keydown',event => {
    const way = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (!way) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? .05 : .01, {x,y} = current();
    change('Mover legenda',() => placeCaption(clip(),{x:x+way[0]*step,y:y+way[1]*step},target(chosen())),'caption-place');
  });
  for (const button of document.querySelectorAll('[data-caption-y]')) button.onclick = () =>
    change('Mover legenda',() => placeCaption(clip(),{x:.5,y:Number(button.dataset.captionY)},target(chosen())));
  $('#caption-place-reset').onclick = () => change('Legenda no lugar padrão',() => placeCaption(clip(),null,target(chosen())));
  $('#caption-place-all').onclick = () => {
    change('Lugar da legenda em todos os cortes',() => spreadCaption(draftProject,clip(),chosen()));
    $('#caption-place-status').textContent = 'Lugar aplicado aos cortes ainda não exportados.';
  };

  function refresh() {
    const c = clip();
    if (!c) return;
    $('#caption-place').disabled = !!c.exported;
    scope.parentElement.hidden = !c.customCaptions;
    const place = captionPlaceOf(c,chosen());
    $('#caption-place-reset').disabled = !place;
    for (const button of document.querySelectorAll('[data-caption-y]'))
      button.setAttribute('aria-pressed',String(!!place && place.x === .5 && Math.abs(place.y-Number(button.dataset.captionY)) < .006));
    $('#caption-place-status').textContent = draftCaptionBurn.checked ? '' : 'Para a legenda sair no vídeo, ligue “Gravar legenda no MP4”.';
  }
  draftCaptionBurn.addEventListener('change',refresh);
  store.subscribe(type => { if (['select','open','restore'].includes(type)) refresh(); });
  window.captionMove = {refresh};
})();
