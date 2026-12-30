// Quadros do vídeo dentro dos trechos da linha do tempo. Usa um segundo leitor do mesmo vídeo, só com a prévia parada.
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesStrip = api.create(api);
})(function () {
  const MOST = 24;
  // Instantes a ler, espaçados por igual, sem repetir a parte que aparece em dois trechos.
  function times(ranges) {
    const joined = [];
    for (const {start,end} of [...ranges].sort((a,b) => a.start-b.start)) {
      const last = joined.at(-1);
      if (last && start <= last.end) last.end = Math.max(last.end,end); else joined.push({start,end});
    }
    const length = joined.reduce((sum,r) => sum+r.end-r.start,0), step = Math.max(2,length/MOST), list = [];
    let at = Math.min(step,length)/2;
    for (const r of joined) {
      for (; at < r.end-r.start && list.length < MOST; at += step) list.push(Math.round((r.start+at)*100)/100);
      at -= r.end-r.start;
    }
    return list;
  }
  const nearest = (list,time) => list.reduce((best,t) => best === undefined || Math.abs(t-time) < Math.abs(best-time) ? t : best,undefined);

  function create({times,nearest}) {
    const video = document.createElement('video'), frames = new Map(), H = 40;
    video.muted = true; video.preload = 'metadata';
    let source = '', offset = 0, queue = [], busy = false, watch = null, redraw = null, timer;
    function next() {
      clearTimeout(timer);
      if (busy || !queue.length) return;
      if (watch?.paused === false || video.readyState < 1) { timer = setTimeout(next,500); return; }
      busy = true;
      video.currentTime = Math.max(0,queue[0]-offset);
      // Um quadro que não abre não pode parar os outros.
      timer = setTimeout(done,4000);
    }
    function done(event) {
      if (!busy) return;
      clearTimeout(timer);
      busy = false;
      const time = queue.shift();
      if (event?.type === 'seeked' && video.videoWidth && time !== undefined) {
        const canvas = document.createElement('canvas');
        canvas.height = H; canvas.width = Math.max(1,Math.min(90,Math.round(H*video.videoWidth/video.videoHeight)));
        canvas.getContext('2d').drawImage(video,0,0,canvas.width,H);
        frames.set(time,canvas);
        redraw?.();
      }
      next();
    }
    video.addEventListener('seeked',done);
    video.addEventListener('loadedmetadata',next);
    video.addEventListener('error',() => { queue = []; busy = false; });
    // Prepara os quadros do corte aberto. O que já foi lido do mesmo vídeo é aproveitado.
    function prepare(player,start,ranges,onframe) {
      const src = player.getAttribute('src') || '';
      watch = player; redraw = onframe;
      if (src !== source) {
        source = src; offset = start; queue = []; busy = false; frames.clear();
        if (src) video.src = src; else video.removeAttribute('src');
        video.load();
      }
      if (!src) return;
      if (frames.size > 160) frames.clear();
      const current = busy ? queue.slice(0,1) : [];
      queue = [...current,...times(ranges).filter(t => !frames.has(t) && !current.includes(t))];
      next();
    }
    function paint(node,item,width) {
      const known = [...frames.keys()].filter(t => t >= item.start-.01 && t <= item.end+.01);
      if (!known.length || width < 12) return;
      const canvas = document.createElement('canvas'), tile = frames.get(known[0]).width;
      canvas.className = 'timeline-strip';
      canvas.width = Math.min(8000,Math.round(width)); canvas.height = H;
      const ctx = canvas.getContext('2d'), ratio = width/canvas.width;
      for (let x = 0; x < canvas.width; x += tile) ctx.drawImage(frames.get(nearest(known,item.start+(x+tile/2)*ratio/width*(item.end-item.start))),x,0);
      node.prepend(canvas);
    }
    return {prepare,paint};
  }
  return {times,nearest,create};
});
