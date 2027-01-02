const {captionFile} = require('./workflow-support');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { PassThrough } = require('node:stream');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { promisify } = require('node:util');
const { test } = require('node:test');
const {projectStore} = require('./project-store');
// The simulated Ollama must not depend on the machine's own configuration.
delete process.env.OLLAMA_MODELS;
require('./local-ai').post = (url,body,signal) => fetch(url,{method:'POST',body:JSON.stringify(body),signal});
const {rankingContext,downloadOptions,processingTotals} = require('./performance-plan');
const {relatedClips,filterRecognitionLoops} = require('./video-analysis');
const {processReading} = require('./performance-monitor');
const {cutFeedbackStore,guideRanking} = require('./cut-feedback');
const {embeddingModel,semanticFeedback} = require('./feedback-embedding');
const {trainGroups,predict} = require('./rank-training');
const {trainingData,rankerStore,adjustRanking,vectorize} = require('./trainable-ranker');

test('ajusta o contexto ao pedido e só muda o download no perfil escolhido', () => {
  assert.equal(rankingContext([{content:'Olá'}],620,16384,true),2048);
  assert.equal(rankingContext([{content:'Oi'}],620,16384,false),16384);
  assert.equal(rankingContext([{content:'f'.repeat(17000)}],620,16384,true),8192);
  assert.equal(rankingContext([{content:'f'.repeat(22000)}],620,4096,true),4096);
  assert.deepEqual(downloadOptions('balanced',0),['--concurrent-fragments','8']);
  assert.deepEqual(downloadOptions('fast',1080),['--concurrent-fragments','8','--format-sort','res:1080']);
  assert.deepEqual(processingTotals({download:200,ranking:700,export:300,toReviewMs:900}),{review:900,total:1200});
});

test('filtra um loop de reconhecimento sem remover repetições curtas de fala', () => {
  const repeated = Array.from({length:8},(_,i) => ({start:i,end:i+1,text:'O que eu posso fazer?'}));
  const natural = [{start:8,end:9,text:'Tenta de novo.'},{start:9,end:10,text:'Tenta de novo.'},
    {start:15,end:16,text:'Troca de assunto.'}];
  const filtered = filterRecognitionLoops([...repeated,...natural]);
  assert.deepEqual(filtered.segments,[repeated[0],...natural]);
  assert.equal(filtered.discarded.length,7);
});

test('o painel mede a árvore do app com CPU, memória privada e motores gráficos por PID', () => {
  const start = '134418964471611283';
  const end = (BigInt(start)+1000n).toString();
  const rows = [
    [1,0,'Cortes Automaticos',90,'1000','100'],
    [2,1,'Cortes Automaticos#1',150,'100','120'],
    [3,2,'ffmpeg',50,'2000','200'],
    [4,1,'powershell',90,'30000','150'],
    [5,1,'chrome',800,'40000','140'],
    [6,5,'chrome#1',700,'50000','150'],
    [7,1,'ollama',500,'10000','160'],
    [10,7,'ollama#1',250,'1000','200'],
    [8,0,'outro-programa',999,'80000','200'],
    [9,2,'pid-antigo',500,'3000','110']
  ];
  const previous = {stamp:start,processes:rows};
  const current = {stamp:end,processes:rows.map(([pid,parent,name,ram,cpu,birth]) =>
    [pid,parent,name,ram,(BigInt(cpu)+(pid <= 3 ? 300n : 3000n)).toString(),birth]),
    engines:[[2,'gpu-a-decoder',19],[3,'gpu-a-decoder',28],[1,'gpu-a-copy',6],[5,'gpu-a-decoder',100],[8,'gpu-b',100],[10,'gpu-a-decoder',31]]};
  assert.deepEqual(processReading(current,previous,1,4,4),{cpu:22.5,gpu:47,ramUsed:290,processCount:3});
  assert.deepEqual(processReading({...current,engines:null},null,1,4,4),{cpu:null,gpu:null,ramUsed:290,processCount:3});
  assert.equal(processReading({...current,engines:[]},previous,1,4,4).gpu,0);
  assert.equal(processReading(current,previous,999,4,4),null);
  assert.deepEqual(processReading(current,previous,7,4,4,'ollama'),{cpu:100,gpu:31,ramUsed:750,processCount:2});
});

test('variedade textual compara a fala sem baixar um modelo', async () => {
  const clips = [{text:'Relato sobre a viagem de ônibus para Salvador'},
    {text:'Relato sobre a viagem de ônibus para Salvador'},
    {text:'Treinador comenta a final do campeonato estadual'}];
  const related = await relatedClips('',clips,false,AbortSignal.timeout(1000),() => {});
  assert.equal(related(0,1),true);
  assert.equal(related(0,2),false);
});

test('a memória substitui decisões e usa exemplos de vídeos diferentes do mesmo formato',async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'memoria cortes '));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const file = path.join(root,'memoria.json');
  const memory = cutFeedbackStore(file);
  const previous = {id:randomUUID(),input:{url:'https://www.youtube.com/watch?v=old',duration:45},
    segments:[{start:0,end:4,text:'Contexto de uma viagem a Salvador.'},
      {start:5,end:20,text:'história planejar roteiro Salvador trânsito'},{start:25,end:45,text:'outro trecho para descartar'}],
    proposals:[{id:0,start:5,end:20},{id:1,start:25,end:45}]};
  assert.equal(memory.remember(previous,[previous.proposals[0],{...previous.proposals[1],selected:false,discardReason:'hook'}]),2);
  memory.remember(previous,[{...previous.proposals[0],start:0,manualBounds:true}]);
  assert.equal(memory.examplesFor(previous).length,0);
  const newer = {id:randomUUID(),input:{url:'https://www.youtube.com/watch?v=new',duration:45}};
  const {ids,messages} = guideRanking([{role:'system',content:'Selecione cortes.'},{role:'user',content:'Transcrição atual sobre Salvador'}],
    cutFeedbackStore(file).examplesFor(newer));
  assert.equal(ids.length,2);
  assert.deepEqual(memory.stats(),{remembered:2,used:0,profiles:['Geral']});
  memory.markUsed(new Set([...ids,'id inexistente']));
  memory.markUsed(new Set(ids));
  assert.deepEqual(cutFeedbackStore(file).stats(),{remembered:2,used:2,profiles:['Geral']});
  memory.remember(previous,[{...previous.proposals[1],selected:true}]);
  assert.deepEqual(cutFeedbackStore(file).stats(),{remembered:2,used:2,profiles:['Geral']});
  assert.match(messages[1].content,/"decisao":"ajustado"/);
  assert.match(messages[1].content,/"ajusteInicioSeg":-5/);
  assert.match(messages[1].content,/"decisao":"descartado"/);
  assert.match(messages[1].content,/"motivo":"Gancho fraco"/);
  assert.doesNotMatch(messages[1].content,/https:\/\/|watch\?v=/);
  assert.equal(cutFeedbackStore(file).examplesFor({...newer,input:{...newer.input,horizontal:true}}).length,0);
  const podcast = {...previous,id:randomUUID(),input:{...previous.input,memoryProfile:'Podcast do Caio'}};
  memory.remember(podcast,[podcast.proposals[0]]);
  assert.equal(memory.examplesFor(newer).length,2);
  assert.equal(memory.examplesFor({...newer,input:{...newer.input,memoryProfile:'  PODCAST  DO CAIO '}}).length,1);
  assert.deepEqual(memory.stats().profiles,['Podcast do Caio','Geral']);
});

test('a busca semântica encontra um exemplo com palavras diferentes e reaproveita o cache',async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'vetores cortes '));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const file = path.join(root,'vetores.json');
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = [];
  globalThis.fetch = async (url,options) => {
    assert.equal(url,'http://127.0.0.1:11434/api/embed');
    const body = JSON.parse(options.body);
    assert.equal(body.model,embeddingModel);
    assert.equal(body.options.num_gpu,0);
    calls.push(body);
    const embeddings = body.input.map(phrase => {
      const vector = Array(1024).fill(0);
      vector[/goleiro|defesa/i.test(phrase) ? 0 : 1] = 1;
      return vector;
    });
    return Response.json({embeddings});
  };
  const examples = [
    {entry:{id:'irrelevante',speech:'O jogador falou sobre o carro.',decision:'aprovado'},terms:new Set(['jogador'])},
    {entry:{id:'relevante',speech:'O goleiro pegou o pênalti.',decision:'aprovado'},terms:new Set(['goleiro','penalti'])}
  ];
  const queries = ['O jogador fez uma defesa impossível.'];
  const messages = [{role:'system',content:'Escolha cortes.'},{role:'user',content:queries[0]}];
  assert.deepEqual(guideRanking(messages,examples).ids,['irrelevante']);
  const [scores] = await semanticFeedback({file,examples,queries,signal:AbortSignal.timeout(3000)});
  assert.deepEqual(guideRanking(messages,examples,scores).ids,['relevante']);
  assert.equal(calls[0].input.length,3);
  assert.equal(calls[0].keep_alive,0);
  const [cached] = await semanticFeedback({file,examples,queries,signal:AbortSignal.timeout(3000)});
  assert.deepEqual(guideRanking(messages,examples,cached).ids,['relevante']);
  assert.equal(calls[1].input.length,1);
});

test('o classificador treina na CPU, guarda o perfil e evita o vídeo de treino',async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'ranker cortes '));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const profile = 'Gameplay';
  const format = 'vertical-curto';
  const entries = [{format,source:'primeiro',speech:'goleiro defendeu penalti na final',decision:'aprovado'},
    {format,source:'segundo',speech:'anuncio promocao propaganda de tenis',decision:'descartado'},
    {format,source:'terceiro',speech:'audio ruim',decision:'descartado',discardReason:'quality'}];
  const {groups} = trainingData(entries,profile);
  assert.equal(groups.length,1);
  assert.equal(groups[0].rows.length,2);
  const output = await trainGroups(groups,'cpu');
  assert.equal(output.backend,'cpu');
  const store = rankerStore(path.join(root,'treino.json'));
  assert.throws(() => store.save(profile,groups,[{format,weights:[Infinity]}],'cpu'),/inválidos/);
  store.save(profile,groups,output.groups,'cpu');
  const model = store.find(profile,format,'outro-video');
  assert.notEqual(model,null);
  assert.equal(store.find(profile,format,'primeiro'),null);
  assert.equal(store.find('Podcast',format,'outro-video'),null);
  const good = {score:75,text:'defendeu penalti na final'};
  const bad = {score:75,text:'anuncio propaganda de tenis'};
  adjustRanking(good,model);
  adjustRanking(bad,model);
  assert.ok(good.learnedScore > bad.learnedScore);
  assert.ok(predict(vectorize(good.text),model.weights) > 0.5);
});

test('JSON inválido, retomada, revisão e recuperação após exportação parcial', {timeout:90000},async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'cortes revisão '));
  const data = path.join(root,'dados');
  // O Whisper é simulado, mas a preparação usa um arquivo real em uma pasta temporária.
  const fixtureModel = path.join(root,'modelo-teste.bin');
  await fs.writeFile(fixtureModel,'fixture');
  const archive = path.join(root,'vídeos');
  const video = path.join(root,'amostra com áudio.mp4');
  t.after(() => fs.rm(root,{recursive:true,force:true,maxRetries:3}));
  const tools = process.env.CORTES_TOOLS_DIR || path.join(__dirname,'tools');
  await promisify(execFile)(path.join(tools,'ffmpeg.exe'),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',
    'color=blue:size=96x54:rate=5:duration=50','-f','lavfi','-i','sine=frequency=600:duration=50',
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',video]);
  const telemetryModule = require('./performance-monitor');
  const actualMonitor = telemetryModule.performanceMonitor;
  const samplesMeasured = [];
  telemetryModule.performanceMonitor = () => ({
    sample({includeOllama} = {}) {
      samplesMeasured.push(includeOllama);
      return {scope:'app',cpu:1,ollama:includeOllama ? {cpu:7,gpu:11,ramUsed:24} : null};
    },
    close() {}
  });
  t.after(() => { telemetryModule.performanceMonitor = actualMonitor; });
  let mode = 'cancel', requests = 0;
  const juryRequests = [];
  let juryRule = () => true;
  const juryItems = payload => JSON.parse(payload.messages.at(-1).content).map(({id,falas}) => ({id,what:'Resumo '+id,approved:juryRule(falas),title:['Primeiro','Segundo'][id] || 'Momento '+id,description:'',tags:[]}));
  const twoPassCalls = [];
  const maxRequests = [];
  const comparisons = [];
  let promptWithExamples = false;
  let cloudReceivedFeedback;
  let embeddingRequests = 0;
  let modelPulled = false;
  let streamError = true;
  const pauseBatches = [];
  const unloaded = [];
  let waitingToPause = true;
  const originalFetch = globalThis.fetch;
  const listen = http.Server.prototype.listen;
  http.Server.prototype.listen = function () { return this; };
  globalThis.fetch = async (url,options) => {
    if (String(url).endsWith('/api/tags') && mode === 'publication-offline') return Response.json({}, {status:503});
    if (String(url).endsWith('/api/tags')) return Response.json({models:['qwen3.5:9b',...(['two-pass','max-two-pass'].includes(mode) ? ['qwen3.5:35b-a3b'] : []),...(modelPulled ? [embeddingModel] : [])].map(name => ({name}))});
    if (String(url).endsWith('/api/show')) return Response.json({capabilities:mode === 'publication-vision' ? ['vision'] : []});
    if (String(url).endsWith('/api/generate')) {
      unloaded.push(JSON.parse(options.body));
      return Response.json({done:true});
    }
    if (String(url).endsWith('/api/pull')) {
      assert.equal(JSON.parse(options.body).model,embeddingModel);
      if (streamError) return new Response('{"status":"pulling manifest"}\n{"error":"modelo indisponível"}');
      modelPulled = true;
      return new Response('{"status":"pulling manifest"}\n{"status":"success"}');
    }
    if (String(url).startsWith('https://api.deepgram.com/v1/listen?')) {
      assert.equal(options.headers.Authorization,'Token fixture-deepgram');
      return Response.json({results:{channels:[{alternatives:[{words:[
        {start:1,end:2,word:'Frase'},{start:2,end:3,word:'comparada.'}
      ]}]}]}});
    }
    if (String(url) === 'https://fixture.example/chat/completions') {
      cloudReceivedFeedback = JSON.parse(options.body).messages.some(message =>
        message.content.includes('Exemplos locais de decisões anteriores'));
      return Response.json({choices:[{message:{content:JSON.stringify({clips:[{start:0,end:18,title:'API',score:80}]})}}]});
    }
    if (String(url).endsWith('/api/embed')) {
      const {model,input} = JSON.parse(options.body);
      if (model !== embeddingModel) return Response.json({error:'model not found'},{status:404});
      embeddingRequests++;
      if (mode === 'embedding-missing') return Response.json({error:'model not found'},{status:404});
      return Response.json({embeddings:input.map(() => [1,...Array(1023).fill(0)])});
    }
    assert.ok(String(url).endsWith('/api/chat'));
    const payload = JSON.parse(options.body);
    // The final review of the clips is optional. Without an answer the choice stands.
    if (payload.messages[0].content.startsWith('Você revisa cortes')) return Response.json({message:{content:'{"clips":[]}'}});
    requests++;
    if (mode === 'publication-vision') {
      assert.equal(payload.messages[1].images.length,5);
      assert.ok(payload.messages[1].images.every(image => image.length > 100));
      const frames = ['combat','combat','death','movement','movement'].map((label,index) => ({label,index}));
      return Response.json({message:{content:JSON.stringify({frames,title:'Vitória por 10 a 0'})}});
    }
    if (mode === 'publication-invalid') return Response.json({message:{content:'[inválido'}});
    if (mode === 'publication-contrary') {
      return Response.json({message:{content:JSON.stringify({title:'Ganhamos a partida.',description:'Vitória confirmada.'})}});
    }
    if (mode === 'publication-valid') {
      return Response.json({message:{content:JSON.stringify({title:'Nós não ganhamos a partida.',description:'O placar terminou empatado.'})}});
    }
    if (mode === 'additional-batch') {
      const clips = [...payload.messages[1].content.matchAll(/^([\d.]+)–([\d.]+): Cena (\d+)\./gm)]
        .map(([,start,end,index]) => ({start:Number(start),end:Number(end),title:'Momento '+index,score:90}));
      return Response.json({message:{content:JSON.stringify({clips})}});
    }
    const jury = payload.messages[0].content.startsWith('Você é o jurado');
    if (jury) juryRequests.push(payload);
    if (jury && !['invalid','cancel','retry','pause-ranking'].includes(mode)) {
      if (Number.isInteger(payload.options?.seed)) comparisons.push(payload);
      if (payload.messages.some(message => message.content.includes('Exemplos locais de decisões anteriores'))) promptWithExamples = true;
      return Response.json({message:{content:JSON.stringify({clips:juryItems(payload)})},eval_count:75,eval_duration:1000000000});
    }
    if (mode === 'two-pass') {
      twoPassCalls.push([payload.model,payload.options.num_ctx]);
      const picks = payload.model === 'qwen3.5:9b'
        ? {clips:[{start:0,end:18,title:'Primeiro',score:80},{start:25,end:43,title:'Segundo',score:75}]}
        : {windows:[{id:1,score:50,reason:'Trecho avaliado'},{id:18,score:100}]};
      return Response.json({message:{content:JSON.stringify(picks)},prompt_eval_duration:5000000,eval_count:30,eval_duration:7000000});
    }
    if (mode.startsWith('max-')) {
      const {messages,model} = payload;
      maxRequests.push({system:messages[0].content,user:messages[1].content,model});
      if (model !== 'qwen3.5:9b') {
        const windows = JSON.parse(messages[1].content).map(window => ({
          id:window.id,score:window.title === 'Momento 2' || window.title === 'Momento 5' ? 58 :
            window.title === 'Momento 9' ? 35 : 84
        }));
        return Response.json({message:{content:JSON.stringify({windows})}});
      }
      const variable = mode === 'max-variable';
      const transcript = messages[1].content;
      const lines = variable ? transcript.matchAll(/^(\d+) \[[\d.]+–[\d.]+ s\] Cena (\d+)\./gm) :
        transcript.matchAll(/^([\d.]+)–([\d.]+): Cena (\d+)\./gm);
      const clips = [...lines].map(([,from,to,last]) => {
        const index = variable ? to : last;
        return {
          ...(variable ? {first:Number(from),last:Number(from)} : {start:Number(from),end:Number(to)}),
          title:'Momento '+index,score:[2,5].includes(Number(index)) ? 58 : Number(index) === 9 ? 35 : 84
        };
      });
      if (clips.length && clips.length < (variable ? 4 : 5)) clips.push({...clips[0],title:'Duplicado'});
      return Response.json({message:{content:JSON.stringify({clips})}});
    }
    assert.equal(payload.model,'qwen3.5:9b');

    if (Number.isInteger(payload.options?.seed)) comparisons.push(payload);
    if (payload.messages.some(message => message.content.includes('Exemplos locais de decisões anteriores'))) promptWithExamples = true;
    if (mode === 'pause-ranking') {
      const later = jury ? JSON.parse(payload.messages.at(-1).content)[0].id >= 4 : false;
      pauseBatches.push(later ? 'second' : 'first');
      if (later && waitingToPause) return sleep(10000,undefined,{signal:options.signal});
      if (jury) return Response.json({message:{content:JSON.stringify({clips:juryItems(payload)})}});
      return Response.json({message:{content:JSON.stringify({clips:[later
        ? {start:620,end:640,title:'Segundo bloco',score:85}
        : {start:0,end:18,title:'Primeiro bloco',score:86}]})}});
    }
    if (mode === 'cancel') {
      return sleep(10000,undefined,{signal:options.signal});
    }
    if (mode === 'retry' && JSON.parse(options.body).format) {
      return Response.json({error:'falha simulada de modo JSON'},{status:500});
    }
    let picks = jury ? {clips:juryItems(payload)} : {clips:[{start:0,end:18,title:'Primeiro',score:85},{start:25,end:43,title:'Segundo',score:81}]};
    if (mode === 'silent-guess') picks = {clips:[{start:18,end:33,title:'Trecho sem falas',score:99}]};
    if (mode === 'setup-guess') picks = {clips:[
      {first:1,last:6,title:'Ajuste de FPS',score:99},{first:7,last:9,title:'Virada na partida',score:80}
    ]};
    if (mode === 'additional-variable') picks = {clips:[{first:1,last:1,title:'Corte por contexto',score:85}]};
    if (mode === 'additional-long') picks = {windows:[{id:1,title:'Corte longo',score:85}]};
    return Response.json({message:{content:mode === 'invalid' ? '{"clips":[{} {}]}' : JSON.stringify(picks)},
      eval_count:75,eval_duration:1000000000});
  };
  t.after(() => { http.Server.prototype.listen = listen; globalThis.fetch = originalFetch; });
  process.env.CORTES_APP_DATA = data;
  process.env.CORTES_TOOLS_DIR = tools;
  process.env.CORTES_VIDEOS_DIR = path.join(root,'destino atual');
  process.env.CORTES_EMBEDDED = '1';
  delete process.env.CORTES_VIDEO_ENHANCEMENTS;
  globalThis.CORTES_SESSION_TOKEN = 'fixture';
  globalThis.CORTES_AI_API_KEY = 'fixture';
  const id = randomUUID();
  const store = projectStore(path.join(data,'projetos'));
  const segments = [{start:0,end:18,text:'Frase da primeira cena.'},{start:25,end:43,text:'Outro assunto foi discutido nesta segunda cena.'}];
  store.save({version:1,id,archive,video,meta:{title:'Fixture',duration:50},segments,captionSegments:segments,
    input:{localVideo:video,reviewBeforeExport:true,duration:20,count:2,horizontal:true,
      ai:{provider:'ollama',model:'qwen2.5:3b'},
      enhancements:{sceneSnap:true,diverse:true}},completed:[],diagnostics:{}});
  let server;
  function launch() {
    delete require.cache[require.resolve('./server')];
    server = require('./server');
  }
  async function api(route,body,headers = {},method) {
    const req = new PassThrough(), res = new PassThrough();
    req.method = method || (body === undefined ? 'GET' : 'POST');
    req.url = route;
    req.headers = {'x-cortes-token':'fixture',...headers};
    let status, responseHeaders, aborted;
    const chunks = [];
    res.writeHead = (code,headers) => {
      status = code;
      responseHeaders = headers;
      aborted = req.destroyed && !req.readableEnded;
      return res;
    };
    res.on('data',chunk => { chunks.push(chunk); });
    const ended = once(res,'end');
    server.emit('request',req,res);
    const data = Buffer.from(body === undefined ? '' : JSON.stringify(body));
    const accent = data.indexOf(Buffer.from('é'));
    if (accent >= 0) {
      req.write(data.subarray(0,accent+1));
      req.end(data.subarray(accent+1));
    } else req.end(data);
    await ended;
    const raw = Buffer.concat(chunks);
    if (route.startsWith('/exportados/') || (route.startsWith('/api/review/thumbnail') && status === 200) || status === 206) return {status,headers:responseHeaders,raw};
    return {status,...JSON.parse(raw),...(aborted ? {aborted} : {})};
  }
  async function state(phase) {
    for (let attempt=0;attempt<300;attempt++) {
      const {job} = await api('/api/status');
      if (job?.phase === phase) return job;
      if (job?.phase === 'error') assert.fail(job.message);
      await sleep(100);
    }
    assert.fail('Fase não alcançada: ' + phase);
  }
  launch();
  await t.test('restringe chamadas ao serviço local e recusa entradas malformadas',async()=>{
    assert.equal((await api('/api/status',undefined,{origin:'https://example.org'})).status,403);
    assert.equal((await api('/api/status',undefined,{host:'example.org'})).status,403);
    assert.equal((await api('/api/ollama/model',{}, {'x-cortes-token':'errado'})).status,403);
    assert.equal((await api('http://[')).status,400);
  });
  await t.test('migra o modelo antigo sem disponibilizar o Qwen 2.5',async () => {
    await fs.writeFile(path.join(data,'config.json'),JSON.stringify({model:'qwen2.5:3b'}));
    const models = await api('/api/ollama/status');
    assert.equal(models.selectedModel,'qwen3.5:9b');
    assert.equal(models.recommendedModel,'qwen3.5:9b');
    for (const route of ['model','auto-setup','pull']) {
      assert.equal((await api('/api/ollama/' + route,{model:'qwen2.5:7b'})).status,400);
    }
  });
  assert.equal((await api('/api/projects/open',{id})).status,202);
  await state('ranking');
  await t.test('requisição grande demais recebe um erro sem encerrar a conexão', async () => {
    const response = await api('/api/projects/diagnostic',{id,extra:'a'.repeat(110_000)});
    assert.deepEqual(response,{status:400,error:'Requisição muito grande.'});
  });
  const snapshot = await api('/api/dashboard/live');
  assert.equal(snapshot.ollamaAnalyzing,true);
  assert.equal(snapshot.showOllamaUsage,false);
  assert.equal(snapshot.ollama,null);
  assert.equal((await api('/api/dashboard/preferences',{showOllamaUsage:'yes'})).status,400);
  assert.equal((await api('/api/dashboard/preferences',{showOllamaUsage:true})).status,200);
  const service = await api('/api/dashboard/live');
  assert.equal(service.showOllamaUsage,true);
  assert.equal(service.cpu,1);
  assert.deepEqual(service.ollama,{cpu:7,gpu:11,ramUsed:24});
  assert.deepEqual(samplesMeasured,[false,true]);
  assert.equal((await api('/api/cancel',{})).status,200);
  await state('cancelled');
  const idleMonitor = await api('/api/dashboard/live');
  assert.equal(idleMonitor.ollamaAnalyzing,false);
  assert.equal(idleMonitor.ollama,null);
  assert.equal(samplesMeasured.at(-1),false);
  assert.equal(store.read(id).segments.length,2);

  mode = 'invalid';
  requests = 0;
  launch();
  assert.equal((await api('/api/projects/open',{id})).status,202);
  // Sem resposta da jurada, valem os cortes da transcrição, com aviso.
  const guessed = await state('review');
  assert.match(guessed.reviewNotice || store.read(id).reviewNotice,/só da transcrição/);
  assert.equal(guessed.draft.clips.length,2);
  assert.equal(requests,2);
  assert.equal(store.read(id).segments.length,2);
  const redo = store.read(id);
  delete redo.proposals; delete redo.reviewNotice;

  mode = 'retry';
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({learnFromCuts:true});
  const old = {id:randomUUID(),input:{url:'https://www.youtube.com/watch?v=older',horizontal:true,duration:20},
    segments:[{start:4,end:18,text:'Prefiro histórias com começo e conclusão.'}],
    proposals:[{id:0,start:4,end:18}]};
  const feedbackFile = path.join(data,'memoria-de-cortes.json');
  cutFeedbackStore(feedbackFile).remember(old,old.proposals);
  await launch();
  store.save(redo);
  assert.deepEqual((await api('/api/projects/list')).projects.map(project => project.state),['resume']);
  await api('/api/projects/open',{id});
  const {draft} = await state('review');
  assert.equal(draft.clips.length,2);
  assert.equal(draft.learning,true);
  assert.equal(promptWithExamples,true);
  assert.deepEqual(await api('/api/feedback/stats'),{status:200,remembered:1,used:1,profiles:['Geral']});
  assert.equal(requests,4);
  assert.deepEqual(await fs.readdir(path.join(archive,'cortes')),[]);
  assert.equal((await api('/api/review/original?id=' + id,undefined,{range:'bytes=0-15'})).status,206);
  const wave = await api('/api/projects/waveform',{id,from:0,to:2});
  assert.equal(wave.status,200);
  assert.ok(wave.peaks.length >= 9 && wave.peaks.some(peak => peak > 0));
  const edits = draft.clips.map(({id,start,end}) => ({id,start,end,selected:true}));
  edits[0].start = 1.25;
  edits[1].selected = false;
  edits[1].discardReason = 'context';
  assert.equal((await api('/api/projects/save',{id,clips:edits})).status,200);
  assert.equal((await api('/api/projects/feedback',{id,clips:edits})).examples,2);
  const feedback = JSON.parse(await fs.readFile(feedbackFile,'utf8'));
  const entries = feedback.entries.filter(example => example.id.startsWith(id));
  assert.deepEqual(entries.map(example => example.decision),['ajustado','descartado']);
  assert.ok(entries[0].shiftStart > 0);
  assert.equal(entries[1].discardReason,'context');
  assert.equal((await api('/api/feedback/train/start',{profile:'Outro'})).status,409);
  const started = await api('/api/feedback/train/start',{profile:'Geral'});
  assert.equal(started.status,200);
  const trainResult = await trainGroups(started.groups,'cpu');
  assert.equal((await api('/api/feedback/train/save',{profile:'Geral',snapshot:'antigo',...trainResult})).status,409);
  assert.equal((await api('/api/feedback/train/save',{profile:'Geral',snapshot:started.snapshot,...trainResult})).model.backend,'cpu');
  assert.equal((await api('/api/feedback/train/status?profile=Geral')).model.examples,3);
  assert.equal((await api('/api/projects/save',{id,clips:[edits[0],{...edits[1],discardReason:'inválido'}]})).status,400);

  mode = 'cancel';
  assert.equal((await api('/api/projects/compare',{id,clips:edits})).status,202);
  await state('comparing');
  assert.equal((await api('/api/cancel',{})).status,200);
  const cancelledComparison = (await state('review')).draft;
  assert.match(cancelledComparison.notice,/cancelada/);
  assert.equal(cancelledComparison.clips[0].start,1.25);
  assert.equal(cancelledComparison.comparison,undefined);
  const requestBaseline = requests;
  comparisons.length = 0;
  mode = 'success';
  assert.equal((await api('/api/projects/compare',{id,clips:edits})).status,202);
  const both = (await state('review')).draft;
  assert.equal(both.comparison.active,'original');
  assert.equal(requests,requestBaseline+2);
  assert.equal(comparisons.length,2);
  assert.equal(comparisons[0].options.seed,comparisons[1].options.seed);
  assert.deepEqual(comparisons[0].messages.at(-1),comparisons[1].messages.at(-1));
  assert.equal(comparisons[0].messages.length,2);
  assert.equal(comparisons[1].messages.length,3);

  const off = (await api('/api/projects/switch',{id,clips:edits,variant:'off'})).draft;
  assert.equal(off.comparison.active,'off');
  const offEdits = off.clips.map(({id,start,end}) => ({id,start,end,selected:true}));
  offEdits[0].start = 1;
  offEdits[1].selected = false;
  const rated = (await api('/api/projects/rate',{id,clips:offEdits})).draft;
  assert.deepEqual(rated.comparison.ratings.off,{approved:1,discarded:1,adjusted:1});
  const on = (await api('/api/projects/switch',{id,clips:offEdits,variant:'on'})).draft;
  const onEdits = on.clips.map(({id,start,end}) => ({id,start,end,selected:true}));
  assert.ok(on.clips.every(clip => off.clips.every(previous => previous.id !== clip.id)));
  const restoredOriginal = (await api('/api/projects/switch',{id,clips:onEdits,variant:'original'})).draft;
  assert.equal(restoredOriginal.clips[0].start,1.25);
  assert.equal(restoredOriginal.clips[1].discardReason,'context');
  assert.deepEqual(restoredOriginal.comparison.ratings.off,{approved:1,discarded:1,adjusted:1});
  assert.deepEqual(await api('/api/feedback/stats'),{status:200,remembered:3,used:1,profiles:['Geral']});
  delete process.env.CORTES_VIDEO_ENHANCEMENTS;
  assert.equal((await api('/api/projects/feedback',{id,clips:edits})).status,409);

  await launch();
  await api('/api/projects/open',{id});
  const restored = (await state('review')).draft;
  assert.equal(restored.clips[0].start,1.25);
  assert.equal(restored.clips[1].selected,false);
  const sourceCaption = await api('/api/projects/captions',{id,clipId:edits[0].id,from:1.25,to:edits[0].end});
  assert.equal(sourceCaption.status,200);
  assert.match(sourceCaption.cues[0].original,/Frase da primeira cena/);
  assert.equal((await api('/api/dashboard/projects')).subtitleCorrections,0);
  const lesson = {id,clipId:edits[0].id,from:1.25,to:edits[0].end};
  const cueId = sourceCaption.cues[0].id;
  assert.equal((await api('/api/projects/learn-captions',{...lesson,captionEdits:[[99999,'Inválida.']]})).status,400);
  assert.deepEqual(await api('/api/projects/learn-captions',{
    ...lesson,captionEdits:[[cueId,'Frase da primeira sessão.']]
  }),{status:200,learned:1,total:1});
  assert.equal((await api('/api/projects/captions',lesson)).cues[0].original,'Frase da primeira sessão.');
  assert.deepEqual(await api('/api/projects/learn-captions',{
    ...lesson,captionEdits:[[cueId,'Frase da primeira gravação.']]
  }),{status:200,learned:1,total:1});
  assert.equal((await api('/api/projects/captions',lesson)).cues[0].original,'Frase da primeira gravação.');
  assert.equal((await api('/api/dashboard/projects')).subtitleCorrections,1);
  const correctedText = 'Frase da primeira abertura.';
  const correction = [sourceCaption.cues[0].id,correctedText];
  assert.equal((await api('/api/projects/save',{
    id,clips:[{...edits[0],captionEdits:[[99999,'Inválida.']]},edits[1]]
  })).status,400);
  assert.equal((await api('/api/projects/save',{
    id,clips:[{...edits[0],captionEdits:[correction],burnCaptions:true},edits[1]]
  })).status,200);
  await launch();
  await api('/api/projects/open',{id});
  const reopened = (await state('review')).draft;
  assert.deepEqual(reopened.clips[0].captionEdits,[correction]);
  assert.equal(reopened.clips[0].burnCaptions,true);
  assert.equal(reopened.learnFromSubtitleExports,false);
  edits[0].start = 2.5;
  const adjustedCaption = await api('/api/projects/captions',{id,clipId:edits[0].id,from:2.5,to:edits[0].end});
  assert.equal(adjustedCaption.cues[0].id,correction[0]);
  assert.equal(adjustedCaption.cues[0].start,2.5);
  assert.equal(adjustedCaption.cues[0].original,'Frase da primeira gravação.');
  assert.equal(adjustedCaption.cues[0].text,correctedText);
  assert.equal((await api('/api/projects/export',{id,clips:[{...edits[0],end:0},edits[1]]})).status,400);
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({learnFromSubtitleExports:true});
  assert.equal((await api('/api/status')).job.draft.learnFromSubtitleExports,true);
  edits[1].selected = true;
  const secondCaption = await api('/api/projects/captions',{
    id,clipId:edits[1].id,from:edits[1].start,to:edits[1].end
  });
  edits[1].captionEdits = [[secondCaption.cues[0].id,'Outro tema foi discutido nesta segunda cena.']];
  const memoryFile = path.join(data,'subtitle-corrections.json');
  const rememberedCaptionWords = async () => JSON.parse(await fs.readFile(memoryFile,'utf8')).map(rule => rule.text);
  assert.deepEqual(await rememberedCaptionWords(),['gravação']);
  Object.assign(edits[1],{title:'Segundo corte',titleEdited:true});
  const blocked = captionFile(path.join(archive,'cortes','Segundo corte.mp4'));
  await fs.mkdir(blocked,{recursive:true});
  assert.equal((await api('/api/projects/export',{id,clips:edits})).status,200);
  await state('error');
  await assert.rejects(fs.stat(path.join(archive,'cortes','Segundo corte.mp4')),{code:'ENOENT'});
  const report = await api('/api/projects/diagnostic',{id});
  assert.match(report.text,/Última falha: export/);
  assert.doesNotMatch(report.text,/Fixture_|x-cortes-token|https:\/\//);
  const partial = store.read(id).completed;
  assert.equal(partial.length,1);
  assert.equal(partial[0].learnedCaptions,1);
  assert.deepEqual(await rememberedCaptionWords(),['abertura']);
  const first = path.join(archive,'cortes',partial[0].name);
  const mtime = (await fs.stat(first)).mtimeMs;

  await fs.rmdir(blocked);
  await launch();
  await api('/api/projects/open',{id});
  assert.equal((await state('review')).draft.clips[0].exported,true);
  assert.equal((await api('/api/projects/export',{id,clips:edits})).status,200);
  const {result} = await state('done');
  assert.equal(result.clips.length,2);
  assert.equal(result.clips[0].learnedCaptions,1);
  assert.equal(result.clips[1].learnedCaptions,1);
  assert.deepEqual(await rememberedCaptionWords(),['abertura','tema']);
  const performance = await api('/api/dashboard/projects');
  assert.equal(performance.subtitleCorrections,2);
  const finished = performance.projects.find(project => project.id === id);
  assert.equal(finished.state,'done');
  assert.equal(finished.exported,2);
  assert.ok(finished.timings.export > 0);
  assert.ok(finished.tokensPerSecond > 0);
  assert.ok(store.read(id).diagnostics.tokens >= 75);
  assert.equal((await fs.stat(first)).mtimeMs,mtime);
  assert.equal(requests,requestBaseline+2);
  assert.equal(result.clips[0].burnSubtitles,true);
  assert.equal(result.clips[1].burnSubtitles,false);
  assert.ok(result.clips.some(clip => clip.name === 'Segundo corte.mp4'),'O arquivo leva o título escrito pela pessoa.');
  assert.deepEqual((await fs.readdir(path.join(archive,'cortes'))).filter(name => name.endsWith('.srt')),[]);
  const correctedSrt = await fs.readFile(captionFile(path.join(archive,'cortes',result.clips[0].name)),'utf8');
  const words = require('./workflow-support').parseSrt(correctedSrt);
  assert.equal(words[0].start,0);
  assert.equal(words[3].end,15.5);
  assert.ok(words.every(w=>!w.text.includes(' ')));
  assert.equal(words.slice(0,4).map(w=>w.text).join(' '),correctedText);
  const firstClip = result.clips[0];
  await t.test('o player busca trechos do corte exportado',async () => {
    const route = '/exportados/' + encodeURIComponent(firstClip.name);
    const bytes = await fs.readFile(first);
    const range = await api(route,undefined,{range:'bytes=20-35'});
    assert.equal(range.status,206);
    assert.equal(range.headers['Content-Range'],'bytes 20-35/' + bytes.length);
    assert.equal(range.headers['Accept-Ranges'],'bytes');
    assert.equal(range.headers['Content-Length'],16);
    assert.deepEqual(range.raw,bytes.subarray(20,36));
    const tail = await api(route,undefined,{range:'bytes=-16'});
    assert.equal(tail.status,206);
    assert.deepEqual(tail.raw,bytes.subarray(-16));
    const invalid = await api(route,undefined,{range:'bytes=' + bytes.length + '-'});
    assert.equal(invalid.status,416);
    assert.equal(invalid.headers['Content-Range'],'bytes */' + bytes.length);
    const head = await api(route,undefined,{},'HEAD');
    assert.equal(head.status,200);
    assert.equal(head.headers['Content-Length'],bytes.length);
    assert.equal(head.raw.length,0);
  });
  const revision = {projectId:result.id,name:firstClip.name};
  const latest = 'Legenda salva depois da exportação.';
  assert.equal((await api('/api/subtitles/save',{...revision,text:'1\n00:00:00,000 --> 00:00:15,500\n'+latest+'\n'})).status,200);
  const trimmedClip = await api('/api/review/adjust',{...revision,start:firstClip.start+0.5,end:firstClip.end});
  assert.equal(trimmedClip.status,200);
  await t.test('ajustar os tempos recria o corte com a legenda gravada', async () => {
    const adjusted = trimmedClip.result.clips.find(clip => clip.name === trimmedClip.name);
    assert.equal(adjusted.burnSubtitles,true);
  });
  assert.equal(require('./workflow-support').parseSrt(await fs.readFile(captionFile(path.join(archive,'cortes',trimmedClip.name)),'utf8')).map(w=>w.text).join(' '),latest);

  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({learnFromCuts:true});
  const cloudId = randomUUID();
  store.save({version:1,id:cloudId,archive,video,meta:{title:'API',duration:50},segments,captionSegments:segments,
    input:{url:'https://www.youtube.com/watch?v=api',reviewBeforeExport:true,duration:20,count:1,horizontal:true,
      ai:{provider:'api',model:'fixture',apiEndpoint:'https://fixture.example'},enhancements:{}},
    completed:[],diagnostics:{}});
  assert.equal((await api('/api/projects/open',null)).status,400);
  assert.equal((await api('/bad%')).status,400);
  const config = await api('/api/ai/config',{provider:'api',apiEndpoint:'https://fixture.example',apiModel:'Teste acentuado é'});
  assert.equal(config.apiModel,'Teste acentuado é');
  assert.equal((await api('/api/projects/open',{id:cloudId})).status,202);
  await state('review');
  assert.equal(cloudReceivedFeedback,false);
  assert.equal(embeddingRequests,0);
  assert.deepEqual(await api('/api/feedback/stats'),{status:200,remembered:3,used:1,profiles:['Geral']});

  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({learnFromCuts:true,semanticMemory:true});
  for (const outcome of ['semantic','embedding-missing']) {
    mode = outcome;
    const semanticId = randomUUID();
    store.save({version:1,id:semanticId,archive,video,meta:{title:'Memória',duration:50},segments,captionSegments:segments,
      input:{url:'https://www.youtube.com/watch?v=outro',reviewBeforeExport:true,duration:20,count:1,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}},completed:[],diagnostics:{}});
    assert.equal((await api('/api/projects/open',{id:semanticId})).status,202);
    const status = await state('review');
    assert.equal(status.draft.clips.length,1);
    assert.match(status.diagnostics.trainedRanking,/Classificação treinada/);
    assert.match(status.diagnostics.feedbackSearch,outcome === 'semantic' ? /significado/ : /por palavras/);
  }
  assert.equal(embeddingRequests,2);

  assert.equal((await api('/api/feedback/semantic',{})).status,202);
  await sleep(100);
  const failedPull = await api('/api/feedback/semantic');
  assert.equal(failedPull.pull.phase,'error');
  assert.match(failedPull.pull.message,/indisponível/);
  streamError = false;
  assert.equal((await api('/api/feedback/semantic',{})).status,202);
  await sleep(100);
  const installedModel = await api('/api/feedback/semantic');
  assert.equal(installedModel.installed,true);
  assert.equal(installedModel.pull.phase,'done');

  globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY = 'fixture-deepgram';
  t.after(() => { delete globalThis.CORTES_DEEPGRAM_CAPTIONS_KEY; });
  process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({transcriptionModel:'deepgram-nova-3'});
  assert.equal((await api('/api/queue',{action:'add',sources:[{kind:'file',value:video},{kind:'file',value:video}],
    options:{duration:20,count:'max'}})).status,200);
  assert.equal((await api('/api/queue',{action:'start'})).status,200);
  let queue;
  for (let i=0;i<100;i++) {
    queue = await api('/api/queue');
    if (queue.items.every(item => item.state === 'ready')) break;
    await sleep(100);
  }
  assert.deepEqual(queue.items.map(item=>item.state),['ready','ready']);
  const queued = queue.items[0].projectId;
  assert.equal(store.read(queued).input.count,'max');
  await api('/api/projects/open',{id:queued});
  const prepared = (await state('review')).draft;
  assert.equal(prepared.horizontal,true);
  const pick = prepared.clips[0];
  const bounds = {id:queued,clipId:pick.id,from:pick.start,to:pick.end};
  const comparison = await api('/api/projects/compare-captions',{...bounds,model:'deepgram-nova-3'});
  assert.match(comparison.text,/Frase comparada/);
  assert.equal((await api('/api/projects/apply-caption-model',{...bounds,token:comparison.token})).status,200);
  const {cues} = await api('/api/projects/captions',bounds);
  assert.match(cues[0].text,/Frase comparada/);
  assert.equal((await api('/api/projects/caption-draft',{...bounds,captionEdits:[[cues[0].id,'Uma correção deliberadamente longa para sinalizar o alerta de leitura neste corte.']]})).status,200);
  await launch();
  await api('/api/projects/open',{id:queued});
  const audit = await api('/api/projects/audit-captions',{id:queued,clips:prepared.clips});
  assert.match(audit.results[0].problems[0].reason,/linha longa/);

  await t.test('baixa replays e clipes públicos da Kick no projeto e na fila',async () => {
    const videoProcess = require('./video-process');
    const runTool = videoProcess.runTool;
    const calls = [];
    const kickId = '01234567-abcd-1234-5678-0123456789ab';
    const replay = 'https://kick.com/canal-teste/videos/'+kickId;
    const clipLink = 'https://kick.com/canal-teste/clips/clip_TESTE123';
    videoProcess.runTool = async (toolsDir,exe,args,onLine,env,task,cwd) => {
      if (path.basename(exe) !== 'yt-dlp.exe') return runTool(toolsDir,exe,args,onLine,env,task,cwd);
      assert.ok([replay,clipLink].includes(args.at(-1)),args.at(-1));
      assert.equal(args[args.indexOf('--use-extractors')+1],'kick:vod,kick:clip');
      assert.equal(args.includes('--download-sections'),false);
      assert.equal(args.includes('--cookies') || args.includes('--cookies-from-browser'),false);
      calls.push([args.at(-1),args.includes('--skip-download')]);
      if (args.includes('--skip-download')) onLine(JSON.stringify({title:'Vídeo da Kick',duration:50,availability:'public'}));
      else await fs.copyFile(video,args[args.indexOf('-o')+1].replace('%(ext)s','mp4'));
    };
    try {
      launch();
      const blocked = await api('/api/generate',{url:'https://kick.com/canal-teste/videos'});
      assert.equal(blocked.status,400);
      assert.match(blocked.error,/link direto/);
      assert.equal((await api('/api/generate',{url:'https://kick.com.example.invalid/canal-teste/videos/'+kickId})).status,400);
      const generated = await api('/api/generate',{url:replay.replace('kick.com','www.kick.com').replace(kickId,kickId.toUpperCase())+'/?t=30',
        count:1,duration:20,audioFirst:true,useYoutubeSession:true,youtubeSessionSource:'browser'});
      assert.equal(generated.status,202,generated.error);
      const {draft} = await state('review');
      const saved = store.read(draft.id);
      assert.equal(saved.input.url,replay);
      assert.equal(saved.input.audioFirst,true);
      assert.equal(saved.audioFile,undefined);
      assert.equal(saved.input.youtubeSessionSource,undefined);
      assert.ok((await fs.stat(saved.video)).size>0);
      assert.ok(draft.clips.some(clip => clip.selected));
      assert.equal((await api('/api/projects/export',{id:draft.id,clips:draft.clips})).status,200);
      const {result} = await state('done');
      assert.ok((await fs.stat(path.join(result.output,result.clips[0].name))).size>0);
      const queuedKick = await api('/api/queue',{action:'add',
        sources:[{kind:'url',value:'https://kick.com/canal-teste?clip=clip_TESTE123'}],options:{duration:20,count:1}});
      assert.equal(queuedKick.status,200,queuedKick.error);
      const item = queuedKick.items.at(-1);
      assert.equal((await api('/api/queue',{action:'start'})).status,200);
      let current;
      for (let i=0;i<100;i++) {
        current = (await api('/api/queue')).items.find(entry => entry.id === item.id);
        if (['ready','error'].includes(current?.state)) break;
        await sleep(100);
      }
      assert.equal(current?.state,'ready',current?.error);
      assert.equal(store.read(current.projectId).input.url,clipLink);
      assert.deepEqual(calls,[[replay,true],[replay,false],[clipLink,true],[clipLink,false]]);
    } finally {
      videoProcess.runTool = runTool;
      launch();
    }
  });

  await t.test('retoma o modo rápido com trechos locais, exporta com pausas removidas e ajusta o corte certo',async () => {
    const id = randomUUID();
    const destination = path.join(root,'projeto segmentado');
    const originalDir = path.join(destination,'originais');
    await fs.mkdir(originalDir,{recursive:true});
    const firstFile = path.join(originalDir,id+'_trecho_0.mp4');
    const nextFile = path.join(originalDir,id+'_trecho_1.mp4');
    const ffmpeg = path.join(tools,'ffmpeg.exe');
    const exec = promisify(execFile);
    for (const [file,color] of [[firstFile,'red'],[nextFile,'blue']]) {
      await exec(ffmpeg,['-v','error','-y','-f','lavfi','-i','color='+color+':size=96x54:rate=10:duration=12',
        '-f','lavfi','-i','sine=frequency=600:duration=12',
        '-af',"volume=enable='between(t,4.5,6.5)':volume=0",'-c:v','libx264','-c:a','aac','-shortest',file]);
    }
    const first = {id:0,start:102,end:110,sourceVideo:firstFile,sourceOffset:100,sourceEnd:112,selected:false,title:'Primeiro'};
    const second = {id:1,start:205,end:212,sourceVideo:nextFile,sourceOffset:202,sourceEnd:214,selected:true,title:'Segundo',
      effects:{overlays:[{kind:'box',start:205,end:207,x:50,y:50,size:25,color:'#00ff00',opacity:100}]}};
    const speech = [{start:205.1,end:206.5,text:'Começo da ideia.'},{start:209,end:211,text:'Fim da ideia.'}];
    store.save({version:1,id,archive:destination,sourceDuration:500,segments:speech,captionSegments:speech,captionTiming:2,
      meta:{title:'Projeto segmentado',duration:500},proposals:[first,second],completed:[],diagnostics:{},
      input:{url:'https://www.youtube.com/watch?v=fixture',audioFirst:true,horizontal:true,reviewBeforeExport:true,burnSubtitles:true,
        duration:20,count:2,ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{trimPauses:true}}});
    const opened = await api('/api/projects/open',{id});
    assert.equal(opened.status,202,opened.error);
    const {draft} = await state('review');
    assert.equal(draft.hasFullVideo,false);
    assert.equal(draft.clips[1].sourceOffset,202);
    const source = await api('/api/review/original?id='+id+'&clip=1',undefined,{range:'bytes=0-63'});
    assert.equal(source.status,206);
    assert.deepEqual(source.raw,(await fs.readFile(nextFile)).subarray(0,64));
    assert.equal((await api('/api/projects/export',{id,clips:draft.clips.map(({sourceVideo,sourceOffset,sourceEnd,...clip}) => clip)})).status,200);

    const {result} = await state('done');
    const exported = path.join(result.output,result.clips[0].name);
    const {stdout:duration} = await exec(path.join(tools,'ffprobe.exe'),['-v','error','-show_entries','format=duration','-of','csv=p=0',exported]);
    assert.ok(Number(duration)<6 && Number(duration)>4,duration);
    async function pixel(file,at) {
      const {stdout} = await exec(ffmpeg,['-v','error','-ss',String(at),'-i',file,'-vf','crop=2:2,format=rgb24',
        '-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer'});
      return [...stdout.subarray(0,3)];
    }
    const [,green,blueEarly] = await pixel(exported,.25);
    assert.ok(green>190 && blueEarly<60,'A camada usa o tempo absoluto do original.');
    assert.ok((await pixel(exported,3))[2]>160,'O MP4 exportado lê a mídia azul do segundo trecho.');
    const captions = await fs.readFile(captionFile(exported),'utf8');
    assert.match(require('./workflow-support').parseSrt(captions).map(w=>w.text).join(' '),/Fim da ideia/);

    const outside = await api('/api/review/adjust',{projectId:id,name:result.clips[0].name,start:200,end:212});
    assert.equal(outside.status,400);
    const adjusted = await api('/api/review/adjust',{projectId:id,name:result.clips[0].name,start:204,end:213});
    assert.equal(adjusted.status,200,adjusted.error);
    assert.ok((await pixel(path.join(result.output,adjusted.name),.25))[2]>160,'O ajuste usa o trecho selecionado.');
  });

  await t.test('adiciona só um corte, mantém a revisão e preserva os cortes ao cancelar',async () => {
    const extraId = randomUUID();
    const original = {id:7,start:0,end:18,selected:true,title:'Revisado'};
    store.save({version:1,id:extraId,archive,video,meta:{title:'Mais cortes',duration:50},
      sourceDuration:50,segments,captionSegments:segments,proposals:[original],completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:true,duration:20,count:1,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
    await api('/api/projects/open',{id:extraId});
    const edited = {...original,end:17,selected:false,discardReason:'hook',captionEdits:[[0,'Legenda revista.']],burnCaptions:true};
    mode = 'cancel';
    assert.equal((await api('/api/projects/add-cut',{id:extraId,clips:[edited]})).status,202);
    await state('adding-cut');
    assert.equal((await api('/api/projects/add-cut',{id:extraId,clips:[edited]})).status,409);
    assert.equal((await api('/api/cancel',{})).status,200);
    const cancelled = (await state('review')).draft;
    assert.match(cancelled.notice,/cancelad/i);
    assert.equal(cancelled.clips.length,1);
    assert.deepEqual(cancelled.clips[0].captionEdits,edited.captionEdits);
    assert.equal(cancelled.clips[0].end,17);

    mode = 'regular';
    assert.equal((await api('/api/projects/add-cut',{id:extraId,clips:cancelled.clips})).status,202);
    const added = (await state('review')).draft;
    assert.equal(added.clips.length,2);
    assert.deepEqual(added.clips[0],cancelled.clips[0]);
    assert.equal(added.clips[1].id,added.addedClipId);
    assert.deepEqual([added.clips[1].start,added.clips[1].end,added.clips[1].selected],[25,43,true]);
    await api('/api/projects/open',{id:extraId});
    const reopened = (await state('review')).draft;
    assert.deepEqual(reopened.clips,added.clips);
    const baseline = requests;
    assert.equal((await api('/api/projects/add-cut',{id:extraId,clips:reopened.clips})).status,202);
    const noRoom = (await state('review')).draft;
    assert.match(noRoom.notice,/outro trecho/);
    assert.deepEqual(noRoom.clips,reopened.clips);
    assert.equal(requests,baseline);
    assert.equal((await api('/api/projects/export',{id:extraId,clips:noRoom.clips})).status,200);
    const {result:extraResult} = await state('done');
    assert.equal(extraResult.clips[0].proposalId,added.addedClipId);
  });

  await t.test('reaproveita a duração variável e a duração longa na sugestão adicional',async () => {
    for (const [modeName,duration,sourceDuration,contextRange,sourceSegments] of [
      ['additional-variable',180,50,{min:15,max:180,long:false},segments],
      ['additional-long',600,1200,null,[{start:0,end:30,text:'Primeira história.'},{start:630,end:660,text:'Outra história.'}]]
    ]) {
      mode = modeName;
      const extraId = randomUUID();
      const existing = {id:4,start:0,end:duration === 600 ? 600 : 18,selected:true,title:'Primeiro'};
      store.save({version:1,id:extraId,archive,video,meta:{title:'Mais cortes',duration:sourceDuration},
        sourceDuration,segments:sourceSegments,captionSegments:sourceSegments,proposals:[existing],completed:[],diagnostics:{},
        input:{localVideo:video,reviewBeforeExport:true,duration,contextRange,count:1,horizontal:true,
          ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
      await api('/api/projects/open',{id:extraId});
      assert.equal((await api('/api/projects/add-cut',{id:extraId,clips:[existing]})).status,202);
      const {draft} = await state('review');
      assert.equal(draft.clips.length,2,draft.notice);
      assert.deepEqual([draft.clips[1].start,draft.clips[1].end],duration === 600 ? [600,1200] : [25,43]);
    }
    mode = 'regular';
  });

  await t.test('rejeita uma sugestão sem fala e oferece revisão manual',async () => {
    const testId = randomUUID();
    const speech = [{start:2,end:5,text:'Começo da gravação.'},{start:45,end:49,text:'Fim da gravação.'}];
    store.save({version:1,id:testId,archive,video,meta:{title:'Pausa longa',duration:50},segments:speech,
      input:{localVideo:video,reviewBeforeExport:true,duration:20,count:1,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}},completed:[],diagnostics:{}});
    mode = 'silent-guess';
    try {
      assert.equal((await api('/api/projects/open',{id:testId})).status,202);
      const {draft} = await state('review');
      assert.match(draft.notice,/não encontrou um bom corte/);
      assert.equal(draft.clips[0].selected,false);
    } finally { mode = 'regular'; }
  });

  await t.test('prefere a sequência completa quando uma dúvida técnica recebe nota alta',async () => {
    const testId = randomUUID();
    const speech = [
      {start:0,end:5,text:'Abri a live no OBS Studio e meu FPS caiu para 30.'},
      {start:6,end:11,text:'Foi quando mexi na configuração.'},
      {start:12,end:15,text:'O que posso fazer para arrumar isso?'},
      {start:15,end:16,text:'O que eu faço?'},
      {start:16,end:17,text:'O que é que eu faço?'},
      {start:17,end:18,text:'O que posso fazer?'},
      {start:22,end:27,text:'Precisamos passar pela ponte antes que ela caia.'},
      {start:29,end:35,text:'Corremos até o fim da ponte.'},
      {start:39,end:45,text:'Chegamos ao outro lado e vencemos a partida!'}
    ];
    store.save({version:1,id:testId,archive,video,meta:{title:'Partida',duration:50},segments:speech,
      input:{localVideo:video,reviewBeforeExport:true,duration:180,count:2,horizontal:true,
        contextRange:{min:15,max:180,long:false},ai:{provider:'ollama',model:'qwen3.5:9b'},
        enhancements:{}},completed:[],diagnostics:{}});
    mode = 'setup-guess';
    juryRule = text => !/OBS/.test(text);
    try {
      assert.equal((await api('/api/projects/open',{id:testId})).status,202);
      const {draft} = await state('review');
      assert.deepEqual(draft.clips.map(({title,start,end}) => [title,start,end]),[['Precisamos passar pela ponte antes que ela caia',22,45]]);
    } finally { mode = 'regular'; juryRule = () => true; }
  });

  await t.test('a transcrição e os replays dão a nota e a IA só aprova ou reprova',async () => {
    const speech = Array.from({length:19},(_,index) => ({start:index*58,end:index*58+18,text:'Cena '+index+'. Gancho, ação e desfecho.'}));
    const heatmap = speech.map(({start,end},index) => ({start_time:start,end_time:end,value:[5,9].includes(index) ? 1 : .2}));
    const run = async (input,extra = {}) => {
      const testId = randomUUID();
      juryRequests.length = 0;
      store.save({version:1,id:testId,archive,video,meta:{title:'Live extensa',duration:1100,...extra},segments:speech,captionSegments:speech,
        input:{localVideo:video,reviewBeforeExport:true,duration:20,horizontal:true,ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{},...input},completed:[],diagnostics:{}});
      assert.equal((await api('/api/projects/open',{id:testId})).status,202);
      return state('review');
    };
    juryRule = text => !/Cena (?:2|9)\./.test(text);
    try {
      for (const contextRange of [undefined,{min:15,max:180,long:false}]) {
        const {draft,diagnostics} = await run({count:'max',contextRange},{heatmap});
        assert.ok(draft.clips.length > 10 || contextRange);
        assert.ok(draft.clips.every(clip => clip.end > clip.start && clip.end <= 1100));
        if (!contextRange) {
          assert.deepEqual(draft.clips.map(clip => clip.start),speech.filter((_,i) => ![2,9].includes(i)).map(clip => clip.start));
          assert.equal(draft.clips.find(clip => clip.start === speech[5].start).heatmapScore,100);
        }
        assert.match(diagnostics.rankingMode,/Transcrição escolhe/);
      }
      // A jurada para de ler assim que aprova o que a pessoa pediu.
      const {draft} = await run({count:2});
      assert.equal(draft.clips.length,2);
      assert.equal(juryRequests.length,1);
      // Um replay forte sobe o momento na fila.
      const replayed = await run({count:1},{heatmap:[{start_time:0,end_time:1,value:.1},{start_time:speech[5].start,end_time:speech[5].end,value:1}]});
      assert.equal(replayed.draft.clips[0].start,speech[5].start);
      // Nada aprovado: o app não força corte e pede revisão.
      juryRule = () => false;
      const none = await run({count:1});
      assert.match(none.draft.notice,/não encontrou um bom corte/);
      assert.equal(none.draft.clips[0].selected,false);
    } finally { juryRule = () => true; }
  });

  await t.test('pausa o Ollama, preserva blocos concluídos e retoma após reabrir',async () => {
    const pauseId = randomUUID();
    const speech = Array.from({length:5},(_,i) => ({start:i*120,end:i*120+18,text:'Cena '+i+'. Gancho, ação e desfecho.'}));
    store.save({version:1,id:pauseId,archive,video,meta:{title:'Pausa',duration:650},segments:speech,
      captionSegments:speech,completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:true,duration:20,count:5,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
    mode = 'pause-ranking';
    await api('/api/projects/open',{id:pauseId});
    for(let attempt=0;pauseBatches.length<2 && attempt<50;attempt++) await sleep(30);
    assert.deepEqual(pauseBatches,['first','second']);
    assert.equal((await api('/api/projects/delete',{id:pauseId})).status,409);
    assert.equal((await api('/api/projects/pause',{id:pauseId})).status,202);
    const paused = await state('paused');
    assert.equal(paused.id,pauseId);
    assert.deepEqual(unloaded,[{model:'qwen3.5:9b',keep_alive:0,stream:false}]);
    assert.equal((await api('/api/projects/list')).projects.find(project => project.id === pauseId).state,'paused');
    assert.equal(store.read(pauseId).pausedPhase,'ranking');

    waitingToPause = false;
    launch();
    assert.equal((await api('/api/projects/open',{id:pauseId})).status,202);
    const {draft} = await state('review');
    assert.deepEqual(pauseBatches,['first','second','second']);
    assert.equal(draft.clips.length,5);
    assert.equal(store.read(pauseId).pausedPhase,undefined);
    mode = 'regular';
  });

  await t.test('pausa um lote de transcrição e reaproveita o bloco concluído entre cargas do modelo',async () => {
    const id = randomUUID();
    const longVideo = path.join(root,'amostra longa.mp4');
    await promisify(execFile)(path.join(tools,'ffmpeg.exe'),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',
      'color=blue:size=48x32:rate=1:duration=385','-f','lavfi','-i','sine=frequency=600:duration=385',
      '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',longVideo]);
    const videoProcess = require('./video-process');
    const subtitleTools = require('./subtitle-tools');
    const runTool = videoProcess.runTool;
    const prepareModel = subtitleTools.prepareModel;
    const seen = [], batches = [];
    let pauseSecond = true, interrupted = false;
    subtitleTools.prepareModel = async () => fixtureModel;
    videoProcess.runTool = async (toolsDir,exe,args,onLine,env,task,cwd) => {
      if (!/^whisper-cli(?:\.exe)?$/i.test(path.basename(exe))) return runTool(toolsDir,exe,args,onLine,env,task,cwd);
      const files = args.flatMap((value,i) => value === '-of' ? [args[i+1]] : []);
      const blocks = files.map(file => Number(/transcricao-(\d+)$/.exec(file)[1]));
      batches.push(blocks);
      for (const [i,number] of blocks.entries()) {
        seen.push(number);
        if (number === 1 && pauseSecond) {
          try { await sleep(10000,undefined,{signal:task.controller.signal}); }
          catch (error) { interrupted = true; throw error; }
        }
        const output = path.resolve(cwd || process.cwd(),files[i] + '.json');
        await fs.writeFile(output,JSON.stringify({transcription:[{offsets:{from:5000,to:23000},text:'Bloco '+number}]}));
      }
    };
    try {
      store.save({version:1,id,archive,video:longVideo,meta:{title:'Pausa da legenda',duration:385},
        completed:[],diagnostics:{},input:{localVideo:longVideo,reviewBeforeExport:true,duration:20,count:2,horizontal:true,
          ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{transcriptionModel:'small'}}});
      launch();
      assert.equal((await api('/api/projects/open',{id})).status,202);
      for(let attempt=0;seen.length<2 && attempt<150;attempt++) await sleep(30);
      assert.deepEqual(seen,[0,1]);
      assert.equal((await api('/api/projects/pause',{id})).status,202);
      await state('paused');
      assert.equal(interrupted,true);
      assert.equal(store.read(id).pausedPhase,'transcribe');
      pauseSecond = false;
      assert.equal((await api('/api/projects/open',{id})).status,202);
      await state('review');
      assert.deepEqual(seen,[0,1,1,2]);
      assert.deepEqual(batches,[[0,1,2],[1,2]]);
      assert.deepEqual(store.read(id).segments.map(({start,end,text}) => [start,end,text]),[
        [5,23,'Bloco 0'],[182,200,'Bloco 1'],[362,380,'Bloco 2']
      ]);
    } finally {
      videoProcess.runTool = runTool;
      subtitleTools.prepareModel = prepareModel;
      launch();
    }
  });

  await t.test('apaga processamento antigo e sua referência na fila sem excluir os vídeos ou as legendas',async () => {
    const oldId = randomUUID();
    const nextId = randomUUID();
    const original = path.join(archive,'originais','original do projeto antigo.mp4');
    const output = path.join(archive,'cortes');
    const clip = {name:'corte-antigo.mp4',start:0,end:18};
    const media = [original,path.join(output,clip.name),path.join(output,'corte-antigo.srt')];
    const artifacts = [path.join(data,'transcricoes-parciais',oldId+'.json'),
      path.join(data,'analises-parciais',oldId+'-ranking.json'),
      path.join(data,'analises-parciais',oldId+'-comparison-on.json')];
    const otherCache = path.join(data,'analises-parciais',nextId+'-ranking.json');
    for (const file of [...media,...artifacts,otherCache]) {
      await fs.mkdir(path.dirname(file),{recursive:true});
      await fs.writeFile(file,'fixture');
    }
    const template = {version:1,archive,input:{url:'https://example.invalid/video',duration:20},completed:[]};
    store.save({...template,id:oldId,video:original,sourceDuration:50,segments,meta:{title:'Projeto antigo'},
      result:{id:oldId,output,clips:[clip],originalCleanup:'pending'}});
    const oldest = new Date('2020-01-01T00:00:00Z');
    await fs.utimes(path.join(data,'projetos',oldId+'.json'),oldest,oldest);
    for (let i=0;i<30;i++) store.save({...template,id:i === 0 ? nextId : randomUUID()});
    const queueFile = path.join(data,'fila-de-videos.json');
    await fs.writeFile(queueFile,JSON.stringify([
      {id:randomUUID(),state:'ready',projectId:oldId},
      {id:randomUUID(),state:'interrupted',projectId:nextId}
    ]));

    launch();
    const first = await api('/api/projects/list');
    assert.equal(first.projects.length,30);
    assert.equal(first.hasOlder,true);
    assert.equal(first.projects.some(project => project.id === oldId),false);
    const older = await api('/api/projects/list?page=2');
    assert.equal(older.page,2);
    assert.equal(older.projects.at(-1).id,oldId);
    assert.equal((await api('/api/projects/open',{id:oldId})).status,202);
    assert.equal((await state('done')).id,oldId);
    assert.equal((await api('/api/projects/delete',{id:'../config.json'})).status,404);
    assert.deepEqual(await api('/api/projects/delete',{id:oldId}),{status:200,closed:true});
    assert.equal((await api('/api/status')).job,null);
    assert.equal((await api('/api/projects/open',{id:oldId})).status,404);
    for (const file of [...media,otherCache]) assert.equal(await fs.readFile(file,'utf8'),'fixture');
    for (const file of artifacts) await assert.rejects(fs.stat(file),{code:'ENOENT'});

    launch();
    assert.equal((await api('/api/projects/list?page=2')).projects.some(project => project.id === oldId),false);
    assert.deepEqual((await api('/api/queue')).items.map(item => item.projectId),[nextId]);
    assert.equal(store.read(nextId).id,nextId);
  });

  await t.test('exclui arquivos gerados da pasta do projeto e preserva o original escolhido no PC',async () => {
    const id = randomUUID();
    const destination = path.join(root,'limpeza seletiva');
    const originalDir = path.join(destination,'originais');
    const output = path.join(destination,'cortes');
    await fs.mkdir(originalDir,{recursive:true});
    await fs.mkdir(output,{recursive:true});
    const copy = path.join(originalDir,id+'_trecho_0.mp4');
    const audio = path.join(originalDir,id+'_audio.wav');
    const files = [copy,audio,...['mp4','srt','jpg'].map(ext => path.join(output,'corte.'+ext))];
    for (const file of files) await fs.writeFile(file,'temporário');
    store.save({id,version:1,archive:destination,video,audioFile:audio,input:{localVideo:video},meta:{title:'Limpeza'},
      proposals:[{id:0,sourceVideo:copy}],completed:[{name:'corte.mp4'}]});
    assert.equal((await api('/api/projects/delete',{id,deleteFiles:true})).status,200);
    for (const file of files) await assert.rejects(fs.access(file),{code:'ENOENT'});
    assert.ok((await fs.stat(video)).isFile());
  });

  await t.test('apagar um projeto não toca no vídeo de outro com o mesmo título',async () => {
    const a = randomUUID(), b = randomUUID(), destination = path.join(root,'mesmo título'), output = path.join(destination,'cortes');
    await fs.mkdir(path.join(output,'.legendas'),{recursive:true});
    const mp4 = path.join(output,'Foo.mp4'), files = [mp4,path.join(output,'Foo.jpg'),captionFile(mp4)];
    for (const file of files) await fs.writeFile(file,'do projeto B');
    const base = {version:1,archive:destination,video,input:{localVideo:video},meta:{title:'Foo'},proposals:[]};
    store.save({...base,id:b,completed:[{name:'Foo.mp4'}]});
    for (const clip of [{name:'Foo.mp4'},{name:'Foo.mp4',stamp:{size:3,time:1}}]) {
      store.save({...base,id:a,completed:[clip]});
      assert.equal((await api('/api/projects/delete',{id:a,deleteFiles:true})).status,200);
      for (const file of files) assert.equal(await fs.readFile(file,'utf8'),'do projeto B');
    }
    assert.equal((await api('/api/projects/delete',{id:b,deleteFiles:true})).status,200);
    for (const file of files) await assert.rejects(fs.access(file),{code:'ENOENT'});
  });

  await t.test('salva a composição, gera miniatura e exporta webcam e gameplay nas posições editadas',async () => {
    const layoutId = randomUUID();
    const landscape = path.join(root,'webcam e gameplay.mp4');
    const destination = path.join(root,'composição vertical');
    const ffmpeg = path.join(tools,'ffmpeg.exe');
    await promisify(execFile)(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',
      'color=blue:size=160x90:rate=10:duration=6,drawbox=x=0:y=0:w=80:h=90:color=red:t=fill',
      '-f','lavfi','-i','sine=frequency=400:duration=6','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',landscape]);
    const crop = {version:1,id:layoutId,archive:destination,video:landscape,sourceDuration:6,
      captionTiming:2,meta:{title:'Teste visual'},segments:[{start:.2,end:.6,text:'Webcam'},{start:1.7,end:3,text:'Gameplay'}],
      input:{localVideo:landscape,reviewBeforeExport:true,duration:5,count:1,horizontal:false,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{wordCaptions:true}},completed:[],diagnostics:{}};
    const proposal = {id:0,start:0,end:4,selected:true,title:'Composição',burnCaptions:true};
    store.save({...crop,proposals:[proposal]});
    await api('/api/projects/open',{id:layoutId});
    const thumbnail = await api('/api/review/thumbnail?id=' + layoutId + '&clip=0');
    assert.equal(thumbnail.status,200);
    assert.equal(thumbnail.headers['Content-Type'],'image/jpeg');
    assert.deepEqual([...thumbnail.raw.subarray(0,2)],[0xff,0xd8]);
    const thumbnailDirectory = path.join(data,'miniaturas',layoutId);
    const [cachedFile] = await fs.readdir(thumbnailDirectory);
    const cachedPath = path.join(thumbnailDirectory,cachedFile);
    const cacheTime = (await fs.stat(cachedPath)).mtimeMs;
    assert.deepEqual(await fs.readFile(cachedPath),thumbnail.raw);
    launch();
    await api('/api/projects/open',{id:layoutId});
    const reopenedThumb = await api('/api/review/thumbnail?id=' + layoutId + '&clip=0');
    assert.deepEqual(reopenedThumb.raw,thumbnail.raw);
    assert.equal((await fs.stat(cachedPath)).mtimeMs,cacheTime);
    const {cues} = await api('/api/projects/captions',{id:layoutId,clipId:0,from:0,to:4});
    assert.deepEqual(cues.map(cue => [cue.start,cue.end,cue.text]),[[.2,.6,'Webcam'],[1.7,3,'Gameplay']]);

    const layout = require('./editor-layout').preset('split');
    layout.webcam.source = {x:0,y:0,w:.5,h:1};
    layout.gameplay.source = {x:.5,y:0,w:.5,h:1};
    layout.title = {text:"100% d'água, edição",x:.5,y:.05};
    layout.captionY = .86;
    const edit = {...proposal,layout};
    assert.equal((await api('/api/projects/save',{id:layoutId,clips:[edit]})).status,200);
    await api('/api/projects/open',{id:layoutId});
    assert.deepEqual((await state('review')).draft.clips[0].layout,layout);
    assert.equal((await api('/api/projects/export',{id:layoutId,clips:[edit]})).status,200);
    const {result} = await state('done');
    const file = path.join(result.output,result.clips[0].name);
    const probe = JSON.parse((await promisify(execFile)(path.join(tools,'ffprobe.exe'),['-v','error','-show_entries',
      'stream=width,height,codec_type','-of','json',file])).stdout);
    assert.deepEqual(probe.streams.map(s => [s.codec_type,s.width,s.height]),[['video',1080,1920],['audio',undefined,undefined]]);
    async function pixel(x,y,source = file) {
      const {stdout} = await promisify(execFile)(ffmpeg,['-v','error','-threads','1','-ss','1','-i',source,
        '-filter_threads','1','-vf','crop=2:2:' + x + ':' + y + ',format=rgb24','-frames:v','1','-f','rawvideo','pipe:1'],
      {encoding:'buffer'});
      return [...stdout.subarray(0,3)];
    }
    const [r1,,b1] = await pixel(100,300);
    const [r2,,b2] = await pixel(100,1300);
    assert.ok(r1 > 210 && b1 < 45,[r1,b1]);
    assert.ok(b2 > 210 && r2 < 45,[r2,b2]);
    assert.match(await fs.readFile(captionFile(file),'utf8'),/Gameplay/);
    const adjusted = await api('/api/review/adjust',{projectId:layoutId,name:result.clips[0].name,start:0,end:5});
    assert.equal(adjusted.status,200,adjusted.error);
    const [r3,,b3] = await pixel(100,300,path.join(result.output,adjusted.name));
    assert.ok(r3 > 210 && b3 < 45,[r3,b3]);
  });

  await t.test('duplica o rascunho e usa os pontos do rosto no MP4 vertical',async () => {
    const id = randomUUID();
    const source = path.join(root,'rosto teste.mp4');
    const ffmpeg = path.join(tools,'ffmpeg.exe');
    await promisify(execFile)(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',
      'color=blue:size=160x90:rate=10:duration=4,drawbox=x=0:y=0:w=80:h=90:color=red:t=fill',
      '-f','lavfi','-i','sine=frequency=400:duration=4','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',source]);
    const proposal = {id:0,start:0,end:4,format:'vertical',title:'Rosto',selected:true};
    const speech = [{start:.2,end:2,text:'Uma fala.'}];
    store.save({version:1,id,archive:path.join(root,'rostos'),video:source,sourceDuration:4,
      meta:{title:'Acompanhamento'},segments:speech,captionSegments:speech,proposals:[proposal],
      input:{localVideo:source,reviewBeforeExport:true,duration:4,count:1,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}},completed:[],diagnostics:{}});
    assert.equal((await api('/api/projects/open',{id})).status,202);
    await state('review');
    assert.equal((await api('/api/projects/save',{id,clips:[{...proposal,faceTrack:[[0,4,.5]]}]})).status,400);
    const faceTrack = [[0,.15,.5],[1,.15,.5],[2,.85,.5],[4,.85,.5]];
    const duplicate = await api('/api/projects/duplicate-cut',{id,clipId:0,clips:[{...proposal,faceTrack}]});
    assert.equal(duplicate.status,200,duplicate.error);
    assert.deepEqual(duplicate.draft.clips.map(clip => clip.selected),[true,false]);
    assert.deepEqual(duplicate.draft.clips[1].faceTrack,faceTrack);
    const solo=duplicate.draft.clips[1].id;
    assert.equal((await api('/api/projects/export',{id,soloId:solo,montage:true,clips:duplicate.draft.clips})).status,200);
    const isolated=(await state('done')).result;
    assert.notEqual(isolated.id,id);
    assert.deepEqual(isolated.clips.map(c=>c.proposalId),[solo]);
    assert.ok(!isolated.montageName);
    assert.deepEqual(store.read(id).proposals.map(c=>c.selected),[true,false]);
    assert.equal((await api('/api/projects/editor',{id})).status,200);
    assert.equal((await api('/api/projects/export',{id,clips:duplicate.draft.clips})).status,200);
    const {result} = await state('done');
    const videoFile = path.join(result.output,result.clips[0].name);
    async function center(at) {
      const {stdout} = await promisify(execFile)(ffmpeg,['-v','error','-ss',String(at),'-threads','1','-i',videoFile,
        '-filter_threads','1','-vf','crop=2:2:540:960,format=rgb24','-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer'});
      return [...stdout.subarray(0,3)];
    }
    const [earlyRed,,earlyBlue] = await center(.5);
    const [lateRed,,lateBlue] = await center(2.5);
    assert.ok(earlyRed > 200 && earlyBlue < 60);
    assert.ok(lateBlue > 200 && lateRed < 60);
  });

  await t.test('grava legendas no momento certo em cortes horizontais e verticais do mesmo projeto',async () => {
    const id = randomUUID();
    const destination = path.join(root,'formatos por corte');
    const landscape = {id:0,start:0,end:3,selected:true,title:'Horizontal'};
    const portrait = {id:1,start:26,end:29,selected:true,title:'Vertical'};
    const speech = [{start:1,end:2,text:'Legenda horizontal.'},{start:27,end:28,text:'Legenda vertical.'}];
    store.save({version:1,id,archive:destination,video,sourceDuration:50,segments:speech,captionSegments:speech,
      meta:{title:'Formatos por corte'},proposals:[landscape,portrait],completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:true,duration:3,count:2,horizontal:true,burnSubtitles:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
    await api('/api/projects/open',{id});
    assert.equal((await state('review')).draft.horizontal,true);

    const layout = require('./editor-layout').preset('split');
    const invalid = await api('/api/projects/save',{id,clips:[landscape,{...portrait,format:'square'}]});
    assert.equal(invalid.status,400);
    assert.equal((await api('/api/projects/save',{id,clips:[landscape,{...portrait,format:'vertical',layout}]})).status,200);
    for (const format of ['horizontal','vertical']) {
      const saved = await api('/api/projects/save',{id,clips:[landscape,{...portrait,format}]});
      assert.equal(saved.status,200,saved.error);
      const current = (await state('review')).draft.clips[1];
      assert.equal(current.format,format);
      assert.deepEqual(current.layout,layout);
    }
    launch();
    await api('/api/projects/open',{id});
    const {draft} = await state('review');
    assert.equal(draft.clips[0].format,undefined);
    assert.equal(draft.clips[1].format,'vertical');
    assert.deepEqual(draft.clips[1].layout,layout);
    assert.equal((await api('/api/projects/export',{id,clips:draft.clips})).status,200);

    const {result} = await state('done');
    assert.equal(result.format,'mixed');
    assert.deepEqual(result.clips.map(item => item.format),['horizontal','vertical']);
    async function dimensions(file) {
      const {stdout} = await promisify(execFile)(path.join(tools,'ffprobe.exe'),['-v','error','-show_entries',
        'stream=codec_type,width,height','-of','json',file]);
      return JSON.parse(stdout).streams.map(({codec_type,width,height}) => [codec_type,width,height]);
    }
    const expectedHorizontal = [['video',1920,1080],['audio',undefined,undefined]];
    const expectedVertical = [['video',1080,1920],['audio',undefined,undefined]];
    assert.deepEqual(await dimensions(path.join(result.output,result.clips[0].name)),expectedHorizontal);
    assert.deepEqual(await dimensions(path.join(result.output,result.clips[1].name)),expectedVertical);
    for (const clip of result.clips) {
      assert.equal(clip.burnSubtitles,true);
      const exported = path.join(result.output,clip.name);
      const captions = await fs.readFile(captionFile(exported),'utf8');
      const timed=require('./workflow-support').parseSrt(captions); assert.equal(timed[0].start,1); assert.equal(timed.at(-1).end,2); assert.ok(timed.every(w=>!w.text.includes(' ')));
      async function whitePixels(at) {
        const {stdout} = await promisify(execFile)(path.join(tools,'ffmpeg.exe'),['-v','error','-threads','1',
          '-ss',String(at),'-i',exported,'-filter_threads','1','-vf','scale=320:-2,format=gray',
          '-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer'});
        return stdout.reduce((total,value) => total + (value > 170),0);
      }
      assert.equal(await whitePixels(.4),0);
      assert.ok(await whitePixels(1.4) > 35,'A legenda deve estar gravada nos pixels do MP4.');
      assert.equal(await whitePixels(2.4),0);
    }
    const adjusted = await api('/api/review/adjust',{projectId:id,name:result.clips[1].name,start:26,end:30});
    assert.equal(adjusted.status,200,adjusted.error);
    assert.deepEqual(await dimensions(path.join(result.output,adjusted.name)),expectedVertical);
    assert.deepEqual(await dimensions(video),[['video',96,54],['audio',undefined,undefined]]);
  });

  await t.test('exporta títulos animados, imagem e legenda com a velocidade editada',async () => {
    const id = randomUUID();
    const destination = path.join(root,'efeitos e títulos');
    const clip = {id:0,start:1,end:7,selected:true,title:'Abertura'};
    const speech = [{start:3,end:5,text:'Legenda sincronizada'}];
    store.save({version:1,id,archive:destination,video,sourceDuration:50,segments:speech,captionSegments:speech,
      meta:{title:'Efeitos e títulos'},proposals:[clip],completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:true,horizontal:true,burnSubtitles:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
    await api('/api/projects/open',{id});
    await state('review');
    const ffmpeg = path.join(tools,'ffmpeg.exe');
    const exec = promisify(execFile);
    const image = await exec(ffmpeg,['-v','error','-f','lavfi','-i','color=c=magenta:s=36x36',
      '-frames:v','1','-c:v','libwebp','-f','webp','pipe:1'],{encoding:'buffer'});
    const uploaded = await api('/api/review/overlay-image',{id,data:image.stdout.toString('base64')});
    assert.equal(uploaded.status,201,uploaded.error);
    const effects = {speed:2,resolution:'720',fps:'30',look:'mono',audioIn:.2,audioOut:.2,volume:80,
      denoise:true,voice:true,normalizeAudio:true,zoom:105,flipX:true,videoIn:.15,videoOut:.15,overlays:[
        {kind:'text',style:'hook',text:'GANCHO!',start:1,end:3,x:50,y:18,size:8,color:'#ffd54a',opacity:100},
        {kind:'text',style:'lower',text:'NOME',start:1,end:5,x:50,y:60,size:5,color:'#ffffff',opacity:100},
        {kind:'text',style:'card',text:'CHAMADA',start:1,end:3,x:50,y:35,size:4,color:'#ffffff',opacity:100},
        {kind:'box',start:1,end:3,x:75,y:58,size:20,color:'#00ff00',opacity:80,animate:true,toX:80,toY:56},
        {kind:'image',asset:uploaded.asset,start:1,end:3,x:25,y:40,size:10,opacity:100}
      ]};
    const saved = await api('/api/projects/save',{id,clips:[{...clip,effects}]});
    assert.equal(saved.status,200,saved.error);
    launch();
    await api('/api/projects/open',{id});
    const {draft} = await state('review');
    assert.equal(draft.clips[0].effects.overlays[4].asset,uploaded.asset);
    // "Ver resultado" usa os filtros da exportação e não muda o projeto.
    const beforeResult = JSON.stringify(store.read(id));
    assert.equal((await api('/api/projects/preview-result',{id,clipId:0,at:'x'})).status,400);
    const [stale,shown] = await Promise.all([api('/api/projects/preview-result',{id,clipId:0,at:0}),api('/api/projects/preview-result',{id,clipId:0,at:1})]);
    assert.equal(stale.status,409,'um pedido novo cancela o anterior');
    assert.equal(shown.status,200,shown.error);
    assert.deepEqual([shown.start,shown.seconds],[0,3]);
    assert.equal(JSON.stringify(store.read(id)),beforeResult);
    // Trechos fora de ordem abrem mais de uma leitura do vídeo: a imagem e a transição precisam achar a entrada certa.
    const pieces = [{id:'a',start:4,end:7},{id:'b',start:1,end:4,transition:{type:'fade',seconds:.4}}];
    assert.equal((await api('/api/projects/save',{id,clips:[{...draft.clips[0],pieces,markers:[{id:'m',time:2,label:'aqui'}]}]})).status,200);
    assert.deepEqual((await state('review')).draft.clips[0].markers,[{id:'m',time:2,label:'aqui'}]);
    const mixed = await api('/api/projects/preview-result',{id,clipId:0,at:1});
    assert.equal(mixed.status,200,mixed.error);
    const mixedFile = path.join(root,'misturado.mp4');
    await fs.writeFile(mixedFile,(await api('/api/review/result?id='+id+'&file='+mixed.file,undefined,{range:'bytes=0-'})).raw);
    assert.equal((await api('/api/projects/save',{id,clips:[{...draft.clips[0],pieces:null,start:1,end:7,markers:[]}]})).status,200);
    const again = await api('/api/projects/preview-result',{id,clipId:0,at:1});
    Object.assign(shown,again);
    const resultRoute = '/api/review/result?id='+id+'&file='+shown.file;
    const resultFile = path.join(root,'resultado.mp4');
    await fs.writeFile(resultFile,(await api(resultRoute,undefined,{range:'bytes=0-'})).raw);
    assert.equal((await api('/api/review/result?id='+id+'&file=../x')).status,404);
    assert.equal((await api('/api/projects/export',{id,clips:draft.clips})).status,200);
    const {result} = await state('done');
    const exported = path.join(result.output,result.clips[0].name);
    const info = await exec(path.join(tools,'ffprobe.exe'),['-v','error','-show_entries','stream=width,height,r_frame_rate:format=duration','-of','json',exported]);
    const probe = JSON.parse(info.stdout);
    assert.deepEqual(probe.streams[0],{width:1280,height:720,r_frame_rate:'30/1'});
    assert.ok(Math.abs(Number(probe.format.duration)-3) <= .1,probe.format.duration);
    const captions = await fs.readFile(captionFile(exported),'utf8');
    const timed=require('./workflow-support').parseSrt(captions); assert.equal(timed[0].start,1); assert.equal(timed.at(-1).end,2); assert.ok(timed.every(w=>!w.text.includes(' ')));
    async function colors(at,file = exported) {
      const {stdout} = await exec(ffmpeg,['-v','error','-threads','1','-ss',String(at),'-i',file,
        '-filter_threads','1','-vf','scale=240:136,format=rgb24','-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer'});
      const total = {yellow:0,green:0,magenta:0};
      for (let i = 0; i < stdout.length; i += 3) {
        const [r,g,b] = stdout.subarray(i,i+3);
        if (r > 115 && g > 90 && r-b > 40 && g-b > 27) total.yellow++;
        if (r < 85 && g > 145 && b < 85) total.green++;
        if (r > 170 && g < 70 && b > 170) total.magenta++;
      }
      return total;
    }
    const first = await colors(.5), after = await colors(2.3);
    assert.ok(first.yellow > 20 && first.green > 40 && first.magenta > 40,JSON.stringify(first));
    assert.deepEqual(after,{yellow:0,green:0,magenta:0});
    const layered = await colors(2.2,mixedFile);
    assert.ok(layered.magenta > 40 && layered.magenta < 2000 && layered.green > 40,JSON.stringify(layered));
    assert.equal((await colors(.5,mixedFile)).magenta,0);
    assert.deepEqual([await colors(.5,resultFile),await colors(2.3,resultFile)],[first,after],'o resultado é igual ao vídeo exportado');
    assert.equal((await api(resultRoute)).status,404,'some ao exportar');
    const adjusted = await api('/api/review/adjust',{projectId:id,name:result.clips[0].name,start:0,end:7});
    assert.equal(adjusted.status,200,adjusted.error);
    const adjustedCaptions = await fs.readFile(captionFile(path.join(result.output,adjusted.name)),'utf8');
    const shifted=require('./workflow-support').parseSrt(adjustedCaptions); assert.equal(shifted[0].start,1.5); assert.equal(shifted.at(-1).end,2.5); assert.equal(shifted.map(x=>x.text).join(' '),'Legenda sincronizada');
    const reopened = await api('/api/projects/editor',{id});
    assert.equal(reopened.status,200,reopened.error);
    const copy = reopened.draft;
    assert.notEqual(copy.id,id);
    const savedCopy = await api('/api/projects/save',{id:copy.id,clips:copy.clips});
    assert.equal(savedCopy.status,200,savedCopy.error);
  });

  await t.test('preenche a descrição com falas verificadas mesmo com Ollama offline ou resposta inválida',async () => {
    const publicationId = randomUUID();
    const proposal = {id:0,start:0,end:9,selected:true};
    const speech = [{start:1,end:3,text:'Nós não ganhamos a partida.'},{start:4,end:7,text:'O placar terminou empatado.'}];
    store.save({version:1,id:publicationId,archive:path.join(root,'publicação'),video,segments:speech,captionSegments:speech,
      meta:{title:'Publicação'},sourceDuration:50,captionTiming:2,input:{localVideo:video,horizontal:true,reviewBeforeExport:true,
      duration:10,count:1,ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}},proposals:[proposal],completed:[],diagnostics:{}});
    await api('/api/projects/open',{id:publicationId});
    await state('review');
    assert.equal((await api('/api/projects/export',{id:publicationId,clips:[proposal]})).status,200);
    const {result} = await state('done');
    try {
      for (const variant of ['offline','invalid','contrary','valid']) {
        mode = 'publication-'+variant;
        const generated = await api('/api/clip-publication-text',{projectId:publicationId,name:result.clips[0].name});
        assert.equal(generated.status,200,generated.error);
        assert.equal(generated.fromModel,variant === 'valid');
        assert.equal(generated.title,variant === 'contrary' ? 'Trecho da live · 0:00' : 'Nós não ganhamos a partida');
        assert.match(generated.description,variant === 'valid' ? /terminou empatado/ : /não ganhamos a partida/);
      }
      mode = 'publication-vision';
      const visual = await api('/api/clip-publication-text',{projectId:publicationId,name:result.clips[0].name});
      assert.equal(visual.status,200,visual.error);
      assert.equal(visual.grounding,'visual');
      assert.equal(visual.title,'Combate, eliminação e volta ao jogo');
      assert.match(visual.description,/tela de eliminação/);
      assert.equal(visual.frames.length,5);
      assert.ok(visual.frames[0].at < visual.frames.at(-1).at);
      assert.equal(store.read(publicationId).result.clips[0].publication.title,visual.title);
    } finally { mode = 'regular'; }
  });

  await t.test('gera lotes de 1, 3, 5 ou 10 cortes sem substituir o corte anterior',async () => {
    const speech = Array.from({length:24},(_,index) => ({start:index*54,end:index*54+18,text:'Cena '+index+'. O momento terminou bem.'}));
    mode = 'additional-batch';
    try {
      for (const count of [1,3,5,10]) {
        const batchId = randomUUID();
        const original = {id:0,start:0,end:18,title:'Título revisado',selected:true,suggestedStart:0,suggestedEnd:18,manualBounds:false};
        store.save({version:1,id:batchId,archive,video,meta:{title:'Lotes',duration:1300},
          sourceDuration:1300,segments:speech,proposals:[original],completed:[],diagnostics:{},
          input:{localVideo:video,reviewBeforeExport:true,duration:20,count:1,horizontal:true,ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
        await api('/api/projects/open',{id:batchId});
        const {draft:before} = await state('review');
        assert.equal((await api('/api/projects/add-cut',{id:batchId,clips:[],count:2})).status,400);
        assert.equal((await api('/api/projects/add-cut',{id:batchId,clips:[original],count})).status,202);
        const {draft} = await state('review');
        assert.equal(draft.clips.length,1+count,draft.notice);
        assert.deepEqual(draft.clips[0],before.clips[0]);
        assert.equal(new Set(draft.clips.map(clip=>clip.start)).size,1+count);
        if (count === 1) {
          let batch = draft.clips;
          const used = new Set(batch.map(clip=>clip.start));
          for (const amount of [3,1]) {
            const response = await api('/api/projects/add-cut',{id:batchId,clips:batch,count:amount,variant:'replace-batch'});
            assert.equal(response.status,202);
            batch = (await state('review')).draft.clips;
            assert.equal(batch.length,amount);
            for (const clip of batch) {
              assert.ok(!used.has(clip.start));
              used.add(clip.start);
            }
          }
        }
      }
    } finally { mode = 'regular'; }
  });

  await t.test('transcreve sob demanda e em lote apenas os cortes selecionados no Large-v3',async () => {
    const alignmentId = randomUUID();
    const destination = path.join(root,'alinhamento seletivo');
    const raw = [{id:0,start:0,end:4,selected:true},{id:1,start:5,end:9,selected:true},
      {id:2,start:25,end:29,selected:true},{id:3,start:30,end:34,selected:false}];
    store.save({version:1,id:alignmentId,archive:destination,video,sourceDuration:50,
      captionTiming:2,meta:{title:'Tempos seletivos'},segments,
      input:{localVideo:video,reviewBeforeExport:true,duration:4,count:4,horizontal:true,
        ai:{provider:'ollama',model:'qwen3.5:9b'},whisperX:true,enhancements:{preciseCaptions:false}},
      proposals:raw,completed:[],diagnostics:{}});
    const oldPython = process.env.CORTES_CLIPSAI_PYTHON;
    const processModule = require('./video-process');
    const runTool = processModule.runTool;
    const invocationSizes = [];
    const subtitleTools = require('./subtitle-tools');
    const prepareModel = subtitleTools.prepareModel;
    const requested = [];
    subtitleTools.prepareModel = async (dir,id) => {
      requested.push(id);
      return fixtureModel;
    };
    // Escolha fixa: sem ela o modelo depende da placa de vídeo de quem roda o teste.
    const oldEnhancements = process.env.CORTES_VIDEO_ENHANCEMENTS;
    process.env.CORTES_VIDEO_ENHANCEMENTS = JSON.stringify({transcriptionModel:'large-v3'});
    process.env.CORTES_CLIPSAI_PYTHON = process.execPath;
    processModule.runTool = async (toolsDir,exe,args,...rest) => {
      if (args.includes('-oj') && args.includes('-of')) {
        const base = args[args.indexOf('-of')+1];
        invocationSizes.push(1);
        const segments = invocationSizes.length === 2 ? [] : [{start:.2,end:.9,text:'Alinhada'}];
        await fs.writeFile(path.resolve(rest[3] || process.cwd(),base+'.json'),JSON.stringify({segments}));
        return;
      }
      if (exe !== process.execPath || !args.includes('--jobs')) return runTool(toolsDir,exe,args,...rest);
      const jobs = JSON.parse(await fs.readFile(args[args.indexOf('--jobs')+1],'utf8'));
      invocationSizes.push(jobs.length);
      for (const [index,job] of jobs.entries()) {
        assert.equal(JSON.parse(await fs.readFile(job.segments,'utf8')).length,jobs.length > 1 && index === 0 ? 0 : 1);
        assert.ok((await fs.stat(job.input)).size > 0);
        const words = jobs.length > 1 && index === 0 ? [] : [{start:.2,end:.9,text:'Alinhada'}];
        await fs.writeFile(job.output,JSON.stringify({device:'CPU',words}));
      }
    };
    try {
      launch();
      await api('/api/projects/open',{id:alignmentId});
      assert.equal((await state('review')).draft.whisperAlignment,true);
      assert.deepEqual(invocationSizes,[]);
      assert.equal((await api('/api/projects/align-captions',{id:alignmentId,clipId:0,from:0,to:4,recognize:true})).status,200);
      assert.deepEqual(invocationSizes,[1]);
      assert.equal((await api('/api/projects/export',{id:alignmentId,clips:raw})).status,200);
      const {result} = await state('done');
      assert.deepEqual(invocationSizes,[1,1,1]);
      assert.deepEqual(requested,['large-v3','large-v3']);
      assert.deepEqual(result.clips.map(clip => clip.proposalId),[0,1,2]);
      assert.ok(result.clips.every(clip => clip.captionEngine === 'Large-v3'));
      for (const clip of result.clips) {
        const text = await fs.readFile(captionFile(path.join(result.output,clip.name)),'utf8');
        if (clip.proposalId === 1) assert.equal(text.trim(),'');
        else assert.match(text,/00:00:00,200 --> 00:00:00,900[\r\n]+Alinhada/);
      }
    } finally {
      subtitleTools.prepareModel = prepareModel;
      processModule.runTool = runTool;
      if (oldPython === undefined) delete process.env.CORTES_CLIPSAI_PYTHON;
      else process.env.CORTES_CLIPSAI_PYTHON = oldPython;
      if (oldEnhancements === undefined) delete process.env.CORTES_VIDEO_ENHANCEMENTS;
      else process.env.CORTES_VIDEO_ENHANCEMENTS = oldEnhancements;
      launch();
    }
  });

  await t.test('divide no cursor, preserva enquadramento e grava novos tempos e estilo da legenda',async () => {
    const id = randomUUID();
    const clip = {id:9,start:0,end:12,selected:true,title:'Momento'};
    const speech = [{start:1,end:7,text:'Uma fala que atravessa a divisão.'},{start:8,end:11,text:'A conclusão.'}];
    store.save({version:1,id,archive,video,segments:speech,captionTiming:2,meta:{title:'Revisão'},sourceDuration:50,
      input:{localVideo:video,reviewBeforeExport:true,duration:12,count:1,horizontal:false,ai:{provider:'ollama',model:'qwen3.5:9b'},
        enhancements:{}},completed:[],diagnostics:{},proposals:[clip]});
    await api('/api/projects/open',{id});
    await state('review');
    const layout = require('./editor-layout').preset('split');
    const edits = [{...clip,format:'vertical',layout,captionStyle:'gold',burnCaptions:true,
      captionEdits:[[0,'Uma fala que continua nas duas partes.']],captionTimes:[[0,2,8]]}];
    assert.equal((await api('/api/projects/split',{id,clipId:9,at:.5,clips:edits})).status,400);
    const split = await api('/api/projects/split',{id,clipId:9,at:6,clips:edits});
    assert.equal(split.status,200,split.error);
    assert.deepEqual(split.draft.clips.map(({id,start,end}) => [id,start,end]),[[9,0,6],[10,6,12]]);
    assert.equal(split.draft.addedClipId,10);
    assert.ok(split.draft.clips.every(c => c.manualBounds && c.captionStyle === 'gold' && c.format === 'vertical'));
    assert.deepEqual(split.draft.clips[1].layout,layout);
    assert.deepEqual(split.draft.clips[1].captionTimes,[[0,2,8]]);
    const {cues} = await api('/api/projects/captions',{id,clipId:10,from:6,to:12});
    assert.deepEqual(cues.map(cue => [cue.start,cue.end,cue.text]),
      [[6,8,'Uma fala que continua nas duas partes.'],[8,11,'A conclusão.']]);

    launch();
    await api('/api/projects/open',{id});
    const restored = (await state('review')).draft.clips;
    assert.deepEqual(restored,split.draft.clips);
    const joined = await api('/api/projects/join-cut',{id,clipId:9,clips:restored});
    assert.equal(joined.status,200,joined.error);
    assert.deepEqual(joined.draft.clips.map(({start,end}) => [start,end]),[[0,12]]);
    const splitAgain = await api('/api/projects/split',{id,clipId:9,at:6,clips:joined.draft.clips});
    assert.equal(splitAgain.status,200,splitAgain.error);
    const undone = await api('/api/projects/restore-cuts',{id,state:splitAgain.cutState.before,clips:splitAgain.draft.clips});
    assert.deepEqual(undone.draft.clips.map(({start,end}) => [start,end]),[[0,12]]);
    const redone = await api('/api/projects/restore-cuts',{id,state:splitAgain.cutState.after,clips:undone.draft.clips});
    assert.deepEqual(redone.draft.clips,splitAgain.draft.clips);
    assert.equal((await api('/api/projects/restore-cuts',{id,state:'outro',clips:redone.draft.clips})).status,409);
    const asPiece = redone.draft.clips.map((item,index) => index ? item : {...item,pieces:[{id:'b',start:3,end:6},{id:'a',start:0,end:2}]});
    assert.equal((await api('/api/projects/save',{id,clips:asPiece})).status,200);
    const invalid = await api('/api/projects/save',{id,clips:asPiece.map((item,index) => index ? item : {...item,pieces:[{id:'b',start:3,end:600}]})});
    assert.equal(invalid.status,400);
    const reset = await api('/api/projects/save',{id,clips:asPiece.map((item,index) => index ? item : {...item,pieces:null})});
    assert.equal(reset.status,200);
    assert.equal((await api('/api/projects/export',{id,clips:splitAgain.draft.clips.map((item,index) => ({...item,selected:index===1}))})).status,200);
    const {result} = await state('done');
    assert.equal(result.clips.length,1);
    const selected = result.clips[0];
    assert.equal(selected.captionStyle,'gold');
    const srt = await fs.readFile(captionFile(path.join(result.output,selected.name)),'utf8');
    const exportedWords=require('./workflow-support').parseSrt(srt);
    assert.equal(exportedWords[0].start,0);
    assert.deepEqual(exportedWords.slice(0,2).map(x=>x.text),['Uma','fala']);
    assert.ok(exportedWords.some(c=>c.end===2));
  });

  await t.test('grava legendas mesmo com apóstrofo, vírgula e colchetes na pasta',async () => {
    const previous = process.env.CORTES_AI_PERFORMANCE;
    process.env.CORTES_AI_PERFORMANCE = JSON.stringify({profile:'fast',cpuThreads:4});
    t.after(() => {
      if (previous === undefined) delete process.env.CORTES_AI_PERFORMANCE;
      else process.env.CORTES_AI_PERFORMANCE = previous;
    });
    const specialId = randomUUID();
    const special = path.join(root,"cortes d'água, [revisão]");
    const proposal = {id:0,start:0,end:18,selected:true,title:'Com legenda',score:85,burnCaptions:true};
    const second = {id:1,start:25,end:43,selected:true,title:'Sem legenda gravada',score:80};
    store.save({version:1,id:specialId,archive:special,video,meta:{title:'Exportação',duration:50},
      sourceDuration:50,segments,captionSegments:segments,proposals:[proposal,second],
      input:{localVideo:video,reviewBeforeExport:true,duration:18,count:2,horizontal:true,burnSubtitles:false,
        ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}},completed:[],diagnostics:{}});
    assert.equal((await api('/api/projects/open',{id:specialId})).status,202);
    assert.equal((await api('/api/projects/export',{id:specialId,clips:[proposal,second]})).status,200);
    const {result:exported,diagnostics} = await state('done');
    assert.match(diagnostics.videoEncoder,/^(GPU|CPU) /);
    if (process.env.CORTES_TEST_VIDEO_ENCODER) assert.equal(diagnostics.videoEncoder,process.env.CORTES_TEST_VIDEO_ENCODER);
    assert.equal(exported.clips[0].burnSubtitles,true);
    const info = await fs.stat(path.join(special,'cortes',exported.clips[0].name));
    assert.ok(info.size > 0);
    assert.equal(exported.clips[1].burnSubtitles,false);
    const text = await fs.readFile(captionFile(path.join(special,'cortes',exported.clips[1].name)),'utf8');
    const burned = await api('/api/subtitles/burn',{projectId:specialId,name:exported.clips[1].name,text});
    assert.equal(burned.status,200,burned.error);
    assert.ok((await fs.stat(path.join(special,'cortes',burned.captionedName))).size > 0);
  });
  await t.test('exportação automática mantém alertas na revisão ao reabrir e não repete o MP4',async()=>{
    const id=randomUUID();
    const proposals=segments.map(({start,end},i)=>({start,end,id:i,title:'Trecho '+i,selected:true,score:i?10:90}));
    store.save({version:1,id,archive,video,meta:{title:'Podcast',duration:50},sourceDuration:50,
      segments,captionSegments:segments,proposals,completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:false,duration:18,count:2,horizontal:true,
        quality:{captions:'off'},ai:{provider:'ollama',model:'qwen3.5:9b'},enhancements:{}}});
    assert.equal((await api('/api/projects/open',{id})).status,202);
    const draft=(await state('review')).draft;
    assert.equal(draft.clips[0].exported,true);
    assert.equal(draft.clips[1].selected,false);
    assert.ok(draft.clips[1].warnings.hook);
    const file=path.join(archive,'cortes',store.read(id).completed[0].name);
    const stamp=(await fs.stat(file)).mtimeMs;
    await api('/api/projects/open',{id});
    const reopened=(await state('review')).draft;
    assert.equal(reopened.clips[0].exported,true);
    const clips=reopened.clips.map(({id,start,end})=>({id,start,end,selected:true}));
    const response=await api('/api/projects/export',{id,clips});
    assert.equal(response.status,200,response.error);
    assert.equal((await state('done')).result.clips.length,2);
    assert.equal((await fs.stat(file)).mtimeMs,stamp);
  });
});
