(() => {
  'use strict';
  const root = document.querySelector('#captions5');
  const look = document.querySelector('#captions5-look');
  if (!root || !look) return;
  const current = () => draftProject?.clips[draftIndex];
  const defaults = {font:'Arial',size:6,color:'#ffffff',outline:2,background:false,y:80};
  const round = n => Math.round(n*1000)/1000;
  let selected=0, owner, oldCues, bounds, pendingFocus;
  root.innerHTML = `
    <small data-info role="status"></small>
    <select data-list aria-label="Frase selecionada"></select>
    <div data-fields>
      <textarea rows="3" maxlength="4096" aria-label="Texto da legenda" placeholder="Escreva a legenda"></textarea>
      <div class="c5-row"><label>Início (s)<input type="number" step="0.001" data-start></label>
      <label>Fim (s)<input type="number" step="0.001" data-end></label></div>
      <div class="c5-row"><button type="button" class="secondary" data-split>Dividir frase</button>
      <button type="button" class="secondary" data-reset>Voltar à transcrição</button></div>
    </div>`;
  look.innerHTML = `
    <div data-look>
      <div class="c5-row"><label>Fonte<select data-key="font"><option>Arial</option><option>Verdana</option><option>Georgia</option><option>Impact</option></select></label>
      <label>Cor<input type="color" data-key="color"></label></div>
      <label>Tamanho<input type="range" min="2" max="12" data-key="size"></label>
      <label>Contorno<input type="range" min="0" max="6" data-key="outline"></label>
      <label>Posição vertical<input type="range" min="5" max="95" data-key="y"></label>
      <label class="editor-check"><input type="checkbox" data-key="background"> Fundo preto</label>
      <div class="c5-row"><label class="editor-check"><input type="checkbox" data-spoken> Cor na palavra falada</label>
      <label>Cor da palavra<input type="color" data-spoken-color></label></div>
      <label>Entrada<select data-enter><option value="">Nenhuma</option><option value="fade">Aparecer</option><option value="pop">Crescer</option></select></label>
      <button type="button" class="secondary" data-all>Aplicar estilo a todas do corte</button>
    </div>
    <small>Tempos relativos ao corte. O SRT salva texto e tempos, sem estilo.</small>`;
  const find = selector => root.querySelector(selector) ?? look.querySelector(selector);
  const spoken=find('[data-spoken]'), spokenColor=find('[data-spoken-color]'), enter=find('[data-enter]');
  const looks=[...Object.keys(defaults),'highlight','effect','viral','look'];
  const withLook=(item,data)=>{
    const next={...item};
    for(const key of looks) if(data[key]===undefined) delete next[key]; else next[key]=data[key];
    return next;
  };
  const inputs = [...look.querySelectorAll('[data-key]')];
  const styleRow = document.querySelector('#caption-style-row');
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

  const place = c => c.captionPos ? {x:Math.round(c.captionPos.x*100),y:Math.round(c.captionPos.y*100)}
    : {y:Math.min(95,Math.round((c.layout?.captionY??.8)*100))};
  function rows(c) {
    if(c.customCaptions) return c.customCaptions.map((row,i)=>i===selected?{...row}:row);
    const edits=new Map(c.captionEdits||[]);
    return previewCues.map(cue=>({...defaults,start:cue.start,end:cue.end,
      text:edits.get(cue.id)??cue.original,...place(c),
      ...(window.cortesLooks.isViral(c.captionStyle)?{viral:c.captionStyle,...(c.captionLook?{look:c.captionLook}:{}),...(c.captionPos?{}:{y:c.layout?.captionY&&c.layout.captionY!==.9?Math.round(c.layout.captionY*100):Math.round(100*window.cortesLooks.placeOf('bottom',window.cortesComposition.clipFormat(c,draftProject.horizontal)==='horizontal').y)})}:{}),
      background:c.captionStyle==='box',color:c.captionLook?.color||(c.captionStyle==='gold'?'#ffdf75':'#ffffff')}));
  }
  function save(items,rebuild=true) {
    const c=current();
    if(!c.customCaptions) {
      draftCaptionPanel.hidden=true;
      find('[data-reset]').hidden=false;
      info.textContent='Legendas personalizadas · '+items.length;
    }
    c.customCaptions=items;
    c.burnCaptions??=draftCaptionBurn.checked;
    queueEditorSave(rebuild ? undefined : 'caption'+selected+':'+(document.activeElement?.dataset.key||'text'));
    if(rebuild) refresh();
    else {
      list.options[selected].textContent=label(items[selected],c);
      window.cortesScreen?.draw();
      paint();
    }
  }
  function choose(index,focus=true) {
    const c=current(), item=rows(c)[index];
    if(!item || c.exported)return;
    draftVideo.pause();
    resetDraftRange();
    if(focus&&!c.customCaptions&&!draftCaptionPanel.open) pendingFocus={c,index};
    selected=index;
    seekDraftTime(Math.max(c.start,Math.min(c.end,item.start)));
    if(focus){
      window.trackStudio?.close?.();
      window.cortesScreen?.select('caption',[c.customCaptions?String(index):'cue:'+previewCues[index]?.id]);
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
  function refresh() {
    const c=current();
    if(c!==owner) selected=0;
    owner=c;
    if(pendingFocus?.c!==c || c?.customCaptions) pendingFocus=null;
    oldCues=previewCues;
    bounds=c?.start+':'+c?.end;
    root.hidden=!c||c.exported;
    draftCaptionPanel.hidden=Boolean(c?.customCaptions&&!c.exported);
    if(styleRow)styleRow.hidden=Boolean(c?.customCaptions?.some(item=>!item.viral));
    if(root.hidden){paint();return;}
    const items=rows(c);
    if(pendingFocus && items.length)selected=pendingFocus.index;
    selected=Math.max(0,Math.min(items.length-1,selected));
    const item=items[selected];
    find('[data-reset]').hidden=!c.customCaptions;
    list.hidden=find('[data-fields]').hidden=find('[data-look]').hidden=!item;
    list.replaceChildren(...items.map((row,i)=>new Option(label(row,c),i,false,i===selected)));
    info.textContent=!item?'Adicione uma frase na posição atual.':c.customCaptions?
      'Legendas personalizadas · '+items.length:'Editar cria uma cópia personalizada da transcrição.';
    if(item){
      text.value=item.text;
      from.value=round(item.start-c.start);
      to.value=round(item.end-c.start);
      inputs.forEach(input=>{
        input[input.type==='checkbox'?'checked':'value']=item[input.dataset.key];
      });
      spoken.checked=Boolean(item.highlight);
      spokenColor.value=item.highlight||'#ff559f';
      spokenColor.disabled=!item.highlight;
      enter.value=item.effect||'';
    }
    paint();
  }
  const speedOf=c=>c.effects?.speed||1;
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
        if(at>=item.start&&at<item.end&&item.text.trim()){
          // Palavra do momento e entrada fazem parte do desenho.
          if(item.viral){const shown=window.cortesLooks.at([item],at,item.viral);if(shown)active.push({item,index,shown});return;}
          const word=item.highlight?window.cortesWords.timedWords(item,previewWords).findIndex(w=>at>=w.start&&at<w.end):-1;
          const enter=item.effect?Math.min(1,(at-item.start)/speedOf(c)/(item.effect==='pop'?.14:.18)):1;
          active.push({item,index,word,enter:Math.round(enter*20)/20});
        }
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
    active.forEach(({item,index,word,enter,shown})=>{
      if(shown){
        const span=document.createElement('span'),at=window.cortesComposition.captionPlace({x:(item.x??50)/100,y:item.y/100});
        Object.assign(span.style,{left:at.x*100+'%',top:item.y+'%',maxWidth:at.width*100+'%',color:'',background:'none'});
        span.dataset.index=index;span.onclick=e=>{e.stopPropagation();choose(index);};
        overlay.append(span);
        window.cortesLooks.paint(span,{name:item.viral,look:item.look,...shown,unit:Math.min(w,h),width:w*at.width});
        return;
      }

      const span=document.createElement('span');
      if(word<0) span.textContent=item.text;
      else {
        let order=0;
        for(const part of item.text.split(/(\s+)/)) {
          if(!part.trim()||order++!==word) { span.append(part); continue; }
          const lit=document.createElement('b');
          lit.textContent=part;
          lit.style.color=item.highlight;
          span.append(lit);
        }
      }
      if(enter<1) Object.assign(span.style,item.effect==='pop'?{transform:'translate(-50%,-50%) scale('+(.7+.3*enter)+')'}:{opacity:enter});
      span.dataset.index=index;
      const at=window.cortesComposition.captionPlace({x:(item.x??50)/100,y:item.y/100}), room=w*at.width;
      const size=Math.min(item.size*unit,Math.sqrt(.65*room*h/Array.from(item.text).length));
      Object.assign(span.style,{left:at.x*100+'%',maxWidth:at.width*90+'%',fontFamily:item.font,fontSize:size+'px',color:item.color,
        webkitTextStroke:2*item.outline*unit/10+'px black',background:item.background?'black':'transparent'});
      span.onclick=e=>{e.stopPropagation();choose(index);};
      overlay.append(span);
      const inset=Math.min(h/2,span.offsetHeight/2);
      span.style.top=Math.max(inset,Math.min(h-inset,h*item.y/100))+'px';
    });
  }
  list.onchange=()=>choose(Number(list.value),false);
  function add() {
    const c=current();
    if(!c||c.exported)return;
    const items=rows(c);
    const start=Math.max(c.start,Math.min(draftTime(),c.end-.1));
    const at=items.length;
    items.push({...defaults,...(items[selected]||{}),text:'Nova legenda',start,end:Math.min(c.end,start+2)});
    selected=at;
    save(items);
    choose(selected);
    text.select();
  }
  find('[data-reset]').onclick=()=>{
    if(!confirm('Substituir todas as frases personalizadas pela transcrição?'))return;
    current().customCaptions=null;
    queueEditorSave();
    refresh();
    refreshDraftCaptions();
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
    save(items.map(item=>withLook(item,items[selected])));
  };
  spoken.onchange=spokenColor.onchange=enter.onchange=()=>{
    const items=rows(current()),item=items[selected];
    items[selected]=withLook(item,{...item,highlight:spoken.checked?spokenColor.value:undefined,effect:enter.value||undefined,viral:undefined,look:undefined});
    save(items);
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
  inputs.forEach(input=>input.oninput=()=>{
    const items=rows(current());
    items[selected][input.dataset.key]=input.type==='checkbox'?input.checked:
      input.type==='range'?input.valueAsNumber:input.value;
    // Mexer na letra troca o estilo pronto por um próprio.
    if(input.dataset.key!=='y'){delete items[selected].viral;delete items[selected].look;}
    save(items,false);
  });
  preview.addEventListener('change',paint);
  const observer=new ResizeObserver(paint);
  [canvas,player,native].forEach(node=>observer.observe(node));
  document.querySelector('#clip-output-format')?.addEventListener('change',()=>requestAnimationFrame(paint));
  function useLook(data) {
    const items=rows(current());
    if(items.length&&!current().exported) save(items.map(item=>withLook(item,data)));
  }
  // Troca o estilo pronto sem perder os textos editados.
  function restyle(){
    const c=current();
    if(!c?.customCaptions)return;
    const {viral,look,background,color}=rows({...c,customCaptions:null,layout:c.layout})[0]||{};
    save(c.customCaptions.map(({viral:a,look:b,...item})=>({...item,background,color,...(viral?{viral,...(look?{look}:{})}:{})})));
  }
  const currentLook=()=>{
    const item=rows(current())[selected];
    return item&&Object.fromEntries([...looks,'x'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
  };
  window.captionStudio={restyle,look:currentLook,useLook,refresh,paint,add,pick(index){if(index!==selected){selected=index;refresh();}}};
})();




