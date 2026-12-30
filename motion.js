// Movimento de textos, imagens e faixas: pontos (keyframes) e animações prontas.
// Cada conta nasce uma vez e serve aos dois lados: `f` desenha a prévia, `s` vai para o FFmpeg.
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesMotion = api;
})(function () {
  const NEAR = .05, MAX_KEYS = 40;
  const limits = {
    overlay:{x:[0,100],y:[0,100],size:[1,100],rotate:[-360,360],opacity:[0,100]},
    track:{x:[0,1],y:[0,1],size:[.02,1],rotate:[-360,360],opacity:[0,1],volume:[0,2]},
    clip:{zoom:[100,200],panX:[-100,100],panY:[-100,100],volume:[0,200]}
  };
  const eases = {linear:'Igual o tempo todo',in:'Começa devagar',out:'Termina devagar',both:'Devagar nas pontas'};
  const entrances = {fade:'Aparecer',slide:'Deslizar',rise:'Subir',zoom:'Crescer',spin:'Girar'};
  const loops = {pulse:'Pulsar',float:'Flutuar',shake:'Tremer'};
  const round = n => Math.round(n*1e4)/1e4;
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));

  // Pedaços de conta. `U` é o tempo do item.
  const text = n => n < 0 ? '('+n.toFixed(6)+')' : n.toFixed(6);
  const num = n => ({s:text(n),f:() => n,fixed:true});
  const join = (sign,run) => (a,b) => a.fixed && b.fixed ? num(run(a.f(),b.f())) : {s:'('+a.s+sign+b.s+')',f:u => run(a.f(u),b.f(u))};
  const add = join('+',(a,b) => a+b), sub = join('-',(a,b) => a-b), mul = join('*',(a,b) => a*b);
  const progress = (from,length) => ({s:'clip((U-'+text(from)+')/'+text(length)+',0,1)',f:u => clamp((u-from)/length,0,1)});
  const wave = (turns,phase = 0) => ({s:'sin('+text(turns*2*Math.PI)+'*U+'+text(phase)+')',f:u => Math.sin(Number((turns*2*Math.PI).toFixed(6))*u+Number(phase.toFixed(6)))});
  const one = num(1);
  const curve = {linear:p => p,in:p => mul(p,p),out:p => sub(one,mul(sub(one,p),sub(one,p))),both:p => mul(mul(p,p),sub(num(3),mul(num(2),p)))};

  function values(list,fallback,factor = 1) {
    if (!list?.length) return num(fallback*factor);
    let node = num(list[0].v*factor);
    for (let i = 1; i < list.length; i++) {
      const a = list[i-1], b = list[i];
      if (a.v !== b.v) node = add(node,mul(num((b.v-a.v)*factor),(curve[a.ease] || curve.linear)(progress(a.t,b.t-a.t))));
    }
    return node;
  }

  const rest = (item,prop) => prop === 'size' ? item.size ?? item.w : prop === 'rotate' ? item.rotate || 0 :
    prop === 'panX' || prop === 'panY' ? item[prop] || 0 : item[prop] ?? (prop === 'opacity' && item.w === undefined ? 100 : prop === 'volume' ? 1 : 0);

  // x e y são o centro, em fração do quadro. `shift` é o tempo do começo do item no relógio dos pontos.
  function nodes(item,kind,length,shift = 0) {
    const track = kind === 'track', unit = track ? 1 : .01, keys = item.keys || {};
    const base = rest(item,'size');
    let x = values(keys.x,item.x,unit), y = values(keys.y,item.y,unit);
    // "Mover em linha reta" continua valendo com animação, se a posição não tiver pontos.
    if (item.animate && kind === 'overlay') {
      if (!keys.x && item.toX !== item.x) x = add(x,mul(num((item.toX-item.x)/100),progress(shift,length)));
      if (!keys.y && item.toY !== item.y) y = add(y,mul(num((item.toY-item.y)/100),progress(shift,length)));
    }
    if (track) { x = add(x,num(item.w/2)); y = add(y,num(item.h/2)); }
    let scale = values(keys.size,base,1/base), rotate = values(keys.rotate,rest(item,'rotate')), opacity = values(keys.opacity,rest(item,'opacity'),unit);
    const volume = values(keys.volume,rest(item,'volume'));
    const {in:enter,out:leave,loop} = item.anim || {};
    for (const [anim,after] of [[enter,false],[leave,true]]) {
      if (!anim) continue;
      const seconds = Math.min(anim.seconds,enter && leave ? length/2 : length);
      const p = after ? curve.out(sub(one,progress(shift+length-seconds,seconds))) : curve.out(progress(shift,seconds)), away = sub(one,p);
      opacity = mul(opacity,p);
      if (anim.type === 'slide') x = add(x,mul(num(after ? .3 : -.3),away));
      if (anim.type === 'rise') y = add(y,mul(num(after ? -.15 : .15),away));
      if (anim.type === 'zoom' || anim.type === 'spin') scale = mul(scale,add(num(.4),mul(num(.6),p)));
      if (anim.type === 'spin') rotate = add(rotate,mul(num(after ? 180 : -180),away));
    }
    if (loop === 'pulse') scale = mul(scale,add(one,mul(num(.05),wave(1))));
    if (loop === 'float') y = add(y,mul(num(.012),wave(.5)));
    if (loop === 'shake') { x = add(x,mul(num(.005),wave(7))); y = add(y,mul(num(.004),wave(9,1))); }
    return {x,y,scale,rotate,opacity,volume};
  }
  const clipNodes = fx => Object.fromEntries(Object.keys(limits.clip).map(prop => [prop,values(fx.keys?.[prop],fx[prop])]));

  function normalize(input,kind) {
    const result = {}, keys = {}, anim = {};
    for (const [prop,[min,max]] of Object.entries(limits[kind])) {
      const list = (Array.isArray(input?.keys?.[prop]) ? input.keys[prop] : [])
        .filter(k => Number.isFinite(k?.t) && Number.isFinite(k.v) && k.t >= 0).slice(0,MAX_KEYS)
        .map(k => ({t:round(k.t),v:round(clamp(k.v,min,max)),ease:Object.hasOwn(eases,k.ease) ? k.ease : 'linear'}))
        .sort((a,b) => a.t-b.t).filter((k,i,all) => !i || k.t-all[i-1].t > .001);
      if (list.length) keys[prop] = list;
    }
    if (Object.keys(keys).length) result.keys = keys;
    if (kind !== 'clip') {
      for (const side of ['in','out']) {
        const value = input?.anim?.[side];
        if (Object.hasOwn(entrances,value?.type)) anim[side] = {type:value.type,seconds:round(clamp(Number.isFinite(value.seconds) ? value.seconds : .4,.1,5))};
      }
      if (Object.hasOwn(loops,input?.anim?.loop)) anim.loop = input.anim.loop;
      if (Object.keys(anim).length) result.anim = anim;
      if (Number.isFinite(input?.rotate) && input.rotate) result.rotate = round(clamp(input.rotate,-360,360));
    }
    return result;
  }
  const isMoving = (item,kind = item?.w === undefined ? 'overlay' : 'track') => Object.keys(normalize(item,kind)).length > 0;

  const valueAt = (item,prop,u) => values(item.keys?.[prop],rest(item,prop)).f(u);
  const keyAt = (item,prop,u) => item.keys?.[prop]?.find(k => Math.abs(k.t-u) < NEAR);
  function setKey(item,prop,u,v,ease) {
    const list = ((item.keys ??= {})[prop] ??= []), old = keyAt(item,prop,u);
    if (old) Object.assign(old,{v:round(v)},ease ? {ease} : {});
    else {
      if (list.length >= MAX_KEYS) throw new Error('Este controle já tem o máximo de '+MAX_KEYS+' pontos.');
      list.push({t:round(Math.max(0,u)),v:round(v),ease:ease || 'linear'});
      list.sort((a,b) => a.t-b.t);
    }
  }
  function tidy(item) {
    for (const prop of Object.keys(item.keys || {})) if (!item.keys[prop].length) delete item.keys[prop];
    if (item.keys && !Object.keys(item.keys).length) delete item.keys;
  }
  function removeKey(item,prop,u) {
    const old = keyAt(item,prop,u);
    if (!old) return;
    item.keys[prop] = item.keys[prop].filter(k => k !== old);
    if (!item.keys[prop].length) item[prop === 'size' && item.w !== undefined ? 'w' : prop] = old.v;
    tidy(item);
  }
  // O começo do item andou `delta` segundos no relógio dos pontos.
  function shift(item,delta) {
    if (!delta || !item.keys) return;
    const next = {};
    for (const [prop,list] of Object.entries(item.keys)) {
      const at = valueAt(item,prop,-delta), before = list.filter(k => k.t+delta < 0).at(-1);
      next[prop] = list.filter(k => k.t+delta >= 0).map(k => ({...k,t:round(k.t+delta)}));
      if (before && next[prop][0]?.t !== 0) next[prop].unshift({t:0,v:round(at),ease:before.ease});
    }
    item.keys = next;
    tidy(item);
  }

  // Texto do FFmpeg com o tempo do item no lugar de `U`.
  const bind = (node,time) => node.fixed ? node.s : 'st(0,'+time+');'+node.s.replace(/\bU\b/g,'ld(0)');
  // O valor passa por duas leituras: a do grafo e a das opções do filtro.
  const escape = value => value.replace(/[\\':]/g,'\\$&').replace(/[\\'[\],;]/g,'\\$&');
  const opacityFilter = (node,time) => node.fixed ? 'colorchannelmixer=aa='+node.s :
    'sendcmd=c='+escape("0-1000000 [expr] colorchannelmixer aa '"+bind(node,time)+"'")+',colorchannelmixer=aa=0';
  function peak(node,from,length) {
    let most = 0;
    for (let i = 0; i <= 200; i++) most = Math.max(most,node.f(from+length*i/200));
    return most;
  }

  return {eases,entrances,loops,limits,nodes,clipNodes,normalize,isMoving,valueAt,keyAt,setKey,removeKey,shift,bind,opacityFilter,peak,escape};
});
