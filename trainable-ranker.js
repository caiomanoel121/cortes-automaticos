const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {profileKey} = require('./review-preferences');
const {writeAtomicJson} = require('./project-store');
const {dimensions,predict} = require('./rank-training');

const formats = new Set(['vertical-curto','horizontal-curto','vertical-longo','horizontal-longo']);
const ignoredWords = new Set('para você porque gente então aqui assim quando quem qual isso essa esse eles elas estava fomos mais muito nosso minha como mesmo ainda tudo suas seus pelo pela tambem'.split(' '));

function vectorize(text) {
  const vector = Array(dimensions).fill(0);
  const terms = String(text || '').slice(0,700).toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .match(/\b[a-z0-9]{3,}\b/g) || [];
  const tokens = terms.filter(term => !ignoredWords.has(term));
  const phrases = new Set(tokens.flatMap((token,index) => index ? [token,tokens[index-1]+' '+token] : [token]));
  for (const phrase of phrases) {
    let hash = 2166136261;
    for (let index=0;index<phrase.length;index++) hash = Math.imul(hash ^ phrase.charCodeAt(index),16777619);
    vector[(hash >>> 0)%dimensions] += hash & 0x40000000 ? -1 : 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map(value => Math.round(value/norm*100000)/100000);
}

function trainingData(entries,profile) {
  const byFormat = new Map();
  for (const entry of entries) {
    if (!formats.has(entry.format) || entry.discardReason === 'quality') continue;
    const rows = byFormat.get(entry.format) || [];
    rows.push(entry);
    byFormat.set(entry.format,rows);
  }
  const groups = [...byFormat].flatMap(([format,selected]) => {
    const positives = selected.filter(entry => entry.decision !== 'descartado').length;
    const negatives = selected.length-positives;
    if (!positives || !negatives) return [];
    return [{format,sources:[...new Set(selected.map(entry => entry.source))],rows:selected.map(entry => {
      const label = entry.decision === 'descartado' ? 0 : 1;
      return {label,importance:0.5/(label ? positives : negatives),features:vectorize(entry.speech)};
    })}];
  });
  const snapshot = createHash('sha256').update(JSON.stringify({profile,groups})).digest('hex');
  return {groups,snapshot};
}

function rankerStore(file) {
  function read() {
    try {
      const data = JSON.parse(fs.readFileSync(file,'utf8'));
      if (data.version === 1 && Array.isArray(data.profiles)) return data.profiles;
    } catch(error) {
      if (error.code !== 'ENOENT') console.warn('Classificador local indisponível:',error.message);
    }
    return [];
  }

  function save(profile,groups,results,backend) {
    if (!['cpu','gpu'].includes(backend) || !Array.isArray(results) || results.length !== groups.length) {
      throw new Error('Resultado do treino inválido.');
    }
    const models = groups.map(({format,rows,sources},index) => {
      const {format:resultFormat,weights} = results[index] || {};
      if (resultFormat !== format || !Array.isArray(weights) || weights.length !== dimensions ||
          !weights.every(value => Number.isFinite(value) && Math.abs(value) <= 20)) {
        throw new Error('Os pesos do treinamento são inválidos.');
      }
      const loss = rows.reduce((sum,{label,importance,features}) => {
        const score = predict(features,weights);
        return sum-importance*Math.log(label ? score : 1-score);
      },0);
      if (loss >= Math.log(2)-0.0001) return null;
      return {format,weights,sources,examples:rows.length};
    }).filter(Boolean);
    if (!models.length) throw new Error('Os exemplos são parecidos demais para distinguir as escolhas. Registre mais cortes.');
    const key = profileKey(profile);
    const state = {key,backend,trainedAt:Date.now(),models};
    writeAtomicJson(file,{version:1,profiles:[state,...read().filter(item => item.key !== key)].slice(0,40)});
    return summary(profile);
  }

  function summary(profile) {
    const state = read().find(item => item?.key === profileKey(profile));
    if (!state) return null;
    return {backend:state.backend,trainedAt:state.trainedAt,
      formats:state.models.map(model => model.format),examples:state.models.reduce((total,model) => total+model.examples,0)};
  }

  function find(profile,format,source) {
    const entry = read().find(item => item?.key === profileKey(profile));
    const model = entry?.models?.find(item => item.format === format);
    if (!model || model.sources?.includes(source) || model.weights?.length !== dimensions) return null;
    return model.weights.every(Number.isFinite) ? model : null;
  }

  return {save,summary,find};
}

function adjustRanking(candidate,model) {
  const prediction = predict(vectorize(candidate.text),model.weights);
  const confidence = Math.min(1,model.examples/20);
  const adjustment = 12*confidence*(2*prediction-1);
  candidate.learnedScore = Math.max(0,Math.min(100,candidate.score+adjustment));
}

module.exports = {trainingData,rankerStore,adjustRanking,vectorize};
