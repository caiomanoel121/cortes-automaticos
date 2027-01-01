const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const pilot=require('./pilot');
test('edição estável mantém a identidade da 0.4.21',()=>{
 const p=require('./package.json');
 assert.equal(p.version,'0.14.1');assert.equal(p.build.appId,'br.cortesautomaticos.app');
 assert.equal(p.build.productName,'Cortes Automaticos');
 assert.equal(p.name,'cortes-automaticos');
});
test('versões de capa isoladas e restauráveis',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cover-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const req={id:'abc',clipId:0,action:'put',version:{key:'1',text:'A'}};
 const call=body=>pilot.covers(dir,{...req,...body}).versions;
 assert.equal(call({}).length,1);
 assert.equal(call({version:{key:'2',text:'B'}}).length,2);
 assert.equal(call({clipId:1,action:'list'}).length,0);
 assert.equal(call({action:'delete',version:{key:'2'}})[0].text,'A');
 assert.throws(()=>call({version:{key:'1',text:'troca'}}));
});
test('proteção reage à pressão e evita oscilar',()=>{
 const assess=pilot.pressure();
 assert.equal(assess(.04),true);assert.equal(assess(.12),true);assert.equal(assess(.25),false);
 assert.equal(pilot.threads({profile:'light'},16,false),4,'um quarto do processador');
 assert.equal(pilot.threads({profile:'light'},4,false),1);
 assert.equal(pilot.threads({profile:'light'},32,false),4);
 assert.equal(pilot.threads({profile:'fast'},16,true),1);
 assert.equal(pilot.threads({profile:'fast'},16,false),16,'desempenho usa o processador inteiro');
 assert.equal(pilot.threads({profile:'custom',cpuThreads:32},8,false),8);
});
test('antecipa pergunta sem repetir, cortar o final ou mudar a duração',()=>{
 const clip={start:10,end:40},speech=[{start:10,end:13,text:'Começou.'},{start:15,end:18,text:'O que aconteceu?'},{start:36,end:40,text:'Venceu!'}];
 const hook=pilot.hook(clip,speech);
 assert.deepEqual(hook,{start:15,end:18});
 const ranges=pilot.ranges(clip,hook);
 assert.equal(ranges.reduce((n,v)=>n+v.end-v.start,0),30);
 assert.equal(ranges[0].start,5);assert.equal(ranges.at(-1).end,30);
 assert.equal(pilot.hook(clip,[{start:36,end:39,text:'Ele venceu?'}]),null);
 assert.equal(pilot.ranges({start:16,end:40},hook),null);
});
test('modelo parcial reaproveita só camadas válidas em cópias separadas',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'modelo-teste-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const from=path.join(root,'original'),to=path.join(root,'teste');
 const manifest='manifests/registry.ollama.ai/library/teste/1';
 const layer=data=>({size:data.length,digest:'sha256:'+require('crypto').createHash('sha256').update(data).digest('hex')});
 const config=layer('abc'),model=layer('123');
 const file=(dir,x)=>path.join(dir,'blobs',x.digest.replace(':','-'));
 fs.mkdirSync(path.dirname(path.join(from,manifest)),{recursive:true});fs.mkdirSync(path.join(from,'blobs'));
 fs.writeFileSync(path.join(from,manifest),JSON.stringify({config,layers:[model]}));
 fs.writeFileSync(file(from,config),'abc');fs.writeFileSync(file(from,model),'456');
 const run=()=>require('./model-reuse').reuse('teste:1',to,from);
 assert.equal(await run(),false);assert.ok(!fs.existsSync(path.join(to,manifest)));
 assert.equal(fs.readFileSync(file(to,config),'utf8'),'abc');
 fs.writeFileSync(file(from,model),'123');assert.equal(await run(),true);
 fs.writeFileSync(file(to,model),'xyz');assert.equal(fs.readFileSync(file(from,model),'utf8'),'123');
});
test('pausa e retoma a transferência sem consumir tentativas',async()=>{
 const control=require('./model-download').transfer();
 let requests=0;
 const first=new Promise(resolve=>{
  control.run(async signal=>{
    if(++requests===1)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
    resolve();
  });
 });
 control.pause();await new Promise(r=>setImmediate(r));assert.equal(requests,1);
 control.resume();await first;assert.equal(requests,2);
});
test('isola pastas estáveis e caminhos redirecionados',t=>{
 const {separate}=require('./model-reuse');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pastas-050-'));
 const stable=path.join(root,'real'),other=path.join(root,'outro'),alias=path.join(root,'alias');
 fs.mkdirSync(stable);fs.symlinkSync(stable,alias,process.platform==='win32'?'junction':'dir');
 t.after(()=>{fs.unlinkSync(alias);fs.rmSync(root,{recursive:true,force:true})});
 for(const dir of [root,stable,alias,path.join(alias,'blobs'),path.join(stable,'models')])
   assert.throws(()=>separate(dir,[stable]));
 separate(other,[stable]);
});

test('reconhece a mesma pasta pelo nome curto do Windows',t=>{
 const {sameFolder}=require('./engine-path');
 assert.equal(sameFolder('C:\\Windows','c:\\windows\\'),true);
 assert.equal(sameFolder('C:\\Windows','C:\\Users'),false);
 if(!require('node:fs').existsSync('C:\\PROGRA~1'))return t.skip('Nomes curtos desativados.');
 assert.equal(sameFolder('C:\\PROGRA~1','C:\\Program Files'),true);
});
