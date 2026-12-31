(() => {
  'use strict';

  function hookTimes(start, end) {
    const span = Math.min(4, Math.max(0, end - start - .05));
    return [.04,.2,.38,.55,.74,.94].map(f => start + span*f);
  }

  // Prefer exposed frames with local detail over fades and flat backgrounds.
  function frameScore(pixels, width) {
    const light = [];
    let edges = 0, exposure = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const y = .299*pixels[i] + .587*pixels[i+1] + .114*pixels[i+2];
      const n = light.length;
      if (n % width) edges += Math.abs(y-light[n-1]);
      if (n >= width) edges += Math.abs(y-light[n-width]);
      exposure += Math.abs(y-128);
      light.push(y);
    }
    return (edges - exposure*.25)/light.length;
  }

  const SIZES = {vertical:[1080,1920],horizontal:[1920,1080],square:[1080,1080]};
  const BOLD = '"Arial Black", "Segoe UI Black", Arial, sans-serif';
  // Capas antigas guardavam o tamanho em pixels.
  function normalize(value) {
    const v = value || {}, pick = (item,list,fallback) => list.includes(item) ? item : fallback, number = (item,low,high,fallback) => item !== '' && item != null && Number.isFinite(+item) ? Math.min(high,Math.max(low,+item)) : fallback;
    return {text:String(v.text ?? '').slice(0,110),size:number(v.size,50,190,118),color:/^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#ffde63',
      look:pick(v.look,['outline','box','slice'],'outline'),effect:pick(v.effect,['none','pop','mono','warm'],'none'),
      format:pick(v.format,Object.keys(SIZES),'vertical'),focus:number(v.focus,0,100,50),height:number(v.height,0,100,50),zoom:number(v.zoom,1,3,1),position:number(v.position,5,95,75)};
  }
  // Quebra o texto e diminui a letra até caber em quatro linhas.
  function layout(text,size,room,measure) {
    for (let font = size; ; font = Math.floor(font*.92)) {
      const lines = [];
      let wide = 0;
      for (const block of text.split('\n')) {
        let line = '';
        for (const word of block.trim().split(/\s+/).filter(Boolean)) {
          if (line && measure(line+' '+word,font) > room) { lines.push(line); line = ''; }
          line = line ? line+' '+word : word;
          wide = Math.max(wide,measure(word,font));
        }
        if (line) lines.push(line);
      }
      if (font <= 40 || lines.length <= 4 && wide <= room) return {lines,font};
    }
  }

  if (typeof document === 'undefined') {
    module.exports = {hookTimes,frameScore,normalize,layout};
    return;
  }

  const light = hex => { const n = parseInt(hex.slice(1),16); return .299*(n >> 16)+.587*(n >> 8 & 255)+.114*(n & 255) > 140; };
  function paint(canvas,source,value,small = 1) {
    const {format,text,position,color,size,look,effect,focus,height:lift,zoom} = normalize(value);
    const [w,h] = SIZES[format], context = canvas.getContext('2d');
    canvas.width = Math.round(w*small);
    canvas.height = Math.round(h*small);
    context.scale(small,small);
    const scale = Math.max(w/source.width,h/source.height)*zoom;
    const width = source.width*scale, height = source.height*scale;
    context.filter = ({pop:'contrast(118%) saturate(145%)',mono:'grayscale(100%) contrast(110%)',warm:'sepia(35%) saturate(140%)'})[effect] || 'none';
    context.drawImage(source,(w-width)*focus/100,(h-height)*lift/100,width,height);
    context.filter = 'none';
    if (!text.trim()) return;
    const measure = (line,font) => { context.font = '900 '+font+'px '+BOLD; return context.measureText(line).width; };
    const {lines,font} = layout(text,size,w*(look === 'outline' ? .88 : .8),measure);
    const step = font*(look === 'outline' ? 1.14 : 1.36), half = lines.length*step/2;
    const center = Math.max(half+h*.05,Math.min(h*.95-half,h*position/100));
    context.font = '900 '+font+'px '+BOLD;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = font*.2;
    lines.forEach((line,i) => {
      const y = center-half+(i+.5)*step;
      if (look === 'outline') {
        context.strokeStyle = '#000';
        context.fillStyle = color;
        context.strokeText(line,w/2,y);
        context.fillText(line,w/2,y);
        return;
      }
      const wide = context.measureText(line).width/2+font*.34, tall = step/2+1;
      context.save();
      context.translate(w/2,y);
      if (look === 'slice') {
        const slant = tall*.34, fill = context.createLinearGradient(-wide,0,wide,0);
        fill.addColorStop(0,'#ff5fa2');
        fill.addColorStop(1,'#ffb35c');
        context.fillStyle = fill;
        context.beginPath();
        context.moveTo(-wide+slant,-tall); context.lineTo(wide+slant,-tall); context.lineTo(wide-slant,tall); context.lineTo(-wide-slant,tall);
        context.fill();
        context.fillStyle = '#21122e';
      } else {
        context.fillStyle = color;
        context.fillRect(-wide,-tall,wide*2,tall*2);
        context.fillStyle = light(color) ? '#21122e' : '#fff';
      }
      context.fillText(line,0,font*.03);
      context.restore();
    });
  }

  function waitFor(video, event, signal) {
    return new Promise((resolve,reject) => {
      const timer = setTimeout(fail,12000);
      function complete(error) {
        clearTimeout(timer);
        video.removeEventListener(event,ready);
        video.removeEventListener('error',fail);
        signal.removeEventListener('abort',fail);
        if (error) reject(error);
        else resolve();
      }
      function ready() { complete(); }
      function fail() { complete(new Error('Quadro indisponível. Verifique o vídeo original.')); }
      video.addEventListener(event,ready);
      video.addEventListener('error',fail);
      signal.addEventListener('abort',fail);
    });
  }

  const launch = Object.assign(document.createElement('button'),{className:'secondary',id:'draft-cover',type:'button',textContent:'Capa',title:'Escolher a capa do corte'});
  document.querySelector('#editor-export').before(launch);
  launch.onclick = () => {
    const project = draftProject, clip = project?.clips[draftIndex];
    if (!clip) return;
    draftVideo.pause();
    open({id:project.id,clip,url:draftVideo.src || '/api/review/original?id='+encodeURIComponent(project.id),offset:draftMediaBounds(clip).start,start:clip.start,end:clip.end,opening:draftOpening(clip),
      format:clip.square ? 'square' : window.cortesComposition.clipFormat(clip,project.horizontal)});
  };

  const coverUrl = (id,clipId) => '/api/projects/clip-cover?id='+encodeURIComponent(id)+'&clip='+encodeURIComponent(clipId)+'&v='+Date.now();
  const seg = (name,label,options) => '<div class="cover-seg" role="radiogroup" aria-label="'+label+'">'+options.map(([value,text]) =>
    '<label><input type="radio" name="'+name+'" value="'+value+'"><span>'+text+'</span></label>').join('')+'</div>';
  const colors = ['#ffde63','#ffffff','#ff5fa2','#95e4e5','#7cf08a','#21122e'];
  const page = `<header><h1>Capa do corte</h1><output role="status"></output><button id="cover-close" type="button" class="bold-plain">Fechar</button></header>
    <div class="cover-body">
      <div class="cover-stage"><canvas id="cover-canvas" tabindex="0" role="img" aria-label="Prévia da capa. Use as setas para mover a imagem."></canvas><p>Arraste a imagem para enquadrar.</p></div>
      <div class="cover-panel">
        <section><h2>Imagem</h2><div id="cover-frames" class="cover-frames" role="group" aria-label="Momentos do corte"></div>
          <label class="cover-range">Momento exato<input id="cover-time" type="range" min="0" step="0.04"></label>
          <label class="cover-range">Aproximar<input id="cover-zoom" type="range" min="1" max="3" step="0.05"></label>`+
          seg('effect','Cores da imagem',[['none','Natural'],['pop','Viva'],['warm','Quente'],['mono','Preto e branco']])+`</section>
        <section><h2>Texto</h2><textarea id="cover-text" rows="2" maxlength="110" aria-label="Texto da capa" placeholder="Sem texto"></textarea>`+
          seg('look','Estilo do texto',[['outline','<b class="is-outline">Contorno</b>'],['box','<b class="is-box">Caixa</b>'],['slice','<b class="is-slice">Fatia</b>']])+
          '<div id="cover-colors" class="cover-colors" role="radiogroup" aria-label="Cor">'+colors.map((c,i) => '<label title="'+['Amarelo','Branco','Rosa','Azul','Verde','Escuro'][i]+'"><input type="radio" name="color" value="'+c+'" aria-label="'+['Amarelo','Branco','Rosa','Azul','Verde','Escuro'][i]+'"><i style="--k:'+c+'"></i></label>').join('')+'</div>'+
          '<div class="cover-two">'+seg('size','Tamanho',[['88','Pequeno'],['118','Médio'],['158','Grande']])+seg('position','Lugar',[['16','Em cima'],['50','Meio'],['78','Embaixo']])+`</div></section>
        <section id="cover-old" hidden><h2>Capas que você já fez</h2><div id="cover-versions" class="cover-frames"></div></section>
        <div class="cover-actions"><button id="cover-use" type="button" class="bold-action">Usar esta capa</button><button id="cover-download" type="button" class="bold-plain">Baixar imagem</button><button id="cover-none" type="button" class="bold-plain" hidden>Tirar a capa</button></div>
      </div>
    </div>`;

  function open({id,clip,url,offset,start,end,opening,format}) {
    const back = document.activeElement, dialog = document.createElement('dialog');
    dialog.id = 'cover-studio';
    dialog.setAttribute('aria-label','Capa do corte');
    dialog.innerHTML = page;
    document.body.append(dialog);
    const color = document.querySelector('#picker')?.style.getPropertyValue('--cor');
    if (color) dialog.style.setProperty('--cor',color);
    dialog.showModal();
    const get = selector => dialog.querySelector(selector), status = get('output'), canvas = get('#cover-canvas');
    const video = Object.assign(document.createElement('video'),{muted:true,preload:'auto',src:url}), controller = new AbortController();
    let settings = normalize({text:clip.title,format}), frame = null, at = start, versions = [], chain = Promise.resolve(), wanted = 0;

    get('#cover-close').onclick = () => dialog.close();
    dialog.onclose = () => {
      controller.abort();
      video.removeAttribute('src');
      video.load();
      dialog.remove();
      back?.focus?.();
    };
    const redraw = () => { if (frame) paint(canvas,frame,settings); };
    const span = Math.max(.05,end-start-.05);
    function fill() {
      get('#cover-text').value = settings.text;
      get('#cover-zoom').value = settings.zoom;
      get('#cover-time').max = span.toFixed(2);
      get('#cover-time').value = (at-start).toFixed(2);
      for (const name of ['effect','look','size','position','color']) {
        const list = [...dialog.querySelectorAll('[name='+name+']')], number = ['size','position'].includes(name);
        const best = number ? list.reduce((a,b) => Math.abs(b.value-settings[name]) < Math.abs(a.value-settings[name]) ? b : a) : list.find(item => item.value === settings[name]);
        for (const item of list) item.checked = item === best;
      }
      get('#cover-colors').classList.toggle('is-off',settings.look === 'slice');
    }
    // Uma captura por vez: o vídeo só consegue mostrar um momento de cada vez.
    const capture = stamp => chain = chain.catch(() => {}).then(async () => {
      controller.signal.throwIfAborted();
      if (video.readyState < 1) await waitFor(video,'loadedmetadata',controller.signal);
      const target = Math.max(0,stamp-offset);
      if (Math.abs(video.currentTime-target) > .001 || video.readyState < 2) {
        const ready = waitFor(video,'seeked',controller.signal);
        video.currentTime = target;
        await ready;
      }
      const image = document.createElement('canvas'), scale = Math.min(1,1920/Math.min(video.videoWidth,video.videoHeight));
      image.width = video.videoWidth*scale;
      image.height = video.videoHeight*scale;
      image.getContext('2d').drawImage(video,0,0,image.width,image.height);
      return image;
    });
    const guard = task => async (...args) => {
      try { await task(...args); }
      catch (error) { if (!controller.signal.aborted) status.value = error.message; }
    };
    const choose = guard(async stamp => {
      const turn = ++wanted, image = await capture(stamp);
      if (turn !== wanted) return;
      frame = image;
      at = stamp;
      fill();
      redraw();
    });
    const tile = (label,onclick) => {
      const button = Object.assign(document.createElement('button'),{type:'button',className:'cover-frame',onclick});
      button.setAttribute('aria-label',label);
      button.append(document.createElement('canvas'));
      return button;
    };

    dialog.oninput = event => {
      const {name,id:field,value} = event.target;
      if (field === 'cover-time') return choose(start+Number(value));
      if (field === 'cover-text') settings.text = value;
      else if (field === 'cover-zoom') settings.zoom = Number(value);
      else if (name) settings[name] = ['size','position'].includes(name) ? Number(value) : value;
      get('#cover-colors').classList.toggle('is-off',settings.look === 'slice');
      redraw();
    };
    const move = (x,y) => {
      if (!frame) return;
      const [w,h] = SIZES[settings.format], scale = Math.max(w/frame.width,h/frame.height)*settings.zoom;
      const free = [frame.width*scale-w,frame.height*scale-h];
      if (free[0] > 1) settings.focus = Math.min(100,Math.max(0,settings.focus-x*w/free[0]*100));
      if (free[1] > 1) settings.height = Math.min(100,Math.max(0,settings.height-y*h/free[1]*100));
      redraw();
    };
    canvas.onpointerdown = event => { canvas.setPointerCapture(event.pointerId); };
    canvas.onpointermove = event => { if (canvas.hasPointerCapture(event.pointerId)) { const box = canvas.getBoundingClientRect(); move(event.movementX/box.width,event.movementY/box.height); } };
    canvas.onkeydown = event => {
      const step = {ArrowLeft:[-.02,0],ArrowRight:[.02,0],ArrowUp:[0,-.02],ArrowDown:[0,.02]}[event.key];
      if (step) { event.preventDefault(); move(...step); }
    };

    const history = async (action,version) => {
      const data = await api('/api/projects/covers',{id,clipId:clip.id,action,version});
      versions = data.versions.sort((a,b) => b.created-a.created);
    };
    const showVersions = guard(async () => {
      const box = get('#cover-versions'), list = versions.slice(0,6);
      get('#cover-old').hidden = !list.length;
      const items = list.map(version => {
        const holder = document.createElement('div'), button = tile('Usar a capa de '+new Date(version.created).toLocaleString('pt-BR'),guard(async () => {
          settings = normalize(version);
          await choose(version.at);
        }));
        const remove = Object.assign(document.createElement('button'),{type:'button',className:'cover-remove',textContent:'×',title:'Apagar esta capa'});
        remove.setAttribute('aria-label','Apagar esta capa');
        remove.onclick = guard(async () => { await history('delete',{key:version.key}); await showVersions(); });
        holder.append(button,remove);
        return {holder,canvas:button.firstChild,version};
      });
      box.replaceChildren(...items.map(item => item.holder));
      for (const item of items) paint(item.canvas,await capture(item.version.at),item.version,.1);
    });
    const blobOf = quality => new Promise(done => canvas.toBlob(done,'image/jpeg',quality));

    get('#cover-use').onclick = guard(async () => {
      if (!frame) return;
      const button = get('#cover-use');
      button.disabled = true;
      try {
        let blob;
        for (const quality of [.92,.82,.7,.55]) { blob = await blobOf(quality); if (blob && blob.size < 1_100_000) break; }
        const image = await new Promise(done => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.readAsDataURL(blob); });
        const {beside} = await api('/api/projects/cover-save',{id,clipId:clip.id,image});
        await history('put',{...settings,at,key:crypto.randomUUID(),created:Date.now()}).catch(error => console.warn('Capa:',error.message));
        document.dispatchEvent(new CustomEvent('cortes:cover-change',{detail:{id,clipId:clip.id}}));
        toast(beside ? 'Capa guardada na mesma pasta do vídeo.' : 'Capa escolhida. Ela sai junto com o vídeo.');
        dialog.close();
      } finally { button.disabled = false; }
    });
    get('#cover-none').onclick = guard(async () => {
      await api('/api/projects/cover-save',{id,clipId:clip.id,image:null});
      document.dispatchEvent(new CustomEvent('cortes:cover-change',{detail:{id,clipId:clip.id}}));
      toast('O corte voltou a usar a imagem do vídeo.');
      dialog.close();
    });
    get('#cover-download').onclick = guard(async () => {
      if (!frame) return;
      const link = Object.assign(document.createElement('a'),{download:'capa-'+(clip.title || 'corte').replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,60)+'.jpg',href:URL.createObjectURL(await blobOf(.95))});
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),60000);
    });

    fill();
    guard(async () => {
      status.value = 'Procurando boas imagens…';
      fetch(coverUrl(id,clip.id)).then(reply => { get('#cover-none') && (get('#cover-none').hidden = !reply.ok); }).catch(() => {});
      try { await history('list'); } catch (error) { console.warn('Capas:',error.message); }
      const sample = document.createElement('canvas');
      sample.width = 96;
      sample.height = 54;
      const small = sample.getContext('2d',{willReadFrequently:true}), hook = opening || {start,end}, box = get('#cover-frames');
      const inside = stamp => stamp >= start && stamp <= start+span;
      const stamps = [...hookTimes(hook.start,hook.end).filter(inside).filter((_,i) => i%2),...[.2,.4,.6,.8,.96].map(f => start+span*f)];
      const last = versions[0];
      let best = -Infinity;
      if (last) { settings = normalize(last); await choose(last.at); }
      for (const stamp of stamps) {
        const button = tile('Imagem de '+(stamp-start).toFixed(0)+' segundos',() => choose(stamp));
        box.append(button);
        const image = await capture(stamp);
        paint(button.firstChild,image,{format:settings.format},.12);
        small.drawImage(image,0,0,96,54);
        const score = frameScore(small.getImageData(0,0,96,54).data,96);
        if (!last && !wanted && score > best) { best = score; frame = image; at = stamp; fill(); redraw(); }
      }
      status.value = '';
      await showVersions();
    })();
  }
  window.cortesCover = {open,url:coverUrl};
})();
