'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const file=path.resolve(process.argv[2]);
const ffmpeg=path.resolve('tools/ffmpeg.exe');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'speaker-lab-'));
process.env.CORTES_APP_DATA=root;
async function bench(){
 const face=require(path.resolve('release/tauri-stage'+Number(process.argv[3]),'face.cjs'));
 for(let i=0;i<3;i++){
 const start=performance.now();
 const points=await face.track({file,from:0,to:20,ffmpeg,signal:new AbortController().signal});
 console.log({version:process.argv[3],run:i,points:points.length,ms:Math.round(performance.now()-start)});
 }
}
bench().finally(()=>fs.rmSync(root,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
