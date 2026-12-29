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
  assert.ok(points.find(p=>p[1]>.7)[0]>=11/8);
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
