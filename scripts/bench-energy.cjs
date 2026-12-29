const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {nativeEnergy}=require('../native-energy');
const {scanJs}=require('../audio-hooks');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-'));
 const file=path.join(dir,'áudio teste.wav');
 try{
 const pcm=Buffer.alloc(32000);
 for(let i=0;i<16000;i++)pcm.writeInt16LE((i*137%65536)-32768,i*2);
 const results=[];
 for(const minutes of [10,30,60,120]){
 const n=minutes*60;
 const header=Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000','hex');
 header.writeUInt32LE(36+n*32000+9000,4);header.writeUInt32LE(n*32000+9000,40);
 const fd=fs.openSync(file,'w');
 try{fs.writeSync(fd,header);for(let i=0;i<n;i++)fs.writeSync(fd,pcm);fs.writeSync(fd,pcm,0,9000)}finally{fs.closeSync(fd)}
 const times=[[],[]];let error=0;
 for(let pass=0;pass<4;pass++){
 const rows=[];
 for(const idx of pass%2?[1,0]:[0,1]){
 const start=performance.now();rows[idx]=await [scanJs,nativeEnergy][idx](file);
 times[idx].push(Math.round(performance.now()-start));
 }
 assert.equal(rows[1].length,n+1);
 rows[0].forEach((r,i)=>{for(const k of Object.keys(r))error=Math.max(error,Math.abs(r[k]-rows[1][i][k]))});
 assert.ok(error<1e-12,JSON.stringify([error,rows[0][0],rows[1][0],rows[0].at(-1),rows[1].at(-1)]));
 }
 results.push({minutes,js_ms:times[0],rust_ms:times[1],error});
 }
 console.log(JSON.stringify(results,null,2));
 }finally{fs.unlinkSync(file);fs.rmdirSync(dir)}
}
main().catch(e=>{console.error(e);process.exitCode=1});


