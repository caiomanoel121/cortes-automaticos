const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {runTool} = require('./video-process');
const {normalize,render} = require('./tracks5');
const tools = path.join(__dirname,'tools');
const tool = name => {
  const bin = path.join(tools,name+(process.platform==='win32'?'.exe':''));
  return fs.existsSync(bin)?bin:name;
};
const track = {id:'cam',asset:require('node:crypto').randomUUID(),kind:'video',start:1.5,end:2.5,linked:true};
function staging(t){
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'rc5-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,'stage.mp4');
}
test('rejects invalid track references and times',()=>{
  assert.throws(()=>normalize([{...track,asset:'../file'}]));
  assert.throws(()=>normalize([{...track,end:1}]));
});
test('cancel after encoding preserves stage',async t=>{
  const file = staging(t);
  fs.writeFileSync(file,'stage');
  const controller = new AbortController();
  await assert.rejects(render({tracks:[],file,square:true,duration:1,tool,signal:controller.signal,
    runVideo:async (_,args)=>{fs.writeFileSync(args.at(-1),'partial');controller.abort();}}),/abort/i);
  assert.equal(fs.readFileSync(file,'utf8'),'stage');
  assert.deepEqual(fs.readdirSync(path.dirname(file)),['stage.mp4']);
});
const ff = (...args)=>execFileSync(tool('ffmpeg'),['-v','error',...args],{windowsHide:true});
const enabled = require('node:child_process').spawnSync(tool('ffmpeg'),['-version'],{windowsHide:true}).status===0;
test('FFmpeg removes gap, speeds linked camera, keeps independent audio and mute',{skip:!enabled},async t=>{
  const file = staging(t), cam = file+'.cam.mp4';
  ff('-f','lavfi','-i','color=black:160x90:r=30:d=1','-f','lavfi','-i','anullsrc=r=48000:d=1',file);
  ff('-f','lavfi','-i','color=red:100x100:r=30:d=2','-f','lavfi','-i','sine=frequency=700:duration=2',cam);
  await render({file,tool,resolve:()=>cam,runVideo:(...args)=>runTool(tools,...args),square:true,duration:1,
    speed:2,keep:[{start:0,end:1,outputStart:0},{start:2,end:3,outputStart:1}],
    tracks:[{...track,muted:true},{...track,id:'music',kind:'audio',linked:false,start:.1,end:.35}]});
  const red = s=>ff('-ss',String(s),'-i',file,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-')[0];
  assert.ok(red(.45)<20 && red(.55)>200 && red(.8)<20);
  const pcm = ff('-i',file,'-ac','1','-ar','8000','-f','s16le','-');
  const loud = s=>Array.from({length:500},(_,i)=>Math.abs(pcm.readInt16LE((s*8000+i)*2))).some(x=>x>500);
  assert.equal(loud(.2),true);
  assert.equal(loud(.6),false);
});
test('missing file identifies track and preserves stage',async t=>{
  const file = staging(t);
  fs.writeFileSync(file,'stage');
  await assert.rejects(render({file,tracks:[{...track,name:'Webcam'}],tool,duration:3,
    resolve:()=>file+'.missing'}),/Webcam/);
  assert.equal(fs.readFileSync(file,'utf8'),'stage');
});
test('linked audio starts and stops at mapped times after speed change',{skip:!enabled},async t=>{
  const file = staging(t), music = file+'.wav';
  ff('-f','lavfi','-i','color=black:160x90:r=30:d=1','-f','lavfi','-i','anullsrc=r=48000:d=1',file);
  ff('-f','lavfi','-i','sine=frequency=440:duration=2',music);
  await render({file,tool,resolve:()=>music,runVideo:(...args)=>runTool(tools,...args),duration:1,
    speed:2,tracks:[{...track,kind:'audio',start:.5,end:1.5}]});
  const pcm = ff('-i',file,'-ac','1','-ar','8000','-f','s16le','-');
  const audible = Array.from({length:pcm.length/2},(_,i)=>Math.abs(pcm.readInt16LE(i*2))>500);
  assert.ok(Math.abs(audible.indexOf(true)/8000-.25)<1/30);
  assert.ok(Math.abs(audible.lastIndexOf(true)/8000-.75)<1/30);
});
