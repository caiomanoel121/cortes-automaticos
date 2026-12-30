(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);

  document.body.classList.add('simple-mode');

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

