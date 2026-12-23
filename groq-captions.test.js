const assert = require('node:assert/strict');
const {test} = require('node:test');
const {transcribeGroqChunk,MISSING_GROQ_KEY} = require('./groq-captions');

test('envia apenas o áudio ao endpoint da Groq e lê tempos em português',async t => {
  const localFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = localFetch; });
  globalThis.fetch = async (url,init) => {
    assert.equal(url,'https://api.groq.com/openai/v1/audio/transcriptions');
    assert.equal(init.method,'POST');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer gsk_chave_de_teste');
    assert.equal(init.body.get('model'),'whisper-large-v3');
    assert.equal(init.body.get('language'),'pt');
    assert.equal(init.body.get('response_format'),'verbose_json');
    assert.deepEqual(init.body.getAll('timestamp_granularities[]'),['segment','word']);
    const audio = init.body.get('file');
    assert.equal(audio.name,'trecho.flac');
    assert.equal(audio.type,'audio/flac');
    assert.equal(await audio.text(),'fLaC');
    return Response.json({text:'Olá, mundo!',segments:[{start:0.1,end:1.4,text:' Olá, mundo! '}],
      words:[{start:0.1,end:0.7,word:' Olá, '},{start:0.7,end:1.4,word:'mundo!'}]});
  };
  const out = await transcribeGroqChunk(Buffer.from('fLaC'),{
    key:'gsk_chave_de_teste',signal:new AbortController().signal,wordTimes:true
  });
  assert.deepEqual(out.segments,[{start:0.1,end:1.4,text:'Olá, mundo!'}]);
  assert.deepEqual(out.words,[{start:0.1,end:0.7,text:'Olá,'},{start:0.7,end:1.4,text:'mundo!'}]);
});

test('não envia áudio sem chave ou após cancelar e informa o limite da API',async t => {
  const localFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = localFetch; });
  let sent = 0;
  globalThis.fetch = async () => {
    sent++;
    return Response.json({error:'interno da API'},{status:429});
  };
  const controller = new AbortController();
  await assert.rejects(transcribeGroqChunk(Buffer.from('fLaC'),{
    signal:controller.signal
  }),{message:MISSING_GROQ_KEY});
  controller.abort(new Error('Cancelado pelo usuário.'));
  await assert.rejects(transcribeGroqChunk(Buffer.from('fLaC'),{
    key:'gsk_chave_de_teste',signal:controller.signal
  }),/Cancelado pelo usuário/);
  assert.equal(sent,0);
  await assert.rejects(transcribeGroqChunk(Buffer.from('fLaC'),{
    key:'gsk_chave_de_teste',signal:new AbortController().signal
  }),/atingiu o limite da sua conta/);
  assert.equal(sent,1);
});
