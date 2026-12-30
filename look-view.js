// Painel de máscara e mistura de imagens, formas e vídeos por cima.
(() => {
  'use strict';
  const L = window.cortesLook, panel = $('#mask-panel');
  const select = $('[data-effect="look"]'), chosen = select.value;
  select.replaceChildren(...window.cortesEffects.looks.map(([id,name]) => new Option(name,id)));
  select.value = chosen;
  function target() {
    const c = draftProject?.clips[draftIndex], {kind,ids} = cortesStore.selection;
    if (!c || ids.length !== 1) return null;
    const item = kind === 'overlay' ? c.effects?.overlays?.[Number(ids[0])] :
      kind === 'track' ? (cortesStore.scope === 'montage' ? draftProject.globalTracks : c.tracks || []).find(t => t.id === ids[0]) : null;
    return item && (kind === 'track' ? item.kind === 'video' : item.kind !== 'text') ? {item,locked:!!item.locked || cortesStore.scope !== 'montage' && !!c.exported} : null;
  }
  function put(change) {
    cortesStore.edit('Máscara e mistura',() => {
      const {item} = target(), next = L.normalize({blend:item.blend,mask:item.mask,...change});
      for (const key of ['blend','mask']) if (next[key]) item[key] = next[key]; else delete item[key];
    });
    window.trackStudio?.refresh();
    cortesScreen.refresh();
    window.cortesEditor?.repaint();
    draw();
  }
  function draw() {
    const now = target();
    if (!now) return panel.replaceChildren();
    const {item,locked} = now, focus = panel.contains(document.activeElement) ? document.activeElement.dataset.part : null;
    const field = (name,input,part) => { const label = document.createElement('label'); input.dataset.part = part; input.disabled = locked; label.append(name,input); return label; };
    const choice = (first,list,value) => { const input = document.createElement('select'); input.append(new Option(first,''),...list.map(([id,name]) => new Option(name,id))); input.value = value || ''; return input; };
    const blend = choice('Normal',Object.entries(L.blends).map(([id,[name]]) => [id,name]),item.blend), shape = choice('Nenhuma',Object.entries(L.shapes),item.mask?.type);
    blend.onchange = () => put({blend:blend.value});
    shape.onchange = () => put({mask:shape.value ? {...item.mask,type:shape.value} : null});
    const nodes = [field('Mistura com o vídeo',blend,'blend'),field('Máscara',shape,'shape')];
    if (item.mask) {
      for (const [key,name,min] of [['size','Tamanho da máscara (%)',5],['feather','Borda suave (%)',0]]) {
        const range = Object.assign(document.createElement('input'),{type:'range',min,max:100,step:1,value:item.mask[key]}), out = document.createElement('output');
        out.textContent = item.mask[key];
        range.oninput = () => { out.textContent = range.value; };
        range.onchange = () => put({mask:{...item.mask,[key]:range.valueAsNumber}});
        const label = field(name,range,key);
        range.before(out);
        nodes.push(label);
      }
      const invert = Object.assign(document.createElement('input'),{type:'checkbox',checked:item.mask.invert}), label = document.createElement('label');
      invert.dataset.part = 'invert'; invert.disabled = locked;
      invert.onchange = () => put({mask:{...item.mask,invert:invert.checked}});
      label.className = 'editor-check';
      label.append(invert,' Inverter máscara');
      nodes.push(label);
    }
    panel.replaceChildren(...nodes);
    if (focus) panel.querySelector('[data-part="'+focus+'"]')?.focus({preventScroll:true});
  }
  cortesStore.subscribe(() => queueMicrotask(draw));

  // Desenho da máscara para a prévia, guardado por formato e proporção.
  const drawn = new Map();
  function maskImage(mask,width,height) {
    const scale = Math.min(1,320/Math.max(width,height)), w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale)), key = JSON.stringify([mask,w,h]);
    if (drawn.has(key)) return drawn.get(key);
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    canvas.width = w; canvas.height = h;
    const image = ctx.createImageData(w,h);
    for (let y = 0,i = 3; y < h; y++) for (let x = 0; x < w; x++,i += 4) image.data[i] = 255*L.maskAt(mask,x,y,w,h);
    ctx.putImageData(image,0,0);
    if (drawn.size > 24) drawn.delete(drawn.keys().next().value);
    drawn.set(key,canvas);
    return canvas;
  }
  const holder = document.createElement('canvas');
  // Recorta uma imagem ou uma cor cheia pela máscara.
  function cut(source,color,mask,width,height) {
    const w = holder.width = Math.max(1,Math.round(width)), h = holder.height = Math.max(1,Math.round(height)), ctx = holder.getContext('2d');
    if (source) ctx.drawImage(source,0,0,w,h); else { ctx.fillStyle = color; ctx.fillRect(0,0,w,h); }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskImage(mask,w,h),0,0,w,h);
    ctx.globalCompositeOperation = 'source-over';
    return holder;
  }
  // Vídeo por cima: máscara e mistura em CSS, do tamanho da imagem visível.
  function style(box,media,t) {
    const blend = t.blend ? L.blends[t.blend][3] : '';
    if (box.style.mixBlendMode !== blend) box.style.mixBlendMode = blend;
    const bw = box.clientWidth, bh = box.clientHeight, ratio = media.videoWidth/media.videoHeight;
    const key = t.mask && ratio && bw && bh ? JSON.stringify([t.mask,bw,bh]) : '';
    if (box.dataset.mask === key) return;
    box.dataset.mask = key;
    if (!key) { media.style.maskImage = ''; return; }
    const w = Math.min(bw,bh*ratio), h = w/ratio;
    Object.assign(media.style,{maskImage:'url('+maskImage(t.mask,w,h).toDataURL()+')',maskSize:w+'px '+h+'px',maskPosition:'center',maskRepeat:'no-repeat'});
  }
  window.cortesLookView = {cut,style,draw};
})();
