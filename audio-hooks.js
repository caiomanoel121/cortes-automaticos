'use strict';

const fs = require('node:fs');

const SAMPLE_RATE = 16000;
const BYTES_PER_SAMPLE = 2; // 16-bit PCM mono
const SUB_WINDOW_SAMPLES = SAMPLE_RATE / 5; // 200 ms

function parseWavDataOffset(header) {
  if (header.length < 44 || header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Arquivo WAV inválido para análise de picos.');
  }
  let offset = 12;
  while (offset + 8 <= header.length) {
    const id = header.toString('ascii', offset, offset + 4);
    const size = header.readUInt32LE(offset + 4);
    if (id === 'data') return { dataOffset: offset + 8, dataSize: size };
    offset += 8 + size + (size % 2);
  }
  return { dataOffset: 44, dataSize: 0 };
}

/**
 * Scan a 16 kHz 16-bit mono PCM WAV file and compute per-second acoustic energy features.
 * @param {string} wavPath
 * @returns {Promise<Array<{second:number, rms:number, peak:number, burst:number}>>}
 */
async function scanWavEnergy(wavPath, signal) {
  try {
    const rows = await require("./native-energy").nativeEnergy(wavPath, signal);
    if (rows) return rows;
  } catch (err) {
    signal?.throwIfAborted();
    console.warn("Falha no leitor Rust, usando JS", err.code || err.name);
  }
  return scanJs(wavPath, signal);
}

async function scanJs(wavPath, signal) {
  const fd = await fs.promises.open(wavPath, 'r');
  try {
    const header = Buffer.alloc(4096);
    const { bytesRead } = await fd.read(header, 0, header.length, 0);
    const { dataOffset } = parseWavDataOffset(header.subarray(0, bytesRead));

    const chunkSize = SAMPLE_RATE * BYTES_PER_SAMPLE * 4; // 4 seconds per read
    const buf = Buffer.alloc(chunkSize);
    const seconds = [];
    let filePos = dataOffset;
    let sumSq = 0;
    let peak = 0;
    let sampleCount = 0;
    let subSumSq = 0;
    let subCount = 0;
    let subRmsList = [];

    const flushSecond = () => {
      if (sampleCount === 0) return;
      const rms = Math.sqrt(sumSq / sampleCount);
      const meanSub = subRmsList.length ? subRmsList.reduce((a, b) => a + b, 0) / subRmsList.length : rms;
      const variance = subRmsList.length
        ? subRmsList.reduce((a, b) => a + (b - meanSub) ** 2, 0) / subRmsList.length
        : 0;
      seconds.push({
        second: seconds.length,
        rms,
        peak,
        burst: Math.sqrt(variance)
      });
      sumSq = 0;
      peak = 0;
      sampleCount = 0;
      subSumSq = 0;
      subCount = 0;
      subRmsList = [];
    };

    while (true) {
      signal?.throwIfAborted();
      const { bytesRead: n } = await fd.read(buf, 0, buf.length, filePos);
      if (n <= 1) break;
      filePos += n;
      const usable = n - (n % 2);
      for (let i = 0; i < usable; i += 2) {
        const sample = buf.readInt16LE(i) / 32768;
        const abs = Math.abs(sample);
        sumSq += sample * sample;
        subSumSq += sample * sample;
        if (abs > peak) peak = abs;
        sampleCount++;
        subCount++;
        if (subCount === SUB_WINDOW_SAMPLES) {
          subRmsList.push(Math.sqrt(subSumSq / subCount));
          subSumSq = 0;
          subCount = 0;
        }
        if (sampleCount === SAMPLE_RATE) flushSecond();
      }
    }
    if (sampleCount > 0) flushSecond();
    return seconds;
  } finally {
    await fd.close();
  }
}

function hasAudibleSamples(energy) {
  const audible = [0];
  for (const {peak} of energy) audible.push(audible.at(-1) + Number(peak >= 0.0005));
  return ({start,end}) => {
    const first = Math.max(0,Math.floor(start));
    const last = Math.min(energy.length,Math.ceil(end));
    return last > first && audible[last] > audible[first];
  };
}

/**
 * Find top candidate hook windows from audio energy spikes (scream, laugh, reaction, sudden jump)
 * optionally blended with YouTube heatmap data.
 * @param {string} wavPath
 * @param {{duration?:number, count?:number|string, heatmap?:Array<{start_time:number,end_time:number,value:number}>}} [options]
 * @returns {Promise<Array<{start:number, end:number, peakTime:number, score:number}>>}
 */
async function findAudioHooks(wavPath, options = {}) {
  const features = options.energy ?? await scanWavEnergy(wavPath);
  const totalSeconds = Math.max(features.length, Math.floor(Number(options.duration) || 0));
  if (!features.length || totalSeconds < 10) return [];

  const targetCount = options.count === 'max' ? 12 : Math.max(1, Math.min(20, Number(options.count) || 5));
  const maxWindows = Math.min(24, Math.max(8, targetCount * 3));
  const beforePeak = 25;
  const afterPeak = 50;
  const minGap = 20;

  // Compute global RMS median to normalize relative spikes
  const sortedRms = features.map(f => f.rms).sort((a, b) => a - b);
  const medianRms = sortedRms[Math.floor(sortedRms.length * 0.5)] || 0.01;
  const eps = Math.max(0.002, medianRms * 0.25);

  const heatmap = Array.isArray(options.heatmap) ? options.heatmap : [];
  const heatmapScoreAt = sec => {
    for (const item of heatmap) {
      if (sec >= item.start_time && sec <= item.end_time) return Number(item.value) || 0;
    }
    return 0;
  };

  // Score each second based on:
  // 1) Local jump over preceding 12s baseline (catches screams, scares, sudden laughs)
  // 2) Sustained energy + burstiness (avoids single 10ms mic bumps)
  // 3) Optional YouTube Most Replayed heatmap boost
  const scored = features.map((f, idx) => {
    const baseStart = Math.max(0, idx - 12);
    let baseSum = 0;
    let baseLen = 0;
    for (let j = baseStart; j < idx; j++) {
      baseSum += features[j].rms;
      baseLen++;
    }
    const localBase = baseLen ? baseSum / baseLen : medianRms;
    const jump = f.rms / Math.max(eps, localBase);
    const energy = f.rms / Math.max(eps, medianRms);
    const burst = f.burst / Math.max(eps, medianRms);
    const heat = heatmapScoreAt(idx);
    const score = jump * 0.45 + energy * 0.3 + burst * 0.25 + heat * 1.5;
    return { second: idx, score };
  });

  // Pick local maxima spaced by at least minGap seconds
  scored.sort((a, b) => b.score - a.score);
  const peaks = [];
  for (const item of scored) {
    if (peaks.length >= maxWindows) break;
    if (peaks.some(p => Math.abs(p.second - item.second) < minGap)) continue;
    peaks.push(item);
  }

  // Convert peaks into [start, end] candidate windows and merge overlapping ones (up to 120s)
  const rawWindows = peaks
    .map(p => ({
      start: Math.max(0, p.second - beforePeak),
      end: Math.min(totalSeconds, p.second + afterPeak),
      peakTime: p.second,
      score: p.score
    }))
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const win of rawWindows) {
    const prev = merged.at(-1);
    if (prev && win.start <= prev.end + 8 && (Math.max(prev.end, win.end) - prev.start) <= 120) {
      prev.end = Math.max(prev.end, win.end);
      if (win.score > prev.score) {
        prev.score = win.score;
        prev.peakTime = win.peakTime;
      }
    } else {
      const clampedStart = prev ? Math.max(win.start, prev.end) : win.start;
      if (win.end - clampedStart >= 15) {
        merged.push({ ...win, start: clampedStart });
      }
    }
  }
  return merged;
}

// Reuse the mono 16 kHz scan for screening. Editing still uses sample-level FFmpeg timestamps.
function audioMetrics(rows,start,end) {
  if(!rows || !(end>start) || start<0 || Math.ceil(end)>rows.length) return null;
  let power=0,peak=0,silence=0;
  for(let i=Math.floor(start);i<end;i++){
    const row=rows[i];
    if(!row) return null;
    const duration=Math.min(end,i+1)-Math.max(start,i);
    power+=row.rms*row.rms*duration;
    peak=Math.max(peak,row.peak);
    if(row.rms<.00794) silence+=duration;
  }
  return {mean:10*Math.log10(Math.max(1e-12,power/(end-start))),peak:20*Math.log10(Math.max(1e-6,peak)),silence};
}
module.exports = { scanJs, audioMetrics, findAudioHooks, scanWavEnergy, hasAudibleSamples };
