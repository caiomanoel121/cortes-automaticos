const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {execFileSync,spawnSync}=require('node:child_process');
const T=require('./clip-time'),ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const clip=(pieces,extra)=>({id:1,title:'c',start:Math.min(...pieces.map(p=>p.start)),end:Math.max(...pieces.map(p=>p.end)),pieces,...extra});
const curve=[.5,1,2,1,.5];
test('revisão 0.10.0: curva ao contrário mantém o nome do trecho nas transições',()=>{
  const X=require('./transitions'),c=clip([{id:'a',start:0,end:6,reverse:true,curve},{id:'b',start:6,end:9,transition:{type:'fade',seconds:.5}}]);
  assert.deepEqual(X.fromKeep(c,T.keep(c)),X.list(c));assert.equal(X.fromKeep(c,T.keep(c)).length,1);
  const d=clip([{id:'b',start:3,end:6,reverse:true,curve},{id:'a',start:0,end:3,reverse:true,curve,transition:{type:'fade',seconds:.5}}]);
  assert.deepEqual(X.fromKeep(d,T.keep(d)),X.list(d));
});
test('revisão 0.10.0: separar em dois vídeos mantém o ritmo dos lados',()=>{
  const {splitSelection}=require('./project-store');
  const [a,b]=splitSelection(clip([{id:'a',start:0,end:10,speed:.5}]),5,2,'a');
  assert.deepEqual([T.duration(a),T.duration(b)],[10,10]);
  const [c,d]=splitSelection(clip([{id:'a',start:0,end:4},{id:'b',start:6,end:10,transition:{type:'fade',seconds:.5}}]),8,2,'b');
  assert.equal(c.pieces.length,2);assert.equal(d.pieces,undefined);
});
const captions=(cues,c)=>{
  const src=fs.readFileSync('server.js','utf8').replace(/\r/g,''),at=src.indexOf('function exportDraftCaptions('),box={clipTime:T,draftCaptionCues:()=>cues,formatSrt:x=>x};
  vm.runInNewContext(src.slice(at,src.indexOf('\n}\n',at)+2)+';out=exportDraftCaptions',box);
  return JSON.parse(JSON.stringify(box.out({captionTiming:2},c,T.keep(c))));
};
test('revisão 0.10.0: frase dentro de uma curva sai uma vez só',()=>{
  const short=clip([{id:'a',start:0,end:2,curve:[1,1,1,1,1]}]),long=clip([{id:'a',start:0,end:8,curve}]);
  const one=captions([{start:.2,end:1.8,text:'oi'}],short);assert.equal(one.length,1);assert.ok(Math.abs(one[0].end-1.8)<.01);
  assert.equal(captions([{start:1,end:5,text:'oi'}],long).length,1);
  assert.equal(T.appear(T.keep(long),1,5).length,1);
  assert.equal(T.appear(T.keep(clip([{id:'a',start:0,end:8,curve,reverse:true}])),1,5).length,1);
});
test('revisão 0.10.0: aumentar o quadro parado no fim do vídeo não passa do fim',()=>{
  const c=clip([{id:'a',start:0,end:9.8},{id:'s',start:9.875,end:10,freeze:2}]);
  const next=T.setPace(c,'s',{freeze:5},10);assert.ok(next.end<=10);assert.equal(next.pieces[1].freeze,5);
});
test('revisão 0.10.0: ver resultado funciona em quadro parado longo e em curva curta',()=>{
  const c=clip([{id:'a',start:0,end:4},{id:'s',start:4,end:4.625,freeze:10},{id:'b',start:4,end:8}]);
  assert.ok(Math.abs(T.duration(T.excerpt(c,9,5).clip)-5)<.05);
  const d=clip([{id:'a',start:0,end:1.1,curve:[1,2,2,2,1]}]);assert.ok(T.duration(T.excerpt(d,.3,5).clip)>.5);
  const e=clip([{id:'a',start:0,end:3},{id:'k',start:3,end:4.1,curve:[1,2,2,2,1]},{id:'b',start:5,end:8}]);
  assert.ok(Math.abs(T.duration(T.excerpt(e,3.4,60).clip)-T.duration(e))<.05);
});
test('revisão 0.10.0: dividir e cortar um quadro parado divide o tempo dele',()=>{
  const c=clip([{id:'a',start:0,end:10},{id:'s',start:10,end:10.3125,freeze:5}]);
  const s=T.split(c,'s',10.15625,'n');assert.ok(Math.abs(T.duration(s)-15)<.02);assert.equal(s.pieces[1].start,s.pieces[2].start);
  assert.ok(Math.abs(T.duration(T.cutLeft(c,'s',10.15625))-12.5)<.02);
  const small=clip([{id:'a',start:0,end:10},{id:'s',start:10,end:10.1,freeze:1}]);assert.ok(Math.abs(T.duration(T.split(small,'s',10.05,'n'))-11)<.02);
});
test('revisão 0.10.0: cortar uma curva mantém a velocidade do que sobra',()=>{
  const c=clip([{id:'a',start:0,end:4,curve:[4,1,1,1,1]},{id:'b',start:5,end:8}]);
  const want=T.duration(T.remove(T.split(c,'a',2,'n'),['a']));
  assert.ok(Math.abs(T.duration(T.cutLeft(c,'a',2))-want)<.01);
});
test('revisão 0.10.0: faixa presa fica muda no reverso e no quadro parado, e a imagem acompanha',noTool,async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-rev-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'v.mp4'),top=path.join(dir,'t.mp4'),out=path.join(dir,'o.gray');
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=c=black:s=64x64:r=30:d=6','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-shortest','-c:v','libx264','-preset','ultrafast','-c:a','aac',file]);
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i',"color=c=black:s=64x64:r=30:d=4,format=yuv420p,geq=lum='16+50*T':cb=128:cr=128",'-f','lavfi','-i','sine=duration=4','-shortest','-c:v','libx264','-crf','4','-c:a','aac',top]);
  const c=clip([{id:'a',start:0,end:2},{id:'s',start:2,end:2.125,freeze:2},{id:'r',start:2,end:4,reverse:true}]);
  const run=async(bin,args,line)=>execFileSync(bin,args,{encoding:'utf8'}).split('\n').filter(Boolean).forEach(v=>line?.(v));
  await require('./tracks5').render({file,tool:n=>path.join(__dirname,'tools',n+'.exe'),runVideo:run,duration:6,keep:T.keep(c),horizontal:false,resolve:()=>top,
    tracks:[{asset:'11111111-1111-4111-8111-111111111111',kind:'video',linked:true,start:0,end:4,x:0,y:0,w:1,h:1}]});
  execFileSync(ffmpeg,['-v','error','-i',file,'-vf','fps=10,scale=1:1:flags=area,format=gray','-f','rawvideo',out]);
  const px=fs.readFileSync(out),at=s=>px[Math.round(s*10)];
  assert.ok(at(1)<at(1.8)-15);assert.ok(Math.abs(at(2.3)-at(3.8))<4,`${at(2.3)} ${at(3.8)}`);assert.ok(at(4.2)>at(5)+15&&at(5)>at(5.8)+15,[at(4.2),at(5),at(5.8)].join());
  const loud=(a,b)=>Number(/mean_volume: (-?[\d.]+|-inf)/.exec(spawnSync(ffmpeg,['-hide_banner','-ss',a,'-t',b,'-i',file,'-af','volumedetect','-f','null','-'],{encoding:'utf8'}).stderr)[1]);
  assert.ok(loud('0.3','1')>-30);assert.ok(loud('2.4','3')<-60);
});
test('revisão 0.10.0: música vai até o fim de um corte em câmera lenta',async()=>{
  assert.match(fs.readFileSync('studio-model.js','utf8'),/Time\.lengthOf\(t\)/);
});
