(()=>{
'use strict';
const get=id=>document.getElementById(id);
const preview=get('sequence5'),square=get('square5');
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
 return draftProject?.skipPauses && !c.ownPauses && !draftOpening(c) && map?.key===key(c)?map.keep:null;
}
function prepare(){
 const project=draftProject;
 if(!project?.skipPauses)return Promise.resolve();
 pending=pending.then(async()=>{
  for(const clip of project.clips){
   if(project!==draftProject||!project.skipPauses||draftSubmitting)return;
   if(ranges(clip)||clip.ownPauses||draftOpening(clip)||clip.previewAvailable===false)continue;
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
}
function stop(){
 sequence++;
 if(beginPending)draftVideo.removeEventListener('loadedmetadata',beginPending);
 beginPending=null;
 playing=false;
 preview.lastChild.textContent='Assistir montagem';
 preview.classList.remove('active5');
}
function play(index,output=0){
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
  if(output>0)seekDraftOutput(output);
  else startDraftPlayback(draftProject.clips[index]);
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
 const here=draftProject.clips[draftIndex]?.selected;
 const at=here?draftOutput():0,length=here?draftLength(draftProject.clips[draftIndex])*(draftProject.clips[draftIndex].effects?.speed||1):0;
 const first=here?draftIndex:draftProject.clips.findIndex(c=>c.selected);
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
 play(first,at<length-.05?at:0);
};
// Tocar a montagem segue do corte e do ponto em que o cursor está.
const toggle=()=>preview.click();
draftVideo.addEventListener('ended',()=>{if(playing)advance()});
draftVideo.addEventListener('error',stop);
draftPreviewMode.addEventListener('change',stop);
window.addEventListener('cortes:page-change',e=>{if(e.detail.page!=='review'){stop();draftVideo.pause()}});
window.studio5={toggle,refresh,stop,advance,ranges,schedule};
})();
