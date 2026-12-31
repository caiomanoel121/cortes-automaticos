const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {recognize}=require('./speech-cache.cjs');
test('cache local separa áudio, dependências e configurações e respeita cancelamento',async t=>{
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'speech-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pcm'),model=path.join(dir,'model');
 fs.writeFileSync(file,'a');fs.writeFileSync(model,'v1');
 let calls=0;
 const read=(opt=false,signal=new AbortController().signal)=>recognize(dir,file,[model],[opt],signal,async()=>{
  calls++;return {backend:'CPU',cues:[{start:0,end:1,text:'oi'}]};
 });
 await read();assert.equal((await read()).cacheHit,true);
 await read(true);fs.writeFileSync(file,'b');await read();fs.writeFileSync(model,'v22');await read();
 await assert.rejects(read(false,AbortSignal.abort()),{name:'AbortError'});
 assert.equal(calls,4);
});

test('PCM nativo mantém sobreposição e último trecho sem substituir blocos existentes',async t=>{
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pcm4-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'áudio.wav'),pcm=require('node:crypto').randomBytes(390*32000);
 const header=Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000','hex');
 header.writeUInt32LE(pcm.length+36,4);
 header.writeUInt32LE(pcm.length,40);
 fs.writeFileSync(file,Buffer.concat([header,pcm]));
 let duration;
 await recognize(dir,file,[],[],new AbortController().signal,async (n,plan)=>{assert.equal(plan.length,3);assert.equal(plan[2].offset,357);duration=n;return {backend:'test',cues:[]}});
 assert.equal(duration,390);
 const run=()=>require('./speech-cache.cjs').slice(file,[0,1,2],new AbortController().signal);
 await run();
 await assert.rejects(run());
 for(const [i,a,b] of [[0,0,183],[1,177,363],[2,357,390]]){
  const data=fs.readFileSync(path.join(dir,'bloco-'+i+'.wav'));
  assert.equal(data.readUInt32LE(40),(b-a)*32000);
  assert.ok(data.subarray(44).equals(pcm.subarray(a*32000,b*32000)));
 }
});

test('leitura nativa preserva tempos de fala e rejeita documentos malformados',async t=>{
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'asr5-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'voz.json');
 const read=()=>require('./speech-cache.cjs').transcriptions([file],new AbortController().signal);
 fs.writeFileSync(file,JSON.stringify({transcription:[{text:' Olá ',offsets:{from:1250,to:1930}}]}));
 assert.deepEqual(await read(),[[{text:'Olá',start:1.25,end:1.93}]]);
 fs.writeFileSync(file,'{}');
 await assert.rejects(read());
});

test('pré-carregamento respeita recursos, opções manuais e modo de qualidade',()=>{
 const {canOverlap}=require('./speech-cache.cjs');
 const input={ai:{provider:'ollama',model:'qwen3.5:9b'},count:1};
 const check=(change={},prefs={},duration=45,gpu=true,free=16,pressure=false,direct=false)=>canOverlap({...input,...change},prefs,duration,gpu,free*1024**3,pressure,direct);
 assert.ok(check());
 for(const args of [[{count:2}],[{quality:{mode:'maximum'}}],[{ai:{provider:'api'}}],[{},{gpuMode:'manual'}],[{},{gpuMode:'cpu'}],[{}, {},91],[{}, {},45,false],[{}, {},45,true,8],[{}, {},45,true,16,true],[{}, {},45,true,16,false,true]])assert.ok(!check(...args));
});

test('planejamento nativo preserva a cauda fracionária e rejeita duração negativa',async()=>{
 const {plan}=require('./speech-cache.cjs'),signal=new AbortController().signal;
 assert.deepEqual((await plan(180.25,signal))[1],{i:1,start:180,end:180.25,offset:177,span:3.25});
 await assert.rejects(plan(-1,signal));
});

test('chave do cache ignora threads e separa modelo, idioma, palavras e GPU',async t=>{
 const {keyOptions}=require('./speech-cache.cjs');
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'chave8-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'pcm');fs.writeFileSync(file,'a');
 const base={modelId:'large-v3',language:'pt',splitWords:false,threads:4,vulkan:true,profile:'fast',gpu:true};
 const read=change=>recognize(dir,file,[],keyOptions({...base,...change}),new AbortController().signal,
  async()=>({backend:'CPU',cues:[{start:0,end:1,text:'oi'}]}));
 await read();
 assert.equal((await read({threads:8})).cacheHit,true);
 for(const change of [{modelId:'large-v3-turbo'},{language:'auto'},{splitWords:true},{gpu:false}])
  assert.equal((await read(change)).cacheHit,undefined,JSON.stringify(change));
});

test('mudar a busca da transcrição refaz o cache',()=>{
 const {keyOptions}=require('./speech-cache.cjs');
 assert.ok(keyOptions({modelId:'large-v3'}).includes('-bs 2 -bo 2 -mc 0'));
});
