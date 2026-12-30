const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const T=require('./clip-time');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const clip=(pieces,extra={})=>({id:1,start:Math.min(...pieces.map(p=>p.start)),end:Math.max(...pieces.map(p=>p.end)),pieces,...extra});
const near=(a,b,tol=.002)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
test('velocidade do trecho muda a duração e converte os tempos dos dois lados',()=>{
  const c=clip([{id:'a',start:0,end:4,speed:2},{id:'b',start:4,end:6},{id:'c',start:6,end:8,speed:.5}]);
  assert.equal(T.duration(c),8);
  assert.deepEqual(T.toOutput(c,2),[1]);assert.deepEqual(T.toOutput(c,5),[3]);assert.deepEqual(T.toOutput(c,7),[6]);
  for(const at of [.5,2.5,5.5])near(T.toOutput(c,T.toSource(c,at).time)[0],at);
  assert.deepEqual(T.mapRange(c,0,4),[{start:0,length:2}]);
  assert.deepEqual(T.keep(clip([{id:'a',start:1,end:4}])),[{start:0,end:3,outputStart:0}],'sem ritmo nada muda no formato antigo');
});
test('a velocidade do trecho com a do corte fica entre 0,25x e 4x',()=>{
  assert.equal(T.duration(clip([{id:'a',start:0,end:8,speed:4}],{effects:{speed:2}})),4);
  assert.equal(T.duration(clip([{id:'a',start:0,end:8,speed:.25}],{effects:{speed:.5}})),16);
});
test('ao contrário e congelado',()=>{
  const c=clip([{id:'a',start:0,end:4,reverse:true},{id:'f',start:4,end:4.2,freeze:2},{id:'b',start:4,end:6}]);
  assert.equal(T.duration(c),8);
  assert.deepEqual(T.toOutput(c,1),[3]);near(T.toSource(c,1).time,3);
  near(T.toSource(c,5).time,4.1);
  assert.deepEqual(T.mapRange(c,1,2),[{start:2,length:1}]);
  // Pausas não comem o quadro congelado nem o reverso.
  assert.equal(T.duration(c,[{start:4.5,end:6}]),7.5);
});
test('curva: partes seguidas, duração coerente e ida e volta',()=>{
  const c=clip([{id:'a',start:0,end:10,curve:[1,4,.5,4,1]}]);
  const list=T.keep(c);assert.ok(list.length>4);
  assert.ok(list.every((r,i)=>!i||Math.abs(r.start-list[i-1].end)<.002&&Math.abs(r.outputStart-list[i-1].outputStart-list[i-1].length)<.002));
  assert.ok(T.duration(c)>3&&T.duration(c)<9);
  for(let at=.2;at<T.duration(c);at+=.7)near(T.toOutput(c,T.toSource(c,at).time)[0],at,.01);
});
test('valores inválidos viram trecho comum; reverso respeita 30 s',()=>{
  const [a,b,c]=T.normalize([{id:'a',start:0,end:3,speed:99,curve:'x',reverse:1},{id:'b',start:0,end:3,speed:'2',freeze:-1},{id:'c',start:0,end:3,curve:[1,9,.1,1,1]}]);
  assert.deepEqual(a,{id:'a',start:0,end:3,speed:4});assert.deepEqual(b,{id:'b',start:0,end:3});assert.deepEqual(c.curve,[1,4,.25,1,1]);
  assert.throws(()=>T.normalize([{id:'a',start:0,end:31,reverse:true}]),/30 segundos/);
  assert.equal(T.withPieces({start:0,end:9},[{id:'a',start:0,end:9,speed:2}]).pieces.length,1);
});
test('dividir uma curva mantém o ritmo dos dois lados',()=>{
  const c=clip([{id:'a',start:0,end:10,curve:[1,4,.5,4,1]}]),d=T.split(c,'a',5,'n');
  near(T.duration(d),T.duration(c),.35);
});
test('congelar no cursor divide o trecho e põe o quadro parado no meio',()=>{
  const c=T.freeze(clip([{id:'a',start:0,end:10,speed:2}]),'a',4,2,['x','y']);
  assert.equal(T.duration(c),7);assert.equal(c.pieces.length,3);assert.equal(c.pieces[1].freeze,2);assert.equal(c.pieces[1].speed,undefined);
  assert.equal(T.pieces(T.freeze(clip([{id:'a',start:0,end:10}]),'a',0,1,['x','y'])).length,2);
});
test('juntar, passagens e recorte da prévia respeitam o ritmo',()=>{
  const {joinSelections}=require('./project-store'),X=require('./transitions');
  assert.deepEqual(joinSelections({id:1,...clip([{id:'a',start:0,end:4,speed:2}])},{id:2,start:4,end:6}).pieces.map(p=>p.speed),[2,undefined]);
  const c=clip([{id:'a',start:0,end:4,reverse:true,speed:4},{id:'b',start:4,end:8,transition:{type:'fade',seconds:3}}]);
  const [t]=X.list(c);assert.equal(t.at,1);assert.equal(t.seconds,.5);assert.ok(t.from<.1);
  assert.deepEqual(X.fromKeep(c,T.keep(c)),[t]);
  const e=T.excerpt(clip([{id:'a',start:0,end:40,speed:4},{id:'b',start:40,end:80}]),30,10).clip;
  assert.equal(T.duration(e),10);
  near(T.duration(T.excerpt(clip([{id:'a',start:0,end:20,speed:2},{id:'b',start:20,end:40}]),10,10).clip),10);
});
test('expressões da exportação seguem o ritmo',()=>{
  const R=require('./clip-render-effects'),M=require('./editor-layout'),S=require('./tracks5');
  const c=clip([{id:'a',start:0,end:4,speed:2},{id:'b',start:4,end:8,reverse:true}]),keep=T.keep(c);
  const clock=R.sourceClock(keep,0,1);
  const run=t=>Function('t','return '+clock.replace(/if\(lt\(([^,]+),([^)]+)\),/g,'__if($1<$2,').replace(/__if/g,'(function(a,b,c){return a?b:c})'))(t);
  near(run(1),2);near(run(3),7);
  assert.ok(M.faceCropFilter([[0,.2,.5],[8,.8,.5]],0,keep).includes('2.000000'));
  const parts=S.segments({start:0,end:8,offset:0,linked:true},6,keep,1);
  assert.deepEqual(parts.map(p=>[p.start,p.length,p.rate]),[[0,2,2],[2,4,1]]);
});
test('FFmpeg de verdade: ritmo, congelado e reverso no quadro certo',noTool,async t=>{
  const S=require('./clip-source'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-ritmo-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ff=args=>execFileSync(ffmpeg,['-v','error',...args],{cwd:dir,windowsHide:true,maxBuffer:3e8});
  // O brilho conta o tempo: 20 por segundo.
  ff(['-f','lavfi','-i','color=black:160x90:r=30:d=9,format=gray,geq=lum=16+20*T,format=yuv420p','-f','lavfi','-i','sine=440:d=9','-c:v','libx264','-crf','1','-g','30','-c:a','aac','fonte.mp4']);
  const c=clip([{id:'a',start:0,end:4,speed:2},{id:'r',start:4,end:7,reverse:true},{id:'f',start:7,end:7.2,freeze:1},{id:'b',start:7,end:8,speed:.25},{id:'k',start:1,end:3,curve:[1,2,4,2,1]}]),keep=T.keep(c);
  const plan=await S.prepare({file:'fonte.mp4',clipStart:0,keep,folder:dir,base:'x',ffmpeg,runVideo:async(_,args)=>ff(args.filter(a=>a!=='-v'&&a!=='error'))});
  ff([...plan.before,'-filter_complex',S.trimParts(plan.cuts).join(';'),'-map','[vc]','-map','[ac]','-r','30','-c:v','libx264','-crf','1','-c:a','aac','fim.mp4']);
  const luma=at=>ff(['-ss',at.toFixed(3),'-i','fim.mp4','-frames:v','1','-vf','scale=1:1','-pix_fmt','gray','-f','rawvideo','-'])[0];
  const raw=at=>ff(['-ss',at.toFixed(3),'-i','fonte.mp4','-frames:v','1','-vf','scale=1:1','-pix_fmt','gray','-f','rawvideo','-'])[0];
  for(const at of [.5,1.5,2.5,4,5.5,7,9])near(luma(at),raw(at>5&&at<6?7:T.toSource(c,at).time),4);
  const probe=JSON.parse(execFileSync(path.join(__dirname,'tools','ffprobe.exe'),['-v','error','-show_entries','stream=duration','-of','json','fim.mp4'],{cwd:dir,windowsHide:true}));
  for(const s of probe.streams)near(Number(s.duration),T.duration(c),.1);
});
test('no reverso, esquerda e direita seguem o que se vê; congelar no fim cabe no vídeo',()=>{
  const c=clip([{id:'a',start:0,end:8,reverse:true}]);
  assert.deepEqual([T.cutLeft(c,'a',6).start,T.cutLeft(c,'a',6).end],[0,6]);
  assert.deepEqual([T.cutRight(c,'a',2).start,T.cutRight(c,'a',2).end],[2,8]);
  const f=T.freeze(clip([{id:'a',start:0,end:8}]),'a',7.95,3,['x','y'],8);assert.ok(f.end<=8&&f.pieces.some(p=>p.freeze===3));
});
test('trocar o ritmo de um trecho',()=>{
  const c=clip([{id:'a',start:0,end:4,speed:2},{id:'b',start:4,end:8,transition:{type:'fade',seconds:1}}]);
  assert.deepEqual(T.setPace(c,'a',{curve:[1,2,4,2,1]}).pieces[0],{id:'a',start:0,end:4,curve:[1,2,4,2,1]});
  assert.equal(T.setPace(c,'b',{speed:4}).pieces[1].transition.type,'fade');
  assert.throws(()=>T.setPace(clip([{id:'a',start:0,end:40}]),'a',{reverse:true}),/30 segundos/);
  const f=T.setPace(T.freeze(c,'a',2,2,['x','y']),'x',{freeze:8});assert.ok(Math.abs(T.duration(f)-14)<.002);assert.equal(f.pieces[1].end-f.pieces[1].start,.5);
});
