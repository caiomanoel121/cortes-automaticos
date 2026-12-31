const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const p=require('./create-prefs');

test('preferências voltam iguais e cookie ruim usa os padrões',()=>{
  const v={layout:'webcam',corner:'br',captionStyle:'off',captionColor:'#4df0a0',captionScale:'1.25',captionPlace:'top',autoExport:true};
  assert.deepEqual(p.parse('a=1; '+p.serialize(v).split(';')[0]),v);
  for(const bad of ['','cortesStyle=','cortesStyle=%E0%A4%A','cortesStyle=null','cortesStyle=%7B%22layout%22%3A%22x%22%7D'])
    assert.deepEqual(p.parse(bad),p.DEFAULTS);
});
test('um campo inválido não apaga as outras preferências',()=>{
  const cookie='cortesStyle='+encodeURIComponent(JSON.stringify({layout:'full',corner:'meio',captionStyle:'gold',autoExport:'sim'}));
  assert.deepEqual(p.parse(cookie),{...p.DEFAULTS,layout:'full',captionStyle:'gold'});
});
test('resumo descreve o que o app vai fazer',()=>{
  const base={...p.DEFAULTS,duration:'variable-short',count:'max'};
  assert.deepEqual(p.summary(base),{title:'Câmera em cima, legenda marca-texto',detail:'O app escolhe a quantidade e a duração'});
  assert.deepEqual(p.summary({...base,layout:'full',captionStyle:'off',count:'5',duration:'60',autoExport:true}),
    {title:'Tela cheia, sem legenda',detail:'5 cortes de cerca de 60 segundos, exportados sem revisar'});
  assert.equal(p.summary({...base,count:'1'}).detail,'1 corte, duração automática');
  assert.equal(p.summary({...base,duration:'60'}).detail,'Quantidade automática, cortes de cerca de 60 segundos');
  assert.equal(p.summary({...base,duration:'600'}).title,'Vídeo longo na horizontal');
});

const html=read('index.html');
const once=ids=>{for(const id of ids)assert.equal(html.split('id="'+id+'"').length-1,1,id)};
const shipped=names=>{
  const files=require('./package.json').build.files,server=read('server.js');
  for(const name of names)assert.ok(html.includes('/'+name)&&files.includes(name)&&server.includes("'"+name+"'"),name);
};
test('controles do pedido existem uma vez e os scripts são servidos e empacotados',()=>{
  once(['video-url','generate','clip-duration','clip-min','clip-max','clip-count','content-profile','burn-on-export','auto-export','whisperx-auto','download-resolution','youtube-session','video-queue']);
  shipped(['create-prefs.js','create-ui.js']);
  assert.ok(html.indexOf('/create-prefs.js')<html.indexOf('/create-ui.js'));
  assert.ok(html.indexOf('/create-ui.js')<html.indexOf('/workspace-layout.js'));
});
test('a fila leva o estilo escolhido na tela Criar',()=>{
  assert.match(read('workflow-ui.js'),/\.\.\.window\.cortesSimple\?\.options\(\)/);
  assert.match(read('server.js'),/const request = \{audioFirst:opts\.audioFirst === true,simple:opts\.simple,/);
});

test('pouco espaço é avisado antes de baixar',()=>{
  const {spaceError}=require('./clip-checks'),gb=1024**3;
  assert.equal(spaceError(2*gb),null);assert.equal(spaceError(NaN),null);
  assert.equal(spaceError(1.5*gb),'Só há 1,5 GB livres na pasta de vídeos. Libere espaço ou escolha outra pasta.');
  assert.equal(spaceError(.5*gb,true),'Só há 0,5 GB livres no disco do aplicativo. Libere espaço para continuar.');
  assert.match(spaceError(2*gb-1),/^Só há 1,9 GB/);
});
test('erro oferece o próximo passo',()=>{
  assert.deepEqual(p.errorHelp('youtube'),{label:'Entrar no YouTube',target:'youtube-session'});
  assert.deepEqual(p.errorHelp('space'),{label:'Escolher outra pasta',target:'videos-dir'});
  assert.deepEqual(p.errorHelp('ai'),{label:'Configurar a IA',target:'ai-provider'});
  assert.equal(p.errorHelp(),null);assert.equal(p.errorHelp('toString'),null);
});
test('erro da tela Criar aparece junto do link',()=>{
  const at=id=>html.indexOf('id="'+id+'"');
  assert.ok(at('create-error')>at('video-url')&&at('create-error')<at('create-summary'));
  const app=read('app.js'),submit=app.slice(app.indexOf("$('#create-form').addEventListener"));
  assert.doesNotMatch(submit.slice(0,submit.indexOf('\n});')),/errorBox/);
});

test('mudanças seguidas viram uma gravação e nunca duas ao mesmo tempo',async()=>{
  const {createAutoSave}=require('./auto-save');
  let active=0,max=0,runs=0,release;
  const a=createAutoSave({delay:0,onState(){},save:async()=>{runs++;max=Math.max(max,++active);await new Promise(r=>release=r);active--}});
  a.schedule();a.schedule();const first=a.flush();await Promise.resolve();
  a.schedule();const second=a.flush();release();await new Promise(r=>setImmediate(r));release();
  await Promise.all([first,second]);
  assert.deepEqual([runs,max],[2,1]);
});
test('falha avisa, e a próxima gravação tenta de novo',async()=>{
  const {createAutoSave}=require('./auto-save');
  const states=[];let fail=true;
  const a=createAutoSave({onState:s=>states.push(s),save:async()=>{if(fail)throw Error('x')}});
  a.schedule();await assert.rejects(a.flush(),/x/);fail=false;await a.flush();
  assert.deepEqual(states,['saving','error','saving','saved']);
});
test('sem mudança pendente, flush não grava; com atraso, grava sozinho',async()=>{
  const {createAutoSave}=require('./auto-save');
  let runs=0;const a=createAutoSave({delay:1,onState(){},save:async()=>{runs++}});
  await a.flush();assert.equal(runs,0);
  a.schedule();await new Promise(r=>setTimeout(r,20));assert.equal(runs,1);
});
test('configurações não dependem de botões de salvar',()=>{
  const app=read('app.js');
  for(const id of ['save-video-enhancements','save-ai-performance','save-storage','settings-shared-actions'])
    assert.ok(!html.includes(id)&&!app.includes("'#"+id+"'")&&!read('workspace-layout.js').includes(id),id);
  once(['save-api','save-clipsai-token','settings-saved']);shipped(['auto-save.js']);
  assert.ok(!read('maintenance-ui.js').includes('id="maintenance-save"'));
  const submit=app.slice(app.indexOf("$('#create-form').addEventListener"),app.indexOf("api('/api/generate'"));
  assert.match(submit,/flushSettings\(\)/);assert.match(read('workflow-ui.js'),/await flushSettings\(\)/);
});

const catalog=require('./qwen-catalog.json');
test('o PC define a IA do Normal e a do Máxima',()=>{
  const {choosePair}=require('./model-engine.cjs');
  const pick=(ramGB,vramGB,cpuOnly)=>{const r=choosePair({ramGB,gpus:vramGB?[{vramGB}]:[]},catalog,cpuOnly);return [r.normal.id,r.maximum.id]};
  assert.deepEqual(pick(8),['qwen3.5:4b','qwen3.5:4b']);
  assert.deepEqual(pick(16),['qwen3.5:4b','qwen3.5:9b'],'sem placa, o Normal usa a leve');
  assert.deepEqual(pick(16,8),['qwen3.5:4b','qwen3.5:9b-q8_0'],'a completa não cabe inteira em 8 GB com o Windows aberto');
  assert.deepEqual(pick(32,8),['qwen3.5:4b','qwen3.5:35b-a3b']);
  assert.deepEqual(pick(16,10),['qwen3.5:9b','qwen3.5:9b-q8_0']);
  assert.deepEqual(pick(64,12),['qwen3.5:9b','qwen4:35b-a3b-q4_K_M']);
  assert.deepEqual(pick(16,24,true),['qwen3.5:4b','qwen3.5:9b'],'sem GPU, a memória de vídeo não conta');
  assert.deepEqual(pick(32,.5),pick(32),'GPU integrada pequena não conta');
  assert.deepEqual(pick(4),['qwen3.5:4b','qwen3.5:4b'],'sempre há uma opção');
  const has=ids=>catalog.map(c=>({...c,installed:ids.includes(c.id)})),pc={ramGB:16,gpus:[]};
  assert.equal(choosePair(pc,has(['qwen3.5:9b'])).normal.id,'qwen3.5:9b','quem já tem a completa não precisa baixar outra');
  assert.equal(choosePair(pc,has(['qwen3.5:9b','qwen3.5:4b'])).normal.id,'qwen3.5:4b');
});
test('modelo que o Ollama instalado não aceita fica de fora',()=>{
  const {choosePair}=require('./model-engine.cjs');
  assert.equal(choosePair({ramGB:32,gpus:[{vramGB:8}]},catalog.filter(c=>c.id==='qwen3.5:9b')).maximum.id,'qwen3.5:9b');
});
test('a escolha automática passa a valer para quem atualiza',()=>{
  const {automatic}=require('./model-engine.cjs');
  assert.deepEqual(automatic({manual:true,results:{a:1}}),{manual:false,results:{a:1},pair:1});
  assert.deepEqual(automatic({manual:true,pair:1}),{manual:true,pair:1},'quem escolher depois mantém a escolha');
});
test('falta de espaço para a IA é avisada antes do download',()=>{
  const {modelSpaceError}=require('./clip-checks'),gb=1e9;
  assert.equal(modelSpaceError(30*gb,22*gb),null);assert.equal(modelSpaceError(NaN,22*gb),null);
  assert.equal(modelSpaceError(10*gb,22.07*gb),'A IA deste modo ocupa 22,1 GB e só há 10,0 GB livres na pasta dos modelos.');
});
test('resumo diz quando a qualidade é a máxima',()=>{
  const base={...p.DEFAULTS,duration:'variable-short',count:'max'};
  assert.equal(p.summary({...base,quality:'maximum'}).detail,'O app escolhe a quantidade e a duração, qualidade máxima');
  assert.equal(p.summary({...base,quality:'normal'}).detail,'O app escolhe a quantidade e a duração');
});
test('Normal e Máxima ficam na tela Criar, sem nome de modelo',()=>{
  const from=html.indexOf('id="create-choices"'),to=html.indexOf('id="generate"');
  const at=html.indexOf('id="quality-mode"');assert.ok(at>from&&at<to);once(['quality-mode']);
  assert.doesNotMatch(html.slice(html.indexOf('data-page-panel="create"'),to),/Qwen|Ollama/i);
});

const panel=name=>{const at=html.indexOf('data-settings-panel="'+name+'"');assert.notEqual(at,-1,name);const end=html.indexOf('data-settings-panel="',at+1);return html.slice(at,end<0?undefined:end)};
test('três grupos e endereços antigos continuam levando ao lugar certo',()=>{
  assert.deepEqual([...html.matchAll(/data-settings-section="(\w+)"/g)].map(m=>m[1]),['general','ai','advanced']);
  const {SECTION_ALIAS}=require('./settings-ui');
  assert.deepEqual(SECTION_ALIAS,{storage:'general',cuts:'general',analysis:'ai',learning:'ai',video:'advanced'});
  shipped(['settings-ui.js']);
  assert.ok(html.indexOf('/settings-ui.js')<html.indexOf('/workspace-layout.js'));
});
test('cada configuração existe uma vez e no grupo certo',()=>{
  const groups={
    general:['videos-dir','storage-status','trash-original','thumbnail-slot','youtube-session','check-app-update','support-slot'],
    ai:['ai-pair','ai-provider','ai-badge','ai-action','save-api','performance-profile','learn-from-cuts','semantic-memory','diverse-clips','rank-training-panel'],
    advanced:['ai-model','manual-model','model-plan-info','download-resolution','trim-pauses','recognition-cleanup','word-captions','framing','speaker-engine','pilot-encoder','cpu-threads','gpu-mode','context-tokens','two-pass-ranking','whisper-vulkan','python-path','clipsai-token','groq-captions-key','ollama-install-dir','ai-models-dir','settings-diagnostics','open-dashboard']};
  for(const [group,ids] of Object.entries(groups)){once(ids);const text=panel(group);for(const id of ids)assert.ok(text.includes('id="'+id+'"'),id+' em '+group);}
  assert.doesNotMatch(html,/create-trash-original/);
  assert.doesNotMatch(panel('ai'),/Qwen|quantiza/i);
});
test('as duas IAs são explicadas sem termo técnico',()=>{
  const {pairText}=require('./settings-ui'),normal={id:'qwen3.5:9b',bytes:6.6e9,installed:true},maximum={id:'qwen3.5:35b-a3b',bytes:22.07e9,installed:false};
  assert.deepEqual(pairText({normal,maximum}),[
    {title:'Normal',text:'Rápida, para o dia a dia. Pronta para usar.'},
    {title:'Máxima',text:'Mais cuidadosa e mais demorada. Baixa 22,1 GB na primeira vez que você usar.'}]);
  assert.equal(pairText({normal,maximum:normal})[1].text,'Neste PC usa a mesma IA do Normal, com uma análise mais cuidadosa.');
});
test('nenhum texto cita as abas antigas',()=>{
  for(const file of ['app.js','server.js','create-prefs.js','pilot-ui.js','index.html'])
    assert.doesNotMatch(read(file),/Pastas e ferramentas|IA e desempenho|seção de IA|Vídeo e legendas/,file);
});

test('barra tem quatro destinos e Meus cortes reúne os projetos',()=>{
  const nav=html.slice(html.indexOf('workspace-nav-items'),html.indexOf('</nav>'));
  assert.deepEqual([...nav.matchAll(/data-page="(\w+)"/g)].map(m=>m[1]),['create','review','editor','settings']);
  const from=html.indexOf('data-page-panel="review"'),list=html.indexOf('id="stored-projects"');
  assert.ok(list>from&&list<html.indexOf('data-page-panel="settings"'));
  assert.equal(html.includes('data-page-panel="projects"'),false);
  once(['rail-open-folder','review-empty','bell050','support-open']);
  assert.doesNotMatch(html,/id="(open-folder|projects-empty)"/);
});
test('a troca Simples e Profissional não existe mais; Editar abre o editor',()=>{
  for(const file of ['pilot-ui.js','project-review.js','index.html'])assert.doesNotMatch(read(file),/basic050|#pro050|Profissional/,file);
  for(const file of ['app.js','pilot-ui.js','project-review.js','ui-theme.css','pilot.css'])assert.doesNotMatch(read(file),/cortesMode|enterEditMode|leaveEditor|pro050/,file);
  assert.doesNotMatch(read('pilot-ui.js'),/remember\('mode'/);
});

test('tema usa as cores aprovadas, com contraste, e não alcança o editor',()=>{
  const css=read('ui-theme.css');
  const v=n=>css.match(new RegExp('--ui-'+n+':\\s*(#[0-9a-f]{6})'))[1];
  assert.deepEqual(['bg','panel','field','line','control','text','muted','action','on-action','focus'].map(v),
    ['#1b0d33','#2a1550','#3b2168','#5d3f91','#9478c4','#fff7ff','#d2c1ea','#ff5fa2','#21122e','#95e4e5']);
  const lum=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((s,c,i)=>s+c*[.2126,.7152,.0722][i],0);
  const ratio=(a,b)=>{const [x,y]=[lum(v(a)),lum(v(b))].sort((m,n)=>n-m);return (x+.05)/(y+.05)};
  for(const [a,b] of [['text','bg'],['muted','field'],['on-action','action']])assert.ok(ratio(a,b)>=4.5,a+'/'+b);
  assert.doesNotMatch(css.replace(/:has\([^{]*?#draft-review:not\(\.hidden\)\)/g,''),/#draft-review|#clip-timeline|\.editor-/);
  assert.equal([...html.matchAll(/href="\/([\w-]+\.css)"/g)].at(-1)[1],'bold.css');
  shipped(['ui-theme.css','bold.css','app-art.js']);
});
test('com o editor aberto, a lista de projetos não divide a tela',()=>{
  assert.match(read('ui-theme.css'),/:has\(#draft-review:not\(\.hidden\)\) #stored-projects[^{]*\{\s*display:none/);
});
test('o app tem logo e ícone próprios',()=>{
  const ico=fs.readFileSync(path.join(__dirname,'build/icon.ico')),n=ico.readUInt16LE(4);
  assert.equal(ico.readUInt16LE(2),1);
  const sizes=[...Array(n)].map((_,i)=>ico[6+16*i]||256);assert.ok(sizes.includes(256)&&sizes.includes(16));
  for(let i=0;i<n;i++)assert.equal(ico.readUInt32BE(ico.readUInt32LE(6+16*i+12)),0x89504e47);
  assert.doesNotMatch(html,/✂/);
  const shape=read('logo.svg').match(/<rect[\s\S]*(?=<\/svg>)/)[0];
  assert.ok(html.includes(shape),'a barra usa o mesmo desenho');
});

const vm=require('node:vm');
const fn=(file,name)=>{const s=read(file).replace(/\r\n/g,'\n'),a=s.search(new RegExp('^(async )?function '+name+'\\(','m'));assert.notEqual(a,-1,name);return s.slice(a,s.indexOf('\n}\n',a)+3)};
test('o que já foi baixado da IA conta no espaço livre',()=>{
  const {downloadedBytes}=require('./model-engine.cjs'),dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ia-'));
  try{
    fs.mkdirSync(path.join(dir,'blobs'));const hex='a'.repeat(64),item={digest:'sha256:'+hex,bytes:1000};
    assert.equal(downloadedBytes(item,dir),0);
    fs.writeFileSync(path.join(dir,'blobs','sha256-'+hex+'-partial'),Buffer.alloc(600));assert.equal(downloadedBytes(item,dir),600);
    fs.writeFileSync(path.join(dir,'blobs','sha256-'+hex),Buffer.alloc(1000));assert.equal(downloadedBytes(item,dir),1000);
  }finally{fs.rmSync(dir,{recursive:true})}
});
test('a fila mostra o motivo e pausa quando só a pessoa pode resolver',()=>{
  const {refusal}=require('./project-queue');
  assert.deepEqual(refusal(409,{error:'Já existe um processamento.'}),{state:'waiting',error:undefined,pause:false});
  assert.deepEqual(refusal(409,{error:'Sem espaço.',code:'space'}),{state:'waiting',error:'Sem espaço.',pause:true});
  assert.deepEqual(refusal(400,{error:'Link ruim.'}),{state:'error',error:'Link ruim.',pause:false});
  const server=read('server.js');
  for(const text of ['appSpace','modelSpace'])assert.match(server,new RegExp('respond\\(409,\\{error:'+text.replace('.','\\.')+',code:'),text);
});
test('aviso de IA mais leve chega à pessoa, e recusa ao salvar não trava a fila',()=>{
  assert.match(read('app.js'),/started\.notice\)\s*toast\(started\.notice\)/);
  assert.match(read('workflow-ui.js'),/flushSettings\(\)\.catch/);
  assert.match(fn('app.js','stopPolling'),/cortes:job-ended/);
  assert.match(read('app.js'),/addEventListener\('cortes:job-ended', leaveSettings\)/);
});
test('Ollama antigo pede atualização em vez de escolher uma IA que não cabe',()=>{
  const {choosePair}=require('./model-engine.cjs'),pc={ramGB:16,gpus:[]};
  assert.equal(choosePair(pc,[]),null);
  assert.equal(choosePair(pc,catalog.filter(c=>c.id==='qwen3.5:122b-a10b')),null);
});
test('cada erro de IA leva ao lugar que resolve',()=>{
  assert.equal(p.errorHelp('ai-space').target,'ai-models-dir');assert.equal(p.errorHelp('ai-check').target,'settings-diagnostics');
  assert.doesNotMatch(read('clip-editor.js')+read('app.js')+read('server.js'),/Vídeo e legendas|aprimoramentos|Preparar IA local”/);
  assert.match(read('project-review.js'),/'review','editor'\]\.includes\(event\.detail\.page\)\) refreshStoredProjects/);
});
test('Configurações mostra um assunto por vez e as opções à vista',()=>{
  const look=require('./settings-look');
  assert.equal(look.asPills(['Centro','Esquerda','Direita']),true);
  assert.equal(look.asPills(['Automático','Rigoroso','Flexível','Desligado']),true);
  assert.equal(look.asPills(['Automático','AMD AMF','NVIDIA NVENC','Intel Quick Sync','Processador']),false,'lista grande continua lista');
  assert.equal(look.asPills(['Qwen 3.5 · 9B · Recomendado','Qwen 4 · 35B (≈37 GB) · PC potente']),false);
  const ids=new Set([...read('index.html').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  assert.deepEqual(Object.keys(look.ICONS).filter(id=>!ids.has(id)&&id!=='thumbnail-limit'&&!/^[qa]-/.test(id)),[]);
  assert.match(read('index.html'),/settings-look\.js/);assert.match(read('server.js'),/'settings-look\.js'/);
});
test('Onde treinar continua escolhido ao reabrir o app',()=>{
  const ui=read('pilot-ui.js');assert.match(ui,/saved\('train'\)/);assert.match(ui,/remember\('train'/);
});
