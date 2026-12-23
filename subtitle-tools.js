const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

const MODEL_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/c521a4b02f422512d734391fdf08bb08c0862f68/';
const GROQ_CAPTIONS = 'groq-large-v3';
const DEEPGRAM_CAPTIONS = 'deepgram-nova-3';
const MODEL_RATE = 8 * 1024 * 1024;
const models = new Map([
  ['small', { label: 'Whisper Small', file: 'ggml-small-q5_1.bin', limit: 200_000_000, hash: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb' }],
  ['medium', { label: 'Whisper Medium', file: 'ggml-medium-q5_0.bin', limit: 560_000_000, hash: '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f' }],
  ['turbo', { label: 'Whisper Large-v3 Turbo', file: 'ggml-large-v3-turbo-q5_0.bin', limit: 590_000_000, hash: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', base: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/98aa99a/' }],
  ['parakeet', { label: 'Parakeet v3', file: 'ggml-parakeet-tdt-0.6b-v3-q8_0.bin', limit: 680_000_000, hash: '4d64e9e96c2792186d072fde0034df0ad670cf680a2f53069052ead827fd600e', base:'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/1a5397e/' }],
  [GROQ_CAPTIONS, { label:'Groq · Whisper Large-v3' }],
  [DEEPGRAM_CAPTIONS, { label:'Deepgram · Nova-3' }],
]);
const verified = new Map();

async function prepareModel(dir, modelId, signal, update) {
  const model = models.get(modelId);
  if (!model?.file) throw new Error('Escolha um modelo local de transcrição disponível.');
  const file = path.join(dir, model.file);
  await fs.promises.mkdir(dir, { recursive: true });
  const existing = await fs.promises.stat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing?.isFile() && existing.size > 0 && existing.size <= model.limit) {
    const mark = existing.size + ':' + existing.mtimeMs;
    if (verified.get(file) === mark) return file;
    update('Conferindo o modelo ' + model.label + '…');
    const digest = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file, { signal })) digest.update(chunk);
    if (digest.digest('hex') === model.hash) {
      verified.set(file, mark);
      return file;
    }
  }

  const temp = file + '.' + crypto.randomUUID() + '.part';
  const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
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
    verified.set(file, stat.size + ':' + stat.mtimeMs);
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

module.exports = { GROQ_CAPTIONS, DEEPGRAM_CAPTIONS, models, prepareModel, normalizeSrt, parakeetWordReader, groupCaptionWords };

