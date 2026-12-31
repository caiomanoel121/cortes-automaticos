'use strict';
// O fetch do Node desiste depois de 5 minutos sem cabeçalho. Em PCs simples a IA local passa disso.
const http=require('node:http');
const LIMIT=20*60000;
const slow='A IA do seu PC demorou demais para responder. Continue de onde parou ou escolha o modo Normal.';
const stopped='A IA do seu PC parou de responder. Continue de onde parou.';
const failure=(message,cause)=>Object.assign(new Error(message,{cause}),{keepProgress:true});
function post(url,body,signal,limit=LIMIT){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const text=JSON.stringify(body);
    const request=http.request(url,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(text)},signal},response=>{
      const parts=[];
      response.on('data',part=>parts.push(part));
      response.on('end',()=>finish(()=>resolve(new Response(Buffer.concat(parts),{status:response.statusCode}))));
      response.on('error',fail);
    });
    const timer=setTimeout(()=>request.destroy(failure(slow)),limit);
    const finish=done=>{clearTimeout(timer);done();};
    function fail(error){finish(()=>reject(signal?.aborted?signal.reason:error.keepProgress?error:failure(stopped,error)));}
    request.on('error',fail);
    request.end(text);
  });
}
module.exports={post,slow,stopped};
