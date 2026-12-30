const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync,execFile}=require('node:child_process');
const FX=require('./clip-effects'),R=require('./test-fixtures/render-args.cjs'),B=require('./backdrop'),{refine}=require('./matte.cjs');
const src=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r/g,''),id='11111111-1111-4111-8111-111111111111';
const clip=(effects,extra)=>({id:1,start:20,end:50,effects,...extra}),full=[{start:0,end:30,outputStart:0}];
test('ajustes do fundo: valores válidos, imagem ausente desliga e a cópia do projeto leva a imagem',()=>{
  const n=x=>FX.normalize(x,{start:0,end:9});
  assert.equal(n({}).backdrop,'none');assert.equal(n({backdrop:'image'}).backdrop,'none');assert.equal(n({backdrop:'x'}).backdrop,'none');
  assert.equal(n({backdrop:'color',backdropColor:'red'}).backdropColor,'#1f8f5f');assert.equal(FX.isEdited(n({backdrop:'blur'})),true);assert.equal(FX.isEdited(n({})),false);
  assert.deepEqual(FX.images(n({backdrop:'image',backdropAsset:id})),[id]);assert.deepEqual(FX.unknown(n({backdrop:'blur'})),[]);
  assert.match(src('server.js'),/for \(const asset of editorEffects\.images\(clip\.effects\)\)/);
});
test('o recorte sai do mesmo quadro do vídeo final e entra antes dos textos e da legenda',async()=>{
  const {calls}=await R.commands(clip({backdrop:'blur',overlays:[{kind:'text',text:'Oi',start:22,end:30}]}),full);
  assert.ok(calls.some(c=>String(c[1]).endsWith('matte.cjs')));
  const last=calls.at(-1),graph=last[last.indexOf('-filter_complex')+1];
  assert.match(graph,/\[1:v\][^;]*format=gray/);assert.match(graph,/gblur/);assert.ok(graph.indexOf('alphamerge')<graph.indexOf('drawtext'));assert.ok(graph.indexOf('drawtext')<graph.indexOf('subtitles'));
});
test('imagem de fundo e imagem por cima usam as entradas certas; tela dividida não recorta',async()=>{
  const {calls}=await R.commands(clip({backdrop:'image',backdropAsset:id,overlays:[{kind:'image',asset:id,start:22,end:30}]}),full);
  const last=calls.at(-1),graph=last[last.indexOf('-filter_complex')+1];
  assert.match(graph,/\[1:v\]scale=\d+:-2/);assert.match(graph,/\[2:v\][^;]*format=gray/);assert.match(graph,/\[3:v\]scale=1080:1920/);
  const split=await R.commands(clip({backdrop:'blur'},{layout:require('./editor-layout').preset('split')}),full);assert.equal(split.calls.length,1);
});
test('se a placa falhar o recorte tenta no processador; se os dois falharem, avisa',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fundo-')),seen=[],args={ffmpeg:'f',before:['-y','-i','a'],parts:['[0:v]null[p]'],picture:'[p]',audio:'[ac]',rate:'30/1',fps:30,seconds:1,horizontal:false,folder:dir,name:'x',threads:2};
  try{
    await B.mask({...args,runVideo:async(_,a)=>{const cpu=JSON.parse(fs.readFileSync(a[1],'utf8')).cpu;seen.push(cpu);if(!cpu)throw Error('placa')}});assert.deepEqual(seen,[false,true]);
    await assert.rejects(B.mask({...args,runVideo:async()=>{throw Error('nada')}}),/nada/);assert.deepEqual(fs.readdirSync(dir),[]);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('a limpeza do recorte tira pontinhos, mantém outra pessoa e não pisca em imagem parada',()=>{
  const w=40,h=40,a=new Float32Array(w*h),box=(x,y,s)=>{for(let j=y;j<y+s;j++)for(let i=x;i<x+s;i++)a[j*w+i]=1};box(2,2,20);box(28,28,8);box(35,2,2);
  const rgb=Buffer.alloc(w*h*3,90),one=refine(a,rgb,null,w,h);assert.equal(one[5*w+5],1);assert.equal(one[30*w+30],1);assert.equal(one[2*w+35],0);
  const b=Float32Array.from(a);b[5*w+5]=0;const two=refine(b,rgb,{alpha:one,rgb},w,h);assert.ok(two[5*w+5]>.6);
  assert.equal(refine(b,Buffer.alloc(w*h*3,200),{alpha:one,rgb},w,h)[5*w+5],0);
});
test('a tela explica o tempo e a tela dividida, e o modelo vai no instalador',()=>{
  const view=src('backdrop-view.js');assert.match(view,/api\/review\/backdrop/);assert.match(view,/tela dividida/);assert.match(src('index.html'),/id="backdrop-toggle"/);assert.match(src('index.html'),/backdrop-view\.js/);assert.match(src('server.js'),/'backdrop-view\.js'/);
  assert.match(src('scripts/prepare-face.cjs'),/07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9/);assert.match(src('scripts/validate-windows-release.js'),/face-assets\/modnet\.onnx/);assert.match(src('licencas/TERCEIROS.txt'),/MODNet/);
});
test('revisão: vídeo de taxa variável mantém os quadros e a câmera lenta não perde os seus',async()=>{
  const rate=(line,floor)=>B.frameRate({runVideo:async(_,a,on)=>on(line),ffprobe:'p',file:'v',floor});
  assert.equal((await rate('60/1,23200/1000')).fps,60);assert.equal((await rate('30000/1001,30000/1001')).rate,'30000/1001');assert.equal((await rate('90000/1,24/1')).fps,60);
  assert.equal((await rate('24000/1001,24000/1001',30)).fps,30);assert.equal((await rate('25/1,25/1')).fps,25);assert.equal((await rate('0/0,0/0')).fps,30);
});
test('revisão: imagem que não está em uso não prende o projeto, e o instalador Lab leva o modelo',()=>{
  const fx=FX.normalize({backdrop:'blur',backdropAsset:id},{start:0,end:9});assert.deepEqual(FX.images(fx),[]);assert.equal(fx.backdropAsset,undefined);
  assert.match(src('scripts/stage-lab.cjs'),/'modnet\.onnx','LICENSE-MODNet'/);
});
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),ffprobe=path.join(__dirname,'tools','ffprobe.exe');
test('modelo de verdade: o vídeo com fundo trocado tem os mesmos quadros e a cor pedida',{skip:!fs.existsSync(ffmpeg)||!B.available()},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fundo é '));
  try{
    const runVideo=(exe,args,onLine,env)=>new Promise((ok,no)=>execFile(exe,args,{env:{...process.env,...env}},(e,out,err)=>{for(const l of out.split(/\r?\n/))if(l)onLine?.(l);e?no(Error(err)):ok()}));
    const source=path.join(dir,'a.mp4');execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=30000/1001:d=1','-f','lavfi','-i','sine=d=1','-c:v','mpeg4','-shortest',source]);
    const {rate,fps}=await B.frameRate({runVideo,ffprobe,file:source});assert.equal(rate,'30000/1001');
    const parts=['[0:v]scale=1920:1080[p]','[0:a]anull[ac]'],before=['-y','-i',source];
    const m=await B.mask({runVideo,ffmpeg,before,parts,picture:'[p]',audio:'[ac]',rate,fps,seconds:1,horizontal:true,folder:dir,name:'x',threads:2});
    const picture=B.compose(parts,'[p]',{backdrop:'color',backdropColor:'#00ff00'},{input:1,rate,horizontal:true}),out=path.join(dir,'o.mp4');
    execFileSync(ffmpeg,['-v','error',...before,'-i',m,'-filter_complex',parts.join(';')+';'+picture+'scale=192:108[v]','-map','[v]','-map','[ac]','-t','1','-c:v','libx264',out]);
    const n=f=>+execFileSync(ffprobe,['-v','error','-count_frames','-select_streams','v','-show_entries','stream=nb_read_frames','-of','csv=p=0',f]).toString();
    for(const f of [m,out])assert.ok(Math.abs(n(f)-n(source))<=1,n(f)+' '+n(source));
    const px=execFileSync(ffmpeg,['-v','error','-i',out,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-']);let green=0;for(let i=0;i<px.length;i+=3)if(px[i]<40&&px[i+1]>200&&px[i+2]<40)green++;assert.ok(green>px.length/3*.5,String(green));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
