const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const cards=require('./project-cards');
const lib=()=>{const w={cortesArt:{colors:['#1','#2']}};const node=()=>({style:{setProperty(){}},append(){},classList:{toggle(){}}});
  new Function('window','document','usingLocalVideo',fs.readFileSync(path.join(__dirname,'library-ui.js'),'utf8'))(w,{addEventListener(){},createElement:node,querySelector:node},false);return w.cortesLibrary;};
const record=()=>({proposals:[{id:0,selected:true},{id:1,selected:true},{id:2,selected:false,warnings:{context:'x'}},{id:3,selected:false,discarded:true}],completed:[{proposalId:0}]});

test('o que falta exportar conta alertas e não conta descartados nem prontos',()=>{
  const r=record();
  assert.deepEqual(cards.pending(r).map(c=>c.id),[1,2]);
  assert.deepEqual(cards.toExport(r).map(c=>c.id),[1]);
  assert.deepEqual(cards.toExport({...r,exportOnly:1}).map(c=>c.id),[1]);
  assert.deepEqual(cards.toExport({...r,exportOnly:9}).map(c=>c.id),[]);
});
test('exportar só o primeiro corte (número zero) não exporta os outros',()=>{
  const r=record();r.completed=[];
  assert.deepEqual(cards.toExport({...r,exportOnly:0}).map(c=>c.id),[0]);
});
test('cartão conta a situação do vídeo em uma frase',()=>{
  const {status}=lib();
  assert.equal(status({state:'review',cuts:6}),'6 cortes prontos');
  assert.equal(status({state:'review',cuts:1}),'1 corte pronto');
  assert.equal(status({state:'review',cuts:4,exported:2}),'4 cortes, 2 já exportados');
  assert.equal(status({state:'done',cuts:9,exported:9}),'9 cortes, todos exportados');
  assert.equal(status({state:'review',cuts:3,missing:true}),'O vídeo não está mais nesta pasta.');
});
test('tempo restante só aparece com medida suficiente',()=>{
  const {remaining}=lib();
  assert.equal(remaining({}),'');
  assert.equal(remaining({left:240000}),'Faltam cerca de 4 min.');
  assert.equal(remaining({left:5400000}),'Faltam cerca de 1,5 h.');
  assert.equal(remaining({left:null,late:true}),'Está demorando mais que o normal neste PC.');
});
test('mensagem técnica nunca chega à tela',()=>{
  const {simpleError}=lib();
  for(const m of ['ffmpeg exited with code 1','Error: ENOENT C:\\x','{"error":1}','','x'.repeat(300)])assert.match(simpleError(m),/^Algo deu errado neste vídeo/);
  assert.match(simpleError('write ENOSPC'),/espaço no disco/);
  assert.match(simpleError('fetch failed'),/internet falhou/);
  assert.equal(simpleError('Este vídeo não tem falas.'),'Este vídeo não tem falas.');
});
test('enviar abre a página oficial e a pasta com o vídeo selecionado',()=>{
  const main=fs.readFileSync(path.join(__dirname,'electron-main.js'),'utf8');
  const part=main.slice(main.indexOf("'clips:open-upload'"));
  assert.match(part.slice(0,1500),/showItemInFolder\(file\)[\s\S]*openExternal\(uploadPage\)/);
});
test('telas novas vão no instalador e na lista do servidor',()=>{
  const files=require('./package.json').build.files,server=fs.readFileSync(path.join(__dirname,'server.js'),'utf8');
  for(const f of ['library-ui.js','picker-ui.js','bold.css','app-art.js','caption-looks.js']){assert.ok(files.includes(f),f);assert.ok(server.includes("'"+f+"'"),f);}
  assert.ok(files.includes('project-cards.js'));
});
test('nenhum script procura um pedaço da tela que não existe mais',()=>{
  const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8'),html=read('index.html');
  const scripts=[...html.matchAll(/<script src="\/([^"]+)"/g)].map(m=>m[1]).filter(file=>fs.existsSync(path.join(__dirname,file)));
  const all=html+scripts.map(read).join('\n'),missing=[];
  assert.ok(scripts.length>15);
  for(const file of scripts)for(const m of read(file).matchAll(/(?:\$|querySelector)\(\s*['"`]([#.])([\w-]+)['"`]\s*\)(?!\?)/g)){
    const [,kind,name]=m;
    const found=kind==='#'?new RegExp('id\\s*[=:]\\s*["\'`]'+name+'["\'`]').test(all):new RegExp('class(?:Name)?\\s*[=:]\\s*["\'`][^"\'`]*\\b'+name+'\\b').test(all);
    if(!found)missing.push(file+' '+kind+name);
  }
  assert.deepEqual(missing,[]);
});
