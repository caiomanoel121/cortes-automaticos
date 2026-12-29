const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {runtime,privateEnvironment}=require('./ollama-storage');
const {download}=require('./model-download');
const storage=require('./model-reuse');

function temporary(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ollama6-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}

test('prioridade do Ollama integrado e alternativa local',()=>{
  const env={CORTES_BUNDLED_OLLAMA:'D:/Meu app/Ollama',CORTES_REUSE_EXE:'C:/externo.exe'};
  assert.equal(runtime(env,'E:/IA',()=>true),path.win32.normalize('D:/Meu app/Ollama/ollama.exe'));
  assert.equal(runtime(env,'E:/IA',file=>file.startsWith('E:')),path.win32.normalize('E:/IA/ollama.exe'));
  assert.equal(runtime(env,'E:/IA',()=>false),undefined);
});

test('perfil e temporários acompanham a biblioteca privada', {skip:process.platform!=='win32'},t=>{
  const root=temporary(t);
  const env=privateEnvironment(root,'127.0.0.1:34567',{USERPROFILE:'C:/outro'});
  assert.equal(env.OLLAMA_MODELS,root);
  for(const key of ['HOME','USERPROFILE','TEMP','TMP','APPDATA','LOCALAPPDATA','OLLAMA_TMPDIR']){
    assert.ok(env[key].startsWith(root+path.sep));
    assert.ok(fs.statSync(env[key]).isDirectory());
  }
});

test('retoma após HTTP 503 com detalhe e digest inválido',async()=>{
  for(const response of [new Response('{"error":"busy"}',{status:503}),new Response('{"error":"digest mismatch"}')]){
    let attempts=0;
    await download({connect:async()=>true,installed:async()=>response.ok,progress:()=>{},wait:async()=>{},
      request:async()=>++attempts===1?response:new Response('{"status":"success"}')});
    assert.equal(attempts,2);
  }
});

test('recupera corrupção de mesmo tamanho sem conexão e preserva o original',async t=>{
  const root=temporary(t),src=path.join(root,'home','.ollama','models'),dst=path.join(root,'teste');
  storage.discover(path.join(root,'appdata'),path.join(root,'home'));
  const layer=s=>({digest:'sha256:'+require('node:crypto').createHash('sha256').update(s).digest('hex'),size:s.length});
  const config=layer('abc'),data=layer('123');
  const file=(base,x)=>path.join(base,'blobs',x.digest.replace(':','-'));
  const manifest=path.join(src,'manifests','registry.ollama.ai','library','teste','1');
  fs.mkdirSync(path.dirname(manifest),{recursive:true});
  fs.mkdirSync(path.join(src,'blobs'));
  fs.writeFileSync(manifest,JSON.stringify({config,layers:[data]}));
  fs.writeFileSync(file(src,config),'abc');
  fs.writeFileSync(file(src,data),'123');
  assert.ok(await storage.reuse('teste:1',dst));
  fs.writeFileSync(file(dst,data),'456');
  assert.equal((await storage.quarantine(dst,'teste:1')).bad.length,1);
  assert.ok(await storage.reuse('teste:1',dst));
  assert.ok((await storage.inspectModel(dst,'teste:1')).ok);
  assert.equal(fs.readFileSync(file(src,data),'utf8'),'123');
});
