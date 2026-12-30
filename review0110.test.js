const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const src=name=>fs.readFileSync(name,'utf8').replace(/\r/g,'');
test('revisão 0.11.0: a edição de um projeto exportado leva a narração e o som separado',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-reabre-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const code=src('server.js'),at=code.indexOf('function reopenForEditing('),box={path,fs,mediaFileExists:f=>!!f&&fs.existsSync(f),randomUUID:()=>'novo',EDITOR_ASSETS:path.join(dir,'midias'),structuredClone,Error,Set,Map,Object,
    editorEffects:require('./clip-effects'),fullVideo:()=>true,segmentVideo:()=>null,editorAsset:(id,a)=>path.join(dir,'midias',id,a+'.webp'),projects:{save(){}}};
  vm.runInNewContext(code.slice(at,code.indexOf('\n}\n',at)+2)+';out=reopenForEditing',box);
  const video=path.join(dir,'originais','v.mp4'),voice=path.join(dir,'midias','velho','narracao-1.m4a'),music=path.join(dir,'fora.mp3');
  for(const f of [video,voice,music]){fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'x')}
  const record=box.out({id:'velho',archive:dir,video,meta:{title:'a'},input:{},completed:[],proposals:[{id:1}],result:{},trackSources:{a:video,b:voice,c:music,d:path.join(dir,'sumiu.mp3')}});
  fs.rmSync(video);fs.rmSync(path.join(dir,'midias','velho'),{recursive:true});
  assert.ok(fs.existsSync(record.trackSources.a));assert.ok(fs.existsSync(record.trackSources.b));assert.equal(record.trackSources.c,music);assert.equal(record.trackSources.d,path.join(dir,'sumiu.mp3'));
});
function voice(over={}){
  const nodes={},say=[],put=[],timers=new Map();let n=0,saved=0;
  const el=id=>nodes[id]??={hidden:true,set textContent(v){this.text=v;say.push(v)},get textContent(){return this.text}};
  class Recorder{constructor(){box.rec=this;this.state='inactive'}start(){this.state='recording';this.onstart()}stop(){this.state='inactive';this.ondataavailable({data:{size:9}});this.onstop()}}
  const events={},clips=[{id:1},{id:2}];
  const box={rec:null,$:el,draftProject:{id:'p',clips},draftIndex:0,draftSubmitting:false,draftVideo:{paused:true,muted:false,pause(){},play:async()=>{},addEventListener(){}},
    document:{addEventListener(){}},navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}},MediaRecorder:Recorder,Blob:class{constructor(p){this.size=p.length}async arrayBuffer(){return new ArrayBuffer(4)}},
    performance:{now:()=>0},addEventListener:(k,f)=>{events[k]=f},setTimeout:(f,_ms,a)=>{timers.set(++n,()=>f(a));return n},clearTimeout:i=>timers.delete(i),setInterval:f=>{timers.set(++n,f);return n},clearInterval:i=>timers.delete(i),
    api:async()=>({}),window:{cortesSecure:{saveNarration:async()=>{saved++;return{asset:'a',name:'N',duration:1}}},trackStudio:{rewind(){box.rewound=true},outputTime:()=>3,put:(...a)=>{put.push(a);return over.put??true}}}};
  vm.runInNewContext(src('voice-view.js'),box);
  const wait=()=>new Promise(r=>setImmediate(r));
  return {box,nodes,put,say,timers,events,saved:()=>saved,wait,async start(){nodes['#record-voice'].onclick();await wait();for(let i=0;i<3;i++){const [id,f]=[...timers].at(-1);timers.delete(id);f()}await wait()}};
}
test('revisão 0.11.0: microfone desligado no meio guarda o que já foi gravado e libera o próximo',async()=>{
  const v=voice();await v.start();assert.equal(v.box.rewound,true);v.box.rec.stop();await v.wait();await v.wait();
  assert.equal(v.saved(),1);assert.equal(v.put.length,1);assert.equal(v.timers.size,0);
  v.box.draftIndex=1;await v.start();assert.equal(v.box.rec.state,'recording');
});
test('revisão 0.11.0: trocar de corte ou fechar guarda a narração no corte certo; cancelar descarta',async()=>{
  const v=voice();await v.start();v.box.draftIndex=1;for(const f of [...v.timers.values()])f();await v.wait();await v.wait();
  assert.equal(v.put.length,1);assert.equal(v.put[0][3].clipId,1);
  const c=voice();await c.start();c.nodes['#voice-cancel'].onclick();await c.wait();assert.equal(c.saved(),0);
  const d=voice();await d.start();let kept=false;d.events.beforeunload({preventDefault(){kept=true}});await d.wait();assert.equal(kept,true);assert.equal(d.saved(),1);
  const e=voice({put:false});await e.start();e.nodes['#voice-stop'].onclick();await e.wait();await e.wait();assert.ok(!e.say.includes('Narração adicionada.'));
});
test('revisão 0.11.0: cor da palavra usa o tempo alinhado também na exportação',()=>{
  assert.equal((src('server.js').match(/studio5\.processClip\(\{file:mp4,srt,clip:\{\.\.\.c,captionAlternative\}/g)||[]).length,2);
});
test('revisão 0.11.0: narração do corte também abaixa a música da montagem',()=>{
  const {voices}=require('./duck');
  assert.deepEqual(voices([{voice:true,start:1,end:5,asset:'x'},{voice:true,muted:true,start:0,end:9},{start:0,end:9}],4),[[1,4]]);
  assert.match(src('timeline-render.js'),/voices\(/);assert.match(src('tracks-ui.js'),/voices\(/);
});
