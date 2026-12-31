'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('./server'),'utf8');

test('Qwen 9B compacta apenas um corte curto e mantém validação e contexto', async () => {
  const calls = [], answers = [];
  const speech = [{start:0,end:9,text:'Você ganhou?'},{start:9,end:21,text:'Não, eu perdi.'}];
  const clip = {start_id:0,end_id:1,title:speech[1].text,reason:'Ele revela a derrota.',score:80};
  const rank = vm.runInNewContext(source.slice(source.indexOf('function rankingFormat('),
    source.indexOf('function reviewContext(')) + '\nrankClips', {
    AbortSignal, OLLAMA_URL:'local', checks:require('./clip-checks'), modelText:t=>t, clipTags:()=>[], timeline:require('./timeline-index'),
    rankingContext:()=>4096, processingPreferences:()=>({}), ollamaPerformanceOptions:()=>({}),
    guideRanking:messages=>({messages,ids:[]}), parseModelJson:JSON.parse, snapToSpeech:t=>t,
    require:name=>name==='./model-engine.cjs' ? {
      resolve:(segments,[item])=>segments[item.end_id] ? [{...item,start:0,end:21}] : []
    } : require(name),
    localAi:{post:async (_,body)=>{
      calls.push(JSON.parse(JSON.stringify(body)));
      return {ok:true,json:async()=>({message:{content:JSON.stringify({clips:[answers.shift() ?? clip]})}})};
    }}
  });
  const run = (count=1,end=21,model='qwen3.5:9b') => rank(speech,30,count,
    {provider:'ollama',plannedContext:4096,model,audioPeaks:[7]},null,[],end,new AbortController().signal);
  const [result] = await run();
  assert.equal(result.title,clip.title);
  assert.equal(result.reason,clip.reason);
  await run(2);
  await run(1,181);
  await run(1,21,'qwen3.5:27b');
  const [first,...others] = calls;
  assert.equal(first.format.properties.clips.minItems,1);
  assert.equal(first.format.properties.clips.maxItems,1);
  assert.equal(first.options.temperature,0);
  assert.ok(first.messages[0].content.includes(require('./editorial.cjs').instructions));
  assert.match(first.messages[1].content,/#0 .*Você ganhou\?\n#1 .*Não, eu perdi\.\nPicos/);
  for (const other of others) {
    assert.equal(other.format.properties.clips.maxItems,undefined);
    assert.equal(other.options.temperature,0);
    assert.ok(first.options.num_predict < other.options.num_predict);
    assert.ok(first.messages[0].content.length < other.messages[0].content.length);
  }
  // The model once answered with seconds, and temperature 0 repeats the same mistake.
  answers.push({...clip,end_id:35});
  let before = calls.length;
  assert.equal((await run())[0].title,clip.title);
  assert.equal(calls.length,before+2);
  assert.equal(calls.at(-1).messages.length,2);
  assert.match(calls.at(-1).messages[1].content,/#1 .*Não, eu perdi\.\nPicos[^]*#0 a #1\./);
  clip.end_id=99;
  before = calls.length;
  await assert.rejects(run(),/identificadores de fala inválidos/);
  assert.equal(calls.length,before+2);
});
