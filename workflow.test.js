const assert = require('node:assert/strict');
const {createVideoEncoder} = require('./video-process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {exportProblem,fileStamp,ownsFile,exportName,freeName,captionFile,readableCaption,publishClip,rebaseCaptions,resumeChunks,auditCaptions,diagnosticFailure} = require('./workflow-support');
const {projectQueue} = require('./project-queue');
const {transcribeDeepgramChunk} = require('./deepgram-captions');
const {toAss} = require('./subtitle-highlight');

test('realça no ASS a palavra cujo tempo veio do WhisperX',() => {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nNão deixa passar\n';
  const words = [{start:1,end:1.25,text:'não'},{start:1.25,end:1.82,text:'deixa'},{start:1.82,end:2,text:'passar'}];
  const ass = toAss(srt,words,{horizontal:false,captionY:.42});
  assert.match(ass,/PlayResY: 1920/);
  assert.match(ass,/\\pos\(540,806\)/);
  assert.match(ass,/0:00:01\.25,0:00:01\.82,.+NÃO \{\\c&H009F55FF&\}DEIXA/);
  assert.match(ass,/0:00:01\.82,0:00:02\.00,.+DEIXA \{\\c&H009F55FF&\}PASSAR/);
});

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'cortes-workflow-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  return file => path.join(dir,file);
}

test('publica o MP4 e o SRT juntos e rejeita destino bloqueado',t => {
  const file = scratch(t);
  const srt=file('temp.srt'),mp4=file('temp.mp4'),out=file('clip.mp4'),text=file('clip.srt');
  fs.writeFileSync(srt,'corrigida');
  fs.writeFileSync(mp4,'video');
  fs.mkdirSync(out);
  assert.throws(()=>publishClip(srt,mp4,text,out),/bloqueada/);
  assert.equal(fs.existsSync(text),false);
  fs.rmdirSync(out);
  publishClip(srt,mp4,text,out);
  assert.equal(fs.readFileSync(text,'utf8'),'corrigida');
  assert.equal(fs.readFileSync(out,'utf8'),'video');
});

test('reaproveita a revisão mais recente depois de ampliar um corte com pausas removidas',() => {
  const latest = '1\n00:00:02,000 --> 00:00:03,000\nCorreção final\n';
  const cues = [{start:4,end:5,text:'Introdução'},{start:9,end:10,text:'Recuperada da pausa'},{start:13,end:14,text:'Antiga'}];
  const shifted = rebaseCaptions(latest,{start:6,end:15},{start:4,end:15},
    [{start:0,end:2,outputStart:0},{start:7,end:9,outputStart:2}],cues);
  assert.deepEqual(shifted,[{start:0,end:1,text:'Introdução'},{start:5,end:6,text:'Recuperada da pausa'},{start:9,end:10,text:'Correção final'}]);
});

test('retoma os blocos gravados e invalida o cache se a fonte mudar',t => {
  const file = scratch(t)('partial.json');
  const first = resumeChunks(file,'origem-a');
  first.save(0,{segments:[{start:0,end:1,text:'Primeiro'}],words:[]});
  assert.equal(resumeChunks(file,'origem-a').get(0).segments[0].text,'Primeiro');
  assert.equal(resumeChunks(file,'origem-b').get(0),undefined);
});

test('checa a leitura das legendas e omite os dados da mensagem original no diagnóstico',() => {
  const alerts = auditCaptions([{start:0,end:1,text:'Esta frase longa de legenda vai aparecer depressa demais na tela.'}]);
  assert.match(alerts[0].reason,/linha longa, leitura rápida/);
  assert.equal(auditCaptions([{start:1,end:2,text:'Olá.'}],[{start:1,end:5}]).at(-1).reason,'trecho com fala sem legenda');
  const failure = diagnosticFailure(new Error('HTTP Error 403 em https://privado.example?token=SEGREDO'),'download');
  assert.equal(failure.http,'403');
  assert.doesNotMatch(JSON.stringify(failure),/SEGREDO|privado/);
});

test('a fila retém itens e recupera um projeto interrompido',t => {
  const file = scratch(t)('queue.json');
  const queue = projectQueue(file,()=>null);
  queue.add([{title:'Vídeo',request:{source:'file'},localVideo:'amostra'}]);
  const id = queue.next.id;
  queue.set(id,{state:'running',projectId:'p1'});
  queue.running = true;
  const resumed = projectQueue(file,p=>p === 'p1' ? {proposals:[]} : null);
  assert.equal(resumed.snapshot().items[0].state,'ready');
  assert.equal(resumed.running,false);
});

test('Deepgram usa apenas FLAC em português brasileiro e devolve palavras temporizadas',async t => {
  const original = globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch = async (url,options) => {
    assert.match(url,/api\.deepgram\.com\/v1\/listen\?model=nova-3&language=pt-BR/);
    assert.equal(options.headers.Authorization,'Token fixture');
    assert.equal(options.body.toString(),'fLaC');
    assert.equal(options.redirect,'error');
    return Response.json({results:{channels:[{alternatives:[{words:[{start:0.1,end:0.5,word:'olá',punctuated_word:'Olá!'}]}]}]}});
  };
  const result = await transcribeDeepgramChunk(Buffer.from('fLaC'),{key:'fixture',signal:new AbortController().signal});
  assert.deepEqual(result.words,[{start:0.1,end:0.5,text:'Olá!'}]);
});


test('a exportação detecta codificadores por capacidade e recorre à CPU em caso de falha', async () => {
  for (const [codec,label] of [
    ['h264_amf','GPU AMD AMF'],
    ['h264_nvenc','GPU NVIDIA NVENC'],
    ['h264_qsv','GPU Intel Quick Sync'],
    ['h264_mf','GPU Windows Media Foundation'],
    ['libx264','CPU · H.264']
  ]) {
    const calls = [];
    const names = [];
    const options = {fast:true,threads:6,signal:new AbortController().signal,onEncoder:name => names.push(name)};
    const encode = createVideoEncoder();
    const run = async args => {
      const encoder = args[args.indexOf('-c:v')+1];
      calls.push({encoder,probe:args[0] === '-nostdin'});
      if (encoder !== codec && encoder !== 'libx264') throw new Error('Codificador indisponível');
    };
    await encode(run,['-i','entrada.mp4'],['saida.mp4'],options);
    assert.deepEqual(names,[label]);
    assert.deepEqual(calls.at(-1),{encoder:codec,probe:false});
    const fallback = async args => {
      const encoder = args[args.indexOf('-c:v')+1];
      assert.equal(args[0],'-i');
      if (encoder !== 'libx264') throw new Error('A GPU ficou indisponível');
      assert.equal(args[args.indexOf('-threads')+1],'6');
    };
    await encode(fallback,['-i','entrada.mp4'],['saida.mp4'],options);
    assert.equal(names.at(-1),'CPU · H.264');
  }
});

test('o arquivo exportado leva o título como a pessoa escreveu',t => {
  assert.equal(exportName('Cara, como é que você pode ganhar dinheiro com a solidão?'),'Cara, como é que você pode ganhar dinheiro com a solidão');
  assert.equal(exportName('Raiam: "tudo" <sozinho> às 12:30 | parte 1/2...'),'Raiam - tudo sozinho às 12-30 parte 1-2');
  assert.equal(exportName('100% real #1 😀'),'100% real #1 😀');
  assert.equal(exportName('con'),'con_');
  assert.equal(exportName(' ?? '),'Corte');
  assert.ok([...exportName('ã'.repeat(300))].length <= 100);
  const file = scratch(t), folder = file('');
  assert.equal(freeName(folder,'Meu título'),'Meu título');
  fs.writeFileSync(file('Meu título.mp4'),'a');
  fs.writeFileSync(file('Meu título (2).jpg'),'b');
  assert.equal(freeName(folder,'Meu título'),'Meu título (3)');
  assert.equal(freeName(folder,'Outro',new Set(['outro'])),'Outro (2)');
});

test('a legenda fica numa pasta escondida e a de versões antigas continua valendo',t => {
  const file = scratch(t), mp4 = file('Corte.mp4');
  assert.equal(captionFile(mp4),file(path.join('.legendas','Corte.srt')));
  fs.writeFileSync(file('Corte.srt'),'antiga');
  assert.equal(readableCaption(mp4),file('Corte.srt'));
  fs.writeFileSync(file('t.srt'),'nova'); fs.writeFileSync(file('t.mp4'),'v');
  publishClip(file('t.srt'),file('t.mp4'),captionFile(mp4),mp4);
  assert.equal(fs.readFileSync(readableCaption(mp4),'utf8'),'nova');
});

test('uma exportação nova limpa o aviso de cancelamento anterior',() => {
  const ui = fs.readFileSync(path.join(__dirname,'picker-ui.js'),'utf8');
  const body = ui.slice(ui.indexOf('function progress(job)'),ui.indexOf('window.cortesPicker ='));
  assert.match(body,/#picker-hint'\)\.textContent = ''/);
});

test('a escolha dos cortes tem um + que procura outro corte sem sair da tela',() => {
  const ui = fs.readFileSync(path.join(__dirname,'picker-ui.js'),'utf8'), review = fs.readFileSync(path.join(__dirname,'project-review.js'),'utf8');
  assert.match(ui,/!result && draftProject\.canGenerateMore[\s\S]{0,200}'Gerar outro corte'/);
  assert.match(ui,/submitDraft\('add-cut','one'\)/);
  const progress = ui.slice(ui.indexOf('function progress(job)'),ui.indexOf('window.cortesPicker ='));
  assert.match(progress,/job\.phase === 'adding-cut'/);
  assert.match(review,/variant === 'one' \? 1 :/);
  assert.match(review,/getAttribute\('src'\) !== src \|\| draftVideoStale/,'A prévia recarrega depois de uma busca ou exportação.');
  assert.match(review,/draftVideoStale = true/);
});

test('só reconhece como seu o arquivo que o próprio projeto gravou',t => {
  const file = scratch(t), mp4 = file('Foo.mp4');
  assert.equal(fileStamp(mp4),undefined);
  fs.writeFileSync(mp4,'do projeto A');
  const stamp = fileStamp(mp4);
  assert.equal(ownsFile(mp4,stamp,() => true),true);
  fs.rmSync(mp4); fs.writeFileSync(mp4,'agora é do projeto B');
  assert.equal(ownsFile(mp4,stamp,() => false),false);
  assert.equal(ownsFile(mp4,undefined,() => true),false,'Sem marca e citado por outro projeto: não mexe.');
  assert.equal(ownsFile(mp4,undefined,() => false),true);
});

test('falha ao exportar diz o motivo que a pessoa pode resolver',() => {
  assert.match(exportProblem(Object.assign(Error('ENOSPC: no space left on device'),{code:'ENOSPC'})),/espaço no disco/);
  assert.match(exportProblem(Error('av_interleaved_write_frame(): No space left on device')),/espaço no disco/);
  assert.match(exportProblem(Object.assign(Error('EPERM: operation not permitted, rename'),{code:'EPERM'})),/Feche o vídeo/);
  assert.match(exportProblem(Error('qualquer coisa')),/Tente de novo/);
  for (const text of ['ENOSPC','EPERM C:\\Users\\Fulano','x']) assert.doesNotMatch(exportProblem(Error(text)),/Fulano|ENOSPC|EPERM/);
});

test('avisos da escolha não passam para outro corte nem para outro projeto',() => {
  const ui = fs.readFileSync(path.join(__dirname,'picker-ui.js'),'utf8');
  const part = (from,to) => ui.slice(ui.indexOf(from),ui.indexOf(to,ui.indexOf(from)));
  assert.match(part('  function go(index)','  }\n'),/clearNotices\(\)/);
  assert.match(part('  function hide()','  }\n'),/clearNotices\(\)/);
  assert.match(part('  function clearNotices()','  }\n'),/picker-hint[\s\S]*clearTimeout\(undoTimer\)[\s\S]*undo = null[\s\S]*picker-undo/);
});

test('com a janela coberta o andamento continua sendo consultado, só que mais devagar',async () => {
  const app = fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
  const start = app.indexOf('async function pollJobStatus()'), code = app.slice(start,app.indexOf('\n}',start)+2);
  const waits = [], jobs = [];
  const context = {pollGeneration:0,jobPollActive:true,pollFailures:0,poller:null,document:{hidden:true},window:{},
    api:async () => ({job:{phase:'export'}}),renderJob:job => jobs.push(job),setTimeout:(fn,ms) => waits.push(ms)};
  await require('node:vm').runInNewContext(code+';pollJobStatus()',context);
  assert.equal(jobs.length,1);
  assert.deepEqual(waits,[6000]);
});

test('os campos do serviço online ficam um embaixo do outro',() => {
  const css = fs.readFileSync(path.join(__dirname,'bold.css'),'utf8');
  const contents = css.split('\n').find(line => line.includes('display:contents') && line.includes('#local-ai-settings'));
  assert.doesNotMatch(contents,/#api-ai-settings/);
});

test('o arquivo sai com o título que estava na tela, mesmo sendo sugestão do app',() => {
  const server = fs.readFileSync(path.join(__dirname,'server.js'),'utf8');
  const start = server.indexOf('function exportTitle('), code = server.slice(start,server.indexOf('\n}',start)+2);
  const title = require('node:vm').runInNewContext('('+code+')',{reviewTitle:() => 'Trecho da live'});
  assert.equal(title({title:'Segundo corte',grounding:'neutral'},null,[],true),'Segundo corte');
  assert.equal(title({title:'Segundo corte',grounding:'neutral'},null,[],false),'Trecho da live');
  assert.equal(title({grounding:'neutral'},null,[],true),'Trecho da live');
});

test('enquanto exporta, o texto do corte não aceita mudança que se perderia',() => {
  const ui = fs.readFileSync(path.join(__dirname,'picker-ui.js'),'utf8');
  assert.match(ui.slice(ui.indexOf('function paintActions'),ui.indexOf('if (ready)',ui.indexOf('function paintActions'))),/titleBox\.readOnly = textBox\.readOnly = Boolean\(busy && !busy\.adding\)/);
});

test('quando o leitor de hardware falha, o app ainda acha a placa pelo Windows',() => {
  const {cards,fallback} = require('./diagnostics.cjs');
  const found = cards(JSON.stringify([{name:'AMD Radeon RX 5700 XT',id:'pci\\\\ven_1002&dev_731f',bytes:8573157376},{name:'Parsec Virtual Display',id:'root\\\\parsec',bytes:null}]));
  assert.deepEqual(found.map(gpu => [gpu.name,gpu.vendor,Math.round(gpu.vramGB)]),[['AMD Radeon RX 5700 XT','AMD',8]]);
  assert.equal(cards(JSON.stringify({name:'NVIDIA GeForce GTX 1650',id:'PCI\\\\VEN_10DE&DEV_1F82',bytes:4294967296}))[0].vendor,'NVIDIA');
  assert.deepEqual(cards('lixo'),[]);
  const hw = fallback(undefined,found);
  assert.equal(hw.partial,true);
  assert.equal(require('./speech-choice').plan(null,hw).ask,false);
});

test('sem conseguir ler o PC, o app não afirma que falta placa de vídeo',() => {
  const {plan} = require('./speech-choice');
  assert.doesNotMatch(plan(null,{gpus:[],partial:true}).hardware,/sem placa/);
  assert.match(plan(null,{gpus:[]}).hardware,/sem placa de vídeo/);
});

test('a IA ligando em segundo plano não impede abrir, apagar nem mudar o texto de um projeto',() => {
  const server = fs.readFileSync(path.join(__dirname,'server.js'),'utf8');
  const start = server.indexOf('async function handleProjects('), body = server.slice(start,server.indexOf('\n}',start));
  assert.doesNotMatch(body,/server\.isBusy\(\)/);
});
