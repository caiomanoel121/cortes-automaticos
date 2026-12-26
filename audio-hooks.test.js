'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findAudioHooks, scanWavEnergy, hasAudibleSamples } = require('./audio-hooks');

function createTestWav(filePath, durationSeconds, spikeSeconds = [], background = 400) {
  const sampleRate = 16000;
  const numSamples = durationSeconds * sampleRate;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  const spikeSet = new Set();
  for (const s of spikeSeconds) {
    spikeSet.add(s);
    spikeSet.add(s + 1);
  }

  for (let i = 0; i < numSamples; i++) {
    const sec = Math.floor(i / sampleRate);
    const amp = spikeSet.has(sec) ? 16000 : background;
    // Modulate amplitude within the second so burstiness > 0 on spikes
    const env = spikeSet.has(sec) && ((i % 3200) < 1600) ? 1.0 : 0.3;
    const sample = Math.round(Math.sin((i / sampleRate) * 440 * 2 * Math.PI) * amp * env);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  fs.writeFileSync(filePath, buffer);
}

test('ignora falas alucinadas no silêncio e mantém a fala na transição', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-silencio-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const wav = path.join(dir, 'amostra.wav');
  createTestWav(wav, 36, [32], 0);
  const audible = hasAudibleSamples(await scanWavEnergy(wav));
  assert.equal(audible({start:0,end:29.98}),false);
  assert.equal(audible({start:31.3,end:32.5}),true);
  assert.equal(audible({start:33,end:33.8}),true);
  assert.equal(audible({start:34,end:36}),false);
});

test('findAudioHooks detecta picos de energia no WAV e gera janelas candidatas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-hooks-'));
  const wav = path.join(dir, 'sample.wav');
  try {
    createTestWav(wav, 180, [45, 130]);
    const energy = await scanWavEnergy(wav);
    assert.equal(energy.length, 180);
    assert.ok(energy[45].rms > energy[10].rms * 5);

    const hooks = await findAudioHooks(wav, { duration: 180, count: 3 });
    assert.ok(hooks.length >= 2);
    assert.ok(hooks.some(h => h.start <= 45 && h.end >= 45), 'deve cobrir o pico aos 45s');
    assert.ok(hooks.some(h => h.start <= 130 && h.end >= 130), 'deve cobrir o pico aos 130s');
    for (let i = 1; i < hooks.length; i++) {
      assert.ok(hooks[i].start >= hooks[i - 1].end, 'janelas de gancho não devem se sobrepor');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
