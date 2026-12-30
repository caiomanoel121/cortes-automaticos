const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const pilot = require('./pilot');

function player(clip) {
  const source = fs.readFileSync(require.resolve('./project-review.js'),'utf8');
  const controls = {};
  const $ = key => controls[key] ??= {append(){},addEventListener(){}};
  const video = $('#draft-video');
  Object.assign(video,{readyState:4,duration:40,paused:true,play(){this.paused=false;this.onplay();return Promise.resolve()},pause(){this.paused=true}});
  $('#draft-preview-mode').value = 'clip';
  const context = vm.createContext({$,clip,window:{addEventListener(){},cortesTime:require('./clip-time'),cortesStoreFactory:require('./editor-store')},document:{addEventListener(){}}});
  vm.runInContext(source.slice(0,source.lastIndexOf('refreshStoredProjects();')) + `
    draftProject = {clips:[clip],hasFullVideo:false};
    draftMediaStart = clip.sourceOffset;
    originalHookBounds.set(clip,{start:clip.start,end:clip.end});
    readDraftBounds = () => true;
    updateDraftCaptionPreview = () => {};
  `,context);
  return {
    play(){ $('#draft-play').onclick(); },
    range(){ return [video.currentTime+clip.sourceOffset,vm.runInContext('draftEnd',context)]; },
    advance(){ video.currentTime=this.range()[1]-clip.sourceOffset; video.ontimeupdate(); },
    video
  };
}

const sample = {start:20,end:45,sourceOffset:12,teaser:{start:29,end:32.5}};
test('review follows exported hook sequence on segmented media',()=>{
  const p=player({...sample});
  p.play();
  for (const range of pilot.ranges(sample,sample.teaser)) {
    assert.deepEqual(p.range(),[sample.start+range.start,sample.start+range.end]);
    p.advance();
  }
  assert.equal(p.video.paused,true);
});
test('manual trims, face tracking and invalid hooks play in source order',()=>{
  for (const change of [{manualBounds:true},{faceTrack:[]},{start:21},{end:44},{teaser:{start:30,end:46}}]) {
    const clip={...sample};
    const p=player(clip);
    Object.assign(clip,change);
    p.play();
    assert.deepEqual(p.range(),[clip.start,clip.end]);
    p.advance();
    assert.equal(p.video.paused,true);
  }
});

test('edição respeita mídia parcial, duração fixa e limites da fala',()=>{
 const source=fs.readFileSync(require.resolve('./project-review.js'),'utf8');
 const run=vm.runInNewContext(source.slice(source.indexOf('function suggestTrim('),source.indexOf('function syncTrim('))+';suggestTrim');
 const media={start:10,end:30}, clip={start:11,end:21};
 assert.deepEqual({...run(clip,media,-5)}, {start:10,end:20});
 assert.deepEqual({...run(clip,media,20)}, {start:20,end:30});
 assert.deepEqual({...run(clip,media,'speech',[{start:18,end:20},{start:12,end:15}])},{start:11.85,end:20.15});
 assert.equal(run(clip,media,'speech',[]),null);
 assert.equal(run(clip,media,'speech',[{start:19,end:19.1}]),null);
});
