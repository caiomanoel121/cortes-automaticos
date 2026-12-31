'use strict';
// Sem placa de vídeo, cada segundo de áudio custa caro. Silêncios longos saem do áudio que vai
// para a transcrição, e cada palavra volta ao tempo original por conta exata.
const fs=require('node:fs');
const LONG=3,PAD=.5,RATE=32000;
const round=value=>Math.round(value*1000)/1000;
function keep(log,duration){
  const parts=[];let from=0,start=null,removed=0;
  const drop=(a,b)=>{
    a=round(a?a+PAD:0);b=round(b);
    if(b-a<LONG-2*PAD)return;
    if(a>from)parts.push({start:from,end:a});
    removed+=b-a;from=b;
  };
  for(const [,kind,value] of String(log).matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)){
    if(kind==='start')start=Math.max(0,Number(value));
    else if(start!==null){drop(start,Number(value)-PAD);start=null}
  }
  if(start!==null)drop(start,duration);
  if(from<duration)parts.push({start:from,end:duration});
  return parts.length&&removed>=15&&removed>=duration*.1?parts:null;
}
function restore(rows,parts){
  let at=0;const map=parts.map(part=>{const base=at;at+=part.end-part.start;return {...part,base,until:at}});
  return rows.map(row=>{
    const middle=(row.start+row.end)/2,part=map.find(p=>middle<p.until)||map.at(-1),move=part.start-part.base;
    const start=Math.max(part.start,row.start+move);
    return {...row,start:round(start),end:round(Math.max(start+.01,Math.min(part.end,row.end+move)))};
  });
}
function condense(source,target,parts){
  const input=fs.openSync(source,'r');let output;
  try{
    const head=Buffer.alloc(65536),got=fs.readSync(input,head,0,head.length,0);
    let at=12,size=0;
    while(at+8<=got&&head.toString('latin1',at,at+4)!=='data')at+=8+head.readUInt32LE(at+4);
    if(at+8>got)throw Error('Áudio sem dados.');
    at+=8;size=fs.fstatSync(input).size-at;
    const header=Buffer.alloc(44);
    header.write('RIFF');header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
    header.writeUInt32LE(16000,24);header.writeUInt32LE(RATE,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);
    output=fs.openSync(target,'w');fs.writeSync(output,header);
    const buffer=Buffer.alloc(1<<20);let total=0;
    for(const part of parts){
      let pos=Math.round(part.start*16000)*2;const end=Math.min(size,Math.round(part.end*16000)*2);
      while(pos<end){const n=fs.readSync(input,buffer,0,Math.min(buffer.length,end-pos),at+pos);if(!n)break;fs.writeSync(output,buffer,0,n);pos+=n;total+=n}
    }
    header.writeUInt32LE(36+total,4);header.writeUInt32LE(total,40);fs.writeSync(output,header,0,44,0);
  }finally{fs.closeSync(input);if(output!==undefined)fs.closeSync(output)}
}
// ffmpeg(args,onLine). O limite acompanha o volume: em gravação baixa, fala baixa não vira silêncio.
async function prepare(audio,target,duration,ffmpeg){
  let log='';const peakLog=[];
  await ffmpeg(['-hide_banner','-i',audio,'-af','volumedetect','-f','null','-'],line=>peakLog.push(line));
  const peak=Number(peakLog.join('\n').match(/max_volume:\s*(-?[\d.]+)/)?.[1]);
  if(!Number.isFinite(peak))return null;
  await ffmpeg(['-hide_banner','-i',audio,'-af',`silencedetect=noise=${Math.min(-45,peak-38)}dB:d=${LONG}`,'-f','null','-'],line=>{log+=line+'\n'});
  const parts=keep(log,duration);
  if(parts)condense(audio,target,parts);
  return parts;
}
module.exports={keep,restore,condense,prepare};
