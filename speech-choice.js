'use strict';
// Qual transcrição cabe neste PC. A Turbo Q8 é o piso de qualidade; abaixo dela o app não desce.
const PRECISE='large-v3',QUICK='rapida';
// Memória medida com Vulkan: pesos + trabalho. A reserva é o que Windows e navegador costumam ocupar.
const NEED={[PRECISE]:3.7,[QUICK]:1.2},RESERVE=1.5;
const known=value=>value===PRECISE||value===QUICK;
const card=(hw,cpuOnly)=>cpuOnly?null:(hw?.gpus||[]).slice().sort((a,b)=>(b.vramGB||0)-(a.vramGB||0))[0]||null;
function place(id,hw,cpuOnly){
  const gpu=card(hw,cpuOnly),vram=gpu?.vramGB||0;
  return !gpu||vram<=1?'cpu':vram-RESERVE>=NEED[id]?'gpu':'tight';
}
const recommend=(hw,cpuOnly)=>place(PRECISE,hw,cpuOnly)==='gpu'?PRECISE:QUICK;
const resolve=(value,hw,cpuOnly)=>known(value)?value:recommend(hw,cpuOnly);
// Milissegundos por segundo de fala. São estimativas até o PC ter a própria medida.
const GUESS={gpu:{[PRECISE]:200,[QUICK]:100},tight:{[PRECISE]:1200,[QUICK]:250},cpu:{[PRECISE]:2500,[QUICK]:1200}};
function plan(value,hw,{cpuOnly=false,rate=()=>undefined}={}){
  const pick=recommend(hw,cpuOnly),gpu=card(hw,cpuOnly);
  const options=[PRECISE,QUICK].map(id=>{
    const measured=rate('transcribe:'+id),where=place(id,hw,cpuOnly);
    const pace=measured??GUESS[where][id];
    return {id,pace,recommended:id===pick,measured:measured!==undefined,where,
      minutes:Math.max(1,Math.round(pace*1200/60000))};
  });
  return {chosen:known(value)?value:null,using:resolve(value,hw,cpuOnly),ask:!known(value)&&pick!==PRECISE,options,
    hardware:gpu?gpu.name+(gpu.vramGB?' com '+Math.round(gpu.vramGB)+' GB':''):hw?.partial?'o processador, porque o app não conseguiu ver a placa de vídeo':'processador, sem placa de vídeo'};
}
module.exports={PRECISE,QUICK,place,recommend,resolve,plan};
