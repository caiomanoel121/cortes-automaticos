// Máscaras e modos de mistura de imagens e vídeos por cima. As contas da prévia e da exportação são as mesmas.
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesLook = api;
})(function () {
  // Nome, modo no FFmpeg, no canvas e no CSS, e a cor que não muda nada.
  const blends = {multiply:['Multiplicar','multiply','multiply','multiply','white'],screen:['Tela','screen','screen','screen','black'],
    overlay:['Sobrepor','overlay','overlay','overlay','0x808080'],add:['Somar','addition','lighter','plus-lighter','black']};
  const shapes = {rect:'Retângulo',circle:'Círculo',line:'Linha'};
  const number = (v,fallback,min,max) => Number.isFinite(v) ? Math.min(max,Math.max(min,v)) : fallback;
  function normalize(item) {
    const result = {};
    if (Object.hasOwn(blends,item?.blend)) result.blend = item.blend;
    if (Object.hasOwn(shapes,item?.mask?.type)) {
      const {type,size,feather,invert} = item.mask;
      result.mask = {type,size:number(size,80,5,100),feather:number(feather,0,0,100),invert:invert === true};
    }
    return result;
  }
  // Distância até a borda, em pontos; a borda suave ocupa `soft` pontos para dentro.
  function maskAt({type,size,feather,invert},x,y,width,height) {
    const s = size/100, short = Math.min(width,height), soft = Math.max(1,feather/200*short), dx = Math.abs(x+.5-width/2), dy = Math.abs(y+.5-height/2);
    const inside = type === 'circle' ? s*short/2-Math.hypot(dx,dy) : type === 'line' ? s*height-(y+.5) : Math.min(s*width/2-dx,s*height/2-dy);
    const value = Math.max(0,Math.min(1,inside/soft));
    return invert ? 1-value : value;
  }
  function maskExpression({type,size,feather,invert}) {
    const s = size/100, dx = 'abs(X+0.5-W/2)', dy = 'abs(Y+0.5-H/2)';
    const inside = type === 'circle' ? s/2+'*min(W,H)-hypot('+dx+','+dy+')' : type === 'line' ? s+'*H-(Y+0.5)' : 'min('+s/2+'*W-'+dx+','+s/2+'*H-'+dy+')';
    const value = 'clip(('+inside+')/max(1,'+feather/200+'*min(W,H)),0,1)';
    return invert ? '(1-'+value+')' : value;
  }
  // Para uma imagem parada em rgba.
  const maskStill = mask => "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*"+maskExpression(mask)+"'";
  // Para vídeo: calcula a máscara uma vez só e a repete.
  function maskVideo(parts,source,mask,id) {
    const name = part => '[mask'+part+id+']';
    parts.push(source+'format=yuva444p,split=3'+name('a')+name('b')+name('c'),
      name('b')+"trim=end_frame=1,format=gray,geq=lum='255*"+maskExpression(mask)+"',loop=loop=-1:size=1,setpts=N/(30*TB)"+name('d'),
      name('c')+'alphaextract,format=gray'+name('e'),name('e')+name('d')+'blend=all_mode=multiply:shortest=1'+name('f'),name('a')+name('f')+'alphamerge'+name('g'));
    return name('g');
  }
  // Põe `layer` sobre `base`. Com mistura, a camada vai antes para um fundo neutro do tamanho do vídeo.
  function compose(parts,{base,layer,next,x,y,options = '',enable,blend,width,height}) {
    const place = "overlay=x='"+x+"':y='"+y+"'"+options;
    if (!blend) { parts.push(base+layer+place+":enable='"+enable+"'"+next); return; }
    const [,mode,,,neutral] = blends[blend], id = next.slice(1,-1);
    parts.push('color=c='+neutral+':s='+width+'x'+height+':r=30,format=gbrp['+id+'_n]','['+id+'_n]'+layer+place+':format=gbrp,format=gbrp['+id+'_s]',
      base+'format=gbrp['+id+'_b]','['+id+'_b]['+id+"_s]blend=all_mode="+mode+":shortest=1:enable='"+enable+"',format=yuv420p"+next);
  }
  return {blends,shapes,normalize,maskAt,maskStill,maskVideo,compose};
});
