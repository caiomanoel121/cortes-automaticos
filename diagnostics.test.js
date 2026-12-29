'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {policy,fingerprint}=require('./diagnostics.cjs');
const pc=(vendor,ramGB=32)=>({cpu:'cpu',cores:8,threads:16,ramGB,gpus:vendor?[{vendor,driver:'v1'}]:[]});
test('seleção por fabricante sem depender do nome comercial',()=>{
 for(const [vendor,encoder] of [['AMD','amf'],['NVIDIA','nvenc'],['Intel','qsv']]){
  const plan=policy(pc(vendor),[{encoder,status:'ok',ms:30},{name:'Whisper · Vulkan',status:'skipped'}]);
  assert.equal(plan.gpu,true);assert.equal(plan.amd,vendor==='AMD');assert.equal(plan.encoder,encoder);
 }
});
test('sem GPU ou com driver falhando preserva a CPU',()=>{
 assert.equal(policy(pc(null)).gpu,false);
 assert.equal(policy(pc('AMD'),[{name:'Whisper · Vulkan',status:'failed'}]).gpu,false);
 assert.equal(policy(pc('NVIDIA',8)).batch,1);
 assert.equal(policy(pc('Intel',16)).batch,2);
});
test('duas GPUs priorizam o encoder aprovado mais rápido',()=>{
 const hw=pc('AMD');hw.gpus.push({vendor:'NVIDIA'});
 const p=policy(hw,[{encoder:'amf',ms:500,status:'ok'},{encoder:'nvenc',ms:120,status:'ok'},{encoder:'qsv',ms:80,status:'failed'}]);
 assert.equal(p.encoder,'nvenc');assert.equal(p.amd,false);
});
test('hardware, driver e modelo invalidam o diagnóstico salvo',()=>{
 const h=pc('AMD'),key=fingerprint(h,[],'a');
 assert.equal(key,fingerprint(h,[],'a'));
 assert.notEqual(key,fingerprint(h,[],'b'));
 assert.notEqual(key,fingerprint(pc('NVIDIA'),[],'a'));
 h.gpus[0].driver='v2';assert.notEqual(key,fingerprint(h,[],'a'));
});

test('VRAM utilizável é limitada pela capacidade e desconta reserva sem telemetria',()=>{
 const {availableVRAM}=require('./model-engine.cjs');
 assert.equal(availableVRAM({vramGB:8,freeGB:18}),8);
 assert.equal(availableVRAM({vramGB:8,freeGB:0}),0);
 assert.equal(availableVRAM({vramGB:10,freeGB:null}),7);
 assert.equal(availableVRAM({}),0);
});

test('falha ao reler o hardware preserva a GPU já detectada',()=>{
 const {fallback}=require('./diagnostics.cjs');
 const found={gpus:[{vendor:'AMD'}]};
 assert.equal(fallback(found),found);
 assert.equal(fallback(null).partial,true);
 assert.equal(fallback({gpus:[],partial:true,cpu:'x'}).partial,true);
});
