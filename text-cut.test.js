const test=require('node:test'),assert=require('node:assert/strict');
const X=require('./text-cut'),T=require('./clip-time');
let n=0;const id=()=>'n'+(++n);
const say=(text,at=0,step=.5,length=.4)=>text.split(' ').map((w,i)=>({start:at+i*step,end:at+i*step+length,text:w}));
const cue=(words,id=0)=>({id,start:words[0].start,end:words.at(-1).end,original:words.map(w=>w.text).join(' ')});
const clip=extra=>({id:1,start:0,end:20,...extra});
const spans=c=>T.pieces(c).map(p=>[p.start,p.end]);

test('palavras com tempo viram itens; sem tempo, a frase inteira',()=>{
  const words=say('eu fui lá hoje'),list=X.tokens([cue(words),{id:1,start:5,end:8,original:'uma frase sem palavras'}],words,new Map([[0,'eu vou lá hoje']]));
  assert.deepEqual(list.map(t=>[t.text,t.start,t.end]),[['eu',0,.4],['vou',.5,.9],['lá',1,1.4],['hoje',1.5,1.9],['uma frase sem palavras',5,8]]);
  // Correção com outro número de palavras: não dá para casar, fica o que foi ouvido.
  assert.deepEqual(X.tokens([cue(words)],words,new Map([[0,'fui']])).map(t=>t.text),['eu','fui','lá','hoje']);
  assert.deepEqual(X.tokens([{id:0,start:1,end:2,original:''}],null,new Map()),[]);
});
test('apagar palavras tira o trecho com respiro e dá para trazer de volta',()=>{
  const list=X.tokens([cue(say('a b c d e f'))],say('a b c d e f'),new Map()),c=clip();
  const cut=X.cut(c,list,[2,3],id);
  assert.deepEqual(spans(cut),[[0,.95],[1.95,20]]);
  assert.deepEqual(list.map(t=>X.isOut(cut,t)),[false,false,true,true,false,false]);
  assert.deepEqual(spans(X.restore(cut,list,[2,3],id)),[[0,20]]);
  const half=X.restore(cut,list,[3],id);assert.deepEqual(list.map(t=>X.isOut(half,t)),[false,false,true,false,false,false]);
  assert.deepEqual(spans(X.restore(half,list,[2],id)),[[0,20]]);
});
test('silêncio grande ao lado da palavra fica quase todo; sobra respiro',()=>{
  const words=[...say('a',1),...say('b',5),...say('c',9)],list=X.tokens([cue(words)],words,new Map());
  assert.deepEqual(spans(X.cut(clip(),list,[1],id)),[[0,4.92],[5.48,20]]);
});
test('palavra na emenda ou repetida em dois trechos some dos dois',()=>{
  const words=say('a b c d e f g h',0,1,.8),list=X.tokens([cue(words)],words,new Map());
  const c=clip({start:0,end:8,pieces:[{id:'x',start:4,end:8},{id:'y',start:0,end:4.5},{id:'z',start:4,end:6}]});
  const cut=X.cut(c,list,[4],id);
  assert.ok(T.pieces(cut).every(p=>p.end<=3.92||p.start>=4.88),JSON.stringify(spans(cut)));
  assert.equal(new Set(T.pieces(cut).map(p=>p.id)).size,T.pieces(cut).length);
});
test('trazer de volta a primeira palavra aumenta o corte',()=>{
  const words=say('a b c d',2,1,.8),list=X.tokens([cue(words)],words,new Map()),cut=X.cut(clip({start:2,end:10}),list,[0],id);
  assert.equal(cut.start,2.88);
  const back=X.restore(cut,list,[0],id);assert.equal(back.pieces,undefined);assert.equal(back.start,1.92);
});
test('não deixa apagar tudo',()=>{
  const words=say('a b'),list=X.tokens([cue(words)],words,new Map());
  assert.throws(()=>X.cut(clip({end:1}),list,[0,1],id),/um segundo/);
});
test('sugere pausas, repetições e hesitações, sem mexer no que já saiu',()=>{
  const words=[...say('eu acho eu acho que hum vai'),...say('dar dar certo',6)],list=X.tokens([cue(words)],words,new Map());
  const found=X.suggest(clip(),list);
  assert.deepEqual(found.map(s=>[s.type,s.text]),[['repeat','eu acho'],['filler','hum'],['pause','2,6 s'],['repeat','dar']]);
  const next=X.apply(clip(),list,found,id);
  assert.equal(next.ownPauses,true);
  assert.deepEqual(X.suggest(next,list),[]);
  assert.ok(T.duration(next)<20-3);
});
test('"tirar pausas" automático não age em corte já revisado',()=>{
  const S=require('./clip-source');
  assert.deepEqual(S.exportKeep({start:0,end:10,ownPauses:true},[{start:0,end:2,outputStart:0}]).map(r=>[r.start,r.end]),[[0,10]]);
});
