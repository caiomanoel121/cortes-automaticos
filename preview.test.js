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
  Object.assign(video,{readyState:4,duration:40,paused:true,play(){this.paused=false;this.onplay();return Promise.resolve()},pause(){this.paused=true;this.onpause?.()}});
  $('#draft-preview-mode').value = 'clip';
  const cortesTime=require('./clip-time');
  const context = vm.createContext({$,clip,cortesTime,window:{addEventListener(){},cortesTime:require('./clip-time'),cortesStoreFactory:require('./editor-store')},document:{addEventListener(){}}});
  vm.runInContext(source.slice(0,source.lastIndexOf('refreshStoredProjects();')) + `
    draftProject = {clips:[clip],hasFullVideo:false};
    draftMediaStart = clip.sourceOffset;
    readDraftBounds = () => true;
    updateDraftCaptionPreview = () => {};
  `,context);
  return {
    play(){ vm.runInContext('startDraftPlayback(clip);scheduleDraftFrame();draftVideo.play()',context); },
    range(){ return [video.currentTime+clip.sourceOffset,vm.runInContext('draftEnd',context)]; },
    advance(){ video.currentTime=this.range()[1]-clip.sourceOffset; video.ontimeupdate(); },
    video,run:code=>vm.runInContext(code,context),
    to(time){ video.currentTime=time-clip.sourceOffset; video.ontimeupdate(); }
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
  for (const change of [{manualBounds:true},{faceTrack:[]},{start:21,manualBounds:true},{end:44,manualBounds:true},{teaser:{start:30,end:46}}]) {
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

const cut={start:20,end:45,sourceOffset:12,manualBounds:true,pieces:[{id:'c',start:40,end:45},{id:'a',start:20,end:25},{id:'d',start:25,end:28},{id:'c2',start:40,end:45}]};
test('três trechos fora de ordem tocam em sequência e param no fim',()=>{
  const p=player(structuredClone(cut));
  p.play();
  assert.deepEqual(p.range(),[40,45]);
  p.advance();assert.deepEqual(p.range(),[20,25]);
  p.to(25.02);
  assert.equal(p.video.currentTime,25.02-12,'a emenda não busca de novo');
  assert.equal(p.run('draftEnd'),28);
  p.advance();assert.deepEqual(p.range(),[40,45]);
  assert.equal(p.run('draftOutput()'),13);
  p.advance();assert.equal(p.video.paused,true);
});
test('a barra leva à aparição certa e continuar não repete',()=>{
  const p=player(structuredClone(cut));
  p.run('seekDraftOutput(15)');
  assert.deepEqual([p.range()[0],p.run('draftOutput()')],[42,15]);
  p.video.play();
  assert.deepEqual([p.range()[0],p.run('draftPiece')],[42,3]);
  p.video.pause();p.video.play();
  assert.equal(p.run('draftPiece'),3);
  p.run('seekDraftOutput(2)');assert.equal(p.run('draftOutput()'),2);
  p.run('seekDraftOutput(99)');assert.equal(p.run('draftOutput()'),18);
});
test('buscar numa parte apagada durante a reprodução pula para o próximo trecho',()=>{
  const p=player(structuredClone(cut));
  p.play();p.run('seekDraftTime(30)');
  assert.deepEqual(p.range(),[40,45]);
  p.video.pause();p.run('seekDraftTime(30)');
  assert.equal(p.range()[0],30,'parado, dá para olhar a parte apagada');
  p.video.play();assert.deepEqual(p.range(),[40,45]);
});
test('duração e posição consideram a velocidade nas mesmas fronteiras',()=>{
  const p=player({...structuredClone(cut),effects:{speed:2}});
  assert.equal(p.run('draftLength(clip)'),9);
  p.play();assert.deepEqual(p.range(),[40,45]);
});
