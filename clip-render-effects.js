const effects = require('./clip-effects');

function videoGraph(parts,source,fx,{horizontal,seconds,ranges,clipStart,layers}) {
  const filters = [];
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
  if (fx.zoom !== 100) {
    filters.push('scale=trunc(iw*'+fx.zoom/100+'/2)*2:trunc(ih*'+fx.zoom/100+'/2)*2','crop='+width+':'+height+':(iw-ow)*'+(fx.panX+100)/200+':(ih-oh)*'+(fx.panY+100)/200);
  }
  const color = effects.color(fx);
  if (color.brightness || color.contrast !== 1 || color.saturation !== 1) {
    filters.push('eq=brightness='+color.brightness+':contrast='+color.contrast+':saturation='+color.saturation);
  }
  const [red,green,blue] = color.tint;
  if (red || blue) filters.push('colorbalance=rm='+red+':gm='+green+':bm='+blue);
  if (fx.speed !== 1) filters.push('setpts=(PTS-STARTPTS)/'+fx.speed);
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
  let sourceTime = 't*'+fx.speed+'+'+(clipStart+ranges.at(-1).start-ranges.at(-1).outputStart).toFixed(6);
  for (const range of ranges.slice(0,-1).reverse()) {
    const until = ((range.outputStart+range.end-range.start)/fx.speed).toFixed(6);
    const offset = (clipStart+range.start-range.outputStart).toFixed(6);
    sourceTime = 'if(lt(t,'+until+'),t*'+fx.speed+'+'+offset+','+sourceTime+')';
  }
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
    if (kind === 'text') {
      const style = effects.titleStyles[layer.style];
      const motion = effects.titleAnimation(end-start,style);
      const progress = motion ? 'clip(('+sourceTime+'-'+start+')/'+motion+',0,1)' : '1';
      const naturalSize = Math.max(2,Math.round(shortEdge*size/100));
      const pop = style.animation === 'pop' ? "'"+naturalSize+"*(0.72+0.28*"+progress+")'" : naturalSize;
      const slide = style.animation === 'slide' ? '-w*0.3*(1-'+progress+')' : '';
      const alpha = style.animation === 'fade' ? ":alpha='"+progress+"'" : '';
      const box = style.box ? ':box=1:boxcolor=0x'+style.box.slice(1)+'@'+opacity/100+
        ':boxborderw='+Math.round(shortEdge*.011) : '';
      parts.push(previous+"drawtext=font=Arial:textfile='"+entry.file+"':expansion=none:fontsize="+
        pop+":fontcolor=0x"+color.slice(1)+"@"+opacity/100+box+alpha+
        ":line_spacing="+Math.round(shortEdge*.007)+":text_align=C:borderw=2:bordercolor=black:x='w*"+x+"-tw/2"+slide+"':y='h*"+y+"-th/2':enable='"+time+"'"+next);
    } else {
      const w = Math.max(2,Math.round(width*size/200)*2);
      const h = Math.max(2,Math.round(w/4)*2);
      const layerInput = '[asset'+index+']';
      if (kind === 'image') {
        const key = effects.chromaColors[layer.chroma];
        const chroma = key ? ',colorkey=0x'+key.slice(1)+':0.20:0.08' : '';
        parts.push('['+entry.input+":v]scale="+w+":-2,format=rgba"+chroma+",colorchannelmixer=aa="+opacity/100+layerInput);
      } else {
        parts.push('color=c=0x'+color.slice(1)+'@'+opacity/100+':s='+w+'x'+h+':d=1,format=rgba'+layerInput);
      }
      parts.push(previous+layerInput+"overlay=x='W*"+x+"-w/2':y='H*"+y+"-h/2':enable='"+time+"'"+next);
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

function audioGraph(fx,seconds) {
  const filters = [];
  if (fx.speed !== 1) filters.push('atempo='+fx.speed);
  if (fx.denoise) filters.push('afftdn=nf=-30');
  if (fx.voice) filters.push('highpass=f=85,equalizer=f=2600:t=q:w=1:g=3');
  if (fx.normalizeAudio) filters.push('acompressor=threshold=0.125:ratio=3:attack=10:release=150:makeup=1.8');
  if (fx.mute || fx.volume !== 100) filters.push('volume='+(fx.mute ? 0 : fx.volume/100));
  const curve = ['qsin','qua'].includes(fx.audioCurve) ? ':curve='+fx.audioCurve : '';
  addFades(filters,'afade',fx.audioIn,fx.audioOut,seconds,curve);
  return filters.join(',');
}

module.exports = {videoGraph,audioGraph};
