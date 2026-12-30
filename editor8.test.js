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
