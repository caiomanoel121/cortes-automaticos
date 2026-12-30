const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lab-fresh-'));
const cwd=path.resolve(process.argv[2]||'release/tauri-stage12');
async function check(){
 const child=spawn(path.join(cwd,'tools/node.exe'),['lab-host.cjs'],{cwd,windowsHide:true,env:{...process.env,APPDATA:root,CORTES_APP_DATA:root,CORTES_VIDEOS_DIR:path.join(root,'videos')}});
 const ended=once(child,'exit');
 try{
 const [line]=await once(require('node:readline').createInterface({input:child.stdout}),'line');
 const [port,script]=JSON.parse(line);
 const token=script.match(/labToken='([a-f0-9]{64})'/)[1];
 async function call(action){
 const res=await fetch('http://127.0.0.1:'+port+'/api/lab',{method:'POST',headers:{'X-Cortes-Token':token,'Content-Type':'application/json'},body:JSON.stringify({action,args:[]})});
 assert.equal(res.status,200);return (await res.json()).value;
 }
 assert.equal((await call('getVideoEnhancements')).whisperVulkan,true);
 assert.equal((await call('getAiPerformance')).profile,'fast');
 for(let i=0;i<120;i++){
 const state=await call('diagnostics');
 if(state.phase==='done'){
 assert.ok(state.hardware.cpu);
 assert.equal(state.tests.find(t=>t.name==='Whisper · Vulkan').status,'skipped');
 assert.ok(state.tests.find(t=>t.name==='IA local · qwen3.5:9b'&&t.status==='skipped'));
 console.log(state.recommendation,state.updatedAt);
 return state.updatedAt;
 }
 assert.equal(state.phase,'running');await new Promise(r=>setTimeout(r,500));
 }
 throw Error('timeout');
 }finally{child.stdin.end();await ended}
}
(async()=>{try{assert.equal(await check(),await check()); console.log('Cache OK')}finally{fs.rmSync(root,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
