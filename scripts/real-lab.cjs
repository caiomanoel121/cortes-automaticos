'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'lab-video-'));
if(process.argv[4])fs.copyFileSync(path.join(process.argv[4],'speech-v1.sqlite'),path.join(root,'speech-v1.sqlite'));
const app=path.resolve(process.env.LAB_STAGE||'release/tauri-stage12');
const env=process.env;
Object.assign(env,{CORTES_APP_DATA:root,CORTES_LAB:'1',CORTES_PORT:'0',CORTES_EMBEDDED:'1',CORTES_TOOLS_DIR:path.join(app,'tools'),CORTES_VIDEOS_DIR:path.join(root,'videos'),CORTES_LEGACY_CAPTIONS:path.join(env.APPDATA,'cortes-automaticos/workspace/caption-models'),OLLAMA_MODELS:path.join(env.LOCALAPPDATA,'br.cortesautomaticos.lab2/models'),OLLAMA_INSTALL_DIR:path.join(env.LOCALAPPDATA,'br.cortesautomaticos.lab/ollama')});
globalThis.CORTES_SESSION_TOKEN=require('node:crypto').randomUUID();
let server;
async function test(){
 await require(path.join(app,'lab-bridge.cjs')).handle('getStorageSettings',[],null);
 server=require(path.join(app,'server.js'));
 await require('node:events').once(server,'listening');
 server.selectLocalVideo(path.resolve(process.argv[2]));
 const origin='http://127.0.0.1:'+server.address().port;
 const api=async(route,body)=>{
 const r=await fetch(origin+'/api/'+route,body?{method:'POST',headers:{'content-type':'application/json','X-Cortes-Token':globalThis.CORTES_SESSION_TOKEN},body:JSON.stringify(body)}:{});
 const v=await r.json();if(!r.ok)throw Error(v.error);return v};
 const start=performance.now();
 await api('generate',{source:'file',count:1,durationMode:'fixed',duration:20,format:'vertical',quality:{mode:process.argv[3]==='maximum'?'maximum':'normal'},reviewBeforeExport:true,trashOriginal:false,signals:{audio:true}});
 let phase='';
 for(let i=0;i<Number(process.env.LAB_LIMIT||240);i++){
 await new Promise(r=>setTimeout(r,1000));
 const {job}=await api('status');
 if(job.phase!==phase){phase=job.phase;console.log(phase,Math.round(performance.now()-start))}
 if(phase==='error')throw Error(job.message);
 if(phase==='review'){
 await new Promise(r=>setTimeout(r,400));
 const ok=fs.existsSync(path.join(root,'face/yunet.onnx'));
 console.log({ctx:job.diagnostics.rankingContext,load:job.diagnostics.ollamaLoadNs,warm:job.diagnostics.modelPrepared,tokens:job.diagnostics.tokens,compact:job.diagnostics.compactRanking,asr:job.diagnostics.whisperSpeech,face:ok,ranking:job.diagnostics.rankingMode,model:server.labModel(),engine:job.diagnostics.whisperBackend,count:job.draft.clips?.length||job.draft.proposals?.length});
 if(process.argv[3]==='maximum'&&!job.diagnostics.rankingMode?.includes('contextual'))throw Error('revisão ausente');
 if(process.argv[4]&&!job.diagnostics.whisperBackend?.includes('cache'))throw Error('cache ausente');
 const selected=job.draft.clips||job.draft.proposals;
 if(!selected?.length)throw Error('Sem cortes');
 console.log('Sugestão',selected[0].start,selected[0].end,selected[0].title,selected[0].aiScore);
 if(!ok||server.labModel()!=='qwen3.5:9b')throw Error('integração');
 return;
 }
 }
 throw Error('timeout');
}
test().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>{if(server){server.close();server.closeAllConnections();server.stopOllama()}console.log('Teste isolado em',root)});
