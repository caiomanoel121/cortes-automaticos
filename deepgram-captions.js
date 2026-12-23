const {groupCaptionWords} = require('./subtitle-tools');
const ENDPOINT = 'https://api.deepgram.com/v1/listen?model=nova-3&language=pt-BR&smart_format=true';
const MISSING_DEEPGRAM_KEY = 'Salve uma chave da Deepgram em Configurações › Vídeo e legendas.';

async function transcribeDeepgramChunk(bytes,{key,signal}) {
  if (!key) throw new Error(MISSING_DEEPGRAM_KEY);
  signal.throwIfAborted();
  const timeout = AbortSignal.timeout(120_000);
  let response, data;
  try {
    response = await fetch(ENDPOINT,{method:'POST',headers:{Authorization:'Token '+key,'Content-Type':'audio/flac'},
      body:bytes,signal:AbortSignal.any([signal,timeout]),redirect:'error'});
    if (response.ok) data = await response.json();
    else await response.body?.cancel().catch(() => {});
  } catch(error) {
    signal.throwIfAborted();
    if (timeout.aborted) throw new Error('A Deepgram demorou demais para responder.');
    throw new Error('Não consegui receber a transcrição da Deepgram. Confira a conexão.');
  }
  if ([401,403].includes(response.status)) throw new Error('A Deepgram recusou a chave de legendas.');
  if ([402,429].includes(response.status)) throw new Error('A Deepgram atingiu a cota ou o limite de chamadas da conta.');
  if (!response.ok) throw new Error('A Deepgram falhou ao transcrever o áudio (HTTP '+response.status+').');
  const alternative = data?.results?.channels?.[0]?.alternatives?.[0];
  if (!Array.isArray(alternative?.words)) throw new Error('A Deepgram retornou uma transcrição sem tempos válidos.');
  const words = alternative.words.flatMap(word => {
    const text = String(word.punctuated_word || word.word || '').trim();
    return text && Number.isFinite(word.start) && Number.isFinite(word.end) && word.start >= 0 && word.end > word.start
      ? [{start:word.start,end:word.end,text}] : [];
  });
  return {segments:groupCaptionWords(words),words};
}
module.exports = {transcribeDeepgramChunk,MISSING_DEEPGRAM_KEY};
