'use strict';
// Previsão por etapa: cada uma pesa o tempo que costuma levar neste PC, não uma fatia fixa da barra.
const fs=require('node:fs');
const {writeAtomicJson}=require('./project-store');
const STAGES=['metadata','download','audio','transcribe','ranking'];
// Milissegundos por segundo de vídeo, usados só até o PC ter a própria medida.
const DEFAULTS={metadata:4,download:50,audio:4,transcribe:200,ranking:90};
const KEEP=8;
const median=list=>list.slice().sort((a,b)=>a-b)[Math.floor(list.length/2)];
const read=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))||{}}catch{return {}}};
function rate(file,key){
  const list=read(file)[key];
  return Array.isArray(list)&&list.length?median(list.filter(Number.isFinite)):undefined;
}
function learn(file,times,duration){
  if(!(duration>=60))return;
  const saved=read(file);
  for(const [key,ms] of Object.entries(times))if(ms>0)saved[key]=[...(Array.isArray(saved[key])?saved[key]:[]),Math.round(ms/duration*10)/10].slice(-KEEP);
  try{writeAtomicJson(file,saved)}catch(error){console.warn('Ritmo do PC:',error.message)}
}
// fraction: parte pronta da etapa; from: parte que já estava pronta quando ela (re)começou.
function estimate({stage,fraction,from=0,elapsed=0,duration,rates={}}){
  const index=STAGES.indexOf(stage);
  if(index<0||!(duration>0))return null;
  const expected=STAGES.map(name=>Math.max(2000,(rates[name]??DEFAULTS[name])*duration));
  const usual=expected[index];
  const measured=Number.isFinite(fraction)&&fraction-from>=.04&&elapsed>=8000;
  let now=Number.isFinite(fraction)?usual*(1-fraction):usual-elapsed;
  if(measured)now=elapsed*(1-fraction)/(fraction-from);
  const late=now<=0||(!measured&&elapsed>usual*1.5);
  now=Math.max(0,now);
  const ready=Number.isFinite(fraction)?fraction:Math.min(.95,elapsed/usual);
  expected[index]=now/Math.max(.05,1-ready);
  const sum=list=>list.reduce((a,b)=>a+b,0),total=sum(expected);
  const done=sum(expected.slice(0,index))+expected[index]*ready;
  return {percent:Math.min(99,Math.round(done/total*100)),left:late?null:Math.round(now+sum(expected.slice(index+1)))};
}
module.exports={STAGES,DEFAULTS,rate,learn,estimate};
