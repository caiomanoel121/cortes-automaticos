const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function section(file,start,end) {
  const src = fs.readFileSync(require.resolve('./'+file),'utf8');
  const pos = src.indexOf(start);
  assert.ok(pos>=0 && src.indexOf(end,pos)>pos);
  return src.slice(pos,src.indexOf(end,pos));
}
function editor(save){
  const store=require('./editor-store').createStore({save,setTimer(){},clearTimer(){}});
  store.open({id:1,clips:[]});
  return store;
}
test('save drains edits made during a request',async()=>{
  const calls=[];let finish;const saving=new Promise(resolve=>{finish=resolve});
  const store=editor(async payload=>{calls.push(payload.skipPauses);await saving});
  store.queue();
  const first=store.flush();
  let done=false;
  const join=store.flush().then(()=>{done=true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(done,false);
  store.project.skipPauses=true;
  store.commit();
  finish();await Promise.all([first,join]);
  assert.deepEqual(calls,[undefined,true]);
});
test('autosave waits for caption drafts and keeps the WhisperX choice',async()=>{
  const calls=[],node=()=>({addEventListener(){}});
  const state={window:{cortesStoreFactory:{createStore:o=>{state.options=o;return {subscribe(){}}},payload(){}},addEventListener(){}},
    draftReview:node(),$:node,jobPollActive:false,draftWhisperX:{checked:true},draftProject:{id:1},setTimeout(){},
    flushCaptionDrafts:async()=>{calls.push('legendas')},api:async(path,body)=>{calls.push([path,body.whisperX])}};
  vm.runInNewContext(section('project-review.js','const cortesStore = ','function updateDraftSelection'),state);
  await state.options.save({id:1,clips:[]});
  assert.deepEqual(calls,['legendas',['/api/projects/save',true]]);
});
test('failed autosave can be retried',async()=>{
  let count=0;
  const store=editor(async()=>{if(++count===1)throw Error('offline')});
  store.queue();
  await assert.rejects(store.flush(),/offline/);
  await store.flush();
  assert.equal(count,2);
});
test('missing source ends sequence without waiting for metadata',()=>{
  const state={draftProject:{clips:[{previewAvailable:false}]},draftSubmitting:false,
    draftVideo:{pause(){}},draftPreviewMode:{},preview:{lastChild:{},classList:{remove(){}}},
    toast(message){assert.match(message,/corte 1/)},loadDraftClip(){},renderDraftCuts(){}};
  vm.runInNewContext('let sequence=0,playing=true,beginPending,draftIndex;'+section('studio5.js','function stop()','function advance()')+'play(0);this.active=playing;',state);
  assert.equal(state.active,false);
});
test('paused overlay catches up after dragging during a pending seek',()=>{
  const state={motion:require('./motion'),draftVideo:{paused:true},draftProject:{id:1},layer:{},el:()=>({style:{}}),
    panel:{},active:false,clip:()=>({start:0,end:10}),
    timing:()=>({source:3,local:3}),frame:null,cancelAnimationFrame(){},cache:new Map(),global:false,selected:null};
  vm.runInNewContext(section('tracks-ui.js','function mediaFor','function refresh()'),state);
  const t={kind:'audio',start:0,end:10,offset:0,volume:1};
  const entry=state.mediaFor(t);
  Object.assign(entry.media,{pause(){},readyState:2,seeking:true,currentTime:1,duration:10});
  state.cache.set(1,Object.assign(entry,{t,scope:false}));
  state.sync();
  assert.equal(entry.media.currentTime,1);
  entry.media.seeking=false;
  entry.media.onseeked();
  assert.equal(entry.media.currentTime,3);
});
