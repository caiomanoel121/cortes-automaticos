const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const L=require('./look'),FX=require('./clip-effects');
const ffmpeg=path.join(__dirname,'tools','ffmpeg.exe'),noTool={skip:!fs.existsSync(ffmpeg)};
test('filtros: os antigos ficam iguais e a intensidade vai de nada a tudo',()=>{
  const color=extra=>FX.color(FX.normalize(extra,{start:0,end:9}));
  assert.deepEqual(color({look:'warm'}),{brightness:0,contrast:1,saturation:1,tint:[.09,0,-.08]});
  assert.equal(color({look:'mono'}).saturation,0);assert.equal(color({look:'vivid',saturation:200}).saturation,2.7);
  for(const look of FX.looks.map(([id])=>id))assert.deepEqual(color({look,lookAmount:0}),color({}),look);
  assert.equal(color({look:'mono',lookAmount:50}).saturation,.5);
  assert.ok(FX.looks.length>=10);
});
test('máscara e mistura: só valores conhecidos',()=>{
  assert.deepEqual(L.normalize({}),{});assert.deepEqual(L.normalize({blend:'normal',mask:{type:'x'}}),{});
  assert.deepEqual(L.normalize({blend:'multiply',mask:{type:'circle',size:500,feather:'a',invert:1}}),{blend:'multiply',mask:{type:'circle',size:100,feather:0,invert:false}});
  const layer=FX.normalize({overlays:[{kind:'image',asset:'11111111-1111-1111-1111-111111111111',blend:'screen',mask:{type:'line',size:50,feather:10,invert:true}},{kind:'text',text:'a',blend:'screen'}]},{start:0,end:9}).overlays;
  assert.equal(layer[0].blend,'screen');assert.equal(layer[0].mask.invert,true);assert.equal(layer[1].blend,undefined);
});
test('FFmpeg de verdade: a máscara da exportação é a mesma da prévia',noTool,()=>{
  for(const mask of [{type:'rect',size:60,feather:20,invert:false},{type:'circle',size:80,feather:0,invert:false},{type:'line',size:40,feather:30,invert:true}]){
    const raw=execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=white:s=80x40:d=1:r=1,format=rgba,'+L.maskStill(mask),'-frames:v','1','-pix_fmt','rgba','-f','rawvideo','-'],{windowsHide:true});
    for(const [x,y] of [[40,20],[2,2],[40,2],[20,20],[60,12],[40,30],[40,38],[17,20]])assert.ok(Math.abs(raw[(y*80+x)*4+3]-255*L.maskAt(mask,x,y,80,40))<=2,JSON.stringify([mask,x,y,raw[(y*80+x)*4+3],255*L.maskAt(mask,x,y,80,40)]));
  }
});
test('FFmpeg de verdade: mistura igual à do navegador, com imagem e com vídeo por cima',noTool,async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-look-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const run=(exe,args)=>execFileSync(exe,args,{cwd:dir,windowsHide:true,maxBuffer:3e8});
  run(ffmpeg,['-v','error','-f','lavfi','-i','color=0x4080c0:s=320x180:r=30:d=2,format=yuv444p','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-c:v','libx264','-crf','1','-c:a','aac','base.mp4']);
  run(ffmpeg,['-v','error','-f','lavfi','-i','color=0xc08040:s=160x90:r=30:d=2,format=yuv444p','-c:v','libx264','-crf','1','cima.mp4']);
  const B=[0x40,0x80,0xc0].map(v=>v/255),S=[0xc0,0x80,0x40].map(v=>v/255);
  const mix={multiply:(b,s)=>b*s,screen:(b,s)=>b+s-b*s,overlay:(b,s)=>b<.5?2*b*s:1-2*(1-b)*(1-s),add:(b,s)=>Math.min(1,b+s)};
  const near=(rgb,want,label)=>rgb.forEach((v,i)=>assert.ok(Math.abs(v-255*want[i])<=8,label+' '+JSON.stringify([rgb,want.map(x=>Math.round(x*255))])));
  for(const blend of Object.keys(mix)){
    const parts=['[0:v]null[base]','color=0xc08040:s=160x90:d=1,format=rgba,colorchannelmixer=aa=0.5[a]'];
    L.compose(parts,{base:'[base]',layer:'[a]',next:'[out]',x:'(W-w)/2',y:'(H-h)/2',options:'',enable:'lt(t,1)',blend,width:320,height:180});
    run(ffmpeg,['-v','error','-y','-i','base.mp4','-filter_complex',parts.join(';'),'-map','[out]','-c:v','libx264','-crf','1','-pix_fmt','yuv444p','img.mp4']);
    const px=(file,at,x,y)=>{const b=run(ffmpeg,['-v','error','-ss',String(at),'-i',file,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-']);return [...b.subarray((y*320+x)*3,(y*320+x)*3+3)]};
    near(px('img.mp4',.5,160,90),B.map((b,i)=>.5*b+.5*mix[blend](b,S[i])),blend+' meio');near(px('img.mp4',.5,5,5),B,blend+' fora');near(px('img.mp4',1.5,160,90),B,blend+' depois');
    fs.copyFileSync(path.join(dir,'base.mp4'),path.join(dir,'faixa.mp4'));
    await require('./tracks5').render({file:path.join(dir,'faixa.mp4'),duration:2,speed:1,keep:[{start:0,end:2,outputStart:0}],horizontal:true,
      tracks:[{id:'a',asset:'11111111-1111-1111-1111-111111111111',kind:'video',name:'t',start:0,end:1,offset:0,x:0,y:0,w:1,h:1,volume:0,blend,mask:{type:'circle',size:60,feather:0,invert:false},hasAudio:false}],
      resolve:()=>path.join(dir,'cima.mp4'),tool:x=>path.join(__dirname,'tools',x+'.exe'),runVideo:async(exe,args,line)=>{for(const l of run(exe,args).toString().split('\n'))line?.(l.trim());}});
    const size=JSON.parse(run(path.join(__dirname,'tools','ffprobe.exe'),['-v','error','-show_entries','stream=width,height','-of','json','faixa.mp4'])).streams.find(s=>s.width);
    const at=(time,u,v)=>{const b=run(ffmpeg,['-v','error','-ss',String(time),'-i','faixa.mp4','-frames:v','1','-vf','scale=320:180','-pix_fmt','rgb24','-f','rawvideo','-']);const x=Math.round(u*320),y=Math.round(v*180);return [...b.subarray((y*320+x)*3,(y*320+x)*3+3)]};
    assert.ok(size);near(at(.5,.5,.5),B.map((b,i)=>mix[blend](b,S[i])),blend+' faixa');near(at(.5,.1,.5),B,blend+' faixa fora do círculo');near(at(1.5,.5,.5),B,blend+' faixa depois');
  }
});
