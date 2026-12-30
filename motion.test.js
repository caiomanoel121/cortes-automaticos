const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const M=require('./motion');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
// Avaliador pequeno das funções do FFmpeg que o módulo usa.
const evaluate=(s,u)=>new Function('U','clip','lt','gte','sin','PI','iff','return '+s.replace(/\bif\(/g,'iff('))(u,(n,a,b)=>Math.max(a,Math.min(b,n)),(a,b)=>+(a<b),(a,b)=>+(a>=b),Math.sin,Math.PI,(c,a,b)=>c?a:b);
const item=extra=>({kind:'image',x:50,y:50,size:20,opacity:100,start:10,end:14,...extra});

test('a conta da prévia e a do FFmpeg são a mesma',()=>{
  const all=item({keys:{x:[{t:1,v:20,ease:'in'},{t:2,v:80,ease:'both'},{t:3,v:40}],size:[{t:0,v:10,ease:'out'},{t:4,v:40}],opacity:[{t:0,v:0},{t:1,v:100}],rotate:[{t:0,v:0},{t:4,v:90}]},
    anim:{in:{type:'spin',seconds:.5},out:{type:'rise',seconds:.4},loop:'shake'}});
  for(const name of ['x','y','scale','rotate','opacity'])for(let u=-.5;u<=4.5;u+=.13){
    const node=M.nodes(all,'overlay',4)[name];
    assert.ok(Math.abs(node.f(u)-evaluate(node.s,u))<1e-6,name+' '+u);
  }
});
test('keyframes: antes do primeiro e depois do último o valor fica parado',()=>{
  const x=M.nodes(item({keys:{x:[{t:1,v:20},{t:2,v:80}]}}),'overlay',4).x;
  assert.deepEqual([0,1,1.5,2,9].map(u=>+x.f(u).toFixed(3)),[.2,.2,.5,.8,.8]);
  const soft=ease=>+M.nodes(item({keys:{x:[{t:0,v:0,ease},{t:1,v:100}]}}),'overlay',4).x.f(.25).toFixed(4);
  assert.deepEqual(['linear','in','out','both'].map(soft),[.25,.0625,.4375,.1563]);
});
test('sem movimento o item não muda e não pede conta por quadro',()=>{
  assert.equal(M.isMoving(item()),false);
  assert.equal(M.isMoving(item({keys:{x:[]},anim:{in:{type:'nada'}}})),false);
  assert.equal(M.isMoving(item({rotate:15})),true);
  const n=M.nodes(item(),'overlay',4);assert.deepEqual([n.x.f(1),n.scale.f(1),n.rotate.f(1),n.opacity.f(1)],[.5,1,0,1]);
});
test('pôr, trocar, tirar e deslocar pontos',()=>{
  const t=item();
  M.setKey(t,'x',1,20);M.setKey(t,'x',.2,5);M.setKey(t,'x',1.01,30,'in');
  assert.deepEqual(t.keys.x,[{t:.2,v:5,ease:'linear'},{t:1,v:30,ease:'in'}]);
  assert.equal(M.valueAt(t,'x',1),30);assert.equal(M.keyAt(t,'x',1.02).v,30);assert.equal(M.keyAt(t,'x',.6),undefined);
  M.shift(t,-.5);
  // O ponto que saiu vira o valor exato do novo início.
  assert.deepEqual(t.keys.x.map(k=>k.t),[0,.5]);assert.ok(Math.abs(t.keys.x[0].v-14.375)<.01);
  M.removeKey(t,'x',.5);M.removeKey(t,'x',0);assert.equal(t.keys,undefined);
});
test('entrada mais saída nunca passam do tamanho do item',()=>{
  const n=M.nodes(item({anim:{in:{type:'fade',seconds:3},out:{type:'fade',seconds:3}}}),'overlay',2).opacity;
  assert.deepEqual([n.f(0),n.f(1),n.f(2)],[0,1,0]);
});
test('valores ruins são descartados e os desconhecidos não viram movimento',()=>{
  const clean=M.normalize({keys:{x:[{t:1,v:NaN},{t:-2,v:1},{t:2,v:900,ease:'zzz'}],nada:[{t:1,v:1}]},anim:{in:{type:'fade',seconds:99},loop:'zzz'}},'overlay');
  assert.deepEqual(clean,{keys:{x:[{t:2,v:100,ease:'linear'}]},anim:{in:{type:'fade',seconds:5}}});
  assert.deepEqual(M.normalize({},'overlay'),{});
});
function video(t,args,size=[320,180]){
  const raw=execFileSync(ffmpeg,['-v','error',...args,'-f','rawvideo','-pix_fmt','gray','-'],{windowsHide:true,maxBuffer:3e8});
  const n=size[0]*size[1];
  return at=>{const f=raw.subarray(Math.round(at*10)*n,(Math.round(at*10)+1)*n);let c=0,x=0,y=0,top=0;f.forEach((v,i)=>{if(v>40){c++;x+=i%size[0];y+=i/size[0]|0}top=Math.max(top,v)});return {c,x:x/c/size[0],y:y/c/size[1],top}};
}
test('FFmpeg de verdade: imagem e texto passam pelos pontos previstos',noTool,t=>{
  const render=require('./clip-render-effects'),effects=require('./clip-effects');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-mov-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'t.txt'),'MMM');
  const img=item({asset:'00000000-0000-4000-8000-000000000000',keys:{x:[{t:0,v:20},{t:4,v:80}],size:[{t:0,v:10},{t:4,v:30}],opacity:[{t:0,v:0},{t:2,v:100}],rotate:[{t:0,v:0},{t:4,v:90}]}});
  const clip={start:10,end:14};
  for(const [name,layer] of [['imagem',img],['texto',{...img,kind:'text',text:'MMM',asset:undefined}],['caixa',{...img,kind:'box'}]]){
    const fx=effects.normalize({speed:2,overlays:[layer],resolution:'720'},clip),parts=[];
    const entry={layer:fx.overlays[0],...(layer.kind==='text'?{file:'t.txt'}:{input:1})};
    const last=render.videoGraph(parts,'[0:v]',fx,{horizontal:true,seconds:2,clipStart:10,ranges:[{start:0,end:4,outputStart:0}],layers:[entry]});
    parts.push(last+'scale=320:180,fps=10[z]');
    fs.writeFileSync(path.join(dir,'g.txt'),parts.join(';'));
    const raw=execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=black:1280x720:r=10:d=4','-f','lavfi','-i','color=white:80x40:d=0.04','-t','2','-/filter_complex','g.txt','-map','[z]','-f','rawvideo','-pix_fmt','gray','-'],{cwd:dir,windowsHide:true,maxBuffer:3e8});
    const n=320*180,look=at=>{const f=raw.subarray(Math.round(at*10)*n,(Math.round(at*10)+1)*n);let c=0,x=0,y=0,top=0,l=999,r=0;f.forEach((v,i)=>{top=Math.max(top,v);if(v>70){c++;x+=i%320;y+=i/320|0;l=Math.min(l,i%320);r=Math.max(r,i%320)}});return {c,x:x/c/320,y:y/c/180,top,w:r-l}};
    // Velocidade 2x: 1 s do vídeo final é 2 s da gravação.
    const mid=look(1),end=look(1.9);
    assert.ok(Math.abs(mid.x-.5)<.03&&Math.abs(mid.y-.5)<.05,name+' '+JSON.stringify(mid));
    assert.ok(Math.abs(end.x-.77)<.03,name+' '+JSON.stringify(end));
    assert.ok(look(.1).top<60&&mid.top>200,name+' opacidade '+look(.1).top+' '+mid.top);
    assert.ok(end.c>mid.c*1.5,name+' cresce '+mid.c+' '+end.c);
  }
});
test('FFmpeg de verdade: faixa anda, some e muda de volume',noTool,async t=>{
  const tracks=require('./tracks5'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-faixa-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ff=args=>execFileSync(ffmpeg,['-v','error','-y',...args],{cwd:dir,windowsHide:true,maxBuffer:3e8});
  ff(['-f','lavfi','-i','color=black:640x360:r=10:d=4','-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=4','-t','4','base.mp4']);
  ff(['-f','lavfi','-i','color=white:160x90:r=10:d=9','-f','lavfi','-i','sine=500:d=9:r=48000','-t','9','m.mp4']);
  const file=path.join(dir,'base.mp4');
  await tracks.render({file,duration:4,keep:[{start:0,end:4,outputStart:0}],speed:1,horizontal:true,tool:n=>path.join(__dirname,'tools',n+'.exe'),
    resolve:async()=>path.join(dir,'m.mp4'),runVideo:async(exe,args,line)=>{execFileSync(exe,args,{windowsHide:true,maxBuffer:1e8}).toString().split(/\r?\n/).filter(Boolean).forEach(l=>line?.(l));},
    tracks:[{id:'a',asset:'00000000-0000-4000-8000-000000000000',name:'m',kind:'video',start:1,end:4,offset:2,x:0,y:.4,w:.2,h:.2,opacity:1,volume:1,linked:true,
      keys:{x:[{t:2,v:0},{t:5,v:.8}],volume:[{t:2,v:0},{t:5,v:1}]},anim:{out:{type:'fade',seconds:1}}}]});
  const look=video(t,['-i',file,'-vf','scale=320:180,fps=10']);
  assert.ok(Math.abs(look(2.5).x-(.4+.1))<.03,JSON.stringify(look(2.5)));assert.ok(look(3.8).top<130&&look(2.5).top>200);
  const loud=at=>{const b=ff(['-ss',String(at),'-t','0.2','-i','base.mp4','-vn','-ac','1','-f','s16le','-']),s=new Int16Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));return Math.max(...s)};
  assert.ok(loud(.4)<50&&loud(3.6)>loud(1.6)*2.5,[loud(.4),loud(1.6),loud(3.6)].join());
});
const A=require('./editor-actions'),fx=require('./clip-effects');
const context=(clip,output,selection)=>({project:{clips:[clip],globalTracks:[]},clip,scope:'clip',output,kept:null,selection,newId:()=>'novo'});
test('dividir e aparar um texto deixa os pontos no mesmo instante do vídeo',()=>{
  const layer={kind:'text',text:'a',start:10,end:20,x:50,y:50,size:5,opacity:100,keys:{x:[{t:2,v:0,ease:'linear'},{t:8,v:60,ease:'linear'}]},anim:{in:{type:'fade',seconds:1},out:{type:'zoom',seconds:1},loop:'pulse'}};
  const clip={start:0,end:30,effects:{speed:1,overlays:[layer]}},x=(o,t)=>+M.valueAt(o,'x',t-o.start).toFixed(3);
  A.split(context(clip,15,{kind:'overlay',ids:['0']}));
  const [a,b]=clip.effects.overlays;
  for(const t of [10,13,14.9])assert.equal(x(a,t),x(layer,t));for(const t of [15,17,19.9])assert.equal(x(b,t),x(layer,t));
  assert.deepEqual([a.anim,b.anim],[{in:layer.anim.in,loop:'pulse'},{out:layer.anim.out,loop:'pulse'}]);
  A.cutSide(context(clip,13,{kind:'overlay',ids:['0']}),'left');assert.equal(clip.effects.overlays[0].start,13);assert.equal(x(clip.effects.overlays[0],14),x(layer,14));
});
test('o cursor no relógio de cada item, com velocidade',()=>{
  const clip={start:10,end:30,effects:{speed:2,overlays:[]}},ctx=context(clip,8,{kind:'clip',ids:[]});
  assert.deepEqual(A.motionTime(ctx,'overlay',{start:15,end:20}),{at:3,from:0,length:5});
  assert.deepEqual(A.motionTime(ctx,'track',{start:1,end:9,offset:2,linked:true}),{at:9,from:2,length:8});
  assert.deepEqual(A.motionTime(ctx,'track',{start:1,end:9,offset:2,linked:false}),{at:5,from:2,length:8});
  assert.deepEqual(A.motionTime(ctx,'clip',clip),{at:18,from:10,length:20});
});
test('pontos de zoom e volume do vídeo são guardados e exportados',noTool,()=>{
  const saved=fx.normalize({keys:{zoom:[{t:10,v:100},{t:14,v:200}],volume:[{t:10,v:0},{t:14,v:100}],x:[{t:1,v:2}]}},{start:10,end:14});
  assert.deepEqual(Object.keys(saved.keys),['zoom','volume']);assert.ok(fx.isEdited(saved));assert.deepEqual(fx.unknown(saved),[]);
  const render=require('./clip-render-effects'),ranges=[{start:0,end:4,outputStart:0}],parts=[];
  const last=render.videoGraph(parts,'[0:v]',saved,{horizontal:true,seconds:4,clipStart:10,ranges,layers:[]});
  // Quadrado branco no meio: com zoom de 200% ocupa o dobro da largura.
  const graph=['color=black:1920x1080:r=5:d=4,drawbox=x=860:y=440:w=200:h=200:c=white:t=fill[in]',...parts].join(';').replace('[0:v]','[in]')+';'+last+'scale=320:180[z]';
  const raw=execFileSync(ffmpeg,['-v','error','-filter_complex',graph,'-map','[z]','-f','rawvideo','-pix_fmt','gray','-'],{windowsHide:true,maxBuffer:3e8}),n=320*180;
  const count=i=>raw.subarray(i*n,(i+1)*n).filter(v=>v>120).length;
  assert.ok(Math.abs(count(10)/count(0)-2.25)<.35,[count(0),count(10),count(19)].join());assert.ok(count(19)/count(0)>3.3);
  assert.match(render.audioGraph(saved,4,ranges,10),/^volume='st\(0,.*:eval=frame$/);
});
