(()=>{
'use strict';
const el=id=>document.getElementById(id);
const create=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
function remember(k,v){document.cookie='pilot_'+k+'='+v+'; max-age=31536000; path=/; SameSite=Strict'}
const saved=k=>document.cookie.split('; ').find(c=>c.startsWith('pilot_'+k+'='))?.split('=')[1];
const settings=create('details','');settings.className='quality-options pilot-extra';
settings.append(create('summary','Análise e assistência de IA'));
const toggles={};
for(const [k,label] of Object.entries({moments:'Destaques da transcrição',hooks:'Ganchos adaptativos',audio:'Picos de áudio',retention:'Estimativa de interesse'})){
 const field=create('label',label),input=document.createElement('input');
 input.type='checkbox';input.checked=saved(k)!=='0';input.onchange=()=>remember(k,+input.checked);
 toggles[k]=input;field.prepend(input);settings.append(field);
}
const learning=create('button','Configurar aprendizado por perfil');learning.type='button';learning.className='secondary';
learning.onclick=()=>window.cortesLayout.showPage('settings',{target:'memory-profile'});settings.append(learning);
document.querySelector('.cut-extras').append(settings);
function performanceFields(){
 const custom=el('performance-profile').value==='custom';
 el('pilot-device').closest('label').hidden=!custom||el('pilot-encoder').value!=='nvenc';
 for(const key of ['pilot-workers','pilot-mem','pilot-encoder','pilot-priority','cpu-threads']){
   el(key).disabled=!custom;
   el(key).closest('label').hidden=!custom;
 }
}
el('pilot-encoder').addEventListener('change',performanceFields);
el('performance-profile').addEventListener('change',performanceFields);
performanceFields();
window.cortesSecure.getAiPerformance().then(performanceFields).catch(()=>{});
const msg=create('small','');msg.setAttribute('role','alert');el('duration-limits').append(msg);
for(const id of ['clip-min','clip-max'])el(id).addEventListener('input',()=>msg.textContent=validPilotBounds()?'':'Use de 1 a 1800 s. O máximo deve ser igual ou maior que o mínimo.');
const panel=document.createElement('dialog');panel.id='pilot-notices';
panel.innerHTML='<header><h2>Notificações</h2><button class="secondary">Fechar</button></header><p>Azul · não lidas &nbsp; / &nbsp; Vermelho · pendentes</p><button class="secondary" id="mark050">Marcar todas como lidas</button><button class="secondary" id="clear050">Limpar todas</button><button class="secondary" id="unclear050" hidden>Desfazer</button><section></section>';
const logs=create('button','Abrir pasta de logs');
logs.className='secondary';
logs.onclick=async()=>{try{if(await window.cortesSecure.openLogs())throw Error()}catch{logs.textContent='Não foi possível abrir os logs'}};
panel.querySelector('section').before(logs);
document.body.append(panel);panel.querySelector('button').onclick=()=>panel.close();
let items=[],writing=Promise.resolve(),before=null;
// Avisos de um corte voltariam ao abrir o projeto, então fica só a chave do que foi limpo.
// Erros e avisos de memória saem de vez e podem aparecer de novo.
const dismissed=(list,gone)=>{
 const keep=list.filter(x=>!x.cleared&&!gone.includes(x)),old=list.filter(x=>x.cleared);
 return [...keep,...gone.filter(x=>!x.cleared&&!/^(error\/|memory-)/.test(x.key)).map(x=>({key:x.key,cleared:true})),...old];
};
const shown=list=>list.filter(x=>!x.cleared);
// fim da limpeza
function clear(gone){before=items;items=dismissed(items,gone);save()}
const historyApi=body=>api('/api/projects/pilot-history',body);
function draw(){
 const live=shown(items),unread=live.filter(x=>!x.read).length,pending=live.filter(x=>x.pending).length;
 el('mark050').disabled=!unread;el('clear050').disabled=!live.length;el('unclear050').hidden=!before;
 el('unread050').textContent=unread||'';el('pending050').textContent=pending||'';
 el('bell050').setAttribute('aria-label','Notificações, '+unread+' não lidas, '+pending+' pendentes');
 const list=panel.querySelector('section');list.replaceChildren();
 if(!live.length)list.append(create('p','Nenhuma notificação até agora.'));
 for(const item of live){
   const row=create('article','');
   row.append(create('small',(item.pending?'Pendente':item.solution?'Resolvido':'Informativo')+' · '+new Date(item.date).toLocaleString('pt-BR')),create('p',item.text));
   if(item.solution)row.append(create('p',item.solution));
   function action(label,fn){const b=create('button',label);b.className='secondary';b.onclick=()=>{item.read=true;fn();save()};row.append(b)}
   if(!item.read)action('Marcar como lida',()=>{});
   action('Limpar',()=>{before=items;items=dismissed(items,[item])});
   if(item.pending){
     if(item.project&&draftProject?.id===item.project&&draftProject.clips.some(c=>c.id===item.clip))action('Corrigir',()=>{
       panel.close();window.cortesLayout.showPage('review',{focus:false});
       document.querySelectorAll('.clip-card-open')[draftProject.clips.findIndex(c=>c.id===item.clip)]?.click();
     });
     const result=document.createElement('input');
     result.placeholder='Como você resolveu o problema?';result.maxLength=240;
     result.setAttribute('aria-label',result.placeholder);result.style.width='100%';row.append(result);
     const submit=create('button','Registrar solução');submit.className='secondary';
     submit.onclick=()=>{if(!result.value.trim()){result.focus();return;}item.solution=result.value.trim();item.read=true;item.pending=false;save()};
     row.append(submit);
   }
   list.append(row);
 }
}
function save(){
 items=items.slice(0,250);draw();
 writing=writing.then(()=>historyApi({items})).catch(()=>{panel.querySelector('p').textContent='Não foi possível salvar o histórico.'});
}
function add(key,text,pending,project,clip){
 if(items.some(x=>x.key===key))return;
 before=null;items.unshift({key,text:text.slice(0,380),pending,project,clip,date:Date.now(),read:false});
}
el('bell050').onclick=()=>{before=null;draw();panel.showModal()};
el('mark050').onclick=()=>{shown(items).forEach(x=>x.read=true);save()};
el('clear050').onclick=()=>clear(shown(items));
el('unclear050').onclick=()=>{items=before;before=null;save()};
draw();
const loaded=historyApi({}).then(data=>{items=data.items||[];draw()}).catch(()=>draw());
let restricted=false;
window.pilotUI={async pressure(low){
 if(low===restricted||typeof low!=='boolean')return;
 restricted=low;await loaded;
 add('memory-'+Date.now(),low?'Memória baixa. As próximas etapas usarão menos recursos.':'Memória recuperada. Perfil de processamento restaurado.',false);save();
},signals:()=>Object.fromEntries(Object.entries(toggles).map(([k,v])=>[k,v.checked])),async review(project){
 await loaded;
 project.clips.forEach((clip,i)=>{
   const prefix=project.id+'/'+clip.id+'/';
   const title=project.title+' · Corte '+(i+1)+' — ';
   for(const [k,v] of Object.entries(clip.warnings||{}))add(prefix+k,title+v,true,project.id,clip.id);
   if(clip.adjustment)add(prefix+'adjust',title+clip.adjustment,false);
 });
 save();
}};
for(const [error,label] of [[el('error'),el('error')],[el('create-error'),el('create-error').querySelector('span')]])new MutationObserver(async()=>{
 if(error.hidden||error.classList.contains('hidden')||!label.textContent.trim())return;
 const text=label.textContent.trim().slice(0,300);await loaded;add('error/'+text,text,true);save();
}).observe(error,{attributes:true,childList:true,subtree:true});
})();
