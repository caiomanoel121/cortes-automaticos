const test = require('node:test');
const assert = require('node:assert/strict');
const {memoryMonitor,parallelism,batches} = require('./scheduler');
const {setImmediate:tick} = require('node:timers/promises');

test('custom memory watermark and hysteresis',()=>{
  const low = memoryMonitor();
  const p = {profile:'custom',memoryLimitPercent:75};
  assert.deepEqual([.26,.24,.31,.36].map(f=>low(p,f)),[false,true,true,false]);
  assert.equal(low({},.09),false);
  assert.equal(low({},.07),true);
});

test('parallelism stays within CPU budget and defaults to serial',()=>{
  assert.equal(parallelism({},8),1);
  assert.equal(parallelism({profile:'custom',concurrency:4},2),2);
  assert.equal(parallelism({profile:'custom',concurrency:5},8),1);
});

test('resize between batches and publish in source order',async()=>{
  const events=[];
  let limit=2;
  await batches([0,1,2,3],()=>limit,async (n,i,width)=>{
    if(!n) await tick();
    events.push([n,width]);
    limit=1;
    return ()=>events.push(n);
  },new AbortController().signal);
  assert.deepEqual(events,[[1,2],[0,2],0,1,[2,1],2,[3,1],3]);
});

test('drain active children on error before cleanup',async()=>{
  const events=[];
  await assert.rejects(batches([0,1,2],()=>2,async n=>{
    if(!n) throw Error('failure');
    await tick();
    events.push(n);
  },new AbortController().signal),/failure/);
  assert.deepEqual(events,[1]);
});

test('abort prevents publication and further batches',async()=>{
  const controller=new AbortController();
  const events=[];
  await assert.rejects(batches([0,1],()=>1,async n=>{
    events.push(n);
    controller.abort();
    return ()=>events.push('published');
  },controller.signal),{name:'AbortError'});
  assert.deepEqual(events,[0]);
});

test('leitura direta do modelo exige RAM e respeita CPU e ajuste manual',()=>{
  const {directRead}=require('./scheduler'),GB=1024**3;
  assert.equal(directRead({},31.9*GB),true);
  assert.equal(directRead({gpuMode:'auto'},15.8*GB),true);
  for(const [pref,total] of [[{},7.9*GB],[{gpuMode:'cpu'},32*GB],[{gpuMode:'manual'},32*GB]]) assert.equal(directRead(pref,total),false);
  assert.equal(directRead({},31.9*GB,6.1*GB),true);
  assert.equal(directRead({},31.9*GB,34.4*GB),false);
});

test('a exportação solta só os modelos do Ollama privado',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('./server'),'utf8');
  const calls=[];
  const load=(privateOllama,fail)=>require('node:vm').runInNewContext(source.slice(source.indexOf('async function unloadModels('),
    source.indexOf('async function finishPause('))+'\nreleasePrivateModels',{privateOllama,OLLAMA_URL:'local',AbortSignal,
    fetch:async(url,request)=>{
      if(fail)throw Error('sem resposta');
      calls.push(request.body ? JSON.parse(request.body) : url);
      return {json:async()=>({models:[{model:'qwen3.5:9b'}]})};
    }});
  await load(undefined)();
  await load({exitCode:0})();
  assert.equal(calls.length,0);
  await load({exitCode:null},true)();
  await load({exitCode:null})();
  assert.deepEqual(calls,['local/api/ps',{model:'qwen3.5:9b',keep_alive:0,stream:false}]);
});

test('a placa de vídeo exporta em todos os perfis e dois cortes por vez',()=>{
  const {exporting}=require('./scheduler');
  assert.deepEqual(exporting({profile:'light'},{gpu:true,threads:8}),{hardware:true,together:2});
  assert.deepEqual(exporting({profile:'fast'},{gpu:true,threads:8}),{hardware:true,together:2});
  assert.deepEqual(exporting({profile:'light'},{gpu:false,threads:8}),{hardware:true,together:1},'sem placa, um por vez');
  assert.deepEqual(exporting({profile:'light'},{gpu:true,threads:2}),{hardware:true,together:1},'processador pequeno, um por vez');
  assert.deepEqual(exporting({profile:'light'},{gpu:true,threads:8,low:true}),{hardware:false,together:1},'pouca memória livre');
  assert.deepEqual(exporting({profile:'custom',encoder:'cpu',concurrency:3},{gpu:true,threads:8}),{hardware:false,together:3},'a escolha da pessoa vale');
  assert.deepEqual(exporting({profile:'custom',encoder:'auto'},{gpu:true,threads:8}),{hardware:true,together:1});
});
