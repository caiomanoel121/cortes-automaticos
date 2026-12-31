const contextSizes = [2048,4096,8192,16384,32768];

function rankingContext(messages,outputTokens,preferred,automatic) {
  const ceiling = contextSizes.includes(preferred) ? preferred : 8192;
  if (!automatic) return ceiling;
  // Leave room for the model's chat template, punctuation, and the JSON reply.
  const bytes = Buffer.byteLength(JSON.stringify(messages),'utf8');
  const estimated = Math.ceil(bytes/2.5) + outputTokens + 384;
  return contextSizes.find(size => size >= estimated && size <= ceiling) ?? ceiling;
}

// Twitch e Kick entregam o vídeo em pedaços: oito por vez chegam várias vezes mais rápido.
function downloadOptions(profile,resolution) {
  const size = Number(resolution);
  return [
    '--concurrent-fragments','8',
    ...([720,1080,1440].includes(size) ? ['--format-sort','res:' + size] : [])
  ];
}

const measuredPhases = ['metadata','download','audio','transcribe','ranking','comparison','export'];
function processingTotals(diagnostics) {
  const times = Object.fromEntries(measuredPhases.filter(phase => Number.isFinite(diagnostics[phase]) &&
    diagnostics[phase] > 0).map(phase => [phase,diagnostics[phase]]));
  const review = ['metadata','download','audio','transcribe','ranking'].reduce((sum,key) => sum + (times[key] || 0),0);
  return {review,total:Object.values(times).reduce((sum,ms) => sum+ms,0)};
}

module.exports = {rankingContext,downloadOptions,measuredPhases,processingTotals};
