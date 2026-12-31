(function(root,make){const api=make();if(typeof module==='object')module.exports=api;else api.start(root.document)})(globalThis,()=>{
'use strict';
// Desenhos de 24x24 em traço, um por ajuste.
const ICONS={
 'trash-original':'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
 'videos-dir':'<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z"/>',
 'thumbnail-limit':'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',
 'youtube-browser':'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.500-7 8-7s8 2 8 7"/>',
 'use-youtube-session':'<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
 'check-app-update':'<path d="M20 11a8 8 0 0 0-14-4.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.500L20 15M20 20v-5h-5"/>',
 'support-slot':'<path d="M12 20s-7.500-4.600-7.500-10A4.200 4.200 0 0 1 12 7.300 4.200 4.200 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z"/>',
 'ai-provider':'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
 'performance-profile':'<path d="M4 17a8 8 0 1 1 16 0M12 17l4-6"/>',
 'learn-from-cuts':'<path d="M12 3 2 8l10 5 10-5zM6 10.500V16c2 2 10 2 12 0v-5.500"/>',
 'memory-profile':'<path d="M4 5h16v14H4zM8 10h8M8 14h5"/>',
 'diverse-clips':'<path d="M4 7h4l8 10h4M4 17h4l2-2.500M14 9.500 16 7h4M18 4.500 20.500 7 18 9.500M18 14.500l2.500 2.500-2.500 2.500"/>',
 'semantic-memory':'<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
 'prepare-semantic-memory':'<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
 'use-trained-ranker':'<path d="m12 3 2.700 5.800 6.300.800-4.600 4.400 1.200 6.300L12 17.200l-5.600 3.100 1.200-6.300L3 9.600l6.300-.800z"/>',
 'rank-training-mode':'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
 'train-ranker':'<path d="M5 20V11M12 20V4M19 20v-6"/>',
 'download-resolution':'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 9v6M7 12h4M11 9v6M14 9v6h1.500a3 3 0 0 0 0-6z"/>',
 'trim-pauses':'<path d="M3 12h4M17 12h4M9 8l3 4-3 4M15 8l-3 4 3 4"/>',
 'recognition-cleanup':'<path d="M4 6h16M4 11h10M4 16h7M15 15l5 5M20 15l-5 5"/>',
 'q-context':'<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M12 8v3M12 13.500v.100"/>',
 'q-captions':'<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h4M14 14h3"/>',
 'q-repeat':'<rect x="4" y="4" width="11" height="11" rx="2"/><path d="M19 9v9a2 2 0 0 1-2 2H9"/>',
 'q-audio':'<path d="M4 10v4h4l5 4V6L8 10zM17 9.500a4 4 0 0 1 0 5"/>',
 'q-hook':'<path d="M13 3 5 13.500h6L10 21l8-10.500h-6z"/>',
 'a-moments':'<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 10.500h8"/>',
 'a-hooks':'<path d="M13 3 5 13.500h6L10 21l8-10.500h-6z"/>',
 'a-audio':'<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.500v3"/>',
 'a-retention':'<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>',
 'framing':'<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/>',
 'speaker-engine':'<circle cx="9" cy="9" r="3.500"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M17 8a4 4 0 0 1 0 6M19.500 5.500a8 8 0 0 1 0 11"/>',
 'pilot-encoder':'<path d="M4 8h16v12H4zM4 8l2-4 4 4M10 8l2-4 4 4M16 8l2-4 2 4"/>',
 'pilot-workers':'<rect x="3" y="7" width="8" height="13" rx="2"/><rect x="13" y="4" width="8" height="13" rx="2"/>',
 'pilot-priority':'<path d="M12 20V5M6 11l6-6 6 6"/>',
 'cpu-threads':'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
 'pilot-mem':'<rect x="3" y="8" width="18" height="8" rx="2"/><path d="M7 11v2M11 11v2M15 11v2M6 16v3M18 16v3"/>',
 'pilot-device':'<rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="9" cy="12" r="2.500"/><path d="M15 10v4"/>',
 'gpu-mode':'<path d="M12 3l2.200 6.300L20.500 12l-6.300 2.700L12 21l-2.200-6.300L3.500 12l6.300-2.700z"/>',
 'gpu-layers':'<path d="m12 4 9 4.500-9 4.500-9-4.500zM3 13l9 4.500 9-4.500"/>',
 'context-tokens':'<path d="M5 4h14v16H5zM9 9h6M9 13h6"/>',
 'adaptive-context':'<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
 'two-pass-ranking':'<circle cx="8" cy="12" r="5"/><circle cx="16" cy="12" r="5"/>',
 'transcription-model':'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
 'enable-whisper-vulkan':'<path d="M13 3 5 13.500h6L10 21l8-10.500h-6z"/>',
 'advanced-ai-dir':'<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z"/>',
 'auto-python':'<path d="m8 8-5 4 5 4M16 8l5 4-5 4M13.500 5l-3 14"/>',
 'clipsai-token':'<circle cx="8" cy="15" r="4.500"/><path d="m11.500 11.500 8-8M16 7l3 3"/>',
 'install-clipsai':'<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h4M14 14h3"/>',
 'install-talknet':'<rect x="3" y="7" width="12" height="10" rx="2"/><path d="m15 11 6-3v8l-6-3"/>',
 'manual-model':'<path d="M7 11V5.500a1.500 1.500 0 0 1 3 0V11l6 1.500a3 3 0 0 1 2 3.500l-1 4H9l-4-6a1.500 1.500 0 0 1 2-2z"/>',
 'ai-model':'<path d="M12 3l2.200 6.300L20.500 12l-6.300 2.700L12 21l-2.200-6.300L3.500 12l6.300-2.700z"/>',
 'ollama-install-dir':'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9l3 3-3 3M13 15h3"/>',
 'ai-models-dir':'<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z"/>',
 'open-dashboard':'<path d="M3 12h4l3-8 4 16 3-8h4"/>'
};
const asPills=labels=>labels.length<=4&&labels.join('').length<=44;
const svg=(doc,inner)=>{const box=doc.createElement('i');box.className='opt-icon';box.setAttribute('aria-hidden','true');box.innerHTML='<svg viewBox="0 0 24 24">'+inner+'</svg>';return box};

function pills(doc,select){
 const bar=doc.createElement('div');bar.className='seg opt-seg';bar.setAttribute('role','group');
 bar.setAttribute('aria-label',select.closest('.opt')?.querySelector('b')?.textContent||'');
 const proto=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select),'value');
 const sync=()=>{for(const b of bar.children){b.setAttribute('aria-pressed',String(b.dataset.value===proto.get.call(select)));b.disabled=select.disabled}};
 for(const option of select.options){
  const b=doc.createElement('button');b.type='button';b.dataset.value=option.value;b.textContent=option.textContent;
  b.onclick=event=>{event.preventDefault();if(select.value===option.value)return;select.value=option.value;select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}))};
  bar.append(b);
 }
 // O restante do app grava direto em select.value; as pílulas acompanham.
 Object.defineProperty(select,'value',{configurable:true,get(){return proto.get.call(this)},set(v){proto.set.call(this,v);sync()}});
 select.addEventListener('change',sync);
 new MutationObserver(sync).observe(select,{attributes:true,attributeFilter:['disabled']});
 select.classList.add('seg-source');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
 select.after(bar);select.closest('.opt')?.classList.add('has-seg');sync();
}

function start(doc){
 const home=doc.getElementById('app-settings');if(!home)return;
 for(const panel of home.querySelectorAll('.settings-page')){
  const groups=[...panel.querySelectorAll('.settings-group')];if(!groups.length)continue;
  const tabs=doc.createElement('div');tabs.className='group-tabs';tabs.setAttribute('role','group');tabs.setAttribute('aria-label',panel.querySelector('h2')?.textContent||'Assuntos');
  const show=group=>{groups.forEach((g,i)=>{g.open=g===group;tabs.children[i].setAttribute('aria-pressed',String(g===group))})};
  for(const group of groups){
   const b=doc.createElement('button');b.type='button';
   b.append(group.querySelector('summary svg').cloneNode(true),doc.createTextNode(group.querySelector('summary b').textContent));
   b.onclick=()=>show(group);tabs.append(b);
   // Outras partes do app abrem um grupo direto (por exemplo, a conta do YouTube).
   group.addEventListener('toggle',()=>{if(group.open)show(group);else if(!groups.some(g=>g.open))show(group)});
   group.querySelector('summary').addEventListener('click',event=>event.preventDefault());
  }
  groups[0].closest('#thumbnail-slot')?groups[0].parentElement.before(tabs):groups[0].before(tabs);
  show(groups[0]);
 }
 for(const [id,inner] of Object.entries(ICONS)){
  const key=id.startsWith('a-')?doc.querySelector('[data-analysis="'+id.slice(2)+'"]'):id.startsWith('q-')?home.querySelector('[data-quality="'+id.slice(2)+'"]'):doc.getElementById(id);
  key?.closest('.opt')?.prepend(svg(doc,inner));
 }
 for(const select of home.querySelectorAll('.opt > select'))if(asPills([...select.options].map(o=>o.textContent)))pills(doc,select);
}
return {ICONS,asPills,start};
});
