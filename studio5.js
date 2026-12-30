(()=>{
'use strict';
const get=id=>document.getElementById(id);
const bar=get('studio-bar'),preview=get('sequence5'),square=get('square5');
const icons=[
'M9 8 21 20 M9 16 21 4 M10 6a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M10 18a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
'M2 7 12 2 22 7 12 12Z M2 12 12 17 22 12 M2 17 12 22 22 17',
'M3 10v4 M7 6v12 M12 2v20 M17 6v12 M21 9v6',
'M3 4h18v16H3z M6 11h12 M6 15h5 M14 15h4',
'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M16 7h1v1h-1z',
'M4 20 19 5 M13 4l6 6 M6 2v6 M3 5h6 M18 14v6 M15 17h6',
'M12 3a9 9 0 1 1-.01 0 M12 7v5l4 2',
'M10 3Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 3 M19 2v6 M16 5h6',
'M6 3v18l14-9Z','M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6'];
for(const [i,b] of Array.from(bar.children).entries()){
 b.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[i]+'"/></svg>');
 if(b.dataset.panel)b.onclick=()=>{
   hideTracks();
   get('editor-tab-'+b.dataset.panel).click();
 };
}
function hideTracks(){
 window.trackStudio?.close();
}
function active(){
 const current=document.querySelector('[data-editor-tab][aria-selected=true]')?.dataset.editorTab;
 const tracks=!get('tracks-panel').hidden;
 for(const button of bar.querySelectorAll('[data-panel],#open-tracks')){
  const chosen=tracks?button.id==='open-tracks':button.dataset.panel===current;
  button.classList.toggle('active5',chosen);
  if(chosen)get('tool5-title').textContent=button.textContent;
 }
}
const observer=new MutationObserver(active);
observer.observe(document.querySelector('.editor-tabs'),{subtree:true,attributes:true,attributeFilter:['aria-selected']});
observer.observe(get('tracks-panel'),{attributes:true,attributeFilter:['hidden']});
get('focus5').onclick=event=>{
 const expanded=draftReview.classList.toggle('focus5');
 event.currentTarget.setAttribute('aria-pressed',expanded);
 event.currentTarget.lastChild.textContent=expanded?'Restaurar':'Ampliar';
};
get('assist5').onclick=()=>{
 const target=draftProject?.canGenerateMore?get('draft-add-count'):get('draft-cover');
 draftReview.classList.remove('focus5');
 get('focus5').setAttribute('aria-pressed','false');
 get('focus5').lastChild.textContent='Ampliar';
 target?.focus();
 target?.scrollIntoView({block:'nearest'});
 toast(draftProject?.canGenerateMore?'Escolha quantos cortes gerar. O botão Capa abre o estúdio de imagem.':'Use Capa para criar uma miniatura ou Legendas para transcrever o trecho.');
};
square.onchange=()=>{
 const clip=draftProject?.clips[draftIndex];
 if(!clip||clip.exported)return;
 clip.square=square.checked;
 refresh();renderDraftCuts();queueEditorSave();window.trackStudio?.refresh();
};
let playing=false,owner=null,beginPending,sequence=0;
const maps=new WeakMap();
let pending=Promise.resolve(),timer;
const key=c=>c.start+'-'+c.end+(c.pieces?'+':'');
function ranges(c){
 const map=maps.get(c);
 return draftProject?.skipPauses && !draftOpening(c) && map?.key===key(c)?map.keep:null;
}
function prepare(){
 const project=draftProject;
 if(!project?.skipPauses)return Promise.resolve();
 pending=pending.then(async()=>{
  for(const clip of project.clips){
   if(project!==draftProject||!project.skipPauses||draftSubmitting)return;
   if(ranges(clip)||draftOpening(clip)||clip.previewAvailable===false)continue;
   const stamp=key(clip);
   const {keep}=await api('/api/projects/preview-ranges',{id:project.id,clipId:clip.id,start:clip.start,end:clip.end,pieces:!!clip.pieces});
   if(key(clip)===stamp)maps.set(clip,{key:stamp,keep});
  }
  if(project===draftProject)window.trackStudio?.refresh();
 }).catch(error=>{if(project===draftProject)toast('Prévia de pausas indisponível. '+error.message)});
 return pending;
}
function schedule(){
 clearTimeout(timer);
 if(draftProject?.skipPauses)timer=setTimeout(prepare,450);
}
get('skip5').onchange=()=>{
 stop();draftVideo.pause();resetDraftRange();
 draftProject.skipPauses=get('skip5').checked;
 queueEditorSave();schedule();window.trackStudio?.refresh();
};
function refresh(){
 if(owner!==draftProject){stop();owner=draftProject}
 const clip=draftProject?.clips[draftIndex];
 get('skip5').checked=!!draftProject?.skipPauses;
 get('pauses-row').hidden=!draftProject?.canSkipPauses;
 schedule();
 square.checked=!!clip?.square;
 square.disabled=!!clip?.exported;
 get('clip-player').classList.toggle('square5',square.checked);
 active();
}
function stop(){
 sequence++;
 if(beginPending)draftVideo.removeEventListener('loadedmetadata',beginPending);
 beginPending=null;
 playing=false;
 preview.lastChild.textContent='Assistir montagem';
 preview.classList.remove('active5');
}
function play(index){
 if(index<0||draftSubmitting){stop();return}
 draftVideo.pause();
 draftPreviewMode.value='clip';
 draftIndex=index;
 loadDraftClip();
 renderDraftCuts();
 if(draftProject.clips[index].previewAvailable===false || draftVideo.error){
  stop();toast('Vídeo de origem indisponível no corte '+(index+1)+'.');return;
 }
 const token=++sequence;
 const begin=()=>{
  beginPending=null;
  if(token!==sequence || !playing || draftIndex!==index)return;
  startDraftPlayback(draftProject.clips[index]);
  draftVideo.play().catch(error=>{if(token===sequence){stop();toast(error.message)}});
 };
 if(draftVideo.readyState)begin();
 else draftVideo.addEventListener('loadedmetadata',beginPending=begin,{once:true});
}
function advance(){
 if(!playing)return false;
 const next=draftProject.clips.findIndex((c,i)=>i>draftIndex&&c.selected);
 if(next<0){stop();return false}
 play(next);
 return true;
}
preview.onclick=async()=>{
 if(playing){stop();draftVideo.pause();return}
 if(!draftProject||!readDraftBounds())return;
 const first=draftProject.clips.findIndex(c=>c.selected);
 if(first<0)return toast('Inclua um corte para assistir à montagem.');
 const original=draftProject;
 if(original.skipPauses){
  preview.disabled=true;preview.lastChild.textContent='Analisando pausas…';
  const token=sequence;
  try{await prepare()}finally{preview.disabled=false;preview.lastChild.textContent='Assistir montagem'}
  if(sequence!==token)return;
  if(draftProject!==original||draftSubmitting)return;
 }
 playing=true;
 preview.lastChild.textContent='Parar montagem';
 preview.classList.add('active5');
 play(first);
};
draftVideo.addEventListener('ended',()=>{if(playing)advance()});
draftVideo.addEventListener('error',stop);
draftPreviewMode.addEventListener('change',stop);
window.addEventListener('cortes:page-change',e=>{if(e.detail.page!=='review'){stop();draftVideo.pause()}});
window.studio5={refresh,stop,advance,ranges,schedule};
active();
})();
