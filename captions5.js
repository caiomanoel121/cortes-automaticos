(() => {
  'use strict';
  const root = document.querySelector('#captions5');
  const lane = document.querySelector('#caption5-lane');
  if (!root || !lane) return;
  const current = () => draftProject?.clips[draftIndex];
  const defaults = {font:'Arial',size:6,color:'#ffffff',outline:2,background:false,y:80};
  const round = n => Math.round(n*1000)/1000;
  let selected=0, owner, oldCues, bounds, pendingFocus;
  root.innerHTML = `
    <div class="c5-row"><button type="button" data-add>＋ Nova frase</button>
    <button type="button" class="secondary" data-reset>Usar transcrição</button></div>
    <div class="c5-row"><button type="button" class="secondary" data-undo disabled>↶ Desfazer</button>
    <button type="button" class="secondary" data-redo disabled>↷ Refazer</button></div>
    <small data-info role="status"></small>
    <select data-list aria-label="Frase selecionada"></select>
    <div data-fields>
      <textarea rows="3" maxlength="4096" aria-label="Texto da legenda" placeholder="Escreva a legenda"></textarea>
      <div class="c5-row"><label>Início (s)<input type="number" step="0.001" data-start></label>
      <label>Fim (s)<input type="number" step="0.001" data-end></label></div>
      <div class="c5-row"><button type="button" class="secondary" data-split>Dividir frase</button>
      <button type="button" class="secondary" data-remove>Excluir</button></div>
      <div class="c5-row"><label>Fonte<select data-key="font"><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Impact</option></select></label>
      <label>Cor<input type="color" data-key="color"></label></div>
      <label>Tamanho<input type="range" min="2" max="12" data-key="size"></label>
      <label>Contorno<input type="range" min="0" max="6" data-key="outline"></label>
      <label>Posição vertical<input type="range" min="5" max="95" data-key="y"></label>
      <label><input type="checkbox" data-key="background"> Fundo preto</label>
      <button type="button" class="secondary" data-all>Aplicar estilo a todas do corte</button>
    </div>
    <small>Tempos relativos ao corte. O SRT salva texto e tempos, sem estilo.</small>`;
  const find = selector => root.querySelector(selector);
  const list=find('[data-list]'), text=find('textarea'), info=find('[data-info]');
  const from=find('[data-start]'), to=find('[data-end]');
  const preview=document.querySelector('#clip-preview-captions');
  const player=document.querySelector('#clip-player');
  const canvas=document.querySelector('#clip-canvas-area');
  const native=document.querySelector('.clip-native-caption-frame');
  const overlay=document.createElement('span');
  overlay.className='c5-overlay';
  player.append(overlay);
  const legacyFrames=document.querySelectorAll('#clip-caption-on-frame,#clip-caption-on-video');
  legacyFrames.forEach(frame=>frame.addEventListener('click',()=>openAt(draftTime())));

  const histories=new WeakMap();
  function historyFor(c){
    if(!histories.has(c))histories.set(c,{undo:[],redo:[]});
    return histories.get(c);
  }
  function updateButtons(c){
    const history=historyFor(c);
    find('[data-undo]').disabled=!history.undo.length;
    find('[data-redo]').disabled=!history.redo.length;
  }
  function remember(c,key){
    const history=historyFor(c);
    const now=performance.now();
    if(!key||history.key!==key||now-history.time>750){
      history.undo.push({items:c.customCaptions??null,index:Number(list.value)});
      if(history.undo.length>50)history.undo.shift();
    }
    history.time=now;
    history.key=key;
    history.redo.length=0;
    updateButtons(c);
  }
  function restore(direction){
    const c=current();
    if(!c||c.exported||draftSubmitting)return;
    const history=historyFor(c);
    const entry=history[direction].pop();
    if(!entry)return;
    history[direction==='undo'?'redo':'undo'].push({items:c.customCaptions??null,index:selected});
    history.key=null;
    c.customCaptions=entry.items;
    selected=entry.index;
    queueEditorSave();
    refresh();
    if(!entry.items)refreshDraftCaptions();
  }
  find('[data-undo]').onclick=()=>restore('undo');
  find('[data-redo]').onclick=()=>restore('redo');
  function rows(c) {
    if(c.customCaptions) return c.customCaptions.map((row,i)=>i===selected?{...row}:row);
    const edits=new Map(c.captionEdits||[]);
    return previewCues.map(cue=>({...defaults,start:cue.start,end:cue.end,
      text:edits.get(cue.id)??cue.original,y:Math.min(95,Math.round((c.layout?.captionY??.8)*100)),
      background:c.captionStyle==='box',color:c.captionStyle==='gold'?'#ffdf75':'#ffffff'}));
  }
  function save(items,rebuild=true) {
    const c=current();
    remember(c,rebuild?null:selected+':'+(document.activeElement?.dataset.key||'text'));
    if(!c.customCaptions) {
      draftCaptionPanel.hidden=true;
      find('[data-reset]').hidden=false;
      info.textContent='Legendas personalizadas · '+items.length;
    }
    c.customCaptions=items;
    c.burnCaptions??=draftCaptionBurn.checked;
    queueEditorSave();
    if(rebuild) refresh();
    else {
      list.options[selected].textContent=label(items[selected],c);
      timeline(c,items);
      paint();
    }
  }
  function choose(index,focus=true) {
    const c=current(), item=rows(c)[index];
    if(!item || c.exported)return;
    draftVideo.pause();
    draftEnd=null;
    if(focus&&!c.customCaptions&&!draftCaptionPanel.open) pendingFocus={c,index};
    selected=index;
    seekDraftTime(Math.max(c.start,Math.min(c.end,item.start)));
    if(focus){
      window.trackStudio?.close?.();
      document.querySelector('#editor-tab-captions').click();
    }
    refresh();
    if(focus) text.focus();
  }
  function openAt(at) {
    const c=current();
    if(c)choose(rows(c).findIndex(item=>item.start<=at&&at<item.end));
  }
  function label(item,c) {
    return (item.start<c.start||item.end>c.end?'⚠ ':'')+round(item.start-c.start)+' s · '+(item.text.slice(0,70)||'Sem texto');
  }
  function timeline(c,items) {
    const zoom=document.querySelector('#timeline-zoom').value;
    const media=draftMediaBounds(c);
    const margin=zoom==='full'?Infinity:zoom==='clip'?0:zoom==='minute'?60:15;
    const start=Math.max(media.start,c.start-margin), end=Math.min(media.end,c.end+margin);
    const fragment=document.createDocumentFragment();
    items.forEach((item,i)=>{
      const a=Math.max(start,c.start,item.start), b=Math.min(end,c.end,item.end);
      if(b<=a)return;
      const button=document.createElement('button');
      button.type='button';
      button.style.left=100*(a-start)/(end-start)+'%';
      button.style.width=100*(b-a)/(end-start)+'%';
      button.title=button.textContent=label(item,c);
      button.setAttribute('aria-pressed',String(i===selected));
      button.onpointerdown=e=>e.stopPropagation();
      button.onclick=e=>{e.stopPropagation();choose(i);};
      fragment.append(button);
    });
    lane.replaceChildren(fragment);
  }
  function refresh() {
    const c=current();
    if(c!==owner) selected=0;
    owner=c;
    if(pendingFocus?.c!==c || c?.customCaptions) pendingFocus=null;
    oldCues=previewCues;
    bounds=c?.start+':'+c?.end;
    root.hidden=!c||c.exported;
    draftCaptionPanel.hidden=Boolean(c?.customCaptions&&!c.exported);
    lane.replaceChildren();
    if(root.hidden){paint();return;}
    updateButtons(c);
    const items=rows(c);
    if(pendingFocus && items.length)selected=pendingFocus.index;
    selected=Math.max(0,Math.min(items.length-1,selected));
    const item=items[selected];
    find('[data-reset]').hidden=!c.customCaptions;
    list.hidden=find('[data-fields]').hidden=!item;
    list.replaceChildren(...items.map((row,i)=>new Option(label(row,c),i,false,i===selected)));
    info.textContent=!item?'Adicione uma frase na posição atual.':c.customCaptions?
      'Legendas personalizadas · '+items.length:'Editar cria uma cópia personalizada da transcrição.';
    if(item){
      text.value=item.text;
      from.value=round(item.start-c.start);
      to.value=round(item.end-c.start);
      root.querySelectorAll('[data-key]').forEach(input=>{
        input[input.type==='checkbox'?'checked':'value']=item[input.dataset.key];
      });
    }
    timeline(c,items);
    paint();
  }
  function paint() {
    const c=current();
    if(c&&c===owner&&(bounds!==c.start+':'+c.end||(!c.customCaptions&&oldCues!==previewCues))){
      refresh();
      if(pendingFocus && previewCues.length){
        pendingFocus=null;
        text.focus();
      }
      return;
    }
    const items=c?.exported?undefined:c?.customCaptions;
    if(items)draftCaptionBurn.disabled=Boolean(draftSubmitting);
    const at=draftTime();
    legacyFrames.forEach(frame=>frame.classList.toggle('c5-muted',!!items));
    const active=[];
    if(items&&preview.checked){
      items.forEach((item,index)=>{
        if(at>=item.start&&at<item.end&&item.text.trim())active.push({item,index});
      });
    }
    if(!active.length){
      if(overlay.childElementCount)overlay.replaceChildren();
      overlay.cueSignature='';
      return;
    }
    const parent=player.getBoundingClientRect();
    const frame=document.querySelector('#clip-stage').hidden?native:canvas;
    const rect=frame.getBoundingClientRect();
    const side=Math.min(parent.width,parent.height);
    const w=c.square?side:rect.width,h=c.square?side:rect.height;
    const left=c.square?(parent.width-side)/2:rect.left-parent.left;
    const top=c.square?(parent.height-side)/2:rect.top-parent.top;
    const signature=JSON.stringify([w,h,left,top,active]);
    if(overlay.cueSignature===signature)return;
    overlay.cueSignature=signature;
    overlay.replaceChildren();
    Object.assign(overlay.style,{width:w+'px',height:h+'px',left:left+'px',top:top+'px'});
    const unit=Math.min(w,h)/100;
    active.forEach(({item,index})=>{

      const span=document.createElement('span');
      span.textContent=item.text;
      const size=Math.min(item.size*unit,Math.sqrt(.65*w*h/Array.from(item.text).length));
      Object.assign(span.style,{fontFamily:item.font,fontSize:size+'px',color:item.color,
        webkitTextStroke:2*item.outline*unit/10+'px black',background:item.background?'black':'transparent'});
      span.onclick=e=>{e.stopPropagation();choose(index);};
      overlay.append(span);
      const inset=Math.min(h/2,span.offsetHeight/2);
      span.style.top=Math.max(inset,Math.min(h-inset,h*item.y/100))+'px';
    });
  }
  list.onchange=()=>choose(Number(list.value),false);
  find('[data-add]').onclick=()=>{
    const c=current(), items=rows(c);
    const start=Math.max(c.start,Math.min(draftTime(),c.end-.1));
    selected=items.length;
    items.push({...defaults,text:'Nova legenda',start,end:Math.min(c.end,start+2)});
    save(items);
    choose(selected);
    text.select();
  };
  find('[data-reset]').onclick=()=>{
    if(!confirm('Substituir todas as frases personalizadas pela transcrição?'))return;
    remember(current());
    current().customCaptions=null;
    queueEditorSave();
    refresh();
    refreshDraftCaptions();
  };
  find('[data-remove]').onclick=()=>{
    const items=rows(current());
    items.splice(selected,1);
    save(items);
  };
  find('[data-split]').onclick=()=>{
    const items=rows(current()), row=items[selected];
    const pos=text.selectionStart||Math.floor(row.text.length/2);
    const left=row.text.slice(0,pos).trim(),right=row.text.slice(pos).trim();
    const at=round(row.start+(row.end-row.start)*pos/row.text.length);
    if(!left||!right||!(at>row.start&&at<row.end)){
      info.textContent='Coloque o cursor entre duas palavras para dividir.';return;
    }
    items.splice(selected,1,{...row,text:left,end:at},{...row,text:right,start:at});
    selected++;
    save(items);
    choose(selected);
  };
  find('[data-all]').onclick=()=>{
    const items=rows(current());
    const style=Object.fromEntries(Object.keys(defaults).map(k=>[k,items[selected][k]]));
    save(items.map(item=>({...item,...style})));
  };
  from.onchange=to.onchange=()=>{
    const c=current(), items=rows(c);
    const start=from.valueAsNumber,end=to.valueAsNumber;
    if(!(start>=0&&end>start&&end<=round(c.end-c.start))){
      refresh();info.textContent='Use início e fim dentro do corte, nessa ordem.';return;
    }
    Object.assign(items[selected],{start:c.start+start,end:c.start+end});
    save(items);
    choose(selected,false);
  };
  text.oninput=()=>{
    const items=rows(current());
    items[selected].text=text.value;
    save(items,false);
  };
  root.querySelectorAll('[data-key]').forEach(input=>input.oninput=()=>{
    const items=rows(current());
    items[selected][input.dataset.key]=input.type==='checkbox'?input.checked:
      input.type==='range'?input.valueAsNumber:input.value;
    save(items,false);
  });
  document.querySelector('#timeline-zoom').addEventListener('change',refresh);
  preview.addEventListener('change',paint);
  const observer=new ResizeObserver(paint);
  [canvas,player,native].forEach(node=>observer.observe(node));
  document.querySelector('#square5')?.addEventListener('change',()=>requestAnimationFrame(paint));
  window.captionStudio={refresh,paint};
})();




