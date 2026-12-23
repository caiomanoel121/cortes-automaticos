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
