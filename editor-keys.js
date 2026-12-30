// Atalhos do editor. A janela "Atalhos" é feita desta mesma tabela.
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesKeys = api;
})(function () {
  const key = (match,mods,action,combo,label) => ({match,ctrl:mods.includes('c'),shift:mods.includes('s'),action,combo,label});
  const KEYS = [
    key([' '],'','play','Espaço','Reproduzir ou pausar'),
    key(['b'],'c','split','Ctrl + B','Dividir no cursor'),
    key(['s'],'','split','S','Dividir no cursor'),
    key(['q'],'','cut-left','Q','Apagar à esquerda do cursor'),
    key(['w'],'','cut-right','W','Apagar à direita do cursor'),
    key(['delete','backspace'],'','delete','Delete','Apagar o que está selecionado'),
    key(['z'],'c','undo','Ctrl + Z','Desfazer'),
    key(['y'],'c','redo','Ctrl + Y','Refazer'),
    key(['z'],'cs','redo','Ctrl + Shift + Z','Refazer'),
    key(['c'],'c','copy','Ctrl + C','Copiar'),
    key(['v'],'c','paste','Ctrl + V','Colar no cursor'),
    key(['arrowleft'],'','frame-back','←','Voltar um quadro'),
    key(['arrowright'],'','frame-forward','→','Avançar um quadro'),
    key(['arrowleft'],'s','second-back','Shift + ←','Voltar 1 segundo'),
    key(['arrowright'],'s','second-forward','Shift + →','Avançar 1 segundo'),
    key(['i'],'','mark-in','I','Começar o corte no cursor'),
    key(['o'],'','mark-out','O','Terminar o corte no cursor'),
    key(['m'],'','marker','M','Pôr ou tirar um marcador')
  ];
  const typing = 'textarea,select,input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="color"]),[contenteditable="true"]';
  function actionFor(event) {
    const {target} = event, name = String(event.key).toLowerCase();
    if (event.altKey || event.isComposing || target?.closest?.(typing) || target?.closest?.('dialog,[role="dialog"]')) return null;
    if (name === ' ' && target?.closest?.('button,summary,a,input')) return null;
    if (name.startsWith('arrow') && target?.closest?.('[type="range"],[role="tablist"],[data-arrows]')) return null;
    const found = KEYS.find(k => k.match.includes(name) && k.ctrl === !!(event.ctrlKey || event.metaKey) && k.shift === !!event.shiftKey);
    return found?.action ?? null;
  }
  return {KEYS,actionFor};
});
