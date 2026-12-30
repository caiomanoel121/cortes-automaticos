(()=>{
'use strict';
const el=id=>document.getElementById(id);
const create=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
function remember(k,v){document.cookie='pilot_'+k+'='+v+'; max-age=31536000; path=/; SameSite=Strict'}
const saved=k=>document.cookie.split('; ').find(c=>c.startsWith('pilot_'+k+'='))?.split('=')[1];
const bar=create('div','');
bar.id='pilot-bar';
bar.innerHTML='<strong>ESTÚDIO <small>0.6.0</small></strong><div role="group" aria-label="Interface"><button id="basic050">Simples</button><button id="pro050">Profissional</button></div><button id="bell050" aria-label="Notificações"><svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0"/></svg><b id="unread050"></b><b id="pending050"></b></button>';
el('workspace').prepend(bar);
function mode(pro){
 document.body.classList.toggle('pro050',pro);
 el('basic050').setAttribute('aria-pressed',!pro);
 el('pro050').setAttribute('aria-pressed',pro);
 el('draft-review').dataset.mode=pro?'edit':'quick';
 if(typeof draftProject!=='undefined' && draftProject?.clips?.length)updateDraftSelection();
 if(typeof draftProject!=='undefined'&&draftProject?.clips?.length)window.cortesEditor?.updateMode();
 remember('mode',pro?'pro':'simple');
}
el('basic050').onclick=el('draft-show-list').onclick=()=>mode(false);
el('pro050').onclick=()=>mode(true);
mode(saved('mode')==='pro');
const settings=create('details','');settings.className='quality-options pilot-extra';
settings.append(create('summary','Análise e assistência de IA'));
const toggles={};
for(const [k,label] of Object.entries({moments:'Destaques da transcrição',hooks:'Ganchos adaptativos',audio:'Picos de áudio',retention:'Estimativa de interesse'})){
 const field=create('label',label),input=document.createElement('input');
 input.type='checkbox';input.checked=saved(k)!=='0';input.onchange=()=>remember(k,+input.checked);
 toggles[k]=input;field.prepend(input);settings.append(field);
}
const learning=create('button','Configurar aprendizado por perfil');learning.type='button';learning.className='secondary';
learning.onclick=()=>window.cortesLayout.showPage('settings',{section:'learning',focus:true});settings.append(learning);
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
panel.innerHTML='<header><h2>Notificações</h2><button class="secondary">Fechar</button></header><p>Azul · não lidas &nbsp; / &nbsp; Vermelho · pendentes</p><button class="secondary" id="mark050">Marcar todas como lidas</button><section></section>';
const logs=create('button','Abrir pasta de logs');
logs.className='secondary';
logs.onclick=async()=>{try{if(await window.cortesSecure.openLogs())throw Error()}catch{logs.textContent='Não foi possível abrir os logs'}};
panel.querySelector('section').before(logs);
document.body.append(panel);panel.querySelector('button').onclick=()=>panel.close();
let items=[],writing=Promise.resolve();
const historyApi=body=>api('/api/projects/pilot-history',body);
function draw(){
 const unread=items.filter(x=>!x.read).length,pending=items.filter(x=>x.pending).length;
 el('unread050').textContent=unread;el('pending050').textContent=pending;
 el('bell050').setAttribute('aria-label','Notificações, '+unread+' não lidas, '+pending+' pendentes');
 const list=panel.querySelector('section');list.replaceChildren();
 if(!items.length)list.append(create('p','Nenhuma notificação até agora.'));
 for(const item of items){
   const row=create('article','');
   row.append(create('small',(item.pending?'Pendente':item.solution?'Resolvido':'Informativo')+' · '+new Date(item.date).toLocaleString('pt-BR')),create('p',item.text));
   if(item.solution)row.append(create('p',item.solution));
   function action(label,fn){const b=create('button',label);b.className='secondary';b.onclick=()=>{item.read=true;fn();save()};row.append(b)}
   if(!item.read)action('Marcar como lida',()=>{});
   if(item.pending){
     if(item.project&&draftProject?.id===item.project&&draftProject.clips.some(c=>c.id===item.clip))action('Corrigir',()=>{
       panel.close();window.cortesLayout.showPage('review',{focus:false});
       document.querySelectorAll('.clip-card-open')[draftProject.clips.findIndex(c=>c.id===item.clip)]?.click();mode(true);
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
 items.unshift({key,text:text.slice(0,380),pending,project,clip,date:Date.now(),read:false});
}
el('bell050').onclick=()=>{draw();panel.showModal()};
el('mark050').onclick=()=>{items.forEach(x=>x.read=true);save()};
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
for(const [error,shown] of [[el('error'),el('error')],[el('create-error'),el('create-error').querySelector('span')]])new MutationObserver(async()=>{
 if(error.hidden||error.classList.contains('hidden')||!shown.textContent.trim())return;
 const text=shown.textContent.trim().slice(0,300);await loaded;add('error/'+text,text,true);save();
}).observe(error,{attributes:true,childList:true,subtree:true});
})();
