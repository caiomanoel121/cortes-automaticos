const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const report = require('./report');
const temp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(),'relatorio-')); t.after(() => fs.rmSync(dir,{recursive:true,force:true})); return path.join(dir,'relatorio.json'); };
const job = (id,extra = {}) => ({phase:'review',message:'ok',percent:85,...extra,record:{id,meta:{title:'Iate de ouro',duration:1500},proposals:[{},{}],
  segments:[{start:0,end:2,text:'me escreve em ana@site.com',words:[1]}],diagnostics:{transcribe:120000,ranking:1740000,tokens:12},
  input:{url:'https://ana:abc@youtube.com/watch?v=x1&si=rastro&t=5',count:3,youtubeSessionSource:'browser',ai:{apiKey:'chave'},enhancements:{pythonPath:'C:\\Users\\Ana Lima\\py.exe',hfToken:'segredo'}}}});

test('desligado não guarda nada; ligado guarda e troca o mesmo vídeo',t => {
  const file = temp(t), store = report.store(file);
  store.add(job('a'));
  assert.equal(fs.existsSync(file),false);
  store.turn(true); store.add(job('a',{phase:'error'})); store.add(job('a'));
  assert.equal(store.read().videos.length,1);
  assert.equal(store.read().videos[0].result,'ready');
});
test('guarda só os 20 últimos, para de guardar ao desligar e apaga tudo',t => {
  const file = temp(t), store = report.store(file);
  store.turn(true); for (let i = 0; i < 23; i++) store.add(job('v' + i));
  assert.deepEqual([store.read().videos.length,store.read().videos[0].id],[20,'v3']);
  store.turn(false); store.add(job('novo'));
  assert.equal(store.read().videos.at(-1).id,'v22');
  store.clear(); assert.equal(fs.existsSync(file),false);
  store.turn(true); store.add(job('a')); store.clear();
  assert.deepEqual(store.read(),{on:true,videos:[]});
});
test('arquivo estragado não derruba o app',t => {
  const file = temp(t); fs.writeFileSync(file,'{quebrado');
  assert.deepEqual(report.store(file).read(),{on:false,videos:[]});
});
test('título, link e fala entram; chave, senha, e-mail e nome do Windows não',t => {
  const store = report.store(temp(t)); store.turn(true);
  store.add(job('a',{phase:'error',failure:{phase:'download',message:'falhou --cookies C:/Users/Ana Lima/c.txt Bearer abc.def hf_abcdefghijklmnopqrstu'}}));
  const [saved] = store.read().videos, text = JSON.stringify(saved);
  assert.equal(saved.title,'Iate de ouro');
  assert.equal(saved.link,'https://youtube.com/watch?v=x1&t=5');
  assert.deepEqual(saved.speech,[[0,2,'me escreve em (e-mail)']]);
  assert.equal(saved.diagnostics.tokens,12);
  assert.doesNotMatch(text,/Ana Lima|ana@|abc\.def|hf_abc|segredo|chave|rastro/);
});
test('chaves salvas no app e o usuário em outra pasta também saem',() => {
  const clean = report.scrubber({user:'ana',secrets:['minha-chave-9','']});
  assert.equal(clean('D:\\Ana\\v.mp4 minha-chave-9'),'D:\\(usuário)\\v.mp4 (removido)');
});
test('resumo diz onde falhou e quanto levou',() => {
  assert.equal(report.outcome({failure:{phase:'ranking'},result:'error',totalMs:31 * 60000}),'Falhou ao escolher os cortes, 31 min');
  assert.equal(report.outcome({clips:1,result:'ready',totalMs:30000}),'1 corte pronto, menos de 1 min');
  assert.equal(report.pc({cpu:'AMD Ryzen 3 3200G with Radeon Vega Graphics',ramGB:15.9,gpus:[{name:'NVIDIA GeForce GTX 1650'}]}),'AMD Ryzen 3 3200G, 16 GB, NVIDIA GeForce GTX 1650');
});
test('relato público leva só a parte técnica e cabe no endereço',() => {
  const videos = Array.from({length:3},(_,i) => ({title:'Iate de ouro',link:'https://youtu.be/x' + i,duration:1500,result:'error',totalMs:60000,times:{ranking:60000},
    speech:[[0,1,'fala secreta']],failure:{phase:'ranking',message:'Iate de ouro em C:\\Videos\\Iate.mp4\nhttps://youtu.be/x' + i + ' ' + 'ç'.repeat(900)}}));
  const link = report.githubLink({version:'0.14.0',windows:'Windows 11',hardware:{ramGB:16,gpus:[]},videos}), body = new URL(link).searchParams.get('body');
  assert.ok(link.startsWith(report.REPO + '/issues/new?') && link.length <= 6000);
  assert.match(body,/Falhou ao escolher os cortes/);
  assert.doesNotMatch(body,/Iate|youtu|secreta|C:\\/);
});
test('a ligação com o app carrega antes de quem a usa ao abrir',() => {
  const order = [...fs.readFileSync(path.join(__dirname,'index.html'),'utf8').matchAll(/<script src="\/([\w-]+\.js)"/g)].map(found => found[1]);
  for (const name of ['report-ui.js','diag-ui.js','speech-ask.js','app.js'])
    if (order.includes(name)) assert.ok(order.indexOf('engine-client.js') < order.indexOf(name),name);
});
