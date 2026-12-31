'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8'),sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-013-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir};

test('fila: falta de chave ou de IA pausa em vez de marcar todos com erro',()=>{
  const {refusal}=require('./project-queue');
  assert.deepEqual(refusal(400,{error:'Salve a chave.',code:'ai'}),{state:'waiting',error:'Salve a chave.',pause:true});
  assert.deepEqual(refusal(400,{error:'Link ruim.'}),{state:'error',error:'Link ruim.',pause:false});
  assert.match(read('server.js'),/catch\(error\)\{return respond\(400,\{error:error\.message,code:'ai'\}\)\}/);
});
test('vídeo sem som é explicado em português',()=>{
  const {friendlyAudioError}=require('./clip-checks');
  assert.match(friendlyAudioError(new Error('Output file #0 does not contain any stream Código de saída: 1.')).message,/não tem som/);
  assert.match(friendlyAudioError(new Error('Output file does not contain any stream')).message,/não tem som/);
  const other=new Error('No space left on device');assert.equal(friendlyAudioError(other),other);
});
test('edição feita durante um processamento continua pendente e é gravada depois',async()=>{
  const {createStore}=require('./editor-store');
  let blocked=true;const saved=[],timers=[];
  const store=createStore({save:async p=>{if(blocked)return false;saved.push(p)},structural:async()=>({}),setTimer:(fn,ms)=>timers.push([fn,ms]),clearTimer(){}});
  store.open({id:'a',clips:[{id:1,start:0,end:9,title:'x'}]});
  store.edit('Título',p=>{p.clips[0].title='novo'});
  await store.flush();
  assert.equal(saved.length,0);assert.notEqual(store.saveState,'saved');
  const before=timers.length;assert.ok(before>0);
  blocked=false;await timers.at(-1)[0]();await store.flush();
  assert.equal(saved.length,1);assert.equal(store.saveState,'saved');
});
test('erro de preenchimento em Criar não vira notificação',()=>{
  const pilot=read('pilot-ui.js');
  assert.doesNotMatch(pilot,/create-error/);assert.match(pilot,/notice\(text\)/);
  assert.match(read('app.js'),/pilotUI\?\.notice\(job\.message\)/);
});
test('o pacote confere os próprios componentes, não os do PC de quem programou',async t=>{
  const dir=temp(t),tools=path.join(dir,'tools');fs.mkdirSync(path.join(tools,'whisper/Release'),{recursive:true});
  fs.writeFileSync(path.join(tools,'node.exe'),'um');fs.writeFileSync(path.join(tools,'whisper/Release/a.dll'),'dois');
  const {writeManifest}=require('./scripts/tools-manifest.cjs'),{auditTools,readManifest}=require('./maintenance');
  writeManifest(dir);
  const manifest=readManifest(dir);
  assert.deepEqual(manifest,{'node.exe':sha('um'),'whisper/Release/a.dll':sha('dois')});
  assert.deepEqual(await auditTools(tools,manifest),[]);
  fs.writeFileSync(path.join(tools,'node.exe'),'outro');assert.deepEqual(await auditTools(tools,manifest),['node.exe']);
  assert.equal(readManifest(path.join(dir,'nada')),require('./tool-manifest'));
  assert.match(read('scripts/pack-rescue.cjs'),/writeManifest\(folder\)/);
  assert.match(read('scripts/validate-windows-release.js'),/tools-manifest\.json/);
});

const site=(file,{sum=sha(file),tag='2027.01.01'}={})=>async url=>{
  url=String(url);
  if(url.endsWith('/releases/latest'))return new Response(null,{status:302,headers:{location:'https://github.com/yt-dlp/yt-dlp/releases/tag/'+tag}});
  if(url.endsWith('/'+tag+'/SHA2-256SUMS'))return new Response('00 yt-dlp\n'+sum+'  yt-dlp.exe\n');
  if(url.endsWith('/'+tag+'/yt-dlp.exe'))return new Response(file);
  return new Response('',{status:404});
};
test('baixador: só procura versão nova quando o erro é de versão antiga',()=>{
  const {outdated}=require('./downloader-update');
  for(const text of ['ERROR: [youtube] abc: Unable to extract player response','Signature extraction failed: Some formats may be missing','HTTP Error 403: Forbidden','nsig extraction failed','please report this issue on https://github.com/yt-dlp/yt-dlp/issues'])assert.equal(outdated(text),true,text);
  for(const text of ['Sign in to confirm you’re not a bot','Private video','Video unavailable','No space left on device','getaddrinfo failed'])assert.equal(outdated(text),false,text);
});
test('baixador: confere, guarda e usa a versão nova; volta à do pacote quando o app é atualizado',async t=>{
  const dir=temp(t),bundled=path.join(dir,'yt-dlp.exe'),folder=path.join(dir,'novo');fs.writeFileSync(bundled,'antigo');
  const u=require('./downloader-update').create({folder,bundled:()=>bundled});
  assert.equal(u.current(),bundled);
  const fresh=await u.update({fetch:site('novo binario')});
  assert.equal(fs.readFileSync(fresh,'utf8'),'novo binario');assert.equal(u.current(),fresh);
  assert.equal(require('./downloader-update').create({folder,bundled:()=>bundled}).current(),fresh,'vale depois de reabrir');
  fs.writeFileSync(bundled,'pacote mais novo');assert.equal(u.current(),bundled);
});
test('baixador: arquivo adulterado, sem internet ou já atual mantêm o que funciona',async t=>{
  const dir=temp(t),bundled=path.join(dir,'yt-dlp.exe');fs.writeFileSync(bundled,'antigo');
  const make=name=>require('./downloader-update').create({folder:path.join(dir,name),bundled:()=>bundled});
  for(const [name,fetch] of [['a',site('virus',{sum:sha('outro')})],['b',async()=>{throw Error('offline')}],['c',site('antigo')],['d',async()=>new Response(null,{status:302,headers:{location:'https://exemplo.com/releases/tag/1'}})]]){
    const u=make(name);assert.equal(await u.update({fetch}),null,name);assert.equal(u.current(),bundled,name);
    assert.deepEqual(fs.existsSync(path.join(dir,name))?fs.readdirSync(path.join(dir,name)).filter(f=>/exe|tmp/.test(f)):[],[],name);
  }
});
test('baixador: falhou por versão antiga, atualiza e tenta uma vez só',async t=>{
  const dir=temp(t),bundled=path.join(dir,'yt-dlp.exe');fs.writeFileSync(bundled,'antigo');
  const u=require('./downloader-update').create({folder:path.join(dir,'n'),bundled:()=>bundled}),used=[];
  const run=async exe=>{used.push(path.basename(path.dirname(exe)));if(exe===bundled)throw Error('Unable to extract x');return 'ok'};
  assert.equal(await u.attempt(run,{fetch:site('novo')}),'ok');assert.equal(used.length,2);
  await assert.rejects(u.attempt(async()=>{used.push('x');throw Error('Unable to extract y')},{fetch:site('novo')}),/extract y/);assert.equal(used.length,3);
  const aborted=AbortSignal.abort(new Error('cancelado'));
  await assert.rejects(u.attempt(async()=>{throw Error('Unable to extract')},{signal:aborted,fetch:()=>assert.fail('não baixa')}),/cancelado|extract/);
});

test('pouca memória livre nunca impede de gerar: usa a IA mais leve',async()=>{
  const {lighter}=require('./model-engine.cjs');
  const item=(id,bytes,installed)=>({id,bytes,installed});
  const fits=limit=>async id=>({model:id,limited:({big:7,mid:5,'qwen3.5:4b':4})[id]>limit});
  const big=item('big',7,true),mid=item('mid',5,true),light=item('qwen3.5:4b',4,false);
  const pick=async(list,limit)=>{const r=await lighter(list[0],list,fits(limit));return [r.model,Boolean(r.limited),Boolean(r.notice)]};
  assert.deepEqual(await pick([big,mid,light],6),['mid',false,true],'a instalada que cabe vem antes');
  assert.deepEqual(await pick([big,light],5),['qwen3.5:4b',false,true],'sem outra instalada, baixa a leve');
  assert.deepEqual(await pick([big,mid,light],1),['mid',false,true],'nada cabe: tenta a menor já instalada');
  assert.deepEqual(await pick([{...big,installed:false},light],1),['qwen3.5:4b',false,true]);
  assert.deepEqual(await pick([big],1),['big',false,true]);
  const server=require('node:fs').readFileSync('server.js','utf8');
  assert.doesNotMatch(server,/modelPlan\.limited/);
});

test('quem insiste na IA mais forte recebe a escolha, com aviso',async()=>{
  const {underPressure}=require('./model-engine.cjs');
  const list=[{id:'qwen3.5:9b',bytes:7e9,installed:true},{id:'qwen3.5:4b',bytes:3e9,installed:true}],wanted=list[0];
  const ask=async id=>({model:id,limited:id===wanted.id}),low=await ask(wanted.id);
  const strong=await underPressure(low,{strong:true,manual:false,wanted,list,ask});
  assert.equal(strong.model,wanted.id);assert.equal(strong.memory,'strong');assert.match(strong.notice,/lento/);
  const light=await underPressure(low,{strong:false,manual:false,wanted,list,ask});
  assert.equal(light.model,'qwen3.5:4b');assert.equal(light.memory,'light');
  const own=await underPressure(low,{strong:false,manual:true,wanted,list,ask});
  assert.equal(own.model,wanted.id);assert.match(own.notice,/lento/,'escolha manual também avisa');
  assert.equal((await underPressure({model:'x',limited:false},{strong:true})).notice,undefined);
});

test('abrir ou localizar um projeto não espera a IA terminar de ligar',()=>{
  const code=require('node:fs').readFileSync(require('node:path').join(__dirname,'server.js'),'utf8');
  for(const start of ["if (action === 'locate') {","if (action === 'manual') {","if (action === 'open' || action === 'editor') {"]){
    const at=code.indexOf(start);assert.ok(at>0,start);
    assert.match(code.slice(at,at+420),/server\.isBusy\(\{aiStarting:false\}\)/,start);
  }
});
