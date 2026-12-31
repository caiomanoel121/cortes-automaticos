const test=require('node:test'),assert=require('node:assert/strict');
const {describeAgain,lightest}=require('./describe-clip');
const segments=[{start:0,end:4,text:'Eu servi uma xícara de café para o meu sogro.'},{start:4.1,end:8,text:'Ele provou e fez uma careta enorme na hora.'},{start:8.1,end:12,text:'Aí eu percebi que tinha colocado sal no café.'}];
const [a,b,c]=segments.map(s=>s.text),clip={start:0,end:12,title:'Sal no café',description:a};
const quiet=async run=>{const warn=console.warn;console.warn=()=>{};try{await run();}finally{console.warn=warn;}};
test('outra descrição usa as falas que a IA escolheu, palavra por palavra',async()=>{
  assert.equal(await describeAgain({clip,segments,ask:async()=>({opcoes:[[1],[0,1]]})}),b);
  assert.equal(await describeAgain({clip,segments,used:[b],ask:async()=>({opcoes:[[1],[0,1]]})}),a+' '+b);
});
test('escolha repetida, inexistente ou fora de ordem é ignorada',async()=>{
  const text=await describeAgain({clip,segments,used:[b],ask:async()=>({opcoes:[[0],[1],[9],[2,0],[0,1,2],'x',null]})});
  assert.equal(text,a+' '+b);
});
test('texto com assuntos no fim conta como já usado',async()=>{
  assert.notEqual(await describeAgain({clip,segments,used:[b+'\n\n#café #sogro'],ask:async()=>({opcoes:[[1]]})}),b);
});
test('sem IA nunca repete, deixa o final por último e avisa quando acaba',()=>quiet(async()=>{
  const ask=async()=>{throw Error('sem IA');},used=[];
  for(let text;(text=await describeAgain({clip,segments,used,ask}));){assert.ok(!used.includes(text)&&text!==a);used.push(text);assert.ok(used.length<9);}
  assert.equal(used[0],a+' '+b);assert.ok(used.length>=4);assert.equal(used.findIndex(text=>text.includes(c)),2);
  assert.equal(await describeAgain({clip,segments:[],ask}),null);
}));
test('texto curto usa a IA mais leve que já está no PC',()=>{
  const catalog=require('./qwen-catalog.json');
  assert.equal(lightest(['qwen3.5:9b','outra','qwen3.5:4b'],catalog),'qwen3.5:4b');
  assert.equal(lightest(['outra'],catalog),undefined);
});
