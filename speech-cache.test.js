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
