'use strict';
const {speakers,patches}=require('./face.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');

const face=(x,n,control=0)=>({x,y:.4,r:.08,patch:[n,-n,control,-control]});
const frames=Array.from({length:16},(_,i)=>[
  face(.2,i<8?16*(i%2):16),face(.8,i<8?0:16*(i%2))
]);
const audio=frames.map(()=>.1);

test('speaker switches only after sustained movement, even with varying detection order',()=>{
  const points=speakers(frames.map((row,i)=>i%2?row.slice().reverse():row),audio,8);
  assert.ok(points.length>5);
  assert.ok(points[0][1]<.3);
  assert.ok(points.at(-1)[1]>.7);
  assert.equal(points.find(p=>p[1]>.7)[0],9/8);
  // Offline confirmation may restore earlier points, but a truncated turn cannot.
  assert.ok(speakers(frames.slice(0,11),audio,8).every(p=>p[1]<.3));
  assert.ok(points.every(p=>p[1]<.3 || p[1]>.7));
});

test('silent, ambiguous, offscreen and whole-face movement produce no target',()=>{
  assert.deepEqual(speakers(frames,audio.map(()=>0),8),[]);
  for(const row of [
    i=>[face(.2,i%2*15),face(.8,i%2*15)],
    ()=>[face(.2,0)],
    ()=>[],
    i=>[face(.3,i%2*14,i%2*14)]
  ]) assert.deepEqual(speakers(audio.map((_,i)=>row(i)),audio,8),[]);
});

test('reject mouth samples outside video, retain valid lip contrast',()=>{
  const buf=Buffer.alloc(640*640*3);
  const k=[0,0,0,0,50,40,38,70,62,70];
  const before=patches(buf,k);
  buf.fill(255,70*640*3,71*640*3);
  assert.notDeepEqual(patches(buf,k),before);
  assert.equal(patches(buf,[...k.slice(0,6),620,70,650,70]),null);
});

test('a nearby listener cannot steal a better match by appearing first',()=>{
  const rows=audio.map((_,i)=>[face(.4,i%2*16),face(i<5?.49:.44,0)]);
  const expected=speakers(rows,audio,8);
  assert.ok(expected.length>5);
  assert.deepEqual(speakers(rows.map(row=>row.slice().reverse()),audio,8),expected);
});

test('large changes shared by lips and nose are not speech',()=>{
  assert.deepEqual(speakers(audio.map((_,i)=>[face(.4,i%2*80,i%2*80)]),audio,8),[]);
});

test('a missed detection clears stale motion evidence',()=>{
  const rows=[0,25,0,25,null,0,2,0,2].map(n=>n===null?[]:[face(.4,n)]);
  assert.ok(speakers(rows,audio,8).every(([t])=>t<.5));
});

test('automatic inference keeps the frame preceding speech and skips older silence',
  {skip:!process.env.FACE_TEST_FFMPEG},async t=>{
    const fs=require('node:fs'), path=require('node:path');
    const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'speaker-'));
    const old=process.env.CORTES_APP_DATA;
    process.env.CORTES_APP_DATA=root;
    t.after(()=>{
      if(old===undefined) delete process.env.CORTES_APP_DATA;
      else process.env.CORTES_APP_DATA=old;
      fs.rmSync(root,{recursive:true,force:true});
    });
    const ffmpeg=process.env.FACE_TEST_FFMPEG, file=path.join(root,'delayed.mkv');
    require('node:child_process').execFileSync(ffmpeg,['-loglevel','error',
      '-f','lavfi','-i','color=size=320x180:rate=8:duration=1',
      '-f','lavfi','-i','sine=frequency=440:sample_rate=8000:duration=0.5,adelay=500',
      '-c:a','pcm_s16le',file]);
    const ort=require('./face-assets/runtime/node_modules/onnxruntime-node');
    const run=t.mock.method(ort.InferenceSession.prototype,'run');
    assert.deepEqual(await require('./face.cjs').track({file,from:0,to:1,ffmpeg}),[]);
    assert.equal(run.mock.callCount(),5);
    assert.equal(new Set(run.mock.calls.map(c=>c.arguments[0].input)).size,1);
  });

test('reacquisition after silence or occlusion requires sustained motion',()=>{
  for(const gap of ['silent','missing','masked']) {
    const rows=[0,16,0,16,0,16,0,0].map((n,i)=>[
      ...(i===4 && gap==='missing'?[]:[face(.2,n)]),face(.8,0)
    ]);
    if(gap==='masked') rows[4][0].patch=null;
    const levels=rows.map((_,i)=>i===4 && gap==='silent'?0:.1);
    // Only one moving sample after the break (frame 5 or 6).
    if(gap==='silent') rows[6][0]=rows[7][0]=face(.2,16);
    assert.deepEqual(speakers(rows,levels,8).map(([t])=>t*8),[1,2,3],gap);
  }
});

test('annotated two-face turns with silence and an occluded speaker',()=>{
  // 8 fps, L/R speaking, - silent, X left speaking behind occlusion.
  const labels='LLLLLLLLRRRRRRRR----LLLLXXLLLLLLRRRRRRRR';
  let left=0,right=0;
  const rows=Array.from(labels,(label,i)=>{
    if(label==='L' || label==='-') left=16-left;
    if(label==='R') right=16-right;
    const row=[face(.8,right)];
    if(label!=='X') row.push(face(.2,left));
    return i%2 ? row.reverse() : row;
  });
  const points=speakers(rows,Array.from(labels,l=>l==='-'?0:.1),8);
  const observed=Array(labels.length).fill('.');
  for(const [time,x] of points){
    const i=time*8;
    observed[i]=x<.5?'L':'R';
    assert.equal(observed[i],labels[i],'frame '+i);
  }
  assert.equal(observed.join(''),'.LLLLLLLRRRRRRRR....LLLL...LLLLLRRRRRRRR');
});

test('moving speaker retains position through a pan, including buffered points',()=>{
  const rows=Array.from({length:10},(_,i)=>[face(.1+i*.08,16*(i%2))]);
  const points=speakers(rows,audio,8);
  assert.equal(points.length,9);
  for(const [time,x] of points) assert.ok(Math.abs(x-rows[time*8][0].x)<.04);
});

test('equal lip motion cancels a pending switch even with unequal history',()=>{
  const rows=Array.from({length:12},(_,i)=>[
    face(.2,i<5 || i>=7 ? 16*(i%2) : 0),
    face(.8,i>=5 ? 16*(i%2) : 0)
  ]);
  assert.deepEqual(speakers(rows,audio,8).map(([t])=>t*8),[1,2,3,4]);
});

test('a pausa mantém o enquadramento e corta para outra pessoa sem atravessar o vazio',()=>{
  const {hold}=require('./face.cjs'),{faceCenter}=require('./editor-layout.js');
  const track=hold([[4.875,.25,.4],[5,.25,.4],[12,.75,.4],[12.125,.75,.4]],8);
  for(const time of [5,7,10,11.9]) assert.equal(faceCenter(track,time)[0],.25);
  assert.equal(faceCenter(track,12)[0],.75);
  // Contiguous points and small moves by the same person stay smooth.
  const same=[[1,.4,.4],[1.125,.41,.4],[3,.44,.4]];
  assert.deepEqual(hold(same,8),same);
});

test('medidor Rust equivale ao JavaScript e a falha do processo volta ao leitor antigo',
  {skip:!process.env.FACE_TEST_FFMPEG},async t=>{
    const fs=require('node:fs'), path=require('node:path');
    const {audioLevels}=require('./face.cjs');
    const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'meter-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const ffmpeg=process.env.FACE_TEST_FFMPEG, file=path.join(root,'tone.wav');
    require('node:child_process').execFileSync(ffmpeg,['-loglevel','error','-f','lavfi',
      '-i','sine=frequency=440:sample_rate=16000:duration=2,volume=0.5',file]);
    const args={file,from:0,to:2,ffmpeg};
    const js=await audioLevels({...args,meter:null},8);
    assert.equal(js.length,16);
    assert.ok(js[8]>.01);
    assert.ok(fs.existsSync('desktop/target/release/speech.exe'));
    assert.deepEqual((await audioLevels(args,8)).slice(0,16),js);
    // Node rejects --levels and exits with an error.
    assert.deepEqual(await audioLevels({...args,meter:process.execPath},8),js);
    await assert.rejects(audioLevels({...args,signal:AbortSignal.abort()},8));
  });
