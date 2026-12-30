'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.cortesComposition = factory();
})(globalThis, function () {
  const full = {x:0,y:0,w:1,h:1};
  const faceZoom = 1.15;
  const backgrounds = {black:'#111827',navy:'#18264a',white:'#f1f4f9'};
  const captionStyles = {
    clean:{size:18,color:'#ffffff',ass:'FontSize=18,Outline=2,Shadow=1'},
    bold:{size:23,color:'#ffffff',ass:'FontSize=23,Bold=-1,Outline=3,Shadow=1'},
    gold:{size:22,color:'#ffdf75',ass:'FontSize=22,Bold=-1,PrimaryColour=&H0075DFFF,Outline=3,Shadow=1'},
    pink:{size:23,color:'#ffffff',ass:'FontSize=23,Bold=-1,Outline=3,Shadow=1'},
    box:{size:19,color:'#ffffff',box:true,ass:'FontSize=19,Bold=-1,BorderStyle=3,OutlineColour=&H350A0A0A,Outline=3,Shadow=0'}
  };

  function number(value, fallback, min = 0, max = 1) {
    if (!Number.isFinite(value)) return fallback;
    return Math.round(Math.min(max,Math.max(min,value))*10000)/10000;
  }

  function rectangle(value, fallback = full) {
    const w = number(value?.w,fallback.w,.08), h = number(value?.h,fallback.h,.08);
    return {x:number(value?.x,Math.min(fallback.x,1-w),0,1-w),
      y:number(value?.y,Math.min(fallback.y,1-h),0,1-h),w,h};
  }

  function preset(kind) {
    const webcam = {source:{x:0,y:0,w:.25,h:.25},box:{x:0,y:0,w:1,h:.34},visible:kind !== 'gameplay'};
    const gameplay = {source:{...full},box:{x:0,y:.34,w:1,h:.66},visible:true};
    if (kind === 'pip') {
      webcam.box = {x:.61,y:.045,w:.345,h:.176};
      gameplay.box = {...full};
    } else if (kind === 'gameplay') gameplay.box = {...full};
    return {gameplay,webcam,background:'black',title:{text:'',x:.5,y:.06},captionY:.9};
  }

  function normalize(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const fallback = preset('split');
    const layer = key => ({source:rectangle(value[key]?.source,fallback[key].source),
      box:rectangle(value[key]?.box,fallback[key].box),visible:value[key]?.visible !== false});
    return {gameplay:layer('gameplay'),webcam:layer('webcam'),
      title:{text:typeof value.title?.text === 'string' ? value.title.text.replace(/[\x00-\x1F\x7F]/g,' ').slice(0,72) : '',
        x:number(value.title?.x,.5,0,1),y:number(value.title?.y,.06,0,.95)},
      captionY:number(value.captionY,.9,.18,.99),
      background:Object.hasOwn(backgrounds,value.background) ? value.background : 'black'};
  }

  function coverSource(width,height,region,aspect) {
    let {x,y,w,h} = region;
    x *= width; y *= height; w *= width; h *= height;
    if (w/h > aspect) {
      const span = h*aspect;
      x += (w-span)/2;
      w = span;
    } else {
      const span = w/aspect;
      y += (h-span)/2;
      h = span;
    }
    return [x,y,w,h];
  }

  function layers(layout) {
    return ['gameplay','webcam'].filter(key => layout[key].visible).map(key => layout[key]);
  }

  function filters(input,layout) {
    const visible = layers(layout);
    const width = 1080, height = 1920;
    const pixels = (ratio, size) => Math.round(ratio*size/2)*2;
    const dimension = (ratio,base) => "'max(2,trunc(" + base + '*' + ratio + "/2)*2)'";
    const origin = (ratio,base) => 'trunc(' + base + '*' + ratio + '/2)*2';
    const parts = [];
    let canvas = input;
    if (visible.length) {
      parts.push(input + 'split=' + (visible.length+1) + '[framebase]' + visible.map((_,i) => '[framesrc'+i+']').join(''));
      canvas = '[framebase]';
    }
    const color = backgrounds[layout.background].replace('#','0x');
    parts.push(canvas + 'scale=2:2,setsar=1,pad=' + width + ':' + height + ':0:0:color=' + color +
      ',drawbox=0:0:2:2:color=' + color + ':t=fill[framebg]');
    canvas = '[framebg]';
    for (const [i,{source,box}] of visible.entries()) {
      const w = pixels(box.w,width), h = pixels(box.h,height);
      const crop = 'crop=' + [dimension(source.w,'iw'),dimension(source.h,'ih'),origin(source.x,'iw'),origin(source.y,'ih')].join(':');
      parts.push('[framesrc'+i+']' + crop + ',scale=' + w + ':' + h +
        ':force_original_aspect_ratio=increase:force_divisible_by=2:reset_sar=1,crop=' + w + ':' + h + ',setsar=1[framelayer'+i+']');
      const next = '[frameout'+i+']';
      parts.push(canvas + '[framelayer'+i+']overlay=' + pixels(box.x,width) + ':' + pixels(box.y,height) + ':shortest=1' + next);
      canvas = next;
    }
    return {parts,canvas};
  }

  function clipFormat(clip,horizontalByDefault) {
    if (clip?.format === 'horizontal' || clip?.format === 'vertical') return clip.format;
    return horizontalByDefault ? 'horizontal' : 'vertical';
  }

  function normalizeFaceTrack(track,duration) {
    if (!Array.isArray(track) || !track.length || track.length > 2001) return null;
    let previous = -1;
    for (const point of track) {
      if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)) return null;
      const [time,x,y] = point;
      if (time <= previous || time < 0 || time > duration+.05 || x < 0 || x > 1 || y < 0 || y > 1) return null;
      previous = time;
    }
    return track;
  }

  function faceCenter(track,time) {
    let low = 0, high = track.length-1;
    while (high-low > 1) {
      const mid = (low+high) >> 1;
      if (track[mid][0] <= time) low = mid;
      else high = mid;
    }
    const [from,x,y] = track[low];
    const [to,nextX,nextY] = track[high];
    const mix = to === from ? 0 : Math.max(0,Math.min(1,(time-from)/(to-from)));
    return [x+(nextX-x)*mix,y+(nextY-y)*mix];
  }

  function faceCropFilter(track,clipStart,keep) {
    const intervals = keep.flatMap(range => {
      const from = clipStart+range.start, to = clipStart+range.end;
      const points = [[from,...faceCenter(track,from)],...track.filter(([time]) => time > from && time < to),
        [to,...faceCenter(track,to)]];
      return points.slice(0,-1).map(([time,x,y],index) => {
        const [end,nextX,nextY] = points[index+1];
        if (range.length === undefined) return {time:range.outputStart+time-from,length:end-time,center:[x,y],end:[nextX,nextY]};
        // Ritmo próprio: muda a duração e, no reverso, o sentido.
        const rate = (to-from)/range.length, length = (end-time)/rate;
        return range.reverse ? {time:range.outputStart+(to-end)/rate,length,center:[nextX,nextY],end:[x,y]} : {time:range.outputStart+(time-from)/rate,length,center:[x,y],end:[nextX,nextY]};
      }).sort((a,b) => a.time-b.time);
    });
    const decimal = value => value.toFixed(6);
    function expression(axis,low,high) {
      if (high-low === 1) {
        const {time,length,center,end} = intervals[low];
        const initial = decimal(center[axis]), delta = decimal(end[axis]-center[axis]);
        return delta === '0.000000' ? initial :
          initial+'+('+delta+')*clip((t-'+decimal(time)+')/'+decimal(Math.max(.000001,length))+',0,1)';
      }
      const middle = (low+high) >> 1;
      return 'if(lt(t,'+decimal(intervals[middle].time)+'),'+expression(axis,low,middle)+','+expression(axis,middle,high)+')';
    }
    const axis = (index,input,output) => "'clip("+input+"*("+expression(index,0,intervals.length)+")-"+output+"/2,0,"+input+"-"+output+")'";
    return 'scale='+Math.round(1080*faceZoom)+':'+Math.round(1920*faceZoom)+
      ':force_original_aspect_ratio=increase:force_divisible_by=2:reset_sar=1,crop=1080:1920:'+
      axis(0,'iw','ow')+':'+axis(1,'ih','oh');
  }

  function captionBottom(horizontal,captionY) {
    return captionY === undefined ? (horizontal ? 32 : 130)/288 : 1-captionY;
  }

  // Lugar escolhido para a legenda: centro do texto, em fração do quadro.
  function normalizeCaptionPos(pos) {
    if (pos == null) return null;
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) throw new Error('Confira a posição da legenda.');
    return {x:number(pos.x,.5,.2,.8),y:number(pos.y,.8,.05,.95)};
  }
  // A largura encolhe perto das bordas: o texto quebra a linha antes de sair do quadro.
  function captionPlace(pos) {
    const {x,y} = normalizeCaptionPos(pos);
    return {x,y,width:number(2*Math.min(x,1-x),1)};
  }

  return {backgrounds,captionStyles,normalizeCaptionPos,captionPlace,full,preset,normalize,rectangle,coverSource,layers,filters,clipFormat,captionBottom,faceZoom,normalizeFaceTrack,faceCenter,faceCropFilter};
});
