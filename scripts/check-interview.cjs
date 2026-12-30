'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'verify-speaker-'));
process.env.CORTES_APP_DATA=temp;
const file=path.resolve(process.argv[2]);
const {track}=require('../release/tauri-stage12/face.cjs');
// Manually sampled face positions for the 73.56s wide interview, excluding transitions.
const windows=[[0,1.75,.42,.66],[2.5,6.5,.11,.34],[7.5,22,.30,.58],[25.5,30,.42,.67]];
(async()=>{
 const start=performance.now();
 const points=await track({file,from:0,to:30,ffmpeg:path.resolve('tools/ffmpeg.exe'),signal:new AbortController().signal});
 console.log('points',points.length,'ms',Math.round(performance.now()-start));
 for(const [a,b,x,y] of windows){
 const p=points.filter(([t])=>t>=a&&t<b);
 console.log(a,b,'samples',p.length,'inside',p.filter(([,h])=>h>=x&&h<=y).length,'x',p.map(([,h])=>h.toFixed(2)).join(' '));
 }
})().finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
