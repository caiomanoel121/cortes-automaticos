const $ = selector => document.querySelector(selector);
const urlInput = $('#video-url');
const generate = $('#generate');
const chooseVideoFile = $('#choose-video-file');
const clearVideoFile = $('#clear-video-file');
const paste = $('#paste');
const trashOriginalOptions = [...document.querySelectorAll('[data-trash-original]')];
let trashOriginalSaved = false;
let trashOriginalReady = false;
let savingTrashOriginal = false;
let usingLocalVideo = false;
const youtubeSessionPanel = $('#youtube-session');
const useYoutubeSession = $('#use-youtube-session');
const importYoutubeSession = $('#youtube-import');
const openYoutubeInBrowser = $('#youtube-browser');
const youtubeSessionStatus = $('#youtube-session-status');
const forgetYoutubeSession = $('#youtube-forget');
let youtubeSessionSource = null;
let startingJob = false;
let changingYoutubeSession = false;
const cancelButton = $('#cancel');
const pauseButton = $('#pause-processing');
const errorBox = $('#error');
const statusTitle = $('#status-title');
const modelSelect = $('#ai-model');
const providerSelect = $('#ai-provider');
const stages = ['download', 'transcribe', 'ranking', 'export'];
let poller = null;
let aiPoller = null;
let savedProvider = 'ollama';
let aiPerformance = { cpuThreads:0, gpuMode:'auto', gpuLayers:20, contextTokens:8192 };
let chatHistory = [];
let selectedClipIndex = 0;
let reviewResult = null;
const trashUnsavedButton = $('#trash-unsaved-clips');
const publishPanel = $('#clip-publish');
const publishStatus = $('#clip-publish-status');
const publishPrompt = publishStatus.textContent;
const durationSelect = $('#clip-duration');
const publishTitle = $('#publish-title');
const publishDescription = $('#publish-description');
const generatePublishText = $('#generate-publish-text');
const publishTextStatus = $('#publish-text-status');
const publishDrafts = new Map();
let draftProjectId;
let pendingPublishDraft = null;
const boundsPanel = $('#review-bounds');
const sourcePreview = $('#review-original-preview');
const reviewPreviewMode = $('#review-preview-mode');
const startInput = $('#review-start');
const endInput = $('#review-end');
const boundsStatus = $('#review-bounds-status');
let boundsPending = null;
let previewLimit = null;
const subtitlePanel = $('#review-subtitles');
const subtitleField = $('#clip-srt-editor');
const subtitleStatus = $('#clip-srt-status');
const subtitleProgress = $('#clip-srt-progress');
const subtitleDrafts = new Map();
let subtitleProjectId;
let subtitlePending = null;
const uploadInstructions = {
  youtube: 'No YouTube Studio, abra Criar → Enviar vídeos, se a tela de envio ainda não estiver aberta.',
  instagram: 'No Instagram, abra Criar → Publicação → Selecionar do computador.',
  tiktok: 'No TikTok Studio, clique em Selecionar arquivo.',
};
let videoEnhancements = { sceneSnap:false, trimPauses:false, wordCaptions:false, preciseCaptions:false, framing:'center', speakerReframe:false, pythonPath:'' };

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 2600);
}
function fmt(seconds) {
  const n = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
async function api(url, body) {
  const options = body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cortes-Token': await window.cortesSecure.sessionToken() }, body: JSON.stringify(body) } : {};
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Ocorreu um erro.'), {code: data.code || (data.youtubeLoginRequired ? 'youtube' : undefined)});
  return data;
}
async function checkTools() {
  try {
    const status = await api('/api/status');
    $('#tools-state').textContent = status.ready ? 'Tudo instalado.' : 'Ferramentas do app ausentes';
    $('#tools-state').style.color = status.ready ? '#7ee2a8' : '#ffc46b';
    if (status.job) {
      window.cortesLayout.restoreJob(status.job);
      renderJob(status.job);
    }
  } catch {
    $('#tools-state').textContent = 'Não foi possível verificar as ferramentas.';
  }
}
const verifyModel=document.createElement('button');
verifyModel.textContent='Conferir a IA';
verifyModel.type='button';verifyModel.className='secondary';
const verifyRow=document.createElement('div');verifyRow.className='opt opt-full';verifyRow.innerHTML='<span><b>Arquivos da IA</b><small>Confere e conserta a IA instalada.</small></span>';verifyRow.append(verifyModel);
$('#settings-diagnostics .opts').append(verifyRow);
verifyModel.onclick=async()=>{
  const model=modelSelect.value;
  verifyModel.disabled=true;verifyModel.textContent='Verificando as camadas do modelo…';
  try {
    const report=await api('/api/ollama/inspect',{model});
    if(report.ok)toast('Modelo íntegro. '+report.layers+' arquivos conferidos.');
    else if(confirm('Modelo incompleto ou inválido. Separar os arquivos danificados da edição de testes e recuperar '+model+'? Pode ser necessário baixar até '+(model.startsWith('qwen4:')?'37':'4')+' GB.')){
      await api('/api/ollama/repair',{model});await checkOllama();
    }
  }catch(e){toast(e.message)}
  finally{verifyModel.disabled=false;verifyModel.textContent='Conferir a IA'}
};
const labModels = typeof window.labCall === 'function';
const manualModel = $('#manual-model');
let planQueue = Promise.resolve();

function showModelPlan(plan) {
  manualModel.checked = plan.manual;
  $('#ai-pair').replaceChildren(...(plan.manual ? [] : window.cortesSettings.pairText(plan.pair)).map(item => {
    const row = document.createElement('div'), title = document.createElement('b'), text = document.createElement('span');
    title.textContent = item.title; text.textContent = item.text; row.append(title, text);
    return row;
  }));
  $('#ai-hardware').textContent = plan.manual ? 'Você escolheu a IA em Avançado, e ela vale para os dois modos.' : 'Escolhidas para este PC: ' + plan.hardware + '.';
  $('#model-plan-notice').textContent = plan.notice || '';
  window.cortesCreate.showMemory(plan.memory === 'light');
  const options = plan.catalog.map(item => {
    const size = item.bytes > 0 ? ' · ' + (item.bytes / 1e9).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' GB' : '';
    const label = item.id.replace('qwen3.5:9b', 'Qwen 3.5 · 9B');
    return new Option(label + ' · ' + item.quant + size + (item.manualOnly ? ' · Manual' : ''), item.id);
  });
  if (!options.some(option => option.value === plan.model)) options.push(new Option(plan.model, plan.model));
  modelSelect.replaceChildren(...options);
  modelSelect.value = plan.model;
  $('#model-plan-mode').textContent = plan.manual ? 'Seleção manual' : 'Seleção automática';
  const facts = [
    'Quantização ' + plan.quant,
    'Memória estimada ' + plan.memoryGB.toLocaleString('pt-BR') + ' GB',
    'Backend ' + plan.backend,
    'Contexto de ' + plan.context.toLocaleString('pt-BR') + ' tokens'
  ];
  if (plan.offload != null && plan.offload !== '') facts.push('Offload ' + plan.offload);
  if (Number.isFinite(plan.score)) facts.push('Teste de limites · ' + plan.score.toLocaleString('pt-BR') + '% em 6 exemplos');
  if (Number.isFinite(plan.estimatedSelectionSeconds)) facts.push('Seleção estimada · ' + plan.estimatedSelectionSeconds + ' s para 8.192 tokens de entrada e 512 de saída');
  $('#model-plan-info').textContent = facts.join(' · ');
  $('#model-plan-reason').textContent = (plan.limited ? 'Atenção, desempenho limitado. ' : '') + plan.reason;
}

function updateModelPlan(save) {
  if (!labModels || providerSelect.value === 'api') return;
  const mode = $('#quality-mode').value;
  manualModel.disabled = modelSelect.disabled = $('#ai-action').disabled = true;
  $('#model-plan-mode').textContent = 'Verificando o modelo…';
  // Serializa alterações porque o planejamento também salva a seleção automática.
  const next = planQueue.then(async () => {
    if (save) {
      try { await save(); }
      catch (error) { toast(error.message); }
    }
    const plan = await window.labCall('modelPlan', [mode]);
    if (next === planQueue) showModelPlan(plan);
  }).catch(error => {
    if (next !== planQueue) return;
    $('#model-plan-mode').textContent = 'Planejamento indisponível';
    $('#model-plan-info').textContent = '';
    $('#model-plan-reason').textContent = error.message || String(error);
  });
  planQueue = next;
  return next;
}

if (labModels) {
  $('#quality-mode').addEventListener('change', () => {
    updateModelPlan();
    checkOllama();
  });
  manualModel.addEventListener('change', () => {
    const manual = manualModel.checked;
    updateModelPlan(() => window.labCall('modelManual', [manual]));
    checkOllama();
  });
}
let ollamaRequest=0;
async function checkOllama() {
  const request=++ollamaRequest;
  if (providerSelect.value === 'api') return;
  try {
    if (labModels) await planQueue;
    const status = await api('/api/ollama/status');
    if(request!==ollamaRequest || providerSelect.value==='api') return;
    if (status.selectedModel && modelSelect.value !== status.selectedModel) modelSelect.value = status.selectedModel;
    $('#model-location').textContent = status.modelsDir ? 'Pasta dos modelos · '+status.modelsDir : '';
    const badge = $('#ai-badge');
    const action = $('#ai-action');
    const detail = $('#ai-detail');
    const progress = $('#ai-download-progress');
    const pull = status.pull || {};
    let pauseButton=$('#pause-model050');
    if(!pauseButton){
      pauseButton=document.createElement('button');pauseButton.id='pause-model050';pauseButton.type='button';pauseButton.className='secondary';
      progress.after(pauseButton);
    }
    pauseButton.hidden=pull.phase!=='pulling';
    pauseButton.textContent=status.paused?'Retomar download':'Pausar download';
    pauseButton.onclick=async()=>{try{await api('/api/ollama/transfer',{pause:!status.paused});await checkOllama()}catch(e){toast(e.message)}};
    if(status.paused)pull.message='Download pausado';

    const setup = status.setup || {};
    const setupActive = ['checking', 'downloading', 'verifying', 'installing', 'starting', 'pulling_model'].includes(setup.phase);
    if (setupActive) {
      badge.className = 'ai-badge';
      badge.textContent = setup.phase === 'pulling_model' ? 'Baixando modelo' : 'Configurando IA';
      detail.textContent = setup.message || 'Preparando a IA local…';
      progress.classList.remove('hidden');
      const percent = setup.phase === 'pulling_model' ? (pull.percent || 0) : (setup.percent || 0);
      $('#ai-download-message').textContent = setup.phase === 'pulling_model' ? (pull.message || setup.message) : setup.message;
      $('#ai-download-percent').textContent = `${percent}%`;
      $('#ai-download-bar').style.width = `${percent}%`;
      modelSelect.disabled = manualModel.disabled = true;
      action.disabled = true;
      action.textContent = 'Configurando…';
      if (!aiPoller) aiPoller = setInterval(checkOllama, 2500);
      return;
    }
    manualModel.disabled = pull.phase === 'pulling';
    modelSelect.disabled = manualModel.disabled || (labModels && !manualModel.checked);
    action.disabled = pull.phase === 'pulling';
    badge.className = 'ai-badge';
    if (pull.phase === 'pulling') {
      badge.textContent = 'Baixando modelo';
      detail.textContent = `O Ollama está baixando ${pull.model}.`;
      progress.classList.remove('hidden');
      $('#ai-download-message').textContent = pull.message || 'Baixando modelo…';
      $('#ai-download-percent').textContent = `${pull.percent || 0}%`;
      $('#ai-download-bar').style.width = `${pull.percent || 0}%`;
      action.textContent = 'Baixando…';
      if (!aiPoller) aiPoller = setInterval(checkOllama, 2500);
      return;
    }
    progress.classList.add('hidden');
    if (aiPoller) { clearInterval(aiPoller); aiPoller = null; }
    if (!status.available) {
      badge.textContent = 'Ollama necessário';
      badge.classList.add('missing');
      detail.textContent='Escolha uma pasta com o Ollama portátil em Configurações → Avançado. Esta edição não altera a instalação do Windows.';
      action.disabled = false;
      action.textContent = 'Verificar novamente';
    } else if (!status.selectedInstalled) {
      badge.textContent = 'Falta baixar';
      badge.classList.add('missing');
      detail.textContent = 'A IA ainda não foi baixada. O app baixa sozinho ao gerar os cortes, ou agora, se você preferir. É uma vez só.';
      action.disabled = false;
      action.textContent = 'Baixar a IA agora';
    } else {
      badge.textContent = 'IA local pronta';
      badge.classList.add('ready');
      detail.textContent = 'Tudo pronto. A análise é feita neste computador.';
      action.disabled = false;
      action.textContent = 'IA instalada';
    }
    action.hidden = Boolean(status.available && status.selectedInstalled);
    if (pull.phase === 'error' && pull.model === status.selectedModel && !status.selectedInstalled) {
      detail.textContent = `Falha ao baixar o modelo: ${pull.message}`;
      action.disabled = false;
      action.textContent = 'Tentar novamente';
    }
    if (setup.phase === 'error' && !status.selectedInstalled) {
      detail.textContent = `A configuração automática falhou: ${setup.message}`;
      action.disabled = false;
      action.textContent = 'Tentar novamente';
    }
  } catch (error) {
    if(request!==ollamaRequest || providerSelect.value==='api') return;
    manualModel.disabled = false;
    modelSelect.disabled = labModels && !manualModel.checked;
    $('#ai-badge').textContent = 'Erro de conexão';
    $('#ai-badge').className = 'ai-badge missing';
    $('#ai-detail').textContent = error.message;
  }
}
async function updateApiStatus() {
  try {
    const config = await api('/api/ai/config');
    const secure = await window.cortesSecure.keyStatus();
    const hasKey = Boolean(config.apiKeyConfigured && secure.configured);
    const configured = hasKey && Boolean(config.apiModel);
    $('#ai-badge').className = `ai-badge ${configured ? 'ready' : 'missing'}`;
    $('#ai-badge').textContent = configured ? 'API configurada' : hasKey ? 'Informe o modelo' : 'Configure a chave';
    $('#api-key-state').textContent = configured
      ? `Chave criptografada salva. Só a transcrição será enviada para ${config.apiEndpoint} usando ${config.apiModel}; o vídeo fica local. O provedor pode cobrar pelo uso.`
      : hasKey
        ? 'A chave está salva com criptografia do Windows. Informe o nome do modelo e salve a configuração.'
        : 'Cole sua chave de API e salve. Use um endpoint OpenAI Chat Completions e um modelo com modo JSON. A chave fica criptografada; só a transcrição é enviada e o provedor pode cobrar pelo uso.';
  } catch (error) {
    $('#ai-badge').className = 'ai-badge missing';
    $('#ai-badge').textContent = 'API indisponível';
    $('#api-key-state').textContent = error.message;
  }
}
async function setAIProviderUI() {
  const apiMode = providerSelect.value === 'api';
  $('#local-ai-settings').classList.toggle('hidden', apiMode);
  $('#model-options').classList.toggle('hidden', apiMode);
  $('#api-ai-settings').classList.toggle('hidden', !apiMode);
  if (aiPoller) { clearInterval(aiPoller); aiPoller = null; }
  if (apiMode) await updateApiStatus();
  else {
    updateModelPlan();
    await checkOllama();
  }
}
async function loadAISettings() {
  try {
    const config = await api('/api/ai/config');
    providerSelect.value = config.provider;
    savedProvider = config.provider;
    $('#api-endpoint').value = config.apiEndpoint || 'https://api.openai.com/v1';
    $('#api-model').value = config.apiModel || '';
    await setAIProviderUI();
  } catch (error) {
    toast(`Não consegui carregar a configuração de IA: ${error.message}`);
  }
}
// Link da última geração pedida nesta janela.
let sentLink = null;
// O YouTube pediu login e já existe uma sessão salva neste app: tenta mais uma vez com ela.
function retryWithSession(job) {
  if (!job.youtubeLoginRequired || !sentLink || usingLocalVideo || !youtubeSessionSource || useYoutubeSession.checked || urlInput.value.trim() !== sentLink) return false;
  sentLink = null;
  useYoutubeSession.checked = true;
  toast('O YouTube pediu login. Tentando de novo com a sua sessão salva…');
  setTimeout(() => $('#create-form').requestSubmit());
  return true;
}
function renderJob(job) {
  if (!job) return;
  if (window.cortesPicker.progress(job)) return;
  renderDiagnostics(job.diagnostics,true);
  $('#draft-review').classList.add('hidden');
  if (!['review','done'].includes(job.phase)) window.cortesPicker.hide();
  if (job.phase === 'review' && job.draft) {
    showDraftReview(job.draft);
    return;
  }
  if (job.phase === 'done' && job.result) { showResults(job.result); refreshStoredProjects(); return; }
  if (['error', 'cancelled'].includes(job.phase)) {
    stopPolling(); showIdle(); refreshStoredProjects();
    if (job.phase === 'error') {
      if (retryWithSession(job)) return;
      if (job.youtubeLoginRequired) {
        window.cortesLayout.showPage('create');
        window.cortesCreate.showError(job.message, 'youtube');
        window.pilotUI?.notice(job.message);
      } else {
        setProjectStatusVisible(true);
        $('#progress-panel').classList.remove('hidden');
        pauseButton.hidden = cancelButton.hidden = true;
        window.cortesLibrary.wait(job);
      }
    }
    else toast(job.message || 'Processamento cancelado.');
    return;
  }
  setProjectStatusVisible(true);
  $('#idle').classList.add('hidden');
  $('#results').classList.add('hidden');
  $('#progress-panel').classList.remove('hidden');
  errorBox.classList.add('hidden');
  const paused = job.phase === 'paused';
  const pausing = job.phase === 'pausing';
  generate.disabled = chooseVideoFile.disabled = clearVideoFile.disabled = !paused;
  updateYoutubeSessionControls();
  const local = job.source === 'file';
  $('#source-phase-title').textContent = local ? 'Abrindo vídeo' : 'Baixando vídeo';
  $('#source-phase-detail').textContent = local ? 'Lendo o arquivo selecionado' : 'Salvando o arquivo localmente';
  generate.style.opacity = paused ? '1' : '.5';
  pauseButton.hidden = !job.canPause && !paused && !pausing;
  pauseButton.disabled = pausing;
  pauseButton.dataset.projectId = job.id;
  pauseButton.dataset.resume = paused ? 'true' : 'false';
  pauseButton.textContent = paused ? 'Continuar' : pausing ? 'Pausando…' : 'Pausar';
  cancelButton.hidden = paused;
  cancelButton.disabled = ['pausing','cancelling','finalizing'].includes(job.phase);
  cancelButton.textContent = job.phase === 'finalizing' ? 'Finalizando…' : cancelButton.disabled ? 'Cancelando…' : 'Cancelar';
  statusTitle.textContent = paused ? 'Processamento pausado' : pausing ? 'Pausando processamento…' : job.phase === 'adding-cut' ? 'Gerando outro corte…' : job.phase === 'cancelling' ? 'Cancelando processamento…' : job.phase === 'ai_setup' ? 'Preparando IA local…' : job.phase === 'download' ? 'Baixando vídeo…' : job.phase === 'transcribe' ? 'Transcrevendo áudio…' : job.phase === 'comparing' ? 'Comparando os dois grupos…' : job.phase === 'ranking' ? (job.message.startsWith('API') ? 'API analisando momentos…' : 'IA local analisando momentos…') : 'Preparando seus cortes…';
  window.cortesLibrary.wait(job);
  $('#progress-message').textContent = job.message;
  $('#progress-percent').textContent = `${job.percent || 0}%`;
  $('#progress-bar').style.width = `${job.percent || 0}%`;
  const phase = job.pausedPhase || job.phase;
  $('#phase-list').classList.toggle('hidden', ['ai_setup','adding-cut'].includes(phase));
  const active = ['metadata','download'].includes(phase) ? 'download' : ['audio','transcribe'].includes(phase) ? 'transcribe' : ['ranking','comparing'].includes(phase) ? 'ranking' : 'export';
  const activeIndex = stages.indexOf(active);
  document.querySelectorAll('#phase-list>div').forEach(el => {
    const index = stages.indexOf(el.dataset.phase);
    el.classList.toggle('active', index === activeIndex);
    el.classList.toggle('complete', index < activeIndex);
  });
  if (paused) {
    stopPolling();
    refreshStoredProjects();
  }
}
function setProjectStatusVisible(visible) {
  $('#status-card').classList.toggle('hidden',!visible);
  window.cortesLayout.setReviewAvailable(visible);
}
function showIdle() {
  setProjectStatusVisible(false);
  stopPolling();
  reviewResult = null;
  const preview = $('#clip-preview');
  if (preview) { preview.pause(); preview.removeAttribute('src'); preview.load(); }
  $('#progress-panel').classList.add('hidden');
  $('#results').classList.add('hidden');
  $('#idle').classList.remove('hidden');
  generate.disabled = false;
  generate.style.opacity = '1';
  chooseVideoFile.disabled = false;
  clearVideoFile.disabled = false;
  updateYoutubeSessionControls();
  statusTitle.textContent = 'Tudo pronto para começar';
  $('#progress-bar').style.width = '0%';
}
let pollGeneration = 0, pollFailures = 0;
function stopPolling() {
  window.dispatchEvent(new Event('cortes:job-ended'));
  pollGeneration++;
  pollFailures=0;
  if (poller) { clearTimeout(poller); poller = null; }
  jobPollActive = false;
}
async function pollJobStatus() {
  const generation = ++pollGeneration;
  if (!jobPollActive) return;
  if (document.hidden) {
    poller = setTimeout(pollJobStatus, 6000);
    return;
  }
  try {
    const status = await api('/api/status');
    if (generation === pollGeneration && jobPollActive && status.job) {
      window.pilotUI?.pressure(status.lowMemory);
      pollFailures=0;
      renderJob(status.job);
    }
  } catch (error) {
    if (generation !== pollGeneration) return;
    if(jobPollActive && error instanceof TypeError && ++pollFailures<=3) {
      $('#progress-message').textContent='Reconectando ao processamento local…';
      poller=setTimeout(pollJobStatus,1000*pollFailures);
      return;
    }
    stopPolling();
    errorBox.textContent = error.message;
    errorBox.classList.remove('hidden');
  }
  if (generation === pollGeneration && jobPollActive) poller = setTimeout(pollJobStatus, 1500);
}
let jobPollActive = false;
document.addEventListener('visibilitychange', () => {
  if (!jobPollActive) return;
  if (poller) { clearTimeout(poller); poller = null; }
  if (document.hidden) poller = setTimeout(pollJobStatus, 6000);
  else pollJobStatus();
});
function showResults(result, focusName) {
  stopPolling();
  refreshFeedbackTotals();
  if (reviewResult?.id !== result.id) {
    $('#exported-cut-tools').open = false;
    boundsPanel.open = false;
    reviewPreviewMode.value = 'clip';
    $('#play-review-bounds').textContent = 'Assistir trecho';
    releaseSourcePreview();
  }
  reviewResult = result;
  if (subtitleProjectId !== result.id) {
    subtitleDrafts.clear();
    subtitleProjectId = result.id;
    subtitlePanel.open = false;
  }
  if (draftProjectId !== result.id) {
    publishDrafts.clear();
    draftProjectId = result.id;
    $('#publish-text').open = false;
  }
  generate.disabled = false;
  generate.style.opacity = '1';
  chooseVideoFile.disabled = false;
  clearVideoFile.disabled = false;
  updateYoutubeSessionControls();
  $('#idle').classList.add('hidden');
  $('#progress-panel').classList.add('hidden');
  $('#results').classList.remove('hidden');
  setProjectStatusVisible(true);
  statusTitle.textContent = 'Cortes prontos';
  $('#result-summary').textContent = `${result.clips.length} cortes escolhidos por ${result.model || 'IA local'}${result.heatmapUsed ? ' + faixa Mais reproduzidos' : ''} · “${result.title}”`;
  if(!result.manual && result.clips.length===1) $('#result-summary').textContent='1 corte · '+result.title;
  if(result.manual) $('#result-summary').textContent='Edição manual · '+result.title;
  if(result.montageName || result.montageWarning) $('#result-summary').textContent+=' · '+(result.montageWarning || 'Montagem salva em '+result.montageName);
  $('#review-count').textContent = `${result.clips.length} ${result.clips.length === 1 ? 'corte' : 'cortes'}`;
  const hasClips = result.clips.length > 0;
  $('.preview-shell').classList.toggle('hidden', !hasClips);
  $('.ai-chat').classList.toggle('hidden', !hasClips);
  publishPanel.classList.toggle('hidden', !hasClips);
  subtitlePanel.classList.toggle('hidden', !hasClips);
  boundsPanel.classList.toggle('hidden', !hasClips || !result.sourceDuration);
  publishStatus.textContent = publishPrompt;
  trashUnsavedButton.disabled = !result.clips.some(clip => !clip.saved);
  const summary = $('#result-summary');
  const whisperCount = result.clips.filter(clip => clip.captionEngine === 'Large-v3').length;
  if (whisperCount) summary.textContent += ' · Large-v3 em '+whisperCount+' corte(s)';
  if (result.captionFallback) summary.textContent += ' · '+result.captionFallback;
  if (!hasClips) summary.textContent = 'Nenhum corte ficou neste projeto.';
  const learnedCaptions = result.clips.reduce((sum,clip) => sum + (clip.learnedCaptions || 0),0);
  if (learnedCaptions) summary.textContent += ' · Correções de legenda aprendidas: ' + learnedCaptions + '.';
  if (result.clips.some(clip => clip.captionLearningFailed)) {
    summary.textContent += ' · Algumas correções de legenda não puderam ser guardadas.';
  }
  if (result.originalCleanup === 'pending') summary.textContent += ' · O original vai para a Lixeira ao finalizar a revisão.';
  if (result.originalCleanup === 'trashed') summary.textContent += ' · Vídeo original na Lixeira.';
  if (result.originalCleanup === 'failed') summary.textContent += ' · Não foi possível mover o vídeo original para a Lixeira. Ele continua na pasta de originais.';
  selectedClipIndex = Math.max(0,result.clips.findIndex(clip => clip.name === focusName));
  showPublishDraft();
  showSubtitleEditor();
  showBoundsEditor();
  chatHistory = [];
  $('#ai-chat-log').innerHTML = '<div class="chat-empty">Selecione um corte e faça uma pergunta.</div>';
  $('#chat-disclosure').textContent = providerSelect.value === 'api' ? 'A pergunta e o contexto do corte selecionado serão enviados ao provedor da API.' : 'A IA local usa o texto e os dados do corte selecionado para sugerir melhorias.';
  $('#clip-list').innerHTML = result.clips.map((clip, index) => `<article class="clip review-clip${index === selectedClipIndex ? ' selected' : ''}" data-index="${index}"><button class="clip-select" type="button" aria-label="Assistir corte ${index + 1}"><span class="clip-play">▶</span><span class="clip-info" title="${escapeHtml(clip.reason || '')}"><b>${escapeHtml(clip.publication?.title || clip.title || clip.name)}</b><span>${fmt(clip.start)} – ${fmt(clip.end)} · ${window.cortesComposition.clipFormat(clip,result.format === 'horizontal') === 'horizontal' ? '16:9' : '9:16'}</span></span></button><a class="clip-download" href="${clipDownloadUrl(clip, result.id)}" download title="${clip.saved ? 'Corte salvo' : 'Salvar corte'}" aria-label="${clip.saved ? 'Corte salvo' : 'Salvar corte'}">${clip.saved ? '✓' : '↓'}</a></article>`).join('');
  for(const row of document.querySelectorAll('#clip-list .review-clip')){
    const clip=result.clips[Number(row.dataset.index)];
    const video=document.createElement('video');
    video.muted=true;video.playsInline=true;video.preload='none';
    const cover=document.createElement('canvas');
    cover.className='cut-cover';
    cover.width=180;cover.height=320;
    const paint=()=>{
      if(!video.videoWidth||video.readyState<2||!cover.isConnected)return;
      const ctx=cover.getContext('2d');
      const scale=Math.min(180/video.videoWidth,320/video.videoHeight);
      const width=video.videoWidth*scale,height=video.videoHeight*scale;
      ctx.drawImage(video,(180-width)/2,(320-height)/2,width,height);
      if(!video.paused)requestAnimationFrame(paint);
    };
    video.onplaying=paint;
    video.onseeked=paint;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){
        observer.disconnect();
        video.preload='auto';
        video.src=clipVideoUrl(clip);
        video.onloadeddata=()=>{video.preload='metadata';video.currentTime=Math.min(1,video.duration/3);paint();};
      }
    },{rootMargin:'90px'});
    observer.observe(cover);
    row.querySelector('button').prepend(cover);
    row.onmouseenter=()=>video.play().catch(()=>{});
    row.onmouseleave=()=>video.pause();
  }
  const preview = $('#clip-preview');
  preview.pause();
  if (!hasClips) {
    preview.removeAttribute('src');
    preview.load();
    return;
  }
  preview.src = clipVideoUrl(result.clips[selectedClipIndex]);
  preview.load();
  const firstClip = result.clips[selectedClipIndex];
  $('#preview-caption').textContent = firstClip.publication?.title || firstClip.title || firstClip.name;
  $('#clip-list').onclick = event => {
    const row = event.target.closest('.review-clip');
    if (!row || event.target.closest('.clip-download')) return;
    const clip = result.clips[Number(row.dataset.index)];
    if (!clip) return;
    selectedClipIndex = Number(row.dataset.index);
    showPublishDraft();
    showSubtitleEditor();
    showBoundsEditor();
    publishStatus.textContent = publishPrompt;
    chatHistory = [];
    $('#ai-chat-log').innerHTML = '<div class="chat-empty">Pergunte sobre este corte selecionado.</div>';
    document.querySelectorAll('.review-clip').forEach(el => el.classList.toggle('selected', el === row));
    preview.pause();
    preview.src = clipVideoUrl(clip);
    preview.load();
    $('#preview-caption').textContent = clip.publication?.title || clip.title || clip.name;
    preview.play().catch(() => {});
  };
  // A escolha dos cortes mostra também o projeto pronto.
  $('#results').classList.add('hidden');
  window.cortesPicker.show(result);
}
function formatBound(seconds) {
  const total = Math.round(seconds * 100) / 100;
  const minutes = Math.floor(total / 60);
  const rest = (total - minutes * 60).toFixed(2);
  return String(minutes).padStart(2,'0') + ':' + rest.padStart(5,'0').replace(/\.00$/,'');
}

function parseBound(text) {
  const parts = text.trim().replace(',','.').split(':');
  if (parts.length > 3 || !/^\d+(\.\d{1,3})?$/.test(parts.at(-1))) return NaN;
  if (parts.slice(0,-1).some(part => !/^\d+$/.test(part))) return NaN;
  const values = parts.map(Number);
  if (values.slice(1).some(part => part >= 60)) return NaN;
  return Math.round(values.reduce((total,part) => total*60+part,0) * 1000) / 1000;
}

function releaseSourcePreview() {
  previewLimit = null;
  sourcePreview.pause();
  if (sourcePreview.hasAttribute('src')) {
    sourcePreview.removeAttribute('src');
    sourcePreview.load();
  }
}

function reviewSourceBounds() {
  const clip = reviewResult?.clips[selectedClipIndex];
  return reviewResult?.hasFullVideo === false
    ? {start:clip?.sourceOffset ?? 0,end:clip?.sourceEnd ?? 0}
    : {start:0,end:reviewResult?.sourceDuration ?? 0};
}

function reviewSourceTime() { return reviewSourceBounds().start + sourcePreview.currentTime; }

function seekReviewSource(time) {
  if (sourcePreview.readyState < 1) return;
  const {start,end} = reviewSourceBounds();
  const max = Number.isFinite(sourcePreview.duration) ? Math.min(end,start+sourcePreview.duration) : end;
  sourcePreview.currentTime = Math.max(0,Math.min(max,time)-start);
}

function updateReviewPreviewLabel() {
  const hasFullVideo = reviewResult?.hasFullVideo !== false;
  reviewPreviewMode.querySelector('[value="full"]').textContent = hasFullVideo ? 'Vídeo completo' : 'Trecho com contexto';
  $('#play-review-bounds').textContent = reviewPreviewMode.value === 'clip' ? 'Assistir trecho' :
    hasFullVideo ? 'Assistir vídeo completo' : 'Assistir trecho com contexto';
}

function showBoundsEditor() {
  const project = reviewResult;
  const clip = project?.clips[selectedClipIndex];
  previewLimit = null;
  sourcePreview.pause();
  startInput.value = clip ? formatBound(clip.start) : '';
  endInput.value = clip ? formatBound(clip.end) : '';
  boundsStatus.textContent = clip && boundsPending?.name === clip.name ? 'Exportando o corte ajustado…' : '';
  setBoundsButtons();
  updateReviewPreviewLabel();
  if (boundsPanel.open && clip && project.sourceDuration && clip.previewAvailable !== false) {
    const clipParam = project.hasFullVideo === false ? '&clip='+encodeURIComponent(clip.proposalId ?? clip.id) : '';
    const url = '/api/review/original?id='+encodeURIComponent(project.id)+clipParam;
    if (sourcePreview.getAttribute('src') !== url) sourcePreview.src = url;
    else seekReviewSource(clip.start);
  } else releaseSourcePreview();
}

function setBoundsButtons() {
  const pending = Boolean(boundsPending);
  const available = reviewResult?.clips[selectedClipIndex]?.previewAvailable !== false;
  $('#save-review-bounds').disabled = pending || !available;
  $('#cancel-review-bounds').classList.toggle('hidden', !pending);
  $('#cancel-review-bounds').disabled = Boolean(boundsPending?.cancelling);
  startInput.readOnly = endInput.readOnly = pending;
  $('#mark-review-start').disabled = $('#mark-review-end').disabled = pending || !available;
  const media = reviewSourceBounds();
  $('#review-extend-start').disabled = pending || !available || !(parseBound(startInput.value) > media.start);
  $('#review-extend-end').disabled = pending || !available || !(parseBound(endInput.value) < media.end);
}

function selectedBounds() {
  const start = parseBound(startInput.value), end = parseBound(endInput.value);
  const media = reviewSourceBounds();
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < media.start || end - start < 1 || end > media.end + 0.005) {
    boundsStatus.textContent = 'Escolha início e fim dentro do vídeo disponível, com pelo menos um segundo de duração.';
    return null;
  }
  return {start,end:Math.min(end,media.end)};
}

boundsPanel.addEventListener('toggle',()=> {
  if (boundsPanel.open) showBoundsEditor();
  else releaseSourcePreview();
});
sourcePreview.addEventListener('loadedmetadata',()=> {
  const start = parseBound(startInput.value);
  if (reviewPreviewMode.value === 'clip' && Number.isFinite(start)) seekReviewSource(start);
});
sourcePreview.addEventListener('error',()=> {
  if (sourcePreview.hasAttribute('src')) boundsStatus.textContent = 'A prévia do original não abriu. Ainda é possível digitar os tempos.';
});
function limitReviewSourceToClip() {
  if (reviewPreviewMode.value !== 'clip' || previewLimit !== null) return;
  const bounds = selectedBounds();
  if (!bounds) { sourcePreview.pause(); return; }
  if (reviewSourceTime() < bounds.start || reviewSourceTime() >= bounds.end-0.025) seekReviewSource(bounds.start);
  if (!sourcePreview.paused) previewLimit = bounds.end;
}
reviewPreviewMode.onchange = () => {
  updateReviewPreviewLabel();
  previewLimit = null;
  limitReviewSourceToClip();
};
sourcePreview.addEventListener('play',() => {
  $('#clip-preview').pause();
  limitReviewSourceToClip();
});
sourcePreview.addEventListener('timeupdate',() => {
  if (sourcePreview.paused || previewLimit === null || reviewSourceTime() < previewLimit) return;
  const end = previewLimit;
  previewLimit = null;
  sourcePreview.pause();
  seekReviewSource(end);
});
function rewriteReviewBound(input,seconds) {
  sourcePreview.pause();
  previewLimit = null;
  input.value = formatBound(seconds);
  setBoundsButtons();
}
function extendReviewBounds(field,seconds) {
  const bounds = selectedBounds();
  if (!bounds || boundsPending) return;
  const media = reviewSourceBounds();
  const limit = Math.max(media.start,Math.min(media.end,bounds[field]+seconds));
  rewriteReviewBound(field === 'start' ? startInput : endInput,limit);
  boundsStatus.textContent = '';
}
for (const [field,input] of [['start',startInput],['end',endInput]]) {
  input.addEventListener('input',() => {
    sourcePreview.pause();
    previewLimit = null;
    setBoundsButtons();
  });
  $('#mark-review-' + field).onclick = () => {
    if (sourcePreview.readyState >= 1) rewriteReviewBound(input,reviewSourceTime());
  };
  $('#review-extend-' + field).onclick = () => extendReviewBounds(field,field === 'start' ? -5 : 5);
}
$('#play-review-bounds').addEventListener('click',()=> {
  if (sourcePreview.readyState < 1) return;
  const whole = reviewPreviewMode.value === 'full';
  const bounds = whole ? null : selectedBounds();
  if (!whole && !bounds) return;
  $('#clip-preview').pause();
  previewLimit = bounds?.end ?? null;
  seekReviewSource(bounds?.start ?? reviewSourceBounds().start);
  sourcePreview.play().catch(()=> { boundsStatus.textContent = 'Não foi possível assistir ao trecho do original.'; });
});

$('#save-review-bounds').addEventListener('click',async()=> {
  const project = reviewResult;
  const clip = project?.clips[selectedClipIndex];
  if (!clip || boundsPending) return;
  const bounds = selectedBounds();
  if (!bounds) return;
  if (Math.abs(bounds.start-clip.start)<0.005 && Math.abs(bounds.end-clip.end)<0.005) {
    boundsStatus.textContent = 'Altere o começo ou o fim para exportar outra versão.';
    return;
  }
  const task = {projectId:project.id,name:clip.name};
  boundsPending = task;
  setBoundsButtons();
  sourcePreview.pause();
  boundsStatus.textContent = 'Exportando o corte ajustado…';
  try {
    const next = await api('/api/review/adjust',{...task,...bounds});
    if (reviewResult === project) {
      const focus = project.clips[selectedClipIndex]?.name === task.name ? next.name : project.clips[selectedClipIndex]?.name;
      boundsPending = null;
      showResults(next.result,focus);
      boundsStatus.textContent = 'A versão ajustada está pronta na revisão.';
    }
  } catch (error) { boundsStatus.textContent = error.message; }
  finally { boundsPending = null; setBoundsButtons(); }
});
$('#cancel-review-bounds').addEventListener('click',async()=> {
  const task = boundsPending;
  if (!task || task.cancelling) return;
  task.cancelling = true;
  setBoundsButtons();
  try {
    const result = await api('/api/review/cancel',task);
    if (result.cancelled && boundsPending === task) boundsStatus.textContent = 'Cancelando o ajuste…';
    else if (boundsPending === task) { task.cancelling = false; setBoundsButtons(); }
  } catch(error) { task.cancelling = false; setBoundsButtons(); toast(error.message); }
});

function clipVideoUrl(clip) {
  return '/exportados/' + encodeURIComponent(clip.captionedName || clip.name) + (clip.captionRevision ? '?v=' + clip.captionRevision : '');
}

function clipDownloadUrl(clip, projectId) {
  const url = clipVideoUrl(clip);
  return url + (url.includes('?') ? '&' : '?') + 'saveProject=' + encodeURIComponent(projectId);
}

function subtitleDraftFor(clip) {
  if (!subtitleDrafts.has(clip.name)) {
    subtitleDrafts.set(clip.name, {text:'',original:'',loaded:false,loading:false,dirty:false,canBurn:!(clip.burnSubtitles ?? reviewResult.burnSubtitles),message:''});
  }
  return subtitleDrafts.get(clip.name);
}

function updateSubtitleLearning(draft) {
  $('#learn-clip-srt').disabled = !draft?.loaded || !draft.original.trim()
    || !draft.text.trim() || draft.text.trim() === draft.original.trim() || Boolean(subtitlePending);
}

function showSubtitleEditor() {
  const clip = reviewResult?.clips[selectedClipIndex];
  const draft = clip && subtitleDraftFor(clip);
  const busyHere = draft && subtitlePending?.draft === draft;
  const anyWork = Boolean(subtitlePending);
  const hasText = Boolean(draft?.text.trim());
  if (subtitleField.value !== (draft?.text || '')) subtitleField.value = draft?.text || '';
  subtitleField.readOnly = !draft?.loaded || Boolean(busyHere);
  $('#caption-model').disabled = !draft || anyWork;
  $('#retranscribe-cut').disabled = !draft || anyWork;
  $('#save-clip-srt').disabled = !draft?.loaded || !hasText || anyWork;
  updateSubtitleLearning(draft);
  $('#burn-clip-srt').disabled = !draft?.loaded || !hasText || !draft.canBurn || anyWork;
  $('#cancel-clip-srt').classList.toggle('hidden', !busyHere || ['save','learn'].includes(subtitlePending.action));
  $('#cancel-clip-srt').disabled = Boolean(subtitlePending?.cancelling);
  subtitleProgress.hidden = !busyHere;
  if (busyHere && Number.isFinite(subtitlePending.percent)) subtitleProgress.value = subtitlePending.percent;
  else subtitleProgress.removeAttribute('value');
  subtitleStatus.textContent = busyHere ? subtitlePending.message : draft?.loading ? 'Carregando SRT…' : draft?.message || '';
  if (draft && !draft.canBurn && !subtitleStatus.textContent) subtitleStatus.textContent = 'A legenda atual já está gravada no MP4. Você pode salvar um novo SRT.';
  if ($('#cue-editor').open) paintCueEditor(draft);
  if (subtitlePanel.open && draft && !draft.loaded && !draft.loading && !draft.message && !busyHere) {
    loadSubtitleDraft(reviewResult.id, clip, draft);
  }
}

async function loadSubtitleDraft(projectId, clip, draft) {
  draft.loading = true;
  showSubtitleEditor();
  try {
    const saved = await api('/api/subtitles/read',{projectId,name:clip.name});
    if (!draft.dirty) draft.original = draft.text = saved.text;
    draft.loaded = true;
    draft.canBurn = saved.canBurn;
  } catch (error) {
    draft.message = error.message;
  } finally {
    draft.loading = false;
    showSubtitleEditor();
  }
}

subtitlePanel.addEventListener('toggle', () => { if (subtitlePanel.open) showSubtitleEditor(); });
subtitleField.addEventListener('input', () => {
  const clip = reviewResult?.clips[selectedClipIndex];
  if (!clip) return;
  const draft = subtitleDraftFor(clip);
  draft.text = subtitleField.value;
  draft.dirty = true;
  if ($('#cue-editor').open) paintCueEditor(draft);
  const hasText = Boolean(draft.text.trim());
  $('#save-clip-srt').disabled = !hasText || Boolean(subtitlePending);
  updateSubtitleLearning(draft);
  $('#burn-clip-srt').disabled = !hasText || !draft.canBurn || Boolean(subtitlePending);
});

async function workOnSubtitle(action) {
  const project = reviewResult;
  const clip = project?.clips[selectedClipIndex];
  if (!clip || subtitlePending) return;
  const draft = subtitleDraftFor(clip);
  if (action === 'transcribe' && draft.dirty && !window.confirm('Substituir a legenda editada por uma nova transcrição?')) return;
  const task = {projectId:project.id, name:clip.name, action, draft, message:'Preparando…'};
  subtitlePending = task;
  showSubtitleEditor();
  const preview = $('#clip-preview');
  if (action === 'burn') { preview.pause(); preview.removeAttribute('src'); preview.load(); }
  let polling = false;
  const timer = setInterval(async () => {
    if (polling || subtitlePending !== task) return;
    polling = true;
    try {
      const status = await api('/api/subtitles/status');
      if (subtitlePending === task && status.message) {
        task.message = status.message;
        task.percent = status.percent;
        showSubtitleEditor();
      }
    } catch {} finally { polling = false; }
  },750);
  try {
    const result = await api('/api/subtitles/' + action,{
      projectId:task.projectId,name:clip.name,model:$('#caption-model').value,text:draft.text,
      ...(action === 'learn' ? {original:draft.original} : {})
    });
    if (action === 'learn') {
      draft.original = draft.text;
      draft.message = result.learned === 1 ? '1 correção aprendida.' : result.learned + ' correções aprendidas.';
      draft.message += ' Total no perfil: ' + result.total + '. O app usa essas correções em novas legendas.';
      return;
    }
    draft.loaded = true;
    draft.text = result.text;
    if (action === 'transcribe') draft.original = result.text;
    draft.dirty = action === 'transcribe';
    draft.message = action === 'transcribe' ? 'Legenda refeita. Revise o texto antes de gravar.' + (result.backend ? ' ' + result.backend + ' · ' + Math.round(result.seconds) + ' s.' : '')
      : action === 'save' ? 'Arquivo SRT salvo na pasta do corte.' : 'Cópia legendada pronta para assistir ou publicar.';
    if (result.captionedName) {
      clip.captionedName = result.captionedName;
      clip.captionRevision = result.captionRevision;
      if (reviewResult === project) {
        const link = document.querySelectorAll('.clip-download')[project.clips.indexOf(clip)];
        if (link) link.href = clipDownloadUrl(clip, project.id);
      }
    }
  } catch (error) {
    draft.message = error.message || 'Não foi possível concluir a operação.';
  } finally {
    clearInterval(timer);
    subtitlePending = null;
    if (action === 'burn' && reviewResult === project && project.clips[selectedClipIndex] === clip) {
      preview.src = clipVideoUrl(clip);
      preview.load();
    }
    showSubtitleEditor();
  }
}

$('#retranscribe-cut').addEventListener('click', () => workOnSubtitle('transcribe'));
$('#save-clip-srt').addEventListener('click', () => workOnSubtitle('save'));
$('#learn-clip-srt').addEventListener('click', () => workOnSubtitle('learn'));
$('#burn-clip-srt').addEventListener('click', () => workOnSubtitle('burn'));
$('#cancel-clip-srt').addEventListener('click', async () => {
  const task = subtitlePending;
  if (!task || task.cancelling) return;
  task.cancelling = true;
  task.message = 'Cancelando…';
  showSubtitleEditor();
  try {
    const result = await api('/api/subtitles/cancel',{projectId:task.projectId,name:task.name});
    if (!result.cancelled && subtitlePending === task) {
      task.cancelling = false;
      task.message = 'Aguardando o início da operação…';
      showSubtitleEditor();
    }
  } catch (error) {
    task.cancelling = false;
    toast(error.message);
    showSubtitleEditor();
  }
});

publishPanel.addEventListener('click', async event => {
  const button = event.target.closest('[data-publish-platform]');
  const project = reviewResult;
  const position = selectedClipIndex;
  const clip = project?.clips[position];
  if (!button || button.disabled || !clip) return;
  const platform = button.dataset.publishPlatform;
  const buttons = publishPanel.querySelectorAll('[data-publish-platform]');
  buttons.forEach(item => item.disabled = true);
  try {
    await window.cortesSecure.openClipUpload(platform, project.id, clip.name);
    if (reviewResult === project && selectedClipIndex === position) {
      publishStatus.textContent = uploadInstructions[platform] + ' Arraste o vídeo da pasta que abriu para a página.';
    }
  } catch (error) {
    toast(error.message || 'Não foi possível abrir o envio.');
  } finally {
    buttons.forEach(item => item.disabled = false);
  }
});

const publicationText = ({description,tags}) => [description,(tags || []).join(' ')].filter(Boolean).join('\n\n');

function currentPublishDraft() {
  const clip = reviewResult?.clips[selectedClipIndex];
  if (!clip) return null;
  if (!publishDrafts.has(clip.name)) {
    const saved = clip.publication;
    publishDrafts.set(clip.name, {title:saved?.title || clip.title || clip.name.replace(/\.mp4$/, ''),
      description:publicationText(saved || clip), generated:Boolean(saved),status:''});
  }
  return publishDrafts.get(clip.name);
}

function updatePublishCopyButtons() {
  $('#copy-publish-title').disabled = !publishTitle.value.trim();
  $('#copy-publish-description').disabled = !publishDescription.value.trim();
}

function showPublishDraft() {
  const clip = reviewResult?.clips[selectedClipIndex];
  const horizontal = window.cortesComposition.clipFormat(clip,reviewResult?.format === 'horizontal') === 'horizontal';
  $('[data-publish-platform="youtube"]').textContent = horizontal ? 'YouTube' : 'YouTube Shorts';
  const draft = currentPublishDraft();
  const generating = Boolean(draft && pendingPublishDraft === draft);
  publishTitle.value = draft?.title || '';
  publishDescription.value = draft?.description || '';
  publishTitle.readOnly = publishDescription.readOnly = generating;
  generatePublishText.disabled = !draft || Boolean(pendingPublishDraft);
  generatePublishText.textContent = pendingPublishDraft ? 'Gerando…' : draft?.generated ? 'Gerar novamente' : 'Gerar título e descrição';
  publishTextStatus.textContent = generating ? 'Conferindo os quadros e as falas do corte…' : draft?.status || '';
  updatePublishCopyButtons();
}

for (const [field, key, label] of [
  [publishTitle, 'title', 'Título'], [publishDescription, 'description', 'Descrição'],
]) {
  field.addEventListener('input', () => {
    const draft = currentPublishDraft();
    if (draft) draft[key] = field.value;
    updatePublishCopyButtons();
  });
  $('#copy-publish-' + key).addEventListener('click', async () => {
    const value = field.value.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast(label + (key === 'title' ? ' copiado.' : ' copiada.'));
    } catch { toast('Não foi possível copiar o texto.'); }
  });
}

generatePublishText.addEventListener('click', async () => {
  const clip = reviewResult?.clips[selectedClipIndex];
  const draft = currentPublishDraft();
  if (!clip || !draft || pendingPublishDraft) return;
  const projectId = reviewResult.id;
  pendingPublishDraft = draft;
  $('#publish-text').open = true;
  showPublishDraft();
  try {
    const draftText = await api('/api/clip-publication-text', {projectId, name:clip.name});
    clip.publication = draftText;
    const index = reviewResult?.clips.indexOf(clip) ?? -1;
    if (index >= 0) {
      const heading = $(`#clip-list [data-index="${index}"] .clip-info b`);
      if (heading) heading.textContent = draftText.title;
      if (selectedClipIndex === index) $('#preview-caption').textContent = draftText.title;
    }
    Object.assign(draft,{title:draftText.title,description:publicationText(draftText),generated:true,
      status:draftText.grounding === 'visual' ? 'Texto baseado nos quadros do corte. Confira antes de publicar.'
        : 'Confira o título e a descrição antes de publicar.'});
  } catch (error) {
    draft.status = error.message || 'Não foi possível gerar o texto.';
  } finally {
    pendingPublishDraft = null;
    showPublishDraft();
  }
});

function appendChat(role, content) {
  const log = $('#ai-chat-log');
  const empty = log.querySelector('.chat-empty'); if (empty) empty.remove();
  const bubble = document.createElement('div'); bubble.className = `chat-message ${role}`; bubble.textContent = content; log.appendChild(bubble); log.scrollTop = log.scrollHeight;
}
$('#ai-chat-send').addEventListener('click', async () => {
  const input = $('#ai-chat-input'); const message = input.value.trim(); const button = $('#ai-chat-send');
  if (!message || button.disabled) return;
  appendChat('user', message); input.value = ''; button.disabled = true;
  try {
    const result = await api('/api/assistant', { message, clipIndex:selectedClipIndex, history:chatHistory });
    chatHistory.push({ role:'user', content:message }, { role:'assistant', content:result.reply });
    chatHistory = chatHistory.slice(-10);
    appendChat('assistant', result.reply);
  } catch (error) { appendChat('assistant', `Não consegui responder: ${error.message}`); }
  finally { button.disabled = false; input.focus(); }
});
$('#ai-chat-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('#ai-chat-send').click(); } });
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

for (const field of document.querySelectorAll('[data-quality],#content-profile,#clip-duration,#clip-min,#clip-max')) {
  const name='cortesPref_'+(field.dataset.quality||field.id);
  const saved=document.cookie.split('; ').find(v=>v.startsWith(name+'='))?.slice(name.length+1);
  if (saved && (field.options ? [...field.options].some(o=>o.value===saved) : /^\d{1,4}$/.test(saved))) field.value=saved;
  field.addEventListener('change',()=>{
    if(['clip-min','clip-max'].includes(field.id)){
      if(!validPilotBounds())return;
      for(const id of ['clip-min','clip-max'])document.cookie='cortesPref_'+id+'='+$('#'+id).value+'; max-age=31536000; path=/; SameSite=Strict';
      return;
    }
    document.cookie=name+'='+encodeURIComponent(field.value)+'; max-age=31536000; path=/; SameSite=Strict';});
}
function validPilotBounds(){
  const min=Number($('#clip-min').value),max=Number($('#clip-max').value);
  return Number.isInteger(min)&&Number.isInteger(max)&&min>=1&&min<=max&&max<=1800;
}
if(!validPilotBounds()){$('#clip-min').value='15';$('#clip-max').value='180';}
function projectOptions() {
  if($('#clip-duration').value==='variable-custom'&&!validPilotBounds())throw Error('Escolha limites de 1 a 1800 segundos. O mínimo não pode superar o máximo.');
  const quality = Object.fromEntries(Array.from(document.querySelectorAll('[data-quality]'),el=>[el.dataset.quality,el.value]));
  return {signals:window.pilotUI?.signals(),quality,profileChoice:$('#content-profile').value,
    minSeconds:Number($('#clip-min').value),maxSeconds:Number($('#clip-max').value)};
}
function showCutDuration() {
  $('#duration-limits').hidden = durationSelect.value!=='variable-custom';
  const variable = durationSelect.value.startsWith('variable-');
  const hint=$('#context-duration-hint');
  hint.classList.remove('hidden');
  hint.textContent = !variable ? 'Duração fixa. O início pode mudar para preservar o desfecho.' :
    durationSelect.value==='variable-free' ? 'A IA escolhe os limites pela fala. Em links longos, a análise completa pode levar mais tempo.' :
    'A duração se ajusta às falas dentro dos limites escolhidos.';
  $('#scene-snap').disabled = variable;
  $('#scene-snap').title = variable ? 'Os limites do corte variável seguem as falas.' : 'Ajusta a cena sem mudar a duração.';
}
durationSelect.addEventListener('change',showCutDuration);
showCutDuration();
const clipCountSelect = $('#clip-count');
function requestedCutCount() {
  return clipCountSelect.value === 'max' ? 'max' : Number(clipCountSelect.value);
}
function showCutCount() {
  $('#max-cuts-hint').classList.toggle('hidden',clipCountSelect.value !== 'max');
}
clipCountSelect.addEventListener('change',showCutCount);
showCutCount();
const autoExport = $('#auto-export');
const burnOnExport = $('#burn-on-export');
$('#create-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (startingJob || generate.disabled) return;
  window.cortesCreate.showError();
  const link = urlInput.value.trim();
  if (!usingLocalVideo && !link) {
    window.cortesCreate.showError('Cole o link do vídeo ou escolha um arquivo do PC.');
    urlInput.focus();
    return;
  }
  const source = usingLocalVideo ? {source:'file'} : {url:link, useYoutubeSession:useYoutubeSession.checked && !useYoutubeSession.disabled, youtubeSessionSource};
  startingJob = true;
  generate.disabled = true;
  updateYoutubeSessionControls();
  const durationMode = durationSelect.value.startsWith('variable-') ? durationSelect.value : 'fixed';
  const duration = Number(durationSelect.value) || 45;
  try {
    await videoPreferencesReady;
    await flushSettings();
    await saveVideoEnhancements();
    if (!await window.cortesSpeech.confirm()) return;
    const standardCaptions = false;
    releaseSourcePreview();
    draftVideo.pause();
    await flushEditorSave();
    await flushCaptionDrafts();
    const direct=autoExport.checked;
    const started = await api('/api/generate', { ...source,...projectOptions(), strongAi:window.cortesCreate.strongAi(), standardCaptions, duration, durationMode, count: requestedCutCount(), whisperX: $('#whisperx-auto').checked, burnSubtitles: burnOnExport.checked, reviewBeforeExport: !direct, ...window.cortesSimple?.options() });
    sentLink = usingLocalVideo ? null : link;
    if (started.notice) toast(started.notice);
    window.cortesLayout.showPage('review',{focus:true});
    $('#idle').classList.add('hidden');
    stopPolling();
    jobPollActive = true;
    pollJobStatus();
  } catch (error) {
    window.cortesCreate.showError(error.message, error.code);
    checkOllama();
  } finally {
    startingJob = false;
    if (!jobPollActive) generate.disabled = false;
    updateYoutubeSessionControls();
  }
});
let openingEditor=false;
async function openInternalEditor(id){
  if(openingEditor || draftSubmitting)return;
  openingEditor=true;
  const buttons=document.querySelectorAll('.open-editor');
  buttons.forEach(b=>b.disabled=true);
  try{
    await flushEditorSave();
    await flushCaptionDrafts();
    if(!id && !usingLocalVideo){
      const file=await window.cortesSecure.chooseLocalVideo();
      if(!file)return;
      setVideoSource(file);
    }
    const {draft}=await api(id?'/api/projects/editor':'/api/projects/manual',id?{id,migrate:true}:{});
    stopPolling();
    $('#clip-preview').pause();
    draftVideo.pause();
    releaseSourcePreview();
    window.cortesLayout.showPage('review',{focus:true});
    showDraftReview(draft);
  }catch(error){toast(error.message);}
  finally{openingEditor=false;buttons.forEach(b=>b.disabled=false);}
}
for(const button of document.querySelectorAll('.open-editor')){
  button.onclick=()=>button.id==='result-editor'
    ? reviewResult?.id && openInternalEditor(reviewResult.id)
    : openInternalEditor();
}
function setVideoSource(file) {
  usingLocalVideo = Boolean(file);
  urlInput.disabled = usingLocalVideo;
  paste.disabled = usingLocalVideo;
  updateYoutubeSessionControls();
  clearVideoFile.classList.toggle('hidden', !usingLocalVideo);
  chooseVideoFile.textContent = usingLocalVideo ? 'Trocar arquivo' : 'Escolher arquivo';
  $('#local-video-name').textContent = file?.name || '';
  errorBox.classList.add('hidden');
  window.cortesCreate.showError();
}
chooseVideoFile.addEventListener('click', async () => {
  try {
    const file = await window.cortesSecure.chooseLocalVideo();
    if (file) setVideoSource(file);
  } catch (error) { toast(error.message); }
});
clearVideoFile.addEventListener('click', () => { setVideoSource(null); urlInput.focus(); });
paste.addEventListener('click', async () => {
  try { urlInput.value = (await navigator.clipboard.readText()).trim(); updateYoutubeSessionControls(); urlInput.focus(); }
  catch { urlInput.focus(); toast('Cole o link com Ctrl+V.'); }
});
function updateYoutubeSessionControls() {
  youtubeSessionPanel.classList.toggle('hidden', usingLocalVideo);
  let youtubeLink = false;
  try {
    const url = new URL(urlInput.value.trim());
    youtubeLink = url.protocol === 'https:' && ['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(url.hostname);
  } catch {}
  const locked = generate.disabled || changingYoutubeSession;
  useYoutubeSession.disabled = locked || !youtubeLink || !youtubeSessionSource || usingLocalVideo;
  openYoutubeInBrowser.disabled = locked;
  importYoutubeSession.disabled = locked;
  forgetYoutubeSession.disabled = locked;
}
function showYoutubeSession(status, action) {
  if (!status) return;
  if (status.opened) youtubeSessionSource = 'browser';
  else if (action === 'importYoutubeSession') youtubeSessionSource = 'file';
  else if (youtubeSessionSource !== 'browser' || !status.browserProfile) {
    youtubeSessionSource = status.imported ? 'file' : (status.browserProfile ? 'browser' : null);
  }
  useYoutubeSession.checked = Boolean(status.opened || action === 'importYoutubeSession');
  openYoutubeInBrowser.textContent = status.browserProfile ? 'Abrir login do YouTube' : 'Entrar no YouTube';
  forgetYoutubeSession.classList.toggle('hidden', !status.imported);
  importYoutubeSession.textContent = status.imported ? 'Trocar arquivo de cookies' : 'Importar cookies';
  $('#youtube-export-help').classList.toggle('hidden', !status.imported);
  if (youtubeSessionSource === 'file') {
    youtubeSessionStatus.textContent = 'Sessão selecionada do arquivo importado.';
  } else if (status.opened) {
    youtubeSessionStatus.textContent = 'Entre no YouTube na janela do ' + status.browser + ' que o app abriu. Feche essa janela depois do login e clique em Gerar cortes.';
  } else if (status.browserProfile) {
    youtubeSessionStatus.textContent = 'Sessão disponível no ' + status.browser + ' deste app. Marque a opção para usá-la.';
  } else if (status.browser) {
    youtubeSessionStatus.textContent = 'O login abre numa janela separada do ' + status.browser + ' já instalado.';
  } else {
    youtubeSessionStatus.textContent = 'Você pode importar cookies se o app não encontrar um navegador instalado compatível.';
  }
  updateYoutubeSessionControls();
}
async function changeYoutubeSession(action) {
  changingYoutubeSession = true;
  updateYoutubeSessionControls();
  try { showYoutubeSession(await window.cortesSecure[action](), action); }
  catch (error) { youtubeSessionStatus.textContent = error.message; }
  finally { changingYoutubeSession = false; updateYoutubeSessionControls(); }
}
// Abre o login a partir do erro da tela Criar e diz ali mesmo o que fazer depois.
window.cortesYoutubeLogin = async () => {
  await changeYoutubeSession('openYoutubeInBrowser');
  window.cortesCreate.showError(youtubeSessionStatus.textContent, 'youtube');
};
urlInput.addEventListener('input', updateYoutubeSessionControls);
openYoutubeInBrowser.addEventListener('click', () => changeYoutubeSession('openYoutubeInBrowser'));
importYoutubeSession.addEventListener('click', async () => {
  $('#youtube-export-help').classList.remove('hidden');
  await changeYoutubeSession('importYoutubeSession');
});
forgetYoutubeSession.addEventListener('click', () => changeYoutubeSession('forgetYoutubeSession'));
window.cortesSecure.youtubeSessionStatus().then(showYoutubeSession).catch(error => toast(error.message));
pauseButton.addEventListener('click',async () => {
  const id = pauseButton.dataset.projectId;
  const resume = pauseButton.dataset.resume === 'true';
  pauseButton.disabled = true;
  try {
    await api('/api/projects/' + (resume ? 'open' : 'pause'),{id});
    startProjectPolling();
  } catch (error) {
    pauseButton.disabled = false;
    toast(error.message);
  }
});
cancelButton.addEventListener('click', async () => {
  cancelButton.disabled = true;
  cancelButton.textContent = 'Cancelando…';
  try {
    await api('/api/cancel', {});
    if (!jobPollActive) {
      jobPollActive = true;
      pollJobStatus();
    }
  } catch (error) {
    cancelButton.disabled = false;
    cancelButton.textContent = 'Cancelar';
    toast(error.message);
  }
});
const checkAppUpdate = $('#check-app-update');
let lastReadyUpdate, updateTimer, announcedUpdate=false;
const updatePrompt = $('#update-prompt');
const refreshUpdate = () => window.cortesSecure.appUpdateStatus().then(showAppUpdate).catch(error=>toast(error.message));
function showAppUpdate({phase,version,percent=0,currentVersion,busy,updated}) {
  clearTimeout(updateTimer);
  if (updated && !announcedUpdate) {
    announcedUpdate=true;
    toast('Aplicativo atualizado para '+currentVersion+'.');
  }
  const descriptions = {
    idle:'Verificação automática ativa.',unavailable:'Disponível no aplicativo instalado.',
    checking:'Consultando o GitHub…',current:'Você está na versão mais recente.',
    download:'Baixando '+version+' · '+percent+'%',
    ready:busy?'Aguardando as tarefas terminarem…':'Versão '+version+' pronta para instalar ao fechar.',
    installing:'Reiniciando para atualizar…',error:'Atualização interrompida. Tente novamente.'
  };
  $('#app-update-status').textContent = 'Versão '+currentVersion+' · '+descriptions[phase];
  checkAppUpdate.disabled = ['checking','download','ready','unavailable','installing'].includes(phase);
  $('#update-card').hidden = !['download','ready','error','installing'].includes(phase);
  $('#update-heading').textContent = phase==='download'?'Baixando atualização · '+percent+'%':'Atualização do app';
  $('#update-detail').textContent = phase==='download'?'Versão '+version:descriptions[phase];
  $('#update-meter').hidden = phase!=='download';
  $('#update-meter').value = percent;
  const action=$('#update-action');
  action.hidden = phase!=='error' && !(phase==='ready' && !busy);
  action.textContent = phase==='error'?'Tentar novamente':'Ver atualização';
  action.onclick = phase==='error'?()=>checkAppUpdate.click():()=>{lastReadyUpdate=null;refreshUpdate();};
  if (phase!=='ready') { if(updatePrompt.open) updatePrompt.close(); return; }
  if (busy || document.querySelector('dialog[open]:not(#update-prompt)')) {
    if(updatePrompt.open) updatePrompt.close();
    updateTimer=setTimeout(refreshUpdate,2500);
    return;
  }
  if(lastReadyUpdate===version || updatePrompt.open) return;
  lastReadyUpdate=version;
  $('#update-copy').textContent='A versão '+version+' está pronta. Deseja fechar e reiniciar o aplicativo agora? Se preferir, a instalação será feita ao sair.';
  updatePrompt.showModal();
}
$('#install-now').onclick=async()=>{
  updatePrompt.close();
  try {
    if(typeof flushCaptionDrafts==='function') await flushCaptionDrafts();
    const status=await window.cortesSecure.installUpdate();
    if(status.busy) lastReadyUpdate=null;
    showAppUpdate(status);
  } catch(error) { toast(error.message); refreshUpdate(); }
};
window.cortesSecure.onAppUpdateStatus(showAppUpdate);
refreshUpdate();
checkAppUpdate.onclick = () => window.cortesSecure.checkForAppUpdate().then(showAppUpdate).catch(error => toast(error.message));

window.cortesSecure.onClipSave(({projectId, name, state}) => {
  if (reviewResult?.id !== projectId) return;
  const index = reviewResult.clips.findIndex(clip => clip.name === name || clip.captionedName === name);
  if (index < 0) return;
  if (state === 'completed') {
    reviewResult.clips[index].saved = true;
    const link = document.querySelectorAll('.clip-download')[index];
    link.textContent = '✓';
    link.title = 'Corte salvo';
    link.setAttribute('aria-label', 'Corte salvo');
    if (reviewResult.clips.every(clip => clip.saved)) trashUnsavedButton.disabled = true;
    refreshFeedbackTotals();
    toast('Corte salvo.');
  } else if (state !== 'cancelled') {
    toast('Não foi possível salvar o corte.');
  }
});
trashUnsavedButton.addEventListener('click', async () => {
  const project = reviewResult;
  if (!project || !project.clips.some(clip => !clip.saved)) return;
  if (!window.confirm('Mover para a Lixeira os cortes não salvos deste projeto e suas legendas SRT?')) return;
  trashUnsavedButton.disabled = true;
  const preview = $('#clip-preview');
  const previousSource = preview.getAttribute('src');
  preview.pause();
  preview.removeAttribute('src');
  preview.load();
  try {
    const {result, removed, failed} = await api('/api/trash-unsaved-clips', {projectId:project.id});
    if (reviewResult !== project) return;
    showResults(result);
    if (failed) toast('Não foi possível mover todos os cortes para a Lixeira. Tente novamente.');
    else toast(removed === 1 ? 'Um corte foi para a Lixeira.' : removed + ' cortes foram para a Lixeira.');
  } catch (error) {
    if (reviewResult === project) {
      if (previousSource) preview.src = previousSource;
      trashUnsavedButton.disabled = !project.clips.some(clip => !clip.saved);
      toast(error.message);
    }
  }
});
$('#rail-open-folder').addEventListener('click', () => api('/api/open-output', {}).catch(error => toast(error.message)));
$('#new-project').addEventListener('click', async () => {
  releaseSourcePreview();
  if (reviewResult && reviewResult.originalCleanup === 'pending') {
    try {
      const closed = await api('/api/review/finish',{projectId:reviewResult.id});
      if (closed.originalCleanup === 'failed') toast('O vídeo original permaneceu na pasta de originais.');
    } catch(error) { toast(error.message); return; }
  } else if (boundsPending || subtitlePending) { toast('Aguarde a operação da revisão terminar.'); return; }
  urlInput.value = ''; setVideoSource(null); showIdle();
  window.cortesLayout.showPage('create',{focus:true});
});
providerSelect.addEventListener('change', async () => {
  try {
    await api('/api/ai/config', { provider: providerSelect.value, apiEndpoint: $('#api-endpoint').value.trim(), apiModel: $('#api-model').value.trim() });
    savedProvider = providerSelect.value;
    await setAIProviderUI();
  } catch (error) {
    toast(error.message);
    providerSelect.value = savedProvider;
    await setAIProviderUI();
  }
});
$('#save-api').addEventListener('click', async () => {
  const button = $('#save-api');
  button.disabled = true;
  try {
    await api('/api/ai/config', { provider: 'api', apiEndpoint: $('#api-endpoint').value.trim(), apiModel: $('#api-model').value.trim() });
    providerSelect.value = 'api';
    savedProvider = 'api';
    if ($('#api-key').value.trim()) {
      await window.cortesSecure.saveApiKey($('#api-key').value.trim());
      $('#api-key').value = '';
    }
    await setAIProviderUI();
    toast('Configuração da API salva com segurança.');
  } catch (error) {
    $('#api-key-state').textContent = error.message;
    toast(error.message);
  } finally { button.disabled = false; }
});
$('#clear-api').addEventListener('click', async () => {
  try {
    await window.cortesSecure.clearApiKey();
    await updateApiStatus();
    toast('Chave removida deste computador.');
  } catch (error) { toast(error.message); }
});
modelSelect.addEventListener('change', async () => {
  const model = modelSelect.value;
  const save = () => api('/api/ollama/model', { model });
  try {
    if (labModels) updateModelPlan(save);
    else await save();
    await checkOllama();
  }
  catch (error) { toast(error.message); }
});
$('#ai-action').addEventListener('click', async () => {
  try {
    const status = await api('/api/ollama/status');
    if (!status.available) {
      await api('/api/ollama/auto-setup', { model: modelSelect.value });
      await checkOllama();
      return;
    }
    if (status.selectedInstalled) { toast('Este modelo já está instalado.'); return; }
    await api('/api/ollama/auto-setup', { model: modelSelect.value });
    await checkOllama();
  } catch (error) {
    $('#ai-detail').textContent = error.message;
    toast(error.message);
  }
});

async function refreshFeedbackTotals() {
  const totals = $('#feedback-totals');
  try {
    const {remembered,used,profiles = []} = await api('/api/feedback/stats');
    const list = $('#memory-profiles');
    const names = [...new Set(['Geral','Gameplay','Podcast',...profiles])];
    list.replaceChildren(...names.map(name => {
      const option = document.createElement('option');
      option.value = name;
      return option;
    }));
    totals.textContent = 'Cortes na memória: ' + remembered.toLocaleString('pt-BR') +
      ' · Cortes já usados pelo Ollama: ' + used.toLocaleString('pt-BR');
  } catch {
    totals.textContent = 'Contagem da memória indisponível.';
  }
}

let semanticStatusTimer;
async function refreshSemanticMemory() {
  clearTimeout(semanticStatusTimer);
  const button = $('#prepare-semantic-memory');
  const label = $('#semantic-memory-status');
  try {
    const status = await api('/api/feedback/semantic');
    const progress = status.pull?.phase === 'pulling';
    button.disabled = progress || status.installed;
    button.textContent = progress ? 'Preparando busca semântica…' :
      status.installed ? 'Modelo pronto' : 'Baixar modelo de busca semântica';
    if (progress) {
      label.textContent = (status.pull.percent || 0) + '% · ' + status.pull.message;
      semanticStatusTimer = setTimeout(refreshSemanticMemory,1800);
    } else if (status.installed) {
      label.textContent = 'Qwen3-Embedding disponível. Marque a opção e salve para usar.';
    } else {
      label.textContent = status.pull?.phase === 'error' ? status.pull.message : 'O download é opcional.';
    }
  } catch(error) {
    button.disabled = false;
    label.textContent = error.message;
  }
}
$('#prepare-semantic-memory').onclick = async () => {
  const button = $('#prepare-semantic-memory');
  button.disabled = true;
  try {
    await api('/api/feedback/semantic',{});
    await refreshSemanticMemory();
  } catch(error) {
    button.disabled = false;
    $('#semantic-memory-status').textContent = error.message;
  }
};

function showRankTraining(model) {
  $('#rank-training-status').textContent = model ?
    'Treinado na ' + model.backend.toUpperCase() + ' com ' + model.examples + ' corte(s) em ' +
    model.formats.length + ' formato(s).' : 'Nenhum treino salvo para este perfil.';
}

async function refreshRankTraining() {
  const profile = $('#memory-profile').value;
  try {
    const {model} = await api('/api/feedback/train/status?profile=' + encodeURIComponent(profile));
    if ($('#memory-profile').value === profile && !$('#train-ranker').disabled) showRankTraining(model);
  } catch(error) {
    $('#rank-training-status').textContent = error.message;
  }
}

$('#rank-training-panel').ontoggle = () => {
  if ($('#rank-training-panel').open) refreshRankTraining();
};
$('#memory-profile').addEventListener('change',refreshRankTraining);
$('#train-ranker').onclick = async () => {
  const button = $('#train-ranker');
  const profile = $('#memory-profile').value;
  const mode = $('#rank-training-mode').value;
  button.disabled = true;
  $('#rank-training-status').textContent = 'Preparando exemplos do perfil…';
  try {
    const {snapshot,groups} = await api('/api/feedback/train/start',{profile});
    $('#rank-training-status').textContent = 'Treinando a classificação local…';
    const result = await CortesRankTraining.trainGroups(groups,mode);
    const {model} = await api('/api/feedback/train/save',{profile,snapshot,...result});
    if ($('#memory-profile').value === profile) showRankTraining(model);
  } catch(error) {
    $('#rank-training-status').textContent = error.message;
  } finally {
    button.disabled = false;
    if ($('#memory-profile').value !== profile) refreshRankTraining();
  }
};

function paintGroqCaptionsKey(status) {
  $('#groq-captions-status').textContent = status.configured ? 'Chave da Groq salva.'
    : status.encryptionAvailable ? 'Nenhuma chave salva.' : 'A criptografia segura do Windows está indisponível.';
  $('#save-groq-captions-key').disabled = !status.encryptionAvailable;
  $('#clear-groq-captions-key').disabled = !status.configured;
}

for (const [button,method] of [['save-groq-captions-key','saveGroqCaptionsKey'],['clear-groq-captions-key','clearGroqCaptionsKey']]) {
  $('#' + button).addEventListener('click',async () => {
    const password = $('#groq-captions-key');
    try {
      const status = await window.cortesSecure[method](password.value);
      password.value = '';
      paintGroqCaptionsKey(status);
    } catch (error) {
      $('#groq-captions-status').textContent = error.message;
    }
  });
}
$('#transcription-model').addEventListener('change',event => {
  if (event.target.value === 'groq-large-v3') $('#groq-captions-settings').open = true;
});

async function loadVideoEnhancements() {
  try {
    videoEnhancements = await window.cortesSecure.getVideoEnhancements();
    $('#scene-snap').checked = videoEnhancements.sceneSnap;
    $('#diverse-clips').checked = videoEnhancements.diverse === true;
    $('#learn-from-cuts').checked = videoEnhancements.learnFromCuts === true;
    $('#semantic-memory').checked = videoEnhancements.semanticMemory === true;
    $('#use-trained-ranker').checked = videoEnhancements.useTrainedRanker !== false;
    refreshSemanticMemory();
    $('#memory-profile').value = videoEnhancements.memoryProfile || 'Geral';
    refreshFeedbackTotals();
    $('#whisper-vulkan').checked = videoEnhancements.whisperVulkan === true;
    $('#whisper-vulkan-dir').value = videoEnhancements.vulkanDir || '';
    updateWhisperVulkanStatus();
    $('#trim-pauses').checked = videoEnhancements.trimPauses;
    $('#word-captions').checked = videoEnhancements.wordCaptions;
    $('#recognition-cleanup').checked = videoEnhancements.recognitionCleanup !== false;
    $('#precise-captions').checked = videoEnhancements.preciseCaptions === true;
    $('#precise-scope').value = videoEnhancements.preciseScope || 'selected';
    $('#download-resolution').value = videoEnhancements.downloadResolution || 0;
    $('#transcription-model').value = videoEnhancements.transcriptionModel || 'auto';
    window.cortesSpeech.paint();
    if (videoEnhancements.transcriptionModel === 'large-v3') $('#caption-model').value = 'large-v3';
    if (videoEnhancements.transcriptionModel === 'groq-large-v3') $('#groq-captions-settings').open = true;
    window.cortesSecure.groqCaptionsKeyStatus().then(paintGroqCaptionsKey).catch(error => {
      $('#groq-captions-status').textContent = error.message;
    });
    $('#framing').value = videoEnhancements.framing;
    $('#speaker-reframe').checked = videoEnhancements.speakerReframe === true;
    $('#speaker-engine').value = videoEnhancements.speakerEngine;
    $('#python-path').value = videoEnhancements.pythonPath || '';
    $('#advanced-ai-dir').value = videoEnhancements.advancedAiDir || '';
    $('#auto-python').checked = videoEnhancements.autoPython !== false;
    $('#manual-python').classList.toggle('hidden', $('#auto-python').checked);
    const state = await window.cortesSecure.clipsAiTokenStatus();
    $('#talknet-status').textContent = state.talkNetInstalled ? 'TalkNet local pronto.' : 'TalkNet ainda não instalado.';
    $('#clipsai-status').textContent = state.installed
      ? 'ClipsAI e WhisperX instalados. ' + (state.configured ? 'Token Hugging Face salvo.' : 'Salve o token Hugging Face e aceite acesso ao modelo Pyannote.')
      : 'Instale Python e os recursos avançados na pasta escolhida. O download pode ocupar vários GB.';
  } catch (error) { toast(`Não consegui carregar as opções de vídeo: ${error.message}`); }
}
async function saveVideoEnhancements(){videoEnhancements=await window.cortesSecure.saveVideoEnhancements({learnFromCuts:$('#learn-from-cuts').checked,semanticMemory:$('#semantic-memory').checked,useTrainedRanker:$('#use-trained-ranker').checked,memoryProfile:$('#memory-profile').value,diverse:$('#diverse-clips').checked,whisperVulkan:$('#whisper-vulkan').checked,vulkanDir:$('#whisper-vulkan-dir').value,sceneSnap:false,trimPauses:$('#trim-pauses').checked,wordCaptions:$('#word-captions').checked,recognitionCleanup:$('#recognition-cleanup').checked,preciseCaptions:$('#precise-captions').checked,preciseScope:$('#precise-scope').value,downloadResolution:Number($('#download-resolution').value),transcriptionModel:$('#transcription-model').value,framing:$('#framing').value,speakerReframe:false,speakerEngine:$('#speaker-engine').value,pythonPath:$('#python-path').value,advancedAiDir:$('#advanced-ai-dir').value,autoPython:$('#auto-python').checked});setDraftLearning(videoEnhancements.learnFromCuts === true);updateWhisperVulkanStatus();return videoEnhancements;}
function updateWhisperVulkanStatus() {
  const active = videoEnhancements.whisperVulkan === true;

  $('#whisper-vulkan-status').textContent = active ? 'Usando a placa de vídeo.' : 'Usando o processador.';
}

$('#enable-whisper-vulkan').onclick = async () => {
  const button = $('#enable-whisper-vulkan');
  const status = $('#whisper-vulkan-status');
  button.disabled = true;
  status.textContent = 'Testando uma transcrição na GPU…';
  try {
    videoEnhancements = await window.cortesSecure.enableWhisperVulkan();
    $('#whisper-vulkan').checked = videoEnhancements.whisperVulkan;
    $('#whisper-vulkan-dir').value = videoEnhancements.vulkanDir;
    updateWhisperVulkanStatus();
    status.textContent = 'GPU Vulkan confirmada. A configuração foi salva.';
  } catch (error) {
    status.textContent = error.message || 'Não consegui ativar o Vulkan.';
  } finally {
    button.disabled = false;
  }
};
$('#pick-whisper-vulkan').onclick = async () => {
  try {
    const folder = await window.cortesSecure.chooseStorageFolder($('#whisper-vulkan-dir').value);
    if (folder) { $('#whisper-vulkan-dir').value = folder; videoSave.schedule(); }
  } catch(error) { toast(error.message); }
};
$('#pick-python').addEventListener('click',async()=>{try{const selected=await window.cortesSecure.choosePython();if(selected){$('#python-path').value=selected;videoSave.schedule();}}catch(error){toast(error.message);}});
$('#save-clipsai-token').addEventListener('click',async()=>{try{await window.cortesSecure.saveClipsAiToken($('#clipsai-token').value);$('#clipsai-token').value='';const state=await window.cortesSecure.clipsAiTokenStatus();$('#clipsai-status').textContent=state.installed?'ClipsAI instalado; token salvo criptografado.':'Token salvo criptografado. Dependências ainda não instaladas.';toast('Token Hugging Face salvo com criptografia do Windows.');}catch(error){toast(error.message);}});
$('#clear-clipsai-token').addEventListener('click',async()=>{try{await window.cortesSecure.clearClipsAiToken();$('#clipsai-status').textContent='Token removido deste computador.';toast('Token removido.');}catch(error){toast(error.message);}});
$('#auto-python').addEventListener('change', () => $('#manual-python').classList.toggle('hidden', $('#auto-python').checked));
$('#pick-advanced-ai-dir').addEventListener('click', async () => {
  try {
    const selected = await window.cortesSecure.chooseStorageFolder($('#advanced-ai-dir').value);
    if (selected) { $('#advanced-ai-dir').value = selected; videoSave.schedule(); }
  } catch (error) { toast(`Não consegui selecionar a pasta: ${error.message}`); }
});
async function installVideoTools(engine) {
  const talkNet = engine === 'talknet';
  const button = $(talkNet ? '#install-talknet' : '#install-clipsai');
  const buttons = [$('#install-talknet'), $('#install-clipsai')];
  if (button.disabled) return;
  buttons.forEach(element => element.disabled = true);
  const panel = $('#dependency-progress');
  const bar = $('#dependency-bar');
  const label = $('#dependency-step');
  const status = $(talkNet ? '#talknet-status' : '#clipsai-status');
  panel.hidden = true;
  delete panel.dataset.done;
  let installed = false;
  const automatic = $('#auto-python').checked;
  status.textContent = automatic ? 'Verificando o Python 3.12…' : 'Preparando o ambiente Python…';
  try {
    let python = $('#python-path').value;
    if (!automatic && !python) {
      python = await window.cortesSecure.choosePython();
      if (!python) throw new Error('Selecione python.exe ou marque a instalação automática do Python.');
      $('#python-path').value = python;
    }
    const controls = ['#pick-advanced-ai-dir','#auto-python','#pick-python'].map($);
    controls.forEach(el => el.disabled = true);
    const start = Date.now();
    let active = true;
    let pending = false;
    panel.hidden = false;
    bar.removeAttribute('value');
    label.textContent = 'Etapa 1 de 4 · Python';
    $('#dependency-time').textContent = '00:00';
    button.textContent = 'Instalando…';
    const timer = setInterval(async () => {
      $('#dependency-time').textContent = fmt((Date.now() - start) / 1000);
      if (pending) return;
      pending = true;
      try {
        const state = await window.cortesSecure.clipsAiTokenStatus();
        if (!active || !state.stage) return;
        const names = ['Python', 'pip', 'Pacotes de IA', 'Verificação'];
        label.textContent = 'Etapa ' + state.step + ' de 4 · ' + names[state.step - 1];
        status.textContent = state.stage;
      } catch { /* A próxima atualização tenta novamente. */ }
      finally { pending = false; }
    }, 1000);
    let result;
    try {
      result = await window.cortesSecure.setupClipsAi({
        engine, autoPython: automatic, pythonPath: python, installDir: $('#advanced-ai-dir').value
      });
    } finally {
      active = false;
      clearInterval(timer);
      controls.forEach(el => el.disabled = false);
    }
    installed = true;
    bar.value = 4;
    panel.dataset.done = 'true';
    label.textContent = 'Instalação concluída';
    $('#python-path').value = result.pythonPath;
    if (talkNet) {
      $('#speaker-reframe').checked = true;
      $('#speaker-engine').value = 'talknet';
    }
    await saveVideoEnhancements();
    status.textContent = talkNet ? 'TalkNet local instalado e selecionado.'
      : 'ClipsAI e WhisperX prontos. O reenquadramento do ClipsAI exige acesso ao Pyannote.';
    toast(talkNet ? 'TalkNet instalado.' : 'ClipsAI e WhisperX instalados.');
  } catch (error) {
    if (!installed) panel.hidden = true;
    status.textContent = (installed ? 'Pacotes instalados. Falha ao salvar opções. ' : 'Falha na instalação. ') + error.message;
    toast('Veja os detalhes em Configurações → Avançado.');
  } finally {
    button.textContent = talkNet ? 'Instalar TalkNet' : 'Instalar ou atualizar Stable-ts e ClipsAI';
    buttons.forEach(element => element.disabled = false);
  }
}
$('#install-clipsai').addEventListener('click', () => installVideoTools('clipsai'));
$('#install-talknet').addEventListener('click', () => installVideoTools('talknet'));
function updateGpuLayerVisibility() { $('#gpu-layers-row').classList.toggle('hidden', $('#gpu-mode').value !== 'manual'); }
$('#gpu-mode').addEventListener('change', updateGpuLayerVisibility);
async function loadAiPerformance() {
  try {
    aiPerformance = await window.cortesSecure.getAiPerformance();
    $('#performance-profile').value = ['fast','light'].includes(aiPerformance.profile)?aiPerformance.profile:'custom';
    $('#pilot-device').value=aiPerformance.device??-1;
    $('#pilot-workers').value=aiPerformance.concurrency||1;
    $('#pilot-mem').value=aiPerformance.memoryLimitPercent||92;
    $('#pilot-encoder').value=aiPerformance.encoder||'auto';
    $('#pilot-priority').value=aiPerformance.priority||'normal';
    $('#performance-profile').dispatchEvent(new Event('change'));
    $('#cpu-threads').value = aiPerformance.cpuThreads;
    $('#gpu-mode').value = aiPerformance.gpuMode;
    $('#gpu-layers').value = aiPerformance.gpuLayers || 20;
    $('#context-tokens').value = aiPerformance.contextTokens;
    $('#adaptive-context').checked = aiPerformance.adaptiveContext !== false;
    $('#two-pass-ranking').checked = aiPerformance.twoPassRanking === true;
    updateGpuLayerVisibility();
  } catch (error) { toast(`Não consegui carregar os limites da IA: ${error.message}`); }
}
async function saveAiPerformance() {
  aiPerformance = await window.cortesSecure.saveAiPerformance({device:Number($('#pilot-device').value),concurrency:Number($('#pilot-workers').value),memoryLimitPercent:Number($('#pilot-mem').value),encoder:$('#pilot-encoder').value,priority:$('#pilot-priority').value, profile:$('#performance-profile').value, cpuThreads:Number($('#cpu-threads').value), gpuMode:$('#gpu-mode').value, gpuLayers:Number($('#gpu-layers').value), contextTokens:Number($('#context-tokens').value),adaptiveContext:$('#adaptive-context').checked,twoPassRanking:$('#two-pass-ranking').checked });
}
const settingsSaved = $('#settings-saved'), retrySettings = $('#settings-retry');
function showSettingsState(state, error) {
  settingsSaved.textContent = {saving:'Salvando…',saved:'Salvo',error:'Não foi possível salvar. ' + (error?.message || '')}[state];
  retrySettings.hidden = state !== 'error';
}
const videoSave = window.cortesAutoSave.createAutoSave({save:saveVideoEnhancements,onState:showSettingsState});
const performanceSave = window.cortesAutoSave.createAutoSave({save:saveAiPerformance,onState:showSettingsState});
async function flushSettings() { await videoSave.flush(); await performanceSave.flush(); }
const leaveSettings = () => flushSettings().catch(() => {});
function saveOnChange(selector, queue) {
  for (const field of document.querySelectorAll(selector)) field.addEventListener('change', event => {
    // Carregar os valores salvos também dispara change; só a pessoa grava.
    if (event.isTrusted && field.reportValidity()) queue.schedule();
  });
}
saveOnChange('#learn-from-cuts,#semantic-memory,#use-trained-ranker,#memory-profile,#diverse-clips,#whisper-vulkan,#trim-pauses,#word-captions,#recognition-cleanup,#precise-captions,#precise-scope,#download-resolution,#transcription-model,#framing,#speaker-engine,#auto-python',videoSave);
saveOnChange('#pilot-device,#pilot-workers,#pilot-mem,#pilot-encoder,#pilot-priority,#performance-profile,#cpu-threads,#gpu-mode,#gpu-layers,#context-tokens,#adaptive-context,#two-pass-ranking',performanceSave);
retrySettings.addEventListener('click', leaveSettings);
window.addEventListener('cortes:page-change', leaveSettings);
window.addEventListener('pagehide', leaveSettings);
// O app recusa mudanças durante um processamento; o que ficou pendente é salvo no fim.
window.addEventListener('cortes:job-ended', leaveSettings);
function renderTrashOriginalPreference() {
  for (const option of trashOriginalOptions) {
    option.checked = trashOriginalSaved;
    option.disabled = !trashOriginalReady || savingTrashOriginal;
  }
}
for (const option of trashOriginalOptions) {
  option.addEventListener('change',async () => {
    const enabled = option.checked;
    savingTrashOriginal = true;
    trashOriginalOptions.forEach(input => {input.checked = enabled; input.disabled = true;});
    try {
      trashOriginalSaved = await window.cortesSecure.saveTrashOriginal(enabled);
      toast(enabled ? 'Novos vídeos baixados irão para a Lixeira após a revisão.' : 'Novos vídeos baixados serão mantidos.');
    } catch (error) { toast('Não consegui salvar a opção da Lixeira. ' + error.message); }
    finally {
      savingTrashOriginal = false;
      renderTrashOriginalPreference();
    }
  });
}
async function loadStorageSettings() {
  try {
    const settings = await window.cortesSecure.getStorageSettings();
    $('#ollama-install-dir').value = settings.ollamaInstallDir;
    $('#ai-models-dir').value = settings.aiModelsDir;
    $('#ai-models-dir').dataset.linked = String(settings.modelsFollowInstall);
    $('#videos-dir').value = settings.videosDir;
    trashOriginalSaved = settings.trashOriginal === true;
    trashOriginalReady = true;
    renderTrashOriginalPreference();
  } catch (error) {
    toast(`Não consegui carregar as pastas: ${error.message}`);
  }
}
document.querySelectorAll('[data-pick-folder]').forEach(button => {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.pickFolder);
    try {
      const selected = await window.cortesSecure.chooseStorageFolder(input.value);
      if (!selected) return;
      input.value = selected;
      const models = $('#ai-models-dir');
      if (input === models) models.dataset.linked = 'false';
      if (input.id === 'ollama-install-dir' && models.dataset.linked === 'true') {
        models.value = selected.replace(/[\\/]+$/, '') + '\\modelos';
      }
      await saveStorage();
    } catch (error) { toast(`Não consegui abrir o seletor de pastas: ${error.message}`); }
  });
});
async function saveStorage() {
  const status = $('#storage-status');
  try {
    const saved = await window.cortesSecure.saveStorageSettings({
      ollamaInstallDir: $('#ollama-install-dir').value,
      aiModelsDir: $('#ai-models-dir').value,
      modelsFollowInstall: $('#ai-models-dir').dataset.linked === 'true',
      videosDir: $('#videos-dir').value
    });
    status.textContent = saved.ollamaRestartRequired ? 'Salvo. Reinicie o app para usar a nova pasta de modelos.' : 'Salvo.';
    checkOllama();
  } catch (error) {
    await loadStorageSettings();
    status.textContent = 'A pasta não mudou. ' + (error.message || '');
  }
}

checkTools();
loadAISettings();
loadStorageSettings();
loadAiPerformance();
const videoPreferencesReady = loadVideoEnhancements();
