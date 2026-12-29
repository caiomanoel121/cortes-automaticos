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
});
