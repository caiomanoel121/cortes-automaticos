const assert = require('node:assert/strict');
const {createVideoEncoder} = require('./video-process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {publishClip,rebaseCaptions,resumeChunks,auditCaptions,diagnosticFailure} = require('./workflow-support');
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
