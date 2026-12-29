'use strict';

const instructions = [
  'Escolha um intervalo contínuo de falas com IDs # inclusivos para cada corte.',
  'Encontre primeiro o desfecho concreto. Inclua a consequência, ressalva ou verificação que completa a ideia.',
  'Volte até a primeira fala necessária para entender o que aconteceu. Inclua a pergunta que motivou a resposta, a situação inicial ou a afirmação que será corrigida.',
  'Confira os dois limites. Retire saudações, ajustes da gravação, pedidos ao público, mudanças de assunto e perguntas sem resposta nas bordas.',
  'Leia o trecho isoladamente. Preserve frases inteiras, negações e correções. Use tempos apenas para estimar a duração.',
].join(' ');

function refine(segments, first, last) {
  const original = {start_id:first, end_id:last};
  if (!Array.isArray(segments) || !Number.isInteger(first) || !Number.isInteger(last) ||
      first < 0 || last < first || last >= segments.length) return original;
  const line = i => String(segments[i]?.text ?? '').trim();
  const adjacent = i => {
    if (!line(i) || !line(i + 1)) return false;
    const gap = segments[i + 1].start - segments[i].end;
    return gap >= -0.25 && gap <= 1.2;
  };
  const complete = /[.!?…]["'”)]*$/u;
  const question = /\?["'”)]*$/u;
  const fragment = /(?:[,;:]|\b(?:porque|mas|quando|se|que|e))$/iu;
  const continues = i => adjacent(i) && !complete.test(line(i)) &&
    (fragment.test(line(i)) || /^\p{Ll}/u.test(line(i + 1)));

  // Only extend to a nearby sentence boundary. Leave unpunctuated streams alone.
  let start = first, end = last;
  while (start > first - 2 && continues(start - 1)) start--;
  if (start > 0 && adjacent(start - 1) && !complete.test(line(start - 1))) start = first;
  if (adjacent(start - 1) && question.test(line(start - 1)) &&
      !question.test(line(start)) && /^(?:sim|não|eu|por(?:que| isso)|na verdade|foi|claro)\b/iu.test(line(start))) start--;
  while (end < last + 2 && continues(end)) end++;
  if (!complete.test(line(end))) end = last;
  return {start_id:start, end_id:end};
}

module.exports = {instructions, refine};
