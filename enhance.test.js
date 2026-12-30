const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const FX=require('./clip-effects'),R=require('./clip-render-effects');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const fx=extra=>FX.normalize(extra,{start:0,end:2});
const video=extra=>{const parts=[];const out=R.videoGraph(parts,'[0:v]',fx(extra),{horizontal:false,seconds:2,ranges:[{start:0,end:2,outputStart:0}],clipStart:0,layers:[]});return parts.join(';')+String(out)};
const audio=extra=>R.audioGraph(fx(extra),2,[{start:0,end:2,outputStart:0}],0);
test('melhorar: desligado não muda nada',()=>{
  assert.equal(FX.isEdited(fx({})),false);assert.equal(audio({}),'');assert.doesNotMatch(video({}),/unsharp|noise|deflicker|eq=/);
});
test('melhorar imagem: soma aos ajustes da pessoa sem trocar os valores dela',()=>{
  const on=fx({enhanceImage:true,enhanceLight:6,contrast:120,warmth:50});
  assert.equal(on.contrast,120);assert.ok(FX.hasVisual(on));
  assert.deepEqual(FX.color(on),{brightness:.06,contrast:1.272,saturation:1.08,tint:[.075,0,-.075]});
  assert.equal(FX.color(fx({enhanceLight:6})).brightness,0);
  assert.match(video({enhanceImage:true}),/unsharp/);
  const plain=FX.withoutEnhance(on);assert.equal(plain.enhanceImage,false);assert.equal(plain.contrast,120);assert.equal(plain.warmth,50);
});
test('melhorar áudio: liga ruído, voz e volume juntos; equalizador tem opções prontas',()=>{
  const all=audio({enhanceAudio:true});assert.match(all,/afftdn/);assert.match(all,/highpass/);assert.match(all,/acompressor/);
  assert.equal(audio({enhanceAudio:true,denoise:true,voice:true,normalizeAudio:true}),all);
  assert.equal(fx({eq:'nada'}).eq,'flat');assert.notEqual(audio({eq:'bass'}),audio({eq:'bright'}));assert.ok(FX.isEdited(fx({eq:'bass'})));
  assert.equal(FX.withoutEnhance(fx({enhanceAudio:true,denoise:true,eq:'bass'})).denoise,false);
});
test('luz automática: clareia o escuro, segura o claro e não exagera',()=>{
  const frame=v=>new Uint8ClampedArray(Array.from({length:400},(_,i)=>i%4===3?255:v));
  assert.ok(FX.autoLight(frame(50))>4);assert.equal(FX.autoLight(frame(115)),0);assert.ok(FX.autoLight(frame(230))<0);
  assert.ok(FX.autoLight(frame(0))<=15);assert.ok(FX.autoLight(frame(255))>=-15);
});
test('FFmpeg de verdade: aceita todos os ajustes de imagem e de som',noTool,()=>{
  const parts=[],all=fx({enhanceImage:true,enhanceLight:5,sharpen:80,grain:60,deflicker:true,warmth:-40});
  let out=R.videoGraph(parts,'[0:v]',all,{horizontal:false,seconds:1,ranges:[{start:0,end:1,outputStart:0}],clipStart:0,layers:[]});
  if(typeof out!=='string')out='[v]';
  const label=/\[([a-z\d]+)\]$/.exec(parts.at(-1))[0];
  for(const eq of FX.eqs.map(([id])=>id)){
    const run=spawnSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=108x192:r=30:d=1','-f','lavfi','-i','sine=duration=1','-filter_complex',parts.join(';')+';[1:a]'+(audio({eq,enhanceAudio:true}))+'[a]','-map',label,'-map','[a]','-f','null','-'],{encoding:'utf8'});
    assert.equal(run.status,0,eq+run.stderr);
  }
});
