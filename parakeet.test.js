const assert = require('node:assert/strict');
const {test} = require('node:test');
const {parakeetWordReader,groupCaptionWords} = require('./subtitle-tools');

test('reconstrói palavras com acentos e pontuação a partir dos tempos do Parakeet', () => {
  const reader = parakeetWordReader();
  reader.push('Segment 0: [0 -> 3002] "Já chegou, Júlio!"');
  reader.push('  [ 0] id= 343 frame=11 dur_idx=3 dur_val=3 p=0.9992 plog=-0.0008 t0= 88 t1= 112 word_start=true "▁J"');
  reader.push('  [ 1] id=7948 frame=14 dur_idx=2 dur_val=2 p=1.0000 plog=-0.0000 t0=112 t1=128 word_start=false "á"');
  reader.push('  [ 2] id=4007 frame=20 dur_idx=4 dur_val=4 p=0.9999 plog=-0.0001 t0=160 t1=192 word_start=true "▁chegou"');
  reader.push('  [ 3] id=7877 frame=24 dur_idx=1 dur_val=1 p=0.4646 plog=-0.7665 t0=192 t1=192 word_start=false ","');
  reader.push('  [ 4] id=4007 frame=33 dur_idx=4 dur_val=4 p=0.9999 plog=-0.0001 t0=264 t1=296 word_start=true "▁Júlio"');
  reader.push('  [ 5] id=7877 frame=37 dur_idx=1 dur_val=1 p=0.4646 plog=-0.7665 t0=296 t1=296 word_start=false "!"');
  assert.deepEqual(reader.words,[
    {start:0.88,end:1.28,text:'Já'}, {start:1.6,end:1.92,text:'chegou,'}, {start:2.64,end:2.96,text:'Júlio!'}
  ]);
  assert.deepEqual(groupCaptionWords([...reader.words,{start:3.04,end:3.28,text:'Sim.'}]),[
    {start:0.88,end:2.96,text:'Já chegou, Júlio!'}, {start:3.04,end:3.28,text:'Sim.'}
  ]);
});

test('tempos DTW respeitam a pausa que a divisão por letras ignorava',()=>{
  const {phraseWords}=require('./subtitle-tools');
  const token=(text,t_dtw)=>({text,t_dtw});
  const phrase={start:0,end:10,text:'Mas isso não.',tokens:[token('[_BEG_]',-1),token(' Mas',50),token(' is',600),token('so',620),token(' n�',640),token('�o',640),token('.',700)]};
  const words=phraseWords(phrase,100,110);
  assert.deepEqual(words.map(w=>w.text),['Mas','isso','não.']);
  assert.deepEqual(words.map(w=>w.start),[100.5,106,106.4]);
  // A caption must leave the screen during the pause.
  assert.equal(words[0].end,102);
  assert.ok(words.every((w,i)=>w.end>w.start&&w.end<=(words[i+1]?.start??110)));
});

test('sem tempos DTW válidos a frase continua dividida pelas letras',()=>{
  const {phraseWords}=require('./subtitle-tools');
  const old=phraseWords({start:0,end:1.6,text:'ab cd'},10,20);
  assert.deepEqual(old,[{text:'ab',start:10,end:10.8},{text:'cd',start:10.8,end:11.6}]);
  for(const tokens of [[{text:' ab',t_dtw:-1},{text:' cd',t_dtw:90}],[{text:' ab',t_dtw:90},{text:' cd',t_dtw:20}],[{text:' ab cd',t_dtw:5}]])
    assert.deepEqual(phraseWords({start:0,end:1.6,text:'ab cd',tokens},10,20),old);
  // Equal times and the end of the clip still leave every word visible and in order.
  const tight=phraseWords({start:0,end:2,text:'ab cd ef',tokens:[{text:' ab',t_dtw:199},{text:' cd',t_dtw:199},{text:' ef',t_dtw:199}]},0,2,1.9);
  assert.equal(tight.length,3);
  assert.ok(tight.every((w,i)=>w.start>=1.9&&w.end>w.start&&w.end<=2&&(!i||w.start>=tight[i-1].end)));
});

test('a última palavra da frase não atrasa a frase seguinte',()=>{
  const {clipWords}=require('./subtitle-tools');
  const phrase=(start,end,text,times)=>({start,end,text,tokens:text.split(' ').map((w,i)=>({text:' '+w,t_dtw:times[i]*100}))});
  const words=clipWords([phrase(0,1,'eu fui',[.25,.5]),phrase(1,2,'mas voltei',[1,1.25]),phrase(6,8,'depois',[6])],10,20);
  assert.deepEqual(words.map(w=>[w.text,w.start,w.end]),
    [['eu',10.25,10.5],['fui',10.5,11],['mas',11,11.25],['voltei',11.25,12.75],['depois',16,17.5]]);
});
