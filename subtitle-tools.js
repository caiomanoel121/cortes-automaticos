const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

const MODEL_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/c521a4b02f422512d734391fdf08bb08c0862f68/';
const GROQ_CAPTIONS = 'groq-large-v3';
const DEEPGRAM_CAPTIONS = 'deepgram-nova-3';
const MODEL_RATE = 32 * 1024 * 1024;
const models = new Map([
  ['large-v3', {
    label: 'Whisper Large-v3 completo', file: 'ggml-large-v3.bin', limit: 3095033483,
    hash: '64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2',
    base: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/'
  }],
  // Menor: ouve em cerca de metade do tempo e cabe em placas de 4 GB. É o piso de qualidade do app.
  ['rapida', { label: 'Whisper Large-v3 Turbo Q8', file: 'ggml-large-v3-turbo-q8_0.bin', limit: 874188075,
    hash: '317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1',
    base: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/' }],
  [GROQ_CAPTIONS, { label:'Groq · Whisper Large-v3' }],
  [DEEPGRAM_CAPTIONS, { label:'Deepgram · Nova-3' }],
]);
// Ler 3 GB a cada abertura custava de 3 a 30 segundos. O arquivo só é conferido de novo se mudar.
const verifiedList = file => path.join(path.dirname(file),'conferidos.json');
const verifiedMark = (file,hash) => { const s = fs.statSync(file); return [hash,s.size,s.mtimeMs,s.ctimeMs].join(':'); };
function readVerified(file) {
  try { return JSON.parse(fs.readFileSync(verifiedList(file),'utf8')) || {}; } catch { return {}; }
}
function wasVerified(file,hash) {
  try { return readVerified(file)[path.basename(file)] === verifiedMark(file,hash); } catch { return false; }
}
function markVerified(file,hash) {
  try { fs.writeFileSync(verifiedList(file),JSON.stringify({...readVerified(file),[path.basename(file)]:verifiedMark(file,hash)})); }
  catch (error) { console.warn('Conferência do modelo:',error.message); }
}

async function prepareModel(dir, modelId, signal, update) {
  const model = models.get(modelId);
  if (!model?.file) throw new Error('Escolha um modelo local de transcrição disponível.');
  const file = path.join(dir, model.file);
  if(process.env.CORTES_LEGACY_CAPTIONS && !fs.existsSync(file)){
    const original=path.join(process.env.CORTES_LEGACY_CAPTIONS,model.file);
    if(fs.existsSync(original)){
      const hash=crypto.createHash('sha256');
      update('Conferindo o modelo existente…');
      for await(const chunk of fs.createReadStream(original,{signal}))hash.update(chunk);
      if(hash.digest('hex')===model.hash)return original;
    }
  }
  await fs.promises.mkdir(dir, { recursive: true });
  const existing = await fs.promises.stat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing?.isFile() && existing.size > 0 && existing.size <= model.limit) {

    if (wasVerified(file,model.hash)) return file;
    update('Conferindo o modelo ' + model.label + '…');
    const digest = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file, { signal })) digest.update(chunk);
    if (digest.digest('hex') === model.hash) {
      markVerified(file,model.hash);
      return file;
    }
  }

  const temp = file + '.' + crypto.randomUUID() + '.part';
  const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(3600000)]);
  try {
    update('Baixando ' + model.label + '…', 0);
    const response = await fetch((model.base || MODEL_BASE) + model.file, { signal: downloadSignal });
    if (!response.ok || !response.body) throw new Error('O download do modelo falhou (HTTP ' + response.status + ').');
    const size = Number(response.headers.get('content-length')) || 0;
    if (size > model.limit) throw new Error('O arquivo do modelo excedeu o tamanho esperado.');
    let bytes = 0;
    const started = Date.now();
    const digest = crypto.createHash('sha256');
    async function* meter(source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        if (bytes > model.limit) throw new Error('O arquivo do modelo excedeu o tamanho esperado.');
        digest.update(chunk);
        const wait = (bytes / MODEL_RATE) * 1000 - (Date.now() - started);
        if (wait > 0) await delay(wait, undefined, { signal: downloadSignal });
        update('Baixando ' + model.label + '…', size ? Math.min(99, Math.round(bytes / size * 100)) : null);
        yield chunk;
      }
    }
    await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(temp, { flags: 'wx' }), { signal: downloadSignal });
    if (digest.digest('hex') !== model.hash) throw new Error('O arquivo do modelo não corresponde à versão esperada.');
    signal.throwIfAborted();
    await fs.promises.rename(temp, file);
    const stat = await fs.promises.stat(file);
    markVerified(file,model.hash);
    return file;
  } finally {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
  }
}

function normalizeSrt(value) {
  if (typeof value !== 'string' || value.length > 250_000 || value.includes('\0')) {
    throw new Error('A legenda SRT está vazia ou ultrapassa o tamanho permitido.');
  }
  const source = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!source) throw new Error('Escreva ou gere a legenda antes de salvar.');
  const blocks = source.split(/\n[ \t]*\n+/);
  const cues = blocks.map((block, index) => {
    const lines = block.split('\n');
    if (/^\d+\s*$/.test(lines[0])) lines.shift();
    const times = lines.shift()?.trim().match(/^(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})\s*-->\s*(\d{2,}:[0-5]\d:[0-5]\d[,.]\d{3})$/);
    const text = lines.join('\n').trim();
    if (!times || !text) throw new Error('Confira o texto e os tempos do bloco SRT ' + (index + 1) + '.');
    const start = times[1].replace('.', ','), end = times[2].replace('.', ',');
    const millis = value => {
      const [h, m, s, ms] = value.split(/[:,]/).map(Number);
      return ((h * 60 + m) * 60 + s) * 1000 + ms;
    };
    if (!(millis(end) > millis(start))) throw new Error('O fim precisa vir depois do início no bloco SRT ' + (index + 1) + '.');
    return [String(index + 1), start + ' --> ' + end, text].join('\n');
  });
  return cues.join('\n\n') + '\n';
}

function parakeetWordReader() {
  const words = [];
  return {
    words,
    push(line) {
      const token = line.match(/^\s*\[\s*\d+\]\s+id=.*?\bt0=\s*(\d+)\s+t1=\s*(\d+)\s+word_start=(true|false)\s+"(.*)"\s*$/);
      if (!token) return;
      const [,first,last,begins,piece] = token;
      const start = Number(first) / 100, end = Number(last) / 100;
      const text = piece.replaceAll('▁',' ').trim();
      if (!text) return;
      const previous = words.at(-1);
      if (!previous || begins === 'true') {
        words.push({start,end,text});
      } else {
        previous.text += text;
        previous.end = Math.max(previous.end,end);
      }
    }
  };
}

function groupCaptionWords(words) {
  const phrases = [];
  for (const word of words) {
    const last = phrases.at(-1);
    if (!last || word.start-last.end > 0.8 || word.end-last.start > 4
        || last.text.length+1+word.text.length > 76 || /[.!?…]["'’”)]*$/.test(last.text)) {
      phrases.push({...word});
    } else {
      last.text += ' ' + word.text;
      last.end = Math.max(last.end,word.end);
    }
  }
  return phrases;
}

// Compare local phrases, never isolated words that may recur elsewhere in the clip.
function repairWordTiming(words, reference) {
  const token = text => text.toLowerCase().normalize('NFD').replace(/[^\p{L}\d]/gu,'');
  const keys = list => list.flatMap((word,index) => {
    const parts = word.text.split('-').map(token).filter(Boolean);
    if (parts.length === 2 && /^(me|te|se|nos)$/.test(parts[1])) parts.reverse();
    return parts.map(key => ({key,index,...word}));
  });
  const a = keys(words), b = keys(reference);

  const adjusted = words.map(word=>({...word}));
  for (let i=0;i<a.length-1;i++) {
    const matches = [];
    for (let j=0;j<b.length-1;j++) {
      if (a[i].key !== b[j].key || Math.abs(a[i].start-b[j].start)>8) continue;
      let count = 1;
      while (a[i+count] && b[j+count] && a[i+count].key === b[j+count].key &&
             b[j+count].start-b[j+count-1].end < .75) count++;
      if (count >= 2) matches.push({count,j});
    }
    matches.sort((x,y)=>y.count-x.count);
    const best = matches[0];
    if (!best || matches[1]?.count === best.count) continue;
    const {j,count} = best;
    const shift = Math.abs(a[i].start-b[j].start);
    const stretched = a[i].end-a[i].start > 1.3;
    const resumed = count >= 3 && a[i+count+2] && b[j+count+2] &&
      a[i+count+1].key === b[j+count+1].key && a[i+count+2].key === b[j+count+2].key &&
      b[j+count+2].end-b[j].start < 4;
    if (!stretched && (count < 3 || (shift > 2 && count < 4 && !resumed))) continue;
    if (stretched && shift > .5 && b[j].start < a[i].end) {
      adjusted[a[i].index].start = b[j].start;
      continue;
    }
    if (shift < .35) continue;
    if (shift < .85 && count >= 3) {
      const offset = b[j].start-a[i].start;
      for (let k=a[i].index;k<words.length && words[k].start-a[i].start<3;k++) {
        if (k>a[i].index && words[k].start-words[k-1].end>.7) break;
        adjusted[k].start = Math.max(0,words[k].start+offset);
        adjusted[k].end = Math.min(words.at(-1).end,words[k].end+offset);
      }
      continue;
    }
    // Only adjust matching words. Never insert text from another recognizer.
    for (let k=0;k<count;k++) {
      const index = a[i+k].index;
      if (token(words[index].text) !== b[j+k].key) continue;
      adjusted[index].start = b[j+k].start;
      adjusted[index].end = b[j+k].end;
    }
  }
  // Reject shifts that would reorder or erase speech.
  if (adjusted.some((word,i)=>word.start>=word.end || (i && word.start<=adjusted[i-1].start))) return words;
  return adjusted.map((word,i)=>({...word,end:Math.min(word.end,adjusted[i+1]?.start ?? Infinity)}));
}


function dtwStarts(phrase,words) {
  const starts = [];
  for (const token of phrase.tokens || []) {
    if (/^\[_/.test(token.text)) continue;
    if (/^\s/.test(token.text) || !starts.length) starts.push(token.t_dtw/100);
  }
  return starts.length === words && starts.every((time,i) => time >= (starts[i-1] ?? 0)) ? starts : null;
}

function clipWords(phrases,from,to) {
  const words = [];
  phrases.forEach((phrase,i) => {
    const next = phrases[i+1];
    // Without this limit the last word would hold back the whole next phrase.
    const until = next ? from+(dtwStarts(next,next.text.split(/\s+/).length)?.[0] ?? next.start) : to;
    words.push(...phraseWords(phrase,from,to,words.at(-1)?.end,until));
  });
  return words;
}

// Word times of one decoded phrase. Whisper may return 20 s of speech as a single
// phrase, so splitting it by letters ignores pauses. DTW times follow the voice.
// `until` is when the next phrase begins.
function phraseWords(phrase,from,to,after = from,until = to) {
  const parts = phrase.text.split(/\s+/);
  const starts = dtwStarts(phrase,parts.length);
  if (starts) {
    const begin = Math.max(from,after);
    const minimum = Math.min(.065,(to-begin)/(parts.length*2));
    if (!(minimum > 0)) return [];
    let cursor = begin;
    return parts.map((text,i) => {
      const latest = to-(parts.length-i-1)*minimum;
      const start = Math.max(cursor,Math.min(from+starts[i],latest-minimum));
      const next = i === parts.length-1 ? until : from+starts[i+1];
      const end = Math.max(start+minimum,Math.min(latest,next,start+1.5));
      cursor = end;
      return {text,start,end};
    });
  }
  const weights = parts.map(part => Math.max(1,part.replace(/[^\p{L}\p{N}]/gu,'').length));
  const total = weights.reduce((a,b) => a+b,0);
  const start = Math.max(from+phrase.start,after);
  const end = Math.min(to,from+phrase.end,start+Math.max(1.5,parts.length*.85));
  if (end <= start) return [];
  let cursor = start;
  return parts.map((text,i) => {
    const next = i === parts.length-1 ? end : cursor+(end-start)*weights[i]/total;
    const word = {text,start:cursor,end:next};
    cursor = next;
    return word;
  });
}

// Carregar o texto anterior fazia frases inteiras se repetirem. Sem isso, dois caminhos de busca
// dão quase o mesmo texto que cinco (2,7% de diferença) em bem menos tempo.
const WHISPER_SEARCH = ['-bs','2','-bo','2','-mc','0'];
const transcriptionChoice = value => ['rapida','large-v3'].includes(value) ? value : 'auto';
const alignmentPreset = modelId => modelId === 'rapida' ? 'large.v3.turbo' : 'large.v3';
module.exports = {transcriptionChoice,alignmentPreset,WHISPER_SEARCH,wasVerified,markVerified,phraseWords, clipWords, repairWordTiming, GROQ_CAPTIONS, DEEPGRAM_CAPTIONS, models, prepareModel, normalizeSrt, parakeetWordReader, groupCaptionWords };




