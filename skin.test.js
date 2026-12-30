const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const FX=require('./clip-effects'),R=require('./clip-render-effects'),ffmpeg=path.join(__dirname,'tools','ffmpeg.exe');
const graph=(skin,parts=[])=>{const out=R.videoGraph(parts,'[p]',FX.normalize({skin},{start:0,end:2}),{horizontal:true,seconds:2,ranges:[{start:0,end:2,outputStart:0}],clipStart:0,layers:[]});return {parts,out}};
test('suavizar pele: desligado não muda nada, ligado conta como ajuste e some no "Ver antes"',()=>{
  assert.doesNotMatch(graph(0).parts.join(';'),/bilateral/);assert.match(graph(50).parts.join(';'),/bilateral/);
  const fx=FX.normalize({skin:200},{start:0,end:2});assert.equal(fx.skin,100);assert.equal(FX.isEdited(fx),true);assert.equal(FX.withoutEnhance(fx).skin,0);
  assert.match(fs.readFileSync(path.join(__dirname,'index.html'),'utf8'),/data-effect="skin"/);
});
test('suavizar pele alisa vários tons de pele e deixa o resto igual',{skip:!fs.existsSync(ffmpeg)},()=>{
  // Faixas com granulado: três tons de pele, azul e verde.
  const tones=['0xe8b898','0xb07a56','0x6b4630','0x2040a0','0x208040'],source=tones.map((c,i)=>`color=c=${c}:s=1920x216:r=1:d=1,noise=c0s=14:allf=u[t${i}]`).join(';')+';'+tones.map((_,i)=>`[t${i}]`).join('')+'vstack=5,format=yuv420p[p]';
  const run=skin=>{const {parts,out}=graph(skin);return execFileSync(ffmpeg,['-v','error','-filter_complex',source+';'+[...parts,out+'format=gray[v]'].join(';'),'-map','[v]','-frames:v','1','-f','rawvideo','-'],{maxBuffer:1e8})};
  const rough=(b,i)=>{let s=0,n=0;for(let y=i*216+60;y<i*216+150;y++)for(let x=300;x<1500;x++){s+=Math.abs(b[y*1920+x]-b[y*1920+x+1]);n++}return s/n};
  const a=run(0),b=run(100);for(const i of [0,1,2])assert.ok(rough(b,i)<rough(a,i)*.6,`tom ${i}: ${rough(a,i)} ${rough(b,i)}`);for(const i of [3,4])assert.ok(Math.abs(rough(b,i)-rough(a,i))<.4,`cor ${i}`);
});
