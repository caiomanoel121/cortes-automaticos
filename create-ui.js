(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const prefs = window.cortesCreatePrefs;
  const state = prefs.parse(document.cookie);
  const quality = $('#quality-mode'), count = $('#clip-count'), duration = $('#clip-duration');
  const autoExport = $('#auto-export'), choices = $('#create-choices'), change = $('#create-change');
  const summary = $('#create-summary'), picks = [...document.querySelectorAll('[data-pick]')];

  const savedCount = document.cookie.match(/(?:^|; )cortesCount=([^;]+)/)?.[1];
  if ([...count.options].some(option => option.value === savedCount)) count.value = savedCount;

  function paint() {
    const long = prefs.isLong(duration.value);
    for (const button of picks) button.setAttribute('aria-pressed', String(state[button.dataset.pick] === button.dataset.value));
    for (const row of document.querySelectorAll('[data-short-only]')) row.hidden = long;
    if (['full','wide'].includes(state.layout)) $('#pick-corner').hidden = true;
    $('#long-video-note').hidden = !long;
    // Vídeos longos ignoram o estilo, mas ainda podem levar a legenda gravada.
    $('#burn-on-export').checked = state.captionStyle !== 'off';
    autoExport.checked = state.autoExport;
    const text = prefs.summary({...state, duration: duration.value, count: count.value, quality: quality.value});
    summary.querySelector('.format-thumb').dataset.layout = long ? 'long' : state.layout;
    summary.querySelector('strong').textContent = text.title;
    summary.querySelector('small').textContent = text.detail;
  }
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
    change.textContent = choices.hidden ? 'Mudar' : 'Fechar';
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
  window.cortesCreate = {showError};
  $('#video-url').addEventListener('input', () => showError());

  window.cortesSimple = {options: () => ({audioFirst: false, simple: {
    layout: state.layout, corner: state.corner, captionStyle: state.captionStyle === 'off' ? 'clean' : state.captionStyle,
    hook: false, cover: false, audioFirst: false, openEditor: true, request: ''}})};
  paint();
  // app.js restaura a duração salva depois deste arquivo.
  document.addEventListener('DOMContentLoaded', paint);
})();
