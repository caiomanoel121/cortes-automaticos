const draftReview = $('#draft-review');
const draftVideo = $('#draft-video');
const draftPreviewMode = $('#draft-preview-mode');
let draftProject;
let draftIndex = 0;
let draftSubmitting = false;
let draftEnd = null;
let draftPiece = null;

const draftOpening = clip => cortesTime.openingRanges(clip) ? clip.teaser : null;
const draftKept = clip => window.studio5?.ranges(clip) ?? null;
const draftPieces = clip => cortesTime.played(clip,draftKept(clip));
// Duração final, já com trechos, pausas e velocidade.
const draftLength = clip => cortesTime.duration(clip,draftKept(clip))/(clip.effects?.speed || 1);

function resetDraftRange() { draftEnd = null; draftPiece = null; }

function startDraftPlayback(clip) { playDraftPiece(clip,0); }

function playDraftPiece(clip,index,time) {
  const range = draftPieces(clip)[index];
  if (!range) return;
  draftPiece = index;
  draftEnd = range.end;
  seekDraftTime(time ?? range.start,true);
}

// Posição no vídeo final, antes da velocidade. Um trecho repetido tem mais de uma.
function draftOutput(clip = draftProject?.clips[draftIndex],time = draftTime()) {
  if (!clip) return 0;
  const range = draftEnd !== null && draftPiece !== null ? draftPieces(clip)[draftPiece] : null;
  if (range && time >= range.start-.05 && time <= range.end+.05) return range.outputStart+Math.max(0,Math.min(range.end,time)-range.start);
  const kept = draftKept(clip), found = cortesTime.toOutput(clip,time,kept)[0];
  if (found !== undefined) return found;
  if (time >= clip.end) return cortesTime.duration(clip,kept);
  return cortesTime.locate(clip,time,kept).range?.outputStart ?? 0;
}

function seekDraftOutput(output) {
  const clip = draftProject?.clips[draftIndex];
  if (!clip) return;
  const list = draftPieces(clip);
  let index = list.findIndex(r => output < r.outputStart+r.end-r.start-1e-6);
  if (index < 0) index = list.length-1;
  const range = list[index];
  playDraftPiece(clip,index,Math.min(range.end,range.start+Math.max(0,output-range.outputStart)));
}
let draftMediaStart = 0;
let draftFrame = null;
let speechRequest = 0;
let draftCaptionRequest = 0;
let previewCues = [];
const draftCaptionPanel = $('#draft-caption-panel');
const draftCaptionFields = $('#draft-caption-fields');
const draftCaptionBurn = $('#draft-caption-burn');
const draftWhisperX = $('#draft-whisperx');
const draftAddCount = $('#draft-add-count');
const draftCaptionLearn = $('#draft-caption-learn');
const draftCaptionAutoLearn = $('#draft-caption-auto-learn');
let pendingSubtitleLearningPreference;
let draftCaptionLearning = false;
const draftTaughtEdits = new WeakMap();
const pendingCaptionDrafts = new Map();
let captionSaveTimer, captionSaving;

function draftMediaBounds(clip = draftProject?.clips[draftIndex]) {
  return draftProject?.hasFullVideo === false
    ? {start:clip?.sourceOffset ?? clip?.start ?? 0,end:clip?.sourceEnd ?? clip?.end ?? 0}
    : {start:0,end:draftProject?.duration ?? 0};
}

function draftTime() { return draftMediaStart + draftVideo.currentTime; }

function seekDraftTime(time,playingRange = false) {
  if (!playingRange && draftPiece !== null) {
    resetDraftRange();
    const clip = draftProject.clips[draftIndex];
    if (!draftVideo.paused && draftPreviewMode.value === 'clip') {
      const found = cortesTime.locate(clip,time,draftKept(clip));
      draftPiece = found.index;
      draftEnd = found.range.end;
      time = found.time;
    }
  }
  if (!draftVideo.readyState) return;
  const {start,end} = draftMediaBounds();
  const availableEnd = Number.isFinite(draftVideo.duration) ? Math.min(end,start+draftVideo.duration) : end;
  draftVideo.currentTime = Math.max(0,Math.min(availableEnd,time)-start);
}

function queueCaptionDraft(clip) {
  noteEdit('caption');
  pendingCaptionDrafts.set(draftProject.id + ':' + clip.id,{
    id:draftProject.id,clipId:clip.id,captionEdits:clip.captionEdits || [],captionTimes:clip.captionTimes,
    captionStyle:clip.captionStyle,burnCaptions:clip.burnCaptions
  });
  clearTimeout(captionSaveTimer);
  captionSaveTimer = setTimeout(() => flushCaptionDrafts().catch(error => {
    $('#draft-caption-status').textContent = 'Rascunho pendente. ' + error.message;
  }),400);
}

async function flushCaptionDrafts() {
  clearTimeout(captionSaveTimer);
  if (captionSaving) return captionSaving;
  captionSaving = (async () => {
    while (pendingCaptionDrafts.size) {
      const [key,change] = pendingCaptionDrafts.entries().next().value;
      await api('/api/projects/caption-draft',change);
      if (pendingCaptionDrafts.get(key) === change) pendingCaptionDrafts.delete(key);
    }
  })().finally(() => { captionSaving = null; });
  return captionSaving;
}

window.addEventListener('beforeunload', event => {
  if (!pendingCaptionDrafts.size && !captionSaving) return;
  event.returnValue = false;
  flushCaptionDrafts().then(() => toast('Rascunho de legenda salvo.')).catch(error => toast(error.message));
});

function startProjectPolling() {
  stopPolling();
  jobPollActive = true;
  pollJobStatus();
}

let storedProjectsPage = 1;
let storedProjectsRequest = 0;

$('#stored-project-newer').onclick = () => refreshStoredProjects(storedProjectsPage - 1);
$('#stored-project-older').onclick = () => refreshStoredProjects(storedProjectsPage + 1);
window.addEventListener('cortes:page-change',event => {
  if (event.detail.page === 'review') refreshStoredProjects();
});

async function refreshStoredProjects(page = storedProjectsPage) {
  storedProjectsPage = page;
  const request = ++storedProjectsRequest;
  try {
    const {projects,page:currentPage,hasOlder} = await api('/api/projects/list?page=' + page);
    if (request !== storedProjectsRequest) return;
    storedProjectsPage = currentPage;
    const list = $('#stored-project-list');
    list.replaceChildren();
    const hasOtherPage = currentPage > 1 || hasOlder;
    const hasProjects = Boolean(projects.length || hasOtherPage);
    $('#stored-projects').classList.toggle('hidden',!hasProjects);
    $('#stored-project-pages').hidden = !hasOtherPage;
    $('#stored-project-newer').disabled = currentPage <= 1;
    $('#stored-project-older').disabled = !hasOlder;
    window.cortesLayout.setProjectsAvailable(hasProjects);
    for (const project of projects) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = {done:'Ver cortes',review:'Continuar revisão',paused:'Continuar processamento',resume:'Retomar processamento'}[project.state] + ' · ' + project.title;
      const date = document.createElement('small');
      date.textContent = new Date(project.updatedAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
      button.append(date);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-button';
      remove.textContent = 'Apagar';
      remove.setAttribute('aria-label','Apagar processamento de ' + project.title);
      remove.onclick = async () => {
        let deleteFiles = false;
        const skipKey = 'cortes.skipDeleteConfirm';
        const filesKey = 'cortes.skipDeleteFiles';
        if (localStorage.getItem(skipKey) === '1') {
          deleteFiles = localStorage.getItem(filesKey) === '1';
        } else {
          const choice = await new Promise(resolve => {
            const dialog = document.createElement('dialog');
            dialog.className = 'card';
            dialog.style.cssText = 'max-width:460px;width:90%;padding:24px;border-radius:16px;border:1px solid var(--line,#333);background:var(--card,#181a20);color:var(--ink,#f3f4f6);';
            const title = document.createElement('h3');
            title.style.margin = '0 0 8px';
            title.textContent = 'Apagar processamento?';
            const desc = document.createElement('p');
            desc.style.cssText = 'margin:0 0 16px;opacity:.85;font-size:14px;';
            desc.textContent = 'O histórico, a transcrição e os rascunhos de “' + project.title + '” serão excluídos.';
            const mkCheck = (text, checked = false) => {
              const label = document.createElement('label');
              label.style.cssText = 'display:flex;align-items:flex-start;gap:10px;margin:10px 0;font-size:14px;cursor:pointer;';
              const input = document.createElement('input');
              input.type = 'checkbox';
              input.checked = checked;
              input.style.cssText = 'margin-top:3px;width:16px;height:16px;flex:0 0 auto;';
              label.append(input, Object.assign(document.createElement('span'), {textContent: text}));
              return {label, input};
            };
            const filesOpt = mkCheck('Excluir também os arquivos gerados (vídeo baixado, cortes exportados, legendas e capas)');
            const skipOpt = mkCheck('Não exibir esta caixa de diálogo novamente');
            const actions = document.createElement('div');
            actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;margin-top:20px;';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'secondary';
            cancelBtn.textContent = 'Cancelar';
            const confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'primary';
            confirmBtn.textContent = 'Apagar';
            const closeWith = val => { dialog.close(); dialog.remove(); resolve(val); };
            cancelBtn.onclick = () => closeWith(null);
            confirmBtn.onclick = () => closeWith({deleteFiles: filesOpt.input.checked, skip: skipOpt.input.checked});
            dialog.oncancel = e => { e.preventDefault(); closeWith(null); };
            actions.append(cancelBtn, confirmBtn);
            dialog.append(title, desc, filesOpt.label, skipOpt.label, actions);
            document.body.append(dialog);
            dialog.showModal();
          });
          if (!choice) return;
          deleteFiles = choice.deleteFiles;
          if (choice.skip) {
            localStorage.setItem(skipKey, '1');
            localStorage.setItem(filesKey, deleteFiles ? '1' : '0');
          }
        }
        button.disabled = remove.disabled = true;
        try {
          const {closed} = await api('/api/projects/delete',{id:project.id,deleteFiles});
          for (const [key,change] of pendingCaptionDrafts) {
            if (change.id === project.id) pendingCaptionDrafts.delete(key);
          }
          if (closed) {
            draftProject = null;
            resetDraftRange();
            previewCues = [];
            draftVideo.pause();
            window.trackStudio?.release();
            draftVideo.removeAttribute('src');
            draftVideo.load();
            $('#draft-review').classList.add('hidden');
            releaseSourcePreview();
            showIdle();
            renderDiagnostics(null,false);
            errorBox.classList.add('hidden');
          }
          await refreshStoredProjects();
          if (!$('#review-title').closest('[hidden]')) $('#review-title').focus({preventScroll:true});
          toast('Processamento apagado.');
        } catch(error) { toast(error.message); }
        finally { button.disabled = remove.disabled = false; }
      };
      button.onclick = async () => {
        button.disabled = true;
        try {
          releaseSourcePreview();
          draftVideo.pause();
          await flushEditorSave();
          await flushCaptionDrafts();
          await api('/api/projects/open',{id:project.id,migrate:true});
          window.cortesLayout.showPage('review',{focus:true});
          startProjectPolling();
        } catch(error) { toast(error.message); }
        finally { button.disabled = false; }
      };
      const row = document.createElement('div');
      row.className = 'stored-project-row';
      row.append(button);
      if (project.state === 'review' || project.state === 'done') {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'secondary';
        edit.textContent = 'Voltar ao editor';
        edit.onclick = async () => {
          button.disabled = edit.disabled = remove.disabled = true;
          try {
            await openInternalEditor(project.id);

          } catch (error) { toast(error.message); }
          finally { button.disabled = edit.disabled = remove.disabled = false; }
        };
        row.append(edit);
      }
      row.append(remove);
      list.append(row);
    }
  } catch(error) {
    if (request === storedProjectsRequest) toast(error.message);
  }
}

function showDraftReview(project) {
  stopPolling();
  releaseSourcePreview();
  reviewResult = null;
  const sameProject = draftProject?.id === project.id;
  const previousId = sameProject ? draftProject.clips[draftIndex]?.id : null;
  const hadComparison = sameProject && draftProject.comparison;
  draftProject = project;
  cortesStore.open(project);
  syncHistory();
  window.pilotUI?.review(project);
  draftWhisperX.checked = Boolean(project.whisperX);
  draftWhisperX.disabled = !project.whisperAlignment;
  $('#draft-whisperx-status').textContent = project.whisperAlignment ? 'Aplica aos cortes sem legenda já revisada.' :
    'Instale o WhisperX em Configurações → Avançado.';
  draftAddCount.disabled = !project.canGenerateMore;
  $('#draft-add-cut').disabled = !project.canGenerateMore;
  if (!pendingSubtitleLearningPreference) draftCaptionAutoLearn.checked = project.learnFromSubtitleExports === true;
  if (!sameProject) {
    $('#draft-montage').checked=!!project.globalTracks?.length;
    document.body.classList.remove('pro050');
    draftReview.dataset.mode = 'quick';
    draftCaptionPanel.open = false;
    draftPreviewMode.value = 'clip';
    $('#draft-play').textContent = 'Assistir trecho';
  }
  const addedClip = project.clips.findIndex(clip => clip.id === project.addedClipId);
  const sameClip = addedClip >= 0 ? addedClip : project.clips.findIndex(clip => clip.id === previousId);
  draftIndex = sameClip >= 0 ? sameClip : Math.max(0,project.clips.findIndex(clip => !clip.exported));
  for (const id of ['#progress-panel','#results']) $(id).classList.add('hidden');
  draftReview.classList.remove('hidden');
  errorBox.classList.add('hidden');
  setProjectStatusVisible(true);
  generate.disabled = chooseVideoFile.disabled = clearVideoFile.disabled = false;
  generate.style.opacity = '1';
  updateYoutubeSessionControls();
  statusTitle.textContent = 'Revisar antes de exportar';
  setDraftLearning(project.learning);
  if (!hadComparison) $('#draft-comparison-controls').open = Boolean(project.comparison);
  draftPreviewMode.querySelector('[value="full"]').textContent = project.hasFullVideo === false ? 'Trecho com contexto' : 'Vídeo completo';
  $('#draft-message').textContent = project.notice || '';
  loadDraftClip();
  if (!sameProject && !draftReview.closest('[data-page-panel]').hidden) $('#draft-title').focus({preventScroll:true});
  if (addedClip >= 0) $('#draft-cuts [aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  refreshStoredProjects();
  refreshFeedbackTotals();
}

function renderDraftComparison() {
  const comparison = draftProject.comparison;
  const canCompare = draftProject.canCompare && draftProject.learning;
  $('#draft-comparison-controls').classList.toggle('hidden',!comparison && !canCompare);
  $('#draft-compare').classList.toggle('hidden',!canCompare || Boolean(comparison));
  $('#draft-comparison-groups').classList.toggle('hidden',!comparison);
  if (!comparison) return;
  const view = $('#draft-comparison-view');
  view.value = comparison.active;
  view.disabled = !draftProject.canCompare;
  $('#draft-rate').disabled = !draftProject.canCompare || comparison.active === 'original';
  const scores = [['off','Sem aprendizado'],['on','Com aprendizado']].map(([key,label]) => {
    const rating = comparison.ratings[key];
    return label + (rating ? ' · ' + rating.approved + ' aprovados, ' + rating.discarded +
      ' descartados, ' + rating.adjusted + ' ajustados' : ' · Avaliação pendente');
  });
  $('#draft-comparison-scores').textContent = scores.join('\n');
}

function enterEditMode(){
  if(!draftProject || draftSubmitting || !readDraftBounds())return;
  window.cortesMode(true);
  refreshDraftSpeech();
  window.cortesEditor?.updateTimeline();
}
$('#draft-edit').onclick=enterEditMode;
$('#draft-review .editor-library-body').append($('#draft-caption-panel'));

const cortesStore = window.cortesStore = window.cortesStoreFactory.createStore({
  async save(payload) {
    if (jobPollActive) return;
    await flushCaptionDrafts();
    if (jobPollActive) return;
    await api('/api/projects/save',{...payload,whisperX:draftWhisperX.checked});
    if (payload.id === draftProject?.id) $('#draft-save').title = 'Último salvamento automático às '+new Date().toLocaleTimeString();
  },
  structural:(action,fields) => api('/api/projects/'+action,{...window.cortesStoreFactory.payload(draftProject),
    whisperX:draftWhisperX.checked,...fields})
});
const editorReady = () => draftProject && !draftSubmitting && !draftReview.classList.contains('hidden') && !jobPollActive;
let pointerHeld = false;
// Compara o projeto com o último passo: só grava e entra no desfazer o que mudou.
function noteEdit(group){
  if(editorReady() && !pointerHeld)cortesStore.commit(undefined,{group});
}
function queueEditorSave(group){
  if(!editorReady())return;
  noteEdit(typeof group==='string' ? group : undefined);
  cortesStore.queue();
}
const flushEditorSave = () => { noteEdit(); return cortesStore.flush(); };
async function stepEditor(redo){
  if(!editorReady() || cortesStore.busy)return;
  try{ await (redo ? cortesStore.redo() : cortesStore.undo()); }
  catch(error){ $('#draft-message').textContent=error.message; }
  syncHistory();
}
function syncHistory(){
  for(const [id,ready,label,verb] of [['#editor-undo',cortesStore.canUndo,cortesStore.undoLabel,'Desfazer'],
    ['#editor-redo',cortesStore.canRedo,cortesStore.redoLabel,'Refazer']]){
    $(id).disabled=!ready || draftSubmitting;
    $(id).title=verb+(label && label!=='Editar' ? ': '+label.toLowerCase() : '');
  }
}
cortesStore.subscribe((type,detail) => {
  if(type==='error')$('#draft-message').textContent='Não foi possível salvar a revisão. Suas mudanças continuam na tela e o app vai tentar de novo. '+detail.message;
  if(type==='restore'){
    const time=draftTime(), current=draftProject.clips[draftIndex]?.id;
    if(detail.replaced)draftProject=cortesStore.project;
    const index=draftProject.clips.findIndex(clip => clip.id===(detail.clipId ?? current));
    draftIndex=Math.max(0,index>=0 ? index : Math.min(draftIndex,draftProject.clips.length-1));
    loadDraftClip();
    renderDraftCuts();
    if(draftProject.clips[draftIndex].id===current)seekDraftTime(time);
  }
  syncHistory();
});
$('#editor-undo').onclick=()=>stepEditor(false);
$('#editor-redo').onclick=()=>stepEditor(true);
draftReview.addEventListener('change',()=>queueEditorSave());
draftReview.addEventListener('click',()=>noteEdit());
draftReview.addEventListener('pointerdown',()=>{pointerHeld=true;},true);
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,()=>{
  if(!pointerHeld)return;
  // Um arraste inteiro vira um passo, depois que os controles terminam de reagir.
  setTimeout(()=>{pointerHeld=false;noteEdit();},0);
},true);
draftReview.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase();
  if(!(event.ctrlKey||event.metaKey) || event.altKey || !['z','y'].includes(key) ||
    event.target.closest('textarea,input:not([type="range"]):not([type="checkbox"]),select,[contenteditable]'))return;
  event.preventDefault();
  stepEditor(event.shiftKey || key==='y');
});
window.addEventListener('beforeunload',event=>{
  if(!cortesStore.pending)return;
  event.returnValue=false;
  flushEditorSave().catch(error=>toast(error.message));
});

function drawAssembly(){
  const line=$('#assembly-strip');
  const clips=draftProject.clips;
  line.hidden=clips.length<2;
  if(line.hidden)return;
  const buttons=clips.map((clip,i)=>{
    const button=document.createElement('button');
    const duration=draftLength(clip);
    button.type='button';
    button.style.flexGrow=String(duration);
    button.setAttribute('aria-pressed',String(i===draftIndex));
    button.title=(clip.title||'Corte')+' · '+formatBound(duration)+(clip.selected?'':' · Fora da montagem');
    button.textContent=(clip.selected?'':'○ ')+(i+1)+' · '+formatBound(duration);
    button.className=clip.selected?'included':'excluded';
    button.onclick=()=>$('#draft-cuts').querySelectorAll('.clip-card-open')[i]?.click();
    return button;
  });
  line.replaceChildren(...buttons);
}
function updateDraftSelection() {
  drawAssembly();
  window.cortesEditor?.updateCount(draftProject);
  const pending=draftProject.clips.filter(c=>c.selected&&!c.exported).length;
  $('#draft-export').textContent=pending===1?'Exportar 1 corte':'Exportar seleção ('+pending+')';
  $('#draft-solo').disabled=draftSubmitting || !!draftProject.clips[draftIndex]?.exported;
  const allow=pending>1 || !!draftProject.globalTracks?.length;
  $('#draft-montage').disabled=!allow;
  $('#montage-option').hidden=!allow;
  $('#draft-export').disabled = draftSubmitting || !draftProject.clips.some(clip => clip.selected && !clip.exported);
}

function renderDraftCuts() {
  const list = $('#draft-cuts');
  window.cortesEditor?.resetGallery();
  list.replaceChildren();
  for (const [index,clip] of draftProject.clips.entries()) {
    const row = document.createElement('div');
    const include = document.createElement('input');
    include.type = 'checkbox';
    include.checked = clip.selected;
    include.disabled = clip.exported;
    include.setAttribute('aria-label','Exportar corte ' + (index+1));
    include.onchange = () => {
      clip.selected = include.checked;
      reason.hidden = include.checked || !draftProject.learning;
      updateDraftSelection();
    };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary clip-card-open';
    button.setAttribute('aria-pressed',String(index === draftIndex));
    button.textContent = (clip.exported ? 'Exportado · ' : Object.keys(clip.warnings||{}).length ? '⚠ ' : '') + (clip.title || 'Corte ' + (index+1));
    button.onclick = () => {
      if (draftSubmitting || index === draftIndex || !readDraftBounds()) return;
      list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed','true');
      window.studio5?.stop();
      draftIndex = index;
      loadDraftClip();
    };
    button.ondblclick = () => {
      if (index === draftIndex) enterEditMode();
    };
    const reason = document.createElement('select');
    reason.setAttribute('aria-label','Motivo do descarte para o corte ' + (index+1));
    reason.className = 'draft-discard-reason';
    reason.hidden = clip.selected || clip.exported || !draftProject.learning;
    for (const [value,label] of [['','Motivo do descarte (opcional)'],...Object.entries(draftProject.discardReasons)]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      reason.append(option);
    }
    reason.value = clip.discardReason || '';
    reason.onchange = () => { clip.discardReason = reason.value || undefined; };
    row.className = 'clip-card';
    const thumb = document.createElement('canvas');
    const horizontal = window.cortesComposition.clipFormat(clip,draftProject.horizontal) === 'horizontal';
    thumb.width = horizontal ? 320 : 180;
    thumb.height = horizontal ? 180 : 320;
    thumb.setAttribute('aria-hidden','true');
    const title = document.createElement('strong');
    title.textContent = button.textContent;
    button.title = title.textContent;
    button.setAttribute('aria-label','Ver prévia de ' + title.textContent);
    const time = document.createElement('small');
    time.dataset.clipTime = index;
    time.textContent = draftCardDetail(clip);
    const card = document.createElement('span');
    card.className = 'clip-card-content';
    const picture = document.createElement('span');
    picture.className = 'clip-card-picture';
    picture.append(thumb);
    card.append(picture,title,time);
    button.replaceChildren(card);
    window.cortesEditor?.thumbnail(thumb,draftProject,clip,index === draftIndex);
    const includeRow = document.createElement('label');
    includeRow.className = 'clip-include';
    includeRow.append(include,'Incluir');
    row.append(button,includeRow,reason);
    list.append(row);
  }
  updateDraftSelection();
}

function loadDraftClip() {
  const clip = draftProject.clips[draftIndex];
  resetDraftRange();
  draftVideo.pause();
  $('#draft-preview-title').textContent = clip.title || 'Corte ' + (draftIndex+1);
  const rename = $('#quick-clip-name');
  rename.value = clip.title || '';
  rename.disabled = Boolean(clip.exported);
  rename.onchange = () => {
    const title = rename.value.trim().replace(/\s+/g,' ');
    if (!title || draftSubmitting || clip.exported) { rename.value=clip.title || ''; return; }
    clip.title=title;
    clip.titleEdited=true;
    $('#clip-publish-title').value=title;
    renderDraftCuts();
  };
  const media = draftMediaBounds(clip);
  draftMediaStart = media.start;
  const hasFullVideo = draftProject.hasFullVideo !== false;
  const src = '/api/review/original?id='+encodeURIComponent(draftProject.id)+
    (hasFullVideo ? '' : '&clip='+encodeURIComponent(clip.id));
  if (clip.previewAvailable === false) {
    window.trackStudio?.release();
    draftVideo.removeAttribute('src');
    draftVideo.load();
  } else if (draftVideo.getAttribute('src') !== src) draftVideo.src = src;
  else seekDraftTime(clip.start);
  $('#draft-waveform').classList.add('hidden');
  for (const field of ['start','end']) {
    const input = $('#draft-' + field);
    const slider = $('#draft-' + field + '-range');
    input.value = formatBound(clip[field]);
    slider.min = String(media.start);
    slider.max = String(media.end);
    slider.value = String(clip[field]);
    input.disabled = slider.disabled = clip.exported;
  }
  renderDraftDuration(clip);
  updateDraftSelection();
  window.cortesEditor?.load(draftProject,clip);
  window.studio5?.refresh();
  window.trackStudio?.refresh();
  window.captionStudio?.refresh();
  $('#draft-align-captions').disabled = clip.exported || !draftProject.whisperAlignment;
  if (draftReview.dataset.mode === 'edit') refreshDraftSpeech();
  refreshDraftCaptions();
}

function draftCardDetail(clip) {
  const format = window.cortesComposition.clipFormat(clip,draftProject.horizontal);
  return formatBound(draftLength(clip)) + ' · ' + (clip.square?'1:1':format === 'horizontal' ? '16:9' : '9:16');
}

let displayedOpening;
function updateDraftOpening(clip) {
  const hook = draftOpening(clip);
  displayedOpening = hook;
  const note = hook ? 'O trecho em +' + (hook.start-clip.start).toFixed(1) + ' s abre o corte e aparece uma única vez.' : '';
  if (draftPreviewMode.value === 'clip') $('#draft-play').textContent = hook ? 'Assistir com gancho' : 'Assistir trecho';
  let alerts = document.getElementById('draft-quality-alerts');
  if(!alerts){
    alerts=document.createElement('p');
    alerts.id='draft-quality-alerts';
    $('#draft-preview-title').after(alerts);
  }
  alerts.textContent=[...[clip.adjustment,clip.estimate,note].filter(Boolean),...Object.values(clip.warnings||{}),...(clip.frameUnchecked?['Enquadramento não verificado']:[])].join(' · ');
  alerts.hidden=!alerts.textContent;
}

function renderDraftDuration(clip) {
  syncTrim(clip);
  updateDraftOpening(clip);
  const duration = formatBound(draftLength(clip));
  $('#draft-duration').textContent = 'Duração do corte · ' + duration;
  const time = $('#draft-cuts [data-clip-time="' + draftIndex + '"]');
  if (time) time.textContent = draftCardDetail(clip);
  window.cortesEditor?.updateTimeline();
  const media = draftMediaBounds(clip);
  $('#draft-extend-start').disabled = clip.exported || clip.start <= media.start;
  $('#draft-extend-end').disabled = clip.exported || clip.end >= media.end;
}

function suggestTrim(clip,media,action,cues=[]) {
  if(action==='speech'){
    const valid=cues.filter(c=>c.end>clip.start && c.start<clip.end && c.end>c.start);
    if(!valid.length)return null;
    const start=Math.max(clip.start,valid.reduce((a,c)=>Math.min(a,c.start),Infinity)-.15);
    const end=Math.min(clip.end,valid.reduce((a,c)=>Math.max(a,c.end),0)+.15);
    return end-start>=1?{start,end}:null;
  }
  const shift=Math.max(media.start-clip.start,Math.min(action,media.end-clip.end));
  return {start:clip.start+shift,end:clip.end+shift};
}
function syncTrim(clip){
  const media=draftMediaBounds(clip);
  $('#trim-left').disabled=clip.exported || clip.start<=media.start;
  $('#trim-right').disabled=clip.exported || clip.end>=media.end;
  $('#trim-speech').disabled=!!clip.exported;
}
function applyTrim(action){
  const clip=draftProject?.clips[draftIndex];
  if(!clip || clip.exported || draftSubmitting || !readDraftBounds())return;
  const target=suggestTrim(clip,draftMediaBounds(clip),action,previewCues);
  if(!target){$('#draft-message').textContent='Sem fala suficiente para ajustar. Confira as legendas.';return;}
  setDraftBoundsFromTimeline(target.start,target.end);
  seekDraftTime(clip.start);
}
for(const [key,action] of Object.entries({left:-1,right:1,speech:'speech'})){
  $('#trim-'+key).onclick=()=>applyTrim(action);
}
function readDraftBounds(exact) {
  const clip = draftProject.clips[draftIndex];
  if (clip.exported) return true;
  const [start,end] = ['start','end'].map(field => {
    if(exact && typeof exact[field]==='number')return exact[field];
    const value = $('#draft-' + field).value;
    return value === formatBound(clip[field]) ? clip[field] : parseBound(value);
  });
  const media = draftMediaBounds(clip);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < media.start || end-start < 1 || end > media.end + 0.001) {
    $('#draft-message').textContent = 'Use tempos dentro do trecho de vídeo disponível e deixe pelo menos um segundo entre início e fim.';
    return false;
  }
  const changed = clip.start !== start || clip.end !== end;
  Object.assign(clip,{start,end},changed ? {manualBounds:true} : {});
  if (changed) {
    draftVideo.pause();
    resetDraftRange();
    renderDraftDuration(clip);
    drawAssembly();
    window.trackStudio?.refresh();
    window.studio5?.schedule();
    queueEditorSave();
    refreshDraftCaptions();
  }
  $('#draft-message').textContent = '';
  return true;
}

function setDraftBoundsFromTimeline(start,end) {
  const clip=draftProject?.clips[draftIndex];
  if(!clip || clip.exported || draftSubmitting)return;
  const media=draftMediaBounds(clip);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<media.start||end>media.end+.001||end-start<1){
    $('#draft-message').textContent='Deixe pelo menos um segundo dentro da mídia disponível.';
    return;
  }
  for (const [key,value] of [['start',start],['end',end]]) {
    $('#draft-' + key).value = formatBound(value);
    $('#draft-' + key + '-range').value = String(value);
  }
  if (readDraftBounds({start,end})) refreshDraftSpeech();
}

async function refreshDraftSpeech() {
  const request = ++speechRequest;
  const clip = draftProject.clips[draftIndex];
  const status = $('#draft-speech');
  status.textContent = 'Carregando…';
  try {
    const data = await api('/api/projects/speech',{id:draftProject.id,from:clip.start,to:clip.end});
    if (request === speechRequest) status.textContent = data.text || 'Nenhuma fala reconhecida neste trecho.';
  } catch(error) { if (request === speechRequest) status.textContent = error.message; }
}

function updateDraftCaptionPreview() {
  const at = draftTime();
  const clip = draftProject?.clips[draftIndex];
  if (clip && displayedOpening !== draftOpening(clip)) {
    updateDraftOpening(clip);
    if (draftPiece !== null) resetDraftRange();
  }
  const active = previewCues.filter(cue => cue.start <= at && at < cue.end)
    .map(cue => ({...cue,text:clip?.captionEdits?.find(([id]) => id === cue.id)?.[1] ?? cue.original}))
    .filter(cue => cue.text);
  window.cortesEditor?.previewCaption(active.map(cue => cue.text).join('\n'),active[0],at);
  window.captionStudio?.paint?.();
}

function pendingDraftCaptionEdits(clip) {
  const taught = draftTaughtEdits.get(clip);
  const originals = new Map(previewCues.map(cue => [cue.id,cue.original]));
  return (clip?.captionEdits || []).filter(([id,text]) =>
    originals.has(id) && text && text !== originals.get(id) && taught?.get(id) !== text);
}

function updateDraftCaptionLearning() {
  const clip = draftProject?.clips[draftIndex];
  draftCaptionLearn.disabled = draftCaptionLearning || !pendingDraftCaptionEdits(clip).length;
}

async function refreshDraftCaptions() {
  const request = ++draftCaptionRequest;
  document.dispatchEvent(new Event('draft-captions-changed'));
  const project = draftProject;
  const clip = project?.clips[draftIndex];
  const list = $('#draft-caption-list');
  const status = $('#draft-caption-status');
  previewCues = [];
  updateDraftCaptionPreview();
  list.replaceChildren();
  draftCaptionBurn.checked = clip?.burnCaptions ?? project?.burnSubtitles ?? false;
  draftCaptionBurn.disabled = true;
  $('#draft-caption-style').disabled = !clip || clip.exported;
  $('#draft-caption-style').value = clip?.captionStyle || 'clean';
  $('#draft-caption-learning-status').textContent = 'A IA aprende trocas de palavras para futuras legendas do mesmo perfil.';
  updateDraftCaptionLearning();
  if (!clip) return;
  if (clip.exported) {
    status.textContent = 'Este corte já foi exportado. Ele pode ser corrigido na tela de resultados.';
    return;
  }
  status.textContent = 'Carregando legendas…';
  try {
    const {cues} = await api('/api/projects/captions',{id:project.id,clipId:clip.id,from:clip.start,to:clip.end});
    if (request !== draftCaptionRequest || draftProject !== project) return;
    if (cues.length) clip.captionEdits ??= [];
    const edits = new Map(clip.captionEdits || []);
    status.textContent = cues.length ? '' : 'Nenhuma fala reconhecida neste trecho.';
    draftCaptionBurn.disabled = !cues.length;
    previewCues = cues;
    updateDraftCaptionLearning();
    updateDraftCaptionPreview();
    if (!draftCaptionPanel.open) return;
    const rows = document.createDocumentFragment();
    for (const [index,cue] of cues.entries()) {
      const row = document.createElement('div');
      const seek = document.createElement('button');
      seek.type = 'button';
      seek.className = 'secondary';
      seek.textContent = formatBound(cue.start-clip.start);
      seek.title = 'Ouvir esta frase';
      seek.onclick = () => {
        resetDraftRange();
        draftEnd = cue.end;
        seekDraftTime(cue.start);
        updateDraftCaptionPreview();
        draftVideo.play().catch(error => { status.textContent = error.message; });
      };
      const field = document.createElement('textarea');
      field.rows = 2;
      field.maxLength = 2000;
      field.value = edits.get(cue.id) ?? cue.original;
      field.setAttribute('aria-label','Texto da legenda ' + (index+1));
      field.oninput = () => {
        const text = field.value.replace(/\n[ \t]*\n+/g,'\n').trim();
        if (text === cue.original) edits.delete(cue.id);
        else edits.set(cue.id,text);
        clip.captionEdits = [...edits];
        if (clip.burnCaptions === undefined && edits.size) {
          clip.burnCaptions = true;
          draftCaptionBurn.checked = true;
        }
        queueCaptionDraft(clip);
        updateDraftCaptionPreview();
        updateDraftCaptionLearning();
      };
      const editCue = document.createElement('button');
      editCue.type = 'button';
      editCue.className = 'secondary cue-details-toggle';
      editCue.textContent = 'Tempos e palavras';
      editCue.setAttribute('aria-expanded','false');
      editCue.onclick = () => {
        const wasOpen = editCue.getAttribute('aria-expanded') === 'true';
        const open = list.querySelector('.cue-advanced');
        if (open) {
          open.previousElementSibling.setAttribute('aria-expanded','false');
          open.remove();
        }
        if (!wasOpen) {
          editCue.setAttribute('aria-expanded','true');
          row.append(draftCueControls(project,clip,cue,field,seek,status));
        }
      };
      row.append(seek,field,editCue);
      rows.append(row);
    }
    list.append(rows);
    updateDraftCaptionPreview();
  } catch (error) {
    if (request === draftCaptionRequest) status.textContent = error.message;
  }
}

function draftCueControls(project,clip,cue,field,seek,status) {
  const detail = document.createElement('div');
  detail.className = 'cue-advanced';
  const timing = document.createElement('div');
  timing.className = 'cue-time-grid';
  const inputs = ['Início','Fim'].map((label,index) => {
    const name = document.createElement('label');
    name.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = formatBound((index ? cue.end : cue.start)-clip.start);
    input.setAttribute('aria-label',label + ' da frase no corte');
    name.append(input);
    timing.append(name);
    return input;
  });
  function saveTimes() {
    if (draftProject !== project || draftProject.clips[draftIndex] !== clip) return;
    const [start,end] = inputs.map(input => parseBound(input.value) + clip.start);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < clip.start || end > clip.end+.001 || end-start < .06) {
      status.textContent = 'Use tempos dentro do corte e deixe pelo menos 0,06 s para a frase.';
      for (const input of inputs) input.setAttribute('aria-invalid','true');
      return;
    }
    for (const input of inputs) input.removeAttribute('aria-invalid');
    const saved = (clip.captionTimes || []).filter(([id]) => id !== cue.id);
    clip.captionTimes = [...saved,[cue.id,start,end]];
    cue.start = start;
    cue.end = end;
    seek.textContent = formatBound(start-clip.start);
    previewCues = previewCues.slice().sort((a,b) => a.start-b.start || a.id-b.id);
    status.textContent = '';
    queueCaptionDraft(clip);
    updateDraftCaptionPreview();
  }
  for (const input of inputs) input.onchange = saveTimes;
  const words = document.createElement('div');
  words.className = 'cue-words';
  words.setAttribute('aria-label','Palavras desta frase');
  function showWords() {
    const pieces = field.value.split(/(\s+)/);
    words.replaceChildren(...pieces.flatMap((piece,index) => {
      if (!piece.trim()) return [];
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 80;
      input.value = piece;
      input.size = Math.min(14,Math.max(4,piece.length+1));
      input.setAttribute('aria-label','Editar ' + piece);
      input.oninput = () => {
        pieces[index] = input.value;
        field.value = pieces.join('');
        field.dispatchEvent(new Event('input'));
      };
      return [input];
    }));
  }
  field.onchange = showWords;
  showWords();
  detail.append(timing,words);
  return detail;
}

$('#draft-caption-style').onchange = event => {
  const clip = draftProject?.clips[draftIndex];
  if (!clip || clip.exported) return;
  clip.captionStyle = event.target.value;
  if (clip.burnCaptions === undefined) {
    clip.burnCaptions = true;
    draftCaptionBurn.checked = true;
  }
  queueCaptionDraft(clip);
  updateDraftCaptionPreview();
};

draftCaptionPanel.ontoggle = () => {
  if (draftCaptionPanel.open && !readDraftBounds()) draftCaptionPanel.open = false;
  else refreshDraftCaptions();
};
draftCaptionBurn.onchange = () => {
  const clip = draftProject.clips[draftIndex];
  clip.burnCaptions = draftCaptionBurn.checked;
  queueCaptionDraft(clip);
};

draftCaptionAutoLearn.onchange = async () => {
  draftCaptionAutoLearn.disabled = true;
  const pending = window.cortesSecure.saveSubtitleLearning(draftCaptionAutoLearn.checked);
  pendingSubtitleLearningPreference = pending;
  try {
    const enabled = await pending;
    if (draftProject) draftProject.learnFromSubtitleExports = enabled;
    draftCaptionAutoLearn.checked = enabled;
  } catch (error) {
    draftCaptionAutoLearn.checked = draftProject?.learnFromSubtitleExports === true;
    toast(error.message);
  } finally {
    pendingSubtitleLearningPreference = null;
    draftCaptionAutoLearn.disabled = false;
  }
};

draftCaptionLearn.onclick = async () => {
  if (draftCaptionLearning || !readDraftBounds()) return;
  const project = draftProject, clip = project.clips[draftIndex];
  const edits = pendingDraftCaptionEdits(clip);
  if (!edits.length) return;
  const request = draftCaptionRequest;
  const status = $('#draft-caption-learning-status');
  draftCaptionLearning = true;
  updateDraftCaptionLearning();
  status.textContent = 'Guardando correções…';
  try {
    const result = await api('/api/projects/learn-captions',{
      id:project.id,clipId:clip.id,from:clip.start,to:clip.end,captionEdits:edits
    });
    const remembered = draftTaughtEdits.get(clip) || new Map();
    for (const [id,text] of edits) remembered.set(id,text);
    draftTaughtEdits.set(clip,remembered);
    if (request === draftCaptionRequest) {
      const label = result.learned === 1 ? '1 correção aprendida.' : result.learned + ' correções aprendidas.';
      status.textContent = label + ' Total no perfil: ' + result.total + '.';
    }
  } catch (error) {
    if (request === draftCaptionRequest) status.textContent = error.message;
  } finally {
    draftCaptionLearning = false;
    updateDraftCaptionLearning();
  }
};

for (const field of ['start','end']) {
  const input = $('#draft-' + field);
  const slider = $('#draft-' + field + '-range');
  slider.oninput = () => {
    input.value = slider.value;
    draftVideo.pause();
    resetDraftRange();
    seekDraftTime(Number(slider.value));
  };
  slider.onchange = () => { if (readDraftBounds()) refreshDraftSpeech(); };
  input.onchange = () => {
    if (!readDraftBounds()) return;
    slider.value = String(draftProject.clips[draftIndex][field]);
    refreshDraftSpeech();
  };
}

function extendDraftClip(field, seconds) {
  if (!readDraftBounds()) return;
  const clip = draftProject.clips[draftIndex];
  if (clip.exported) return;
  const media = draftMediaBounds(clip);
  const value=Math.max(media.start,Math.min(media.end,clip[field]+seconds));
  setDraftBoundsFromTimeline(field==='start'?value:clip.start,field==='end'?value:clip.end);
}

$('#draft-extend-start').onclick = () => extendDraftClip('start',-5);
$('#draft-extend-end').onclick = () => extendDraftClip('end',5);
$('#draft-play').onclick = () => {
  if (!draftProject || draftProject.clips[draftIndex]?.previewAvailable === false) return toast('Vídeo de origem indisponível para este corte.');
  const whole = draftPreviewMode.value === 'full';
  if (!whole && !readDraftBounds()) return;
  const clip = draftProject.clips[draftIndex];
  if (whole) {
    resetDraftRange();
    seekDraftTime(draftMediaStart);
  } else startDraftPlayback(clip);
  scheduleDraftFrame();
  draftVideo.play().catch(error => { $('#draft-message').textContent = error.message; });
};
function pauseDraftAtEnd() {
  if (draftVideo.paused || draftEnd === null || draftTime() < draftEnd) return;
  if (draftVideo.seeking) return;
  if (draftPiece !== null) {
    const clip = draftProject.clips[draftIndex], list = draftPieces(clip), next = list[draftPiece+1];
    if (next && Math.abs(next.start-list[draftPiece].end) < .002) {
      // Emenda sem corte: continua tocando, sem buscar de novo.
      draftPiece++;
      draftEnd = next.end;
      return;
    }
    if (next) { playDraftPiece(clip,draftPiece+1); return; }
  }
  if(window.studio5?.advance())return;
  const end = draftEnd;
  resetDraftRange();
  draftVideo.pause();
  seekDraftTime(end);
}

function watchDraftFrame() {
  draftFrame = null;
  pauseDraftAtEnd();
  scheduleDraftFrame();
}

function scheduleDraftFrame() {
  if (draftFrame === null && !draftVideo.paused && draftEnd !== null && draftVideo.requestVideoFrameCallback) {
    draftFrame = draftVideo.requestVideoFrameCallback(watchDraftFrame);
  }
}

function limitDraftToClip() {
  const clip = draftProject?.clips[draftIndex];
  if (!clip || draftPreviewMode.value !== 'clip' || draftEnd !== null) return;
  const at = draftTime();
  if (draftVideo.paused) {
    if (at < clip.start || at >= clip.end-.025) seekDraftTime(clip.start);
    return;
  }
  if (at <= clip.start+.05 || at >= clip.end-.025) { startDraftPlayback(clip); return; }
  const found = cortesTime.locate(clip,at,draftKept(clip));
  if (found.time === at) { draftPiece = found.index; draftEnd = found.range.end; }
  else playDraftPiece(clip,found.index);
}

draftPreviewMode.onchange = () => {
  const fullText = draftProject?.hasFullVideo === false ? 'Assistir trecho com contexto' : 'Assistir vídeo completo';
  $('#draft-play').textContent = draftPreviewMode.value === 'full' ? fullText : 'Assistir trecho';
  resetDraftRange();
  updateDraftOpening(draftProject.clips[draftIndex]);
  limitDraftToClip();
  scheduleDraftFrame();
  window.cortesEditor?.updateMode();
  updateDraftCaptionPreview();
};
draftVideo.onloadedmetadata = () => {
  const clip = draftProject?.clips[draftIndex];
  if (clip && draftPiece !== null) playDraftPiece(clip,draftPiece);
  else if (clip && draftEnd === null) seekDraftTime(draftPreviewMode.value === 'clip' ? clip.start : draftMediaStart);
};
draftVideo.onplay = () => {
  limitDraftToClip();
  scheduleDraftFrame();
};
draftVideo.onpause = () => {
  if (draftFrame !== null) draftVideo.cancelVideoFrameCallback(draftFrame);
  draftFrame = null;
};
draftVideo.ontimeupdate = () => {
  pauseDraftAtEnd();
  updateDraftCaptionPreview();
};

$('#draft-wave').onclick = async () => {
  if (!readDraftBounds()) return;
  const button = $('#draft-wave');
  const clip = draftProject.clips[draftIndex];
  const media = draftMediaBounds(clip);
  const from = Math.max(media.start,clip.start-5);
  const to = Math.min(media.end,clip.end+5,from+90);
  button.disabled = true;
  try {
    const {peaks} = await api('/api/projects/waveform',{id:draftProject.id,clipId:clip.id,from,to});
    if (draftProject?.clips[draftIndex] !== clip) return;
    const canvas = $('#draft-waveform');
    const context = canvas.getContext('2d');
    const {width,height} = canvas;
    context.clearRect(0,0,width,height);
    context.fillStyle = '#7996ff';
    const step = width / Math.max(1,peaks.length);
    peaks.forEach((peak,index) => context.fillRect(index*step,(1-peak)*height/2,Math.max(1,step-1),Math.max(1,peak*height)));
    canvas.onclick = event => {
      seekDraftTime(from + event.offsetX/canvas.clientWidth*(to-from));
    };
    canvas.classList.remove('hidden');
    $('#draft-message').textContent = 'Onda de áudio de ' + formatBound(from) + ' até ' + formatBound(to) + '.';
  } catch(error) { $('#draft-message').textContent = error.message; }
  finally { button.disabled = false; }
};

function setDraftLearning(enabled) {
  $('#draft-learn').classList.toggle('hidden',!enabled);
  $('#draft-learning-note').classList.toggle('hidden',!enabled);
  if (!draftProject) return;
  draftProject.learning = enabled;
  $('#draft-title').textContent = draftProject.title + (enabled || ['Gameplay','Podcast'].includes(draftProject.memoryProfile) ? ' · Perfil ' + draftProject.memoryProfile : '');
  if (!$('#draft-review').classList.contains('hidden')) {
    renderDraftComparison();
    renderDraftCuts();
  }
}

async function submitDraft(action,variant) {
  if (draftSubmitting || !draftProject) return;
  if (!readDraftBounds()) {
    if (action === 'switch') $('#draft-comparison-view').value = draftProject.comparison.active;
    return;
  }
  draftSubmitting = true;
  window.cortesEditor?.updateTimeline();
  const buttons = [$('#draft-save'),$('#draft-learn'),$('#draft-solo'),$('#draft-export'),$('#draft-compare'),$('#draft-rate'),$('#draft-comparison-view'),$('#draft-add-cut'),draftAddCount,$('#draft-split'),$('#draft-add-manual'),$('#draft-duplicate'),$('#draft-join-next')];
  buttons.forEach(button => { button.disabled = true; });
  draftCaptionFields.disabled = $('#clip-caption-options').disabled = true;
  const project = draftProject;
  const point = ['delete-cut','move-cut','split','manual-cut','duplicate-cut','join-cut'].includes(action) ? {clipId:project.clips[draftIndex].id,at:draftTime()} : {};
  if (['split','manual-cut','join-cut'].includes(action)) draftVideo.pause();
  try {
    cortesStore.commit();
    await cortesStore.flush();
    if(action==='export' && variant!=='solo' && project.globalTracks?.length && !$('#draft-montage').checked &&
      !confirm('Os arquivos individuais usam apenas as faixas do corte. Para incluir as faixas globais, cancele e marque Incluir montagem. Continuar só com os individuais?'))return;
    if (action === 'export' && pendingSubtitleLearningPreference) await pendingSubtitleLearningPreference;
    await flushCaptionDrafts();
    if (draftProject !== project) return;
    window.studio5?.stop();
    const count = action === 'add-cut' ? Number(draftAddCount.value) : undefined;
    const structural = {'delete-cut':'Apagar corte','move-cut':'Mover corte',split:'Separar corte','manual-cut':'Novo corte','duplicate-cut':'Duplicar corte','join-cut':'Juntar cortes'}[action];
    const result = structural ? await cortesStore.structural(action,{...point,step:action==='move-cut'?variant:undefined},structural) :
      await api('/api/projects/' + action,{...window.cortesStoreFactory.payload(project),soloId:action==='export' && variant==='solo'?project.clips[draftIndex].id:undefined,montage:!$('#draft-montage').disabled && $('#draft-montage').checked,variant,count,whisperX:draftWhisperX.checked});
    if (draftProject !== project) return;
    refreshFeedbackTotals();
    if (['export','compare','add-cut'].includes(action)) {
      draftVideo.pause();
      window.trackStudio?.release();
      draftVideo.removeAttribute('src');
      draftVideo.load();
      startProjectPolling();
    } else if (result.draft) {
      showDraftReview(result.draft);
      if (action === 'rate') $('#draft-message').textContent = 'Avaliação registrada.';
    } else if (action === 'feedback') {
      $('#draft-message').textContent = result.examples ? result.examples + ' escolha(s) registrada(s) para a IA local.' : 'Nenhum corte novo para registrar.';
    } else $('#draft-message').textContent = 'Revisão salva.';
  } catch(error) { $('#draft-message').textContent = error.message; }
  finally {
    draftSubmitting = false;
    syncHistory();
    buttons.forEach(button => { button.disabled = false; });
    draftAddCount.disabled = $('#draft-add-cut').disabled = !draftProject?.canGenerateMore;
    draftCaptionFields.disabled = $('#clip-caption-options').disabled = false;
    window.cortesEditor?.updateTimeline();
    if (draftProject === project) {
      renderDraftComparison();
      updateDraftSelection();
    }
  }
}
$('#draft-save').onclick = () => submitDraft('save');
$('#draft-learn').onclick = () => submitDraft('feedback');
$('#draft-solo').onclick=()=>submitDraft('export','solo');
$('#draft-export').onclick = () => submitDraft('export');
$('#draft-add-cut').onclick = () => submitDraft('add-cut');
$('#delete-cut').onclick=()=>submitDraft('delete-cut');
$('#move-before').onclick=()=>submitDraft('move-cut',-1);
$('#move-after').onclick=()=>submitDraft('move-cut',1);
$('#draft-split').onclick = () => submitDraft('split');
$('#draft-duplicate').onclick = () => submitDraft('duplicate-cut');
$('#draft-join-next').onclick = () => submitDraft('join-cut');
$('#draft-add-manual').onclick = () => submitDraft('manual-cut');
$('#draft-compare').onclick = () => submitDraft('compare');
$('#draft-rate').onclick = () => submitDraft('rate');
$('#draft-comparison-view').onchange = event => submitDraft('switch',event.target.value);

function renderDiagnostics(data, visible) {
  const labels = {metadata:'Ler vídeo',download:'Download',audio:'Preparar áudio',transcribe:'Transcrição',
    ranking:'Seleção pela IA',comparison:'Comparação das sugestões',export:'Exportação'};
  const detail = {toReviewMs:'Até a revisão',toExportMs:'Tempo ativo até exportar',whisperSpeech:'Reconhecimento da fala',
    whisperAlignment:'Tempos do Large-v3',firstThumbnail:'Primeira miniatura',exportPreparation:'Preparar cortes',renderClips:'Renderizar cortes'};
  for (const [key,label] of Object.entries(detail)) if (data?.[key] > 0) labels[key] = label;
  const times = Object.entries(labels).flatMap(([key,label]) => data?.[key] == null ? [] :
    [label + ' · ' + (data[key]/1000).toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' s']);
  if (data?.rankingContext) times.push('Contexto da análise · até ' + data.rankingContext.toLocaleString('pt-BR') + ' tokens');
  if (data?.rankingMode) times.push(data.rankingMode);
  if (data?.filteredRepeats) times.push('Repetições filtradas · ' + data.filteredRepeats);
  if (data?.ollamaLoadNs > 0 || data?.ollamaPromptNs > 0) {
    const seconds = key => ((data[key] || 0)/1e9).toLocaleString('pt-BR',{maximumFractionDigits:1});
    times.push('Ollama · carga ' + seconds('ollamaLoadNs') + ' s · leitura ' + seconds('ollamaPromptNs') + ' s');
  }
  if (data?.tokens && data?.generationNs > 0) times.push('Ollama · ' + Math.round(data.tokens/data.generationNs*1e9) + ' tokens/s');
  if (data?.whisperBackend) times.push(data.whisperBackend);
  if (data?.videoEncoder) times.push('Codificação do vídeo · ' + data.videoEncoder);
  if (data?.diversity) times.push(data.diversity);
  if (data?.feedbackSearch) times.push(data.feedbackSearch);
  if (data?.trainedRanking) times.push(data.trainedRanking);
  if (data?.feedbackExamples) times.push('Memória editorial · ' + data.feedbackExamples + ' exemplo(s) usados neste projeto');
  $('#job-diagnostic-text').textContent = times.join(' | ');
  $('#job-diagnostics').classList.toggle('hidden',!visible || !times.length);
}

let renderedCueText;
let renderedCueBusy;
$('#cue-editor').ontoggle = () => {
  if ($('#cue-editor').open) {
    renderedCueText = undefined;
    showSubtitleEditor();
  }
};

function paintCueEditor(draft) {
  const busy = Boolean(subtitlePending);
  if (draft?.text === renderedCueText && busy === renderedCueBusy) return;
  renderedCueText = draft?.text;
  renderedCueBusy = busy;
  const list = $('#cue-editor-list');
  const note = $('#cue-editor-note');
  list.replaceChildren();
  if (!draft?.text?.trim()) {
    note.textContent = 'Gere ou carregue uma legenda para editar por frase.';
    return;
  }
  const blocks = draft.text.trim().split(/\r?\n[ \t]*\r?\n+/);
  const cues = blocks.map(block => {
    const lines = block.split(/\r?\n/);
    if (/^\d+\s*$/.test(lines[0])) lines.shift();
    const time = lines.shift()?.trim().match(/^(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})$/);
    return time ? {start:time[1],end:time[2],text:lines.join('\n')} : null;
  });
  if (cues.some(cue => !cue)) {
    note.textContent = 'Confira os tempos no campo SRT para editar por frase.';
    return;
  }
  note.textContent = 'Clique no tempo para ouvir a frase. Use Salvar SRT ou Gravar no MP4 para aplicar.';
  cues.forEach((cue,index) => {
    const row = document.createElement('div');
    const seek = document.createElement('button');
    seek.type = 'button';
    seek.className = 'secondary';
    seek.textContent = cue.start;
    seek.onclick = () => {
      const preview = $('#clip-preview');
      preview.currentTime = parseBound(cue.start);
      preview.play().catch(() => {});
    };
    const field = document.createElement('textarea');
    field.rows = 2;
    field.value = cue.text;
    field.disabled = busy;
    field.setAttribute('aria-label','Texto da legenda ' + (index+1));
    const warning = document.createElement('small');
    const updateWarning = () => {
      const seconds = parseBound(cue.end) - parseBound(cue.start);
      const alerts = [];
      if (seconds <= 0) alerts.push('Intervalo inválido');
      else if (cue.text.replace(/\n/g,' ').length / seconds > 20) alerts.push('Leitura rápida');
      if (cue.text.split('\n').some(line => line.length > 42)) alerts.push('Linha longa');
      if (index && parseBound(cues[index-1].end) > parseBound(cue.start)) alerts.push('Tempo sobreposto');
      warning.textContent = alerts.join(' · ');
    };
    updateWarning();
    field.oninput = () => {
      cue.text = field.value.replace(/\n[ \t]*\n+/g,'\n');
      renderedCueText = cues.map((item,i) => (i+1) + '\n' + item.start + ' --> ' + item.end + '\n' + item.text).join('\n\n');
      subtitleField.value = draft.text = renderedCueText;
      draft.dirty = true;
      updateSubtitleLearning(draft);
      updateWarning();
    };
    row.append(seek,field,warning);
    list.append(row);
  });
}

refreshStoredProjects();
