'use strict';
// Abre o app empacotado (release/win-unpacked) com dados próprios e clica no que a pessoa usa.
// Nada do usuário é lido ou apagado: pastas, Lixeira e links são trocados por uma pasta temporária.
// Uso: node scripts/roteiro-app.cjs
const {spawn,execFileSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const repo = path.join(__dirname,'..'), built = path.join(repo,'release','win-unpacked');
const home = fs.mkdtempSync(path.join(os.tmpdir(),'cortes-roteiro-')), app = path.join(home,'app'), data = path.join(home,'dados');
const port = 9381, wait = ms => new Promise(done => setTimeout(done,ms));
const results = [];
const check = (name,ok,detail = '') => { results.push(ok); console.log((ok ? 'ok     ' : 'FALHOU ')+name+(ok || !detail ? '' : ' — '+detail)); };

function prepare() {
  const link = (from,to) => {
    fs.mkdirSync(to,{recursive:true});
    for (const item of fs.readdirSync(from,{withFileTypes:true})) {
      const a = path.join(from,item.name), b = path.join(to,item.name);
      if (item.isDirectory()) link(a,b);
      else if (item.name !== 'app.asar') { try { fs.linkSync(a,b); } catch { fs.copyFileSync(a,b); } }
    }
  };
  link(built,app);
  const code = path.join(app,'resources','app');
  require('@electron/asar').extractAll(path.join(built,'resources','app.asar'),code);
  // Fora do app.asar, o app procura os programas ao lado do código.
  for (const item of fs.readdirSync(path.join(built,'resources'),{withFileTypes:true})) {
    if (item.isFile() && item.name !== 'app.asar') fs.copyFileSync(path.join(built,'resources',item.name),path.join(code,item.name));
  }
  if (fs.existsSync(path.join(built,'resources','face-assets'))) fs.cpSync(path.join(built,'resources','face-assets'),path.join(code,'face-assets'),{recursive:true});
  const file = path.join(code,'package.json'), pkg = JSON.parse(fs.readFileSync(file,'utf8'));
  pkg.main = 'roteiro.js';
  fs.writeFileSync(file,JSON.stringify(pkg));
  fs.writeFileSync(path.join(code,'roteiro.js'),`
const {app,dialog,shell} = require('electron'),fs = require('fs'),path = require('path'),root = process.env.CORTES_ROTEIRO;
for (const name of ['appData','videos','desktop','lixeira']) {
  const folder = path.join(root,name); fs.mkdirSync(folder,{recursive:true});
  if (name !== 'lixeira') app.setPath(name,folder);
}
dialog.showSaveDialog = async (w,o) => ({canceled:false,filePath:path.join(root,'desktop',path.basename((o || w).defaultPath))});
shell.openExternal = async () => {};
shell.showItemInFolder = () => {};
shell.trashItem = async file => fs.renameSync(file,path.join(root,'lixeira',Date.now()+'-'+path.basename(file)));
require('./electron-main.js');`);
  return pkg.version;
}

function find(name,folder = built) {
  for (const item of fs.readdirSync(folder,{withFileTypes:true})) {
    const file = path.join(folder,item.name);
    if (item.isDirectory()) { const found = find(name,file); if (found) return found; }
    else if (item.name.toLowerCase() === name) return file;
  }
}

let child, send;
async function open() {
  const exe = fs.readdirSync(app).find(name => /^Cortes.*\.exe$/i.test(name));
  child = spawn(path.join(app,exe),['--remote-debugging-port='+port,'--disable-features=CalculateNativeWinOcclusion','--disable-backgrounding-occluded-windows'],
    {stdio:'ignore',env:{...process.env,CORTES_ROTEIRO:data}});
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    await wait(500);
    try { page = (await (await fetch('http://127.0.0.1:'+port+'/json')).json()).find(item => item.type === 'page' && /127\.0\.0\.1|localhost/.test(item.url)); } catch {}
  }
  if (!page) throw Error('o app não abriu');
  const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
  await new Promise(done => { socket.onopen = done; });
  let id = 0;
  socket.onmessage = event => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message); };
  send = (method,params) => new Promise(done => { waiting.set(++id,done); socket.send(JSON.stringify({id,method,params})); });
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await wait(3000);
}
async function run(code) {
  const answer = await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,
    expression:`(async () => { const $ = s => document.querySelector(s), z = ms => new Promise(r => setTimeout(r,ms));
      const until = async (fn,ms = 60000) => { for (let i = 0; i < ms/200; i++) { if (fn()) return true; await z(200); } return false; };
      const actions = () => $('#picker-actions').innerText.replace(/\\s+/g,' '), idle = () => !/Exportando|Preparando|Cancelando|Procurando/.test(actions());
      const button = re => [...document.querySelectorAll('#picker-actions button')].find(b => b.offsetWidth && re.test(b.textContent+' '+(b.ariaLabel || '')));
      const type = (box,text) => { box.focus(); box.value = text; box.dispatchEvent(new Event('input',{bubbles:true})); box.blur(); };
      ${code} })()`});
  if (answer.result.exceptionDetails) throw Error(JSON.stringify(answer.result.exceptionDetails.exception?.description || answer.result.exceptionDetails).slice(0,500));
  return answer.result.result.value;
}
const photo = async name => { const shot = await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(path.join(home,name+'.png'),Buffer.from(shot.result.data,'base64')); };

(async () => {
  try {
    console.log('versão',prepare(),'| fotos em',home);
    const video = path.join(home,'amostra.mp4'), archive = path.join(data,'videos','Cortes Automáticos'), output = path.join(archive,'cortes');
    execFileSync(find('ffmpeg.exe'),['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration=60','-f','lavfi','-i','sine=frequency=300:duration=60',
      '-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',video]);
    const projects = path.join(data,'appData','cortes-automaticos','workspace','projetos'), a = randomUUID(), b = randomUUID();
    fs.mkdirSync(projects,{recursive:true});
    fs.mkdirSync(output,{recursive:true});
    const segments = Array.from({length:15},(_,i) => ({start:i*4,end:i*4+3.6,text:'Esta é a frase número '+i+' do teste.'}));
    const clip = (id,start,end,title) => ({id,start,end,title,description:'Descrição de teste',tags:['#teste'],score:80,selected:true,text:'frase',reason:'x',grounding:'neutral',
      // Com legenda já editada o app não transcreve de novo, então o roteiro não baixa o modelo de fala.
      captionEdits:[[0,'Legenda do teste']]});
    const record = {version:1,studioVersion:5,captionTiming:2,id:a,archive,video,sourceDuration:60,updatedAt:Date.now(),meta:{title:'Projeto de teste',duration:60},segments,captionSegments:segments,
      proposals:[clip(0,0,10,'Primeiro corte'),clip(1,12,22,'Segundo corte'),clip(2,24,34,'Terceiro corte')],completed:[],diagnostics:{},
      input:{localVideo:video,reviewBeforeExport:true,duration:30,count:3,burnSubtitles:false,quality:{mode:'normal'},ai:{provider:'ollama',model:'qwen3.5:4b'},enhancements:{preciseCaptions:false}}};
    fs.writeFileSync(path.join(projects,a+'.json'),JSON.stringify(record));
    await open();

    await run(`[...document.querySelectorAll('[data-page]')].find(b => /Meus cortes/.test(b.textContent)).click(); await until(() => $('.card-main')); $('.card-main').click(); await until(() => $('#picker-title')?.offsetWidth);`);
    check('abre o projeto na escolha',await run(`return $('#picker-title').value`) === 'Primeiro corte');

    await run(`document.querySelectorAll('#picker-strip .mini')[2].click(); await z(300); $('#picker').focus(); button(/Descartar/).click(); await z(300);`);
    check('descartar mostra Desfazer',await run(`return !$('#picker-undo').hidden`));
    await run(`$('#picker-undo button').click(); await z(300);`);
    check('Desfazer traz o corte de volta',await run(`return $('#picker-undo').hidden && document.querySelectorAll('#picker-strip .mini:not(.mini-more)').length === 3`));
    await run(`document.querySelectorAll('#picker-strip .mini')[2].click(); await z(200); button(/Descartar/).click(); await z(300); document.querySelectorAll('#picker-strip .mini')[0].click(); await z(300);`);
    check('trocar de corte tira o Desfazer',await run(`return $('#picker-undo').hidden`));

    const title = 'Cara, como você ganha dinheiro com a solidão';
    await run(`type($('#picker-title'),${JSON.stringify(title)}); await z(1500); button(/^Exportar/).click(); await z(900); const stop = button(/Cancelar/); if (stop) stop.click(); await until(idle);`);
    const cancelled = await run(`return $('#picker-hint').textContent`);
    if (/cancelada/.test(cancelled)) check('cancelar avisa',true);
    else console.log('aviso  exportação terminou antes do cancelamento');
    await run(`if (button(/^Exportar/)) { button(/^Exportar/).click(); await z(300); }
      window.travado = $('#picker-title').readOnly; await until(idle); await z(2500);`);
    check('exporta com o nome do título',fs.existsSync(path.join(output,title+'.mp4')),fs.readdirSync(output).join(', '));
    check('durante a exportação o texto fica travado e depois volta',await run(`return window.travado && !$('#picker-title').readOnly`));
    await run(`document.querySelectorAll('#picker-strip .mini')[1].click(); await z(400);`);
    await photo('escolha');
    check('a prévia volta depois de exportar um corte',await run(`return until(() => { const v = $('#draft-video'); return v && v.readyState >= 2 && !v.error; },15000)`));

    await run(`await until(idle); $('#picker-all').click(); await z(800); await until(() => idle() && $('#picker-all').hidden || document.querySelectorAll('#picker-strip .mini-more').length === 0); await z(2000);`);
    check('exporta os que faltavam com o título da tela',fs.existsSync(path.join(output,'Segundo corte.mp4')),fs.readdirSync(output).join(', '));
    await photo('prontos');

    // O projeto B fica com o nome que era do A.
    const shared = path.join(output,title+'.mp4');
    fs.rmSync(shared);
    fs.writeFileSync(shared,'vídeo do projeto B');
    fs.writeFileSync(path.join(projects,b+'.json'),JSON.stringify({...record,id:b,completed:[{name:title+'.mp4',title}]}));
    const gone = await run(`try { return JSON.stringify(await api('/api/projects/delete',{id:'${a}',deleteFiles:true})); } catch (error) { return 'erro: '+error.message; }`);
    check('apagar responde sem erro',/closed/.test(gone),gone);
    check('apagar o projeto A preserva o vídeo do B',fs.existsSync(shared) && fs.readFileSync(shared,'utf8') === 'vídeo do projeto B');
    check('e manda os do A para a Lixeira',!fs.existsSync(path.join(output,'Segundo corte.mp4')) && fs.readdirSync(path.join(data,'lixeira')).some(name => /Segundo/.test(name)));

    for (const page of ['create','review','settings']) await run(`document.querySelector('[data-page=${page}]')?.click(); await z(500);`);
    const shown = await run(`const click = re => { const b = [...document.querySelectorAll('#app-settings button,#app-settings summary,#app-settings [role=tab]')].find(x => x.offsetWidth && re.test(x.textContent)); b?.click(); return !!b; };
      const o = [click(/Inteligência/)]; await z(400);
      const choice = [...document.querySelectorAll('#app-settings select')].find(s => [...s.options].some(x => /online/i.test(x.textContent)));
      const tabs = [...document.querySelectorAll('#app-settings button,#app-settings summary')].filter(b => b.offsetWidth);
      for (const tab of tabs) { if (choice.offsetWidth) break; tab.click(); await z(300); }
      choice.value = [...choice.options].find(x => /online/i.test(x.textContent)).value; choice.dispatchEvent(new Event('change',{bubbles:true})); await z(600);
      $('#api-endpoint').scrollIntoView({block:'center'}); await z(300);
      return [...document.querySelectorAll('#api-ai-settings label')].map(l => { const a = l.getBoundingClientRect(), b = document.getElementById(l.htmlFor).getBoundingClientRect(); return [a.left,a.bottom,b.left,b.top,b.width].map(Math.round); })`);
    check('campos do serviço online um embaixo do outro',shown.length === 3 && shown.every(([left,bottom,x,top,width]) => width > 200 && bottom <= top+1 && Math.abs(left-x) < 3),JSON.stringify(shown));
    await photo('servico-online');
  } catch (error) { check('roteiro até o fim',false,error.message); try { await photo('falha'); } catch {} }
  finally {
    if (child) { try { execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore'}); } catch {} }
    await wait(1500);
    fs.rmSync(app,{recursive:true,force:true,maxRetries:5});
    console.log(results.filter(Boolean).length+' de '+results.length+' conferências passaram');
    process.exit(results.every(Boolean) ? 0 : 1);
  }
})();
