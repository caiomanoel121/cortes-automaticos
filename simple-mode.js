(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);

  // Precisa rodar antes de workspace-layout.js, que lista as abas de Configurações ao carregar.
  const tabs = $('[data-settings-section]');
  const firstPanel = $('[data-settings-panel]');
  const tab = tabs.cloneNode(false);
  tab.dataset.settingsSection = 'cuts';
  tab.textContent = 'Cortes';
  tab.removeAttribute('aria-current');
  tab.removeAttribute('id');
  tabs.parentNode.append(tab);
  const panel = make('section', {className: 'card settings-page', hidden: true});
  panel.dataset.settingsPanel = 'cuts';
  panel.append(make('h2', {textContent: 'Cortes'}));
  firstPanel.parentNode.insertBefore(panel, firstPanel);

  const options = $('#create-options');
  options.open = true;
  panel.append(options, $('#youtube-session'), $('#video-queue'));

  document.body.classList.add('simple-mode');
  $('#create-title').textContent = 'Criar cortes';
  $('#create-title').nextElementSibling.textContent = 'Revise os cortes e as legendas antes de exportar.';

  const count = $('#clip-count');
  const saved = document.cookie.match(/(?:^|; )cortesCount=([^;]+)/)?.[1];
  if ([...count.options].some(option => option.value === saved)) count.value = saved;
  count.addEventListener('change', () => { document.cookie = 'cortesCount=' + count.value + '; max-age=31536000; path=/; SameSite=Strict'; });
  const countLabel = document.querySelector('label[for="clip-count"]');
  if (countLabel) countLabel.textContent = 'Quantos cortes';

  const state = {layout: 'split', corner: 'tl', captionStyle: 'clean', hook: false, cover: false, audioFirst: false, openEditor: true};
  const group = (label, key, items) => {
    const box = make('div', {className: 'choice-group pick-'+key});
    const buttons = items.map(([value, text]) => {
      const button = make('button', {type: 'button', textContent: text});
      button.onclick = () => { state[key] = value; if(key==='captionStyle')$('#burn-on-export').checked=value!=='off'; paint(); };
      button.dataset.value = value;
      return button;
    });
    const paint = () => {
      buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === state[key])));
      if (key === 'layout') corner.hidden = state.layout === 'full';
    };
    box.append(make('span', {textContent: label}), ...buttons);
    box.paint = paint;
    return box;
  };
  const corner = group('Onde a câmera aparece na live', 'corner', [['tl', '↖ Em cima'], ['tr', '↗ Em cima'], ['bl', '↙ Embaixo'], ['br', '↘ Embaixo']]);
  const layout = group('Layout', 'layout', [['split', 'Câmera em cima'], ['full', 'Tela cheia'], ['webcam', 'Só câmera']]);
  const caption = group('Legenda · uma palavra por vez', 'captionStyle', [['clean', 'Clássica'], ['bold', 'Destaque'], ['pink', 'Rosa'], ['gold', 'Amarela'], ['box', 'Caixa'], ['off','Sem']]);
  const auto = $('#auto-export');
  auto.checked = false;
  const direct=auto.closest('label');direct.className='simple-toggle';direct.querySelector('span').textContent='Exportar automaticamente sem revisão';
  const appearance=make('section',{className:'cut-extras'});
  const amount=make('div',{className:'choice-group pick-amount'});
  amount.append(make('span',{textContent:'Quantos cortes'}));
  for(const opt of count.options){
    const btn=make('button',{type:'button',textContent:opt.value==='max'?'Máximo':opt.value});
    btn.dataset.value=opt.value;
    btn.onclick=()=>{count.value=opt.value;count.dispatchEvent(new Event('change',{bubbles:true}));};
    amount.append(btn);
  }
  const paintCount=()=>amount.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(count.value===b.dataset.value)));
  count.addEventListener('change',paintCount);paintCount();
  const format=make('div',{className:'check-grid'});
  const duration=$('#clip-duration').closest('.select-wrap').parentElement;
  format.append($('#profile-label'),duration);
  appearance.append(format,$('#duration-limits'),$('#context-duration-hint'),amount,layout,corner,caption,direct);

  appearance.append($('.quality-options'));
  $('#generate').textContent='✦  Gerar cortes';
  $('#create-title').textContent='Criar cortes';
  $('#create-title').nextElementSibling.textContent='Cole o link, escolha o estilo e gere seus cortes.';
  $('label[for="video-url"]').textContent='Link da live ou do vídeo';
  $('.create-footer').before(appearance);
  [corner, layout, caption].forEach(box => box.paint());

  window.cortesSimple = {options: () => ({audioFirst: state.audioFirst, simple: {...state, captionStyle:state.captionStyle==='off'?'clean':state.captionStyle, request: ''}})};
  const dashboard = $('.workspace-nav [data-page="dashboard"]');
  dashboard.style.display = '';
  const performance = make('button', {type: 'button', className: 'secondary', textContent: 'Ver desempenho'});
  performance.onclick = () => window.cortesLayout.showPage('dashboard', {focus: true});
  panel.append(performance);

  const more = make('button', {type: 'button', className: 'text-button', textContent: 'Mais opções'});
  more.onclick = () => window.cortesLayout.showPage('settings', {section: 'cuts', focus: true});
  $('.create-footer').after(more);

  // Cabeçalho do andamento: etapa atual e previsão de término.
  const list = $('#phase-list');
  const summary = make('p', {className: 'step-summary'});
  list.before(summary);
  let start = null;
  const update = () => {
    const steps = [...list.children];
    const index = steps.findIndex(step => step.classList.contains('active'));
    if (index < 0) { start = null; summary.textContent = ''; return; }
    const percent = parseFloat($('#progress-percent').textContent) || 0;
    if (!start || percent < start.percent) start = {time: Date.now(), percent};
    const elapsed = Date.now() - start.time;
    const done = percent - start.percent;
    let text = 'Etapa ' + (index + 1) + ' de ' + steps.length;
    if (elapsed > 30000 && done >= 5 && percent < 100) {
      const left = elapsed / done * (100 - percent);
      const end = new Date(Date.now() + left).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
      text += ' · faltam uns ' + Math.max(1, Math.round(left / 60000)) + ' min · pronto por volta das ' + end;
    }
    if (summary.textContent !== text) summary.textContent = text;
  };
  const observer = new MutationObserver(update);
  for (const node of [list, $('#progress-percent')]) observer.observe(node, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class']});

  // Botão e modal para apoiar o projeto via Pix.
  const PIX_CODE = '00020126360014BR.GOV.BCB.PIX0114+55839934004685204000053039865802BR5925Caio Manoel Ribeiro Caval6009SAO PAULO62140510kFFnHfT29q6304C10E';
  const supportBtn = make('button', {type: 'button', className: 'secondary workspace-folder', textContent: '☕ Apoiar projeto (Pix)'});
  supportBtn.style.marginTop = '8px';
  supportBtn.onclick = () => {
    const dialog = make('dialog', {className: 'card'});
    dialog.style.cssText = 'max-width:400px;width:90%;padding:24px;border-radius:18px;border:1px solid var(--line,#333);background:var(--card,#181a20);color:var(--ink,#f3f4f6);text-align:center;';
    const title = make('h3', {textContent: 'Apoiar o Cortes Automáticos'});
    title.style.margin = '0 0 8px';
    const sub = make('p', {textContent: 'Se o app te ajudou, apoie com qualquer valor via Pix:'});
    sub.style.cssText = 'margin:0 0 14px;font-size:14px;opacity:.85;';
    const qr = make('img', {src: '/pix-qrcode.png', alt: 'QR Code Pix'});
    qr.style.cssText = 'width:210px;height:210px;border-radius:12px;background:#fff;padding:8px;margin:0 auto 14px;display:block;';
    const keyInfo = make('p', {textContent: 'Chave Pix (telefone): +55 (83) 99340-0468'});
    keyInfo.style.cssText = 'margin:0 0 10px;font-size:13px;opacity:.9;';
    const codeBox = make('input', {type: 'text', readOnly: true, value: PIX_CODE});
    codeBox.style.cssText = 'width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid var(--line,#333);background:var(--input,#111);color:var(--ink,#f3f4f6);font-size:12px;margin-bottom:14px;';
    const actions = make('div', {style: 'display:flex;gap:10px;justify-content:center;'});
    const copyBtn = make('button', {type: 'button', className: 'primary', textContent: 'Copiar Pix Copia e Cola'});
    copyBtn.onclick = async () => {
      try { await navigator.clipboard.writeText(PIX_CODE); copyBtn.textContent = '✓ Copiado!'; }
      catch { codeBox.select(); document.execCommand('copy'); copyBtn.textContent = '✓ Copiado!'; }
      setTimeout(() => { copyBtn.textContent = 'Copiar Pix Copia e Cola'; }, 2500);
    };
    const closeBtn = make('button', {type: 'button', className: 'secondary', textContent: 'Fechar'});
    closeBtn.onclick = () => { dialog.close(); dialog.remove(); };
    dialog.oncancel = e => { e.preventDefault(); closeBtn.click(); };
    actions.append(copyBtn, closeBtn);
    dialog.append(title, sub, qr, keyInfo, codeBox, actions);
    document.body.append(dialog);
    dialog.showModal();
  };
  $('#rail-open-folder').after(supportBtn);
})();

