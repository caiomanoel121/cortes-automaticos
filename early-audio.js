'use strict';
// Um só baixador traz o áudio e depois o vídeo inteiro: a transcrição começa em segundos
// e o editor continua com o vídeo completo. Dois baixadores no mesmo vídeo levam erro 403.
// A Kick não separa o áudio, mas a menor qualidade tem o mesmo som e os mesmos tempos.
const worth=({duration,kick,formats,segments})=>Number(duration)>=180&&!segments&&(!kick||new Set((formats||[]).map(f=>f.height).filter(Boolean)).size>1);
const downloadArgs=(folder,kick)=>['--newline','--progress','-f',kick?'w[height<=360]/w,b':'ba,bv*','--print','after_move:CORTES_PARTE %(vcodec)s %(format_id)s',
  '-o',require('node:path').join(folder,'parte-%(format_id)s.%(ext)s')];
function reader({onAudio,onVideo,onPercent}){
  let audio=false;
  return line=>{
    const part=line.match(/CORTES_PARTE (\S+) (\S+)/);
    if(part){if(!audio){audio=true;onAudio(part[2])}else onVideo(part[2]);return}
    const percent=line.match(/(\d+(?:\.\d+)?)%/);
    if(percent)onPercent(audio?'video':'audio',percent[1]);
  };
}
function background(parent,work){
  const own=new AbortController();let settled=false;
  const promise=(async()=>work(AbortSignal.any([parent,own.signal])))().finally(()=>{settled=true});
  promise.catch(()=>{});
  return {done:()=>settled,wait:()=>promise,stop:()=>{own.abort();return promise.then(()=>{},()=>{})}};
}
async function sections(items,width,work,signal){
  const again=[];
  await require('./scheduler').batches(items,()=>width,async item=>{
    try{await work(item)}catch(error){signal.throwIfAborted();again.push(item)}
  },signal);
  for(const item of again){signal.throwIfAborted();await work(item)}
}
module.exports={worth,downloadArgs,reader,background,sections};
