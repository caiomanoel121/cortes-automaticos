// Em placas pequenas a pessoa escolhe a transcrição, com o tempo estimado de cada uma.
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector), select = $('#transcription-model');
  const names = {'large-v3':'Mais precisa',rapida:'Mais rápida'};
  const about = {'large-v3':'Perde menos palavras, mas fica bem mais lenta neste PC.',rapida:'Boa qualidade e cabe neste PC. Pode perder uma palavra ou outra.'};
  const time = option => 'Cerca de ' + option.minutes + ' min para um vídeo de 20 min' + (option.measured ? ', medido neste PC.' : ', estimativa.');
  const load = () => window.labCall('speechPlan',[select.value]);
  async function paint() {
    if (!window.labCall) return;
    try {
      const plan = await load(), using = plan.options.find(option => option.id === plan.using);
      $('#speech-plan').textContent = 'Este PC: ' + plan.hardware + '. Usa a ' + names[using.id] + '. ' + time(using);
    } catch { $('#speech-plan').textContent = ''; }
  }
  // Devolve falso quando a pessoa fecha a janela sem escolher.
  async function confirm() {
    if (!window.labCall) return true;
    const plan = await load().catch(() => null);
    if (!plan?.ask) return true;
    const dialog = document.createElement('dialog');
    dialog.className = 'bold-dialog speech-ask';
    dialog.setAttribute('aria-labelledby','speech-ask-title');
    const title = Object.assign(document.createElement('h3'),{id:'speech-ask-title',textContent:'Como transcrever neste PC?'});
    const text = Object.assign(document.createElement('p'),{textContent:'Seu PC usa ' + plan.hardware + '. Dá para mudar depois em Configurações.'});
    dialog.append(title,text,...plan.options.slice().sort((a,b) => b.recommended-a.recommended).map(option => {
      const button = Object.assign(document.createElement('button'),{type:'button',value:option.id,className:option.recommended ? 'primary' : 'secondary'});
      button.append(Object.assign(document.createElement('b'),{textContent:names[option.id] + (option.recommended ? ', indicada' : '')}),
        Object.assign(document.createElement('span'),{textContent:about[option.id]}),Object.assign(document.createElement('span'),{textContent:time(option)}));
      button.onclick = () => dialog.close(option.id);
      return button;
    }));
    $('#app-shell').append(dialog);
    dialog.showModal();
    await new Promise(done => dialog.addEventListener('close',done,{once:true}));
    dialog.remove();
    if (!dialog.returnValue) return false;
    select.value = dialog.returnValue;
    await saveVideoEnhancements();
    paint();
    return true;
  }
  select.addEventListener('change',paint);
  $('[data-page=settings]')?.addEventListener('click',paint);
  window.cortesSpeech = {confirm,paint};
})();
