(function (factory) {
  const api = typeof module !== 'undefined' && module.exports ? factory(require('./motion'),require('./look')) : factory(window.cortesMotion,window.cortesLook);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesEffects = api;
})(function (motion,look) {
  // Filtros prontos: contraste e saturação multiplicam; brilho e cor somam.
  const looks = [['original','Original',{}],['mono','Preto e branco',{saturation:0}],['warm','Quente',{tint:[.09,0,-.08]}],['cool','Frio',{tint:[-.06,0,.09]}],['vivid','Cores vivas',{saturation:1.35}],
    ['noir','Noir',{saturation:0,contrast:1.35,brightness:-.03}],['sepia','Sépia',{saturation:.35,tint:[.12,.03,-.12]}],['faded','Desbotado',{saturation:.8,contrast:.82,brightness:.04}],
    ['cinema','Cinema',{contrast:1.12,saturation:1.08,tint:[.06,-.01,-.05]}],['sunset','Fim de tarde',{saturation:1.15,tint:[.16,.02,-.12]}],['night','Noite',{saturation:.7,contrast:1.1,brightness:-.08,tint:[-.1,-.02,.14]}],['punch','Impacto',{saturation:1.2,contrast:1.25}]];
  const settings = {
    lookAmount:[100,0,100], enhanceLight:[0,-15,15], warmth:[0,-100,100], sharpen:[0,0,100], grain:[0,0,100], skin:[0,0,100], speed:[1,.25,4], volume:[100,0,200], brightness:[0,-40,40], contrast:[100,50,180],
    saturation:[100,0,200], zoom:[100,100,200], panX:[0,-100,100], panY:[0,-100,100], rotate:[0,0,270],
    videoIn:[0,0,5], videoOut:[0,0,5], audioIn:[0,0,5], audioOut:[0,0,5]
  };
  const switches = ['flipX','flipY','mute','denoise','voice','normalizeAudio','stabilize','enhanceImage','enhanceAudio','deflicker','smooth'];
  const eqs = [['flat','Sem equalizador'],['clear','Voz nítida'],['warm','Voz encorpada'],['bass','Mais grave'],['bright','Mais agudo'],['phone','Som de telefone']];
  const choices = {eq:eqs.map(([id]) => id),backdrop:['none','blur','color','image'],transition:['fade','wipeX','wipeY'],audioCurve:['tri','qsin','qua'],look:looks.map(([id]) => id),resolution:['original','720','1080','2160'],fps:['original','24','30','60'],fadeColor:['black','white']};
  const chromaColors = {green:'#00ff00',blue:'#0000ff'};
  const titleStyles = {
    plain:{label:'Texto simples',animation:'none',color:'#ffffff',box:'',size:5,x:50,y:50},
    hook:{label:'Gancho de abertura',animation:'pop',color:'#ffd54a',box:'',size:8,x:50,y:22,maxSeconds:4},
    lower:{label:'Nome na tela',animation:'slide',color:'#ffffff',box:'#23283c',size:4,x:50,y:75},
    card:{label:'Chamada em destaque',animation:'fade',color:'#ffffff',box:'#5b36d9',size:5,x:50,y:24},
    context:{label:'Faixa de contexto',animation:'none',color:'#ffffff',box:'#121218',size:3.5,x:50,y:12}
  };
  const assetId = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;
  function number(value,fallback,min,max) {
    return Number.isFinite(value) ? Math.min(max,Math.max(min,value)) : fallback;
  }

  function normalize(value,clip) {
    const input = value || {};
    const result = {};
    for (const [key,range] of Object.entries(settings)) result[key] = number(input[key],...range);
    for (const key of switches) result[key] = input[key] === true;
    for (const [key,values] of Object.entries(choices)) result[key] = values.includes(input[key]) ? input[key] : values[0];
    if (![0,90,180,270].includes(result.rotate)) result.rotate = 0;
    result.backdropColor = /^#[a-f\d]{6}$/i.test(input.backdropColor) ? input.backdropColor : '#1f8f5f';
    if (result.backdrop === 'image') {
      if (assetId.test(input.backdropAsset || '')) result.backdropAsset = input.backdropAsset;
      else result.backdrop = 'none';
    }
    // Ajuste de uma versão mais nova: não faz efeito aqui, mas continua no projeto.
    for (const key of unknown(input)) result[key] = input[key];
    Object.assign(result,motion.normalize(input,'clip'));
    result.overlays = (Array.isArray(input.overlays) ? input.overlays : []).slice(0,12).flatMap(layer => {
      if (!layer || !['text','box','image'].includes(layer.kind)) return [];
      if (layer.kind === 'image' && !assetId.test(layer.asset || '')) return [];
      const start = number(layer.start,clip.start,0,1e8);
      const end = number(layer.end,clip.end,start+.05,1e8);
      return [{kind:layer.kind,asset:layer.kind === 'image' ? layer.asset : undefined,
        text:typeof layer.text === 'string' ? layer.text.trim().slice(0,120) : '',
        style:Object.hasOwn(titleStyles,layer.style) ? layer.style : 'plain',
        x:number(layer.x,50,0,100), y:number(layer.y,50,0,100),
        toX:number(layer.toX,50,0,100), toY:number(layer.toY,50,0,100), animate:layer.animate === true,
        start,end:Math.max(start+.05,end),size:number(layer.size,layer.kind === 'text' ? 5 : 25,1,100),
        color:/^#[a-f\d]{6}$/i.test(layer.color) ? layer.color : '#ffffff',
        opacity:number(layer.opacity,100,0,100),chroma:layer.kind === 'image' && Object.hasOwn(chromaColors,layer.chroma) ? layer.chroma : 'none',...motion.normalize(layer,'overlay'),...(layer.kind === 'text' ? {} : look.normalize(layer))}];
    });
    return result;
  }

  function unknown(fx) {
    return Object.keys(fx || {}).filter(key => key !== 'overlays' && key !== 'keys' && key !== 'backdropColor' && key !== 'backdropAsset' && !Object.hasOwn(settings,key) && !switches.includes(key) && !Object.hasOwn(choices,key));
  }

  // O título de abertura entra antes de acelerar: conta no tempo do corte, não no tempo final.
  const titleVisible = output => output < 4;

  const unit = n => n < 0 ? 0 : n > 1 ? 1 : n;
  // As mesmas contas dos filtros `eq` e `colorbalance` do FFmpeg, ponto a ponto.
  function gradePixels(data,{brightness = 0,contrast = 1,saturation = 1,tint = [0,0,0]}) {
    const eq = brightness || contrast !== 1 || saturation !== 1, colored = tint.some(Boolean), out = [0,0,0];
    if (!eq && !colored) return;
    // O `eq` do FFmpeg trabalha com inteiros; sem isto o cinza sai 6 níveis mais claro.
    const slope = Math.trunc(Math.fround(contrast)*4096);
    const lift = Math.trunc(Math.trunc(100*Math.fround(brightness)+100)*511/200)-128-Math.trunc(slope/32);
    for (let i = 0; i < data.length; i += 4) {
      out[0] = data[i]/255; out[1] = data[i+1]/255; out[2] = data[i+2]/255;
      if (eq) {
        const luma = .299*out[0]+.587*out[1]+.114*out[2];
        const next = (255*unit(((16+219*luma)*slope/4096+lift)/255)-16)/219;
        for (let k = 0; k < 3; k++) out[k] = unit(next+saturation*(out[k]-luma));
      }
      if (colored) {
        const light = Math.max(out[0],out[1],out[2])+Math.min(out[0],out[1],out[2]);
        const middle = unit((light-.333)*4+.5)*unit((1-light-.333)*4+.5)*.7;
        for (let k = 0; k < 3; k++) out[k] = unit(out[k]+tint[k]*middle);
      }
      data[i] = out[0]*255; data[i+1] = out[1]*255; data[i+2] = out[2]*255;
    }
  }

  function position(layer,time) {
    const progress = layer.animate ? number((time-layer.start)/(layer.end-layer.start),0,0,1) : 0;
    return [layer.x+(layer.toX-layer.x)*progress,layer.y+(layer.toY-layer.y)*progress];
  }

  function color(fx) {
    const {brightness = 0,contrast = 1,saturation = 1,tint = [0,0,0]} = looks.find(([id]) => id === fx.look)?.[2] || {}, k = (fx.lookAmount ?? 100)/100;
    const near = n => Math.round(n*1e4)/1e4+0;
    // "Melhorar imagem" soma aos ajustes da pessoa, sem trocar os valores dela.
    const better = fx.enhanceImage ? 1 : 0, warm = (fx.warmth || 0)*.0015;
    return {brightness:near(fx.brightness/100+brightness*k+better*(fx.enhanceLight || 0)/100),contrast:near(fx.contrast/100*(1+(contrast-1)*k)*(1+better*.06)),
      saturation:near(fx.saturation/100*(1+(saturation-1)*k)*(1+better*.08)),tint:tint.map((v,i) => near(v*k+[warm,0,-warm][i]))};
  }
  const withoutEnhance = fx => ({...fx,backdrop:'none',stabilize:false,enhanceImage:false,enhanceAudio:false,denoise:false,voice:false,normalizeAudio:false,deflicker:false,sharpen:0,grain:0,skin:0,eq:'flat'});
  // Quanto clarear ou escurecer, pela média do quadro. Perto do meio, não mexe.
  function autoLight(data) {
    let sum = 0, seen = 0;
    for (let i = 0; i < data.length; i += 4) {
      const luma = data[i]*.299+data[i+1]*.587+data[i+2]*.114;
      if (luma >= 18) { sum += luma; seen++; }
    }
    // Tela quase toda preta (barras, começo escurecido) não diz nada sobre a luz.
    if (seen < data.length/40) return 0;
    const gap = 115-sum/seen;
    return Math.abs(gap) < 15 ? 0 : Math.max(-10,Math.min(10,Math.round(gap*.13)));
  }

  function hasVisual(fx) {
    if (fx?.keys?.zoom || fx?.keys?.panX || fx?.keys?.panY) return true;
    return Boolean(fx && (fx.enhanceImage || fx.warmth || fx.sharpen || fx.grain || fx.skin || fx.deflicker || fx.brightness || fx.contrast !== 100 || fx.saturation !== 100 ||
      fx.zoom !== 100 || fx.rotate || fx.flipX || fx.flipY || fx.look !== 'original' ||
      fx.videoIn || fx.videoOut || fx.overlays.length));
  }

  function isEdited(fx) {
    if (fx?.keys) return true;
    return hasVisual(fx) || fx.speed !== 1 || fx.volume !== 100 || fx.mute || fx.audioIn || fx.audioOut ||
      fx.enhanceAudio || (fx.eq || 'flat') !== 'flat' || fx.denoise || fx.voice || fx.normalizeAudio || fx.stabilize || fx.smooth || (fx.backdrop || 'none') !== 'none' || fx.resolution !== 'original' || fx.fps !== 'original';
  }

  // Todas as imagens do projeto que estes ajustes usam.
  const images = fx => [...(fx?.overlays || []).filter(layer => layer.kind === 'image').map(layer => layer.asset),...(fx?.backdropAsset ? [fx.backdropAsset] : [])];

  function fadeLength(value,duration) { return Math.min(value,duration/2); }
  function audioGain(progress,curve) {
    const p = Math.max(0,Math.min(1,progress));
    return curve === 'qsin' ? Math.sin(p*Math.PI/2) : curve === 'qua' ? p*p : p;
  }

  // Pack overlapping intervals without changing the compositing order.
  function timelineRows(layers,clip) {
    const ends = [], rows = [];
    const intervals = layers.map(({start,end},index) => ({
      index,start:Math.max(start,clip.start),end:Math.min(end,clip.end)
    })).filter(item => item.end > item.start).sort((a,b) => a.start-b.start);
    for (const {index,start,end} of intervals) {
      const free = ends.findIndex(until => until <= start);
      const row = free < 0 ? ends.length : free;
      rows[index] = row;
      ends[row] = end;
    }
    return {rows,count:Math.max(1,ends.length)};
  }

  function titleLines(layer,horizontal) {
    const ratio = horizontal ? 16/9 : 1;
    const limit = Math.max(4,Math.floor(ratio*85/(layer.size*.66)));
    const lines = [];
    let line = '';
    for (const word of layer.text.split(/\s+/)) {
      const letters = [...word];
      if (line && [...line].length+letters.length+1 > limit) {
        lines.push(line);
        line = '';
      }
      while (letters.length > limit) lines.push(letters.splice(0,limit).join(''));
      line += (line ? ' ' : '')+letters.join('');
    }
    if (line) lines.push(line);
    return lines;
  }

  function layerTime(layer,delta,edge,bounds) {
    const clamp = (value,min,max) => Math.min(max,Math.max(min,Math.round(value*1000)/1000));
    const start = Math.max(bounds.start,layer.start), end = Math.min(bounds.end,layer.end);
    if (end-start < .05) return null;
    if (edge === 'start') return {start:clamp(start+delta,bounds.start,end-.05),end};
    if (edge === 'end') return {start,end:clamp(end+delta,start+.05,bounds.end)};
    const next = clamp(start+delta,bounds.start,bounds.end-(end-start));
    return {start:next,end:next+end-start};
  }

  function titleAnimation(duration,style) {
    return style.animation === 'none' ? 0 : Math.min(duration/3,style.animation === 'pop' ? .28 : .42);
  }

  return {images,eqs,withoutEnhance,autoLight,looks,unknown,titleVisible,gradePixels,normalize,audioGain,timelineRows,hasVisual,isEdited,color,position,fadeLength,assetId,titleStyles,titleLines,titleAnimation,layerTime,chromaColors};
});
