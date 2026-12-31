const test=require('node:test');
const assert=require('node:assert/strict');
const {overlap,startsWithin,visit}=require('./timeline-index');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {projectStore}=require('./project-store');
test('busca temporal preserva limites, IDs, sobreposições e ordem original',()=>{
  const items=[{start:0,end:99},{start:1,end:2},{start:2,end:3},{start:2,end:7},{start:10,end:12}];
  for(const rows of [items,[],items.slice().reverse()]){
    for(let from=0;from<13;from++){
      const to=from+2;
      assert.deepEqual(overlap(rows,from,to),rows.filter(s=>s.start<to && s.end>from));
      assert.deepEqual(startsWithin(rows,from,to),rows.filter(s=>s.start>=from && s.start<to));
      const ids=[];
      visit(rows,from,to,(_,id)=>ids.push(id));
      assert.deepEqual(ids,rows.flatMap((s,i)=>s.start<to && s.end>from?[i]:[]));
    }
  }
});
test('resumo de projeto acompanha gravação, remoção e métricas sem reler a transcrição',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cortes-list-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=projectStore(dir);
  const item={id:randomUUID(),version:1,meta:{title:'Live'},diagnostics:{export:24},input:{}};
  store.save(item);
  const read=t.mock.method(fs,'readFileSync');
  assert.equal(store.list().projects[0].title,'Live');
  assert.equal(store.list({metrics:true}).projects[0].timings.export,24);
  assert.ok(read.mock.callCount()<=1);
  item.meta.title='Entrevista';store.save(item);
  assert.equal(store.list().projects[0].title,'Entrevista');
  store.remove(item.id);
  assert.equal(store.list().projects.length,0);
});

test('a energia já extraída identifica volume, pico e silêncio, sem inventar dados ausentes',()=>{
  const {audioMetrics}=require('./audio-hooks');
  const rows=[{rms:0,peak:0},{rms:.5,peak:1},{rms:.5,peak:1}];
  const result=audioMetrics(rows,0,2);
  assert.equal(result.silence,1);
  assert.ok(Math.abs(result.mean+9.03)<.01);
  assert.equal(result.peak,0);
  assert.equal(audioMetrics(rows,2,5),null);
  assert.equal(audioMetrics(null,0,1),null);
});
test('limite de CPU vale também no modo equilibrado, sem testar GPU',async()=>{
  const encoder=require('./video-process').createVideoEncoder();
  const args=[];
  await encoder(async a=>args.push(a),[],[],{fast:false,threads:3,limitCpu:true,signal:new AbortController().signal});
  assert.equal(args.length,1);
  assert.equal(args[0][args[0].indexOf('-threads')+1],'3');
});
test('o perfil não presume entrevista na ausência de evidência',()=>{
  const {profile}=require('./clip-checks');
  assert.equal(profile('auto','Trecho',[]),'Geral');
  assert.equal(profile('auto','Podcast com convidado',[{text:'partida partida partida chat chat'}]),'Podcast');
});
test('a ausência de quadro verificado não equivale a rosto cortado',()=>{
  const {faceRisk}=require('./clip-checks');
  assert.equal(faceRisk(null,null,'center'),undefined);
  assert.equal(faceRisk({x:.4,y:.2,w:.2,h:.4},null,'center'),0);
  assert.equal(faceRisk({x:.1,y:.2,w:.2,h:.4},{x:.75,y:.75,w:.25,h:.25},'center'),3);
  assert.ok(faceRisk({x:.1,y:.2,w:.2,h:.4},{x:0,y:0,w:.25,h:.7},'center')>=1);
});

test('preserva a vitória após contagem regressiva com pouca sobra na duração',()=>{
  const {fixed}=require('./clip-checks');
  const rows=[{start:31.3,end:34.66,text:'Faltavam só três segundos para acabar.'},
    {start:35.92,end:40.86,text:'Corri até a base e vencemos a partida.'}];
  const result=fixed({start:4.66,end:34.66},30,49,rows);
  assert.equal(result.end,40.86);
  assert.ok(result.end-result.start<=36.01);
  assert.ok(result.start<31.3);
});
test('fala longa com leitura confortável não impede a exportação por palavra',()=>{
  const {captionIssues}=require('./clip-checks');
  const cues=[{start:0,end:7,text:'O que fiz para aprender violão em pouco tempo foi praticar um pouco todo dia.'}];
  assert.equal(captionIssues(cues,cues),0);
  assert.ok(captionIssues([],cues)>0);
  assert.ok(captionIssues([{...cues[0],end:1}],cues)>0);
});
test('detecta fala cortada no início mesmo após corrigir o desfecho',()=>{
  const {assess,thresholds}=require('./clip-checks');
  const warnings=assess({start:10.86,end:40.86},[{start:4.48,end:12.44,text:'estava sem munição'}],[],thresholds({},[]),{});
  assert.ok(warnings.context);
});
test('ajuste de cena fixa preserva duração e não corta fala no início',async()=>{
  const snap=require('./video-analysis').snapClipToScenes;
  const run=async (exe,args,report)=>{report('pts_time:4');report('lavfi.scene_score=0.8')};
  const clip={start:5,end:35};
  await snap(run,'ffmpeg','amostra',clip,[{start:5.4,end:7}],50,true);
  assert.deepEqual(clip,{start:5,end:35});
  await snap(run,'ffmpeg','amostra',clip,[],50,true);
  assert.deepEqual(clip,{start:6,end:36});
});
