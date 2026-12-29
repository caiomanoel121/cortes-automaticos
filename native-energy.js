'use strict';
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const path=require('node:path');
const fs=require('node:fs');
const run=promisify(execFile);
const binary=process.env.CORTES_LAB==="1" ? path.join(__dirname,"cortes-engine.exe") : path.join(process.resourcesPath && __dirname.includes('app.asar') ?
  process.resourcesPath : path.join(__dirname,'motor','target','release'),'cortes-engine.exe');

async function nativeEnergy(file,signal){
  signal?.throwIfAborted();
  if(!fs.existsSync(binary))return null;
  const {stdout}=await run(binary,[file],{windowsHide:true,signal,timeout:180000,maxBuffer:32*1024*1024});
  const rows=JSON.parse(stdout);
  if(!Array.isArray(rows)||!rows.every((r,i)=>r.second===i&&
    [r.rms,r.peak,r.burst].every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('Invalid energy data');
  return rows;
}
module.exports={nativeEnergy,binary};
