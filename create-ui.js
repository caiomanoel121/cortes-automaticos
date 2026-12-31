(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const prefs = window.cortesCreatePrefs;
  const state = prefs.parse(document.cookie);
  const quality = $('#quality-mode'), count = $('#clip-count'), duration = $('#clip-duration');
  const autoExport = $('#auto-export'), choices = $('#create-choices'), change = $('#create-change');
  const summary = $('#create-summary'), samples = $('#caption-samples'), stage = $('#stage-sample');
  const looks = window.cortesLooks, art = window.cortesArt;
  samples.innerHTML = [...looks.names, 'off'].map(name => '<button type="button" role="radio" data-pick="captionStyle" data-value="' + name + '"><span class="sample">' + art.svg(0) +
    '<span class="clip-caption-on-frame"></span></span><span class="sample-name">' + (looks.labels[name] || 'Sem legenda') + '</span></button>').join('');
  const picks = [...document.querySelectorAll('[data-pick]')];

  const savedCount = document.cookie.match(/(?:^|; )cortesCount=([^;]+)/)?.[1];
  if ([...count.options].some(option => option.value === savedCount)) count.value = savedCount;

  function paint() {
    const long = prefs.isLong(duration.value);
    for (const button of picks) {
      const chosen = state[button.dataset.pick] === button.dataset.value, radio = button.role === 'radio';
      button.setAttribute(radio ? 'aria-checked' : 'aria-pressed', String(chosen));
      if (radio) button.tabIndex = chosen ? 0 : -1;
    }
    for (const row of document.querySelectorAll('[data-short-only]')) row.hidden = long;
    $('#look-tools').hidden = long || state.captionStyle === 'off';
    if (['full','wide'].includes(state.layout)) $('#pick-corner').hidden = true;
    $('#long-video-note').hidden = !long;
    // Vídeos longos ignoram o estilo, mas ainda podem levar a legenda gravada.
    $('#burn-on-export').checked = state.captionStyle !== 'off';
    autoExport.checked = state.autoExport;
    const text = prefs.summary({...state, duration: duration.value, count: count.value, quality: quality.value});
    summary.textContent = text.detail;
    stage.dataset.layout = long ? 'wide' : state.layout;
    stage.dataset.long = long;
    paintSamples();
  }
  // As amostras usam o mesmo desenho e as mesmas medidas do vídeo pronto.
  const cues = [{start: 0, end: 1, text: 'Sobrou'}, {start: 1, end: 2, text: 'só'}, {start: 2, end: 3, text: 'eu'}];
  let word = 1;
  stage.innerHTML = '<div class="stage-cam">' + art.svg(0) + '</div><div class="stage-game">' + art.svg(3) + '</div><span class="clip-caption-on-frame"></span>';
  const look = () => ({color: state.captionColor || null, scale: Number(state.captionScale)});
  function sample(element, name, horizontal, width, height) {
    element.hidden = name === 'off' || !width;
    if (!element.hidden) looks.show(element, {cues, time: word + .5, name, look: look(), horizontal,
      pos: looks.placeOf(state.captionPlace, horizontal), width, height});
  }
  function paintSamples() {
    for (const button of samples.children) {
      const box = button.firstChild;
      sample(box.lastChild, button.dataset.value, false, box.clientWidth * 1.06, box.clientWidth * 16 / 9);
    }
    const long = stage.dataset.long === 'true';
    sample(stage.lastChild, long ? 'off' : state.captionStyle, stage.dataset.layout === 'wide', stage.clientWidth, stage.clientHeight);
  }
  const page = document.querySelector('[data-page-panel=create]');
  setInterval(() => {
    if (document.hidden || page.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    word = (word + 1) % 3;
    paintSamples();
  }, 520);
  new ResizeObserver(paintSamples).observe(stage);
  samples.onkeydown = event => {
    const all = [...samples.children], columns = getComputedStyle(samples).gridTemplateColumns.split(' ').length;
    const step = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns}[event.key];
    if (!step) return;
    event.preventDefault();
    const next = all[(all.indexOf(document.activeElement) + step + all.length) % all.length];
    next.click();
    next.focus();
  };
  function save() {
    document.cookie = prefs.serialize(state);
    paint();
  }
  for (const button of picks) button.onclick = () => { state[button.dataset.pick] = button.dataset.value; save(); };
  autoExport.addEventListener('change', () => { state.autoExport = autoExport.checked; save(); });
  count.addEventListener('change', () => {
    document.cookie = 'cortesCount=' + count.value + '; max-age=31536000; path=/; SameSite=Strict';
    paint();
  });
  duration.addEventListener('change', paint);
  quality.addEventListener('change', paint);

  const toggle = (button, target, open) => {
    target.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  change.onclick = () => {
    toggle(change, choices, choices.hidden);
    if (!choices.hidden) choices.scrollIntoView({block: 'nearest'});
  };
  const queue = $('#video-queue'), showQueue = $('#show-queue');
  showQueue.onclick = () => {
    toggle(showQueue, queue, queue.hidden);
    queue.open = !queue.hidden;
    if (queue.open) $('#queue-links').focus();
  };

  const errorBox = $('#create-error'), errorText = errorBox.querySelector('span'), errorButton = errorBox.querySelector('button');
  function showError(message, code) {
    const help = message ? prefs.errorHelp(code) : null;
    errorText.textContent = message || '';
    errorBox.hidden = !message;
    errorButton.hidden = !help;
    if (!help) return;
    errorButton.textContent = help.label;
    errorButton.onclick = () => code === 'youtube' && window.cortesYoutubeLogin ? window.cortesYoutubeLogin() : window.cortesLayout.showPage('settings', {target: help.target, focus: true});
  }
  // Com pouca memória o app usa a IA leve, mas a pessoa pode insistir na mais forte.
  const memory = $('#memory-note'), memoryText = memory.querySelector('span'), memoryButton = memory.querySelector('button');
  let strong = false;
  function showMemory(short) {
    memory.hidden = !short;
    memory.classList.toggle('is-strong', strong);
    memoryText.textContent = strong ? 'A IA mais forte pode deixar o PC lento, demorar muito ou parar no meio. Feche outros programas antes.'
      : 'Pouca memória livre agora. Este vídeo vai usar uma IA mais leve.';
    memoryButton.textContent = strong ? 'Voltar para a mais leve' : 'Usar a mais forte mesmo assim';
  }
  memoryButton.onclick = () => { strong = !strong; showMemory(true); };
  window.cortesCreate = {showError, showMemory, strongAi: () => strong && !memory.hidden};
  $('#video-url').addEventListener('input', () => showError());

  window.cortesSimple = {options: () => ({audioFirst: false, simple: {
    layout: state.layout, corner: state.corner, captionStyle: state.captionStyle === 'off' ? 'clean' : state.captionStyle,
    captionLook: look(), captionPlace: state.captionPlace,
    hook: false, cover: false, audioFirst: false, openEditor: true, request: ''}})};
  paint();
  // app.js restaura a duração salva depois deste arquivo.
  document.addEventListener('DOMContentLoaded', paint);
})();
