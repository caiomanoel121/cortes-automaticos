const ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MAX_UPLOAD_BYTES = 25_000_000;
const MISSING_GROQ_KEY = 'Salve uma chave da Groq em Configurações › Vídeo e legendas.';

function timedEntries(items,textField) {
  if (!Array.isArray(items)) return [];
  return items.flatMap(item => {
    const text = typeof item?.[textField] === 'string' ? item[textField].trim() : '';
    const start = item?.start, end = item?.end;
    return text && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
      ? [{start,end,text}] : [];
  });
}

async function transcribeGroqChunk(audio,{key,signal,wordTimes}) {
  if (!key) throw new Error(MISSING_GROQ_KEY);
  signal.throwIfAborted();
  if (audio.length > MAX_UPLOAD_BYTES) throw new Error('Este trecho ultrapassou os 25 MB aceitos pela Groq.');
  const form = new FormData();
  form.set('model','whisper-large-v3');
  form.set('language','pt');
  form.set('response_format','verbose_json');
  form.set('temperature','0');
  form.append('timestamp_granularities[]','segment');
  if (wordTimes) form.append('timestamp_granularities[]','word');
  form.set('file',new Blob([audio],{type:'audio/flac'}),'trecho.flac');

  const timeout = AbortSignal.timeout(120_000);
  let response;
  try {
    response = await fetch(ENDPOINT,{
      method:'POST',headers:{Authorization:'Bearer ' + key},body:form,
      signal:AbortSignal.any([signal,timeout]),redirect:'error'
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      switch (response.status) {
        case 401:
        case 403: throw new Error('A Groq recusou a chave. Confira a chave de transcrição nas configurações.');
        case 413: throw new Error('A Groq recusou o tamanho do áudio deste trecho.');
        case 429: throw new Error('A Groq atingiu o limite da sua conta. Aguarde a renovação da cota ou escolha um modelo local.');
        default: throw new Error('A Groq falhou ao transcrever o áudio (HTTP ' + response.status + ').');
      }
    }
    const result = await response.json();
    const segments = timedEntries(result?.segments,'text');
    const words = timedEntries(result?.words,'word');
    if (typeof result?.text !== 'string' && !segments.length && !words.length) {
      throw new Error('A Groq retornou uma transcrição inválida.');
    }
    if (result?.text?.trim() && !segments.length && !words.length) {
      throw new Error('A Groq retornou texto sem os tempos das legendas.');
    }
    return {segments,words};
  } catch (error) {
    signal.throwIfAborted();
    if (timeout.aborted) throw new Error('A Groq demorou demais para responder. Tente novamente ou use um modelo local.');
    if (error instanceof TypeError || error instanceof SyntaxError) {
      throw new Error('Não consegui receber a transcrição da Groq. Confira a conexão e tente novamente.');
    }
    throw error;
  }
}

module.exports = {transcribeGroqChunk,MISSING_GROQ_KEY};
