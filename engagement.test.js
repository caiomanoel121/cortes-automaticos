const test=require('node:test');
const assert=require('node:assert/strict');
const {assess}=require('./engagement');
const clip=Object.freeze({start:5,end:15,aiScore:60,heatmapScore:100});
const rows=[{start:0,end:5,text:'Antes?'},{start:5,end:8,text:'Como conseguiu?'},{start:9,end:14,text:'Assim.'}];

test('explica a contribuição dos sinais dentro do corte',()=>{
  const result=assess(clip,rows,{mean:-20,peak:-4,frameRisk:2});
  assert.equal(result.score,60+6+3+8-6);
  for(const cue of ['Pergunta','Replay','Áudio','rosto']) assert.ok(result.summary.includes(cue));
});
test('evita contar replay duas vezes e ignora áudio indisponível',()=>{
  const result=assess({...clip,aiScore:null,score:65},[],{audioFailed:true,mean:-60,silence:10});
  assert.equal(result.score,65);
  assert.doesNotMatch(result.summary,/Volume|Silêncio|rosto/);
});
test('penaliza início tardio, fala interrompida e silêncio',()=>{
  assert.equal(assess(clip,[{start:8,end:17,text:'O quê?'}],{silence:5}).score,60+8-6-9-7);
});
test('mantém a escala e distingue dados ausentes de zero',()=>{
  assert.equal(assess({...clip,aiScore:99},rows).score,100);
  assert.equal(assess({...clip,aiScore:0,heatmapScore:0}).score,0);
  assert.equal(assess({start:0,end:4},{length:0}).score,null);
  assert.equal(assess({...clip,end:5},rows).score,null);
});

test('revisão privilegia fala e mantém duração e limites',()=>{
 const window=require('./engagement').reviewWindow;
 assert.deepEqual(window(rows.slice(1),20,{duration:10}),{start:5,end:15});
 assert.deepEqual(window([],6,{duration:30}),{start:0,end:6});
 assert.deepEqual(window([],100,{contextRange:{min:40,max:60}}),{start:0,end:40});
});
test('não perde a fala quando a última frase ultrapassa a janela',()=>{
 const rows=[{start:0,end:1,text: 'oi'},{start:10,end:50,text:'uma fala longa'}];
 assert.deepEqual(require('./engagement').reviewWindow(rows,60,{duration:20}),{start:10,end:30});
});
