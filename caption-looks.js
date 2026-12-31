'use strict';
// Uma só fonte para a legenda: a amostra em Criar, a prévia do editor e o vídeo pronto usam estas medidas.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./editor-layout'),require('./caption-words'));
  else root.cortesLooks = make(root.cortesComposition,root.cortesWords);
})(globalThis, (composition,words) => {
  // Medidas para um quadro com 1080 px no lado menor. `em` é a altura da linha da Arial Black.
  const FONT = 'Arial Black', EM = 1.41;
  const viral = {
    pop:{label:'Pulo',size:142,color:'#ffffff',edge:13,enter:'pop'},
    karaoke:{label:'Karaokê',line:true,size:92,color:'#ffffff',lit:'#4df0a0',edge:10,past:true},
    marker:{label:'Marca-texto',line:true,size:92,color:'#ffffff',lit:'#ffffff',box:'#ff5fa2',edge:10},
    shout:{label:'Grito',size:158,color:'#ffe03a',edge:15,upper:true,angle:7,enter:'slam'},
    neon:{label:'Neon',line:true,size:92,color:'#ffffff',lit:'#ffffff',glow:'#5ce9ff',edge:5,dim:.55},
    stamp:{label:'Carimbo',size:128,color:'#21122e',box:'#ffb35c',edge:0,angle:4,enter:'slam'}
  };
  const viralLooks = viral;
  const labels = {...Object.fromEntries(Object.entries(viral).map(([name,look]) => [name,look.label])),
    clean:'Clássica',bold:'Destaque',pink:'Rosa',gold:'Amarela',box:'Caixa'};
  const colors = ['#ffffff','#ffe03a','#ff5fa2','#4df0a0','#5ce9ff'];
  const sizes = [.8,1,1.25];
  const places = {top:.14,middle:.5,bottom:.74};
  const has = (list,key) => typeof key === 'string' && Object.hasOwn(list,key);

  function normalizeLook(value) {
    if (value == null) return null;
    const {color = null,scale = 1} = value;
    if (color !== null && !/^#[0-9a-f]{6}$/i.test(color) || !(scale >= .6 && scale <= 1.6)) throw new Error('Confira a cor e o tamanho da legenda.');
    return color === null && scale === 1 ? null : {color:color && color.toLowerCase(),scale};
  }
  function placeOf(name,horizontal) {
    return {x:.5,y:horizontal && name === 'bottom' ? .86 : places[has(places,name) ? name : 'bottom']};
  }
  function resolve(name,look) {
    const style = {...viral[name]}, color = look?.color, scale = look?.scale || 1;
    if (color) {
      if (style.box) style.box = color;
      else if (style.glow) style.glow = color;
      else if (style.lit) style.lit = color;
      else style.color = color;
      // Texto claro some em caixa clara.
      if (style.box && style.line) style.lit = light(color) ? '#21122e' : '#ffffff';
      if (style.box && !style.line) style.color = light(color) ? '#21122e' : '#ffffff';
    }
    return {...style,size:style.size*scale};
  }
  function light(hex) {
    const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
    return .3*r + .59*g + .11*b > 150;
  }
  // Uma palavra comprida encolhe para caber no quadro.
  function fit(text,size,width) {
    return Math.min(size,width*.92/(Math.max(1,Array.from(text).length)*.74));
  }
  function lines(list,line) {
    if (!line) return list.map(word => [word]);
    const result = [];
    let group = [];
    for (const word of list) {
      const length = [...group,word].map(item => item.text).join(' ').length, last = group.at(-1);
      if (last && (group.length >= 3 || length > 18 || word.start-last.end > .5 || /[.!?…]$/.test(last.text))) { result.push(group); group = []; }
      group.push(word);
    }
    if (group.length) result.push(group);
    return result;
  }
  // Quem aparece no instante: a linha e a palavra falada.
  function at(cues,time,name) {
    const list = words.singleWords(cues);
    if (!viral[name]?.line) {
      const word = list.find(item => item.start <= time && time < item.end);
      return word ? {group:[word],active:0} : null;
    }
    const group = lines(list,true).find(items => items[0].start <= time && time < items.at(-1).end);
    return group ? {group,active:Math.max(0,group.findLastIndex(item => item.start <= time))} : null;
  }

  // Desenha na página. `unit` é o lado menor do quadro em pixels da tela.
  function paint(element,{name,look,group,active,unit,width}) {
    const style = resolve(name,look), k = unit/1080;
    const text = value => style.upper ? value.toLocaleUpperCase('pt-BR') : value;
    const size = (style.line ? Math.min(...group.map(word => fit(text(word.text),style.size,width/k))) : fit(text(group[0].text),style.size,width/k))*k;
    const key = JSON.stringify([name,look,group.map(word => word.text),active,Math.round(size*10)]);
    if (element.lookKey === key) return;
    element.lookKey = key;
    element.replaceChildren(...group.flatMap((word,index) => {
      const span = document.createElement('b'), lit = index === active, boxed = style.box && (lit || !style.line);
      span.textContent = text(word.text);
      span.className = 'look-word';
      Object.assign(span.style,{color:lit && style.lit || style.past && index < active && style.lit || style.color,
        background:boxed ? style.box : '',padding:boxed ? '0 '+size*.13+'px' : '',
        webkitTextStroke:boxed || !style.edge || style.glow && lit ? '' : 2*style.edge*k+'px #000',
        opacity:style.dim && !lit ? style.dim : '',
        textShadow:style.glow && lit ? ['.06','.16','.34'].map(n => '0 0 '+size*n+'px '+style.glow).join(',') : ''});
      return index ? [' ',span] : [span];
    }));
    Object.assign(element.style,{fontFamily:'"'+FONT+'","Segoe UI",sans-serif',fontWeight:900,fontSize:size+'px',lineHeight:EM,
      rotate:style.angle ? -style.angle+'deg' : ''});
    element.classList.remove('look-pop','look-slam');
    if (style.enter && matchMedia('(prefers-reduced-motion:no-preference)').matches) {
      void element.offsetWidth;
      element.classList.add('look-'+style.enter);
    }
  }
  function clear(element) {
    delete element.lookKey;
    element.classList.remove('look-pop','look-slam');
    for (const key of ['fontFamily','fontWeight','lineHeight','rotate']) element.style[key] = '';
  }

  // Mostra a legenda do instante sobre um quadro de `width` por `height`. Vale para a amostra e para o editor.
  function show(element,{cues,time,name,look,horizontal,pos,y,width,height}) {
    const shown = at(cues,time,name), pink = name === 'pink', viral = has(viralLooks,name), free = y === .9 || y == null;
    element.dataset.style = name;
    pos ||= viral ? free ? placeOf('bottom',horizontal) : {x:.5,y} : null;
    const place = pos && composition.captionPlace(pos);
    if (viral && shown) paint(element,{name,look,...shown,unit:Math.min(height,width),width:width*place.width});
    else {
      clear(element);
      const style = composition.captionStyles[viral ? 'clean' : name], word = shown?.group[0].text || '';
      element.textContent = pink ? word.toLocaleUpperCase('pt-BR') : word;
      element.style.color = look?.color || (pink ? '#ff559f' : '');
      element.style.fontSize = height*(pink ? (horizontal ? 68/1080 : 58/1920) : style.size/288)*(look?.scale || 1)/1.12+'px';
    }
    const bottom = pink ? 1-(free ? (horizontal ? .80 : .39) : y) : composition.captionBottom(horizontal,y);
    element.style.setProperty('--caption-bottom',bottom*100+'%');
    element.classList.toggle('is-placed',!!place);
    element.style.left = place ? place.x*100+'%' : '';
    element.style.maxWidth = place ? place.width*(viral ? 100 : 90)+'%' : '';
    if (place) {
      const half = Math.min(.5,element.offsetHeight/2/height);
      element.style.top = (viral ? place.y : Math.max(half,Math.min(1-half,place.y)))*100+'%';
    } else element.style.top = '';
    return !!shown;
  }

  const ass = hex => '&H00'+(hex.slice(5)+hex.slice(3,5)+hex.slice(1,3)).toUpperCase();
  const inline = hex => ass(hex).replace('&H00','&H')+'&';
  // Os cinco estilos antigos usam o texto do FFmpeg; cor e tamanho entram por cima.
  function legacyAss(name,look) {
    const style = composition.captionStyles[has(composition.captionStyles,name) ? name : 'clean'];
    let text = style.ass.replace(/FontSize=(\d+)/,(all,size) => 'FontSize='+Math.round(size*(look?.scale || 1)*10)/10);
    if (look?.color) text = text.replace(/,PrimaryColour=[^,]+/,'')+',PrimaryColour='+ass(look.color);
    return text;
  }
  function script(cues,{name,look,horizontal,pos,frame}) {
    const short = frame && 1080/Math.min(frame.w,frame.h);
    const width = frame ? Math.round(frame.w*short) : horizontal ? 1920 : 1080, height = frame ? Math.round(frame.h*short) : horizontal ? 1080 : 1920, style = resolve(name,look);
    const place = composition.captionPlace(pos || placeOf('bottom',horizontal)), room = width*place.width;
    const clean = value => (style.upper ? value.toLocaleUpperCase('pt-BR') : value).replace(/\\/g,'/').replace(/\{/g,'(').replace(/\}/g,')');
    const stamp = time => {
      const units = Math.round(time*100), pad = value => String(value).padStart(2,'0');
      return Math.floor(units/360000)+':'+pad(Math.floor(units/6000)%60)+':'+pad(Math.floor(units/100)%60)+'.'+pad(units%100);
    };
    const margin = Math.round(width*(1-place.width*.92)/2);
    const row = (id,color,border,back) => 'Style: '+[id,FONT,100,ass(color),ass(color),ass(back || '#000000'),'&H00000000',0,0,0,0,100,100,0,0,
      back ? 3 : 1,border,0,5,margin,margin,0,1].join(',');
    const events = [];
    for (const group of lines(words.singleWords(cues),style.line)) {
      const size = Math.min(...group.map(word => fit(clean(word.text),style.size,room)));
      const fs = Math.round(size*EM*10)/10, y = Math.round(height*place.y), x = Math.round(width*place.x);
      for (const [active,word] of group.entries()) {
        const end = group[active+1]?.start ?? word.end;
        if (Math.round(end*100) <= Math.round(word.start*100)) continue;
        const enter = {pop:'\\fscx40\\fscy40\\t(0,110,\\fscx112\\fscy112)\\t(110,180,\\fscx100\\fscy100)',
          slam:'\\fscx160\\fscy160\\t(0,130,\\fscx100\\fscy100)'}[style.enter] || '';
        const text = group.map((item,index) => {
          const lit = index === active, safe = clean(item.text);
          if (!style.line) return safe;
          if (style.box) return lit ? '{\\rLit\\fs'+fs+'}'+safe+'{\\rBase\\fs'+fs+'}' : safe;
          if (style.glow) return lit ? '{\\alpha&H00&\\3c'+inline(style.glow)+'\\bord9\\blur9}'+safe+'{\\rBase\\fs'+fs+dim(style)+'}' : safe;
          return '{\\1c'+inline(lit || style.past && index < active ? style.lit : style.color)+'}'+safe;
        }).join(' ');
        events.push('Dialogue: 0,'+stamp(word.start)+','+stamp(end)+',Base,,0,0,0,,{\\an5\\pos('+x+','+y+')\\fs'+fs+
          (style.angle ? '\\frz'+style.angle : '')+(style.glow ? dim(style) : '')+enter+'}'+text);
      }
    }
    const solid = style.box && !style.line;
    return ['[Script Info]','ScriptType: v4.00+','PlayResX: '+width,'PlayResY: '+height,'WrapStyle: 0','ScaledBorderAndShadow: yes','',
      '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      row('Base',style.color,solid ? 12 : style.edge,solid && style.box),row('Lit',style.lit || style.color,6,style.box || '#000000'),'',
      '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...events,''].join('\n');
  }
  const dim = style => '\\alpha&H'+Math.round(255*(1-style.dim)).toString(16).toUpperCase().padStart(2,'0')+'&';
  const known = name => has(viral,name) || has(composition.captionStyles,name);
  return {viral,labels,colors,sizes,places,names:Object.keys(labels),known,isViral:name => has(viral,name),normalizeLook,placeOf,resolve,fit,lines,at,paint,clear,show,legacyAss,script};
});
