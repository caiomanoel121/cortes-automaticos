const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const T=require('./clip-time'),c={id:1,start:10,end:40};
const spans=list=>list.map(p=>[p.start,p.end]);

test('sem trechos, o corte vale o intervalo inteiro',()=>{
  assert.deepEqual(T.pieces(c),[{id:'0',start:10,end:40}]);
  assert.deepEqual(T.keep(c),[{start:0,end:30,outputStart:0}]);
  assert.deepEqual(T.toOutput(c,25),[15]);
  assert.deepEqual(T.toOutput(c,40),[30]);
  assert.deepEqual(T.toOutput(c,41),[]);
});
test('dividir não muda o vídeo; apagar fecha o espaço',()=>{
  const s=T.split(c,'0',20,'b');
  assert.equal(c.pieces,undefined);
  assert.equal(T.duration(s),30);assert.equal(s.start,10);assert.equal(s.end,40);
  assert.deepEqual(T.toOutput(s,20),[10]);
  const r=T.remove(T.split(s,'b',30,'c'),['b']);
  assert.deepEqual(T.keep(r),[{start:0,end:10,outputStart:0},{start:20,end:30,outputStart:10}]);
  assert.deepEqual(T.toOutput(r,25),[]);
  assert.deepEqual(T.toSource(r,12),{time:32,pieceId:'c'});
  assert.deepEqual(T.toSource(r,99),{time:40,pieceId:'c'});
});
test('trecho repetido aparece duas vezes e a ordem de saída manda',()=>{
  const s={...c,pieces:[{id:'b',start:30,end:40},{id:'a',start:10,end:20},{id:'b2',start:30,end:40}]};
  assert.deepEqual(T.toOutput(s,35),[5,25]);
  assert.deepEqual(T.keep(s).map(r=>r.outputStart),[0,10,20]);
  assert.deepEqual(T.toSource(s,25),{time:35,pieceId:'b2'});
});
test('pausas agem dentro de cada trecho e não trazem de volta o que foi apagado',()=>{
  const s={...c,pieces:[{id:'a',start:10,end:20},{id:'b',start:30,end:40}]};
  assert.deepEqual(T.keep(s,[{start:0,end:5},{start:8,end:30}]),
    [{start:0,end:5,outputStart:0},{start:8,end:10,outputStart:5},{start:20,end:30,outputStart:7}]);
});
test('abertura com gancho vira a ordem inicial e resiste a uma divisão',()=>{
  const s={...c,teaser:{start:25,end:30}};
  assert.deepEqual(spans(T.pieces(s)),[[25,30],[10,25],[30,40]]);
  assert.deepEqual(T.keep(s),require('./pilot').ranges(s,s.teaser));
  assert.equal(T.openingRanges({...s,manualBounds:true}),null);
  assert.equal(T.openingRanges({...s,faceTrack:{points:[]}}),null);
  assert.equal(T.openingRanges({...s,teaser:{start:10,end:12}}),null);
  const cut=T.split(s,T.pieces(s)[1].id,15,'x');
  assert.deepEqual(spans(cut.pieces),[[25,30],[10,15],[15,25],[30,40]]);
  assert.deepEqual(spans(T.pieces(cut)),spans(cut.pieces));
});
test('não deixa sobrar menos de um segundo',()=>{
  assert.throws(()=>T.remove(c,['0']),/um segundo/);
  assert.throws(()=>T.trim(c,'0','end',10.5),/um segundo/);
  assert.throws(()=>T.split(c,'0',10.05,'b'),/cursor/);
});
test('trechos gravados são validados e mantêm campos desconhecidos',()=>{
  assert.equal(T.normalize([{id:'a',start:1,end:3,futuro:7}])[0].futuro,7);
  assert.equal(T.normalize(undefined),undefined);assert.equal(T.normalize(null),undefined);
  for(const bad of [[],{},[{id:'a',start:3,end:1}],[{id:'a',start:NaN,end:2}],[{id:'',start:0,end:2}],
    [{id:'a',start:0,end:2},{id:'a',start:3,end:5}],Array.from({length:201},(_,i)=>({id:'p'+i,start:0,end:1}))])
    assert.throws(()=>T.normalize(bad),/inválidos/);
  assert.equal(T.split({...c,pieces:[{id:'a',start:10,end:40,futuro:7}]},'a',20,'b').pieces[1].futuro,7);
});
test('aparar respeita a mídia; Q e W apagam até o cursor; mover e inserir reordenam',()=>{
  assert.deepEqual([T.trim(c,'0','start',2,{start:5,end:50}).start,T.trim(c,'0','end',60,{start:5,end:50}).end],[5,50]);
  assert.equal(T.trim(c,'0','start',12).pieces,undefined);
  const s=T.split(T.split(c,'0',20,'b'),'b',30,'c');
  assert.deepEqual(spans(T.cutLeft(s,'b',24).pieces),[[10,20],[24,30],[30,40]]);
  assert.deepEqual(spans(T.cutRight(s,'b',24).pieces),[[10,20],[20,24],[30,40]]);
  const moved=T.move(s,'c',0);
  assert.deepEqual(moved.pieces.map(p=>p.id),['c','0','b']);
  assert.deepEqual([moved.start,moved.end,moved.manualBounds],[10,40,true]);
  const pasted=T.insert(s,1,[{id:'c',start:30,end:40}],['n']);
  assert.deepEqual(pasted.pieces.map(p=>p.id),['0','n','b','c']);
  assert.equal(T.remove(s,['b','c']).pieces,undefined);
  assert.equal(T.remove(s,['b','c']).end,20);
});
test('o módulo de tempo vai para a tela e para o instalador',()=>{
  const read=f=>fs.readFileSync(require.resolve(f),'utf8'),pkg=require('./package.json');
  assert.ok(read('./index.html').includes('<script src="/clip-time.js"></script>'));
  assert.match(read('./server.js'),/UI_FILES = new Set\([^\n]*'clip-time\.js'/);
  assert.ok(pkg.build.files.includes('clip-time.js'));
  assert.match(pkg.scripts.test,/editor8\.test\.js/);
});

const S=require('./editor-store');
const drain=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r))};
function setup(extra={}){
  const calls=[],timers=new Map();let n=0;
  const store=S.createStore({save:async p=>{calls.push(structuredClone(p));if(extra.fail?.())throw Error('sem disco')},
    structural:async(action,fields)=>{calls.push({action,...fields});return extra.structural(action,fields)},
    setTimer:fn=>{timers.set(++n,fn);return n},clearTimer:id=>timers.delete(id),now:()=>extra.time??0,...extra.options});
  const project={id:'p',skipPauses:false,globalTracks:[],clips:[{id:1,start:0,end:30,selected:true,grounding:'neutral'},{id:2,start:40,end:60,selected:true}]};
  store.open(project);
  return {store,project,calls,run:async()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}await drain()}};
}
test('um desfazer só para vídeo, legenda e faixa, com arraste valendo um passo',async()=>{
  const {store,project}=setup(),[a,b]=project.clips,start=structuredClone(project);
  store.edit('Dividir',()=>Object.assign(a,T.split(a,'0',10,'n')));
  store.edit('Legenda',()=>{b.customCaptions=[{text:'oi',start:41,end:42}]});
  store.begin('Mover faixa');
  for(let i=1;i<=20;i++)store.preview(()=>{project.globalTracks=[{id:'t',start:i,end:i+1}]});
  store.end();
  for(let i=0;i<3;i++)assert.equal(await store.undo(),true);
  assert.equal(await store.undo(),false);
  assert.deepEqual(S.capture(project),S.capture(start));
  assert.equal(a.grounding,'neutral');
  for(let i=0;i<3;i++)await store.redo();
  assert.equal(a.pieces.length,2);assert.equal(b.customCaptions[0].text,'oi');assert.equal(project.globalTracks[0].start,20);
  assert.equal(store.canRedo,false);
});
test('Esc cancela o arraste sem criar passo',()=>{
  const {store,project}=setup();
  store.begin('Aparar');store.preview(()=>{project.clips[0].end=20});store.cancel();
  assert.equal(project.clips[0].end,30);assert.equal(store.canUndo,false);
});
test('guarda 80 passos, junta digitação e uma edição nova apaga o refazer',async()=>{
  const {store,project}=setup(),c=project.clips[0];
  for(let i=1;i<=90;i++)store.edit('Aparar',()=>{c.end=30+i/10});
  let count=0;while(await store.undo())count++;
  assert.equal(count,80);assert.equal(store.canRedo,true);
  store.edit('Título',()=>{c.title='a'},{group:'title'});store.edit('Título',()=>{c.title='ab'},{group:'title'});
  assert.equal(store.canRedo,false);
  await store.undo();assert.equal(c.title,undefined);assert.equal(c.titleEdited,true);assert.equal(store.canUndo,false);
});
test('uma edição com erro não deixa nada pela metade e exportado não muda',()=>{
  const {store,project}=setup(),[a,b]=project.clips;
  assert.throws(()=>store.edit('x',()=>{a.start=5;throw Error('ruim')}),/ruim/);
  assert.equal(a.start,0);
  b.exported=true;
  assert.throws(()=>store.edit('x',()=>{b.start=45}),/cópia/);
  assert.equal(b.start,40);assert.equal(store.canUndo,false);
});
test('falha ao salvar mantém a edição, avisa e a nova tentativa grava o último valor',async()=>{
  let fail=true;const x=setup({fail:()=>fail}),c=x.project.clips[0];
  x.store.edit('Aparar',()=>{c.end=25});await x.run();
  assert.equal(x.store.saveState,'error');assert.equal(c.end,25);
  c.end=24;x.store.commit('Aparar');fail=false;await x.run();
  assert.equal(x.store.saveState,'saved');assert.equal(x.calls.at(-1).clips[0].end,24);
});
test('trocar de projeto grava o anterior e nunca mistura os dois',async()=>{
  const x=setup();x.store.edit('Aparar',()=>{x.project.clips[0].end=22});
  x.store.open({id:'q',clips:[{id:1,start:0,end:5,selected:true}]});
  await x.store.flush();await drain();
  assert.deepEqual(x.calls.map(c=>[c.id,c.clips[0].end]),[['p',22]]);
  assert.equal(x.store.canUndo,false);
});
test('apagar corte, editar outro e desfazer duas vezes devolve os dois como estavam',async()=>{
  const states={};let live;
  const x=setup({structural:async(action,f)=>{
    if(action==='restore-cuts')return {draft:structuredClone(states[f.state])};
    states.a={...structuredClone(live),};states.b={...structuredClone(live),clips:structuredClone(live.clips.slice(1))};
    return {draft:structuredClone(states.b),cutState:{before:'a',after:'b'}};
  }});
  live=x.project;
  live.clips[0].end=28;x.store.commit('Aparar');
  await x.store.structural('delete-cut',{clipId:1},'Apagar corte');
  assert.deepEqual(x.store.project.clips.map(c=>c.id),[2]);
  x.store.edit('Aparar',()=>{x.store.project.clips[0].end=50});
  await x.store.undo();await x.store.undo();
  assert.deepEqual(x.store.project.clips.map(c=>[c.id,c.end]),[[1,28],[2,60]]);
  await x.store.redo();await x.store.redo();
  assert.deepEqual(x.store.project.clips.map(c=>[c.id,c.end]),[[2,50]]);
  await x.store.undo();await x.store.undo();await x.store.undo();
  assert.equal(x.store.project.clips[0].end,30);
});
test('um campo que não existia volta a sumir e o servidor recebe o valor vazio',async()=>{
  const {store,project,calls}=setup(),c=project.clips[0];
  store.edit('Quadrado',()=>Object.assign(c,T.split(c,'0',10,'n'),{square:true,tracks:[{id:'t'}]}));
  await store.undo();await store.flush();
  const sent=calls.at(-1).clips[0];
  assert.deepEqual([sent.square,sent.tracks,sent.pieces,sent.manualBounds],[false,[],null,false]);
});
test('reabrir o mesmo projeto sem mudanças mantém o histórico; mudado por fora, zera',()=>{
  const {store,project}=setup();
  store.edit('Aparar',()=>{project.clips[0].end=20});
  store.open(structuredClone(project));assert.equal(store.canUndo,true);
  const other=structuredClone(project);other.clips[0].start=3;
  store.open(other);assert.equal(store.canUndo,false);
});

const path=require('node:path'),os=require('node:os'),{projectStore,prepareSelections}=require('./project-store');
const samples=path.join(__dirname,'test-fixtures','projetos');
test('projetos de versões antigas abrem, salvam e mantêm todos os campos',()=>{
  const names=fs.readdirSync(samples);assert.equal(names.length,3);
  for(const name of names){
    const record=JSON.parse(fs.readFileSync(path.join(samples,name),'utf8'));
    const draft={...structuredClone(record),id:record.id,clips:structuredClone(record.proposals),globalTracks:record.globalTracks||[]};
    const sent=JSON.parse(JSON.stringify(S.payload(draft)));
    const next=prepareSelections(record.proposals,sent.clips,record.sourceDuration);
    for(const [i,clip] of record.proposals.entries())
      for(const [key,value] of Object.entries(clip))assert.deepEqual(next[i][key],value,name+' '+key);
    S.apply(draft,S.capture(draft));
    assert.deepEqual(draft.clips,record.proposals,name);
  }
});
test('a primeira gravação com trechos guarda uma cópia do projeto original, uma vez só',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-store-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=projectStore(dir),record=JSON.parse(fs.readFileSync(path.join(samples,'v0.6.json'),'utf8'));
  const copy=path.join(dir,record.id+'.antes-0.8.json');
  store.save(record);assert.equal(fs.existsSync(copy),false);
  record.proposals[0]=T.split(record.proposals[0],T.pieces(record.proposals[0])[0].id,T.pieces(record.proposals[0])[0].start+1,'n');
  store.save(record);store.save(record);
  assert.equal(JSON.parse(fs.readFileSync(copy,'utf8')).proposals[0].pieces,undefined);
  assert.equal(store.list().projects.length,1);
  store.remove(record.id);assert.equal(fs.existsSync(copy),false);
  const born={...record,id:'00000000-0000-4000-8000-000000000009'};
  store.save(born);projectStore(dir).save(born);
  assert.deepEqual(fs.readdirSync(dir),[born.id+'.json']);
});
test('a tela não guarda mais históricos próprios',()=>{
  for(const f of ['project-review.js','tracks-ui.js','captions5.js','server.js'])
    assert.doesNotMatch(fs.readFileSync(require.resolve('./'+f),'utf8'),/trimHistory|studioActions|histories|undo-cut/,f);
});

const R=require('./test-fixtures/render-args.cjs');
let Src;try{Src=require('./clip-source')}catch{Src={}}
const inputs=args=>args.flatMap((a,i)=>a==='-i'?[[args[i-4]==='-ss'?args[i-3]:args[i-1],args[i-2]==='-t'?args[i-1]:'']]:[]);
test('projeto sem trechos gera os mesmos comandos do FFmpeg da 0.7.0',async()=>{
  const before=require('./test-fixtures/ffmpeg-070.json');
  assert.equal(Object.keys(R.cases).length,10);
  for(const [name,args] of Object.entries(R.cases))assert.deepEqual(await R.commands(...args),before[name],name);
});
test('em ordem usa uma entrada; fora de ordem, repetido ou com intervalo longo abre outra',()=>{
  const ranges=list=>list.map(([start,end])=>({start,end}));
  const starts=list=>Src.sourceRuns(ranges(list)).map(r=>[r.start,r.end,r.ranges.length]);
  assert.deepEqual(starts([[0,5],[7,10]]),[[0,10,2]]);
  assert.deepEqual(starts([[0,5],[5,10]]),[[0,10,1]]);
  assert.deepEqual(starts([[20,30],[0,5],[0,5]]),[[20,30,1],[0,5,1],[0,5,1]]);
  assert.deepEqual(starts([[0,5],[600,605]]),[[0,5,1],[600,605,1]]);
});
test('o corte com trechos busca só o necessário, na ordem, e dura a soma das partes',async()=>{
  const clip={id:1,start:20,end:50,manualBounds:true,pieces:[{id:'c',start:40,end:50},{id:'a',start:20,end:25},{id:'d',start:40,end:50}]};
  const {calls,written}=await R.commands(clip,T.keep(clip));
  assert.equal(calls.length,1);
  const args=calls[0];
  assert.deepEqual(inputs(args).map(x=>x[0]),['40.000','20.000','40.000']);
  assert.equal(args[args.indexOf('-filter_complex')-1],'25.000000');
  assert.match(args[args.indexOf('-filter_complex')+1],/\[1:v\]trim=start=0\.000:end=5\.000/);
  assert.match(written['base.srt'],/00:00:00,000 --> 00:00:10,000[\s\S]*00:00:10,000 --> 00:00:15,000[\s\S]*00:00:15,000 --> 00:00:25,000/);
});
test('vinte sequências nunca abrem mais de oito entradas por vez',async()=>{
  const pieces=Array.from({length:20},(_,i)=>({id:'p'+i,start:200-i*5,end:203-i*5}));
  const clip={id:1,start:105,end:203,manualBounds:true,pieces};
  const {calls}=await R.commands(clip,T.keep(clip));
  assert.ok(calls.length>1);
  assert.ok(calls.every(args=>args.filter(a=>a==='-i').length<=8));
  const last=calls.at(-1);assert.equal(last[last.indexOf('-filter_complex')-1],'60.000000');
});
test('com trechos, pausas e duração mínima não trazem de volta a parte apagada',()=>{
  const clip={start:10,end:40,manualBounds:true,pieces:[{id:'a',start:10,end:12},{id:'b',start:38,end:40}]},full=[{start:0,end:30,outputStart:0}];
  for(const options of [{minimum:20},{fixed:true},{}])assert.equal(T.duration(clip),Src.exportKeep(clip,full,options).reduce((s,r)=>s+r.end-r.start,0));
  assert.deepEqual(Src.exportKeep(c,[{start:0,end:5,outputStart:0}],{minimum:20}),full);
  assert.deepEqual(Src.exportKeep(c,[{start:0,end:25,outputStart:0}],{minimum:20}),[{start:0,end:25,outputStart:0}]);
  const hook={...c,teaser:{start:25,end:30}};
  assert.deepEqual(Src.exportKeep(hook,full,{}),require('./pilot').ranges(hook,hook.teaser));
});
test('faixa presa acompanha cada aparição do trecho; faixa solta fica no tempo final',()=>{
  const clip={start:10,end:40,pieces:[{id:'b',start:30,end:40},{id:'a',start:10,end:20},{id:'b2',start:30,end:40}]},keep=T.keep(clip);
  const {segments}=require('./tracks5');
  assert.deepEqual(segments({start:21,end:23,offset:0,linked:true},30,keep,1).map(s=>[s.start,s.length]),[[1,2],[21,2]]);
  assert.deepEqual(segments({start:21,end:23,offset:0,linked:false},30,keep,1).map(s=>[s.start,s.length]),[[21,2]]);
});
test('texto e rosto seguem o tempo certo depois de reordenar',async()=>{
  const clip={id:1,start:20,end:50,manualBounds:true,pieces:[{id:'b',start:40,end:50},{id:'a',start:20,end:30}],faceTrack:[[20,.2,.5],[50,.8,.5]],
    effects:{overlays:[{kind:'text',text:'Oi',start:41,end:43,x:50,y:50,size:5,color:'#ffffff',opacity:100,style:'plain'}]}};
  const graph=(await R.commands(clip,T.keep(clip))).calls[0].find(a=>a.includes('drawtext'));
  assert.match(graph,/if\(lt\(t,10\.000000\),t\*1\+40\.000000,t\*1\+10\.000000\)/);
  assert.match(graph,/between\([^']*,41,43\)/);
  assert.match(graph,/crop=1080:1920/);
});
const tools={ffmpeg:path.join(__dirname,'tools','ffmpeg.exe')};
test('FFmpeg de verdade: vídeo sintético sai na ordem dos trechos',{skip:!fs.existsSync(tools.ffmpeg)},async t=>{
  const {execFileSync}=require('node:child_process'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-trechos-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ff=args=>execFileSync(tools.ffmpeg,args,{windowsHide:true,cwd:dir,maxBuffer:1e8});
  ff(['-v','error','-f','lavfi','-i','color=red:64x64:r=10:d=1','-f','lavfi','-i','color=lime:64x64:r=10:d=1','-f','lavfi','-i','color=blue:64x64:r=10:d=1','-f','lavfi','-i','sine=frequency=500:duration=3',
    '-filter_complex','[0][1][2]concat=n=3[v]','-map','[v]','-map','3:a','-c:v','libx264','-c:a','aac','fonte.mp4']);
  for(const count of [3,10]){
    const order=Array.from({length:count},(_,i)=>2-i%3),keep=order.map((n,i)=>({start:n+.2,end:n+.6,outputStart:i*.4}));
    const plan=await Src.prepare({file:'fonte.mp4',clipStart:0,keep,folder:dir,base:'x'+count,ffmpeg:tools.ffmpeg,runVideo:async(_,args)=>ff(args)});
    ff(['-v','error',...plan.before,'-filter_complex',Src.trimParts(plan.cuts).join(';'),'-map','[vc]','-map','[ac]','-c:v','libx264','-c:a','aac','saida'+count+'.mp4']);
    order.forEach((n,i)=>{
      const pixel=ff(['-v','error','-ss',(i*.4+.15).toFixed(2),'-i','saida'+count+'.mp4','-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-']);
      assert.equal([...pixel].indexOf(Math.max(...pixel)),n,'parte '+i+' de '+count);
    });
  }
});
