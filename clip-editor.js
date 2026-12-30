/* The preview and the FFmpeg renderer use the same normalized source and output rectangles. */
(() => {
  const model = window.cortesComposition;
  const effects = window.cortesEffects;
  const stage = $('#clip-stage');
  const area = $('#clip-canvas-area');
  const canvas = $('#clip-canvas');
  const track = $('#clip-playhead');
  const previewSeek = $('#draft-preview-seek');
  const previewElapsed = $('#draft-preview-elapsed');
  const zoom = $('#timeline-zoom');
  const trimRail = $('#timeline-trim-rail');
  const trimSelection = $('#timeline-selection');
  const handles = {start:$('#timeline-start'),end:$('#timeline-end')};
  let trimDrag, rulerWindow;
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
  const tracks = [...document.querySelectorAll('[data-track]')];
  const tabs = [...document.querySelectorAll('[data-editor-tab]')];
  const panels = [...document.querySelectorAll('[data-editor-panel]')];
  const ruler = $('#clip-ruler-labels');
  const lanes = Object.fromEntries([...document.querySelectorAll('[data-lane]')].map(lane => [lane.dataset.lane,lane]));
  const fxForms = ['#clip-effects-form','#clip-audio-form','#clip-overlay-form'].map(id => $(id));
  function addChoice(anchor,key,label,options) {
    const field = document.createElement('label');
    const select = document.createElement('select');
    select.dataset.effect = key;
    for (const [value,text] of Object.entries(options)) select.add(new Option(text,value));
    field.append(label,select);
    anchor.after(field);
  }
  addChoice($('[data-effect="fadeColor"]').closest('label'),'transition','Transição de entrada e saída',{
    fade:'Dissolver',wipeX:'Varredura horizontal',wipeY:'Varredura vertical'
  });
  addChoice($('[data-effect="audioIn"]').closest('.editor-fx-grid'),'audioCurve','Curva de entrada e saída',{
    tri:'Linear',qsin:'Senoidal',qua:'Quadrática'
  });
  const fxInputs = [...document.querySelectorAll('[data-effect]')];
  const overlayInputs = [...document.querySelectorAll('[data-overlay]')];
  const overlayList = $('#clip-overlay-list');
  const overlayStatus = $('#clip-overlay-status');
  const overlayHandle = $('#clip-overlay-handle');
  let overlayDrag;
  const overlayImages = new Map();
  const keyedImages = new WeakMap();
  const waveformCanvas = $('#clip-audio-wave');
  const waveformButton = $('#timeline-wave-toggle');
  let timelineDrag, waveform;
  let selectedOverlay = 0, overlayLoading, overlaySignature, previewAudioKey, editorTab = 'layout';
  let displayedCues, captionBounds;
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

  function showTab(key,focus = false) {
    for (const tab of tabs) {
      const current = tab.dataset.editorTab === key;
      tab.setAttribute('aria-selected',String(current));
      tab.tabIndex = current ? 0 : -1;
      if (current && focus) tab.focus();
    }
    for (const panel of panels) panel.hidden = panel.dataset.editorPanel !== key;
    editorTab = key;
    if (key === 'captions') draftCaptionPanel.open = true;
    updateBoxes();
    draw();
  }

  for (const [index,tab] of tabs.entries()) {
    tab.onclick = () => showTab(tab.dataset.editorTab);
    tab.onkeydown = event => {
      const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (!offset) return;
      event.preventDefault();
      showTab(tabs[(tabs.length+index+offset)%tabs.length].dataset.editorTab,true);
    };
  }
  $('#editor-show-trim').onclick = () => showTab('timing',true);

  function frameDimensions(frame) {
    return [frame.videoWidth || frame.naturalWidth,frame.videoHeight || frame.naturalHeight];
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
      if (time < layer.start || time > layer.end || !layer.opacity) continue;
      const [x,y] = effects.position(layer,time);
      ctx.save();
      ctx.translate(x*width/100,y*height/100);
      ctx.globalAlpha = layer.opacity/100;
      ctx.fillStyle = layer.color;
      if (layer.kind === 'text' && layer.text) {
        const style = effects.titleStyles[layer.style];
        const motion = effects.titleAnimation(layer.end-layer.start,style);
        const progress = motion ? Math.min(1,(time-layer.start)/motion) : 1;
        const size = Math.min(width,height)*layer.size/100*(style.animation === 'pop' ? .72+.28*progress : 1);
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
        const w = width*layer.size/100;
        ctx.fillRect(-w/2,-w/4,w,w/2);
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
          const w = width*layer.size/100, h = w*image.naturalHeight/image.naturalWidth;
          ctx.drawImage(imageWithChroma(image,layer.chroma),-w/2,-h/2,w,h);
        }
      }
      ctx.restore();
    }
  }

  function paint(target,frame,current,item,raw = false,time = item.start+1,layoutEditing = false) {
    const horizontal = model.clipFormat(item,current.horizontal) === 'horizontal';
    const faceTrack = horizontal ? null : item.faceTrack;
    const layout = horizontal || faceTrack ? null : item.layout;
    const ctx = target.getContext('2d');
    const {width,height} = target;
    ctx.fillStyle = model.backgrounds[layout?.background || 'black'];
    ctx.fillRect(0,0,width,height);
    const fx = item.effects ? effects.normalize(item.effects,item) : null;
    const transform = fx && !raw && !layoutEditing;
    ctx.save();
    if (transform) {
      const color = effects.color(fx);
      const odd = fx.rotate === 90 || fx.rotate === 270;
      const scale = fx.zoom/100*(odd ? Math.min(width/height,height/width) : 1);
      ctx.translate(width/2-width*(fx.zoom/100-1)*fx.panX/200,height/2-height*(fx.zoom/100-1)*fx.panY/200);
      ctx.scale(scale,scale);
      ctx.rotate(fx.rotate*Math.PI/180);
      ctx.scale(fx.flipX ? -1 : 1,fx.flipY ? -1 : 1);
      ctx.translate(-width/2,-height/2);
      const tint = fx.look === 'warm' ? ' sepia(26%)' : fx.look === 'cool' ? ' sepia(13%) hue-rotate(164deg)' : '';
      ctx.filter = 'brightness('+(1+color.brightness)+') contrast('+color.contrast+') saturate('+color.saturation+')'+tint;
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
    if (!raw && layout?.title.text) {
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
      const duration = (item.end-item.start)/fx.speed;
      const elapsed = (time-item.start)/fx.speed;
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
        else if (target.isConnected) paint(target,frame,current,item,raw,time,layoutEditing);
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
    if (key === 'captions') return {y:clip.layout?.captionY ?? .9};
    return clip.layout?.[key][sourceMode ? 'source' : 'box'];
  }

  function showLayerControls() {
    const layout = clip?.layout;
    $('#clip-layer-controls').hidden = !layout;
    $('#clip-composition').disabled = Boolean(clip?.exported || clip?.faceTrack || pickingFace || followTask);
    const follows = Boolean(clip?.faceTrack);
    followSelected.disabled = followSpeaker.disabled = Boolean(!project?.faceTracking || clip?.exported || followTask);
    followStop.hidden = !pickingFace && !follows && !followTask;
    followStop.disabled = Boolean(clip?.exported);
    followStop.textContent = pickingFace || followTask ? 'Cancelar acompanhamento' : 'Parar acompanhamento';
    $('#clip-copy-layout').disabled = !layout || !otherVerticalCuts().length;
    if (!layout) { updateBoxes(); updateTracks(); return; }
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
    $('#clip-x-label').hidden = layer === 'captions';
    const value = currentLayer();
    controls.y.min = layer === 'captions' ? '18' : '0';
    for (const [field,input] of Object.entries(controls)) {
      if (!Number.isFinite(value?.[field])) continue;
      if (field === 'x') input.max = String(videoLayer ? 100-value.w*100 : 100);
      if (field === 'y') input.max = String(videoLayer ? 100-value.h*100 : layer === 'captions' ? 99 : 95);
      input.value = String(Math.round(value[field]*100));
    }
    updateBoxes();
    updateTracks();
  }

  function updateBoxes() {
    const layout = clip?.layout;
    for (const box of dragBoxes) {
      const key = box.dataset.layer;
      const selected = key === activeLayer.value;
      box.setAttribute('aria-pressed',String(selected));
      box.disabled = Boolean(clip?.exported);
      if (!layout || pickingFace || clip.faceTrack || editorTab !== 'layout' ||
          draftReview.dataset.mode !== 'edit' || model.clipFormat(clip,project.horizontal) === 'horizontal') { box.hidden = true; continue; }
      if (videoLayers.includes(key)) {
        const layer = layout[key];
        box.hidden = sourceMode ? !selected : !layer.visible;
        const {x,y,w,h} = layer[sourceMode ? 'source' : 'box'];
        Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%',transform:''});
      } else if (key === 'title') {
        box.hidden = sourceMode || key !== activeLayer.value || !layout.title.text;
        Object.assign(box.style,{left:layout.title.x*100+'%',top:layout.title.y*100+'%',transform:'translateX(-50%)'});
      } else {
        box.hidden = sourceMode || key !== activeLayer.value;
        Object.assign(box.style,{left:'50%',top:layout.captionY*100+'%',transform:'translate(-50%, -50%)'});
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
    const layoutEditing = !horizontal && Boolean(clip.layout) && editorTab === 'layout' && draftReview.dataset.mode === 'edit';
    const at = draftTime();
    paint(canvas,draftVideo.readyState >= 2 ? draftVideo : null,project,clip,raw,at,layoutEditing);
    const overlay = clip.effects?.overlays[selectedOverlay];
    overlayHandle.hidden = raw || editorTab !== 'overlay' || draftReview.dataset.mode !== 'edit' ||
      !canEditEffects() || !overlay || at < overlay.start || at > overlay.end;
    if (!overlayHandle.hidden) {
      const [x,y] = effects.position(overlay,at);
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

  function addSegment(lane,start,end,label = '') {
    if (end <= start) return;
    const segment = document.createElement('span');
    segment.style.left = start*100 + '%';
    segment.style.width = (end-start)*100 + '%';
    segment.textContent = label;
    if (label) segment.title = label;
    lane.append(segment);
  }

  function updateTracks() {
    if (!clip) return;
    const layout = clip.layout;
    const labels = {
      gameplay:clip.title || 'Vídeo',webcam:layout?.webcam.visible ? 'Webcam' : '',
      title:layout?.title.text || ''
    };
    for (const row of tracks) {
      const key = row.dataset.track;
      row.setAttribute('aria-pressed',String(key === activeLayer.value));
      const lane = lanes[key];
      if (['captions','overlay','audio'].includes(key)) continue;
      const visible = key === 'gameplay' ? layout?.gameplay.visible !== false : Boolean(labels[key]);
      if (lane.dataset.label !== labels[key] || lane.dataset.visible !== String(visible)) {
        lane.dataset.label = labels[key];
        lane.dataset.visible = String(visible);
        lane.replaceChildren();
        if (visible) addSegment(lane,0,1,labels[key]);
      }
    }
    const {start,end} = timelineWindow();
    const span = end-start;
    for (const [key,visible] of [['gameplay',layout?.gameplay.visible !== false],['webcam',layout?.webcam.visible],['title',Boolean(layout?.title.text)]]) {
      if (!visible) continue;
      const item = lanes[key].firstElementChild;
      if (item) {
        item.style.left = (clip.start-start)/span*100 + '%';
        item.style.width = (clip.end-clip.start)/span*100 + '%';
      }
    }
    const bounds = start + ':' + end + ':' + clip.id;
    const layers = clip.effects?.overlays || [];
    const signature = bounds+':'+clip.start+':'+clip.end+JSON.stringify(layers.map(({kind,text,start,end}) => [kind,text,start,end]));
    if (signature !== overlaySignature && !timelineDrag) {
      overlaySignature = signature;
      lanes.overlay.replaceChildren();
      const {rows,count} = effects.timelineRows(layers,clip);
      lanes.overlay.parentElement.style.height = 25*Math.min(count,4)+'px';
      for (const [index,layer] of layers.entries()) {
        const left = Math.max(start,clip.start,layer.start), right = Math.min(end,clip.end,layer.end);
        if (right <= left) continue;
        const block = document.createElement('button');
        block.type = 'button';
        block.className = 'clip-layer-timing';
        block.dataset.overlayIndex = index;
        block.style.top = (rows[index]*25+2)+'px';
        block.setAttribute('aria-label',(layer.text || overlayName(layer))+' de '+left.toFixed(2)+' a '+right.toFixed(2)+' segundos');
        block.textContent = layer.text || overlayName(layer);
        block.title = 'Arraste para mover. Arraste as pontas para ajustar a duração. Use as setas para mover, Ctrl + seta para o início e Alt + seta para o fim.';
        block.style.left = (left-start)/span*100 + '%';
        block.style.width = (right-left)/span*100 + '%';
        for (const edge of ['start','end']) {
          const handle = document.createElement('i');
          handle.dataset.timingEdge = edge;
          handle.setAttribute('aria-hidden','true');
          block.append(handle);
        }
        lanes.overlay.append(block);
      }
    }
    for (const block of lanes.overlay.children) {
      block.setAttribute('aria-pressed',String(Number(block.dataset.overlayIndex)===selectedOverlay));
      block.disabled = !canEditEffects();
    }
    updateWaveform(start,end);
    if (displayedCues !== previewCues || captionBounds !== bounds) {
      displayedCues = previewCues;
      captionBounds = bounds;
      lanes.captions.replaceChildren();
      for (const cue of previewCues) {
        const begin = Math.max(0,(cue.start-start)/span);
        const finish = Math.min(1,(cue.end-start)/span);
        addSegment(lanes.captions,begin,finish);
      }
    }
  }

  function updateWaveform(start,end) {
    const visible = waveform?.clip === clip;
    waveformCanvas.hidden = !visible;
    waveformButton.setAttribute('aria-pressed',String(visible));
    if (!visible) return;
    waveformCanvas.style.left = (waveform.from-start)/(end-start)*100+'%';
    waveformCanvas.style.width = (waveform.to-waveform.from)/(end-start)*100+'%';
  }

  waveformButton.onclick = async () => {
    if (!clip || waveformButton.disabled) return;
    if (waveform?.clip === clip) {
      waveform = null;
      updateTracks();
      return;
    }
    const current = {clip,project};
    const from = clip.start, to = Math.min(clip.end,from+90);
    waveformButton.disabled = true;
    waveformButton.setAttribute('aria-busy','true');
    try {
      const {peaks} = await api('/api/projects/waveform',{id:project.id,clipId:clip.id,from,to});
      if (clip !== current.clip || project !== current.project) return;
      const ctx = waveformCanvas.getContext('2d');
      const {width,height} = waveformCanvas;
      ctx.clearRect(0,0,width,height);
      ctx.fillStyle = '#49bba8';
      const step = width/Math.max(1,peaks.length);
      for (const [index,peak] of peaks.entries()) {
        const size = Math.max(1,Math.min(height,peak*height));
        ctx.fillRect(index*step,(height-size)/2,Math.max(1,step-1),size);
      }
      waveform = {clip,from,to};
      updateTracks();
    } catch (error) {
      if (clip === current.clip) $('#draft-message').textContent = error.message;
    } finally {
      waveformButton.disabled = false;
      waveformButton.removeAttribute('aria-busy');
    }
  };

  function selectTimelineLayer(block) {
    selectedOverlay = Number(block.dataset.overlayIndex);
    loadOverlayFields();
    showTab('overlay');
    updateTracks();
  }

  lanes.overlay.addEventListener('pointerdown',event => {
    const block = event.target.closest('[data-overlay-index]');
    if (!block || event.button !== 0 || !canEditEffects()) return;
    const layer = clip.effects.overlays[Number(block.dataset.overlayIndex)];
    const {start,end} = timelineWindow();
    const width = lanes.overlay.getBoundingClientRect().width;
    if (!width) return;
    timelineDrag = {clip,layer,block,edge:event.target.dataset.timingEdge,start,end,
      ratio:(end-start)/width,x:event.clientX,position:null};
    selectTimelineLayer(block);
    draftVideo.pause();
    block.setPointerCapture(event.pointerId);
  });

  lanes.overlay.addEventListener('pointermove',event => {
    const drag = timelineDrag;
    if (!drag || clip !== drag.clip || !drag.block.hasPointerCapture(event.pointerId)) return;
    const delta = (event.clientX-drag.x)*drag.ratio;
    drag.position = Math.abs(delta) >= .015 ? effects.layerTime(drag.layer,delta,drag.edge,clip) : null;
    const position = drag.position || drag.layer;
    const span = drag.end-drag.start;
    const from = Math.max(drag.start,clip.start,position.start);
    const to = Math.min(drag.end,clip.end,position.end);
    drag.block.title = from.toFixed(2)+' s – '+to.toFixed(2)+' s';
    drag.block.style.left = (from-drag.start)/span*100+'%';
    drag.block.style.width = (to-from)/span*100+'%';
  });

  lanes.overlay.addEventListener('pointercancel',() => { timelineDrag = null; overlaySignature = null; updateTracks(); });
  lanes.overlay.addEventListener('lostpointercapture',() => {
    const drag = timelineDrag;
    timelineDrag = null;
    if (drag?.clip !== clip || !drag.position) return;
    Object.assign(drag.layer,drag.position);
    overlaySignature = null;
    editedEffects(true);
    seekAt(Math.max(clip.start,drag.layer.start));
  });

  lanes.overlay.addEventListener('keydown',event => {
    const block = event.target.closest('[data-overlay-index]');
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!block || !canEditEffects() || !direction) return;
    event.preventDefault();
    selectTimelineLayer(block);
    const layer = clip.effects.overlays[selectedOverlay];
    const updated = effects.layerTime(layer,direction*(event.shiftKey ? 1 : .25),event.ctrlKey ? 'start' : event.altKey ? 'end' : '',clip);
    if (!updated) return;
    Object.assign(layer,updated);
    editedEffects(true);
    lanes.overlay.querySelector('[data-overlay-index="'+selectedOverlay+'"]')?.focus();
  });
  lanes.overlay.addEventListener('click',event => {
    const block = event.target.closest('[data-overlay-index]');
    if (!block || !canEditEffects()) return;
    selectTimelineLayer(block);
    seekAt(Math.max(clip.start,clip.effects.overlays[selectedOverlay].start));
  });

  function timelineWindow() {
    if (trimDrag) return trimDrag.window;
    const media = draftMediaBounds(clip);
    if (zoom.value === 'full') return media;
    const margin = zoom.value === 'clip' ? 0 : zoom.value === 'minute' ? 60 : 15;
    return {start:Math.max(media.start,clip.start-margin),end:Math.min(media.end,clip.end+margin)};
  }

  function seekAt(time) {
    if (!clip || !draftVideo.readyState) return;
    draftVideo.pause();
    resetDraftRange();
    seekDraftTime(time);
    updateTimeline();
  }

  function updateTimeline() {
    if (!clip) return;
    outputFormat.disabled = Boolean(clip.exported || draftSubmitting);
    const {start,end} = timelineWindow();
    const span = end-start;
    const bounds = trimDrag?.bounds || clip;
    const at = draftTime();
    const speed = clip.effects?.speed || 1;
    const length = draftLength(clip)*speed;
    const elapsed = Math.max(0,Math.min(length,draftOutput(clip,at)));
    previewSeek.max = String(length);
    previewSeek.value = String(elapsed);
    previewElapsed.textContent = fmt(elapsed/speed) + ' / ' + fmt(length/speed);
    previewSeek.setAttribute('aria-valuetext',previewElapsed.textContent);
    const position = Math.max(start,Math.min(end,at));
    const x = time => (time-start)/span*100;
    track.min = String(start);
    track.max = String(end);
    track.value = String(position);
    $('#clip-tracks').style.setProperty('--progress',x(position) + '%');
    trimSelection.style.left = x(bounds.start) + '%';
    trimSelection.style.width = (x(bounds.end)-x(bounds.start)) + '%';
    for (const [key,handle] of Object.entries(handles)) {
      handle.style.left = x(bounds[key]) + '%';
      handle.disabled = Boolean(clip.exported || draftSubmitting);
      handle.setAttribute('aria-valuemin',String(key === 'start' ? draftMediaBounds(clip).start : bounds.start+1));
      handle.setAttribute('aria-valuemax',String(key === 'end' ? draftMediaBounds(clip).end : bounds.end-1));
      handle.setAttribute('aria-valuenow',String(bounds[key]));
      handle.setAttribute('aria-valuetext',formatBound(bounds[key]));
      handle.firstElementChild.textContent = formatBound(bounds[key]);
    }
    const locked = Boolean(clip.exported || draftSubmitting || followTask || pickingFace);
    const inside = at-bounds.start >= 1 && bounds.end-at >= 1;
    $('#draft-split').disabled = locked || !inside;
    $('#draft-mark-in').disabled = locked || Math.abs(at-bounds.start) < .01 || bounds.end-at < 1;
    $('#draft-mark-out').disabled = locked || Math.abs(at-bounds.end) < .01 || at-bounds.start < 1;
    $('#draft-duplicate').disabled = locked;
    const fixedOrder=locked || project.clips.some(c=>c.exported);
    $('#delete-cut').disabled=fixedOrder || project.clips.length===1;
    $('#move-before').disabled=fixedOrder || project.clips[0]===clip;
    $('#move-after').disabled=fixedOrder || project.clips.at(-1)===clip;
    const adjacent = project.clips[project.clips.indexOf(clip)+1];
    $('#draft-join-next').disabled = locked || !adjacent || adjacent.exported || Math.abs(adjacent.start-clip.end) > .001;
    for (const form of fxForms) form.disabled = locked;
    applyPreviewAudio(at);
    const signature = start + ':' + end;
    if (rulerWindow !== signature) {
      rulerWindow = signature;
      ruler.replaceChildren(...Array.from({length:5},(_,i) => {
        const tick = document.createElement('span');
        tick.textContent = formatBound(Math.round((start+span*i/4)*10)/10);
        return tick;
      }));
      updateTracks();
    }
    $('#clip-preview-clock').textContent = formatBound(at) + ' no original · ' + formatBound(bounds.end-bounds.start) + ' de corte';
    $('#clip-toggle-play').textContent = draftVideo.paused ? 'Reproduzir' : 'Pausar';
    $('#clip-toggle-audio').textContent = draftVideo.muted ? 'Ativar som' : 'Silenciar';
    $('#clip-toggle-audio').setAttribute('aria-pressed',String(draftVideo.muted));
  }

  function updateMode() {
    const vertical = project && model.clipFormat(clip,project.horizontal) === 'vertical';
    const compose = Boolean(project && draftPreviewMode.value === 'clip' && (vertical || effects.hasVisual(clip?.effects)));
    const quick = draftReview.dataset.mode === 'quick';
    outputFormat.value = vertical ? 'vertical' : 'horizontal';
    stage.hidden = !compose;
    $('#clip-timeline').hidden = !project;
    $('#clip-transport').hidden = !compose && !quick;
    $('#editor-horizontal-hint').hidden = !project || vertical;
    $('#clip-inspector').hidden = !vertical;
    draftVideo.classList.toggle('editor-video-source',compose);
    draftVideo.controls = !compose && !quick;
    draftVideo.tabIndex = draftVideo.controls ? 0 : -1;
    if (!compose || quick) pickingFace = false;
    if (!compose) sourceMode = false;
    showLayerControls();
    updateTimeline();
    if (nextFrame !== null && nextFrame !== undefined) draftVideo.cancelVideoFrameCallback(nextFrame);
    drawNextFrame();
  }

  function load(current,item) {
    if (project?.id !== current.id) {
      zoom.value = 'context';
      showTab('layout');
    }
    trimDrag = null;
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
    timelineDrag = null;
    waveform = null;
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
    $('#clip-reason-scores').textContent = scores.join(' · ');
    updateMode();
  }

  outputFormat.onchange = () => {
    if (!clip || clip.exported || draftSubmitting) return;
    clip.format = outputFormat.value;
    draftPreviewMode.value = 'clip';
    draftPreviewMode.onchange();
    renderDraftCuts();
    refreshDraftCaptions();
  };

  function applyPreviewAudio(time) {
    const fx = draftPreviewMode.value === 'clip' && clip.effects;
    const speed = fx?.speed || 1;
    const key = project.id+':'+clip.id+':'+draftPreviewMode.value+':'+(fx?.volume ?? 100)+':'+Boolean(fx?.mute);
    if (draftVideo.playbackRate !== speed) draftVideo.playbackRate = speed;
    if (previewAudioKey !== key || fx?.audioIn || fx?.audioOut) {
      previewAudioKey = key;
      const duration = draftLength(clip), elapsed = draftOutput(clip,time)/speed;
      const from = effects.fadeLength(fx?.audioIn || 0,duration), to = effects.fadeLength(fx?.audioOut || 0,duration);
      const gain = effects.audioGain(Math.min(from ? elapsed/from : 1,to ? (duration-elapsed)/to : 1),fx?.audioCurve);
      const volume = fx?.mute ? 0 : Math.min(1,(fx?.volume ?? 100)/100)*gain;
      if (Math.abs(draftVideo.volume-volume) > .005) draftVideo.volume = volume;
    }
  }

  function loadEffectFields() {
    const fx = effects.normalize(clip.effects,clip);
    for (const input of fxInputs) {
      const value = fx[input.dataset.effect];
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
      const output = input.closest('label').querySelector('output');
      if (output) output.textContent = value;
    }
    loadOverlayFields();
  }

  function overlayName(layer) {
    if (layer.kind === 'image') return 'Imagem';
    if (layer.kind === 'box') return 'Retângulo';
    return effects.titleStyles[layer.style].label;
  }

  function loadOverlayFields() {
    const layers = clip.effects?.overlays || [];
    selectedOverlay = Math.max(0,Math.min(selectedOverlay,layers.length-1));
    overlayList.replaceChildren(...layers.map((layer,index) => {
      const option = document.createElement('option');
      option.value = index;
      option.textContent = overlayName(layer)+(layer.text ? ' · '+layer.text : '');
      return option;
    }));
    overlayList.value = selectedOverlay;
    $('#clip-overlay-list-row').hidden = $('#clip-overlay-fields').hidden = !layers.length;
    const layer = layers[selectedOverlay];
    $('#clip-overlay-up').disabled = selectedOverlay >= layers.length-1;
    $('#clip-overlay-down').disabled = selectedOverlay === 0;
    if (!layer) return;
    $('#clip-overlay-color-row').hidden = layer.kind === 'image';
    $('#clip-overlay-chroma').hidden = layer.kind !== 'image';
    $('#clip-overlay-text-row').hidden = $('#clip-overlay-style-row').hidden = layer.kind !== 'text';
    $('#clip-overlay-suggested-title').hidden = layer.kind !== 'text' || !clip.title;
    $('#clip-overlay-end-position').hidden = !layer.animate;
    for (const input of overlayInputs) {
      const value = layer[input.dataset.overlay];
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

  function addOverlay(kind,asset) {
    if (!canEditEffects() || !readDraftBounds()) return;
    const fx = effects.normalize(clip.effects,clip);
    if (fx.overlays.length >= 12) {
      overlayStatus.textContent = 'Este corte já tem 12 elementos.';
      return;
    }
    const style = kind === 'text' ? $('#clip-title-preset').value : 'plain';
    const scheme = effects.titleStyles[style];
    const {start,end} = clip;
    fx.overlays.push({kind,asset,style,start,end:Math.min(end,start+(scheme.maxSeconds || end-start)),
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
    seekAt(start);
    editedEffects(true);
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
        ['look','resolution','fps','fadeColor','transition','audioCurve'].includes(key) ? input.value : Number(input.value);
      clip.effects = effects.normalize({...clip.effects,[key]:value},clip);
      const output = input.closest('label').querySelector('output');
      if (output) output.textContent = clip.effects[key];
      editedEffects();
    };
    input.addEventListener(input.type === 'range' ? 'input' : 'change',change);
  }

  $('#clip-effects-copy').onclick = () => {
    if (!canEditEffects() || !readDraftBounds()) return;
    const settings = effects.normalize(clip.effects,clip);
    for (const item of project.clips) {
      if (item === clip || item.exported || !item.selected) continue;
      item.effects = {...settings,overlays:item.effects?.overlays || []};
    }
    $('#draft-message').textContent = 'Efeitos e áudio aplicados aos cortes marcados.';
    renderDraftCuts();
  };
  $('#clip-effects-reset').onclick = () => {
    if (!canEditEffects()) return;
    clip.effects = effects.normalize({overlays:clip.effects?.overlays},clip);
    editedEffects(true);
  };

  overlayList.onchange = () => { selectedOverlay = Number(overlayList.value); loadOverlayFields(); draw(); };
  overlayHandle.onpointerdown = event => {
    if (event.button !== 0 || !canEditEffects()) return;
    const overlay = clip.effects?.overlays[selectedOverlay];
    if (!overlay) return;
    draftVideo.pause();
    const {width,height} = area.getBoundingClientRect();
    overlayDrag = {overlay,clip,startX:event.clientX,startY:event.clientY,width,height,original:{...overlay}};
    overlayHandle.setPointerCapture(event.pointerId);
  };
  overlayHandle.onpointermove = event => {
    if (!overlayDrag || overlayDrag.clip !== clip) return;
    const {overlay,original,startX,startY,width,height} = overlayDrag;
    const dx = (event.clientX-startX)/width*100, dy = (event.clientY-startY)/height*100;
    const clamp = value => Math.round(Math.max(0,Math.min(100,value)));
    overlay.x = clamp(original.x+dx);
    overlay.y = clamp(original.y+dy);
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
  $('#clip-add-text').onclick = () => addOverlay('text');
  $('#clip-add-box').onclick = () => addOverlay('box');
  $('#clip-add-image').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || !canEditEffects() || overlayLoading) return;
    if (clip.effects?.overlays.length >= 12) {
      overlayStatus.textContent = 'Este corte já tem 12 elementos.';
      return;
    }
    const current = {project,clip};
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
      if (clip === current.clip && project === current.project) addOverlay('image',asset);
    } catch (error) {
      if (clip === current.clip) overlayStatus.textContent = error.message || 'Não consegui importar a imagem.';
    } finally {
      bitmap?.close();
      overlayLoading = null;
    }
  };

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
        layer[key] = value;
      } else layer[key] = input.type === 'checkbox' ? input.checked : input.value;
      if (key === 'style') {
        const preset = effects.titleStyles[layer.style];
        Object.assign(layer,{color:preset.color,size:preset.size});
      }
      if (key === 'animate' && layer.animate) Object.assign(layer,{toX:layer.x,toY:layer.y});
      if (key === 'text') overlayList.selectedOptions[0].textContent = overlayName(layer)+' · '+layer.text;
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
      layer[key] = time;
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
  }
  $('#clip-overlay-up').onclick = () => moveOverlay(1);
  $('#clip-overlay-down').onclick = () => moveOverlay(-1);
  $('#clip-overlay-delete').onclick = () => {
    if (!canEditEffects() || !clip.effects) return;
    clip.effects.overlays.splice(selectedOverlay,1);
    editedEffects(true);
  };

  $('#clip-publish-title').onchange = event => {
    if (!clip || clip.exported || draftSubmitting) return;
    const value = event.target.value.trim().replace(/\s+/g,' ');
    if (!value) { event.target.value = clip.title || ''; return; }
    clip.title = value;
    clip.titleEdited = true;
    $('#draft-preview-title').textContent = value;
    $('#quick-clip-name').value = value;
    renderDraftCuts();
    updateTracks();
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
  for (const row of tracks) row.onclick = () => {
    const key = row.dataset.track;
    if (!clip) return;
    if (key !== 'overlay' && key !== 'audio') active(key);
    const horizontal = model.clipFormat(clip,project.horizontal) === 'horizontal';
    showTab(['overlay','captions','audio'].includes(key) ? key : horizontal ? 'timing' : 'layout');
  };
  for (const lane of Object.values(lanes)) lane.onclick = event => {
    if (!clip || event.target.closest('[data-overlay-index]')) return;
    const {left,width} = lane.getBoundingClientRect();
    const {start,end} = timelineWindow();
    seekAt(start+(end-start)*Math.max(0,Math.min(1,(event.clientX-left)/width)));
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
    if (key === 'captions') clip.layout.captionY = y;
    else Object.assign(currentLayer(),{x,y});
  }

  for (const [field,input] of Object.entries(controls)) input.oninput = () => {
    const value = Number(input.value)/100;
    const layer = activeLayer.value;
    if (layer === 'captions') clip.layout.captionY = value;
    else {
      const dimensions = currentLayer();
      dimensions[field] = value;
      if (field === 'w') dimensions.x = Math.min(dimensions.x,1-value);
      if (field === 'h') dimensions.y = Math.min(dimensions.y,1-value);
    }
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
  track.oninput = () => seekAt(Number(track.value));
  previewSeek.oninput = () => {
    if (!clip || !draftVideo.readyState) return;
    draftVideo.pause();
    seekDraftOutput(Number(previewSeek.value));
    updateTimeline();
  };
  zoom.onchange = updateTimeline;

  function changedBound(key,time,range) {
    const min = key === 'start' ? range.start : clip.start+1;
    const max = key === 'end' ? range.end : clip.end-1;
    return Math.round(Math.max(min,Math.min(max,time))*1000)/1000;
  }

  trimRail.onpointerdown = event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    const {left,width} = trimRail.getBoundingClientRect();
    const {start,end} = timelineWindow();
    seekAt(start+(end-start)*(event.clientX-left)/width);
  };
  for (const [key,handle] of Object.entries(handles)) {
    handle.onpointerdown = event => {
      if (event.button !== 0 || clip?.exported || draftSubmitting || !readDraftBounds()) return;
      const {width} = trimRail.getBoundingClientRect();
      trimDrag = {key,width,window:timelineWindow(),bounds:{start:clip.start,end:clip.end},
        value:clip[key],x:event.clientX};
      draftVideo.pause();
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = event => {
      if (trimDrag?.key !== key || !handle.hasPointerCapture(event.pointerId)) return;
      const {width,window,value,x,bounds} = trimDrag;
      bounds[key] = changedBound(key,value+(event.clientX-x)/width*(window.end-window.start),window);
      updateTimeline();
    };
    handle.onpointercancel = () => { trimDrag = null; updateTimeline(); };
    handle.onlostpointercapture = () => {
      if (trimDrag?.key !== key) return;
      const {bounds} = trimDrag;
      trimDrag = null;
      setDraftBoundsFromTimeline(bounds.start,bounds.end);
      seekAt(bounds[key]);
    };
    handle.onkeydown = event => {
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!direction || clip?.exported || draftSubmitting || !readDraftBounds()) return;
      event.preventDefault();
      const time = changedBound(key,clip[key]+direction*(event.shiftKey ? 5 : .25),draftMediaBounds(clip));
      setDraftBoundsFromTimeline(key === 'start' ? time : clip.start,key === 'end' ? time : clip.end);
      seekAt(time);
    };
  }
  const markIn = $('#draft-mark-in');
  const markOut = $('#draft-mark-out');
  markIn.onclick = () => setDraftBoundsFromTimeline(draftTime(),clip.end);
  markOut.onclick = () => setDraftBoundsFromTimeline(clip.start,draftTime());
  const shortcuts = {s:$('#draft-split'),i:markIn,o:markOut};
  draftReview.addEventListener('keydown',event => {
    if (draftReview.dataset.mode !== 'edit' || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.closest('input:not([type="range"]),textarea,select,[contenteditable="true"]')) return;
    const button = shortcuts[event.key.toLowerCase()];
    if (button?.disabled === false) {
      event.preventDefault();
      button.click();
    }
  });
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

  window.cortesEditor = {load,updateMode,updateTimeline,thumbnail,resetGallery:() => thumbnailObserver.disconnect(),
    updateCount(current) {
      const selected = current.clips.filter(item => item.selected && !item.exported).length;
      $('#editor-cut-count').textContent = selected + (selected === 1 ? ' selecionado' : ' selecionados');
    },
    previewCaption(text,cue,time) {
      updateTracks();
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
      }
    }
  };
})();
