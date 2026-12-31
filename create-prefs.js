((root, make) => {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.cortesCreatePrefs = make();
})(globalThis, () => {
  'use strict';
  const DEFAULTS = Object.freeze({layout: 'split', corner: 'tl', captionStyle: 'clean', autoExport: false});
  const allowed = {layout: ['split', 'full', 'webcam', 'wide'], corner: ['tl', 'tr', 'bl', 'br'],
    captionStyle: ['clean', 'bold', 'pink', 'gold', 'box', 'off']};
  const layouts = {split: 'Câmera em cima', full: 'Tela cheia', webcam: 'Só câmera', wide: 'Horizontal'};
  const captions = {clean: 'legenda clássica', bold: 'legenda destaque', pink: 'legenda rosa',
    gold: 'legenda amarela', box: 'legenda em caixa', off: 'sem legenda'};
  const longDurations = {600: 'de 10 minutos', 1200: 'de 20 minutos', 'variable-long': 'de 10 a 30 minutos'};

  function parse(cookieText) {
    let value;
    try { value = JSON.parse(decodeURIComponent(/(?:^|; )cortesStyle=([^;]*)/.exec(cookieText)[1])); } catch {}
    const result = {...DEFAULTS};
    for (const key of Object.keys(allowed)) if (allowed[key].includes(value?.[key])) result[key] = value[key];
    result.autoExport = value?.autoExport === true;
    return result;
  }
  const serialize = ({layout, corner, captionStyle, autoExport}) =>
    'cortesStyle=' + encodeURIComponent(JSON.stringify({layout, corner, captionStyle, autoExport})) +
    '; max-age=31536000; path=/; SameSite=Strict';
  const isLong = duration => Object.hasOwn(longDurations, duration);

  function summary({layout, captionStyle, autoExport, duration, count, quality}) {
    const title = isLong(duration) ? 'Vídeo longo na horizontal' : layouts[layout] + ', ' + captions[captionStyle];
    const automatic = count === 'max', one = String(count) === '1';
    const fixed = longDurations[duration] || (/^\d+$/.test(duration) ? 'de cerca de ' + duration + ' segundos' : '');
    const flexible = {'variable-custom': 'nos limites escolhidos', 'variable-free': 'duração livre'}[duration] || 'duração automática';
    let detail;
    if (automatic && duration === 'variable-short') detail = 'O app escolhe a quantidade e a duração';
    else if (automatic) detail = 'Quantidade automática, ' + (fixed ? 'cortes ' + fixed : flexible);
    else detail = count + (one ? ' corte' : ' cortes') + (fixed ? ' ' + fixed : ', ' + flexible);
    if (quality === 'maximum') detail += ', qualidade máxima';
    if (autoExport) detail += one ? ', exportado sem revisar' : ', exportados sem revisar';
    return {title, detail};
  }
  const help = {
    youtube: {label: 'Entrar no YouTube', target: 'youtube-session'},
    space: {label: 'Escolher outra pasta', target: 'videos-dir'},
    ai: {label: 'Configurar a IA', target: 'ai-provider'},
    'ai-space': {label: 'Escolher outra pasta', target: 'ai-models-dir'},
    'ai-check': {label: 'Verificar a IA', target: 'settings-diagnostics'}
  };
  const errorHelp = code => Object.hasOwn(help, code) ? help[code] : null;
  return {DEFAULTS, parse, serialize, isLong, summary, errorHelp};
});
