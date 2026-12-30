const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const asset='11111111-1111-4111-8111-111111111111',asset2='22222222-2222-4222-8222-222222222222';
const tool=name=>path.join(__dirname,'tools',name+'.exe');
const run=async(bin,args,line,_n,cwd)=>{const out=execFileSync(bin,args,{encoding:'utf8',cwd});out.split('\n').filter(Boolean).forEach(v=>line?.(v))};
const folder=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-audio-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir};
const loud=(file,from,to)=>Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync(ffmpeg,['-hide_banner','-ss',String(from),'-t',String(to-from),'-i',file,'-af','volumedetect','-f','null','-'],{encoding:'utf8'}).stderr)[1]);

test('fala: frases próximas viram um trecho só, no tempo final',()=>{
  const D=require('./duck');
  assert.deepEqual(D.merge([[3,4],[0,1],[1.4,2],[3.5,5]]),[[0,2],[3,5]]);
  const keep=[{start:0,end:4,outputStart:0},{start:10,end:14,outputStart:4,length:2}];
  assert.deepEqual(D.speech([{start:101,end:102},{start:105,end:106},{start:110,end:114}],keep,100,1),[[1,2],[4,6]]);
  assert.deepEqual(D.speech([{start:102,end:104}],keep,100,2),[[1,2]]);
  assert.equal(D.level([[1,2]],.8,1.5),1-.8);assert.equal(D.level([[1,2]],.8,5),1);assert.ok(Math.abs(D.level([[1,2]],.8,.875)-.6)<1e-9);
  assert.equal(D.filter([],.8),'');
});
test('faixas: abaixar na fala e voz são opcionais e validados',()=>{
  const T=require('./tracks5'),base={asset,kind:'audio',start:0,end:4};
  assert.equal('duck' in T.normalize([base])[0],false);assert.equal('voice' in T.normalize([base])[0],false);
  assert.equal(T.normalize([{...base,duck:.7,voice:true}])[0].duck,.7);assert.equal(T.normalize([{...base,voice:true}])[0].voice,true);
  assert.throws(()=>T.normalize([{...base,duck:3}]),/Valor inválido/);
});
test('FFmpeg de verdade: a música abaixa na fala e na narração, e volta depois',noTool,async t=>{
  const dir=folder(t),file=path.join(dir,'v.mp4'),music=path.join(dir,'m.wav'),voice=path.join(dir,'n.wav');
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c=black:s=64x64:r=10:d=8','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-shortest','-c:v','libx264','-preset','ultrafast','-c:a','aac',file]);
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=440:duration=8',music]);
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=mono','-t','1',voice]);
  await require('./tracks5').render({file,tool,runVideo:run,duration:8,keep:[{start:0,end:8,outputStart:0}],horizontal:false,resolve:a=>a===asset?music:voice,speech:[[2,3]],
    tracks:[{asset,kind:'audio',start:0,end:8,duck:.75},{asset:asset2,kind:'audio',start:5,end:6,voice:true}]});
  const full=loud(file,.5,1.5),low=loud(file,2.2,2.9),back=loud(file,3.6,4.5),again=loud(file,5.2,5.9);
  assert.ok(Math.abs(full-low-12)<1,`${full} ${low}`);assert.ok(Math.abs(full-back)<.5,String(back));assert.ok(Math.abs(full-again-12)<1,String(again));
});
test('áudio separado: aponta para o vídeo do corte e serve só como áudio',noTool,async t=>{
  const dir=folder(t),file=path.join(dir,'v.mp4');
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c=black:s=64x64:r=10:d=2','-f','lavfi','-i','sine=duration=2','-shortest',file]);
  const project={phase:'review',record:{id:'p'}},M=require('./studio-model');
  const media=await M.register(project,'p',file,run,tool,()=>project,()=>{},'audio');
  assert.equal(media.kind,'audio');assert.equal(M.resolve(project.record,media.asset),file);
});
test('narração: grava em arquivo próprio do projeto e recusa lixo',noTool,async t=>{
  const dir=folder(t),raw=path.join(dir,'x.webm'),out=path.join(dir,'projeto');
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','sine=duration=2','-c:a','libopus',raw]);
  const M=require('./studio-model'),project={phase:'review',record:{id:'p'}},bytes=fs.readFileSync(raw);
  const media=await M.narrate(project,'p',bytes,out,run,tool,()=>project,()=>{});
  assert.equal(media.kind,'audio');assert.ok(Math.abs(media.duration-2)<.1);assert.match(media.name,/^Narração/);
  assert.equal(fs.readdirSync(out).length,1);
  await assert.rejects(M.narrate(project,'p',Buffer.from('oi'),out,run,tool,()=>project,()=>{}));
  await assert.rejects(M.narrate(project,'outro',bytes,out,run,tool,()=>project,()=>{}));
  assert.equal(fs.readdirSync(out).length,1);
});
test('legenda animada: cor na palavra falada e entrada, só quando pedidas',()=>{
  const C=require('./captions-render'),cue={text:'um dois',start:0,end:2};
  assert.equal('highlight' in C.normalize([cue])[0],false);
  assert.throws(()=>C.normalize([{...cue,highlight:'red'}]));assert.throws(()=>C.normalize([{...cue,effect:'x'}]));
  const ass=C.script(C.normalize([{...cue,highlight:'#ff0000',effect:'pop'}]).map(c=>({...c,words:[{start:0,end:.5},{start:.5,end:2}]})),1080,1920);
  assert.match(ass,/\\t\(500,501,\\1c&H0000FF&\)[^}]*\}dois/i);assert.match(ass,/\\fscx70/);
  assert.doesNotMatch(C.script(C.normalize([cue]),1080,1920),/\\t\(/);
});
test('modelos: guarda só o visual, aplica limites e apaga',t=>{
  const T=require('./templates'),file=path.join(folder(t),'modelos.json');
  assert.deepEqual(T.list(file),[]);
  T.save(file,{kind:'caption',name:' Meu ',data:{text:'segredo',font:'Impact',size:8,color:'#ffffff',outline:3,background:false,y:70,highlight:'#ff0000',effect:'fade'}});
  const all=T.save(file,{kind:'text',name:'Título',data:{text:'segredo',style:'card',size:9,color:'#ffffff',x:50,y:20,opacity:80,anim:{in:{type:'zoom',seconds:.4}},start:3,end:4}});
  assert.equal(all.length,2);assert.equal(all[0].name,'Meu');assert.doesNotMatch(fs.readFileSync(file,'utf8'),/segredo|"start"/);
  assert.equal(all[0].data.highlight,'#ff0000');assert.equal(all[1].data.anim.in.type,'zoom');
  assert.throws(()=>T.save(file,{kind:'caption',name:'',data:{}}));assert.throws(()=>T.save(file,{kind:'x',name:'a',data:{}}));
  assert.equal(T.remove(file,all[0].id).length,1);
  fs.writeFileSync(file,'{quebrado');assert.deepEqual(T.list(file),[]);
});
