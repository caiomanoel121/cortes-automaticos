(() => {
  const queuePanel = $('#video-queue');
  let queueLoading = false, queueTimer, queueSnapshot = '';
  const states = {waiting:'Na fila',running:'Processando',ready:'Pronto para revisar',paused:'Pausado',error:'Falha',interrupted:'Interrompido'};
  function makeButton(text,click) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = text;
    button.onclick = click;
    return button;
  }
  function renderQueue(data) {
    $('#queue-start').disabled = data.running;
    $('#queue-pause').disabled = !data.running;
    const signature = JSON.stringify(data);
    if (signature === queueSnapshot) return;
    queueSnapshot = signature;
    $('#queue-list').replaceChildren(...data.items.map(item => {
      const row = document.createElement('li');
      const title = document.createElement('span');
      title.textContent = item.title + ' · ' + (states[item.state] || item.state) + (item.error ? ' · ' + item.error : '') + (item.notice ? ' · ' + item.notice : '');
      row.append(title);
      if (item.projectId && ['ready','paused','interrupted','error'].includes(item.state)) {
        row.append(makeButton(item.state === 'paused' ? 'Continuar processamento' : 'Abrir projeto',async () => {
          try {
            await flushCaptionDrafts();
            await api('/api/projects/open',{id:item.projectId});
            window.cortesLayout.showPage('review',{focus:true});
            startProjectPolling();
          } catch(error) { $('#queue-status').textContent = error.message; }
        }));
      }
      if (item.state !== 'running') row.append(makeButton('Remover da fila',() => queueRequest({action:'remove',id:item.id})));
      return row;
    }));
    refreshStoredProjects();
  }
  async function queueRequest(body) {
    try {
      const data = await api('/api/queue',body);
      renderQueue(data);
      if (body) $('#queue-status').textContent = '';
      return data;
    } catch(error) {
      $('#queue-status').textContent = error.message;
      return null;
    }
  }
  function watchQueue() {
    clearTimeout(queueTimer);
    if (!queuePanel.open || document.hidden) return;
    queueTimer = setTimeout(async () => {
      if (!queueLoading && queuePanel.open) await queueRequest();
      watchQueue();
    },1500);
  }
  queuePanel.ontoggle = () => {
    if (queuePanel.open) queueRequest();
    watchQueue();
  };
  document.addEventListener('visibilitychange',watchQueue);

  async function addToQueue(sources) {
    if (queueLoading || !sources.length) return false;
    queueLoading = true;
    try {
      // Durante um processamento o app recusa salvar; a fila segue com o que já está salvo.
      await flushSettings().catch(() => {});
      const selected = await window.cortesSecure.getVideoEnhancements();
      const state = await window.cortesSecure.clipsAiTokenStatus();
      const options = {
        ...projectOptions(),...window.cortesSimple?.options(),
        duration:Number($('#clip-duration').value) || 45,
        durationMode:$('#clip-duration').value.startsWith('variable-')?$('#clip-duration').value:'fixed',
        count:requestedCutCount(),
        whisperX:$('#whisperx-auto').checked,
        downloadResolution:Number($('#download-resolution').value),
        burnSubtitles:$('#burn-on-export').checked,
        standardCaptions:selected.preciseCaptions && !['groq-large-v3','deepgram-nova-3'].includes(selected.transcriptionModel) && !state.installed,
        useYoutubeSession:$('#use-youtube-session').checked && Boolean(youtubeSessionSource),youtubeSessionSource
      };
      const data = await queueRequest({action:'add',sources,options});
      if (data) $('#queue-status').textContent = 'Vídeos adicionados. A fila usa enquadramento fixo ou tempos comuns se os componentes opcionais estiverem ausentes.';
      return Boolean(data);
    } catch(error) { $('#queue-status').textContent = error.message; return false; }
    finally { queueLoading = false; }
  }
  $('#queue-add-links').onclick = async () => {
    const field = $('#queue-links');
    const links = field.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if (!links.length) { $('#queue-status').textContent = 'Cole pelo menos um link.'; return; }
    if (await addToQueue(links.map(value => ({kind:'url',value})))) field.value = '';
  };
  $('#queue-add-files').onclick = async () => {
    try { await addToQueue((await window.cortesSecure.chooseQueueVideos()).map(value => ({kind:'file',value}))); }
    catch(error) { $('#queue-status').textContent = error.message; }
  };
  $('#queue-start').onclick = async () => {
    try { await flushCaptionDrafts(); await queueRequest({action:'start'}); }
    catch(error) { $('#queue-status').textContent = error.message; }
  };
  $('#queue-pause').onclick = () => queueRequest({action:'pause'});

  const comparing = $('#draft-compare-captions'), cancel = $('#draft-cancel-captions'), apply = $('#draft-apply-captions');
  const aligning = $('#draft-align-captions');
  const comparison = $('#draft-caption-comparison'), progress = $('#draft-compare-captions-status');
  let candidate, activeComparison, progressTimer;
  const selectedDraft = () => draftProject?.clips[draftIndex];
  document.addEventListener('draft-captions-changed',() => {
    if (!candidate) return;
    if (candidate.id !== draftProject?.id || candidate.clipId !== selectedDraft()?.id ||
        candidate.from !== selectedDraft()?.start || candidate.to !== selectedDraft()?.end) {
      candidate = null;
      apply.disabled = true;
      comparison.hidden = true;
      progress.textContent = '';
    }
  });
  comparing.onclick = async () => {
    if (activeComparison || !readDraftBounds()) return;
    const clip = selectedDraft();
    if (!clip || clip.exported) return;
    const selection = {id:draftProject.id,clipId:clip.id,from:clip.start,to:clip.end};
    candidate = null;
    activeComparison = selection;
    comparing.disabled = apply.disabled = true;
    cancel.hidden = false;
    comparison.hidden = true;
    progress.textContent = 'Preparando a comparação…';
    try {
      await flushCaptionDrafts();
      progressTimer = setInterval(async () => {
        try {
          const status = await api('/api/subtitles/status');
          if (activeComparison === selection && status.message) progress.textContent = status.message;
        } catch {}
      },1000);
      const value = await api('/api/projects/compare-captions',{...selection,model:$('#draft-compare-model').value});
      if (selection.id !== draftProject?.id || clip !== selectedDraft() ||
          selection.from !== clip.start || selection.to !== clip.end) return;
      candidate = {...selection,token:value.token};
      const edits = new Map(clip.captionEdits || []);
      $('#draft-compare-current').value = previewCues.map(cue =>
        formatBound(cue.start-clip.start)+'  '+(edits.get(cue.id) ?? cue.original)).join('\n\n');
      $('#draft-compare-new').value = value.text;
      comparison.hidden = false;
      apply.disabled = false;
      progress.textContent = 'Nova versão: ' + value.model + ' · ' + value.seconds.toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' s.';
    } catch(error) { progress.textContent = error.message; }
    finally { clearInterval(progressTimer); activeComparison = null; comparing.disabled = false; cancel.hidden = true; }
  };
  aligning.onclick = async () => {
    if (activeComparison || !readDraftBounds()) return;
    const clip = selectedDraft();
    if (!clip || clip.exported) return;
    const selection = {id:draftProject.id,clipId:clip.id,from:clip.start,to:clip.end};
    activeComparison = selection;
    candidate = null;
    aligning.disabled = comparing.disabled = apply.disabled = true;
    cancel.hidden = false;
    comparison.hidden = true;
    progress.textContent = 'Alinhando os tempos deste corte…';
    try {
      await flushCaptionDrafts();
      await api('/api/projects/align-captions',{...selection,recognize:true});
      cortesStore.forget(clip.id,['captionEdits','captionTimes']);
      if (draftProject?.id !== selection.id || clip !== selectedDraft()) return;
      await refreshDraftCaptions();
      progress.textContent = 'Tempos recalculados com Large-v3.';
    } catch (error) { progress.textContent = error.message; }
    finally {
      activeComparison = null;
      comparing.disabled = false;
      aligning.disabled = !draftProject?.whisperAlignment || Boolean(selectedDraft()?.exported);
      cancel.hidden = true;
    }
  };
  cancel.onclick = async () => {
    if (!activeComparison) return;
    try { await api('/api/projects/cancel-caption-compare',activeComparison); }
    catch(error) { progress.textContent = error.message; }
  };
  apply.onclick = async () => {
    const clip = selectedDraft(), selection = candidate;
    if (!selection || !clip || !readDraftBounds()) return;
    if ((clip.captionEdits?.length || clip.captionTimes?.length) && !window.confirm('Substituir o texto e os tempos ajustados deste corte pela nova transcrição?')) return;
    apply.disabled = true;
    draftCaptionFields.disabled = true;
    try {
      await flushCaptionDrafts();
      await api('/api/projects/apply-caption-model',selection);
      clip.captionEdits = [];
      clip.captionTimes = [];
      cortesStore.forget(clip.id,['captionEdits','captionTimes']);
      candidate = null;
      comparison.hidden = true;
      await refreshDraftCaptions();
      progress.textContent = 'Nova legenda aplicada. Você pode editar antes de exportar.';
    } catch(error) { progress.textContent = error.message; apply.disabled = false; }
    finally { draftCaptionFields.disabled = false; }
  };

  $('#draft-audit-captions').onclick = async () => {
    if (!readDraftBounds()) return;
    $('#caption-audit-results').hidden = false;
    const list = $('#caption-audit-list'), status = $('#caption-audit-status');
    const project = draftProject;
    list.replaceChildren();
    status.textContent = 'Checando as legendas…';
    try {
      await flushCaptionDrafts();
      const clips = project.clips.map(({id,start,end,selected,discardReason}) => ({id,start,end,selected,discardReason}));
      if (!clips.some(clip => clip.selected)) { status.textContent = 'Marque um corte para checar.'; return; }
      const {results} = await api('/api/projects/audit-captions',{id:project.id,clips});
      if (project !== draftProject) return;
      status.textContent = results.length ? results.reduce((sum,item) => sum+item.count,0) + ' pontos para revisar nas legendas.' : 'Nenhum alerta nas legendas pendentes selecionadas.';
      for (const result of results) {
        const intro = document.createElement('li');
        const clip = project.clips.find(item => item.id === result.id);
        intro.textContent = (clip.title || 'Corte') + ' · ' + result.count + ' alertas';
        list.append(intro);
        for (const problem of result.problems) {
          const row = document.createElement('li');
          row.append(makeButton(Number.isFinite(problem.at) ? formatBound(problem.at-clip.start) : 'Abrir',() => {
            draftIndex = project.clips.indexOf(clip);
            draftCaptionPanel.open = true;
            renderDraftCuts();
            loadDraftClip();
            if (Number.isFinite(problem.at)) draftVideo.currentTime = problem.at;
            window.cortesScreen?.select('caption',[],undefined,'caption-words');
            draftCaptionPanel.scrollIntoView({block:'nearest'});
          }));
          const description = document.createElement('span');
          description.textContent = problem.reason + (problem.text ? ' · ' + problem.text : '');
          row.append(description);
          list.append(row);
        }
      }
    } catch(error) { status.textContent = error.message; }
  };

  const reportStatus = $('#project-report-status');
  async function projectReport(download) {
    try {
      const {text} = await api('/api/projects/diagnostic',{});
      if (!download) await navigator.clipboard.writeText(text);
      else {
        const url = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'diagnostico-cortes.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url),1000);
      }
      reportStatus.textContent = download ? 'Relatório baixado.' : 'Relatório copiado.';
    } catch(error) { reportStatus.textContent = error.message; }
  }
  $('#copy-project-report').onclick = () => projectReport(false);
  $('#save-project-report').onclick = () => projectReport(true);

  const keyStatus = $('#deepgram-captions-status');
  async function updateDeepgram(action) {
    const input = $('#deepgram-captions-key');
    try {
      const status = await window.cortesSecure.deepgramCaptionsKey(action,action === 'save' ? input.value : undefined);
      if (action !== 'status') input.value = '';
      keyStatus.textContent = status.configured ? 'Chave da Deepgram salva.' : 'Nenhuma chave salva.';
      $('#save-deepgram-captions-key').disabled = !status.encryptionAvailable;
      $('#clear-deepgram-captions-key').disabled = !status.configured;
    } catch(error) { keyStatus.textContent = error.message; }
  }
  $('#deepgram-captions-settings').ontoggle = () => {if ($('#deepgram-captions-settings').open) updateDeepgram('status');};
  $('#save-deepgram-captions-key').onclick = () => updateDeepgram('save');
  $('#clear-deepgram-captions-key').onclick = () => updateDeepgram('clear');
  $('#transcription-model').addEventListener('change',event => {
    if (event.target.value === 'deepgram-nova-3') $('#deepgram-captions-settings').open = true;
  });
})();
