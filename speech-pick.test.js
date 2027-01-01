const test = require('node:test'), assert = require('node:assert/strict');
const {pick,sentences,headline} = require('./speech-pick');
function talk(lines,{gap = .15} = {}) {
  let t = 1; const at = {};
  const segments = lines.map(text => { const start = t, end = start + Math.max(.8,text.length / 13); t = end + gap; at[text] = {start,end}; return {start,end,text}; });
  return {segments,at,total:t};
}
const story = ['Eu quase perdi o casamento da minha irmã por causa de um pastel.','Ele estava estragado e eu passei a noite inteira no hospital.','O médico falou que eu não ia sair de lá antes de segunda.',
  'Eu arranquei o soro, peguei um táxi e fui de avental mesmo.','No fim, entrei na igreja junto com a noiva e todo mundo aplaudiu!'];
const chat = ['Bom dia pra quem está chegando agora na live.','Deixa o like aí e se inscreve no canal.','O microfone está bom assim ou está baixo?','Já volto, vou pegar uma água rapidinho.'];

test('acha a história inteira no meio da conversa e pula avisos',() => {
  const {segments,at,total} = talk([...chat,...story,...chat]);
  const [best] = pick(segments,{min:15,max:45,limit:1,videoEnd:total});
  assert.equal(best.start,at[story[0]].start);
  assert.equal(best.end,at[story.at(-1)].end);
  assert.match(best.text,/pastel.*aplaudiu/s);
});
test('respeita duração, faixas livres e não repete trecho',() => {
  const {segments,total} = talk(Array.from({length:40},(_,i) => { const name = k => String.fromCharCode(97 + i % 26,97 + k,98 + (i * 7 + k) % 24,101,97 + (i * 3) % 26); return 'Eu achei ' + name(1) + ' e ' + name(2) + ' perto de ' + name(3) + ' com ' + name(4) + ' e ' + name(5) + '.'; }));
  const clips = pick(segments,{min:15,max:30,limit:9,videoEnd:total,ranges:[{start:40,end:200}]});
  assert.ok(clips.length > 1);
  for (const clip of clips) {
    assert.ok(clip.start >= 40 && clip.end <= 200.01 && clip.end - clip.start >= 15 && clip.end - clip.start <= 30.01);
    assert.ok(!clips.some(other => other !== clip && clip.end > other.start && clip.start < other.end));
  }
});
test('o pedido da pessoa pesa na escolha',() => {
  const other = ['Eu comprei uma moto velha e ela pegou fogo no primeiro dia.','Eu joguei areia, água e até refrigerante naquele motor.','O vizinho apareceu com um extintor de mil novecentos e oitenta.','Funcionou, e hoje a moto roda melhor do que antes!'];
  const {segments,total} = talk([...story,...chat,...other]);
  assert.match(pick(segments,{min:12,max:45,limit:1,videoEnd:total,request:'quero o pastel e o hospital'})[0].text,/pastel/);
  assert.match(pick(segments,{min:12,max:45,limit:1,videoEnd:total,request:'a moto pegando fogo no motor'})[0].text,/moto/);
});
test('fala sem pontuação e vídeo muito longo continuam rápidos',() => {
  const {segments,total} = talk(Array.from({length:9000},(_,i) => 'então a gente foi andando pela rua número ' + i));
  const started = performance.now(), clips = pick(segments,{min:600,max:1800,limit:12,videoEnd:total});
  assert.ok(clips.length && performance.now() - started < 4000);
  assert.ok(sentences(segments).every(item => item.end - item.start < 25));
});
test('a mesma história repetida vira um corte só',() => {
  const {segments,total} = talk([...story,...chat,...story,...chat]);
  assert.equal(pick(segments,{min:15,max:45,limit:4,videoEnd:total}).filter(clip => /pastel/.test(clip.text)).length,1);
});
test('duração exata dos vídeos longos',() => {
  const {segments,total} = talk(Array.from({length:120},() => story).flat());
  for (const clip of pick(segments,{max:600,exact:true,limit:3,videoEnd:total})) { assert.equal(Math.round(clip.end - clip.start),600); assert.ok(clip.end <= total); }
});
test('sem pontuação, usa a maiúscula e o tempo de cada palavra para achar as frases',() => {
  const text = 'beleza então vamos lá Eu quase perdi o casamento da minha irmã Ele estava lá e eu passei a noite no hospital O médico falou que eu não ia sair Eu arranquei o soro e fui de avental mesmo No fim entrei na igreja junto com a noiva Mas vamos seguir aqui';
  const words = text.split(' ').map((word,i) => ({start:i * .45,end:i * .45 + .44,text:word}));
  const segments = [{start:0,end:12,text:words.slice(0,27).map(w => w.text).join(' ')},{start:12.1,end:words.at(-1).end,text:words.slice(27).map(w => w.text).join(' ')}];
  const [clip] = pick(segments,{words,min:12,max:30,limit:1,videoEnd:words.at(-1).end});
  assert.ok(clip.text.startsWith('Eu quase') && clip.text.endsWith('a noiva'),clip.text);
  assert.equal(clip.start,words.find(w => w.text === 'Eu').start);
  assert.equal(clip.headline,'Eu quase perdi o casamento da minha irmã');
});
test('título é uma fala do corte, sem contar o final',() => {
  assert.equal(headline(story.join(' ')),'Eu quase perdi o casamento da minha irmã por causa de um pastel');
  assert.equal(headline(chat.slice(0,2).join(' ')),'');
  assert.equal(headline(''),'');
});
test('sem fala não inventa corte',() => assert.deepEqual(pick([],{min:15,max:45}),[]));

test('com duração desejada, o corte não encolhe e os espaços livres viram candidatos',() => {
  const name = (i,k) => String.fromCharCode(97 + i % 26,97 + k,98 + (i * 7 + k) % 24,101,97 + (i * 3) % 26);
  const {segments,total} = talk(Array.from({length:60},(_,i) => 'Eu achei ' + name(i,1) + ' e ' + name(i,2) + ' perto de ' + name(i,3) + ' com ' + name(i,4) + ' e ' + name(i,5) + '.'));
  const size = clips => clips.map(clip => clip.end - clip.start).sort((a,b) => a - b)[Math.floor(clips.length / 2)];
  const options = {min:15,max:180,limit:20,videoEnd:total}, clips = pick(segments,{...options,ideal:50});
  assert.ok(size(clips) >= 35,String(size(clips)));
  const order = clips.slice().sort((a,b) => a.start - b.start);
  assert.ok(order.every((clip,i) => !i || clip.start >= order[i - 1].end));
  assert.ok(clips.reduce((sum,clip) => sum + clip.end - clip.start,0) > total * .6);
});
test('história completa e curta continua inteira, mas vai para trás na fila de quem quer cortes maiores',() => {
  const {segments,total} = talk([...chat,...story,...chat,...chat]);
  const first = options => pick(segments,{min:15,max:180,limit:1,videoEnd:total,...options})[0], plain = first({}), wanted = first({ideal:50});
  assert.equal(wanted.text,plain.text);
  assert.ok(wanted.score < plain.score,wanted.score + ' ' + plain.score);
});
