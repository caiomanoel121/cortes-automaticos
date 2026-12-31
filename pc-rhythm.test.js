const {test}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const speech=require('./speech-choice'),eta=require('./eta'),ai=require('./local-ai');
const pc=vramGB=>({gpus:vramGB?[{name:'Placa',vramGB}]:[]});
test('a transcrição segue a memória da placa e nunca desce da Turbo Q8',()=>{
  for(const [gb,id] of [[4,'rapida'],[5,'rapida'],[6,'large-v3'],[8,'large-v3'],[0,'rapida']])assert.equal(speech.recommend(pc(gb)),id,gb+' GB');
  assert.equal(speech.recommend(pc(8),true),'rapida','só processador');
  assert.equal(speech.resolve('large-v3',pc(4)),'large-v3','a escolha da pessoa vale');
  const {models}=require('./subtitle-tools');
  assert.match(models.get('rapida').file,/turbo-q8_0/);
});
test('só pergunta quando a precisa não cabe e ninguém escolheu',()=>{
  assert.equal(speech.plan('auto',pc(4)).ask,true);
  assert.equal(speech.plan('auto',pc(8)).ask,false);
  assert.equal(speech.plan('rapida',pc(4)).ask,false);
  const plan=speech.plan('auto',pc(4),{rate:key=>key==='transcribe:rapida'?300:undefined});
  assert.deepEqual(plan.options.map(o=>[o.id,o.measured]),[['large-v3',false],['rapida',true]]);
  assert.equal(plan.options[1].minutes,6);
});
test('download rápido não engana a previsão da transcrição',()=>{
  const at=(fraction,elapsed)=>eta.estimate({stage:'transcribe',fraction,elapsed,duration:1500});
  const early=at(.1,60000),later=at(.5,300000);
  assert.ok(later.left<early.left);
  assert.ok(later.percent>early.percent+10);
});
test('retomada conta só o que foi feito agora, e etapa atrasada não inventa prazo',()=>{
  const resumed=eta.estimate({stage:'transcribe',fraction:.6,from:.5,elapsed:60000,duration:1500});
  assert.ok(resumed.left>=240000);
  assert.equal(eta.estimate({stage:'ranking',elapsed:1e9,duration:1500}).left,null);
  assert.equal(eta.estimate({stage:'review',duration:1500}),null);
});
test('o ritmo do PC fica guardado e limitado',()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ritmo-')),'ritmo.json');
  for(let i=1;i<=12;i++)eta.learn(file,{transcribe:i*100000},1000);
  assert.equal(JSON.parse(fs.readFileSync(file)).transcribe.length,8);
  assert.equal(eta.rate(file,'transcribe'),900);
  eta.learn(file,{ranking:1000},10);
  assert.equal(eta.rate(file,'ranking'),undefined);
  fs.rmSync(path.dirname(file),{recursive:true});
});
test('IA local lenta ou parada tem aviso próprio, nunca de internet',async t=>{
  const server=http.createServer((req,res)=>{
    if(req.url==='/ok')setTimeout(()=>res.end('{"a":1}'),60);
    else if(req.url==='/cai')req.socket.destroy();
  }).listen(0,'127.0.0.1');
  await new Promise(done=>server.once('listening',done));
  t.after(()=>{server.closeAllConnections();server.close()});
  const base='http://127.0.0.1:'+server.address().port;
  assert.deepEqual(await (await ai.post(base+'/ok',{})).json(),{a:1});
  await assert.rejects(ai.post(base+'/nunca',{},undefined,80),e=>e.keepProgress&&e.message===ai.slow);
  await assert.rejects(ai.post(base+'/cai',{}),e=>e.keepProgress&&e.message===ai.stopped);
  const own=new AbortController();setTimeout(()=>own.abort(new Error('cancelado')),30);
  await assert.rejects(ai.post(base+'/nunca',{},own.signal),/cancelado/);
});
