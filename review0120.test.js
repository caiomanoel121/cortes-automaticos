const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const FX=require('./clip-effects'),R=require('./clip-render-effects'),S=require('./clip-source'),ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
const fx=extra=>FX.normalize(extra,{start:0,end:2}),src=name=>fs.readFileSync(name,'utf8').replace(/\r/g,'');
test('revisão 0.12.0: luz piscando é corrigida por trecho, sem clarão no corte',noTool,()=>{
  const parts=R.steady(S.trimParts([{start:0,end:1},{start:1,end:2}]),fx({deflicker:true}));assert.equal(parts.filter(p=>/deflicker/.test(p)).length,2);
  const px=execFileSync(ffmpeg,['-v','error','-f','lavfi','-i',"color=c=black:s=32x32:r=30:d=2,format=yuv420p,geq=lum='if(lt(T,1),40,200)':cb=128:cr=128",'-f','lavfi','-i','anullsrc=d=2','-filter_complex',parts.join(';').replaceAll('[0:a]','[1:a]')+';[ac]anullsink;[vc]scale=1:1,format=gray[o]','-map','[o]','-f','rawvideo','-']);
  assert.ok(Math.abs(px[2]-px[28])<4,`${px[2]} ${px[28]}`);assert.ok(px[33]-px[28]>120);
  assert.deepEqual(R.steady(['[0:v]trim=start=0[v0]'],fx({})),['[0:v]trim=start=0[v0]']);
});
test('revisão 0.12.0: nitidez e granulado entram antes do título e das barras',()=>{
  const on=fx({sharpen:50,grain:50}),parts=[];
  assert.match(R.texture(on).join(),/unsharp.*noise/);assert.deepEqual(R.texture(fx({})),[]);
  R.videoGraph(parts,'[p]',on,{horizontal:false,seconds:2,ranges:[{start:0,end:2,outputStart:0}],clipStart:0,layers:[],textured:true});assert.doesNotMatch(parts.join(),/noise|unsharp/);
  assert.match(src('server.js'),/\[\.\.\.texture,\.\.\.effects/);
});
test('revisão 0.12.0: luz automática ignora o preto e não vale para outros cortes',()=>{
  const frame=v=>new Uint8ClampedArray(Array.from({length:400},(_,i)=>i%4===3?255:v));
  assert.equal(FX.autoLight(frame(0)),0);const bars=frame(0);bars.set(frame(115).slice(0,200));assert.equal(FX.autoLight(bars),0);assert.ok(FX.autoLight(frame(30))<=10);
  assert.match(src('clip-editor.js'),/enhanceLight:0/);assert.equal(FX.withoutEnhance(fx({stabilize:true})).stabilize,false);
});
test('revisão 0.12.0: redução de ruído não atrasa o som',noTool,()=>{
  const filter=R.audioGraph(fx({denoise:true}),2,[{start:0,end:2,outputStart:0}],0);
  const raw=execFileSync(ffmpeg,['-v','error','-f','lavfi','-i',"aevalsrc='if(between(t,1,1.01),0.8*sin(2*PI*1000*t),0)':d=2:s=48000",'-af',filter,'-f','s16le','-']);
  const wave=new Int16Array(raw.buffer,raw.byteOffset,raw.length>>1);let top=0;for(let i=0;i<wave.length;i++)if(Math.abs(wave[i])>Math.abs(wave[top]))top=i;
  assert.ok(Math.abs(top/48000-1.005)<.012,String(top/48000));assert.ok(Math.abs(wave.length-96000)<50,String(wave.length));
});
test('revisão 0.12.0: comparação que falha não apaga o resultado na tela',()=>{
  const code=src('server.js'),at=code.indexOf('async function previewResult('),body=code.slice(at,code.indexOf('\n}\n',at));
  assert.ok(body.indexOf('lastResult = {id')>body.indexOf('studio5.processClip'));
});
