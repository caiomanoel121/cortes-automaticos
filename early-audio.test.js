'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const early=require('./early-audio');
test('o áudio vem antes só quando ajuda',()=>{
  const base={duration:1800,kick:false,segments:null};
  assert.equal(early.worth(base),true);
  assert.equal(early.worth({...base,duration:90}),false,'vídeo curto baixa inteiro de uma vez');
  assert.equal(early.worth({...base,kick:true}),false);
  assert.equal(early.worth({...base,segments:[{}]}),false,'transcrição pronta não precisa de áudio');
});
test('o vídeo em segundo plano para junto com o trabalho e o erro só aparece para quem espera',async()=>{
  const job=new AbortController();let seen;
  const pending=early.background(job.signal,signal=>new Promise((_,reject)=>{seen=signal;signal.addEventListener('abort',()=>reject(Error('parado')))}));
  assert.equal(pending.done(),false);
  await pending.stop();
  assert.equal(seen.aborted,true);assert.equal(pending.done(),true);
  await assert.rejects(pending.wait(),/parado/);
  const linked=early.background(job.signal,signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelado')))));
  job.abort();await assert.rejects(linked.wait(),/cancelado/);
});
test('trechos baixam dois por vez, cada um com o próprio processo',async()=>{
  let now=0,most=0;const order=[];
  const work=early.sections([1,2,3,4,5],2,async n=>{most=Math.max(most,++now);await new Promise(r=>setTimeout(r,5));now--;order.push(n)},new AbortController().signal);
  await work;assert.equal(most,2);assert.equal(order.length,5);
  most=0;await early.sections([1,2],1,async()=>{most=Math.max(most,++now);await null;now--},new AbortController().signal);assert.equal(most,1);
  await assert.rejects(early.sections([1,2],2,async n=>{if(n===2)throw Error('falhou')},new AbortController().signal),/falhou/);
});
test('um trecho recusado em dupla é repetido sozinho',async()=>{
  let now=0;const tries={};
  await early.sections([1,2,3],2,async n=>{now++;const alone=now===1;tries[n]=(tries[n]||0)+1;await new Promise(r=>setTimeout(r,5));now--;if(n===2&&tries[n]===1)throw Error('403');if(tries[n]===2)assert.ok(alone)},new AbortController().signal);
  assert.deepEqual(tries,{1:1,2:2,3:1});
});
test('um só baixador entrega o áudio, avisa e segue com o vídeo',()=>{
  const args=early.downloadArgs('C:/pasta');
  assert.equal(args[args.indexOf('-f')+1],'ba,bv*');
  const seen=[],read=early.reader({onAudio:id=>seen.push('audio '+id),onVideo:id=>seen.push('video '+id),onPercent:(kind,p)=>seen.push(kind+' '+p)});
  for(const line of ['[download]  50.0% of 10MiB','CORTES_PARTE none 251-4','[download]  25.5% of 90MiB','CORTES_PARTE av01.0.05 398'])read(line);
  assert.deepEqual(seen,['audio 50.0','audio 251-4','video 25.5','video 398']);
});
test('o servidor usa o áudio cedo e espera o vídeo antes da revisão',()=>{
  const s=require('node:fs').readFileSync('server.js','utf8');
  assert.match(s,/earlyAudio\.worth\(/);assert.match(s,/await pendingVideo\.wait\(\)/);assert.match(s,/await pendingVideo\?\.stop\(\)/);
  assert.ok(s.indexOf('await pendingVideo.wait()')<s.indexOf("await screenProposals(record,runVideo"));
  assert.match(require('./package.json').build.files.join(),/early-audio\.js/);
});
test('Kick começa pela menor qualidade quando há mais de uma',()=>{
  const {worth,downloadArgs,reader}=require('./early-audio');
  const base={duration:1800,kick:true};
  assert.equal(worth({...base,formats:[{height:160},{height:1080}]}),true);
  assert.equal(worth({...base,formats:[{height:1080}]}),false);
  assert.ok(downloadArgs('C:/p',true).includes('w[height<=360]/w,b'));
  const seen=[];
  const read=reader({onAudio:id=>seen.push('som '+id),onVideo:id=>seen.push('video '+id),onPercent(){}});
  read('CORTES_PARTE avc1 160p');read('CORTES_PARTE avc1 1080p60');
  assert.deepEqual(seen,['som 160p','video 1080p60']);
});
