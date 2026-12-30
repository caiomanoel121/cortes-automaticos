// Narração pelo microfone e som do vídeo em faixa própria.
(() => {
  'use strict';
  const bar = $('#voice-bar'), status = $('#voice-status'), stop = $('#voice-stop'), cancel = $('#voice-cancel');
  let session = null;
  const say = text => { $('#draft-message').textContent = text; };
  const same = s => draftProject?.id === s.project && draftProject.clips[draftIndex]?.id === s.clip;
  const label = seconds => 'Gravando ' + String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(Math.floor(seconds%60)).padStart(2,'0');

  function finish(keep) {
    const s = session;
    if (!s || s.closing) return;
    s.closing = true;
    s.keep = keep;
    clearTimeout(s.timer);
    clearInterval(s.clock);
    if (s.recorder?.state === 'recording') s.recorder.stop(); else close(s);
  }
  function close(s) {
    s.stream?.getTracks().forEach(track => track.stop());
    if (s.recorder) { draftVideo.pause(); draftVideo.muted = s.muted; }
    bar.hidden = true;
    if (session === s) session = null;
  }
  async function store(s) {
    const blob = new Blob(s.parts,{type:'audio/webm'});
    close(s);
    if (!s.keep || !blob.size) return;
    say('Guardando a narração…');
    try {
      const media = await window.cortesSecure.saveNarration(s.project,new Uint8Array(await blob.arrayBuffer()));
      if (!media) throw Error('Não foi possível guardar a narração.');
      if (!same(s)) return say('O corte mudou durante a gravação. Grave a narração de novo.');
      window.trackStudio.put({asset:media.asset,name:media.name,kind:'audio',hasAudio:true,voice:true,linked:false},s.start,media.duration);
      say('Narração adicionada.');
    } catch (error) { say(error.message); }
  }
  async function record() {
    const c = draftProject?.clips[draftIndex];
    if (session || !c || c.exported || draftSubmitting) return;
    if (!window.cortesSecure?.saveNarration) return say('Abra o aplicativo para gravar pelo microfone.');
    const s = session = {project:draftProject.id,clip:c.id,parts:[]};
    draftVideo.pause();
    status.textContent = 'Permita o microfone para gravar.';
    stop.disabled = true;
    bar.hidden = false;
    try { s.stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}}); }
    catch (error) {
      close(s);
      return say(error.name === 'NotFoundError' ? 'Nenhum microfone encontrado.' : 'O microfone está bloqueado. Libere em Configurações do Windows › Privacidade › Microfone.');
    }
    if (s.closing) return close(s);
    const count = n => {
      if (!same(s)) return finish(false);
      if (n) { status.textContent = 'Começa em ' + n; s.timer = setTimeout(count,1000,n-1); return; }
      s.muted = draftVideo.muted;
      draftVideo.muted = true;
      s.recorder = new MediaRecorder(s.stream);
      s.recorder.ondataavailable = event => { if (event.data.size) s.parts.push(event.data); };
      s.recorder.onstop = () => store(s);
      s.recorder.onerror = () => { say('A gravação parou por um erro no microfone.'); finish(true); };
      s.recorder.onstart = () => {
        s.start = window.trackStudio.outputTime();
        const began = performance.now();
        stop.disabled = false;
        status.textContent = label(0);
        s.clock = setInterval(() => {
          const seconds = (performance.now()-began)/1000;
          status.textContent = label(seconds);
          if (!same(s)) finish(false); else if (seconds >= 1200) finish(true);
        },250);
        Promise.resolve(draftVideo.play()).catch(() => {});
      };
      s.recorder.start(1000);
    };
    count(3);
  }
  stop.onclick = () => finish(true);
  cancel.onclick = () => finish(false);
  addEventListener('pagehide',() => finish(false));
  // O vídeo acabou: a narração também.
  draftVideo.addEventListener('pause',() => { if (session?.recorder?.state === 'recording' && performance.now()) finish(true); });
  $('#record-voice').onclick = () => { $('#media-menu').hidePopover?.(); record(); };

  $('#detach-audio').onclick = async event => {
    const project = draftProject, c = project?.clips[draftIndex], button = event.currentTarget;
    if (!c || c.exported || draftSubmitting) return;
    button.disabled = true;
    try {
      const {asset,offset} = await api('/api/projects/clip-audio',{id:project.id,clipId:c.id});
      if (draftProject !== project || project.clips[draftIndex] !== c) return;
      window.trackStudio.detach({asset,offset});
      say('O som do vídeo agora está em uma faixa. O volume do vídeo foi para zero.');
    } catch (error) { say(error.message); }
    finally { button.disabled = false; }
  };
})();
