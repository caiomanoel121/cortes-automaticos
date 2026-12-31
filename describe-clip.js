// Dá outra descrição para um corte. O texto é sempre o que foi dito: a IA só escolhe as falas.
// Pedir um texto livre à IA leve trazia erros de português e fatos trocados.
const {spokenSentences} = require('./video-analysis');
const plain = text => String(text || '').replace(/#[\p{L}\p{N}_]+/gu,' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const system = 'Você escolhe a descrição de um vídeo curto para redes sociais. Recebe as falas do vídeo, numeradas. ' +
  'Escolha cinco opções diferentes. Cada opção tem uma fala ou duas falas seguidas que apresentam a situação e dão vontade de assistir, sem contar o final. ' +
  'Prefira falas completas, que façam sentido sozinhas. A melhor vem primeiro. Retorne somente JSON {"opcoes":[[0,1],[3],[2,3],[4],[5]]}.';

function sentences(clip,segments) {
  return spokenSentences(clip,segments).map(s => s.text.trim()).filter(text => text.length >= 12 && text.length <= 200);
}
const ending = text => /[.!?…]$/.test(text) ? text : text+'.';
async function describeAgain({clip,segments,used = [],ask}) {
  const lines = sentences(clip,segments);
  if (!lines.length) return null;
  const seen = [clip.description,...used].map(plain).filter(Boolean);
  const text = option => option.map(index => ending(lines[index])).join(' ');
  const valid = option => Array.isArray(option) && option.length > 0 && option.length <= 2 && option.every(index => Number.isInteger(index) && lines[index]) &&
    (option.length === 1 || option[1] === option[0]+1) && text(option).length <= 220;
  const fresh = option => !seen.includes(plain(text(option)));
  let options = [];
  try {
    const reply = await ask([{role:'system',content:system},{role:'user',content:lines.slice(0,40).map((line,index) => index+': '+line).join('\n').slice(0,3600)}]);
    if (Array.isArray(reply?.opcoes)) options = reply.opcoes.map(option => Number.isInteger(option) ? [option] : option);
  } catch (error) { console.warn('Outra descrição:',error.message); }
  // Sem IA, segue a ordem do vídeo e deixa o final por último.
  const plainOrder = lines.flatMap((_,index) => [[index,index+1],[index]]).sort((a,b) => (Math.max(...a) >= lines.length-1)-(Math.max(...b) >= lines.length-1));
  const chosen = [...options,...plainOrder].find(option => valid(option) && fresh(option));
  return chosen ? text(chosen) : null;
}
const lightest = (installed,catalog) => catalog.filter(model => installed.includes(model.id)).sort((a,b) => a.bytes-b.bytes)[0]?.id;
module.exports = {describeAgain,lightest,system};
