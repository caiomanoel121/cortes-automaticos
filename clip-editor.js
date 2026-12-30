/* The preview and the FFmpeg renderer use the same normalized source and output rectangles. */
(() => {
  const model = window.cortesComposition;
  const effects = window.cortesEffects, motion = window.cortesMotion;
  const stage = $('#clip-stage');
  const area = $('#clip-canvas-area');
  const canvas = $('#clip-canvas');
  const preset = $('#clip-layout');
  const outputFormat = $('#clip-output-format');
  const sourceButton = $('#clip-edit-source');
  const activeLayer = $('#clip-active-layer');
  const captionSwitch = $('#clip-preview-captions');
  const followSelected = $('#clip-follow-selected');
  const followSpeaker = $('#clip-follow-speaker');
  const followStop = $('#clip-follow-stop');
  const followStatus = $('#clip-follow-status');
  let pickingFace = false;
  let followTask;
  const titleField = $('#clip-title-text');
  const detect = $('#clip-find-webcam');
  const status = $('#clip-finder-status');
  const caption = $('#clip-caption-on-frame');
  const nativeCaption = $('#clip-caption-on-video');
  const dragBoxes = [...area.querySelectorAll('[data-layer]')];
  const videoLayers = ['webcam','gameplay'];
  const controls = Object.fromEntries(['x','y','w','h'].map(key => [key,$('#clip-layer-' + key)]));
  const locks = kind => document.querySelectorAll('[data-lock="'+kind+'"]');
  const need = (kind,met) => { for (const node of document.querySelectorAll('[data-needs="'+kind+'"]')) node.hidden = !met; };
  const itemKind = () => window.cortesScreen?.kind ?? 'clip';
  const fxInputs = [...document.querySelectorAll('[data-effect]')];
  const overlayInputs = [...document.querySelectorAll('[data-overlay]')];
  const overlayStatus = $('#clip-overlay-status');
  const overlayHandle = $('#clip-overlay-handle');
  let overlayDrag;
  const overlayImages = new Map();
  const keyedImages = new WeakMap();
  let selectedOverlay = 0, overlayLoading, previewAudioKey;
  let project, clip, sourceMode = false, drag = null, nextFrame, looking = false;
  let thumbProject;
  const thumbnails = new Map();
  const lazyFrames = new WeakMap();
  const thumbnailObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      thumbnailObserver.unobserve(entry.target);
      lazyFrames.get(entry.target)?.();
      lazyFrames.delete(entry.target);
    }
  },{rootMargin:'100px'});

  function frameDimensions(frame) {
    return [frame.videoWidth || frame.naturalWidth || frame.width,frame.videoHeight || frame.naturalHeight || frame.height];
  }

  function imageWithChroma(image,chroma) {
    const key = effects.chromaColors[chroma];
    if (!key) return image;
    let cached = keyedImages.get(image);
    if (!cached) keyedImages.set(image,cached = new Map());
    if (cached.has(chroma)) return cached.get(chroma);
    const frame = document.createElement('canvas');
    frame.width = image.naturalWidth;
    frame.height = image.naturalHeight;
    const ctx = frame.getContext('2d');
    ctx.drawImage(image,0,0);
    const pixels = ctx.getImageData(0,0,frame.width,frame.height);
    const rgb = key.match(/[a-f\d]{2}/ig).map(value => parseInt(value,16));
    for (let i=0; i<pixels.data.length; i+=4) {
      const distance = Math.hypot(pixels.data[i]-rgb[0],pixels.data[i+1]-rgb[1],pixels.data[i+2]-rgb[2])/(255*Math.sqrt(3));
      pixels.data[i+3] *= Math.max(0,Math.min(1,(distance-.20)/.08));
    }
    ctx.putImageData(pixels,0,0);
    cached.set(chroma,frame);
    return frame;
  }

  function paintOverlays(ctx,width,height,projectId,layers,time,repaint) {
    for (const layer of layers) {
      const moving = motion.isMoving(layer,'overlay');
      if (time < layer.start || time > layer.end || !layer.opacity && !moving) continue;
      const nodes = moving && motion.nodes(layer,'overlay',layer.end-layer.start), local = time-layer.start;
      const [x,y] = moving ? [nodes.x.f(local)*100,nodes.y.f(local)*100] : effects.position(layer,time);
      const zoom = moving ? nodes.scale.f(local) : 1;
      ctx.save();
      ctx.translate(x*width/100,y*height/100);
      if (moving) ctx.rotate(nodes.rotate.f(local)*Math.PI/180);
      ctx.globalAlpha = moving ? Math.max(0,Math.min(1,nodes.opacity.f(local))) : layer.opacity/100;
      ctx.fillStyle = layer.color;
      if (layer.blend) ctx.globalCompositeOperation = window.cortesLook.blends[layer.blend][2];
      if (layer.kind === 'text' && layer.text) {
        const style = effects.titleStyles[layer.style];
        const enter = layer.anim?.in ? 0 : effects.titleAnimation(layer.end-layer.start,style);
        const progress = enter ? Math.min(1,(time-layer.start)/enter) : 1;
        const size = Math.min(width,height)*layer.size/100*zoom*(style.animation === 'pop' ? .72+.28*progress : 1);
        const lines = effects.titleLines(layer,width > height);
        const lineHeight = size+Math.min(width,height)*.007;
        const heightText = lineHeight*lines.length;
        if (style.animation === 'slide') ctx.translate(-width*.3*(1-progress),0);
        if (style.animation === 'fade') ctx.globalAlpha *= progress;
        ctx.font = size+'px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        if (style.box) {
          const padding = Math.min(width,height)*.011;
          const textWidth = Math.max(...lines.map(line => ctx.measureText(line).width));
          ctx.fillStyle = style.box;
          ctx.fillRect(-textWidth/2-padding,-heightText/2-padding,textWidth+padding*2,heightText+padding*2);
          ctx.fillStyle = layer.color;
        }
        ctx.strokeStyle = '#000';
        ctx.lineWidth = Math.max(.6,Math.min(width,height)/375);
        for (const [index,line] of lines.entries()) {
          const lineY = (index+.5)*lineHeight-heightText/2;
          ctx.strokeText(line,0,lineY);
          ctx.fillText(line,0,lineY);
        }
      } else if (layer.kind === 'box') {
        const w = width*layer.size/100*zoom;
        if (layer.mask) ctx.drawImage(window.cortesLookView.cut(null,layer.color,layer.mask,w,w/2),-w/2,-w/4,w,w/2);
        else ctx.fillRect(-w/2,-w/4,w,w/2);
      } else if (layer.kind === 'image') {
        const key = projectId+':'+layer.asset;
        let image = overlayImages.get(key);
        if (!image) {
          image = new Image();
          image.onload = repaint;
          image.src = '/api/review/overlay-image?id='+encodeURIComponent(projectId)+'&asset='+encodeURIComponent(layer.asset);
          overlayImages.set(key,image);
        }
        if (image.naturalWidth) {
          const w = width*layer.size/100*zoom, h = w*image.naturalHeight/image.naturalWidth;
          const picture = imageWithChroma(image,layer.chroma);
          ctx.drawImage(layer.mask ? window.cortesLookView.cut(picture,'',layer.mask,w,h) : picture,-w/2,-h/2,w,h);
        }
      }
      ctx.restore();
    }
  }

  // `output` é o instante na saída do corte, antes da velocidade.
  function paint(target,frame,current,item,raw = false,time = item.start+1,layoutEditing = false,output = 1) {
    const horizontal = model.clipFormat(item,current.horizontal) === 'horizontal';
    const faceTrack = horizontal ? null : item.faceTrack;
    const layout = horizontal || faceTrack ? null : item.layout;
    const ctx = target.getContext('2d');
    const {width,height} = target;
    ctx.fillStyle = model.backgrounds[layout?.background || 'black'];
    ctx.fillRect(0,0,width,height);
    const fx = item.effects ? effects.normalize(item.effects,item) : null;
    if (fx?.keys) { const nodes = motion.clipNodes(fx); for (const key of ['zoom','panX','panY']) fx[key] = nodes[key].f(time); }
    const transform = fx && !raw && !layoutEditing;
    ctx.save();
    if (transform) {
      const odd = fx.rotate === 90 || fx.rotate === 270;
      const scale = fx.zoom/100*(odd ? Math.min(width/height,height/width) : 1);
      ctx.translate(width/2-width*(fx.zoom/100-1)*fx.panX/200,height/2-height*(fx.zoom/100-1)*fx.panY/200);
      ctx.scale(scale,scale);
      ctx.rotate(fx.rotate*Math.PI/180);
      ctx.scale(fx.flipX ? -1 : 1,fx.flipY ? -1 : 1);
      ctx.translate(-width/2,-height/2);
    }
    const [fw,fh] = frameDimensions(frame || {});
    if (fw && fh) {
      if (raw || horizontal) {
        const scale = Math.min(width/fw,height/fh), w = fw*scale, h = fh*scale;
        ctx.drawImage(frame,(width-w)/2,(height-h)/2,w,h);
      } else if (layout) {
        for (const {source,box} of model.layers(layout)) {
          const w = box.w*width, h = box.h*height;
          ctx.drawImage(frame,...model.coverSource(fw,fh,source,w/h),box.x*width,box.y*height,w,h);
        }
      } else {
        const region = model.coverSource(fw,fh,model.full,width/height);
        if (faceTrack) {
          const [x,y] = model.faceCenter(faceTrack,time);
          region[2] /= model.faceZoom;
          region[3] /= model.faceZoom;
          region[0] = Math.max(0,Math.min(fw-region[2],x*fw-region[2]/2));
          region[1] = Math.max(0,Math.min(fh-region[3],y*fh-region[3]/2));
        } else if (current.framing === 'left') region[0] = 0;
        else if (current.framing === 'right') region[0] = fw-region[2];
        ctx.drawImage(frame,...region,0,0,width,height);
      }
    }
    if (!raw && layout?.title.text && (layoutEditing || effects.titleVisible(output))) {
      const size = 42*width/1080;
      ctx.font = '600 ' + size + 'px Arial';
      ctx.textBaseline = 'top';
      const margin = 12*width/1080;
      const w = Math.min(width-margin*2,ctx.measureText(layout.title.text).width);
      const x = Math.max(margin,Math.min(width-w-margin,layout.title.x*width-w/2));
      const y = Math.max(margin,Math.min(height-size-margin,layout.title.y*height));
      ctx.fillStyle = '#000b';
      ctx.fillRect(x-margin,y-margin,w+margin*2,size+margin*2);
      ctx.fillStyle = '#fff';
      ctx.fillText(layout.title.text,x,y,width-margin*2);
    }
    ctx.restore();
    if (transform) {
      const color = effects.color(fx);
      if (color.brightness || color.contrast !== 1 || color.saturation !== 1 || color.tint.some(Boolean)) {
        const image = ctx.getImageData(0,0,width,height);
        effects.gradePixels(image.data,color);
        ctx.putImageData(image,0,0);
      }
      const duration = draftLength(item);
      const elapsed = output/fx.speed;
      const fadeIn = effects.fadeLength(fx.videoIn,duration);
      const fadeOut = effects.fadeLength(fx.videoOut,duration);
      const visibility = Math.max(0,Math.min(1,fadeIn ? elapsed/fadeIn : 1,fadeOut ? (duration-elapsed)/fadeOut : 1));
      if (visibility < 1) {
        const rgb = fx.fadeColor === 'white' ? '255,255,255' : '0,0,0';
        const left = fx.transition === 'wipeX' ? width*visibility : 0;
        const top = fx.transition === 'wipeY' ? height*visibility : 0;
        ctx.fillStyle = 'rgba('+rgb+','+(left || top ? 1 : 1-visibility)+')';
        ctx.fillRect(left,top,width-left,height-top);
      }
      paintOverlays(ctx,width,height,current.id,fx.overlays,time,() => {
        if (target === canvas) draw();
        else if (target.isConnected) paint(target,frame,current,item,raw,time,layoutEditing,output);
      });
    }
  }

  function thumbnail(target,current,item,priority = false) {
    if (thumbProject !== current.id) {
      thumbProject = current.id;
      thumbnails.clear();
      overlayImages.clear();
    }
    if (item.previewAvailable === false) return paint(target,null,current,item);
    const key = item.id + ':' + item.start;
    paint(target,null,current,item);
    const drawFrame = () => {
      if (!thumbnails.has(key)) {
        if (thumbnails.size >= 48) thumbnails.delete(thumbnails.keys().next().value);
        const frame = new Image();
        const ready = new Promise(resolve => {
          frame.onload = () => resolve(frame);
          frame.onerror = () => { if (thumbnails.get(key) === ready) thumbnails.delete(key); resolve(null); };
        });
        thumbnails.set(key,ready);
        frame.src = '/api/review/thumbnail?id=' + encodeURIComponent(current.id) + '&clip=' + encodeURIComponent(item.id);
      }
      thumbnails.get(key).then(frame => {
        if (target.isConnected && frame) paint(target,frame,current,item);
      });
    };
    if (priority || thumbnails.has(key)) drawFrame();
    else {
      lazyFrames.set(target,drawFrame);
      thumbnailObserver.observe(target);
    }
  }

  function currentLayer() {
    const key = activeLayer.value;
    if (key === 'title') return clip.layout?.title;
    return clip.layout?.[key][sourceMode ? 'source' : 'box'];
  }

  function showLayerControls() {
    const layout = clip?.layout;
    $('#clip-layer-controls').hidden = !layout;
    const vertical = Boolean(clip) && model.clipFormat(clip,project.horizontal) === 'vertical';
    need('vertical',vertical);
    need('layout',vertical && Boolean(layout));
    for (const field of locks('composition')) field.disabled = Boolean(clip?.exported || clip?.faceTrack || pickingFace || followTask);
    const follows = Boolean(clip?.faceTrack);
    followSelected.disabled = followSpeaker.disabled = Boolean(!project?.faceTracking || clip?.exported || followTask);
    followStop.hidden = !pickingFace && !follows && !followTask;
    followStop.disabled = Boolean(clip?.exported);
    followStop.textContent = pickingFace || followTask ? 'Cancelar acompanhamento' : 'Parar acompanhamento';
    $('#clip-copy-layout').disabled = !layout || !otherVerticalCuts().length;
    if (!layout) { updateBoxes(); return; }
    const layer = activeLayer.value;
    const videoLayer = videoLayers.includes(layer);
    sourceButton.disabled = !videoLayer || stage.hidden;
    sourceButton.setAttribute('aria-pressed',String(sourceMode));
    sourceButton.textContent = sourceMode ? 'Voltar à composição' : 'Marcar área no original';
    $('#clip-show-gameplay').checked = layout.gameplay.visible;
    $('#clip-show-webcam').checked = layout.webcam.visible;
    if (titleField.value !== layout.title.text) titleField.value = layout.title.text;
    $('#clip-background').value = layout.background;
    $('#clip-width-label').hidden = $('#clip-height-label').hidden = !videoLayer;
    const value = currentLayer();
    for (const [field,input] of Object.entries(controls)) {
      if (!Number.isFinite(value?.[field])) continue;
      if (field === 'x') input.max = String(videoLayer ? 100-value.w*100 : 100);
      if (field === 'y') input.max = String(videoLayer ? 100-value.h*100 : 95);
      input.value = String(Math.round(value[field]*100));
    }
    updateBoxes();
  }

  // Com zoom ou giro, as molduras não coincidem com a imagem: as posições mudam pelos controles.
  function framed() {
    const fx = clip?.effects;
    return !fx || (fx.zoom ?? 100) === 100 && !fx.rotate && !fx.flipX && !fx.flipY;
  }

  function updateBoxes() {
    const layout = clip?.layout;
    for (const box of dragBoxes) {
      const key = box.dataset.layer;
      const selected = key === activeLayer.value;
      box.setAttribute('aria-pressed',String(selected));
      box.disabled = Boolean(clip?.exported);
      if (!layout || pickingFace || clip.faceTrack || itemKind() !== 'clip' || !framed() ||
          draftPreviewMode.value !== 'clip' || model.clipFormat(clip,project.horizontal) === 'horizontal') { box.hidden = true; continue; }
      if (videoLayers.includes(key)) {
        const layer = layout[key];
        box.hidden = sourceMode ? !selected : !layer.visible;
        const {x,y,w,h} = layer[sourceMode ? 'source' : 'box'];
        Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%',transform:''});
      } else {
        box.hidden = sourceMode || key !== activeLayer.value || !layout.title.text;
        Object.assign(box.style,{left:layout.title.x*100+'%',top:layout.title.y*100+'%',transform:'translateX(-50%)'});
      }
    }
  }

  function draw() {
    if (!clip || stage.hidden) return;
    const [w,h] = frameDimensions(draftVideo);
    const raw = (sourceMode || pickingFace) && Boolean(w && h);
    const horizontal = model.clipFormat(clip,project.horizontal) === 'horizontal';
    const aspect = raw ? w/h : horizontal ? 16/9 : 9/16;
    const width = horizontal || raw ? 640 : 360;
    const height = Math.max(1,Math.round(width/aspect));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    area.style.aspectRatio = String(aspect);
    area.style.width = Math.floor(Math.max(1,Math.min(stage.clientWidth-24,(stage.clientHeight-24)*aspect))) + 'px';
    stage.classList.toggle('is-source',raw);
    stage.classList.toggle('is-picking-face',pickingFace);
    const layoutEditing = !horizontal && Boolean(clip.layout) && Boolean(drag);
    const at = draftTime();
    const output = draftOutput(clip,at), live = draftVideo.readyState >= 2 ? draftVideo : null;
    const mixed = !raw && draftPreviewMode.value === 'clip' && window.cortesTransitionView?.frame(live,clip,output/(clip.effects?.speed || 1));
    paint(canvas,mixed || live,project,clip,raw,at,layoutEditing,output);
    const overlay = clip.effects?.overlays[selectedOverlay];
    overlayHandle.hidden = raw || !['text','media'].includes(itemKind()) ||
      !canEditEffects() || !overlay || at < overlay.start || at > overlay.end;
    if (!overlayHandle.hidden) {
      const nodes = motion.isMoving(overlay,'overlay') && motion.nodes(overlay,'overlay',overlay.end-overlay.start);
      const [x,y] = nodes ? [nodes.x.f(at-overlay.start)*100,nodes.y.f(at-overlay.start)*100] : effects.position(overlay,at);
      overlayHandle.style.left = x+'%';
      overlayHandle.style.top = y+'%';
    }
  }

  function drawNextFrame() {
    nextFrame = null;
    draw();
    if (!stage.hidden && !draftVideo.paused && draftVideo.requestVideoFrameCallback) {
      nextFrame = draftVideo.requestVideoFrameCallback(drawNextFrame);
    }
  }

  function updateTimeline() {
    if (!clip) return;
    outputFormat.disabled = Boolean(clip.exported || draftSubmitting);
    const at = draftTime(), speed = clip.effects?.speed || 1;
    const whole = draftPreviewMode.value === 'full';
    const length = whole ? draftMediaBounds(clip).end-draftMediaBounds(clip).start : draftLength(clip);
    const elapsed = whole ? at-draftMediaBounds(clip).start : draftOutput(clip,at)/speed;
    const locked = Boolean(clip.exported || draftSubmitting || followTask || pickingFace);
    $('#draft-split').disabled = locked;
    $('#draft-duplicate').disabled = locked;
    const fixedOrder=locked || project.clips.some(c=>c.exported);
    $('#delete-cut').disabled=fixedOrder || project.clips.length===1;
    $('#move-before').disabled=fixedOrder || project.clips[0]===clip;
    $('#move-after').disabled=fixedOrder || project.clips.at(-1)===clip;
    const adjacent = project.clips[project.clips.indexOf(clip)+1];
    $('#draft-join-next').disabled = locked || !adjacent || adjacent.exported;
    for (const form of locks('fx')) form.disabled = locked;
    applyPreviewAudio(at);
    $('#clip-preview-clock').textContent = fmt(Math.max(0,Math.min(length,elapsed))) + ' / ' + fmt(length);
    $('#clip-toggle-play').textContent = draftVideo.paused ? 'Reproduzir' : 'Pausar';
    $('#clip-toggle-play').classList.toggle('is-playing',!draftVideo.paused);
    $('#clip-toggle-audio').textContent = draftVideo.muted ? 'Ativar som' : 'Silenciar';
    $('#clip-toggle-audio').setAttribute('aria-pressed',String(draftVideo.muted));
  }

  function updateMode() {
    const vertical = project && model.clipFormat(clip,project.horizontal) === 'vertical';
    const compose = Boolean(project && draftPreviewMode.value === 'clip' && (vertical || effects.hasVisual(clip?.effects)));
    outputFormat.value = clip?.square ? 'square' : vertical ? 'vertical' : 'horizontal';
    stage.hidden = !compose;
    $('#editor-horizontal-hint').hidden = !project || vertical;
    draftVideo.classList.toggle('editor-video-source',compose);
    draftVideo.controls = !compose && draftPreviewMode.value === 'full';
    draftVideo.tabIndex = draftVideo.controls ? 0 : -1;
    if (!compose) pickingFace = false;
    if (!compose) sourceMode = false;
    showLayerControls();
    updateTimeline();
    if (nextFrame !== null && nextFrame !== undefined) draftVideo.cancelVideoFrameCallback(nextFrame);
    drawNextFrame();
  }

  function load(current,item) {
    project = current;
    clip = item;
    pickingFace = false;
    if(current.faceDetector==='YuNet')followSpeaker.textContent='Seguir quem fala';
    followStatus.textContent = item.faceTrack ? 'Acompanhamento ativo neste corte.' :
      current.faceDetector==='YuNet'?'Use “Seguir quem fala” para combinar áudio e movimento dos lábios ou marque um rosto na prévia.':current.faceTracking ? '' : 'Disponível com o TalkNet em Configurações → Avançado.';
    sourceMode = false;
    drag = null;
    if (item.layout) item.layout = model.normalize(item.layout);
    if (item.effects) item.effects = effects.normalize(item.effects,item);
    selectedOverlay = 0;
    overlayStatus.textContent = '';
    loadEffectFields();
    preset.value = item.layout ? 'custom' : 'original';
    status.textContent = current.webcamDetection ? '' : 'Disponível com o TalkNet instalado. A área também pode ser marcada à mão.';
    detect.disabled = looking || !current.webcamDetection || item.exported;
    const reason = $('#clip-editor-reason');
    reason.hidden = !item.reason && !Number.isFinite(item.score);
    $('#clip-reason-text').textContent = item.reason || '';
    const evidence = $('#clip-evidence');
    evidence.hidden = !item.evidence?.text;
    evidence.textContent = item.evidence ? '“'+item.evidence.text+'” · '+formatBound(item.evidence.start) : '';
    $('#clip-publish-title').value = item.title || '';
    $('#clip-publish-title').disabled = Boolean(item.exported);
    const scores = [];
    if (Number.isFinite(item.aiScore ?? item.score)) scores.push('Nota da análise: ' + (item.aiScore ?? item.score) + '/100');
    if (Number.isFinite(item.heatmapScore)) scores.push('Mais reproduzidos: ' + item.heatmapScore + '/100');
    if (item.contextAdjusted) scores.push('Limites ajustados para completar a fala');
    if (item.estimate) scores.push(item.estimate);
    $('#clip-reason-scores').textContent = scores.join(' · ');
    updateMode();
  }

  outputFormat.onchange = () => {
    if (!clip || clip.exported || draftSubmitting) return;
    // O quadrado guarda a composição que já estava em uso e só muda a moldura.
    const square = outputFormat.value === 'square';
    if (!square) clip.format = outputFormat.value;
    if (square !== Boolean(clip.square)) clip.square = square;
    window.studio5?.refresh();
    window.trackStudio?.refresh();
    queueEditorSave();
    draftPreviewMode.value = 'clip';
    draftPreviewMode.onchange();
    renderDraftCuts();
    refreshDraftCaptions();
  };

  // O elemento de vídeo só vai até 100%; acima disso, um ganho na saída de som.
  let sound;
  function setVolume(volume) {
    if (volume > 1 && !sound && window.AudioContext) {
      const context = new AudioContext(), gain = context.createGain();
      context.createMediaElementSource(draftVideo).connect(gain).connect(context.destination);
      sound = {context,gain};
    }
    if (sound) {
      sound.gain.gain.value = Math.max(1,volume);
      if (sound.context.state === 'suspended') sound.context.resume().catch(() => {});
    }
    const level = Math.min(1,volume);
    if (Math.abs(draftVideo.volume-level) > .005) draftVideo.volume = level;
  }

  function applyPreviewAudio(time) {
    const fx = draftPreviewMode.value === 'clip' && clip.effects;
    const speed = fx?.speed || 1;
    const part = fx || draftPreviewMode.value === 'clip' ? draftRhythm() : null, still = Boolean(part?.freeze || part?.reverse);
    const key = project.id+':'+clip.id+':'+draftPreviewMode.value+':'+(fx?.volume ?? 100)+':'+Boolean(fx?.mute)+still;
    const rate = part?.reverse ? .0625 : Math.max(.0625,Math.min(16,speed*(part ? cortesTime.rateOf(part) : 1)));
    if (Math.abs(draftVideo.playbackRate-rate) > .0005) draftVideo.playbackRate = rate;
    if (previewAudioKey !== key || fx?.audioIn || fx?.audioOut || fx?.keys?.volume) {
      previewAudioKey = key;
      const duration = draftLength(clip), elapsed = draftOutput(clip,time)/speed;
      const from = effects.fadeLength(fx?.audioIn || 0,duration), to = effects.fadeLength(fx?.audioOut || 0,duration);
      const gain = effects.audioGain(Math.min(from ? elapsed/from : 1,to ? (duration-elapsed)/to : 1),fx?.audioCurve);
      setVolume(fx?.mute || still ? 0 : (fx?.keys?.volume ? motion.valueAt(fx,'volume',time) : fx?.volume ?? 100)/100*gain);
    }
  }

  function loadEffectFields() {
    const fx = effects.normalize(clip.effects,clip);
    for (const input of fxInputs) {
      const prop = input.dataset.effect, value = fx.keys?.[prop] ? Math.round(motion.valueAt(fx,prop,draftTime())) : fx[prop];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      const output = input.closest('label').querySelector('output');
      if (output) output.textContent = value;
    }
    loadOverlayFields();
  }

  function loadOverlayFields() {
    const layers = clip.effects?.overlays || [];
    selectedOverlay = Math.max(0,Math.min(selectedOverlay,layers.length-1));
    const layer = layers[selectedOverlay];
    $('#clip-overlay-up').disabled = selectedOverlay >= layers.length-1;
    $('#clip-overlay-down').disabled = selectedOverlay === 0;
    if (!layer) return;
    $('#clip-overlay-color-row').hidden = layer.kind === 'image';
    $('#clip-overlay-chroma').hidden = $('#clip-overlay-file-row').hidden = layer.kind !== 'image';
    $('#clip-overlay-suggested-title').hidden = layer.kind !== 'text' || !clip.title;
    $('#clip-overlay-end-position').hidden = !layer.animate;
    for (const input of overlayInputs) {
      const prop = input.dataset.overlay, value = layer.keys?.[prop] ? Math.round(motion.valueAt(layer,prop,draftTime()-layer.start)*10)/10 : layer[prop];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value ?? '';
    }
  }

  function editedEffects(refreshFields = false) {
    previewAudioKey = null;
    if (refreshFields) loadEffectFields();
    updateMode();
    refreshThumbnail();
    renderDraftDuration(clip);
  }

  function canEditEffects() { return Boolean(clip && !clip.exported && !draftSubmitting && !pickingFace && !followTask); }

  function addOverlay(kind,asset,style = 'plain') {
    if (!canEditEffects() || !readDraftBounds()) return;
    const fx = effects.normalize(clip.effects,clip);
    if (fx.overlays.length >= 12) {
      overlayStatus.textContent = 'Este corte já tem 12 elementos.';
      return;
    }
    const scheme = effects.titleStyles[style];
    const {end} = clip, length = scheme.maxSeconds || 5;
    const start = Math.round(Math.max(clip.start,Math.min(draftTime(),end-Math.min(length,end-clip.start)))*1000)/1000;
    fx.overlays.push({kind,asset,style,start,end:Math.min(end,start+length),
      text:kind === 'text' ? (style === 'lower' ? 'Nome' : 'Edite seu título') : '',
      x:scheme.x,y:scheme.y,toX:scheme.x,toY:scheme.y,animate:false,
      size:kind === 'text' ? scheme.size : 25,color:scheme.color,opacity:100});
    selectedOverlay = fx.overlays.length-1;
    clip.effects = fx;
    overlayStatus.textContent = '';
    if (draftPreviewMode.value !== 'clip') {
      draftPreviewMode.value = 'clip';
      draftPreviewMode.onchange();
    }
    editedEffects(true);
    window.cortesScreen?.select('overlay',[String(selectedOverlay)]);
    if (kind === 'text') {
      const field = $('[data-overlay="text"]');
      field.focus();
      field.select();
    }
  }

  for (const input of fxInputs) {
    const key = input.dataset.effect;
    const change = () => {
      if (!canEditEffects() || (input.type === 'number' && !input.checkValidity())) return;
      const value = input.type === 'checkbox' ? input.checked :
        ['look','eq','resolution','fps','fadeColor','transition','audioCurve'].includes(key) ? input.value : Number(input.value);
      if (clip.effects?.keys?.[key]) window.cortesMotionView.put(clip.effects,'clip',key,value,draftTime());
      else clip.effects = effects.normalize({...clip.effects,[key]:value},clip);
      const output = input.closest('label').querySelector('output');
      if (output) output.textContent = value;
      editedEffects();
    };
    input.addEventListener(input.type === 'range' ? 'input' : 'change',change);
  }

  $('#clip-effects-copy').onclick = () => {
    if (!canEditEffects() || !readDraftBounds()) return;
    const settings = effects.normalize(clip.effects,clip);
    // Os pontos de zoom e volume marcam instantes deste corte; não servem para os outros.
    delete settings.keys;
    for (const item of project.clips) {
      if (item === clip || item.exported || !item.selected) continue;
      // A luz foi medida neste corte; nos outros ela fica neutra.
      item.effects = {...settings,enhanceLight:0,...(item.effects?.keys ? {keys:item.effects.keys} : {}),overlays:item.effects?.overlays || []};
    }
    $('#draft-message').textContent = 'Efeitos e áudio aplicados aos cortes marcados.';
    renderDraftCuts();
  };
  $('#clip-effects-reset').onclick = () => {
    if (!canEditEffects()) return;
    clip.effects = effects.normalize({overlays:clip.effects?.overlays},clip);
    editedEffects(true);
  };

  const at = () => draftTime();
  overlayHandle.onpointerdown = event => {
    if (event.button !== 0 || !canEditEffects()) return;
    const overlay = clip.effects?.overlays[selectedOverlay];
    if (!overlay) return;
    draftVideo.pause();
    const {width,height} = area.getBoundingClientRect();
    overlayDrag = {overlay,clip,startX:event.clientX,startY:event.clientY,width,height,original:{...overlay,x:motion.valueAt(overlay,'x',at()-overlay.start),y:motion.valueAt(overlay,'y',at()-overlay.start)}};
    overlayHandle.setPointerCapture(event.pointerId);
  };
  overlayHandle.onpointermove = event => {
    if (!overlayDrag || overlayDrag.clip !== clip) return;
    const {overlay,original,startX,startY,width,height} = overlayDrag;
    const dx = (event.clientX-startX)/width*100, dy = (event.clientY-startY)/height*100;
    const clamp = value => Math.round(Math.max(0,Math.min(100,value)));
    window.cortesMotionView.put(overlay,'overlay','x',clamp(original.x+dx),at()-overlay.start);
    window.cortesMotionView.put(overlay,'overlay','y',clamp(original.y+dy),at()-overlay.start);
    if (overlay.animate) {
      overlay.toX = clamp(original.toX+dx);
      overlay.toY = clamp(original.toY+dy);
    }
    draw();
  };
  overlayHandle.onlostpointercapture = () => {
    if (overlayDrag?.clip === clip) editedEffects(true);
    overlayDrag = null;
  };
  for (const button of document.querySelectorAll('[data-add-text]')) button.onclick = () => addOverlay('text',undefined,button.dataset.addText);
  $('#clip-add-box').onclick = () => addOverlay('box');
  const loadImage = replace => async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || !canEditEffects() || overlayLoading) return;
    if (!replace && clip.effects?.overlays.length >= 12) {
      overlayStatus.textContent = 'Este corte já tem 12 elementos.';
      return;
    }
    const current = {project,clip,layer:replace && clip.effects?.overlays[selectedOverlay]};
    overlayLoading = current;
    overlayStatus.textContent = 'Preparando imagem…';
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const scale = Math.min(1,900/Math.max(bitmap.width,bitmap.height));
      const image = document.createElement('canvas');
      image.width = Math.max(1,Math.round(bitmap.width*scale));
      image.height = Math.max(1,Math.round(bitmap.height*scale));
      image.getContext('2d').drawImage(bitmap,0,0,image.width,image.height);
      const data = image.toDataURL('image/webp',.88);
      if (!data.startsWith('data:image/webp;base64,')) throw new Error('A imagem não pôde ser convertida.');
      const {asset} = await api('/api/review/overlay-image',{id:current.project.id,data:data.split(',')[1]});
      if (clip !== current.clip || project !== current.project) return;
      if (!replace) addOverlay('image',asset);
      else if (clip.effects.overlays.includes(current.layer)) {
        current.layer.asset = asset;
        editedEffects(true);
        queueEditorSave();
        overlayStatus.textContent = '';
      }
    } catch (error) {
      if (clip === current.clip) overlayStatus.textContent = error.message || 'Não consegui importar a imagem.';
    } finally {
      bitmap?.close();
      overlayLoading = null;
    }
  };
  $('#clip-add-image').onchange = loadImage(false);
  $('#clip-overlay-file').onchange = loadImage(true);

  for (const input of overlayInputs) {
    const key = input.dataset.overlay;
    input.addEventListener(key === 'text' ? 'input' : 'change',() => {
      const layer = clip?.effects?.overlays[selectedOverlay];
      if (!layer || !canEditEffects() || !input.checkValidity()) return;
      if (input.type === 'number') {
        const value = input.valueAsNumber;
        if (!Number.isFinite(value) || (key === 'end' && value <= layer.start) ||
            (key === 'start' && value >= layer.end) || (['start','end'].includes(key) && value > project.duration)) {
          input.value = layer[key];
          return;
        }
        if (key === 'start') window.cortesActions.trimStart(layer,value);
        else if (layer.keys?.[key]) window.cortesMotionView.put(layer,'overlay',key,value,at()-layer.start);
        else layer[key] = value;
      } else layer[key] = input.type === 'checkbox' ? input.checked : input.value;
      if (key === 'style') {
        const preset = effects.titleStyles[layer.style];
        Object.assign(layer,{color:preset.color,size:preset.size});
      }
      if (key === 'animate' && layer.animate) Object.assign(layer,{toX:layer.x,toY:layer.y});
      editedEffects(key === 'style' || key === 'animate');
    });
  }

  $('#clip-overlay-suggested-title').onclick = () => {
    if (!canEditEffects()) return;
    const layer = clip.effects?.overlays[selectedOverlay];
    if (layer?.kind !== 'text') return;
    layer.text = clip.title.slice(0,120);
    editedEffects(true);
  };

  for (const key of ['start','end']) {
    $('#clip-overlay-mark-'+key).onclick = () => {
      if (!canEditEffects() || !readDraftBounds()) return;
      const layer = clip.effects?.overlays[selectedOverlay];
      if (!layer) return;
      const time = Math.round(draftTime()*1000)/1000;
      if (time < clip.start || time > clip.end || (key === 'start' ? layer.end-time < .05 : time-layer.start < .05)) {
        overlayStatus.textContent = 'Posicione o cursor dentro do corte e respeite a ordem de início e fim.';
        return;
      }
      if (key === 'start') window.cortesActions.trimStart(layer,time); else layer[key] = time;
      overlayStatus.textContent = '';
      editedEffects(true);
    };
  }

  function moveOverlay(offset) {
    if (!canEditEffects() || !clip.effects) return;
    const layers = clip.effects.overlays;
    const to = selectedOverlay+offset;
    if (!layers[to]) return;
    [layers[selectedOverlay],layers[to]] = [layers[to],layers[selectedOverlay]];
    selectedOverlay = to;
    editedEffects(true);
    window.cortesScreen?.select('overlay',[String(to)]);
  }
  $('#clip-overlay-up').onclick = () => moveOverlay(1);
  $('#clip-overlay-down').onclick = () => moveOverlay(-1);

  $('#clip-publish-title').onchange = event => {
    if (!clip || clip.exported || draftSubmitting) return;
    const value = event.target.value.trim().replace(/\s+/g,' ');
    if (!value) { event.target.value = clip.title || ''; return; }
    clip.title = value;
    clip.titleEdited = true;
    renderDraftCuts();
  };

  function otherVerticalCuts() {
    return project?.clips.filter(item => item !== clip && !item.exported &&
      model.clipFormat(item,project.horizontal) === 'vertical') || [];
  }

  function active(key) {
    if (key !== activeLayer.value) sourceMode = false;
    activeLayer.value = key;
    showLayerControls();
    draw();
    updateDraftCaptionPreview();
  }

  function changed(refreshGallery = false) {
    clip.layout = model.normalize(clip.layout);
    preset.value = clip.layout ? 'custom' : 'original';
    showLayerControls();
    draw();
    updateDraftCaptionPreview();
    if (refreshGallery) refreshThumbnail();
  }

  function refreshThumbnail() {
    const thumb = $('#draft-cuts [aria-pressed="true"] canvas');
    if (thumb) thumbnail(thumb,project,clip,true);
  }

  preset.onchange = () => {
    if (!clip || preset.value === 'custom') return;
    const value = preset.value;
    const previous = clip.layout;
    clip.layout = value === 'original' ? null : model.preset(value);
    if (clip.layout && previous) {
      for (const key of videoLayers) clip.layout[key].source = previous[key].source;
      Object.assign(clip.layout,{title:previous.title,captionY:previous.captionY,background:previous.background});
    }
    sourceMode = false;
    activeLayer.value = value === 'split' || value === 'pip' ? 'webcam' : 'gameplay';
    changed(true);
    preset.value = value;
  };

  sourceButton.onclick = () => {
    sourceMode = !sourceMode;
    draftVideo.pause();
    showLayerControls();
    draw();
    updateDraftCaptionPreview();
  };
  activeLayer.onchange = () => {
    sourceMode = false;
    active(activeLayer.value);
  };
  for (const key of videoLayers) $('#clip-show-' + key).onchange = event => {
    clip.layout[key].visible = event.target.checked;
    changed(true);
  };
  $('#clip-copy-layout').onclick = () => {
    if (!clip?.layout || clip.exported || draftSubmitting) return;
    const others = otherVerticalCuts();
    for (const item of others) {
      const title = item.layout?.title || model.preset('gameplay').title;
      item.layout = {...structuredClone(clip.layout),title};
    }
    renderDraftCuts();
    $('#draft-message').textContent = 'Enquadramento aplicado a ' + others.length +
      (others.length === 1 ? ' outro corte.' : ' outros cortes.');
  };
  titleField.oninput = () => {
    clip.layout.title.text = titleField.value;
    changed(true);
  };
  $('#clip-background').onchange = event => {
    clip.layout.background = event.target.value;
    changed(true);
  };

  function setPosition(key,x,y) {
    Object.assign(currentLayer(),{x,y});
  }

  for (const [field,input] of Object.entries(controls)) input.oninput = () => {
    const value = Number(input.value)/100;
    const layer = activeLayer.value;
    const dimensions = currentLayer();
    dimensions[field] = value;
    if (field === 'w') dimensions.x = Math.min(dimensions.x,1-value);
    if (field === 'h') dimensions.y = Math.min(dimensions.y,1-value);
    changed(true);
  };

  for (const box of dragBoxes) {
    box.onpointerdown = event => {
      if (!clip?.layout || clip.exported || event.button !== 0) return;
      const key = box.dataset.layer;
      active(key);
      const {width,height} = area.getBoundingClientRect();
      const rectangle = currentLayer();
      const resizing = event.target.closest('.clip-size-handle');
      drag = {key,width,height,rectangle:{...rectangle},resizing,startX:event.clientX,startY:event.clientY};
      box.setPointerCapture(event.pointerId);
    };
    box.onpointermove = event => {
      if (!drag || drag.key !== box.dataset.layer || !box.hasPointerCapture(event.pointerId)) return;
      const dx = (event.clientX-drag.startX)/drag.width, dy = (event.clientY-drag.startY)/drag.height;
      const {x,y,w,h} = drag.rectangle;
      if (drag.resizing) Object.assign(currentLayer(),{w:Math.min(1-x,w+dx),h:Math.min(1-y,h+dy)});
      else setPosition(drag.key,(x ?? 0)+dx,y+dy);
      changed();
    };
    box.onlostpointercapture = () => {
      if (drag?.key !== box.dataset.layer) return;
      drag = null;
      refreshThumbnail();
    };
    box.onkeydown = event => {
      const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (!clip?.layout || clip.exported || (!dx && !dy)) return;
      event.preventDefault();
      const key = box.dataset.layer;
      active(key);
      const value = currentLayer();
      const step = event.shiftKey ? .05 : .01;
      setPosition(key,(value.x ?? 0)+dx*step,value.y+dy*step);
      changed(true);
    };
  }

  function prepareFollowing() {
    if (!clip || clip.exported || followTask || !readDraftBounds()) return false;
    sourceMode = false;
    draftVideo.pause();
    return true;
  }

  followSelected.onclick = () => {
    if (!prepareFollowing()) return;
    pickingFace = true;
    draftPreviewMode.value = 'clip';
    draftPreviewMode.onchange();
    followStatus.textContent = 'Pause num quadro com o rosto visível e clique nele na prévia.';
  };

  followSpeaker.onclick = () => {
    if (!prepareFollowing()) return;
    matchFace(null);
  };

  canvas.addEventListener('click',event => {
    if (!pickingFace || draftVideo.readyState < 2) return;
    const rect = canvas.getBoundingClientRect();
    const frameTime = Math.max(clip.start,Math.min(clip.end-.001,draftTime()));
    matchFace({x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height,time:frameTime});
  });

  async function matchFace(anchor) {
    const current = clip;
    const id = project.id;
    followTask = {id};
    pickingFace = false;
    followStatus.textContent = 'Analisando rostos no trecho…';
    draftPreviewMode.value = 'clip';
    draftPreviewMode.onchange();
    try {
      const {track} = await api('/api/projects/follow-face',{id,clipId:current.id,format:'vertical',
        from:current.start,to:current.end,anchor});
      if (clip !== current || followTask.cancelled) return;
      clip.faceTrack = track;
      followStatus.textContent = anchor ? 'Acompanhando o rosto marcado.' : 'Acompanhando quem está falando.';
    } catch(error) {
      if (clip === current) followStatus.textContent = error.message;
    } finally {
      followTask = null;
      updateMode();
      updateDraftCaptionPreview();
      refreshThumbnail();
    }
  }

  followStop.onclick = async () => {
    if (followTask) {
      followTask.cancelled = true;
      try { await api('/api/projects/cancel-follow-face',{id:followTask.id}); }
      catch(error) { followStatus.textContent = error.message; }
      return;
    }
    if (!pickingFace) clip.faceTrack = null;
    pickingFace = false;
    followStatus.textContent = clip.faceTrack ? 'Acompanhamento ativo neste corte.' : '';
    updateMode();
    updateDraftCaptionPreview();
    refreshThumbnail();
  };

  detect.onclick = async () => {
    if (looking || !readDraftBounds()) return;
    const current = clip;
    looking = detect.disabled = true;
    status.textContent = 'Procurando uma webcam nos cantos deste trecho…';
    try {
      const {source} = await api('/api/projects/detect-webcam',{id:project.id,clipId:current.id,format:model.clipFormat(current,project.horizontal),from:current.start,to:current.end});
      if (current !== clip) return;
      if (!source) { status.textContent = 'Nenhum rosto estável em um canto. Marque a área manualmente.'; return; }
      clip.layout ??= model.preset('split');
      clip.layout.webcam.visible = true;
      clip.layout.webcam.source = model.rectangle(source);
      sourceMode = false;
      activeLayer.value = 'webcam';
      changed(true);
      status.textContent = 'Área sugerida. Confira a webcam na prévia e ajuste se precisar.';
    } catch (error) { if (current === clip) status.textContent = error.message; }
    finally {
      looking = false;
      detect.disabled = !project.webcamDetection || clip.exported;
    }
  };

  $('#clip-toggle-play').onclick = () => {
    if (!clip || !readDraftBounds()) return;
    if (!draftVideo.paused) { draftVideo.pause(); return; }
    if (draftOutput(clip) >= draftLength(clip)*(clip.effects?.speed || 1)-.025) resetDraftRange();
    draftVideo.play().catch(error => { $('#draft-message').textContent = error.message; });
  };
  $('#clip-toggle-audio').onclick = () => { draftVideo.muted = !draftVideo.muted; };
  captionSwitch.onchange = updateDraftCaptionPreview;

  for (const event of ['loadeddata','seeked','pause','volumechange','timeupdate']) {
    draftVideo.addEventListener(event,() => {
      updateTimeline();
      if (draftVideo.paused || !draftVideo.requestVideoFrameCallback) draw();
    });
  }
  draftVideo.addEventListener('play',() => {
    if (nextFrame != null) draftVideo.cancelVideoFrameCallback(nextFrame);
    drawNextFrame();
  });
  window.addEventListener('cortes:page-change',event => {
    if (event.detail.page !== 'review') draftVideo.pause();
  });

  new ResizeObserver(draw).observe(stage);

  // Só o visual do texto escolhido, para os modelos.
  const lookKeys = ['style','color','size','x','y','opacity','rotate','anim'];
  function useTextLook(data) {
    const layer = clip?.effects?.overlays?.[selectedOverlay];
    if (!canEditEffects() || layer?.kind !== 'text') return;
    window.cortesStore.edit('Modelo',() => {
      const next = {...layer};
      delete next.keys;
      for (const key of lookKeys) if (data[key] === undefined) delete next[key]; else next[key] = data[key];
      clip.effects.overlays[selectedOverlay] = next;
    });
    editedEffects(true);
    window.cortesScreen?.refresh();
  }
  window.cortesEditor = {textLook() {
      const layer = clip?.effects?.overlays?.[selectedOverlay];
      return layer && Object.fromEntries(lookKeys.filter(key => layer[key] !== undefined).map(key => [key,layer[key]]));
    },useTextLook,load,updateMode,updateTimeline,thumbnail,repaint:draw,reloadFields() { if (clip) { previewAudioKey = null; loadEffectFields(); draw(); } },updateBoxes,
    pickOverlay(index) { if (clip) { selectedOverlay = index; loadOverlayFields(); draw(); } },
    resetGallery:() => thumbnailObserver.disconnect(),
    updateCount(current) {
      const selected = current.clips.filter(item => item.selected && !item.exported).length;
      $('#editor-cut-count').textContent = selected+' de '+current.clips.length;
    },
    previewCaption(text,cue,time) {
      const pink = clip?.captionStyle === 'pink';
      const horizontal = project && model.clipFormat(clip,project.horizontal) === 'horizontal';
      const y = clip?.layout?.captionY;
      const pinkY = y === .9 || y == null ? (horizontal ? .80 : .39) : y;
      const inCanvas = !stage.hidden;
      for (const [element,visible,bottom] of [
        [caption,inCanvas && !sourceMode && !pickingFace,model.captionBottom(project && model.clipFormat(clip,project.horizontal) === 'horizontal',clip?.faceTrack ? undefined : clip?.layout?.captionY)],
        [nativeCaption,!inCanvas,model.captionBottom(true)]
      ]) {
        element.hidden = !visible || !captionSwitch.checked || !text;
        if (pink && !element.hidden && cue) {
          const words = cue.text.toLocaleUpperCase('pt-BR').split(/\s+/).filter(Boolean);
          const available = (clip?.captionAlternative?.words || []).filter(word => word.start<cue.end && word.end>cue.start);
          const clean = value => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
          const aligned = available.length === words.length &&
            words.every((word,index) => clean(word) === clean(available[index].text));
          const active = Math.min(words.length-1,aligned
            ? Math.max(0,available.findLastIndex(word=>word.start<=time))
            : Math.floor(words.length*(time-cue.start)/(cue.end-cue.start)));
          const first = Math.floor(active/4)*4;
          const line = words.slice(first,first+4);
          const key = JSON.stringify([line,active-first]);
          if (element.dataset.karaoke !== key) {
            const highlight = document.createElement('span');
            highlight.className = 'caption-pink-active';
            highlight.textContent = line[active-first];
            element.replaceChildren(line.slice(0,active-first).join(' ')+' ',highlight,' '+line.slice(active-first+1).join(' '));
            element.dataset.karaoke = key;
          }
        } else {
          delete element.dataset.karaoke;
          element.textContent = element.hidden ? '' : text;
        }
        element.dataset.style = clip?.captionStyle || 'clean';
        element.style.setProperty('--caption-bottom',(pink ? 1-pinkY : bottom)*100 + '%');
        // Mesmo tamanho e mesmo lugar do vídeo pronto.
        const height = element.parentElement.clientHeight, style = model.captionStyles[clip?.captionStyle] || model.captionStyles.clean;
        element.style.fontSize = height*(pink ? (horizontal ? 68/1080 : 58/1920) : style.size/288)/1.12+'px';
        const place = clip?.captionPos && model.captionPlace(clip.captionPos);
        element.classList.toggle('is-placed',!!place);
        element.style.left = place ? place.x*100+'%' : '';
        element.style.maxWidth = place ? place.width*90+'%' : '';
        if (place && !element.hidden) {
          const half = Math.min(.5,element.offsetHeight/2/height);
          element.style.top = Math.max(half,Math.min(1-half,place.y))*100+'%';
        } else element.style.top = '';
      }
    }
  };
})();
