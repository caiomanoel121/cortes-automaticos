(() => {
  'use strict';

  const panel = document.querySelector('[data-page-panel="dashboard"]');
  const canvas = document.getElementById('dashboard-chart');
  const resources = {cpu:'#78efd2',gpu:'#75c8ff',ram:'#c3adff'};
  const windowMs = 60000;
  const phaseLabels = {metadata:'Ler vídeo',download:'Download',audio:'Preparar áudio',transcribe:'Transcrição',
    ranking:'Seleção pela IA',comparison:'Comparação',export:'Exportação'};
  const states = {done:'Concluído',review:'Pronto para revisar',paused:'Pausado',resume:'Pode continuar'};
  const number = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
  const date = new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const samples = [];
  const ollamaSamples = [];
  let savingPreference = false;
  let liveTimer;
  let projectTimer;
  let generation = 0;
  let projects = [];
  let activeId = null;

  const element = id => document.getElementById(id);
  const isVisible = () => !panel.hidden && !document.hidden;
  const valid = value => Number.isFinite(value) && value >= 0 && value <= 100;
  const duration = ms => ms >= 60000 ? number.format(ms/60000)+' min' : number.format(ms/1000)+' s';

  function renderChart() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1,2);
    const pixelWidth = Math.round(width*ratio);
    const pixelHeight = Math.round(height*ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    const left = 43, right = width-16, top = 10, bottom = height-29;
    if (right <= left || bottom <= top) return;

    const isOllama = element('dashboard-chart-source').value === 'ollama';
    const history = isOllama ? ollamaSamples : samples;
    element('dashboard-chart-title').textContent = isOllama ? 'Uso do Ollama em tempo real' : 'Uso do aplicativo em tempo real';
    canvas.setAttribute('aria-label','Histórico de CPU, GPU e memória '+(isOllama ? 'do Ollama' : 'do aplicativo')+' nos últimos 60 segundos');
    const latest = history.at(-1)?.at || Date.now();
    const earliest = history[0]?.at ?? latest;
    const span = Math.min(windowMs,Math.max(10000,Math.ceil((latest-earliest)/10000)*10000));
    const start = latest-span;
    const selection = element('dashboard-resource').value;
    const keys = selection === 'all' ? Object.keys(resources) : [selection];
    const peak = Math.max(0,...history.flatMap(sample => keys.map(key => valid(sample[key]) ? sample[key] : 0)));
    const ceiling = Math.min(100,Math.max(5,Math.ceil(peak/5)*5));
    const x = time => left+((time-start)/span)*(right-left);
    const y = value => bottom-(value/ceiling)*(bottom-top);
    ctx.font = '11px "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#aebad0';
    ctx.strokeStyle = '#34425a';
    ctx.lineWidth = 1;
    for (const point of [0,0.25,0.5,0.75,1].map(fraction => fraction*ceiling)) {
      ctx.textAlign = 'right';
      ctx.fillText(number.format(point)+'%',left-8,y(point));
      ctx.beginPath();
      ctx.moveTo(left,y(point));
      ctx.lineTo(right,y(point));
      ctx.stroke();
    }
    const ticks = width > 500 ? 4 : 2;
    for (let tick=0;tick<=ticks;tick++) {
      ctx.textAlign = tick === 0 ? 'left' : tick === ticks ? 'right' : 'center';
      const label = tick === ticks ? 'Agora' : '\u2212'+Math.round((span/1000)*(1-tick/ticks))+' s';
      ctx.fillText(label,left+(right-left)*tick/ticks,bottom+16);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(left,top-3,right-left+4,bottom-top+6);
    ctx.clip();
    for (const [key,color] of Object.entries(resources)) {
      if (!keys.includes(key)) continue;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.lineWidth = 2.2;
      let last = null;
      let lastPoint = null;
      ctx.beginPath();
      for (const sample of history) {
        if (!valid(sample[key])) { last = null; continue; }
        const px = x(sample.at), py = y(sample[key]);
        if (last !== null && sample.at-last.at <= 6500 && sample.scope === last.scope) ctx.lineTo(px,py);
        else ctx.moveTo(px,py);
        last = sample;
        lastPoint = [px,py];
      }
      ctx.stroke();
      if (lastPoint) {
        ctx.beginPath();
        ctx.arc(...lastPoint,3.6,0,2*Math.PI);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function memoryText(bytes) {
    if (!Number.isFinite(bytes)) return '—';
    return bytes >= 1024**3 ? number.format(bytes/1024**3)+' GiB' : number.format(bytes/1024**2)+' MiB';
  }

  function pushSample(history,sample) {
    history.push(sample);
    while (history.length && history[0].at < sample.at-windowMs) history.shift();
  }

  function updateOllama(data) {
    const enabled = data.showOllamaUsage === true;
    if (!savingPreference) element('dashboard-show-ollama').checked = enabled;
    element('dashboard-ollama-panel').hidden = !enabled;
    const source = element('dashboard-chart-source');
    source.hidden = !enabled;
    if (!enabled) {
      ollamaSamples.length = 0;
      source.value = 'app';
      return;
    }
    const reading = data.ollamaAnalyzing ? data.ollama : null;
    for (const key of ['cpu','gpu']) {
      const value = reading?.[key];
      element('dashboard-ollama-'+key).textContent = valid(value) ? number.format(value)+'%' : '—';
    }
    element('dashboard-ollama-ram').textContent = memoryText(reading?.ramUsed);
    const note = !data.ollamaAnalyzing ? 'Inicie uma análise com a IA local para ver as leituras.' :
      reading ? 'Análise em andamento · '+reading.processCount+' processo(s) do serviço · VRAM '+(Number.isFinite(reading.vramUsed)?memoryText(reading.vramUsed):'indisponível') :
        'Análise em andamento · aguardando os contadores do Ollama.';
    const status = element('dashboard-ollama-status');
    if (status.textContent !== note) status.textContent = note;
    pushSample(ollamaSamples,{...reading,at:data.at,scope:'ollama'});
  }

  function updateMetrics(data) {
    for (const key of Object.keys(resources)) {
      const value = valid(data[key]) ? data[key] : null;
      element('dashboard-'+key).textContent = value === null ? '—' : number.format(value)+'%';
      element('dashboard-'+key+'-meter').style.width = (value ?? 0)+'%';
    }
    element('dashboard-gpu-detail').textContent = valid(data.gpu) ? 'Motor gráfico mais usado pelo app' : 'Sem leitura de GPU do app';
    element('dashboard-gpu-detail').textContent+=' · VRAM dedicada '+(Number.isFinite(data.vramUsed)?memoryText(data.vramUsed):'indisponível');
    if (data.ramTotal > 0 && Number.isFinite(data.ramUsed)) {
      element('dashboard-ram').textContent = memoryText(data.ramUsed);
      const source = data.scope === 'app' ? 'Memória privada do app' : 'Memória no processo principal';
      element('dashboard-ram-detail').textContent = source+' · '+number.format(data.ram)+'%';
    }
  }

  function renderTimings() {
    const project = projects.find(item => item.id === element('dashboard-project').value);
    const rows = Object.entries(phaseLabels).filter(([key]) => project?.timings?.[key] > 0);
    const placeholder = element('dashboard-timing-empty');
    placeholder.hidden = Boolean(rows.length);
    placeholder.textContent = project ? 'Este projeto ainda não tem tempos de processamento.' : 'Os tempos aparecem depois que um projeto é processado.';
    const details = [];
    if (project?.exported > 0) details.push(project.exported + (project.exported === 1 ? ' corte exportado' : ' cortes exportados'));
    if (project?.tokensPerSecond > 0) details.push('Ollama · '+project.tokensPerSecond+' tokens/s');
    const elapsed = ms => new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(ms/1000) + ' s';
    if (project?.toReview > 0) details.push('Até a revisão ' + elapsed(project.toReview));
    if (project?.toExport > 0) details.push('Tempo ativo até exportar ' + elapsed(project.toExport));
    element('dashboard-timing-details').textContent = details.join(' · ');
    const max = Math.max(1,...rows.map(([key]) => project.timings[key]));
    element('dashboard-timing-bars').replaceChildren(...rows.map(([key,label]) => {
      const ms = project.timings[key];
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = label;
      const track = document.createElement('span');
      track.className = 'timing-track';
      track.setAttribute('aria-hidden','true');
      const bar = document.createElement('span');
      bar.style.width = Math.max(1,100*ms/max)+'%';
      track.append(bar);
      const value = document.createElement('strong');
      value.textContent = duration(ms);
      row.append(name,track,value);
      return row;
    }));
  }

  async function openProject(project,button) {
    if (project.state !== 'paused' && project.id === activeId && !element('status-card').classList.contains('hidden')) {
      window.cortesLayout.showPage('review',{focus:true});
      return;
    }
    button.disabled = true;
    try {
      await api('/api/projects/open',{id:project.id});
      window.cortesLayout.showPage('review',{focus:true});
      startProjectPolling();
    } catch(error) { toast(error.message); }
    finally { button.disabled = false; }
  }

  function renderProjects() {
    const select = element('dashboard-project');
    const oldValue = select.value;
    const options = projects.map(project => {
      const option = document.createElement('option');
      option.value = project.id;
      option.textContent = project.title;
      return option;
    });
    select.replaceChildren(...options);
    select.hidden = !projects.length;
    select.value = projects.find(project => project.id === oldValue)?.id ||
      projects.find(project => Object.keys(project.timings || {}).length)?.id || projects[0]?.id || '';
    renderTimings();

    const list = element('dashboard-activity-list');
    const activeProject = document.activeElement?.dataset.project;
    list.replaceChildren(...projects.slice(0,5).map(project => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dashboard-project-item';
      button.dataset.project = project.id;
      const title = document.createElement('strong');
      title.textContent = project.title;
      const summary = document.createElement('small');
      summary.textContent = states[project.state] || 'Salvo';
      const timestamp = document.createElement('time');
      timestamp.dateTime = new Date(project.updatedAt).toISOString();
      timestamp.textContent = date.format(project.updatedAt);
      button.append(title,summary,timestamp);
      button.onclick = () => openProject(project,button);
      row.append(button);
      return row;
    }));
    if (activeProject) [...list.querySelectorAll('button')].find(button => button.dataset.project === activeProject)?.focus({preventScroll:true});
    element('dashboard-activity-empty').hidden = Boolean(projects.length);
  }

  async function refreshLive(epoch) {
    if (generation !== epoch || !isVisible()) return;
    const status = element('dashboard-live-status');
    try {
      const data = await api('/api/dashboard/live');
      if (generation !== epoch) return;
      if (!Number.isFinite(data.at)) throw new Error('Leitura inválida.');
      status.textContent = data.scope === 'app' ? 'Cortes Automáticos e ferramentas locais · '+data.processCount+' processo(s)' : 'Leitura do processo principal enquanto os contadores do Windows são consultados.';
      pushSample(samples,data);
      updateMetrics(data);
      updateOllama(data);
      renderChart();
    } catch {
      if (generation === epoch) status.textContent = 'Leitura de desempenho indisponível. Tentando novamente…';
    } finally {
      if (generation === epoch && isVisible()) liveTimer = setTimeout(() => refreshLive(epoch),2000);
    }
  }

  async function refreshProjects(epoch) {
    if (generation !== epoch || !isVisible()) return;
    try {
      const snapshot = await api('/api/dashboard/projects');
      if (generation !== epoch) return;
      const total = snapshot.subtitleCorrections;
      element('dashboard-subtitle-corrections').textContent = Number.isSafeInteger(total) && total >= 0
        ? number.format(total) : '—';
      const changed = JSON.stringify(snapshot.projects) !== JSON.stringify(projects);
      projects = snapshot.projects;
      activeId = snapshot.activeId;
      const placeholder = element('dashboard-activity-empty');
      placeholder.textContent = 'Seus projetos vão aparecer aqui.';
      if (changed) renderProjects();
    } catch(error) {
      if (generation === epoch) {
        element('dashboard-subtitle-corrections').textContent = '—';
        if (!projects.length) element('dashboard-activity-empty').textContent = error.message;
      }
    } finally {
      if (generation === epoch && isVisible()) projectTimer = setTimeout(() => refreshProjects(epoch),12000);
    }
  }

  function followVisibility() {
    clearTimeout(liveTimer);
    clearTimeout(projectTimer);
    const epoch = ++generation;
    if (!isVisible()) return;
    renderChart();
    refreshLive(epoch);
    refreshProjects(epoch);
  }

  element('dashboard-project').onchange = renderTimings;
  element('dashboard-resource').onchange = renderChart;
  element('dashboard-chart-source').onchange = renderChart;
  element('dashboard-show-ollama').onchange = async event => {
    const checkbox = event.currentTarget;
    const value = checkbox.checked;
    savingPreference = true;
    checkbox.disabled = true;
    try {
      await api('/api/dashboard/preferences',{showOllamaUsage:value});
    } catch(error) {
      checkbox.checked = !value;
      toast(error.message);
    } finally {
      savingPreference = false;
      checkbox.disabled = false;
      followVisibility();
    }
  };
  new ResizeObserver(renderChart).observe(canvas);
  window.addEventListener('cortes:page-change',followVisibility);
  document.addEventListener('visibilitychange',followVisibility);
  followVisibility();
})();
