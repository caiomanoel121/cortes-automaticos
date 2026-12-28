const test = require('node:test');
const assert = require('node:assert/strict');
const {defaults,validFolder,executable,installerOptions} = require('./ollama-storage');

test('app em outro disco mantém Ollama e modelos fora do perfil e da pasta substituída',()=>{
  const dirs = defaults('C:/Users/Ana','C:/Users/Ana/AppData/Local','D:/Apps/Cortes');
  assert.equal(dirs.ollamaInstallDir,'D:\\Apps\\Cortes - IA\\Ollama');
  assert.equal(dirs.aiModelsDir,'D:\\Apps\\Cortes - IA\\modelos');
});
test('não reutiliza o executável do SSD quando a pasta escolhida está vazia',()=>{
  const exists = file=>file==='C:\\Users\\Ana\\AppData\\Local\\Programs\\Ollama\\ollama.exe';
  assert.equal(executable('D:\\IA',exists),undefined);
  assert.equal(executable('D:\\IA',()=>true),'D:\\IA\\ollama.exe');
});
test('recusa perfil inexistente, inclusive após normalização',()=>{
  assert.equal(validFolder('C:/Users/Ana/../Outro/IA',()=>false),false);
  assert.equal(validFolder('C:/Users/Ana/IA',p=>p==='C:\\Users\\Ana'),true);
  for(const dir of ['C:/Users','C:relativo','',null,'\\\\?\\C:\\Users\\Outro']) assert.equal(validFolder(dir),false);
});
test('instalador recebe caminho com espaços em um argumento e temporários no destino',()=>{
  const {args,env}=installerOptions('E:\\Minha IA','E:\\Minha IA\\tmp');
  assert.equal(args.at(-1),'/DIR=E:\\Minha IA');
  assert.equal(env.TEMP,'E:\\Minha IA\\tmp');
  assert.equal(env.TMP,env.TEMP);
});

test('preferências antigas acompanham o disco escolhido sem alterar um destino explícito',()=>{
  const {reconcile} = require('./ollama-storage');
  const home='C:\\Users\\Ana',local=home+'\\AppData\\Local';
  const old=defaults(home,local);
  const custom={...old,ollamaInstallDir:'E:\\IA'};
  reconcile(old,home,local,'D:\\Editor');
  assert.equal(old.aiModelsDir,'D:\\Editor - IA\\modelos');
  reconcile(custom,home,local,null);
  assert.equal(custom.aiModelsDir,'E:\\IA\\modelos');
  const manual={ollamaInstallDir:'E:\\IA',aiModelsDir:'F:\\Modelos'};
  reconcile(manual,home,local,null);
  assert.equal(manual.aiModelsDir,'F:\\Modelos');
});
