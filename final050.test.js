const test=require('node:test'),assert=require('node:assert/strict');
const {processReading}=require('./performance-monitor');
test('VRAM dedicada exclui programas alheios e separa o Ollama',()=>{
 const data={processes:[[9,1,'app'],[14,9,'ffmpeg'],[22,1,'browser'],[31,9,'ollama']],vram:[[9,100],[14,200],[22,999],[31,400]]};
 assert.equal(processReading(data,null,9,0,8).vramUsed,300);
 assert.equal(processReading(data,null,31,0,8,'ollama').vramUsed,400);
 assert.equal(processReading({...data,vram:null},null,9,0,8).vramUsed,null);
});
test('seleção de GPU NVIDIA vale para teste e exportação',async()=>{
 const calls=[];
 await require('./video-process').createVideoEncoder()(async args=>calls.push(args),[],[],{fast:true,encoder:'nvenc',device:2,signal:new AbortController().signal,threads:1});
 assert.equal(calls.length,2);
 for(const args of calls)assert.equal(args[args.indexOf('-gpu')+1],'2');
});
