'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {transcribe}=require('./speech-cache.cjs');
const {runTool,stopVideoProcess}=require('./video-process');
const {resumeChunks}=require('./workflow-support');
const run=runTool.bind(null,__dirname);
const fake=`
const fs=require('node:fs'),args=process.argv.slice(2),gpu=!args.includes('--no-gpu');
const all=k=>args.flatMap((v,i)=>v===k?[args[i+1]]:[]);
fs.appendFileSync(__dirname+'/chamadas.jsonl',JSON.stringify({pid:process.pid,gpu,model:all('-m')[0],inputs:all('-f'),outputs:all('-of')})+'\\n');
const mode=fs.readFileSync(__dirname+'/modo','utf8');
if(gpu&&mode==='sem-gpu'){console.error('vk::DeviceLostError');process.exit(3)}
if(gpu)console.error('whisper_backend_init_gpu: using Vulkan0 backend');
const files=all('-f');
for(const [i,out] of all('-of').entries()){
 if(!fs.existsSync(files[i]))process.exit(9);
 if(mode==='pausa'&&out.endsWith('-1')){setInterval(()=>{},1000);return}
 console.error('whisper_print_progress_callback: progress =  50%');
 const saved=__dirname+'/'+require('node:path').basename(files[i])+'.saida';
 if(fs.existsSync(saved))fs.copyFileSync(saved,out+'.json');
 else fs.writeFileSync(out+'.json',mode==='ruim'&&out.endsWith('-1')?'{':JSON.stringify({transcription:[{offsets:{from:5000,to:23000},text:' Bloco '+out.slice(-1)}]}));
 console.error("output_json: saving output to '"+out+".json'");
}`;
function setup(t,seconds,mode){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'whisper-ção-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100}));
 const pcm=Buffer.alloc(seconds*32000);
 const header=Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000','hex');
 header.writeUInt32LE(pcm.length+36,4);header.writeUInt32LE(pcm.length,40);
 const audio=path.join(dir,'audio.wav');fs.writeFileSync(audio,Buffer.concat([header,pcm]));
 fs.writeFileSync(path.join(dir,'modelo.bin'),'m');fs.writeFileSync(path.join(dir,'fake.js'),fake);
 const exe=path.join(dir,'whisper.cmd');fs.writeFileSync(exe,'@"'+process.execPath+'" "%~dp0fake.js" %*\r\n');
 const set=value=>fs.writeFileSync(path.join(dir,'modo'),value);set(mode);
 const events=[],task={controller:new AbortController()};
 const request={audio,duration:seconds,batch:4,model:path.join(dir,'modelo.bin'),options:['-l','pt','-oj'],splitWords:false,
  signature:'assinatura',checkpoint:path.join(dir,'parciais','p.json'),useGpu:true,gpuExe:exe,cpuExe:exe};
 return {dir,set,events,task,request,start:(change={})=>transcribe({...request,...change},run,task,e=>events.push(e)),
  calls:()=>fs.readFileSync(path.join(dir,'chamadas.jsonl'),'utf8').trim().split('\n').map(JSON.parse)};
}
const cues=[[5,23,'Bloco 0'],[182,200,'Bloco 1'],[362,380,'Bloco 2']];
const rows=value=>value.cues.map(c=>[c.start,c.end,c.text]);

test('transcrição em Rust junta blocos, informa progresso e aceita pastas com acento',async t=>{
 const s=setup(t,385,'ok'),value=await s.start();
 assert.deepEqual(rows(value),cues);
 assert.equal(value.backend,'GPU Vulkan');
 const progress=s.events.filter(e=>e.event==='progress').map(e=>e.percent);
 assert.equal(progress.at(-1),100);
 assert.ok(progress.some(p=>p>0&&p<30),'progresso dentro do primeiro bloco');
 assert.deepEqual(progress,[...progress].sort((a,b)=>a-b));
 const [call]=s.calls();
 assert.deepEqual(call.inputs,['bloco-0.wav','bloco-1.wav','bloco-2.wav']);
 assert.equal(call.model,'modelo.bin');
 assert.equal(fs.readdirSync(s.dir).some(f=>/^bloco-|pedido|resultado/.test(f)),false);
});

test('falha da GPU repete na CPU e informa o motivo',async t=>{
 const s=setup(t,20,'sem-gpu'),value=await s.start();
 assert.equal(value.backend,'CPU (Vulkan indisponível)');
 assert.deepEqual(s.calls().map(c=>c.gpu),[true,false]);
 assert.match(s.events.find(e=>e.event==='gpu-failed').message,/DeviceLost.*Código de saída: 3/);
});

test('cancelar encerra o Whisper; retomar repete só os blocos que faltam',async t=>{
 const s=setup(t,385,'pausa');
 const first=s.start({batch:1});
 for(let i=0;i<300&&!(fs.existsSync(path.join(s.dir,'chamadas.jsonl'))&&s.calls().length===2);i++)await new Promise(r=>setTimeout(r,20));
 const pid=s.calls()[1].pid;
 process.kill(pid,0);
 s.task.controller.abort(new Error('Pausado'));stopVideoProcess(s.task.child);
 await assert.rejects(first,/Pausado/);
 let alive=true;
 for(let i=0;i<100&&alive;i++){try{process.kill(pid,0);await new Promise(r=>setTimeout(r,20))}catch{alive=false}}
 assert.equal(alive,false);
 // The JavaScript reader must accept the block saved by Rust.
 assert.equal(resumeChunks(s.request.checkpoint,'assinatura').get(0).cues[0].text,'Bloco 0');
 s.set('ok');s.task.controller=new AbortController();
 assert.deepEqual(rows(await s.start({batch:4})),cues);
 assert.deepEqual(s.calls().map(c=>c.inputs.length),[1,1,2]);
});

test('Rust retoma um ponto salvo pelo JavaScript',async t=>{
 const s=setup(t,385,'ok');
 resumeChunks(s.request.checkpoint,'assinatura').save(1,{backend:'CPU',cues:[{start:5,end:23,text:'Bloco 1'}]});
 const value=await s.start();
 assert.deepEqual(rows(value),cues);
 assert.equal(value.backend,'GPU Vulkan / CPU');
 assert.deepEqual(s.calls()[0].inputs,['bloco-0.wav','bloco-2.wav']);
});

test('bloco ilegível informa o número e preserva os demais; pedido inválido permite voltar ao JavaScript',async t=>{
 const s=setup(t,385,'ruim');
 await assert.rejects(s.start(),e=>e.whisper===true&&/bloco 2/.test(e.message));
 assert.ok(resumeChunks(s.request.checkpoint,'assinatura').get(0));
 await assert.rejects(s.start({duration:-1}),e=>!e.whisper);
});

test('Whisper sem resposta é encerrado pelo limite de tempo',async t=>{
 const s=setup(t,385,'pausa');
 await assert.rejects(s.start({batch:1,gpuExe:null,idleSeconds:2}),e=>e.whisper===true&&/Tempo limite/.test(e.message));
});

test('limpeza em Rust dá o mesmo resultado do JavaScript',async()=>{
 const {clean}=require('./speech-cache.cjs'),{cleanTranscript}=require('./video-analysis');
 // Fixed sequence: every run checks the same 40 transcripts.
 let seed=7;const random=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
 const phrases=['Ah, não!','ah não','É GOL… ção?','Oi','Você viu isso?','  Vamos  lá. '];
 let silence=0,repeats=0;
 for(let k=0;k<40;k++){
  const segments=[];let at=0,text=phrases[0];
  while(segments.length<60){
   if(!random(7))text=phrases[random(phrases.length)];
   const start=at+random(5)/10,end=start+.4+random(24)/10;
   segments.push({start,end,text});at=end;
  }
  const energy=Array.from({length:Math.ceil(at)-random(4)},()=>({peak:random(5)?.2:.0001}));
  const words=segments.flatMap(s=>{const middle=(s.start+s.end)/2;return [{start:s.start,end:middle,text:'a'},{start:middle,end:s.end,text:'b'}]});
  const loops=k%4!==0;
  for(const captions of [segments,words]){
   const expected=cleanTranscript(segments,captions,energy,loops);
   const actual=await clean(segments,captions,energy,loops,new AbortController().signal);
   assert.deepEqual(actual,expected);
   assert.equal(actual.captionSegments===actual.segments,captions===segments);
   silence+=actual.silence;repeats+=actual.repeats;
  }
 }
 assert.ok(silence>0&&repeats>0);
});

test('alinhamento em Rust usa uma chamada por lote e repete os tempos do JavaScript',async t=>{
 const {align}=require('./speech-cache.cjs'),{phraseWords}=require('./subtitle-tools');
 const s=setup(t,1,'ok');
 let seed=11;const random=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
 const words=['Não','é,','ação…','GTA','6,','já','online'];
 const expected=[],clips=[];
 for(let k=0;k<3;k++){
  const from=[12.54,0,100.1][k],to=from+30,phrases=[];let at=0;
  for(let p=0;p<8;p++){
   const start=at+random(9)*70,tokens=[{text:'[_BEG_]',t_dtw:-1}];let text='',time=start;
   for(let w=0;w<1+random(9);w++){
    const word=words[random(words.length)];text+=' '+word;time+=random(60)*10;
    // Phrase 5 has no valid times and must be divided by letters.
    tokens.push({text:' '+word.slice(0,2),t_dtw:p===5?-1:time/10},{text:word.slice(2),t_dtw:time/10});
   }
   at=time+random(3)*400;
   phrases.push({offsets:{from:start,to:at},text,tokens});
  }
  phrases.push({offsets:{from:at,to:at},text:' vazia',tokens:[]});
  const input=path.join(s.dir,'corte-'+k+'.wav');fs.writeFileSync(input,'x');
  // Whisper can split a letter between tokens, which leaves invalid UTF-8.
  const bytes=Buffer.from(JSON.stringify({transcription:k===2?[]:phrases}));
  const mark=bytes.indexOf(Buffer.from('" Nã"'));if(mark>0)bytes[mark+4]=0xff;
  fs.writeFileSync(path.join(s.dir,'corte-'+k+'.wav.saida'),bytes);
  const rows=[];
  if(k!==2)for(const p of phrases){
   if(p.offsets.to<=p.offsets.from)continue;
   rows.push(...phraseWords({start:p.offsets.from/1000,end:p.offsets.to/1000,text:p.text.trim(),tokens:p.tokens},from,to,rows.at(-1)?.end));
  }
  expected.push(rows);clips.push({input,output:path.join(s.dir,'corte-'+k),from,to});
 }
 const {model,useGpu,gpuExe,cpuExe,options}=s.request;
 const result=await align({dir:s.dir,model,useGpu,gpuExe,cpuExe,options,clips},run,s.task,e=>s.events.push(e));
 assert.ok(expected[0].length>10);
 assert.deepEqual(result,expected);
 assert.equal(s.calls().length,1);
 assert.deepEqual(s.calls()[0].inputs,['corte-0.wav','corte-1.wav','corte-2.wav']);
 assert.equal(s.events.find(e=>e.event==='backend').confirmed,true);
});

test('alinhamento repete na CPU e recusa saída ilegível',async t=>{
 const {align}=require('./speech-cache.cjs'),s=setup(t,1,'sem-gpu');
 const {model,useGpu,gpuExe,cpuExe,options}=s.request;
 const clip=n=>{const input=path.join(s.dir,'c-'+n+'.wav');fs.writeFileSync(input,'x');return {input,output:path.join(s.dir,'c-'+n),from:0,to:30}};
 const request={dir:s.dir,model,useGpu,gpuExe,cpuExe,options,clips:[clip(0),clip(1)]};
 const start=()=>align(request,run,s.task,e=>s.events.push(e));
 assert.deepEqual((await start()).map(w=>w.length),[2,2]);
 assert.deepEqual(s.calls().map(c=>c.gpu),[true,false]);
 s.set('ruim');await assert.rejects(start());
 assert.equal(fs.readdirSync(s.dir).some(f=>/pedido|resultado/.test(f)),false);
});
