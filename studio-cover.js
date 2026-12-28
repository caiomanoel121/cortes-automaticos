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

  if (typeof document === 'undefined') {
    module.exports = {hookTimes,frameScore};
    return;
  }

  function paint(canvas, source, settings) {
    const {format, text, position, color, size, effect, focus} = settings;
    const vertical = format === 'vertical';
    const w = canvas.width = vertical ? 1080 : 1920;
    const h = canvas.height = vertical ? 1920 : 1080;
    const context = canvas.getContext('2d');
    const scale = Math.max(w/source.width,h/source.height);
    const width = source.width*scale, height = source.height*scale;
    context.filter = ({pop:'contrast(125%) saturate(155%)',mono:'grayscale(100%)',warm:'sepia(40%) saturate(145%)'})[effect] || 'none';
    context.drawImage(source,(w-width)*focus/100,(h-height)/2,width,height);
    context.filter = 'none';
    if (!text.trim()) return;
    const lines = [];
    const font = Number(size);
    context.font = '900 '+font+'px "Arial Black", Arial, sans-serif';
    for (const block of text.split('\n')) {
      let line = '';
      for (const word of block.trim().split(/\s+/)) {
        if (line && context.measureText(line+' '+word).width > w*.88) {
          lines.push(line);
          line = '';
        }
        line = line ? line+' '+word : word;
      }
      if (line) lines.push(line);
    }
    const step = Math.min(font*1.12,h*.84/lines.length);
    const half = lines.length*step/2;
    const center = Math.max(half+h*.06, Math.min(h*.94-half,h*position/100));
    const shade = context.createLinearGradient(0,center-half-240,0,center+half+240);
    ['transparent','rgba(0,0,0,.6)','rgba(0,0,0,.6)','transparent'].forEach((c,i) => shade.addColorStop(i/3,c));
    context.fillStyle = shade;
    context.fillRect(0,0,w,h);
    context.font = '900 '+Math.floor(step/1.12)+'px "Arial Black", Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = step*.11;
    context.fillStyle = color;
    lines.forEach((line,i) => {
      const y = center-half+(i+.5)*step;
      context.strokeText(line,w/2,y,w*.88);
      context.fillText(line,w/2,y,w*.88);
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

  const launch = document.createElement('button');
  launch.className = 'secondary';
  launch.id = 'draft-cover';
  launch.style.cssText = 'width:auto;flex:none;padding:4px 10px;font-size:13px;height:32px';
  launch.type = 'button';
  launch.textContent = 'Capa';
  launch.title = 'Abrir estúdio de capas';
  document.querySelector('#draft-edit').after(launch);

  launch.onclick = () => {
    const project = draftProject;
    const clip = project?.clips[draftIndex];
    if (!clip) return;
    draftVideo.pause();
    const offset = draftMediaBounds(clip).start;
    const dialog = document.createElement('dialog');
    dialog.id = 'cover-studio';
    dialog.setAttribute('aria-label','Estúdio de capas');
    dialog.innerHTML = `
    <style>
      #cover-studio{width:min(1080px,94vw);max-height:94vh;padding:20px;border:1px solid #45435a;border-radius:18px;background:#15151e;color:#f6f5ff;overflow:auto}
      #cover-studio::backdrop{background:#06050bd9}
      #cover-studio header,#cover-studio .actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      #cover-studio header{justify-content:space-between;font-size:19px;margin-bottom:14px}
      #cover-studio main{display:grid;grid-template-columns:minmax(0,1fr) 310px;gap:18px}
      #cover-studio .frames{display:flex;align-items:center;background:#08080e;border-radius:12px;gap:8px;padding:8px}
      #cover-studio figure{flex:1;min-width:0;margin:0;text-align:center}
      #cover-studio canvas{max-width:100%;max-height:66vh}
      #cover-studio fieldset{display:grid;gap:10px;border:none;padding:0;margin:0;min-width:0}
      #cover-studio label{display:grid;gap:4px;color:#dddbee;font-size:13px;flex:1;min-width:0}
      #cover-studio :is(input,select,textarea){width:100%;min-width:0;box-sizing:border-box;color:white;background:#272737;border:1px solid #46465a;border-radius:7px;padding:6px}
      #cover-studio input{height:30px;accent-color:#ff8d77}
      #cover-studio button{width:auto;cursor:pointer;background:#363549;color:white;border:none;border-radius:8px;padding:8px 10px;font-size:13px}
      #cover-studio button:disabled{opacity:.5}
      #cover-studio button:hover{background:#595771}
      #cover-studio #png{background:#ff9986;color:#24151b}
      #cover-studio output{display:block;margin-top:10px;color:#ffc7bb}
      @media(max-width:760px){#cover-studio main{grid-template-columns:1fr}#cover-studio canvas{max-height:35vh}}
    </style>
    <header><strong>Estúdio de capas</strong><button id="close">Fechar</button></header>
    <main>
      <div class="frames">
        <figure><canvas id="current"></canvas><figcaption>Em edição</figcaption></figure>
        <figure hidden><canvas id="previous"></canvas><figcaption>Versão salva</figcaption></figure>
      </div>
      <fieldset>
        <button id="auto">Escolher quadro do gancho</button>
        <label>Quadro no corte (s)<input type="number" id="time" min="0" step="0.01"></label>
        <label>Título<textarea rows="2" id="text" maxlength="110"></textarea></label>
        <div class="actions">
          <label>Cor<input type="color" id="color"></label>
          <label>Tamanho<input type="range" min="50" max="190" id="size"></label>
          <label>Altura<input type="range" min="5" max="95" id="position"></label>
        </div>
        <label>Enquadramento horizontal<input type="range" id="focus"></label>
        <div class="actions">
          <label>Formato<select id="format"><option value="vertical">9:16</option><option value="horizontal">16:9</option></select></label>
          <label>Efeito<select id="effect"><option value="none">Natural</option><option value="pop">Vibrante</option><option value="mono">P&B</option><option value="warm">Quente</option></select></label>
        </div>
        <div class="actions"><button id="save">Salvar versão</button><button id="png">Exportar PNG</button></div>
        <label>Versões deste corte<select id="versions"></select></label>
        <div class="actions"><button id="compare">Comparar</button><button id="restore">Restaurar</button><button id="remove">Excluir</button></div>
      </fieldset>
    </main><output role="status"></output>`;
    document.body.append(dialog);
    dialog.showModal();
    const get = selector => dialog.querySelector(selector);
    const video = document.createElement('video');
    const controller = new AbortController();
    video.muted = true;
    video.preload = 'auto';
    get('#close').onclick = () => dialog.close();
    dialog.onclose = () => {
      controller.abort();
      video.removeAttribute('src');
      video.load();
      dialog.remove();
    };
    const defaults = {text:(clip.title || '').slice(0,110),size:110,color:'#ffde63',effect:'pop',
      format:window.cortesComposition.clipFormat(clip,project.horizontal),focus:50,position:75};
    let versions = [], frame, at;
    const time = get('#time'), list = get('#versions'), status = get('output');
    time.max = Math.max(0,clip.end-clip.start-.05).toFixed(2);
    const settings = () => Object.fromEntries(Object.keys(defaults).map(k => [k,get('#'+k).value]));
    const redraw = () => frame && paint(get('#current'),frame,settings());
    const selected = () => versions.find(v => v.key === list.value);
    const hideComparison = () => {
      get('#previous').parentElement.hidden = true;
      get('#compare').textContent = 'Comparar';
    };
    list.onchange = hideComparison;
    for (const key of Object.keys(defaults)) {
      get('#'+key).value = defaults[key];
      get('#'+key).oninput = redraw;
    }

    async function history(action,version) {
      const data = await api('/api/projects/covers',{id:project.id,clipId:clip.id,action,version});
      versions = data.versions.sort((a,b) => b.created-a.created);
      list.replaceChildren(...versions.map(v => new Option(new Date(v.created).toLocaleString('pt-BR')+' · '+v.text.slice(0,28),v.key)));
      if (!versions.length) list.add(new Option('Nenhuma versão salva',''));
      hideComparison();
    }

    async function capture(stamp) {
      const signal = controller.signal;
      signal.throwIfAborted();
      if (!draftVideo.getAttribute('src')) throw new Error('Vídeo original indisponível.');
      if (!video.readyState) {
        video.src = draftVideo.src;
        await waitFor(video,'loadedmetadata',signal);
      }
      video.currentTime = Math.max(0,stamp-offset);
      await waitFor(video,'seeked',signal);
      const image = document.createElement('canvas');
      const scale = Math.min(1,1920/Math.min(video.videoWidth,video.videoHeight));
      image.width = video.videoWidth*scale;
      image.height = video.videoHeight*scale;
      image.getContext('2d').drawImage(video,0,0,image.width,image.height);
      return image;
    }

    function show(image,stamp) {
      frame = image;
      at = stamp;
      time.value = (at-clip.start).toFixed(2);
      redraw();
    }

    async function automatic() {
      const sample = document.createElement('canvas');
      sample.width = 96;
      sample.height = 54;
      const ctx = sample.getContext('2d',{willReadFrequently:true});
      let best = -Infinity;
      const opening = draftOpening(clip) || clip;
      for (const stamp of hookTimes(opening.start,opening.end)) {
        const image = await capture(stamp);
        ctx.drawImage(image,0,0,96,54);
        const score = frameScore(ctx.getImageData(0,0,96,54).data,96);
        if (score > best) {
          best = score;
          show(image,stamp);
        }
      }
      status.value = 'Quadro escolhido pela nitidez e iluminação no gancho de abertura.';
    }

    async function run(task) {
      get('fieldset').disabled = true;
      status.value = 'Preparando…';
      try {
        await task();
        if (status.value === 'Preparando…') status.value = '';
      } catch (error) {
        status.value = error.message;
        if (frame) time.value = (at-clip.start).toFixed(2);
      } finally {
        get('fieldset').disabled = false;
        for (const id of ['compare','restore','remove']) get('#'+id).disabled = !versions.length;
        get('#save').disabled = get('#png').disabled = !frame;
      }
    }

    get('#auto').onclick = () => run(automatic);
    time.onchange = () => run(async () => {
      const stamp = clip.start+Math.min(+time.max,Math.max(0,+time.value));
      show(await capture(stamp),stamp);
    });
    get('#save').onclick = () => run(async () => {
      await history('put',{...settings(),at,key:crypto.randomUUID(),created:Date.now()});
      status.value = 'Versão salva no projeto.';
    });
    get('#remove').onclick = () => {
      if (confirm('Excluir esta versão da capa?')) run(() => history('delete',{key:list.value}));
    };
    get('#compare').onclick = () => run(async () => {
      const canvas = get('#previous');
      if (!canvas.parentElement.hidden) return hideComparison();
      const v = selected();
      paint(canvas,await capture(v.at),v);
      canvas.parentElement.hidden = false;
      get('#compare').textContent = 'Ocultar';
    });
    get('#restore').onclick = () => run(async () => {
      const v = selected();
      const image = await capture(v.at);
      for (const key of Object.keys(defaults)) get('#'+key).value = v[key];
      show(image,v.at);
      hideComparison();
    });
    get('#png').onclick = () => {
      get('#current').toBlob(blob => {
        if (!blob) return void (status.value = 'Falha ao gerar PNG.');
        const link = document.createElement('a');
        link.download = 'capa-'+clip.id+'.png';
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),60000);
      });
    };
    run(async () => {
      let warning;
      try { await history('list'); } catch (error) { warning = error.message; }
      await automatic();
      if (warning) status.value = 'Histórico indisponível. '+warning;
    });
  };
})();

