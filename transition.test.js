const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const T=require('./clip-time'),X=require('./transitions');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const clip=(extra={})=>({id:1,start:0,end:9,pieces:[{id:'a',start:0,end:3},{id:'b',start:6,end:9,transition:{type:'fade',seconds:1}},{id:'c',start:3,end:4,transition:{type:'wipe',seconds:5}}],...extra});
test('a transição cabe em metade do menor vizinho e não muda a duração',()=>{
  assert.deepEqual(X.list(clip()),[{at:3,seconds:1,type:'fade',from:3},{at:6,seconds:.5,type:'wipe',from:9}]);
  assert.equal(T.duration(clip()),7);
  assert.deepEqual(X.list(clip({effects:{speed:2}})).map(t=>[t.at,t.seconds]),[[1.5,.75],[3,.25]]);
  // Pausas tiradas dentro do trecho não criam transição.
  assert.equal(X.list(clip(),[{start:0,end:1},{start:2,end:9}]).length,2);
  assert.deepEqual(X.list({start:0,end:9}),[]);
  const c=clip();c.pieces[0].transition={type:'fade',seconds:1};assert.equal(X.list(c).length,2,'o primeiro trecho não tem de onde vir');
});
test('a exportação acha as mesmas transições só com as partes',()=>{
  const kept=[{start:0,end:1},{start:2,end:3.5},{start:6.5,end:9}];
  for(const [c,k] of [[clip(),null],[clip(),kept],[clip({pieces:[{id:'a',start:0,end:2},{id:'b',start:0,end:2,transition:{type:'zoom',seconds:.4}}]}),null]])
    assert.deepEqual(X.fromKeep(c,T.keep(c,k)),X.list(c,k));
});
test('dividir não copia a transição, e valor inválido é descartado',()=>{
  const parts=T.split(clip(),'b',7,'n').pieces;assert.deepEqual(parts.map(p=>p.transition?.type),[undefined,'fade',undefined,'wipe']);
  assert.deepEqual(T.normalize([{id:'a',start:0,end:3,transition:{type:'zzz',seconds:1}},{id:'b',start:0,end:3,transition:{type:'zoom',seconds:99}}]).map(p=>p.transition),[undefined,{type:'zoom',seconds:3}]);
});
test('FFmpeg de verdade: cada transição mostra os dois lados no meio',noTool,async t=>{
  const S=require('./clip-source'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-trans-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ff=args=>execFileSync(ffmpeg,['-v','error','-y',...args],{cwd:dir,windowsHide:true,maxBuffer:3e8});
  ff(['-f','lavfi','-i','color=red:160x90:r=10:d=2','-f','lavfi','-i','color=blue:160x90:r=10:d=2','-filter_complex','[0][1]concat=n=2[v]','-map','[v]','-c:v','libx264','fonte.mp4']);
  for(const type of X.TYPES){
    const c={start:0,end:4,pieces:[{id:'a',start:2.5,end:4},{id:'b',start:0,end:1.5,transition:{type,seconds:.7}}]};
    const images=await X.prepare(X.list(c),{file:'fonte.mp4',clipStart:0,folder:dir,base:type,ffmpeg,runVideo:async(_,args)=>ff(args.filter(a=>a!=='-y'))});
    const parts=['[0:v]trim=start=2.5:end=4,setpts=PTS-STARTPTS[a]','[0:v]trim=start=0:end=1.5,setpts=PTS-STARTPTS[b]','[a][b]concat=n=2[vc]'];
    const last=X.filters(parts,'[vc]',images,1);
    ff(['-i','fonte.mp4',...images.flatMap(i=>['-i',i.file]),'-filter_complex',parts.join(';')+';'+last+'null[z]','-map','[z]','-c:v','libx264','-crf','1',type+'.mp4']);
    const look=at=>{const b=ff(['-ss',String(at),'-i',type+'.mp4','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-']);const p=(x,y)=>[...b.subarray((y*160+x)*3,(y*160+x)*3+3)];return {left:p(8,45),mid:p(80,45),right:p(150,45)}};
    const red=p=>p[0]>180&&p[2]<70,blue=p=>p[2]>180&&p[0]<70,both=p=>p[0]>50&&p[2]>50;
    const before=look(1.3),half=look(1.85),after=look(2.4);
    assert.ok(blue(before.mid)&&red(after.mid)&&red(after.right),type+' pontas '+JSON.stringify([before,after]));
    if(type==='fade'||type==='zoom')assert.ok(both(half.mid),type+JSON.stringify(half));
    if(type==='wipe')assert.ok(red(half.left)&&blue(half.right),type+JSON.stringify(half));
    if(type==='slide')assert.ok(blue(half.left)&&red(half.right),type+JSON.stringify(half));
  }
});
test('montagem: a transição entra no começo do corte seguinte',()=>{
  const {graph}=require('./timeline-render'),clips=[{format:'horizontal'},{format:'horizontal'}];
  assert.doesNotMatch(graph(clips),/overlay/);
  const text=graph(clips,[null,{type:'fade',seconds:.5,at:0,file:'x.png'}]);
  assert.match(text,/\[2:v\]/);assert.match(text,/overlay/);
});
test('dividir e juntar cortes mantêm as transições no lugar',()=>{
  const {splitSelection,joinSelections}=require('./project-store');
  const enter={type:'fade',seconds:.5},one={id:1,start:0,end:20,title:'A',transition:enter};
  assert.deepEqual(splitSelection(one,10,2).map(c=>c.transition),[enter,undefined]);
  const many={...one,pieces:[{id:'a',start:0,end:5},{id:'b',start:8,end:20,transition:{type:'wipe',seconds:1}}]};
  assert.deepEqual(splitSelection(many,12,2,'b').map(c=>c.transition),[enter,undefined]);
  const joined=joinSelections({id:1,start:0,end:5,title:'A'},{...many,id:2,ownPauses:true});
  assert.deepEqual(joined.pieces.map(p=>p.transition),[undefined,enter,{type:'wipe',seconds:1}]);
  assert.equal(joined.ownPauses,true);
  // Partes seguidas só viram um corte simples quando não há transição entre elas.
  assert.equal(joinSelections({id:1,start:0,end:5},{id:2,start:5,end:9,transition:enter}).pieces.length,2);
});
test('montagem de verdade: a passagem mostra o corte anterior e a duração não muda',{skip:!fs.existsSync(path.join(__dirname,'tools','ffprobe.exe'))||noTool.skip},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-mont-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const stage=path.join(dir,'s');fs.mkdirSync(stage);
  const run=(exe,args)=>execFileSync(exe,args,{cwd:dir,windowsHide:true,maxBuffer:3e8});
  for(const [name,color] of [['1.mp4','red'],['2.mp4','blue']])run(ffmpeg,['-v','error','-f','lavfi','-i','color='+color+':320x180:r=30:d=2','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-c:v','libx264','-c:a','aac',name]);
  const clips=[{name:'1.mp4',format:'horizontal'},{name:'2.mp4',format:'horizontal',transition:{type:'wipe',seconds:1}}];
  const name=await require('./timeline-render').assemble({clips,output:dir,downloadStage:stage,signal:new AbortController().signal,tool:n=>path.join(__dirname,'tools',n+'.exe'),
    runVideo:async(exe,args,line)=>{for(const l of run(exe,args).toString().split('\n'))line?.(l);}});
  const look=at=>{const b=run(ffmpeg,['-v','error','-ss',String(at),'-i',name,'-frames:v','1','-vf','scale=16:9','-pix_fmt','rgb24','-f','rawvideo','-']);const p=x=>[...b.subarray((4*16+x)*3,(4*16+x)*3+3)];return [p(1),p(14)].map(c=>c[0]>150?'red':c[2]>150?'blue':'?')};
  assert.deepEqual([look(1),look(2.5),look(3.4)],[['red','red'],['blue','red'],['blue','blue']]);
  const seconds=Number(run(path.join(__dirname,'tools','ffprobe.exe'),['-v','error','-show_entries','format=duration','-of','csv=p=0',name]));
  assert.ok(Math.abs(seconds-4)<.1,String(seconds));
});
