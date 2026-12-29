const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createVideoEncoder}=require('./video-process');

test('persiste a sondagem, invalida mudanças e recupera falhas da GPU',async t=>{
  const directory=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'encoder-test-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  async function render(id,fail=false,device=0) {
    const calls=[];
    const encoder=createVideoEncoder({directory,identify:async()=>id});
    await encoder(async args=>{
      const codec=args[args.indexOf('-c:v')+1];
      calls.push(args.includes('lavfi')?'probe':codec);
      if(fail && codec!=='libx264') throw Error('GPU indisponível');
    },[],[],{fast:true,encoder:'nvenc',device,threads:2,signal:new AbortController().signal});
    return calls;
  }
  const fresh=['probe','h264_nvenc'];
  assert.deepEqual(await render('a'),fresh);
  assert.deepEqual(await render('a'),['h264_nvenc']);
  assert.deepEqual(await render('a',false,1),fresh);
  assert.deepEqual(await render('b'),fresh);
  assert.deepEqual(await render('b',true),['h264_nvenc','libx264']);
  assert.deepEqual(await render('b'),fresh);
  for(const file of await fs.readdir(directory)) await fs.writeFile(path.join(directory,file),'{');
  assert.deepEqual(await render('b'),fresh);
  assert.deepEqual(await render(null),fresh);
});
