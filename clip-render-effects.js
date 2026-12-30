const {glide} = require('./clip-source');
const effects = require('./clip-effects');
const motion = require('./motion');
const look = require('./look');
const clipTime = require('./clip-time');
const {tempo} = require('./clip-source');
const FRAMES = 30;

// Instante da gravação em cada quadro da saída, para uma velocidade.
function sourceClock(ranges,clipStart,speed) {
  const line = range => {
    if (range.length === undefined) return 't*'+speed+'+'+(clipStart+range.start-range.outputStart).toFixed(6);
    const rate = clipTime.rateOf(range)*(range.reverse ? -1 : 1);
    return '(t*'+(speed*rate).toFixed(6)+'+'+(clipStart+(range.reverse ? range.end : range.start)-range.outputStart*rate).toFixed(6)+')';
  };
  // Divide ao meio: o FFmpeg recusa cerca de 100 condições uma dentro da outra.
  const choose = (low,high) => {
    if (high-low === 1) return line(ranges[low]);
    const middle = (low+high) >> 1, before = ranges[middle-1];
    return 'if(lt(t,'+((before.outputStart+clipTime.lengthOf(before))/speed).toFixed(6)+'),'+choose(low,middle)+','+choose(middle,high)+')';
  };
  return choose(0,ranges.length);
}
const inSendcmd = time => time.replace(/\bt\b/g,'T');

// Gira e muda o tamanho de uma imagem já com `loop`, quadro a quadro. `most` é a maior escala.
function moveFilters(nodes,time,most) {
  const filters = [];
  if (!nodes.rotate.fixed || nodes.rotate.f()) filters.push("rotate=a='"+(nodes.rotate.fixed ? (nodes.rotate.f()*Math.PI/180).toFixed(6) :
    motion.bind(nodes.rotate,time).replace(';',';PI/180*'))+"':c=none:ow='2*ceil(hypot(iw,ih)/2)':oh=ow");
  filters.push(motion.opacityFilter(nodes.opacity,inSendcmd(time)));
  if (!nodes.scale.fixed) {
    const factor = motion.bind(nodes.scale,time).replace(';',';'+(1/most).toFixed(6)+'*');
    const [set,value] = [factor.slice(0,factor.indexOf(';')+1),factor.slice(factor.indexOf(';')+1)];
    filters.push("scale=w='"+set+"max(2,2*trunc(iw*"+value+"/2))':h='"+set+"max(2,2*trunc(ih*"+value+"/2))':eval=frame");
  }
  return filters;
}

// Nitidez e granulado mexem só no vídeo: entram antes do título de abertura e das barras.
function texture(fx) {
  const sharp = Math.min(100,(fx.sharpen || 0)+(fx.enhanceImage ? 30 : 0));
  return [...(sharp ? ['unsharp=5:5:'+(sharp*.015).toFixed(3)+':5:5:0'] : []),...(fx.grain ? ['noise=c0s='+Math.round(fx.grain*.3)+':c0f=t'] : [])];
}
// Luz piscando: cada trecho sozinho, para a média não atravessar um corte.
const steady = (parts,fx) => fx.deflicker ? parts.map(part => part.replace(/^(\[\d+:v\]trim=.*)(\[v\d+\])$/,'$1,deflicker=size=5:mode=pm$2')) : parts;

// Suaviza só o que tem cor de pele, clara ou escura; olhos, cabelo e barba são quase sempre escuros demais para entrar.
function smoothSkin(parts,source,fx,horizontal) {
  if (!fx.skin) return source;
  const size = horizontal ? '1920:1080' : '1080:1920', pick = (from,to,top = 255) => "lut=y='"+top+'*between(val,'+from+','+to+")'";
  parts.push(source+'format=yuv420p,split=3[pele][lisa][tons]','[tons]extractplanes=y+u+v[tomy][tomu][tomv]',
    '[tomu]'+pick(85,126)+'[so_u]','[tomv]'+pick(132,172)+'[so_v]','[so_u][so_v]blend=all_mode=multiply,scale='+size+'[so_cor]',
    '[tomy]'+pick(45,235,Math.round(fx.skin*2.55))+'[so_y]','[so_cor][so_y]blend=all_mode=multiply,gblur=sigma=4[so_pele]',
    '[lisa]bilateral=sigmaS=7:sigmaR=0.08:planes=1[alisada]','[alisada][so_pele]alphamerge[retoque]','[pele][retoque]overlay=format=auto,format=yuv420p[suave]');
  return '[suave]';
}

function videoGraph(parts,source,fx,{horizontal,seconds,ranges,clipStart,layers,textured,slow}) {
  const filters = [];
  source = smoothSkin(parts,source,fx,horizontal);
  const shortEdge = fx.resolution === 'original' ? 1080 : Number(fx.resolution);
  const longEdge = Math.round(shortEdge*16/9);
  const width = horizontal ? longEdge : shortEdge, height = horizontal ? shortEdge : longEdge;
  if (fx.stabilize) filters.push('deshake');
  if (fx.flipX) filters.push('hflip');
  if (fx.flipY) filters.push('vflip');
  if (fx.rotate === 90 || fx.rotate === 270) filters.push('transpose='+(fx.rotate === 90 ? 'clock' : 'cclock'));
  if (fx.rotate === 180) filters.push('hflip','vflip');
  if (fx.rotate === 90 || fx.rotate === 270 || fx.resolution !== 'original') {
    filters.push('scale='+width+':'+height+':force_original_aspect_ratio=decrease:force_divisible_by=2',
      'pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2','setsar=1');
  }
  const keys = fx.keys || {}, camera = keys.zoom || keys.panX || keys.panY;
  if (camera) {
    const {zoom,panX,panY} = motion.clipNodes(fx), time = sourceClock(ranges,clipStart,1);
    const at = (node,run) => { const s = motion.bind(node,time), i = s.indexOf(';')+1; return "'"+s.slice(0,i)+run(s.slice(i))+"'"; };
    parts.push(source+[...filters,'split'].join(',')+'[zoombase][zoomin]','[zoombase]drawbox=c=black:t=fill[zoomback]',
      '[zoomin]scale=w='+at(zoom,z => 'max('+width+',2*trunc('+width+'*'+z+'/200))')+':h='+at(zoom,z => 'max('+height+',2*trunc('+height+'*'+z+'/200))')+':eval=frame[zoomed]',
      '[zoomback][zoomed]overlay=x='+at(panX,p => '(W-w)*('+p+'+100)/200')+':y='+at(panY,p => '(H-h)*('+p+'+100)/200')+':eval=frame[camera]');
    source = '[camera]';
    filters.length = 0;
  } else if (fx.zoom !== 100) {
    filters.push('scale=trunc(iw*'+fx.zoom/100+'/2)*2:trunc(ih*'+fx.zoom/100+'/2)*2','crop='+width+':'+height+':(iw-ow)*'+(fx.panX+100)/200+':(ih-oh)*'+(fx.panY+100)/200);
  }
  const color = effects.color(fx);
  if (color.brightness || color.contrast !== 1 || color.saturation !== 1) {
    filters.push('eq=brightness='+color.brightness+':contrast='+color.contrast+':saturation='+color.saturation);
  }
  const [red,green,blue] = color.tint;
  if (red || green || blue) filters.push('colorbalance=rm='+red+':gm='+green+':bm='+blue);
  if (!textured) filters.push(...texture(fx));
  if (fx.speed !== 1) filters.push('setpts=(PTS-STARTPTS)/'+fx.speed+glide(slow,fx.speed,seconds));
  if (fx.fps !== 'original') filters.push('fps='+fx.fps);
  const wipe = ['wipeX','wipeY'].includes(fx.transition) && (fx.videoIn || fx.videoOut);
  if (wipe) {
    const from = effects.fadeLength(fx.videoIn,seconds), to = effects.fadeLength(fx.videoOut,seconds);
    const visibility = 'min('+(from ? 'T/'+from : '1')+','+(to ? '('+seconds+'-T)/'+to : '1')+')';
    const axis = fx.transition === 'wipeX' ? 'X/W' : 'Y/H';
    parts.push(source+[...filters,'setsar=1','split=2'].join(',')+'[wipeBase][wipeFill]');
    parts.push('[wipeFill]drawbox=w=iw:h=ih:t=fill:color='+fx.fadeColor+'[wipeMatte]');
    parts.push("[wipeBase][wipeMatte]blend=all_expr='if(lt("+axis+","+visibility+"),A,B)'[filtered]");
  } else {
    addFades(filters,'fade',fx.videoIn,fx.videoOut,seconds,':color='+fx.fadeColor);
    parts.push(source+[...filters,'setsar=1'].join(',')+'[filtered]');
  }

  // Map the compacted output clock back to the original, including after speed changes.
  const sourceTime = sourceClock(ranges,clipStart,fx.speed);
  let previous = '[filtered]';
  for (const [index,entry] of layers.entries()) {
    const {layer} = entry;
    const {start,end,kind,size,opacity,color} = layer;
    const time = 'between('+sourceTime+','+start+','+end+')';
    // Long silences can produce large graphs; the caller can pass the graph as a file.
    const progress = 'clip(('+sourceTime+'-'+start+')/'+(end-start)+',0,1)';
    const center = (key,last) => layer.animate ? '('+layer[key]+'+'+(layer[last]-layer[key])+'*'+progress+')/100' : layer[key]/100;
    const x = center('x','toX'), y = center('y','toY');
    const next = '[layer'+index+']';
    const moving = motion.isMoving(layer,'overlay'), local = '('+sourceTime+')-'+start;
    const nodes = moving && motion.nodes(layer,'overlay',end-start);
    const place = nodes && {x:motion.bind(nodes.x,local),y:motion.bind(nodes.y,local)};
    const from = (expression,run) => { const i = expression.indexOf(';')+1; return expression.slice(0,i)+run(expression.slice(i)); };
    const turns = nodes && (!nodes.rotate.fixed || nodes.rotate.f());
    const spot = {base:previous,next,enable:time,blend:layer.blend,width,height};
    const cover = () => look.compose(parts,{...spot,layer:'[moved'+index+']',x:from(place.x,x => 'W*'+x+'-w/2'),y:from(place.y,y => 'H*'+y+'-h/2'),options:':eval=frame:eof_action=pass'});
    if (kind === 'text') {
      const style = effects.titleStyles[layer.style];
      const enter = effects.titleAnimation(end-start,style);
      const progress = enter ? 'clip(('+sourceTime+'-'+start+')/'+enter+',0,1)' : '1';
      const naturalSize = Math.max(2,Math.round(shortEdge*size/100));
      if (moving) {
        // Sem animação escolhida, vale a entrada do estilo.
        const own = layer.anim?.in ? {} : {[style.animation]:true}, p = progress;
        const size = "'"+from(motion.bind(nodes.scale,local),s => naturalSize+'*'+s+(own.pop ? '*(0.72+0.28*'+p+')' : ''))+"'";
        const alpha = "'"+from(motion.bind(nodes.opacity,local),s => s+(own.fade ? '*'+p : ''))+"'";
        const slide = own.slide ? '-w*0.3*(1-'+p+')' : '';
        const draw = (x,y) => "drawtext=font=Arial:textfile='"+entry.file+"':expansion=none:fontsize="+size+':fontcolor=0x'+color.slice(1)+
          (style.box ? ':box=1:boxcolor=0x'+style.box.slice(1)+':boxborderw='+Math.round(shortEdge*.011) : '')+':alpha='+alpha+':line_spacing='+Math.round(shortEdge*.007)+
          ":text_align=C:borderw=2:bordercolor=black:x='"+x+slide+"':y='"+y+"'";
        if (!turns) parts.push(previous+draw(from(place.x,x => 'w*'+x+'-tw/2'),from(place.y,y => 'h*'+y+'-th/2'))+":enable='"+time+"'"+next);
        else {
          const angle = nodes.rotate.fixed ? (nodes.rotate.f()*Math.PI/180).toFixed(6) : from(motion.bind(nodes.rotate,local),s => 'PI/180*'+s);
          parts.push('color=c=black@0:s='+longEdge+'x'+longEdge+':r='+FRAMES+':d='+seconds.toFixed(6)+',format=rgba,'+draw('(w-tw)/2','(h-th)/2')+",rotate=a='"+angle+"':c=none[moved"+index+']');
          cover();
        }
        previous = next;
        continue;
      }
      const pop = style.animation === 'pop' ? "'"+naturalSize+"*(0.72+0.28*"+progress+")'" : naturalSize;
      const slide = style.animation === 'slide' ? '-w*0.3*(1-'+progress+')' : '';
      const alpha = style.animation === 'fade' ? ":alpha='"+progress+"'" : '';
      const box = style.box ? ':box=1:boxcolor=0x'+style.box.slice(1)+'@'+opacity/100+
        ':boxborderw='+Math.round(shortEdge*.011) : '';
      parts.push(previous+"drawtext=font=Arial:textfile='"+entry.file+"':expansion=none:fontsize="+
        pop+":fontcolor=0x"+color.slice(1)+"@"+opacity/100+box+alpha+
        ":line_spacing="+Math.round(shortEdge*.007)+":text_align=C:borderw=2:bordercolor=black:x='w*"+x+"-tw/2"+slide+"':y='h*"+y+"-th/2':enable='"+time+"'"+next);
    } else {
      const most = nodes ? motion.peak(nodes.scale,0,end-start) : 1;
      const w = Math.max(2,Math.round(width*size*most/200)*2);
      const h = Math.max(2,Math.round(w/4)*2);
      const layerInput = '[asset'+index+']', mask = layer.mask ? ','+look.maskStill(layer.mask) : '';
      if (kind === 'image') {
        const key = effects.chromaColors[layer.chroma];
        const chroma = key ? ',colorkey=0x'+key.slice(1)+':0.20:0.08' : '';
        parts.push('['+entry.input+":v]scale="+w+":-2,format=rgba"+chroma+mask+(moving ? '' : ",colorchannelmixer=aa="+opacity/100)+layerInput);
      } else {
        parts.push('color=c=0x'+color.slice(1)+'@'+(moving ? 1 : opacity/100)+':s='+w+'x'+h+':d=1,format=rgba'+mask+layerInput);
      }
      if (moving) parts.push(layerInput+'loop=loop=-1:size=1,setpts=N/('+FRAMES+'*TB),trim=duration='+seconds.toFixed(6)+','+moveFilters(nodes,local,most).join(',')+'[moved'+index+']'), cover();
      else look.compose(parts,{...spot,layer:layerInput,x:'W*'+x+'-w/2',y:'H*'+y+'-h/2'});
    }
    previous = next;
  }
  return previous;
}

function addFades(filters,name,from,to,seconds,extra = '') {
  const fadeIn = effects.fadeLength(from,seconds), fadeOut = effects.fadeLength(to,seconds);
  if (fadeIn) filters.push(name+'=t=in:st=0:d='+fadeIn.toFixed(6)+extra);
  if (fadeOut) filters.push(name+'=t=out:st='+(seconds-fadeOut).toFixed(6)+':d='+fadeOut.toFixed(6)+extra);
}

const equalizer = {
  clear:'bass=g=-4:f=180,equalizer=f=3200:t=q:w=1.2:g=4',
  warm:'bass=g=4:f=160,equalizer=f=400:t=q:w=1:g=-2,treble=g=-2:f=7000',
  bass:'bass=g=7:f=110',
  bright:'treble=g=6:f=5000',
  phone:'highpass=f=350,lowpass=f=3200,equalizer=f=1500:t=q:w=1:g=4'
};
// stage: 'before' só acerta a velocidade; 'after' faz o resto; 'cleaned' é o resto com a voz já limpa pelo modelo.
function audioGraph(fx,seconds,ranges,clipStart,stage) {
  const filters = [];
  if (fx.speed !== 1 && (!stage || stage === 'before')) filters.push(tempo(fx.speed));
  if (stage === 'before') return filters.join(',');
  if (stage !== 'cleaned' && (fx.denoise || fx.enhanceAudio)) filters.push('aresample=48000,afftdn=nf=-30,apad=pad_len=1200,atrim=start_sample=1200,asetpts=PTS-STARTPTS');
  if (fx.voice || fx.enhanceAudio) filters.push('highpass=f=85,equalizer=f=2600:t=q:w=1:g=3');
  if (equalizer[fx.eq]) filters.push(equalizer[fx.eq],'alimiter=limit=0.95:level=0:latency=1');
  if (fx.normalizeAudio || fx.enhanceAudio) filters.push('acompressor=threshold=0.125:ratio=3:attack=10:release=150:makeup=1.8');
  if (!fx.mute && fx.keys?.volume) {
    const s = motion.bind(motion.clipNodes(fx).volume,sourceClock(ranges,clipStart,fx.speed)), i = s.indexOf(';')+1;
    filters.push("volume='"+s.slice(0,i)+'0.01*'+s.slice(i)+"':eval=frame");
  } else if (fx.mute || fx.volume !== 100) filters.push('volume='+(fx.mute ? 0 : fx.volume/100));
  const curve = ['qsin','qua'].includes(fx.audioCurve) ? ':curve='+fx.audioCurve : '';
  addFades(filters,'afade',fx.audioIn,fx.audioOut,seconds,curve);
  return filters.join(',');
}

module.exports = {texture,steady,sourceClock,videoGraph,audioGraph,moveFilters};
