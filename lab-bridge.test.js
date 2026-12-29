'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {handle,script} = require('./lab-bridge.cjs');

test('bridge covers preload methods and keeps unsupported secrets out of HTTP', async () => {
  const calls = [];
  const window = {labToken:'abc',labCall:async (...args) => calls.push(args)};
  vm.runInNewContext(script,{window});
  let preload;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'preload.js'),'utf8'),{
    require:() => ({contextBridge:{exposeInMainWorld:(_,api) => {preload = api;}}})
  });
  const api = window.cortesSecure;
  assert.deepEqual(Object.keys(api).sort(),Object.keys(preload).sort());
  assert.equal(await api.sessionToken(),'abc');
  await assert.rejects(api.saveApiKey('no'),/indisponível/);
  await api.chooseLocalVideo();
  assert.equal(JSON.stringify(calls),'[["chooseLocalVideo",[]]]');
});

test('lab preferences are restored and invalid requests cannot override paths', async t => {
  const prior = process.env;
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'lab-settings-'));
  process.env = {...prior,CORTES_APP_DATA:root};
  t.after(() => {
    process.env = prior;
    fs.rmSync(root,{recursive:true,force:true});
  });
  const settings = await handle('getStorageSettings',[],null);
  assert.equal(settings.trashOriginal,false);
  await handle('saveSubtitleLearning',[true],{});
  await handle('saveAiPerformance',[{...settings.aiPerformance,cpuThreads:4}],{});
  delete process.env.CORTES_AI_PERFORMANCE;
  const restored = await handle('getStorageSettings',[],null);
  assert.equal(JSON.parse(process.env.CORTES_AI_PERFORMANCE).cpuThreads,4);
  assert.equal(restored.videoEnhancements.learnFromSubtitleExports,true);
  await assert.rejects(handle('saveStorageSettings',[{videosDir:'relative'}],{}),/pasta/);
  await assert.rejects(handle('saveVideoEnhancements',[{pythonPath:'tool.exe'}],{}),/indisponível/);
  await assert.rejects(handle('saveAiPerformance',[{...settings.aiPerformance,cpuThreads:999}],{}),/Threads/);
  await assert.rejects(handle('saveSubtitleLearning',[false],{isBusy:()=>true}),/Aguarde/);
  await assert.rejects(handle('constructor',[],{}),/indisponível/);
  assert.equal((await handle('getAiPerformance',[],{})).cpuThreads,4);
});