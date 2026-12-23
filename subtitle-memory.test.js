const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {subtitleMemory} = require('./subtitle-memory');

const line = (text, time = '00:00:01,000 --> 00:00:03,000') => '1\n' + time + '\n' + text + '\n';

function openMemory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'cortes-subtitle-memory-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'rules.json');
  return () => subtitleMemory(file);
}

test('aprende uma troca e reaplica após reabrir no mesmo perfil e contexto',t => {
  const open = openMemory(t);
  assert.deepEqual(open().learn('Canal São Paulo',line('Falei com Lia na live.'),line('Falei com Lía na live.')),
    {learned:1,total:1});
  const future = line('Com Lia na live!', '00:00:04,500 --> 00:00:07,000');
  assert.equal(open().apply('CANAL SAO PAULO',future),future.replace('Lia','Lía'));
  assert.equal(open().apply('Outro canal',future),future);
  assert.equal(open().total(),1);
  open().learn('Outro canal',line('Falei com Lia na live.'),line('Falei com Liah na live.'));
  assert.equal(open().total(),2);
  const different = line('Vi Lia hoje e falei com Liliana na live.');
  assert.equal(open().apply('Canal São Paulo',different),different);
});

test('usa o contexto do bloco vizinho e mantém os tempos e a pontuação',t => {
  const open = openMemory(t);
  const source = line('Usei o', '00:00:00,500 --> 00:00:01,000') +
    '\n2\n00:00:01,000 --> 00:00:02,000\nUisper!\n';
  const corrected = source.replace('Uisper','Whisper');
  open().learn('Geral',source,corrected);
  assert.equal(open().apply('Geral',source),corrected);
  const distant = source.replace('00:00:02,000','00:00:05,000')
    .replace('2\n00:00:01,000','2\n00:00:04,000');
  assert.equal(open().apply('Geral',distant),distant);
  assert.equal(open().apply('Geral',corrected),corrected);
});

test('aprendizado automático ignora repetições e mudanças que não viram correções',t => {
  const open = openMemory(t);
  const original = line('Vi o teú na estrada.');
  const edited = line('Vi o teiú na estrada.');
  const options = {automatic:true};
  assert.equal(open().learn('Geral',original,edited,options).learned,1);
  assert.deepEqual(open().learn('Geral',original,edited,options),{learned:0,total:1});
  assert.equal(open().learn('Geral',original,'',options).learned,0);
  assert.equal(open().learn('Geral',original,line('Vi o animal preto na estrada.'),options).learned,1);
  assert.equal(open().learn('Geral',original,line('Agora é hora de buscar um assunto completamente diferente.'),options).learned,0);
});

test('ignora alterações de tempo e revisões extensas',t => {
  const memory = openMemory(t)();
  const source = line('Hoje este assunto apareceu de novo.');
  assert.throws(() => memory.learn('Geral',source,line('Outro texto longo demais para substituir.')));
  assert.throws(() => memory.learn('Geral',source,line('Hoje este tema apareceu de novo.','00:00:02,000 --> 00:00:03,000')));
  assert.equal(memory.apply('Geral',source),source);
});
