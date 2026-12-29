'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {track,prepare} = require('./face.cjs');
const opts = {from:0,to:1,anchor:{time:.5,x:.5,y:.5}};
test('reject invalid anchor and abort before opening file',async()=>{
  await assert.rejects(track({...opts,anchor:{...opts.anchor,x:2}}),/inválido/);
  await assert.rejects(track({...opts,signal:AbortSignal.abort()}),{name:'AbortError'});
});
test('restore YuNet and run real CPU inference on blank video',{skip:!process.env.FACE_TEST_FFMPEG},async t=>{
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'face-'));
  const old = process.env.CORTES_APP_DATA;
  process.env.CORTES_APP_DATA = root;
  t.after(()=>{
    if (old===undefined) delete process.env.CORTES_APP_DATA;
    else process.env.CORTES_APP_DATA = old;
    fs.rmSync(root,{recursive:true,force:true});
  });
  const model = await prepare();
  fs.writeFileSync(model,'bad');
  await prepare();
  assert.deepEqual(fs.readFileSync(model),fs.readFileSync(path.join(__dirname,'face-assets/yunet.onnx')));
  const ffmpeg = process.env.FACE_TEST_FFMPEG;
  const file = path.join(root,'blank.mp4');
  require('node:child_process').execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i','color=size=320x180:duration=1',file]);
  assert.deepEqual(await track({...opts,file,ffmpeg}),[]);
  await assert.rejects(track({...opts,file,ffmpeg,signal:AbortSignal.timeout(15)}),{name:'TimeoutError'});
});
