'use strict';
// Ajudar a corrigir erros: a pessoa liga, vê tudo, salva, relata ou apaga.
(() => {
  const $id = id => document.getElementById(id), box = $id('report-box'), toggle = $id('report-on'), list = $id('report-list'), erase = $id('report-clear');
  if (!box || typeof window.labCall !== 'function') return;
  const ask = (...args) => window.labCall('report',args);
  const row = (name,value) => {
    const line = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name; dd.textContent = value; line.append(dt,dd); return line;
  };
  const reset = () => { erase.textContent = 'Apagar dados'; delete erase.dataset.sure; };
  function paint(state) {
    toggle.checked = state.on;
    // Desligado com dados guardados continua à vista, para poder apagar.
    box.hidden = !state.on && !state.videos.length;
    list.replaceChildren(row('Este PC',state.pc),...(state.videos.length ? state.videos.map(item => row(item.title,item.result)) : [row('Vídeos','Nenhum ainda')]));
    reset();
  }
  const guard = task => async () => { try { await task(); } catch (error) { toast(error.message); } };
  const load = guard(async () => paint(await ask('state')));
  async function see() {
    const dialog = document.createElement('dialog'), title = document.createElement('h2'), text = document.createElement('pre'), close = document.createElement('button');
    dialog.className = 'bold-dialog report-see'; title.id = 'report-see-title'; title.textContent = 'Tudo que está guardado';
    dialog.setAttribute('aria-labelledby',title.id); text.tabIndex = 0; text.textContent = await ask('full');
    close.type = 'button'; close.className = 'primary'; close.textContent = 'Fechar'; close.onclick = () => dialog.close();
    dialog.append(title,text,close); dialog.onclose = () => dialog.remove();
    document.getElementById('app-shell').append(dialog); dialog.showModal();
  }
  toggle.onchange = guard(async () => { try { paint(await ask('turn',toggle.checked)); } catch (error) { await load(); throw error; } });
  $id('report-save').onclick = guard(async () => { if (await window.cortesSecure.saveReport()) toast('Relatório salvo.'); });
  $id('report-github').onclick = guard(() => window.cortesSecure.openReport());
  $id('report-see').onclick = guard(see);
  erase.onclick = guard(async () => {
    if (!erase.dataset.sure) { erase.dataset.sure = '1'; erase.textContent = 'Apagar mesmo?'; return; }
    paint(await ask('clear')); toast('Dados apagados.');
  });
  erase.onblur = reset;
  document.addEventListener('click',event => { if (event.target.closest?.('[data-page=settings]')) load(); });
  load();
})();
