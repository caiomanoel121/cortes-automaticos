const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('./server'),'utf8');
const between = (a,b) => source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));

test('complete transcription keeps peaks as hints', () => {
  const flow = between('energy = await scanWavEnergy(audio,signal);','const cleaned = await');
  assert.match(flow,/record.audioPeaks = windows/);
  assert.doesNotMatch(flow,/transcribeHookWindows/);
  for(const name of ['transcribeCloud','transcribeParakeet','transcribeWhisperBlocks']) assert.ok(flow.includes(name+'('));
});

for (const mode of [undefined,'normal','maximum']) {
  test('ranking with selected provider, mode '+mode, async () => {
    const requests = [];
    const env = {
      timeline:require('./timeline-index'), LONG_CLIP_DURATIONS:new Set(),
      processingPreferences:()=>({}), videoEnhancementOptions:()=>({}), ollamaPerformanceOptions:()=>({}),
      resumeChunks:()=>null, rankingCheckpoint:()=>null, audioHint:()=>'', editorialEvidence:'',
      rankClips:async (...args)=>{
        assert.equal(args[3].model,'selected');
        return [{start:30,end:50,aiScore:70,score:70}];
      },
      requestRankingItems:async (ai,messages)=>{
        assert.equal(ai.model,'selected');
        requests.push(JSON.parse(messages[1].content)[0]);
        return [{id:0,score:85}];
      },
      selectRankedClips:async clips=>clips,naturalReviewBounds:clips=>clips,groundClip:()=>({})
    };
    const analyze = vm.runInNewContext(between('function reviewContext','async function rankLongClips')+
      between('async function analyzeProject','function markFeedbackUsed')+'analyzeProject',env);
    const segments=[0,5,30,50,75].map(start=>({start,end:start+2,text:'fala'+start}));
    const input={audioOnly:true,quality:mode && {mode},duration:20,count:1,
      ai:{provider:'api',model:'selected'},enhancements:{recognitionCleanup:false}};
    const result=await analyze({input,segments,sourceDuration:90},{checkpoint:'ranking',signal:new AbortController().signal});
    assert.equal(requests.length,mode==='maximum'?1:0);
    if(mode==='maximum'){
      assert.equal(requests[0].antes,'fala5');
      assert.equal(requests[0].depois,'fala50');
      assert.match(requests[0].amostras,/fala30/);
      assert.equal(result.proposals[0].score,80);
      env.requestRankingItems=async()=>[];
      await assert.rejects(analyze({input,segments,sourceDuration:90},{checkpoint:"ranking",signal:new AbortController().signal}),/Qualidade Máxima/);
    }
  });
}

test('a atualização da 0.5.0 mantém o modelo já em uso',()=>{
  const source=require('node:fs').readFileSync(require.resolve('./server'),'utf8');
  const start=source.indexOf('  server.labKeepModel=');
  const catalog=require('./qwen-catalog.json');
  const run=(saved,files)=>{
    const picked=[],server={};
    require('node:vm').runInNewContext(source.slice(start,source.indexOf('module.exports = server;')).replace(/\}\s*$/,''),{server,require,
      savedSettings:()=>saved,saveSelectedModel:id=>picked.push(id),DEFAULT_OLLAMA_MODEL:'qwen3.5:9b',ALLOWED_MODELS:new Set(catalog.map(item=>item.id))});
    return [server.labKeepModel(item=>files.includes(item.id)),...picked];
  };
  assert.deepEqual(run({model:'qwen4:35b-a3b-q4_K_M'},[]),[true]);
  assert.deepEqual(run({},['qwen3.5:4b']),[true,'qwen3.5:4b']);
  assert.deepEqual(run({},['qwen3.5:4b','qwen3.5:9b']),[false]);
  assert.deepEqual(run({},[]),[false]);
});
