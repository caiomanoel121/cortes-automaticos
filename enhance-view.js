// "Melhorar áudio" e "Melhorar imagem": um conjunto pronto em cada botão.
(() => {
  'use strict';
  const image = $('#enhance-image'), audio = $('#enhance-audio');
  const eq = $('[data-effect="eq"]');
  eq.replaceChildren(...window.cortesEffects.eqs.map(([id,name]) => new Option(name,id)));
  const clip = () => draftProject?.clips[draftIndex];
  // Média do quadro que está na tela; sem quadro, a luz fica como está.
  function light() {
    if (draftVideo.readyState < 2) return 0;
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    canvas.width = 64; canvas.height = 36;
    try {
      ctx.drawImage(draftVideo,0,0,64,36);
      return window.cortesEffects.autoLight(ctx.getImageData(0,0,64,36).data);
    } catch { return 0; }
  }
  function toggle(name,change) {
    const c = clip();
    if (!c || c.exported || draftSubmitting) return;
    cortesStore.edit(name,() => { c.effects = window.cortesEffects.normalize({...c.effects,...change(c.effects || {})},c); });
    window.cortesEditor?.reloadFields();
    window.cortesEditor?.updateMode();
    window.cortesScreen?.refresh();
    draw();
  }
  image.onclick = () => toggle('Melhorar imagem',fx => fx.enhanceImage ? {enhanceImage:false,enhanceLight:0} : {enhanceImage:true,enhanceLight:light()});
  audio.onclick = () => toggle('Melhorar áudio',fx => ({enhanceAudio:!fx.enhanceAudio}));
  function draw() {
    const fx = clip()?.effects || {};
    image.setAttribute('aria-pressed',String(!!fx.enhanceImage));
    audio.setAttribute('aria-pressed',String(!!fx.enhanceAudio));
    // Medido em 1080p: cerca de 6 segundos de trabalho por segundo lento.
    const slow = fx.smooth ? window.cortesTime.slowSeconds(clip()) : 0, minutes = Math.ceil(slow*6/60);
    $('#smooth-note').textContent = !fx.smooth ? 'Cria quadros novos nos trechos lentos.' :
      !slow ? 'Este corte não tem trecho lento. Escolha uma velocidade abaixo de 1×.' :
        'Aparece no vídeo pronto. Pode levar uns '+(minutes < 2 ? '1 a 2' : minutes+' a '+minutes*2)+' minutos a mais; em vídeo 4K, bem mais.';
  }
  cortesStore.subscribe(() => queueMicrotask(draw));
  draw();
})();
