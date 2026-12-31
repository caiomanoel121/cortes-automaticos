'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const server = fs.readFileSync(require.resolve('./server'), 'utf8');

test('Qwen recebe texto e apenas picos dentro da janela analisada', async () => {
  const requests = [];
  const rank = vm.runInNewContext(server.slice(server.indexOf('async function rankClips('),
    server.indexOf('async function selectRankedClips(')) + '\nrankClips', {
    timeline:require('./timeline-index'), editorialEvidence:'', maxCutGuidance:'',
    requestRankingItems:(_, messages) => {requests.push(messages);return [];},
    checkRankingResponses(){}, selectRankedClips:items => items
  });
  const speech = [{start:10,end:25,text:'Essa partida acabou!'}];
  for(const audioPeaks of [[2,12,18,30],[]]) {
    await rank(speech,20,1,{audioPeaks},null,[],30,new AbortController().signal);
  }
  const [[,first],[,second]] = requests;
  assert.equal(first.content.startsWith(second.content),true);
  assert.match(second.content,/Essa partida acabou!/);
  assert.match(first.content,/segundos: 12, 18\./);
  assert.doesNotMatch(second.content,/Picos/);
  for(const message of requests.flat()) assert.deepEqual(Object.keys(message),['role','content']);
});

test('geração extrai áudio antes da transcrição e mantém análise visual no editor', () => {
  const job = server.slice(server.indexOf('async function screenProposals'),server.indexOf('function transcriptionCheckpoint'));
  const download = job.indexOf('fs.renameSync(downloaded, target)');
  const extract = job.indexOf("'-i', video, '-vn'");
  const transcribe = job.indexOf('transcribeWhisperBlocks(');
  assert.ok(job.indexOf('await compute()',transcribe) > transcribe);
  assert.ok(download > 0 && download < extract && extract < transcribe && transcribe < job.indexOf('await analyzeProject('));
  assert.doesNotMatch(job,/webcam_detect|snapClipToScenes|signals\?\.visual/);
  assert.match(job,/enhancements\.speakerReframe = false/);
  assert.match(server,/body\.audioFirst === true/);
  assert.match(server,/if \(action === 'follow-face'\)/);
  assert.doesNotMatch(server,/likelyWaitingScreen/);
});
