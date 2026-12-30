const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const FX=require('./clip-effects'),S=require('./editor-store'),X=require('./text-cut'),T=require('./clip-time'),M=require('./motion'),R=require('./clip-render-effects');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe');
let n=0;const id=()=>'n'+(++n);
test('revisão 0.9.0: corte sem efeitos não derruba o editor',()=>{assert.equal(FX.hasVisual(null),false);assert.equal(FX.hasVisual(undefined),false);});
test('revisão 0.9.0: voltar ao corte inteiro e tirar a transição chegam ao servidor',()=>{
  const {clips:[c]}=JSON.parse(JSON.stringify(S.payload({id:'p',clips:[{id:1,start:0,end:9}]})));
  assert.equal(c.pieces,null);assert.equal(c.transition,null);
  assert.equal(T.normalize(null),undefined);assert.equal(T.normalizeTransition(null),undefined);
});
test('revisão 0.9.0: 200 trechos com volume animado ainda exportam',{skip:!fs.existsSync(ffmpeg)},()=>{
  const ranges=Array.from({length:200},(_,i)=>({start:i*.2,end:i*.2+.1,outputStart:i*.1})),clock=R.sourceClock(ranges,0,1);
  const at=t=>{const out=execFileSync(ffmpeg,['-v','info','-f','lavfi','-i',"aevalsrc='("+clock+")/100':d=20:s=1000",'-af','atrim='+t+':'+(t+.002)+',astats=metadata=0','-f','null','-'],{stdio:['ignore','ignore','pipe'],windowsHide:true});return out;};
  assert.doesNotThrow(()=>at(1));
  const js=t=>Function('t','lt','iff','return '+clock.replace(/\bif\(/g,'iff('))(t,(a,b)=>a<b,(a,b,c)=>a?b:c);
  for(const t of [.05,3.05,19.95])assert.ok(Math.abs(js(t)-(Math.floor(t*10+1e-6)*.2+t%.1))<.002,t+' '+js(t));
});
test('revisão 0.9.0: "há" e "à" não são hesitação; "hã" e "hum" são',()=>{
  const found=t=>X.suggest({id:1,start:0,end:9},[{start:1,end:1.4,text:t},{start:1.5,end:2,text:'casa'}]).map(s=>s.type);
  for(const t of ['há','Há,','à','é'])assert.deepEqual(found(t),[],t);
  for(const t of ['hã','hum...','ahn','ééé'.normalize('NFD')&&'eh'])assert.deepEqual(found(t),['filler'],t);
});
test('revisão 0.9.0: trazer uma palavra não traz a vizinha apagada',()=>{
  const list=['a','um','b','c'].map((text,i)=>({text,start:i*.3+1,end:i*.3+1.25})),c={id:1,start:0,end:9};
  const back=X.restore(X.cut(c,list,[1,2],id),list,[2],id);
  assert.deepEqual(list.map(t=>X.isOut(back,t)),[false,true,false,false]);
});
test('revisão 0.9.0: apagar a primeira palavra mantém a transição; o reverso mantém a ordem',()=>{
  const enter={type:'fade',seconds:.5},c={id:1,start:0,end:9,pieces:[{id:'a',start:5,end:9},{id:'b',start:0,end:4,transition:enter}]};
  const cut=X.cut(c,[{start:0,end:.5,text:'a'},{start:.6,end:1,text:'b'}],[0],id);
  assert.deepEqual(cut.pieces[1].transition,enter);
  const r=X.cut({id:1,start:0,end:9,pieces:[{id:'a',start:0,end:9,reverse:true}]},[{start:1,end:1.5,text:'a'},{start:4,end:5,text:'b'}],[1],id);
  assert.ok(r.pieces[0].start>r.pieces[1].start&&r.pieces.every(p=>p.reverse));
});
test('revisão 0.9.0: animação não cancela "Mover em linha reta"',()=>{
  const nodes=M.nodes({x:10,y:20,toX:90,toY:20,animate:true,size:10,opacity:100,rotate:0,anim:{in:{type:'fade',seconds:.4}}},'overlay',4);
  assert.ok(Math.abs(nodes.x.f(2)-.5)<.001);assert.ok(Math.abs(nodes.x.f(4)-.9)<.001);assert.ok(!nodes.x.fixed);
});
test('revisão 0.9.0: "Ver resultado" mantém a transição entre trechos',()=>{
  const c={id:1,start:0,end:60,pieces:[{id:'a',start:0,end:30},{id:'b',start:30,end:60,transition:{type:'zoom',seconds:1}}]};
  assert.deepEqual(T.excerpt(c,30,10).clip.pieces.map(p=>p.transition?.type),[undefined,'zoom']);
});
test('revisão 0.9.0: dividir trecho curto e congelar dentro dele',()=>{
  const c={id:1,start:0,end:5,pieces:[{id:'a',start:0,end:.6},{id:'b',start:1,end:5}]};
  assert.equal(T.freeze(c,'a',.3,1,['x','y']).pieces.length,4);
});
test('revisão 0.9.0: camada que surge de opacidade 0 e faixa com um só ponto de volume são exportadas',()=>{
  const vm=require('node:vm'),source=fs.readFileSync('server.js','utf8').replace(/\r\n/g,'\n'),at=source.indexOf('function stageClipLayers');
  const context={path,fs:{writeFileSync(){},existsSync:()=>true},motion:M,editorAsset:()=>'x.png',editorEffects:FX};
  vm.runInNewContext(source.slice(at,source.indexOf('\nfunction ',at+5)),context);
  const layer={kind:'image',asset:'x',opacity:0,x:5,y:5,size:5,start:0,end:3,keys:{opacity:[{t:0,v:0},{t:1,v:100}]}};
  assert.equal(context.stageClipLayers({overlays:[layer,{...layer,keys:undefined}]},'p','a.srt').layers.length,1);
});
test('revisão 0.9.0: um ponto de volume vale na faixa inteira',{skip:!fs.existsSync(ffmpeg)},async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cortes-rev-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const run=(exe,args)=>execFileSync(exe,args,{cwd:dir,windowsHide:true,maxBuffer:1e8,stdio:['ignore','pipe','pipe']});
  const silent=path.join(dir,'v.mp4'),tone=path.join(dir,'t.wav');
  run(ffmpeg,['-v','error','-f','lavfi','-i','color=black:160x90:d=2','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-c:a','aac',silent]);
  run(ffmpeg,['-v','error','-f','lavfi','-i','sine=440:d=2',tone]);
  const track={id:'a',asset:'11111111-1111-1111-1111-111111111111',kind:'audio',name:'t',start:0,end:2,offset:0,volume:1,keys:{volume:[{t:0,v:0,ease:'linear'}]}};
  await require('./tracks5').render({file:silent,tracks:[track],duration:2,speed:1,keep:[{start:0,end:2,outputStart:0}],horizontal:true,resolve:()=>tone,
    tool:x=>path.join(__dirname,'tools',x+'.exe'),runVideo:async(exe,args,line)=>{for(const l of run(exe,args).toString().split('\n'))line?.(l);}});
  const raw=run(ffmpeg,['-v','error','-i',silent,'-ac','1','-f','s16le','-']);let peak=0;for(let i=0;i<raw.length;i+=2)peak=Math.max(peak,Math.abs(raw.readInt16LE(i)));
  assert.ok(peak<60,String(peak));
});
