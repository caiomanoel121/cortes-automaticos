// "Remover fundo": liga o recorte da pessoa e escolhe o que aparece atrás dela.
(() => {
  'use strict';
  const toggle = $('#backdrop-toggle'), box = $('#backdrop-options'), kind = $('#backdrop-kind'), color = $('#backdrop-color'), file = $('#backdrop-file'), note = $('#backdrop-note');
  const clip = () => draftProject?.clips[draftIndex];
  const locked = c => !c || c.exported || draftSubmitting;
  let speed = null, asked = false, problem = '', loading = false;
  function change(name,values) {
    const c = clip();
    if (locked(c)) return;
    problem = '';
    cortesStore.edit(name,() => { c.effects = window.cortesEffects.normalize({...c.effects,...values},c); });
    window.cortesEditor?.reloadFields();
    window.cortesEditor?.updateMode();
    window.cortesScreen?.refresh();
    draw();
  }
  async function measure() {
    if (asked) return;
    asked = true;
    try {
      const data = await api('/api/review/backdrop');
      if (data.perMinute) speed = data;
    } catch (error) { problem = error.message; }
    draw();
  }
  const time = seconds => seconds < 60 ? Math.max(5,Math.ceil(seconds/5)*5)+' segundos' : Math.ceil(seconds/60)+(seconds > 60 ? ' minutos' : ' minuto');
  function text(c) {
    if (problem) return problem;
    if (loading) return 'Preparando imagem…';
    if (c.layout && c.format !== 'horizontal' && !c.faceTrack) return 'Não funciona com a tela dividida. Volte para uma imagem só para usar.';
    const wait = speed ? ' Neste PC, este corte leva cerca de '+time(window.cortesTime.duration(c)/60*speed.perMinute*(c.format === 'horizontal' ? 2 : 1))+' a mais.' : '';
    return 'Feito para pessoas. Aparece em “Ver resultado” e no vídeo pronto.'+wait;
  }
  function draw() {
    const c = clip(), fx = c?.effects || {}, on = !!fx.backdrop && fx.backdrop !== 'none';
    toggle.setAttribute('aria-pressed',String(on));
    box.hidden = !on;
    if (!on) { note.hidden = !problem; note.textContent = problem; return; }
    kind.value = fx.backdrop;
    if (document.activeElement !== color) color.value = fx.backdropColor || '#1f8f5f';
    $('#backdrop-color-row').hidden = fx.backdrop !== 'color';
    $('#backdrop-file-row').hidden = fx.backdrop !== 'image';
    note.hidden = false;
    note.textContent = text(c);
    measure();
  }
  toggle.onclick = () => change('Remover fundo',{backdrop:(clip()?.effects?.backdrop || 'none') === 'none' ? 'blur' : 'none'});
  kind.onchange = () => {
    if (kind.value !== 'image' || clip()?.effects?.backdropAsset) return change('Trocar fundo',{backdrop:kind.value});
    // Sem imagem escolhida ainda: abre a escolha e mantém o fundo atual.
    draw();
    file.click();
  };
  color.onchange = () => change('Cor do fundo',{backdrop:'color',backdropColor:color.value});
  file.onchange = async () => {
    const chosen = file.files[0], project = draftProject, c = clip();
    file.value = '';
    if (!chosen || locked(c) || loading) return;
    let bitmap;
    loading = true; problem = '';
    draw();
    try {
      bitmap = await createImageBitmap(chosen);
      const scale = Math.min(1,1920/Math.max(bitmap.width,bitmap.height)), canvas = document.createElement('canvas');
      canvas.width = Math.max(1,Math.round(bitmap.width*scale)); canvas.height = Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      let data = canvas.toDataURL('image/webp',.85);
      if (data.length > 1_900_000) data = canvas.toDataURL('image/webp',.5);
      if (!data.startsWith('data:image/webp;base64,')) throw Error('A imagem não pôde ser convertida.');
      const {asset} = await api('/api/review/overlay-image',{id:project.id,data:data.split(',')[1]});
      loading = false;
      if (clip() === c && draftProject === project) change('Imagem de fundo',{backdrop:'image',backdropAsset:asset});
      else $('#draft-message').textContent = 'Você trocou de corte antes de a imagem ficar pronta. Escolha a imagem de novo.';
    } catch (error) { problem = error.message || 'Não consegui importar a imagem.'; }
    finally { bitmap?.close(); loading = false; draw(); }
  };
  cortesStore.subscribe(() => queueMicrotask(draw));
  draw();
})();
