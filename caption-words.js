// Tempo de cada palavra de uma frase: o medido, quando há; senão, dividido pelo tamanho.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.cortesWords = factory();
})(typeof window === 'undefined' ? this : window, () => {
  'use strict';
  function normalWord(text) {
    return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  }

  function timedWords(cue,measured) {
    const words = cue.text.trim().split(/\s+/).filter(Boolean);
    const candidates = measured.filter(word => word.start < cue.end + .015 && word.end > cue.start + .015);
    const same = candidates.length === words.length &&
      words.every((word,index) => normalWord(word) === normalWord(candidates[index].text));
    const weight = word => Math.max(1,normalWord(word).length);
    const total = words.reduce((sum,word) => sum + weight(word),0);
    let cursor = cue.start;
    return words.map((text,index) => {
      const start = index === 0 ? cue.start : same ? Math.max(cursor,Math.min(cue.end,candidates[index].start)) : cursor;
      const end = index === words.length-1 ? cue.end : same
        ? Math.max(start,Math.min(cue.end,candidates[index+1].start))
        : start + (cue.end-cue.start)*weight(text)/total;
      cursor = end;
      return {text,start,end};
    });
  }
  // O vídeo mostra uma palavra por vez; o tempo da frase é dividido pelo tamanho de cada uma.
  function singleWords(cues) {
    return cues.flatMap(cue => {
      const parts = cue.text.trim().split(/\s+/).filter(Boolean), total = parts.reduce((sum,part) => sum + part.length,0);
      let start = cue.start;
      return parts.map((text,index) => {
        const end = index === parts.length-1 ? cue.end : start + (cue.end-cue.start)*text.length/total, item = {start,end,text};
        start = end;
        return item;
      });
    });
  }
  return {normalWord,timedWords,singleWords};
});
