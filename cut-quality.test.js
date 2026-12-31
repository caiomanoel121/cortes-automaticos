'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fixed}=require('./clip-checks'),{spoken,modelText,tags,networks}=require('./clip-text'),{groundClip}=require('./video-analysis');
const say=(rows,gap=.1)=>{let t=0;return rows.map(([seconds,text])=>{const s={start:+t.toFixed(2),end:+(t+seconds).toFixed(2),text};t+=seconds+gap;return s})};

test('o corte não volta para a conversa anterior só para completar a duração',()=>{
  const s=say([[6,'Cada caso é um caso.'],[5,'Vou trocar o cabo.'],[6,'Eu perdi o voo por três minutos.'],[9,'A moça me colocou no voo da noite.'],[7,'Casei com quem sentou do meu lado.'],[5,'Bom, voltando ao assunto.']]);
  const r=fixed({start:s[2].start,end:s[4].end},45,60,s);
  assert.deepEqual([r.start,r.end],[s[2].start,s[4].end]);
});
test('começo e fim no meio da frase vão para a frase inteira',()=>{
  const s=say([[5,'Isso é outro assunto.'],[4,'Ela me ouviu quieta e'],[4,'me colocou no voo da noite.'],[9,'A gente conversou a viagem toda.'],[4,'A gente casou em março, e'],[4,'a moça foi convidada.'],[5,'Outro assunto.']]);
  const r=fixed({start:s[2].start,end:s[4].end},45,60,s);
  assert.deepEqual([r.start,r.end],[s[1].start,s[5].end]);
});
test('trecho longo demais perde frases do começo e guarda o desfecho',()=>{
  const s=say([[10,'Um.'],[10,'Dois.'],[10,'Três.'],[10,'Quatro.'],[10,'Fim.']]);
  const r=fixed({start:0,end:s[4].end},30,70,s);
  assert.equal(r.end,s[4].end);assert.equal(r.start,s[2].start);
});
test('só o desfecho escolhido ganha o contexto que veio antes',()=>{
  const s=say([[8,'Se eu perder, o time cai.'],[8,'O primeiro nem me viu.'],[8,'Sobrou um e eu tenho uma bala.'],[5,'Acertei, ganhamos a final!']]);
  const r=fixed({start:s[3].start,end:s[3].end},30,40,s);
  assert.equal(r.end,s[3].end);assert.ok(r.end-r.start>=15);assert.ok(s.some(x=>x.start===r.start));
});
test('transcrição sem pontuação respeita o limite e as bordas das falas',()=>{
  const s=say(Array.from({length:30},(_,i)=>[4,'fala '+i]),0),r=fixed({start:20,end:60},45,120,s);
  assert.ok(r.end-r.start<=54);assert.ok(s.some(x=>x.start===r.start)&&s.some(x=>x.end===r.end));
});

const fala='Três noites seguidas alguém bateu na minha porta às três da manhã. Eu quase fui preso em outro país. A gente não tem cachorro, e meu filho estava dormindo. Você já pensou em desistir?';
test('título vem de uma fala real, inteira ou encurtada',()=>{
  for(const ok of ['Três noites seguidas alguém bateu na minha porta','Alguém bateu na minha porta às três da manhã','alguem bateu na porta às três da manhã!','A gente não tem cachorro','Você já pensou em desistir?'])assert.equal(spoken(ok,fala),true,ok);
});
test('título com palavra trocada, sentido virado ou frases coladas é recusado',()=>{
  for(const bad of ['Um ladrão bateu na minha porta','Alguém bateu na minha porta às cinco da manhã','Eu fui preso em outro país','Fui preso em outro país','A gente tem cachorro','Alguém bateu na minha porta em outro país','manhã da três às porta','Eu quase','','Três noites seguidas alguém bateu na'])assert.equal(spoken(bad,fala),false,bad);
});
test('texto do modelo é limpo e nunca cortado no meio da palavra',()=>{
  assert.equal(modelText('  "Alguém bateu na porta"  ',72),'Alguém bateu na porta');
  assert.equal(modelText('uma palavra '.repeat(20),72),'');
  assert.equal(modelText('Eu ganhava pouco... e comprei',72),'Eu ganhava pouco… e comprei');
  assert.equal(modelText(null,72),'');
  assert.deepEqual(tags(['#Medo da Noite','susto','susto','<b>','a',5,'vizinho','extra']),['#medodanoite','#susto','#vizinho']);
});
test('o corte usa título e descrição da IA e volta à fala quando os limites mudam',()=>{
  const segments=say([[6,'Três noites seguidas alguém bateu na minha porta.'],[6,'A batida vinha de dentro do meu armário.'],[6,'Era o cano do vizinho batendo na parede.'],[6,'Mudando de assunto, eu gosto de café.']]);
  const clip={start:0,end:segments[2].end,title:'Alguém bateu na minha porta',description:'A batida vinha de dentro do meu armário.'};
  const good=groundClip(clip,segments);
  assert.equal(good.title,clip.title);assert.equal(good.description,clip.description);assert.equal(good.grounding,'checked');
  const moved=groundClip({...clip,start:segments[3].start,end:segments[3].end},segments);
  assert.equal(moved.grounding,'neutral');assert.doesNotMatch(moved.description,/armário/);
});
test('cada rede recebe o texto no formato dela',()=>{
  const n=networks({title:'Quem bateu na porta?',description:'Era o cano.',tags:['#medo','#susto']});
  assert.deepEqual(n.youtube,{title:'Quem bateu na porta?',description:'Era o cano.\n\n#medo #susto #Shorts'});
  assert.equal(n.tiktok.description,'Quem bateu na porta? Era o cano. #medo #susto');
  assert.equal(n.instagram.description,'Quem bateu na porta?\n\nEra o cano.\n\n#medo #susto');
  assert.ok(networks({title:'x'.repeat(200),description:'',tags:[]}).youtube.title.length<=100);
});
test('cena sem fala no começo ou no fim continua no corte',()=>{
  const s=[{start:12,end:16,text:'Olha a jogada.'},{start:17,end:22,text:'Ganhamos a partida!'}],r=fixed({start:4,end:27},30,60,s);
  assert.deepEqual([r.start,r.end],[4,27]);
});
test('títulos editados pela pessoa viram exemplo de estilo, no máximo três',()=>{
  const {titleStyle}=require('./cut-feedback');
  const examples=[1,2,3,4].map(i=>({entry:{id:'a'+i,title:'Meu título '+i}}));
  assert.equal(titleStyle(examples).match(/Meu título \d/g).length,3);
  assert.equal(titleStyle([{entry:{id:'b'}}]),'');assert.equal(titleStyle(null),'');
});
test('momento fraco só fica quando não há outro melhor',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('./server'),'utf8');
  const pick=require('node:vm').runInNewContext(source.slice(source.indexOf('async function selectRankedClips('),source.indexOf('function reviewContext('))+'\nselectRankedClips',{replayScore(){}});
  const clips=scores=>scores.map((score,i)=>({start:i*50,end:i*50+40,score})),run=s=>pick(clips(s),3,[],5,{},null);
  assert.equal(String((await run([90,40,70])).map(c=>c.score)),'90,70');
  assert.equal((await run([40,30])).length,2);
});
test('revisão lê cada corte sozinho, troca o fraco pelo reserva e guarda o texto',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('./server'),'utf8');
  const make=requestRankingItems=>require('node:vm').runInNewContext(source.slice(source.indexOf('const clipReviewFormat'),source.indexOf('async function analyzeProject('))+'\nreviewClips',{
    requestRankingItems,checks:require('./clip-checks'),titleGuidance:'',titleStyle:()=>'',modelText,clipTags:tags,console:{warn(){}},timeline:require('./timeline-index')});
  const segments=say([[20,'Um cliente quis devolver um tênis sujo.'],[20,'Tem dia bom e tem dia ruim.'],[20,'Eu apaguei o banco de dados da empresa.']]);
  const clips=segments.map((s,id)=>({start:s.start,end:s.end,score:[70,95,80][id]})),signal=new AbortController().signal,asked=[];
  const reply=[{id:0,broken:false,empty:false,title:'O tênis sujo',description:'d',tags:['loja']},{id:1,broken:true,empty:true,title:'x'},{id:2,broken:false,empty:false,title:'Apaguei o banco',description:'e',tags:[]}];
  const review=make(async(ai,messages)=>{asked.push(messages[1].content);return reply});
  const done=await review(clips,2,segments,{},signal);
  assert.equal(done.map(c=>c.title).join('|'),'O tênis sujo|Apaguei o banco');assert.equal(done[0].tags[0],'#loja');
  assert.ok(asked[0].includes('banco de dados'));
  assert.equal((await make(async()=>reply.map(r=>({...r,broken:true})))(clips,2,segments,{},signal)).length,2,'sem nenhum bom, entrega os melhores');
  assert.equal((await make(async()=>reply.map(r=>({...r,empty:false,broken:true})))(clips,2,segments,{},signal)).map(c=>c.score).join(),'95','nota alta vale mais que um palpite de história interrompida');
  assert.equal((await make(async()=>{throw Error('fora do ar')})(clips,2,segments,{},signal)).map(c=>c.score).join(),'95,80');
  await assert.rejects(make(async()=>{throw Error('x')})(clips,2,segments,{},AbortSignal.abort(new Error('cancelado'))),/cancelado/);
});
test('a mesma análise não encolhe o contexto e a revisão usa o próprio formato',async()=>{
  const source=require('node:fs').readFileSync(require.resolve('./server'),'utf8'),sent=[];
  const ask=require('node:vm').runInNewContext(source.slice(source.indexOf('function rankingFormat('),source.indexOf('async function prepareSemanticScores('))+'\nrequestClipRanking',{
    AbortSignal,OLLAMA_URL:'local',rankingContext:require('./performance-plan').rankingContext,processingPreferences:()=>({}),ollamaPerformanceOptions:()=>({num_ctx:8192}),
    localAi:{post:async(_,b)=>{sent.push(JSON.parse(JSON.stringify(b)));return {ok:true,json:async()=>({message:{content:'{}'}})}}}});
  const ai={provider:'ollama',model:'m',plannedContext:8192,diagnostics:{}},signal=new AbortController().signal;
  await ask(ai,[{role:'system',content:'a'.repeat(9000)}],signal,100,600);
  await ask({...ai,format:{type:'object',mine:1}},[{role:'system',content:'curto'}],signal,100,100);
  assert.ok(sent[0].options.num_ctx>2048);assert.equal(sent[1].options.num_ctx,sent[0].options.num_ctx);
  assert.equal(sent[1].format.mine,1);
  // Uma justificativa sem fim cortava a resposta e o vídeo ficava sem cortes.
  await ask(ai,[{role:'system',content:'{"clips":[{"first":1,"last":5}'}],signal,100,100);
  const item=sent[2].format.properties.clips.items;assert.equal(item.properties.reason.maxLength,200);assert.equal(item.required.slice(0,2).join(),'first,last');
  assert.equal(sent[0].format,'json');
});
test('sem título da IA, vale a fala que abre o corte, sem aspas',()=>{
  const {openingTitle}=require('./video-analysis');
  const segments=say([[6,'Eu perdi o voo por três minutos.'],[6,'A moça me colocou no voo da noite.'],[6,'A gente casou em março.']]);
  assert.equal(openingTitle({start:0,end:18.2},segments),'Eu perdi o voo por três minutos');
  assert.equal(openingTitle({start:0,end:18.2},say([[6,'Olha.'],[6,'Você já pensou em desistir?']])),'Você já pensou em desistir?');
  assert.equal(openingTitle({start:0,end:9},[]),'');
});
test('a revisão tira a conversa que sobra, com uma fala de folga',()=>{
  const {trimmed}=require('./clip-checks');
  const lines=say(Array.from({length:10},(_,i)=>[6,'Fala número '+i+'.']));
  const clip={start:0,end:lines[9].end},whole=[0,lines[9].end],cut=(first,last)=>{const r=trimmed(clip,lines,first,last);return [r.start,r.end]};
  assert.deepEqual(cut(5,7),[lines[4].start,lines[8].end]);
  assert.deepEqual(cut(3,7),[0,lines[8].end],'introdução curta fica');
  assert.deepEqual(cut(9,9),whole,'curto demais fica como estava');
  for(const bad of [[-1,2],[3,1],[0,10],['1',3],[undefined,3]])assert.deepEqual(cut(...bad),whole);
});
test('avisa quando há menos momentos bons do que o pedido',()=>{
  const {countNotice}=require('./clip-checks');
  assert.equal(countNotice(6,10),'Encontramos 6 momentos bons dos 10 pedidos. Os mais fracos ficaram de fora.');
  assert.equal(countNotice(1,3),'Encontramos 1 momento bom dos 3 pedidos. Os mais fracos ficaram de fora.');
  for(const args of [[3,3],[2,'max'],[0,3],[4,3]])assert.equal(countNotice(...args),'');
});

test('fala sem pausa nem ponto final ainda vira corte, dentro da duração',()=>{
  const {fitLines}=require('./clip-checks');
  const lines=Array.from({length:18},(_,i)=>({start:i*11,end:i*11+11,text:'fala sem ponto '+i})),range={min:15,max:180};
  assert.deepEqual(fitLines(lines,5,12,range),{first:5,last:12});
  assert.deepEqual(fitLines(lines,0,17,range),{first:0,last:15});
  assert.deepEqual(fitLines(lines,3,3,range),{first:3,last:4});
  assert.deepEqual(fitLines(lines,17,17,range),{first:16,last:17});
  assert.equal(fitLines(lines.slice(0,1),0,0,range),null);
  assert.equal(fitLines([{start:0,end:200,text:'bloco único'}],0,0,range),null);
});

test('modelo já conferido não é lido inteiro de novo ao reabrir o app',async t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),tools=require('./subtitle-tools');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'conferido-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'m.bin');fs.writeFileSync(file,'abc');
  assert.equal(tools.wasVerified(file,'h1'),false);
  tools.markVerified(file,'h1');
  assert.equal(tools.wasVerified(file,'h1'),true);
  assert.equal(tools.wasVerified(file,'h2'),false,'versão nova do modelo é conferida');
  fs.writeFileSync(file,'abcd');assert.equal(tools.wasVerified(file,'h1'),false,'arquivo alterado é conferido');
  fs.writeFileSync(path.join(dir,'conferidos.json'),'{quebrado');assert.equal(tools.wasVerified(file,'h1'),false);
});

test('a transcrição usa a busca curta e não carrega o texto anterior',()=>{
  const {WHISPER_SEARCH}=require('./subtitle-tools'),fs=require('node:fs');
  assert.deepEqual(WHISPER_SEARCH,['-bs','2','-bo','2','-mc','0']);
  const blocks=fs.readFileSync('server.js','utf8').split('async function transcribeWhisperBlocks')[1].slice(0,2200);
  assert.match(blocks,/WHISPER_SEARCH/);
  assert.match(blocks,/JSON\.stringify\(\['whisper',[^\]]*WHISPER_SEARCH/,'blocos da busca antiga não se misturam com os novos');
});

test('a transcrição tem as escolhas mais precisa e mais rápida, sem nome de modelo na tela',()=>{
  const fs=require('node:fs'),{transcriptionChoice,alignmentPreset,models}=require('./subtitle-tools');
  assert.equal(transcriptionChoice('rapida'),'rapida');
  assert.equal(transcriptionChoice('large-v3'),'large-v3');
  for(const old of [undefined,'auto','turbo','medium'])assert.equal(transcriptionChoice(old),'auto','escolha antiga: '+old);
  assert.ok(models.get('rapida').limit<900_000_000);
  assert.equal(alignmentPreset('rapida'),'large.v3.turbo');assert.equal(alignmentPreset('large-v3'),'large.v3');
  const select=fs.readFileSync('index.html','utf8').match(/<select[^>]*id="transcription-model"[\s\S]*?<\/select>/)[0];
  assert.doesNotMatch(select,/hidden/);assert.match(select,/>Mais precisa</);assert.match(select,/value="rapida">Mais rápida</);
});
test('a transcrição sempre marca o tempo de cada palavra',()=>{
  const fs=require('node:fs'),main=fs.readFileSync('electron-main.js','utf8');
  assert.doesNotMatch(main,/wordCaptions: ?(false|value)/);
  assert.match(main,/videoEnhancements\.wordCaptions = true/);
});
