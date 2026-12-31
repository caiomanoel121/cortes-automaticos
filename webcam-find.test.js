'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {find,choose,edges,around} = require('./webcam-find.js');

const W=320, H=180;
const face=(x,y,w=.05,h=.13)=>({x,y,w,h,score:.9});
const repeat=(n,make)=>Array.from({length:n},(_,i)=>[make(i)]);
const wobble=i=>((i*7)%5-2)*.004;

// Jogo = blocos que mudam a cada quadro. Câmera = quarto parado (com uma porta) e rosto que mexe.
function scene({cam,f,still=false,n=8}) {
  let seed=12345;
  const random=()=>(seed=seed*48271%0x7fffffff)/0x7fffffff;
  const px=cam && {l:Math.round(cam.x*W),t:Math.round(cam.y*H),r:Math.round((cam.x+cam.w)*W),b:Math.round((cam.y+cam.h)*H)};
  return Array.from({length:n},(_,k)=>{
    const blocks=Array.from({length:900},()=>random()*255);
    const data=new Uint8Array(W*H);
    for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
      let v=still ? 60 : blocks[Math.floor((y+k*7)/12)*30+Math.floor((x+k*5)/12)];
      if(px && x>=px.l && x<px.r && y>=px.t && y<px.b) {
        v=x>px.l+(px.r-px.l)*.8 ? 150 : 110;
        if(Math.hypot((x/W-f.x-wobble(k))/f.w,(y/H-f.y)/f.h)<.6) v=200;
      }
      data[y*W+x]=v;
    }
    return {width:W,height:H,data};
  });
}
function near(actual,wanted,tolerance=.012) {
  assert.ok(actual,'não achou a câmera');
  for(const key of ['x','y','w','h'])
    assert.ok(Math.abs(actual[key]-wanted[key])<=tolerance,`${key}: ${actual[key]} em vez de ${wanted[key]}`);
}

test('acha o rosto nos quatro cantos e ignora o canto errado',()=>{
  const at={tl:[.12,.15],tr:[.88,.15],bl:[.12,.85],br:[.88,.85]};
  for(const [corner,[x,y]] of Object.entries(at)) {
    const frames=repeat(8,i=>face(x+wobble(i),y));
    const found=choose(frames,corner);
    assert.ok(Math.abs(found.x-x)<.02 && Math.abs(found.y-y)<.02);
    assert.equal(found.frames.length,8);
    for(const other of Object.keys(at)) if(other!==corner) assert.equal(choose(frames,other),null);
  }
});
test('recusa rosto do meio, que anda, raro, grande ou ausente',()=>{
  assert.equal(choose(repeat(8,()=>face(.5,.5)),'tl'),null);
  assert.equal(choose(repeat(8,i=>face(.04+i*.045,.1+i*.04)),'tl'),null);
  assert.equal(choose(repeat(8,()=>face(.12,.15)).map((r,i)=>i%2?r:[]),'tl'),null);
  assert.equal(choose(repeat(8,()=>face(.3,.42,.2,.42)),'tl'),null);
  assert.equal(choose(repeat(8,()=>[]).map(()=>[]),'tl'),null);
  assert.equal(choose([],'tl'),null);
});
test('webcam vence o rosto do jogo e aceita falhas de detecção',()=>{
  const frames=repeat(8,i=>face(.88+wobble(i),.85));
  frames.forEach((row,i)=>row.unshift(face(.65+(i%4)*.08,.6,.08,.2)));
  frames[2]=[];
  const found=choose(frames,'br');
  assert.ok(Math.abs(found.x-.88)<.02);
  assert.ok(!found.frames.includes(2));
});
for(const [name,cam,f] of [
  ['canto superior esquerdo',{x:0,y:0,w:.25,h:.25},face(.12,.12)],
  ['canto superior direito',{x:.75,y:0,w:.25,h:.25},face(.87,.12)],
  ['canto inferior esquerdo',{x:0,y:.75,w:.25,h:.25},face(.12,.87)],
  ['canto inferior direito',{x:.75,y:.75,w:.25,h:.25},face(.87,.87)],
  ['maior que 25%',{x:.6,y:.55,w:.4,h:.45},face(.8,.75,.08,.2)],
  ['menor que 25%',{x:.85,y:.84,w:.15,h:.16},face(.92,.92,.03,.08)],
  ['afastada da borda',{x:.05,y:.1,w:.28,h:.3},face(.18,.24)]
]) test('acha as bordas da câmera: '+name,()=>near(edges(scene({cam,f}),f),cam));

test('sem borda confiável não inventa borda',()=>{
  assert.equal(edges(scene({}),face(.12,.15)),null);
});
test('sem borda usa caixa proporcional dentro do quadro',()=>{
  const f=face(.95,.93), box=around(scene({}),f);
  assert.ok(box.x>=0 && box.y>=0 && box.x+box.w<=1.000001 && box.y+box.h<=1.000001);
  assert.ok(box.w>f.w*1.5 && box.h>f.h*1.5);
  const ratio=box.w*W/(box.h*H);
  assert.ok(ratio>=1 && ratio<=16/9);
});
test('imagem parada em volta do rosto é câmera em tela cheia',()=>{
  const f=face(.2,.3), frames=scene({cam:{x:0,y:0,w:1,h:1},f});
  assert.equal(edges(frames,f),null);
  assert.equal(around(frames,f),null);
});
test('cancelar interrompe e entrada inválida não procura',async()=>{
  const options={file:'x',ffmpeg:'x',corner:'tl',duration:60};
  await assert.rejects(find({...options,signal:AbortSignal.abort()}),{name:'AbortError'});
  assert.equal(await find({...options,corner:'zz'}),null);
  assert.equal(await find({...options,duration:NaN}),null);
});

const ffmpeg=path.join(__dirname,'tools/ffmpeg.exe');
test('vídeo sintético sem rosto devolve null com o detector real',{skip:!fs.existsSync(ffmpeg)},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'webcam-'));
  const old=process.env.CORTES_APP_DATA;
  process.env.CORTES_APP_DATA=root;
  t.after(()=>{
    if(old===undefined) delete process.env.CORTES_APP_DATA; else process.env.CORTES_APP_DATA=old;
    fs.rmSync(root,{recursive:true,force:true});
  });
  const file=path.join(root,'jogo.mp4');
  require('node:child_process').execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=10:duration=8',file]);
  assert.equal(await find({file,duration:8,corner:'tl',ffmpeg}),null);
  await assert.rejects(find({file,duration:8,corner:'tl',ffmpeg,signal:AbortSignal.timeout(30)}),{name:'TimeoutError'});
});
