'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {script,handle}=require('./lab-bridge.cjs');
const data=process.env.CORTES_APP_DATA;
const log=msg=>fs.appendFileSync(path.join(data,'logs','desktop.log'),new Date().toISOString()+' '+msg+'\n');
async function start(){
 fs.mkdirSync(path.join(data,'logs'),{recursive:true});
 console.log=()=>{};
 const token=crypto.randomBytes(32).toString('hex');
 globalThis.CORTES_SESSION_TOKEN=token;
 process.env.CORTES_EMBEDDED='1';
 process.env.CORTES_PORT='0';
 process.env.CORTES_LAB='1';
 if(process.env.APPDATA)process.env.CORTES_LEGACY_CAPTIONS=path.join(process.env.APPDATA,'cortes-automaticos','workspace','caption-models');
 process.env.CORTES_TOOLS_DIR=path.join(__dirname,'tools');
 process.env.OLLAMA_MODELS=path.join(data,'models');
 process.env.OLLAMA_INSTALL_DIR=path.join(data,'ollama');
 const prior=path.join(path.dirname(data),'br.cortesautomaticos.lab');
 const legacy=path.join(prior,'ollama','ollama.exe');
 if(fs.existsSync(legacy))process.env.CORTES_REUSE_EXE=legacy;
 if(fs.existsSync(path.join(prior,'models')))process.env.CORTES_PRIOR_MODELS=path.join(prior,'models');
 await handle('getStorageSettings',[],null);
 const server=require('./server');
 if(fs.existsSync(path.join(__dirname,'hardware.exe'))){
   const diag=require('./diagnostics.cjs');
   diag.start(server);
   process.stdin.once('end',diag.watch(server));
   process.stdin.once('end',diag.interrupt);
 }
 server.once('listening',()=>{
   const port=server.address().port;
   const origin='http://127.0.0.1:'+port;
   const init=`if(window.top===window&&location.origin===${JSON.stringify(origin)}&&location.pathname==='/'){
    window.labToken='${token}';
    window.labCall=async(action,args=[])=>{
     const r=await fetch('/api/lab',{method:'POST',headers:{'X-Cortes-Token':window.labToken,'Content-Type':'application/json'},body:JSON.stringify({action,args})});
     const payload=await r.json();
     if(!r.ok)throw Error(payload.error);
     return payload.value;
    };
    ${script}
    window.addEventListener('error',e=>window.labCall('uiError',[String(e.lineno)]).catch(()=>{}));
    window.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{
     if(window.pilotUI&&window.cortesEditor&&document.querySelector('#create-form')&&document.querySelector('#quality-mode')&&document.querySelector('#lab-diag'))window.labCall('uiReady').catch(()=>{});
    },750));
   }`;
   process.stdout.write(JSON.stringify([port,init])+'\n');
 });
 process.stdin.resume();
 process.stdin.once('end',()=>{
   server.close(()=>process.exit(0));
   server.closeAllConnections();
   setTimeout(()=>process.exit(0),2000).unref();
 });
}
start().catch(e=>{log('Falha ao abrir '+e.name+' '+e.code+' '+e.message);process.exit(1)});
