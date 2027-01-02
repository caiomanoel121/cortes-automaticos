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

const load=f=>{try{return require(f)}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;return {}}};
const A=load('./editor-actions'),L=load('./editor-timeline'),K=load('./editor-keys');
let serial=0;
const ctx=(clip,extra={})=>({project:{id:'p',duration:100,clips:[clip],globalTracks:[]},clip,scope:'clip',selection:{kind:'clip',ids:[]},output:0,kept:null,cues:[],
  media:{start:0,end:100},newId:()=>'novo'+(++serial),...extra});
const base=()=>({id:1,start:10,end:40,selected:true});
test('mudar o início do corte mantém a faixa presa no mesmo ponto da fala',()=>{
  const clip={...base(),tracks:[{id:'a',start:12,end:15,offset:0,linked:true},{id:'b',start:1,end:9,offset:0,linked:true},{id:'c',start:2,end:3,offset:0,linked:false}]};
  const next=T.trim(clip,'0','start',15);
  assert.deepEqual(next.tracks.map(t=>[t.id,t.start,t.end,t.offset]),[['a',7,10,0],['b',0,4,4],['c',2,3,0]]);
  assert.equal(clip.tracks[0].start,12);
});
test('dividir age no item selecionado ou no trecho sob o cursor',()=>{
  const clip={...base(),effects:{speed:2,overlays:[{kind:'text',text:'Oi',start:12,end:20}]},tracks:[{id:'m',kind:'audio',start:0,end:10,offset:1,linked:false}]};
  A.split(ctx(clip,{output:5}));assert.deepEqual(spans(clip.pieces),[[10,15],[15,40]]);
  A.split(ctx(clip,{output:5,selection:{kind:'overlay',ids:['0']}}));
  assert.deepEqual(clip.effects.overlays.map(o=>[o.start,o.end]),[[12,15],[15,20]]);
  A.split(ctx(clip,{output:6,selection:{kind:'track',ids:['m']}}));
  assert.deepEqual(clip.tracks.map(t=>[t.start,t.end,t.offset]),[[0,3,1],[3,10,4]]);
  assert.throws(()=>A.split(ctx(clip,{output:29,selection:{kind:'overlay',ids:['0']}})),/cursor/);
});
test('Q, W, I e O apagam até o cursor em tempo final',()=>{
  const three=()=>({...base(),pieces:[{id:'c',start:30,end:40},{id:'a',start:10,end:20},{id:'b',start:20,end:30}]});
  let clip=three();A.cutSide(ctx(clip,{output:14}),'left');assert.deepEqual(spans(clip.pieces),[[30,40],[14,20],[20,30]]);
  clip=three();A.cutSide(ctx(clip,{output:14}),'right');assert.deepEqual(spans(clip.pieces),[[30,40],[10,14],[20,30]]);
  clip=three();A.mark(ctx(clip,{output:14}),'in');assert.deepEqual(spans(clip.pieces),[[14,20],[20,30]]);
  clip=three();A.mark(ctx(clip,{output:14}),'out');assert.deepEqual(spans(clip.pieces),[[30,40],[10,14]]);
});
test('apagar vários itens de uma vez, e nunca o que está travado',()=>{
  const clip={...base(),effects:{overlays:[{text:'a'},{text:'b'},{text:'c'}]},customCaptions:[{text:'1'},{text:'2'}],tracks:[{id:'x',locked:true},{id:'y'}]};
  A.remove(ctx(clip,{selection:{kind:'overlay',ids:['0','2']}}));assert.deepEqual(clip.effects.overlays.map(o=>o.text),['b']);
  A.remove(ctx(clip,{selection:{kind:'caption',ids:['1']}}));assert.deepEqual(clip.customCaptions.map(o=>o.text),['1']);
  assert.throws(()=>A.remove(ctx(clip,{selection:{kind:'track',ids:['x']}})),/travad/);
  A.remove(ctx(clip,{selection:{kind:'track',ids:['y']}}));assert.deepEqual(clip.tracks.map(t=>t.id),['x']);
  assert.throws(()=>A.remove(ctx(clip)),/Selecione/);
  delete clip.customCaptions;
  A.remove(ctx(clip,{selection:{kind:'caption',ids:['cue:4']}}));assert.deepEqual(clip.captionEdits,[[4,'']]);
});
test('copiar e colar cria itens novos no cursor e respeita a mídia disponível',()=>{
  const clip={...base(),pieces:[{id:'a',start:10,end:20},{id:'b',start:20,end:40}],effects:{overlays:[{text:'t',start:12,end:14}]},tracks:[{id:'m',start:1,end:3,offset:0,linked:false}]};
  const piece=A.copy(ctx(clip,{selection:{kind:'piece',ids:['a']}}));
  assert.deepEqual(A.paste(ctx(clip,{output:25}),piece).kind,'piece');
  assert.deepEqual(spans(clip.pieces),[[10,20],[20,40],[10,20]]);
  assert.equal(new Set(clip.pieces.map(p=>p.id)).size,3);
  const other={id:2,start:50,end:60};
  A.paste(ctx(other),piece);assert.deepEqual([other.start,other.end,spans(other.pieces)],[10,60,[[50,60],[10,20]]]);
  assert.throws(()=>A.paste(ctx({id:3,start:50,end:60},{media:{start:45,end:70}}),piece),/fora do vídeo/);
  assert.throws(()=>A.paste({...ctx(base()),project:{id:'outro',clips:[],globalTracks:[]}},piece),/outro projeto/);
  A.paste(ctx(clip,{output:4}),A.copy(ctx(clip,{selection:{kind:'overlay',ids:['0']}})));
  assert.deepEqual(clip.effects.overlays.map(o=>[o.start,o.end]),[[12,14],[14,16]]);
  A.paste(ctx(clip,{output:8}),A.copy(ctx(clip,{selection:{kind:'track',ids:['m']}})));
  assert.deepEqual(clip.tracks.map(t=>[t.start,t.end]),[[1,3],[8,10]]);
});
test('linha do tempo: ordem das faixas, repetição, velocidade e nada vazio',()=>{
  const clip={...base(),pieces:[{id:'b',start:30,end:40},{id:'a',start:10,end:20},{id:'b2',start:30,end:40}],
    effects:{speed:2,overlays:[{kind:'text',text:'Oi',start:32,end:34},{kind:'image',start:11,end:12}]},
    tracks:[{id:'m',kind:'audio',name:'Música',start:0,end:5,offset:0,linked:false},{id:'v',kind:'video',name:'Câmera',start:20,end:22,offset:0,linked:true}]};
  const items=L.layout({clips:[clip],globalTracks:[]},clip,'clip',{cues:[{id:0,start:12,end:14,text:'fala'}]});
  assert.deepEqual([...new Set(items.map(i=>i.lane))],['video','caption','text','media','audio']);
  const at=(kind,id)=>items.filter(i=>i.kind===kind&&i.id===id).map(i=>[i.left,i.width]);
  assert.deepEqual(at('piece','b2'),[[10,5]]);
  assert.deepEqual(at('overlay','0'),[[1,1],[11,1]]);
  assert.deepEqual(at('caption','cue:0'),[[6,1]]);
  assert.deepEqual(at('track','m'),[[0,5]]);
  assert.deepEqual(at('track','v'),[[0,1],[10,1]]);
  assert.deepEqual([...new Set(L.layout({clips:[base()],globalTracks:[]},base(),'clip',{}).map(i=>i.lane))],['video']);
});
test('montagem põe os cortes marcados em sequência e trava o exportado',()=>{
  const clips=[{...base(),title:'A',effects:{speed:2}},{id:2,start:0,end:9,selected:false},{id:3,start:50,end:60,selected:true,exported:true}];
  const project={clips,globalTracks:[{id:'g',kind:'audio',name:'Trilha',start:2,end:9}]};
  const items=L.layout(project,clips[0],'montage',{lengthOf:c=>(c.end-c.start)/(c.effects?.speed||1)});
  assert.deepEqual(items.map(i=>[i.kind,i.id,i.left,i.width,!!i.locked]),[['cut','1',0,15,false],['cut','3',15,10,true],['track','g',2,7,false]]);
  assert.ok(!L.layout(project,clips[0],'clip',{}).some(i=>i.id==='g'));
});
test('encaixe usa o ponto mais perto dentro da distância; Alt desliga',()=>{
  assert.deepEqual(L.snap(5.05,[0,5,9],.1),{time:5,point:5});
  assert.deepEqual(L.snap(5.3,[0,5,9],.1),{time:5.3,point:null});
  assert.deepEqual(L.snap(5.05,[0,5,9],0),{time:5.05,point:null});
});
test('Ctrl soma, Shift pega o intervalo e clicar em outro tipo recomeça',()=>{
  const items=['a','b','c','d'].map(id=>({kind:'piece',id})),none={kind:'clip',ids:[]};
  let s=L.select(none,items[0],items,{});assert.deepEqual(s,{kind:'piece',ids:['a']});
  s=L.select(s,items[2],items,{shift:true});assert.deepEqual(s.ids,['a','b','c']);
  s=L.select(s,items[1],items,{ctrl:true});assert.deepEqual(s.ids,['a','c']);
  assert.deepEqual(L.select(s,{kind:'track',id:'t'},items,{ctrl:true}),{kind:'track',ids:['t']});
  assert.deepEqual(L.select({kind:'piece',ids:['a']},items[0],items,{ctrl:true}),none);
});
test('cada atalho chama a ação certa e nenhum age ao digitar ou com janela aberta',()=>{
  const press=(key,mods={},target={})=>K.actionFor({key,...mods,target:{closest:s=>target.match&&s.includes(target.match)?{}:null}});
  for(const [key,mods,action] of [[' ',{},'play'],['b',{ctrlKey:true},'split'],['s',{},'split'],['q',{},'cut-left'],['W',{},'cut-right'],['Delete',{},'delete'],['Backspace',{},'delete'],
    ['z',{ctrlKey:true},'undo'],['y',{ctrlKey:true},'redo'],['Z',{ctrlKey:true,shiftKey:true},'redo'],['c',{ctrlKey:true},'copy'],['v',{ctrlKey:true},'paste'],
    ['ArrowLeft',{},'frame-back'],['ArrowRight',{},'frame-forward'],['ArrowLeft',{shiftKey:true},'second-back'],['ArrowRight',{shiftKey:true},'second-forward'],['i',{},'mark-in'],['o',{},'mark-out'],['m',{},'marker']])
    assert.equal(press(key,mods),action,key);
  assert.equal(press('b'),null);assert.equal(press('s',{ctrlKey:true}),null);assert.equal(press('q',{altKey:true}),null);
  for(const key of ['q',' ','Delete'])assert.equal(press(key,{},{match:'textarea'}),null);
  assert.equal(press(' ',{},{match:'button'}),null);assert.equal(press('q',{},{match:'button'}),'cut-left');
  assert.equal(press('ArrowLeft',{},{match:'[type="range"]'}),null);assert.equal(press('q',{},{match:'dialog'}),null);
  assert.ok(K.KEYS.every(k=>k.combo&&k.label&&k.action));
});

const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r\n/g,'\n');
const page=read('index.html');
test('barra de ferramentas: cada ferramenta existe uma vez e é alcançada por um botão',()=>{
  const {DOCK,ICONS,kindOf}=require('./editor-inspector');
  const tools=[...page.matchAll(/data-tool="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(tools).size,tools.length);
  const used=new Set();
  for(const [kind,{title,items}] of Object.entries(DOCK)){
    assert.ok(title&&items.length,kind);
    assert.equal(new Set(items.map(i=>i.id)).size,items.length,kind);
    const own=items.flatMap(i=>i.tools||[]);
    assert.equal(new Set(own).size,own.length,kind);
    for(const item of items){
      assert.ok(item.label&&ICONS[item.icon],kind+' '+item.id);
      assert.equal([item.tools,item.action,item.menu].filter(Boolean).length,1,kind+' '+item.id);
      assert.ok(!item.tools||item.tools.length&&item.tools.length<=5,item.id);
      if(item.menu)assert.match(page,new RegExp('id="'+item.menu+'"[^>]*popover'));
    }
    for(const id of own){assert.ok(tools.includes(id),id);used.add(id);}
  }
  assert.deepEqual([...tools].filter(id=>!used.has(id)),[]);
  const clip={effects:{overlays:[{kind:'text'},{kind:'image'}]}},kind=(k,...ids)=>kindOf({kind:k,ids},clip);
  assert.deepEqual([kind('clip'),kind('piece','a'),kind('overlay','0'),kind('overlay','1'),kind('overlay','9'),kind('track','t'),kind('caption')],['clip','piece','text','media','clip','track','caption']);
});
test('tela única: sem abas e modos antigos, um só Exportar, ids sem repetir',()=>{
  assert.doesNotMatch(page,/data-editor-tab|data-draft-(quick|editor)-only|data-mode=/);
  assert.equal([...page.matchAll(/popovertarget="export-menu"/g)].length,1);
  const ids=[...page.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(ids.filter((id,i)=>ids.indexOf(id)!==i),[]);
  for(const m of page.matchAll(/popovertarget="([^"]+)"/g))assert.match(page,new RegExp('id="'+m[1]+'"[^>]*popover'));
});
test('todo controle usado pelos arquivos do editor existe na página',()=>{
  const made=new Set(['draft-cover']);
  for(const file of ['project-review.js','clip-editor.js','captions5.js','tracks-ui.js','workflow-ui.js'])for(const m of read(file).matchAll(/\bid="([\w-]+)"|\.id\s*=\s*'([\w-]+)'/g))made.add(m[1]||m[2]);
  for(const file of ['project-review.js','clip-editor.js','editor-screen.js','captions5.js','tracks-ui.js','workflow-ui.js'])
    for(const [,id] of read(file).matchAll(/\$\('#([\w-]+)'\)|querySelector\('#([\w-]+)'\)/g).map(m=>[0,m[1]||m[2]]))
      assert.ok(made.has(id)||page.includes('id="'+id+'"'),file+' #'+id);
  for(const [,id] of read('studio5.js').matchAll(/get\('([\w-]+)'\)/g))assert.ok(page.includes('id="'+id+'"'),'studio5 '+id);
});
test('o visual do editor usa só as cores aprovadas e os arquivos entram no instalador',()=>{
  const css=read('editor-theme.css').replace(/\/\*[\s\S]*?\*\//g,'');
  const colors=[...css.matchAll(/:[^;{}]*#[0-9a-f]{3,8}\b[^;{}]*/gi)].map(m=>m[0]).filter(s=>!/#(000|fff)/i.test(s));
  assert.deepEqual(colors,[]);
  for(const [,size] of css.matchAll(/font(?:-size)?:[^;}]*?(\d+)px/g))assert.ok(['12','14','16','22','28','0'].includes(size),size);
  const files=JSON.parse(read('package.json')).build.files,server=read('server.js');
  for(const file of ['editor-inspector.js','editor-actions.js','editor-timeline.js','editor-keys.js','editor-strip.js','editor-screen.js','editor-theme.css']){
    assert.ok(files.includes(file),file);assert.ok(server.includes("'"+file+"'"),file);assert.ok(page.includes('/'+file),file);
  }
});
test('blocos que não se cruzam ficam na mesma linha, em qualquer ordem',()=>{
  const {rows}=require('./editor-timeline');
  assert.deepEqual(rows([{left:32,width:3},{left:0,width:3},{left:3,width:3},{left:4,width:1}]),[0,0,0,1]);
});
test('esticar um item para fora do trecho não volta no tempo do vídeo',()=>{
  const {travel}=require('./editor-timeline');
  // saída 0–3 = fonte 41–44, saída 3–15 = fonte 40–52, saída 15–20 = fonte 60–65
  const source=out=>out<3?41+out:out<15?37+out:45+out;
  assert.equal(travel(source,3,1,1,'end'),45,'segue em linha reta');
  assert.equal(travel(source,14,3,1,'start'),62,'pausa tirada: acompanha o vídeo');
  assert.equal(travel(source,3.5,-1,1,'start'),39.5);
  assert.equal(travel(source,1,1,2,'start'),43,'dentro do trecho vale a posição real');
});
test('separar em dois cortes reparte os trechos, os tempos e as faixas',()=>{
  const {splitSelection,joinSelections}=require('./project-store'),studio=require('./studio-model');
  const clip={id:1,title:'Corte',start:40,end:75,pieces:[{id:'a',start:40,end:52},{id:'b',start:55,end:75},{id:'c',start:41,end:44}],
    tracks:[{id:'l',linked:true,start:2,end:30,offset:0},{id:'s',linked:false,start:0,end:30,offset:0}],effects:{speed:2}};
  const parts=splitSelection(clip,60,9,'b');
  assert.deepEqual(parts.map(p=>[p.id,p.start,p.end,p.pieces.map(x=>[x.start,x.end])]),[[1,40,60,[[40,52],[55,60]]],[9,41,75,[[60,75],[41,44]]]]);
  assert.deepEqual(parts.map(p=>p.title),['Corte · Parte 1','Corte · Parte 2']);
  studio.split(clip,parts);
  assert.deepEqual(parts.map(p=>p.tracks.map(t=>[t.linked,t.start,t.end,t.offset])),[[[true,2,20,0],[false,0,8.5,0]],[[true,1,29,0],[false,0,21.5,8.5]]]);
  assert.equal(new Set(parts.flatMap(p=>p.tracks.map(t=>t.id))).size,4);
  assert.throws(()=>splitSelection(clip,55.02,9,'b'),/cursor/);
  assert.throws(()=>splitSelection({...clip,pieces:clip.pieces.slice(0,2)},74.5,9,'b'),/um segundo/);
  assert.equal(clip.pieces.length,3);
  const joined=joinSelections(parts[0],parts[1]);
  studio.join(parts[0],parts[1],joined);
  assert.deepEqual([joined.start,joined.end,joined.pieces.map(x=>[x.start,x.end])],[40,75,[[40,52],[55,60],[60,75],[41,44]]]);
  assert.equal(new Set(joined.pieces.map(p=>p.id)).size,4);
  assert.deepEqual(joined.tracks.map(t=>[t.linked,t.start,t.end]),[[true,2,20],[false,0,8.5],[true,2,30],[false,8.5,30]]);
});
test('juntar cortes afastados cria dois trechos; encostados continuam um só',()=>{
  const {joinSelections}=require('./project-store'),studio=require('./studio-model');
  const far=joinSelections({id:1,start:50,end:60},{id:2,start:10,end:20});
  assert.deepEqual([far.start,far.end,far.pieces.map(p=>[p.start,p.end])],[10,60,[[50,60],[10,20]]]);
  const first={id:1,start:50,end:60,tracks:[{id:'a',linked:true,start:1,end:2}]};
  studio.join(first,{id:2,start:10,end:20},far);
  assert.equal(far.tracks[0].start,41,'a faixa presa ao vídeo segue o mesmo instante');
  const near=joinSelections({id:1,start:10,end:20},{id:2,start:20,end:30});
  assert.deepEqual([near.start,near.end,near.pieces],[10,30,undefined]);
  assert.throws(()=>joinSelections({id:1,start:1,end:3}),/próximo/);
});
test('arrastar um corte na montagem leva para qualquer posição',()=>{
  const {moveSelection}=require('./project-store'),ids=(...a)=>a.map(id=>({id}));
  assert.deepEqual(moveSelection(ids(1,2,3,4),1,2).map(c=>c.id),[2,3,1,4]);
  assert.deepEqual(moveSelection(ids(1,2,3,4),4,-3).map(c=>c.id),[4,1,2,3]);
  for(const step of [0,1.5,9,-1,NaN,undefined])assert.throws(()=>moveSelection(ids(1,2,3),1,step),/movido/);
});
test('desfazer mostra o nome da ação que a operação devolveu',()=>{
  const {createStore}=require('./editor-store'),store=createStore({save:async()=>{},structural:async()=>({}),wait:()=>0,cancel(){}});
  store.open({id:'p',clips:[{id:1,title:'a',start:0,end:9,selected:true}]});
  store.edit('Editar',p=>{p.clips[0].title='b';return 'Dividir';});
  assert.equal(store.undoLabel,'Dividir');
  store.edit('Título',p=>{p.clips[0].title='c';});
  assert.equal(store.undoLabel,'Título');
});
test('lugar da legenda: limites, quebra de linha e texto igual ao de hoje sem escolha',()=>{
  const {captionPlace,normalizeCaptionPos}=require('./editor-layout'),{toAss,placedAss}=require('./subtitle-highlight');
  assert.deepEqual(captionPlace({x:.5,y:.4}),{x:.5,y:.4,width:1});
  assert.deepEqual(captionPlace({x:.3,y:2}),{x:.3,y:.95,width:.6});
  assert.deepEqual(captionPlace({x:0,y:0}),{x:.2,y:.05,width:.4});
  assert.equal(normalizeCaptionPos(null),null);
  assert.throws(()=>normalizeCaptionPos({x:'a',y:1}),/legenda/);
  const srt='1\n00:00:01,000 --> 00:00:02,000\nOlha {isso} aqui\n',words=[];
  const vertical=placedAss(srt,{horizontal:false,captionPos:{x:.3,y:.25}});
  assert.match(vertical,/PlayResX: 384\nPlayResY: 288/);
  assert.match(vertical,/\\an5\\pos\(115\.2,72\)\}Olha \(isso\) aqui/);
  assert.match(vertical,/Dialogue: 0,0:00:01\.00,0:00:02\.00/);
  assert.match(vertical,/,5,88,88,0,1/,'margens deixam 60% × 90% da largura');
  const pink=toAss(srt,words,{horizontal:false,captionY:.42,captionPos:{x:.7,y:.5}});
  assert.match(pink,/\\pos\(756,960\)/);assert.match(pink,/WrapStyle: 0/);
  assert.match(toAss(srt,words,{horizontal:false}),/WrapStyle: 2/);
});
test('legenda personalizada aceita posição na largura; sem ela, nada muda',async t=>{
  const {normalize,script}=require('./captions-render'),row={text:'oi',start:1,end:2};
  assert.equal('x' in normalize([row])[0],false);
  assert.equal(normalize([{...row,x:30}])[0].x,30);
  for(const x of [10,90,'a'])assert.throws(()=>normalize([{...row,x}]),/legenda 1/);
  assert.match(script(normalize([row]),1080,1920),/pos\(540,1536\)/);
  assert.equal(script(normalize([row]),1080,1920),script(normalize([{...row,x:50}]),1080,1920));
  const left=script(normalize([{...row,x:30}]),1080,1920);
  assert.match(left,/pos\(324,1536\)/);assert.match(left,/,5,248,248,0,1/);
});
test('mover legenda: só esta, todas, outros cortes e voltar ao padrão',()=>{
  const A=require('./editor-actions');
  const auto={id:1},own={id:2,customCaptions:[{text:'a',y:80},{text:'b',y:80}]},done={id:3,exported:true};
  A.placeCaption(auto,{x:.912,y:.2},{});assert.deepEqual(auto.captionPos,{x:.8,y:.2});
  A.placeCaption(own,{x:.4,y:.3},{index:1});assert.deepEqual(own.customCaptions.map(c=>[c.x,c.y]),[[undefined,80],[40,30]]);
  A.placeCaption(own,{x:.5,y:.6},{});assert.deepEqual(own.customCaptions.map(c=>[c.x,c.y]),[[50,60],[50,60]]);
  assert.deepEqual(A.captionPlaceOf(own,1),{x:.5,y:.6});
  A.spreadCaption({clips:[auto,own,done]},auto);
  assert.deepEqual([own.customCaptions[0].x,own.customCaptions[0].y,done.captionPos],[80,20,undefined]);
  A.placeCaption(auto,null,{});assert.equal('captionPos' in auto,false);
  A.placeCaption(own,null,{});assert.deepEqual(own.customCaptions.map(c=>['x' in c,c.y]),[[false,80],[false,80]]);
});
test('cores da prévia iguais às do FFmpeg',()=>{
  const {gradePixels,color,normalize}=require('./clip-effects');
  // Valores medidos com o FFmpeg do app em quadros lisos de 16×16. Folga de 4 níveis: o FFmpeg arredonda em YUV de 8 bits.
  const cols=[[128,128,128],[224,172,140],[255,255,255],[40,40,40],[200,60,30],[20,90,200],[90,160,70],[235,235,235],[70,50,45],[0,0,0]];
  const run=(list,grade)=>{const data=Uint8ClampedArray.from(list.flatMap(c=>[...c,255]));gradePixels(data,grade);return list.map((_,i)=>[...data.slice(i*4,i*4+4)]);};
  const near=(got,want)=>got.forEach((p,i)=>{assert.equal(p[3],255);want[i].forEach((v,k)=>assert.ok(Math.abs(p[k]-v)<=4,JSON.stringify([i,p,want[i]])));});
  const clip={start:0,end:9},look=name=>color(normalize({look:name},clip));
  near(run(cols,look('warm')),[[128,128,128],[224,172,140],[255,255,255],[47,40,34],[200,60,30],[20,90,200],[90,160,70],[235,235,235],[86,50,31],[0,0,0]]);
  near(run(cols,look('cool')),[[128,128,128],[224,172,140],[255,255,255],[35,40,47],[200,60,30],[20,90,200],[90,160,70],[235,235,235],[60,50,61],[0,0,0]]);
  near(run(cols.slice(0,6),color(normalize({brightness:10,contrast:120,look:'vivid'},clip))),[[156,158,155],[255,208,163],[255,255,255],[48,51,48],[255,71,27],[17,113,255]]);
  near(run(cols.slice(0,6),color(normalize({brightness:-10,contrast:80,look:'mono'},clip))),[[93,96,92],[138,141,138],[194,197,194],[22,24,21],[69,72,69],[55,58,55]]);
});
test('título de abertura some em 4 s e efeito desconhecido é mantido',()=>{
  const fx=require('./clip-effects');
  assert.deepEqual([0,3.99,4,9].map(fx.titleVisible),[true,true,false,false]);
  const saved=fx.normalize({speed:2,holograma:{força:3}},{start:0,end:9});
  assert.deepEqual(saved.holograma,{força:3});assert.deepEqual(fx.unknown(saved),['holograma']);
  assert.deepEqual(fx.unknown(fx.normalize({speed:2},{start:0,end:9})),[]);
});
test('Ver resultado: recorta até 10 s em volta do cursor sem mudar o corte',()=>{
  const T=require('./clip-time');
  const clip={id:1,start:40,end:75,pieces:[{id:'a',start:40,end:52},{id:'b',start:55,end:75},{id:'c',start:41,end:44}],
    layout:{title:{text:'Oi'}},effects:{speed:1,videoIn:1,videoOut:2,audioIn:1,audioOut:1},
    tracks:[{id:'l',linked:true,start:16,end:30,offset:0},{id:'s',linked:false,start:0,end:20,offset:1}]},copy=structuredClone(clip);
  const mid=T.excerpt(clip,14,10);
  assert.deepEqual([mid.from,mid.clip.pieces.map(p=>[p.start,p.end])],[9,[[49,52],[55,62]]]);
  assert.deepEqual([mid.clip.layout.title.text,mid.clip.effects.videoIn,mid.clip.effects.videoOut],['',0,0]);
  assert.deepEqual(mid.clip.tracks.map(t=>[t.id,t.start,t.end,t.offset]),[['l',7,21,0],['s',0,11,10]]);
  const first=T.excerpt(clip,6,10);assert.deepEqual([first.from,first.clip.layout.title.text,first.clip.effects.videoIn],[0,'Oi',1]);
  const last=T.excerpt(clip,34.9,10);assert.deepEqual([last.from,last.clip.effects.videoOut,last.clip.effects.videoIn],[25,2,0]);
  assert.equal(T.duration(T.excerpt({...clip,effects:{speed:2}},20,10).clip),20,'10 s já acelerados');
  assert.equal(T.duration(T.excerpt({id:2,start:0,end:3},1,10).clip),3);
  assert.deepEqual(clip,copy);
  // Pausas tiradas também somem do resultado.
  assert.deepEqual(T.keep(T.excerpt({id:3,start:10,end:20},1,10,[{start:0,end:2},{start:5,end:10}]).clip).map(r=>[r.start,r.end]),[[0,2],[5,10]]);
});
test('revisão 0.8.0: arraste cancelado não fica gravado, e nada pendente se perde',async()=>{
  const calls=[],project={id:'p',clips:[{id:1,start:10,end:20,selected:true}]};
  const store=S.createStore({save:async p=>{calls.push(p.clips[0].end)},setTimer(){},clearTimer(){}});store.open(project);
  store.edit('x',p=>{p.clips[0].end=21});store.begin('Aparar');store.preview(p=>{p.clips[0].end=15});
  await store.flush();assert.deepEqual(calls,[21]);assert.equal(project.clips[0].end,15);
  store.cancel();assert.equal(project.clips[0].end,21);
});
test('revisão 0.8.0: transcrição nova não recebe correções antigas ao desfazer',async()=>{
  const project={id:'p',clips:[{id:1,start:10,end:20,selected:true,captionEdits:[[3,'velho']]},{id:2,start:1,end:9,captionEdits:[[7,'fica']]}]};
  const store=S.createStore({save:async()=>{},setTimer(){},clearTimer(){}});store.open(project);
  store.edit('x',p=>{p.clips[0].end=21});
  project.clips[0].captionEdits=[];store.forget(1,['captionEdits','captionTimes']);
  await store.undo();assert.equal(project.clips[0].end,20);assert.deepEqual(project.clips[0].captionEdits,[]);assert.deepEqual(project.clips[1].captionEdits,[[7,'fica']]);
  assert.match(fs.readFileSync('server.js','utf8'),/action==='restore-cuts'[\s\S]{0,700}captionAlternative/);
});
test('revisão 0.8.0: lista de legendas vazia é diferente de legenda automática',async()=>{
  const project={id:'p',clips:[{id:1,start:10,end:20,customCaptions:[{start:11,end:12,text:'a',y:80}]}]};
  const store=S.createStore({save:async()=>{},setTimer(){},clearTimer(){}});store.open(project);
  store.edit('x',p=>{p.clips[0].customCaptions=[]});await store.undo();assert.equal(project.clips[0].customCaptions.length,1);
  await store.redo();assert.deepEqual(project.clips[0].customCaptions,[]);
});
test('revisão 0.8.0: juntar e separar mantêm a abertura, e não perdem ajustes',()=>{
  const P=require('./project-store'),clip={id:1,start:10,end:40,teaser:{start:25,end:30}};
  assert.ok(T.openingRanges(clip));
  assert.deepEqual(spans(P.joinSelections(clip,{id:2,start:40,end:50}).pieces),[[25,30],[10,25],[30,40],[40,50]]);
  const [a,b]=P.splitSelection(clip,27,9,'0');
  assert.deepEqual([spans(T.pieces(a)),spans(T.pieces(b))],[[[25,27]],[[27,30],[10,25],[30,40]]]);
  const plain={id:1,start:10,end:20};
  assert.throws(()=>P.joinSelections(plain,{id:2,start:20,end:30,captionPos:{x:.5,y:.1}}),/mesmos/);
  assert.throws(()=>P.joinSelections({...plain,square:true},{id:2,start:20,end:30}),/mesmos/);
  assert.deepEqual(P.joinSelections({...plain,square:false,captionEdits:[]},{id:2,start:20,end:30,markers:[{id:'m',time:21}]}).markers,[{id:'m',time:21}]);
});
test('revisão 0.8.0: trecho curto repetido pode ser salvo',()=>{
  const P=require('./project-store'),pieces=[{id:'a',start:1,end:1.6},{id:'b',start:1,end:1.6}];
  assert.equal(P.prepareSelections([{id:1,start:1,end:9}],[{id:1,selected:true,start:1,end:1.6,pieces}],10)[0].end,1.6);
  assert.throws(()=>P.prepareSelections([{id:1,start:1,end:9}],[{id:1,selected:true,start:1,end:1.6}],10));
});
test('revisão 0.8.0: Ver resultado logo depois de mexer num campo não se cancela',async()=>{
  const nodes={},el=()=>({hidden:true,textContent:'',addEventListener(){},pause(){},removeAttribute(){},load(){},focus(){},play:async()=>{}});
  let notify,sent=[],dirty=true;const c={id:1,effects:{}};
  const box={window:{cortesEffects:require('./clip-effects')},$:id=>nodes[id]??=el(),draftProject:{id:'p',clips:[c]},draftIndex:0,draftVideo:{pause(){}},draftOutput:()=>0,draftKept:()=>null,encodeURIComponent,
    api:async(url)=>{sent.push(url.split('/').pop());return {file:'f'}},flushCaptionDrafts:async()=>{},flushEditorSave(){if(dirty){dirty=false;notify('change')}return Promise.resolve()},cortesStore:{subscribe(fn){notify=fn}}};
  require('node:vm').runInNewContext(fs.readFileSync('result-view.js','utf8'),box);
  await nodes['#result-open'].onclick();assert.deepEqual(sent,['preview-result']);assert.equal(nodes['#result-view'].hidden,false);
  const run=nodes['#result-open'].onclick();notify('change');await run;
  assert.equal(nodes['#draft-message'].textContent,'');assert.equal(nodes['#result-view'].hidden,true);assert.equal(sent.filter(x=>x==='preview-result').length,1);
});
test('título digitado enquanto o app procura outro corte não se perde na volta',async()=>{
  let working=true;const sent=[];const timers=new Map();let n=0;
  const store=S.createStore({save:async p=>{if(working)return false;sent.push(structuredClone(p))},setTimer:fn=>{timers.set(++n,fn);return n},clearTimer:id=>timers.delete(id)});
  const from=()=>({id:'p',skipPauses:false,globalTracks:[],clips:[{id:1,start:0,end:30,selected:true,title:'Antigo'},{id:2,start:40,end:60,selected:true,title:'Dois'}]});
  const project=from();store.open(project);
  Object.assign(project.clips[0],{title:'Meu título',titleEdited:true});store.commit();store.queue();
  for(const fn of [...timers.values()])fn();await drain();
  const back=from();back.clips.push({id:3,start:70,end:90,selected:true,title:'Novo'});back.clips[1].end=61;
  working=false;store.open(back);
  assert.equal(back.clips[0].title,'Meu título');assert.equal(back.clips[1].end,61,'O que mudou no servidor continua valendo.');
  await store.flush();
  assert.equal(sent.at(-1).clips[0].title,'Meu título');assert.equal(sent.at(-1).clips.length,3);
});
test('o que já foi gravado não volta por cima do servidor',async()=>{
  const {store,project}=setup();
  Object.assign(project.clips[0],{title:'A',titleEdited:true});store.commit();store.queue();await store.flush();
  const back=structuredClone(project);back.clips[0].title='B';store.open(back);
  assert.equal(back.clips[0].title,'B');
});
