((root, make) => {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.cortesSettings = make();
})(globalThis, () => {
  'use strict';
  const SECTION_ALIAS = {storage: 'general', cuts: 'general', analysis: 'ai', learning: 'ai', video: 'advanced'};
  const gb = bytes => (bytes / 1e9).toFixed(1).replace('.', ',') + ' GB';
  const state = item => item.installed ? 'Pronta para usar.' : 'Baixa ' + gb(item.bytes) + ' na primeira vez que você usar.';
  function pairText({normal, maximum}) {
    return [
      {title: 'Normal', text: 'Rápida, para o dia a dia. ' + state(normal)},
      {title: 'Máxima', text: maximum.id === normal.id
        ? 'Neste PC usa a mesma IA do Normal, com uma análise mais cuidadosa.'
        : 'Mais cuidadosa e mais demorada. ' + state(maximum)}
    ];
  }
  return {SECTION_ALIAS, pairText};
});
