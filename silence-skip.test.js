'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const S=require('./silence-skip');
const log='[silencedetect] silence_start: 20.0\n[silencedetect] silence_end: 45.0 | silence_duration: 25.0\nsilence_start: 60\nsilence_end: 63.2 | x\nsilence_start: 90';
test('só silêncio longo sai, com folga dos dois lados',()=>{
  assert.deepEqual(S.keep(log,110),[{start:0,end:20.5},{start:44.5,end:60.5},{start:62.7,end:90.5}]);
  assert.equal(S.keep('silence_start: 10\nsilence_end: 14',600),null,'pouco silêncio não compensa mexer no áudio');
  assert.equal(S.keep('',600),null);
  assert.equal(S.keep('silence_start: 0',600),null,'áudio todo mudo segue o caminho normal');
});
test('cada palavra volta ao tempo exato, sem atravessar o silêncio',()=>{
  const parts=S.keep(log,110);
  const words=S.restore([{start:1,end:1.4,text:'a'},{start:20.3,end:21.1,text:'b'},{start:21,end:21.5,text:'c'},{start:40,end:41,text:'d'}],parts);
  assert.deepEqual(words.map(w=>[w.start,w.end]),[[1,1.4],[44.5,45.1],[45,45.5],[66.2,67.2]]);
  assert.ok(words.every((w,i)=>w.end>w.start&&(!i||w.start>=words[i-1].start)));
});
test('o áudio enxuto tem exatamente os pedaços que ficam',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-silencio-')),a=path.join(dir,'a.wav'),b=path.join(dir,'b.wav');
  const pcm=Buffer.alloc(16000*2*4);for(let i=0;i<64000;i++)pcm.writeInt16LE(Math.floor(i/16000)+1,i*2);
  const list=Buffer.from('LIST\x04\0\0\0INFO','latin1'),head=Buffer.alloc(36+list.length+8);head.write('RIFF');head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(16000,24);head.writeUInt32LE(32000,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);list.copy(head,36);head.write('data',36+list.length);head.writeUInt32LE(pcm.length,40+list.length);
  fs.writeFileSync(a,Buffer.concat([head,pcm]));
  S.condense(a,b,[{start:0,end:1},{start:3,end:4}]);
  const out=fs.readFileSync(b);assert.equal(out.length,44+64000);assert.equal(out.readUInt32LE(40),64000);assert.equal(out.readInt16LE(44),1);assert.equal(out.readInt16LE(44+32000),4);
  fs.rmSync(dir,{recursive:true,force:true});
});
test('só entra em PC sem placa',()=>{
  const s=fs.readFileSync('server.js','utf8');
  assert.match(s,/splitWords && !whisperGpu\(enhancements\)\.useVulkan/);
  assert.match(require('./package.json').build.files.join(),/silence-skip\.js/);
});
