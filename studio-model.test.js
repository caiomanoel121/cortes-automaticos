const test=require('node:test'),assert=require('node:assert/strict');
const studio=require('./studio-model');
test('divide faixas de fala e áudio solto segundo a velocidade',()=>{
 const clip={start:2,end:20,effects:{speed:2},tracks:[{linked:true,start:2,end:9,offset:3},{linked:false,start:1,end:6,offset:1}]};
 const parts=[{start:2,end:8},{start:8,end:20}];
 studio.split(clip,parts);
 assert.deepEqual(parts[1].tracks.map(t=>[t.start,t.end,t.offset]),[[0,3,7],[0,3,3]]);
 assert.deepEqual(parts[0].tracks.map(t=>t.end),[6,3]);
 assert.equal(clip.tracks[0].end,9);
});
test('referências ausentes e nomes de arquivo externos não são aceitos',()=>{
 assert.throws(()=>studio.resolve({},'x'));
 assert.throws(()=>studio.resolve({trackSources:{}},'constructor'));
});
