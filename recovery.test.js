const test = require('node:test');
const assert = require('node:assert/strict');
const {download} = require('./model-download');
const success = () => new Response('{"status":"success"}');
const opts = {connect:async()=>true,installed:async()=>false,wait:async()=>{},progress:()=>{},model:'test'};
test('recupera stream encerrado sem repetir depois do sucesso',async()=>{
  let n=0;
  const reports=[];
  await download({...opts,progress:x=>reports.push(x),request:async()=>{
    if(++n>1) return success();
    return new Response(new ReadableStream({start(c){c.error(new TypeError('terminated'));}}));
  }});
  assert.equal(n,2);
  assert.ok(reports.some(x=>x.includes('2/4')));
});
test('confirma modelo já instalado após perda da última linha',async()=>{
  let n=0;
  await download({...opts,installed:async()=>true,request:async()=>{n++;return new Response('{"status":"verifying"}')}});
  assert.equal(n,1);
});
test('limita tentativas e distingue disco cheio',async()=>{
  let n=0;
  await assert.rejects(download({...opts,request:async()=>{n++;return new Response('{"status":"pulling"}')}}),/interrompid/);
  assert.equal(n,4);
  await assert.rejects(download({...opts,request:async()=>{n++;return new Response('{"error":"no space left on device"}')}}),/espaço/);
  assert.equal(n,5);
});

const checks=require('./clip-checks');
test('duração fixa preserva fim da fala e limites definidos são verificados',()=>{
  assert.deepEqual(checks.fixed({start:0,end:60},60,90,[{start:58,end:68}]),{start:8,end:68});
  assert.throws(()=>checks.limits('variable-custom',40,10));
  assert.equal(checks.limits('variable-free').free,true);
});
test('perfil automático separa jogos de entrevistas e respeita correção',()=>{
  assert.equal(checks.profile('auto','GTA',[]),'Gameplay');
  assert.equal(checks.profile('auto','podcast',[]),'Podcast');
  assert.equal(checks.profile('Podcast','gameplay',[]),'Podcast');
});
test('seis alertas adaptativos e ajuste manual',()=>{
  const clip={start:3,end:25,score:15,text:'a'};
  const levels=checks.thresholds({},[]);
  const alerts=checks.assess(clip,[{start:1,end:30}],[clip],levels,{mean:-45,silence:0,captionIssues:4,frameRisk:3});
  assert.equal(Object.keys(alerts).length,6);
  const examples=Array(5).fill({checks:['audio'],decision:'aprovado'});
  assert.equal(checks.thresholds({},examples).audio,1);
  assert.equal(checks.thresholds({audio:'strict'},examples).audio,3);
});
test('queda real de socket HTTP seguida de download confirmado',async t=>{
  let requests=0;
  const server=require('node:http').createServer((req,res)=>{
    if(++requests===1){
      res.write('{"status":"pulling","total":100,"completed":50}\n');
      setTimeout(()=>res.destroy(),30);
    } else res.end('{"status":"success"}\n');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();});
  await download({...opts,request:signal=>fetch('http://127.0.0.1:'+server.address().port+'/api/pull',{method:'POST',signal})});
  assert.equal(requests,2);
});

test('atualização aguarda tarefa, avisa uma vez e só reinicia após confirmação',async()=>{
  const vm=require('node:vm');
  const src=require('node:fs').readFileSync(require.resolve('./app.js'),'utf8');
  const controls={};
  const $=id=>controls[id]??={};
  let prompts=0,installs=0,notify;
  const dialog=$('#update-prompt');
  dialog.showModal=()=>{dialog.open=true;prompts++;};
  dialog.close=()=>{dialog.open=false;};
  const ready={phase:'ready',version:'0.4.21',currentVersion:'0.4.20',busy:false};
  const bridge={onAppUpdateStatus:fn=>{notify=fn;},appUpdateStatus:async()=>({...ready,busy:true}),
    installUpdate:async()=>{installs++;return {...ready,phase:'installing'}}};
  vm.runInNewContext(src.slice(src.indexOf('const checkAppUpdate ='),src.indexOf('checkAppUpdate.onclick =')),
    {$,window:{cortesSecure:bridge},document:{querySelector:()=>null},setTimeout:()=>1,clearTimeout:()=>{},toast:assert.fail});
  await new Promise(setImmediate);
  assert.equal(prompts,0);
  notify({...ready,phase:'download',percent:65});
  assert.equal($('#update-meter').value,65);
  notify(ready);
  assert.equal(prompts,1);
  dialog.close();
  notify(ready);
  assert.equal(prompts,1);
  assert.equal(installs,0);
  await $('#install-now').onclick();
  assert.equal(installs,1);
});
