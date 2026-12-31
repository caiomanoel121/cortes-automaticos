const test = require('node:test');
const assert = require('node:assert/strict');
const {hookTimes,frameScore} = require('./studio-cover');

test('usa o tempo absoluto do gancho e respeita cortes curtos', () => {
  for (const end of [80.5,110]) {
    const times = hookTimes(80,end);
    assert.equal(new Set(times).size,6);
    assert.ok(times.every(t => t >= 80 && t < Math.min(end,84)));
  }
});

test('prefere detalhes visíveis a quadros pretos, brancos ou planos', () => {
  const score = (...values) => frameScore(values.flatMap(x => [x,x,x,255]),2);
  for (const gray of [0,128,255]) {
    assert.ok(score(70,140,150,60) > score(gray,gray,gray,gray));
  }
});

const {normalize,layout} = require('./studio-cover');
test('capa antiga continua abrindo e valores estranhos voltam ao padrão', () => {
  const old = normalize({text:'Oi',size:'110',color:'#ffde63',effect:'pop',format:'vertical',focus:'40',position:'75'});
  assert.deepEqual([old.size,old.focus,old.position,old.zoom,old.look],[110,40,75,1,'outline']);
  assert.deepEqual([normalize({format:'x',zoom:'a',color:'red'}).format,normalize({zoom:9}).zoom,normalize(null).text],['vertical',3,'']);
});
test('texto comprido encolhe até caber em quatro linhas', () => {
  const measure = (line,font) => line.length*font*.7, text = 'O técnico disse que eu nunca ia bater um pênalti de novo';
  const {lines,font} = layout(text,158,950,measure);
  assert.ok(lines.length <= 4 && font < 158);
  assert.ok(lines.every(line => measure(line,font) <= 950));
  assert.equal(lines.join(' '),text);
  assert.equal(layout('Oi',158,950,measure).font,158);
});
test('capa escolhida é guardada, trocada e recusada quando não é imagem', () => {
  const fs = require('node:fs'),path = require('node:path'),{saveCover,coverFile} = require('./pilot');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'capa-')), key = {id:'a',clipId:0};
  try {
    const image = Buffer.concat([Buffer.from([0xff,0xd8]),Buffer.alloc(200)]);
    saveCover(root,key,'data:image/jpeg;base64,'+image.toString('base64'));
    assert.deepEqual(fs.readFileSync(coverFile(root,key)),image);
    assert.notEqual(coverFile(root,key),coverFile(root,{id:'a',clipId:1}));
    for (const bad of [null,'texto','data:image/jpeg;base64,'+Buffer.alloc(200).toString('base64')]) assert.throws(() => saveCover(root,key,bad));
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
