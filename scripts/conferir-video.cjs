// Confere a exportação com vários trechos num vídeo sintético: cada quadro tem um brilho e cada segundo tem um tom.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {execFileSync} = require('node:child_process');
const clipTime = require('../clip-time'), sources = require('../clip-source');
const ffmpeg = path.join(__dirname,'..','tools','ffmpeg.exe');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'cortes-conferir-'));
const ff = args => execFileSync(ffmpeg,['-v','error',...args],{windowsHide:true,cwd:dir,maxBuffer:1e8});
const tone = second => 300+200*second;

(async () => {
  try {
    ff(['-f','lavfi','-i',"nullsrc=s=64x64:r=10:d=6,geq=lum='20+3*N':cb=128:cr=128",
      '-f','lavfi','-i','aevalsrc=sin(2*PI*(300+200*floor(t))*t):s=16000:d=6','-c:v','libx264','-crf','1','-c:a','aac','fonte.mp4']);
    const clip = {id:1,start:0,end:6,pieces:[{id:'a',start:4,end:5.5},{id:'b',start:1,end:2.5},{id:'c',start:3,end:4}]};
    const keep = clipTime.keep(clip);
    const plan = await sources.prepare({file:'fonte.mp4',clipStart:0,keep,folder:dir,base:'x',ffmpeg,runVideo:async (_,args) => ff(args)});
    ff([...plan.before,'-filter_complex',sources.trimParts(plan.cuts).join(';'),'-map','[vc]','-map','[ac]','-c:v','libx264','-crf','1','-c:a','aac','saida.mp4']);
    for (const at of [.25,1.25,1.75,2.75,3.25,3.75]) {
      const piece = keep.find(part => at >= part.outputStart && at < part.outputStart+part.end-part.start);
      const source = piece.start+at-piece.outputStart;
      const luma = ff(['-ss',String(at-.05),'-i','saida.mp4','-frames:v','1','-vf','scale=1:1','-pix_fmt','gray','-f','rawvideo','-'])[0];
      // A saída em cinza usa a faixa inteira (0–255); volta para 16–235.
      const frame = (luma*219/255+16-20)/3;
      assert.ok(Math.abs(frame-source*10) <= 1,`imagem em ${at}s: quadro ${frame.toFixed(1)}, esperado ${(source*10).toFixed(1)}`);
      const raw = ff(['-ss',String(at-.1),'-t','0.2','-i','saida.mp4','-vn','-ac','1','-ar','16000','-f','s16le','-']);
      const samples = new Int16Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length));
      let crossings = 0;
      for (let i = 1; i < samples.length; i++) if (samples[i-1] < 0 && samples[i] >= 0) crossings++;
      const heard = crossings/(samples.length/16000);
      assert.ok(Math.abs(heard-tone(Math.floor(source))) <= 25,`som em ${at}s: ${heard.toFixed(0)} Hz, esperado ${tone(Math.floor(source))} Hz`);
      console.log(`${at}s: quadro ${Math.round(frame)}, ${Math.round(heard)} Hz`);
    }
    console.log('Imagem e som conferem.');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
