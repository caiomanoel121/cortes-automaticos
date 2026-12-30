'use strict';

// A high watermark reduces new work. Wait for 10 percentage points of
// headroom before increasing parallelism again.
function memoryMonitor() {
  let limited = false;
  return (pref, freeFraction) => {
    const limit = pref.profile === 'custom' && Number.isInteger(pref.memoryLimitPercent)
      && pref.memoryLimitPercent >= 50 && pref.memoryLimitPercent <= 95 ? pref.memoryLimitPercent : 92;
    limited = freeFraction < (100 - limit + (limited ? 10 : 0)) / 100;
    return limited;
  };
}

function parallelism(pref,threads) {
  const count = pref.concurrency;
  return pref.profile === 'custom' && Number.isInteger(count) && count >= 1 && count <= 4
    ? Math.min(count,threads) : 1;
}

// Render into staging in parallel. Drain every child before cleanup on
// failure, and publish/checkpoint only in the original proposal order.
async function batches(items,capacity,work,signal) {
  for (let i=0; i<items.length;) {
    signal.throwIfAborted();
    const width = Math.min(items.length-i,capacity());
    if (!Number.isInteger(width) || width<1) throw Error('Paralelismo inválido.');
    const results = await Promise.allSettled(items.slice(i,i+width).map(async (item,j)=>work(item,i+j,width)));
    signal.throwIfAborted();
    for (const result of results) {
      if (result.status==='rejected') throw result.reason;
      signal.throwIfAborted();
      if (result.value) await result.value();
    }
    i+=width;
  }
}
// Mapped reads made Windows spend 30 s or more loading the 9B model. A direct
// read needs private RAM for whatever stays outside the GPU. The answer must not
// change between requests, because Ollama reloads a model when its options do.
function directRead(pref,totalBytes,modelBytes = 0) {
  return totalBytes >= 15*1024**3 && modelBytes <= totalBytes*.6 && pref.gpuMode !== 'cpu' && pref.gpuMode !== 'manual';
}
module.exports={directRead,memoryMonitor,parallelism,batches};
