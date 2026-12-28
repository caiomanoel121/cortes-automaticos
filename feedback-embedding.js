const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {availableParallelism} = require('node:os');
const {writeAtomicJson} = require('./project-store');

const embeddingModel = 'qwen3-embedding:0.6b';
const dimensions = 1024;
const batchSize = 16;
const maxQueries = 24;
const maxCacheSize = 160;

function unitVector(vector) {
  if (!Array.isArray(vector) || vector.length !== dimensions || !vector.every(Number.isFinite)) return null;
  const length = Math.hypot(...vector);
  return length > 0 ? vector.map(value => value/length) : null;
}

function loadCache(file) {
  try {
    const {model,vectors} = JSON.parse(fs.readFileSync(file,'utf8'));
    if (model === embeddingModel && Array.isArray(vectors)) {
      return new Map(vectors.slice(0,maxCacheSize).flatMap(item => {
        const [hash,raw] = Array.isArray(item) ? item : [];
        const vector = unitVector(raw);
        return typeof hash === 'string' && vector ? [[hash,vector]] : [];
      }));
    }
  } catch {}
  return new Map();
}

function queryText(text) {
  const condensed = text.replace(/\s+/g,' ').trim();
  const width = 440;
  if (condensed.length <= width*4) return condensed;
  return Array.from({length:4},(_,index) => {
    const position = Math.round(index*(condensed.length-width)/3);
    return condensed.slice(position,position+width);
  }).join(' […] ');
}

async function embedBatch(input,signal,keepAlive) {
  const response = await fetch((process.env.CORTES_OLLAMA_URL || 'http://127.0.0.1:11434')+'/api/embed',{method:'POST',redirect:'error',signal,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model:embeddingModel,input,truncate:true,keep_alive:keepAlive,
      options:{num_gpu:0,num_ctx:2048,num_thread:Math.min(4,availableParallelism())}})});
  if (!response.ok) throw new Error('Ollama respondeu HTTP ' + response.status + ' ao calcular embeddings.');
  const {embeddings} = await response.json();
  if (embeddings?.length !== input.length) throw new Error('O Ollama retornou uma quantidade inesperada de vetores.');
  const vectors = embeddings.map(unitVector);
  if (vectors.some(vector => !vector)) throw new Error('O Ollama retornou vetores de memória inválidos.');
  return vectors;
}

async function semanticFeedback({file,examples,queries,signal}) {
  if (examples.length < 2 || !queries.length) return null;
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(90000)]);
  const cache = loadCache(file);
  const documents = examples.map(({entry}) => ({
    id:entry.id,text:entry.speech,hash:createHash('sha256').update(entry.speech).digest('hex')
  }));
  const missing = [...new Map(documents.filter(doc => !cache.has(doc.hash)).map(doc => [doc.hash,doc])).values()];
  const count = Math.min(maxQueries,queries.length);
  const sampled = Array.from({length:count},(_,index) => {
    const query = queries[Math.round(index*(queries.length-1)/Math.max(1,count-1))];
    return 'Instruct: Retrieve relevant examples of previously reviewed video clips for this transcript.\nQuery: ' + queryText(query);
  });
  const work = [...missing.map(doc => doc.text),...sampled];
  const queryVectors = [];
  let dirty = false;
  try {
    for (let start=0;start<work.length;start+=batchSize) {
      deadline.throwIfAborted();
      const batch = work.slice(start,start+batchSize);
      const vectors = await embedBatch(batch,deadline,start+batch.length >= work.length ? 0 : '1m');
      for (const [index,vector] of vectors.entries()) {
        const document = missing[start+index];
        if (document) {
          cache.set(document.hash,vector);
          dirty = true;
        } else queryVectors.push(vector);
      }
    }
  } finally {
    if (dirty) {
      try {
        const preferred = new Set(documents.map(doc => doc.hash));
        const vectors = [...cache].sort(([a],[b]) => Number(preferred.has(b))-Number(preferred.has(a))).slice(0,maxCacheSize);
        writeAtomicJson(file,{model:embeddingModel,vectors});
      } catch {}
    }
  }
  const scores = queryVectors.map(vector => new Map(documents.map(({id,hash}) => {
    const stored = cache.get(hash);
    return [id,vector.reduce((sum,value,index) => sum+value*stored[index],0)];
  })));
  return queries.map((_query,index) => scores[Math.round(index*(count-1)/Math.max(1,queries.length-1))]);
}

module.exports = {embeddingModel,semanticFeedback};
