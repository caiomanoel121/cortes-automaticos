const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync,execFile}=require('node:child_process');
const FX=require('./clip-effects'),R=require('./test-fixtures/render-args.cjs'),V=require('./voice-clean');
const src=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r/g,'');
const clip=effects=>({id:1,start:20,end:50,effects}),full=[{start:0,end:30,outputStart:0}];
const names=calls=>calls.map(c=>/deep-filter/.test(c[0])?'limpa':c[0]);
test('reduzir ruído usa o modelo e junta o som sem codificar o vídeo de novo',async()=>{
  const {calls}=await R.commands(clip({denoise:true,speed:1.5,audioIn:1}),full);
  assert.deepEqual(names(calls),['ffmpeg','ffmpeg','limpa','ffmpeg']);
  assert.match(calls[0].join(' '),/pcm_s16le/);assert.match(calls[0].join(' '),/atempo/);assert.doesNotMatch(calls[0].join(' '),/afftdn|afade/);
  const last=calls.at(-1).join(' ');assert.match(last,/-c:v copy/);assert.match(last,/afade/);assert.match(last,/atrim=end=20\.000000/);assert.doesNotMatch(last,/afftdn|atempo/);assert.equal(calls.at(-1).at(-1),'pasta/base.mp4');
});
test('se o modelo falhar, a limpeza antiga entra no lugar',async()=>{
  const {calls}=await R.commands(clip({denoise:true}),full,{fail:/deep-filter/});
  assert.match(calls.at(-1).join(' '),/afftdn/);assert.equal(calls.at(-1).at(-1),'pasta/base.mp4');
});
test('sem o programa, sem redução de ruído ou sem som, tudo segue como antes',async()=>{
  for(const [fx,options] of [[{denoise:true},{missing:/deep-filter/}],[{voice:true},{}],[{denoise:true,mute:true},{}]]){
    const {calls}=await R.commands(clip(fx),full,options);assert.deepEqual(names(calls),['ffmpeg']);
  }
});
test('cancelar durante a limpeza não vira volta para a limpeza antiga',async()=>{
  const c=new AbortController();
  await assert.rejects(V.clean({program:'x',ffmpeg:'f',video:'v',folder:'p',base:'b',signal:c.signal,runVideo:async()=>{c.abort();throw Error('parou')}}));
});
test('melhorar áudio é mais leve que reduzir ruído, para não apagar o som do jogo ou da música',()=>{
  assert.equal(V.limit({enhanceAudio:true}),12);assert.equal(V.limit({denoise:true}),100);assert.equal(V.limit({denoise:true,enhanceAudio:true}),100);
});
test('o programa e a licença vão no instalador',()=>{
  const p=JSON.parse(src('package.json'));assert.ok(p.build.files.includes('voice-clean.js'));
  assert.ok(p.build.extraResources.find(r=>r.from==='tools').filter.includes('deep-filter.exe'));
  assert.match(src('licencas/TERCEIROS.txt'),/DeepFilterNet/);assert.match(src('setup.ps1'),/75e11fa16445f560cb6b021521ddb89e89270d13b83089705d98776f58fd7915/);
  assert.match(src('scripts/validate-windows-release.js'),/tools\/deep-filter\.exe/);
});
const program=path.join(__dirname,'tools','deep-filter.exe'),ffmpeg=path.join(__dirname,'tools','ffmpeg.exe');
test('modelo de verdade: baixa o ruído, mantém o tempo e não deixa sobras',{skip:!fs.existsSync(program)||!fs.existsSync(ffmpeg)},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'limpeza é ')),video=path.join(dir,'a.mp4');
  try{
    execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=64x64:r=30:d=3','-f','lavfi','-i','anoisesrc=d=3:a=0.1:r=48000:c=pink:seed=1','-c:v','mpeg4','-c:a','pcm_s16le',video]);
    const runVideo=(exe,args)=>new Promise((ok,no)=>execFile(exe,args,e=>e?no(e):ok()));
    const wav=await V.clean({program,ffmpeg,video,folder:dir,base:'a',limit:100,runVideo});
    const pcm=f=>{const b=execFileSync(ffmpeg,['-v','error','-i',f,'-ac','1','-ar','48000','-f','s16le','-']);return new Int16Array(b.buffer,b.byteOffset,b.length>>1)};
    const power=x=>{let s=0;for(let i=48000;i<130000;i++)s+=x[i]**2;return s};
    const before=pcm(video),after=pcm(wav);assert.ok(after.length>=144000,String(after.length));assert.ok(power(after)<power(before)/20);
    V.discard(dir,'a');assert.deepEqual(fs.readdirSync(dir),['a.mp4']);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
