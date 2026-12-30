// Ritmo de um trecho: velocidade, curva, ao contrário e quadro parado. Também conduz a prévia deles.
(() => {
  'use strict';
  const T = window.cortesTime, A = window.cortesActions, panel = $('#pace-panel');
  const speeds = [.25,.5,.75,1,1.25,1.5,2,3,4], text = n => String(Math.round(n*100)/100).replace('.',',')+'×';
  const curves = {montagem:['Montagem',[1,3,.5,3,1]],destaque:['Destaque no meio',[2,1.5,.4,1.5,2]],bala:['Bala',[4,1,.25,1,4]],entrada:['Começo rápido',[4,2.5,1,1,1]],saida:['Fim rápido',[1,1,1,2.5,4]]};
  let still = 2;
  function target() {
    const c = draftProject?.clips[draftIndex], {kind,ids} = cortesStore.selection;
    return kind === 'piece' && c ? T.pieces(c).find(p => p.id === ids[0]) : null;
  }
  const put = change => cortesScreen.run(ctx => {
    const piece = T.pieces(ctx.clip).find(p => p.id === target()?.id);
    if (!piece) return '';
    A.apply(ctx.clip,T.setPace(ctx.clip,piece.id,{...T.pace(piece),...change},ctx.media.end));
    return 'Ritmo do trecho';
  });
  function draw() {
    const piece = target();
    if (!piece) return panel.replaceChildren();
    const locked = !!draftProject.clips[draftIndex].exported, focus = panel.contains(document.activeElement) ? document.activeElement.dataset.part : null;
    const field = (name,input,part) => { const label = document.createElement('label'); input.dataset.part = part; input.disabled = locked; label.append(name,input); return label; };
    const seconds = value => Object.assign(document.createElement('input'),{type:'number',min:.1,max:10,step:.1,value});
    const nodes = [], now = T.pace(piece);
    if (now.freeze) {
      const input = seconds(now.freeze);
      input.onchange = () => { if (input.valueAsNumber > 0) put({freeze:input.valueAsNumber}); else draw(); };
      nodes.push(field('Tempo parado (s)',input,'freeze'));
    } else {
      const speed = document.createElement('select'), list = speeds.includes(now.speed || 1) ? speeds : [...speeds,now.speed].sort((a,b) => a-b);
      speed.append(...list.map(n => new Option(n === 1 ? '1× · Normal' : text(n),n)),new Option('Curva','curve'));
      speed.value = now.curve ? 'curve' : now.speed || 1;
      speed.onchange = () => put(speed.value === 'curve' ? {speed:undefined,curve:[...curves.montagem[1]]} : {speed:Number(speed.value),curve:undefined});
      nodes.push(field('Velocidade deste trecho',speed,'speed'));
      if (now.curve) {
        const ready = document.createElement('select'), same = Object.keys(curves).find(id => String(curves[id][1]) === String(now.curve));
        ready.append(...Object.entries(curves).map(([id,[name]]) => new Option(name,id)),...(same ? [] : [new Option('Sua curva','')]));
        ready.value = same || '';
        ready.onchange = () => { if (ready.value) put({curve:[...curves[ready.value][1]]}); };
        nodes.push(field('Curva',ready,'ready'));
        // Escala dobrada a cada passo: 0,25× a 4×, com o normal no meio.
        ['Início','','Meio','','Fim'].forEach((name,i) => {
          const range = Object.assign(document.createElement('input'),{type:'range',min:-2,max:2,step:.25,value:Math.log2(now.curve[i])}), out = document.createElement('output');
          out.textContent = text(now.curve[i]);
          range.setAttribute('aria-valuetext',out.textContent);
          range.oninput = () => { out.textContent = text(2**range.valueAsNumber); range.setAttribute('aria-valuetext',out.textContent); };
          range.onchange = () => put({curve:now.curve.map((v,n) => n === i ? 2**range.valueAsNumber : v)});
          const label = field(name || 'Ponto '+(i+1),range,'point'+i);
          label.append(out);
          nodes.push(label);
        });
      }
      const back = Object.assign(document.createElement('input'),{type:'checkbox',checked:!!now.reverse}), label = document.createElement('label');
      back.dataset.part = 'reverse'; back.disabled = locked;
      back.onchange = () => { put({reverse:back.checked || undefined}); draw(); };
      label.className = 'editor-check';
      label.append(back,' Ao contrário');
      nodes.push(label);
      if (now.reverse) nodes.push(Object.assign(document.createElement('p'),{className:'view-hint',textContent:'Aqui a prévia fica sem som e menos fluida. O vídeo exportado sai normal.'}));
      const time = seconds(still), freeze = Object.assign(document.createElement('button'),{type:'button',className:'secondary',textContent:'Congelar no cursor',disabled:locked});
      time.onchange = () => { still = Math.max(.1,Math.min(10,time.valueAsNumber || 2)); };
      freeze.dataset.part = 'still';
      freeze.onclick = () => cortesScreen.run(ctx => {
        const at = T.toSource(ctx.clip,ctx.output,ctx.kept);
        A.apply(ctx.clip,T.freeze(ctx.clip,at.pieceId,at.time,still,[ctx.newId(),ctx.newId()],ctx.media.end));
        return 'Congelar quadro';
      });
      nodes.push(field('Quadro parado (s)',time,'seconds'),freeze);
    }
    panel.replaceChildren(...nodes);
    if (focus) panel.querySelector('[data-part="'+focus+'"]')?.focus({preventScroll:true});
  }
  cortesStore.subscribe(() => queueMicrotask(draw));

  // O navegador não toca para trás: busca quadro a quadro. Parado, confere o fim em cada passo.
  let frame = null, run = null;
  function step(now) {
    frame = null;
    const part = !draftVideo.paused && draftPreviewMode.value === 'clip' && draftRhythm();
    if (part?.reverse) {
      const key = draftPiece;
      if (run?.key !== key) run = {key,from:Math.min(part.end-.001,draftTime()),at:now};
      const speed = (draftProject.clips[draftIndex].effects?.speed || 1)*T.rateOf(part), time = Math.max(part.start+.02,run.from-(now-run.at)/1000*speed);
      if (!draftVideo.seeking) draftVideo.currentTime = Math.max(0,time-draftMediaStart);
    } else run = null;
    if (part?.reverse || part?.freeze) pauseDraftAtEnd();
    if (!draftVideo.paused) frame = requestAnimationFrame(step);
  }
  draftVideo.addEventListener('playing',() => { frame ??= requestAnimationFrame(step); });
  draftVideo.addEventListener('pause',() => { run = null; });
})();
