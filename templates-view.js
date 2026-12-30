// Modelos salvos pela pessoa, para textos e legendas.
(() => {
  'use strict';
  let items = [];
  const targets = {
    caption:{panel:$('#caption-templates'),read:() => window.captionStudio.look(),write:data => window.captionStudio.useLook(data)},
    text:{panel:$('#text-templates'),read:() => window.cortesEditor.textLook(),write:data => window.cortesEditor.useTextLook(data)}
  };
  function draw() {
    for (const [kind,{panel,read,write}] of Object.entries(targets)) {
      const mine = items.filter(item => item.kind === kind);
      const node = (tag,props,...children) => { const n = Object.assign(document.createElement(tag),props); n.append(...children); return n; };
      const message = node('small',{}); message.setAttribute('role','status');
      const list = node('select',{},...(mine.length ? mine.map(item => new Option(item.name,item.id)) : [new Option('Nenhum modelo salvo','')]));
      list.disabled = !mine.length;
      const name = node('input',{type:'text',maxLength:60,placeholder:'Nome do modelo'});
      name.setAttribute('aria-label','Nome do modelo');
      const send = async body => {
        try { items = (await api('/api/editor/templates',body)).items; draw(); }
        catch (error) { message.textContent = error.message; }
      };
      const button = (text,onclick,disabled) => node('button',{type:'button',className:'secondary',textContent:text,onclick,disabled});
      panel.replaceChildren(node('label',{},'Meus modelos',list),
        node('div',{className:'c5-row'},button('Usar',() => { const item = mine.find(i => i.id === list.value); if (item) write(item.data); },!mine.length),
          button('Apagar',() => { const item = mine.find(i => i.id === list.value); if (item && confirm('Apagar o modelo “'+item.name+'”?')) send({remove:item.id}); },!mine.length)),
        node('div',{className:'c5-row'},name,button('Salvar este visual',() => {
          const data = read();
          if (!name.value.trim()) { message.textContent = 'Dê um nome ao modelo.'; name.focus(); } else if (data) send({kind,name:name.value,data});
        })),message);
    }
  }
  draw();
  api('/api/editor/templates').then(reply => { items = reply.items || []; draw(); }).catch(() => {});
})();
