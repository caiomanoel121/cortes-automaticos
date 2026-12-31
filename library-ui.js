(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const make = (tag,props = {},...children) => {
    const node = Object.assign(document.createElement(tag),props);
    node.append(...children);
    return node;
  };
  const art = window.cortesArt;
  const colorOf = id => art.colors[[...String(id)].reduce((sum,letter) => sum*31 + letter.charCodeAt(0) >>> 0,7) % art.colors.length];
  const plural = (count,one,many) => count + ' ' + (count === 1 ? one : many);

  function status({state,cuts = 0,exported = 0,missing}) {
    if (missing) return exported ? plural(exported,'corte exportado','cortes exportados') + '. O vídeo original não está mais nesta pasta.' : 'O vídeo não está mais nesta pasta.';
    if (state === 'paused') return 'Pausado. Continue quando quiser.';
    if (state === 'resume') return 'Parou no meio do caminho.';
    if (exported && exported >= cuts) return plural(exported,'corte exportado','cortes, todos exportados');
    return plural(cuts,'corte pronto','cortes') + (exported ? ', ' + exported + ' já ' + (exported === 1 ? 'exportado' : 'exportados') : cuts === 1 ? '' : ' prontos');
  }
  // Capa partida em duas fatias, como no logo.
  function cover(url,color) {
    const slice = side => {
      const box = make('div',{className:'half ' + side});
      const image = make('img',{alt:'',loading:'lazy',draggable:false});
      image.onerror = () => image.remove();
      if (url) { image.src = url; box.append(image); }
      return box;
    };
    const box = make('div',{className:'cover'},slice('top'),slice('low'));
    box.style.setProperty('--k',color);
    return box;
  }
  const coverUrl = project => project.cover === false ? null : '/api/projects/cover?id=' + encodeURIComponent(project.id) + '&v=' + (project.updatedAt || '');

  let openMenu = null;
  function closeMenu() {
    if (!openMenu) return;
    openMenu.menu.hidden = true;
    openMenu.button.setAttribute('aria-expanded','false');
    openMenu = null;
  }
  document.addEventListener('click',event => { if (openMenu && !openMenu.button.contains(event.target)) closeMenu(); });
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || !openMenu) return;
    const {button} = openMenu;
    closeMenu();
    button.focus();
  });

  async function locate(project) {
    const file = await window.cortesSecure.chooseLocalVideo();
    if (!file) return;
    // O vídeo escolhido aqui não pode virar o vídeo da tela Criar.
    if (usingLocalVideo) setVideoSource(null);
    await api('/api/projects/locate',{id:project.id});
    toast('Vídeo encontrado.');
    await refreshStoredProjects();
  }
  const guard = task => async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await task(); } catch (error) { toast(error.message); } finally { button.disabled = false; }
  };

  function card(project) {
    // Só um projeto terminado abre sem o vídeo original.
    const lost = project.missing && project.state !== 'done';
    const main = make('button',{type:'button',className:'bold-plain card-main',
      textContent:lost ? 'Localizar vídeo' : ['paused','resume'].includes(project.state) ? 'Continuar' : 'Ver cortes',
      onclick:guard(() => lost ? locate(project) : openProject(project))});
    const menu = make('div',{className:'card-menu',hidden:true});
    const option = (text,task) => menu.append(make('button',{type:'button',textContent:text,onclick:guard(task)}));
    if (['review','done'].includes(project.state) && !project.missing) option('Editar',() => openInternalEditor(project.id));
    if (project.missing && !lost) option('Localizar vídeo',() => locate(project));
    if (project.exported) option('Abrir pasta',() => api('/api/projects/open-folder',{id:project.id}));
    option('Apagar',() => removeProject(project));
    const more = make('button',{type:'button',className:'card-more',title:'Mais ações'});
    more.setAttribute('aria-label','Mais ações de ' + project.title);
    more.setAttribute('aria-expanded','false');
    more.innerHTML = '<svg width="22" height="6" aria-hidden="true"><circle cx="3" cy="3" r="2.6" fill="#fff"/><circle cx="11" cy="3" r="2.6" fill="#fff"/><circle cx="19" cy="3" r="2.6" fill="#fff"/></svg>';
    more.onclick = () => {
      const was = openMenu?.button === more;
      closeMenu();
      if (was) return;
      menu.hidden = false;
      more.setAttribute('aria-expanded','true');
      openMenu = {menu,button:more};
      menu.firstChild.focus();
    };
    const article = make('article',{className:'video-card' + (lost ? ' is-lost' : '')},cover(coverUrl(project),colorOf(project.id)),more,menu,
      make('div',{className:'card-text'},make('h2',{textContent:project.title,title:project.title}),make('p',{textContent:status(project)}),main));
    article.style.setProperty('--k',colorOf(project.id));
    return article;
  }

  // Tela do editor: continuar de onde parou ou abrir um vídeo do PC.
  const when = time => {
    const day = 86400000, start = new Date().setHours(0,0,0,0);
    if (time >= start) return 'Editado hoje';
    if (time >= start-day) return 'Editado ontem';
    return 'Editado em ' + new Date(time).toLocaleDateString('pt-BR',{day:'numeric',month:'long'});
  };
  function recents(projects) {
    const list = projects.filter(project => ['review','done'].includes(project.state) && !project.missing).slice(0,6);
    $('#editor-recents').hidden = !list.length;
    $('.editor-home').classList.toggle('is-empty',!list.length);
    $('#editor-recent-list').replaceChildren(...list.map(project => {
      const button = make('button',{type:'button',className:'recent-card',onclick:guard(() => openInternalEditor(project.id))},
        cover(coverUrl(project),colorOf(project.id)),make('span',{className:'recent-text'},make('b',{textContent:project.title}),when(project.updatedAt)));
      button.style.setProperty('--k',colorOf(project.id));
      return button;
    }));
  }

  // Espera: uma frase sobre o que está acontecendo e quanto falta.
  const names = {ai_setup:'Preparando a IA',metadata:'Abrindo o vídeo',download:'Trazendo o vídeo',audio:'Ouvindo as falas',transcribe:'Ouvindo as falas',
    ranking:'Escolhendo os melhores momentos',comparing:'Comparando as escolhas',selected:'Conferindo os cortes',export:'Preparando os cortes','adding-cut':'Procurando outro corte',finalizing:'Terminando'};
  const stageName = phase => names[phase] || 'Preparando';
  function remaining(job) {
    if (!Number.isFinite(job.left)) return job.late ? 'Está demorando mais que o normal neste PC.' : '';
    const minutes = Math.max(1,Math.round(job.left/60000));
    return minutes < 60 ? 'Faltam cerca de ' + minutes + ' min.' : 'Faltam cerca de ' + (minutes/60).toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' h.';
  }
  let shown = null;
  function wait(job) {
    const box = $('#wait-card'), percent = Math.round(job.percent || 0), stopped = job.phase === 'paused', failed = job.phase === 'error';
    if (shown !== job.id) {
      shown = job.id;
      $('#wait-cover').replaceChildren(cover('/api/projects/cover?id=' + encodeURIComponent(job.id),colorOf(job.id)));
    }
    box.dataset.id = job.id;
    box.style.setProperty('--k',colorOf(job.id));
    box.style.setProperty('--done',percent + '%');
    box.classList.toggle('is-failed',failed);
    $('#wait-title').textContent = job.title || 'Seu vídeo';
    $('#wait-percent').textContent = failed ? '' : percent + '%';
    $('#wait-stage').textContent = failed ? '' : stopped ? 'Pausado. Continue quando quiser.' : stageName(job.phase) + (job.part ? ', trecho ' + job.part + ' de ' + job.parts : '') + '…';
    $('#wait-text').textContent = failed ? simpleError(job.message) : stopped ? '' : (remaining(job) + ' Pode minimizar.').trim();
    $('#wait-retry').hidden = !failed;
    $('#wait-retry').onclick = guard(async () => {
      await api('/api/projects/open',{id:job.id});
      startProjectPolling();
    });
  }
  // As mensagens do próprio app já são frases simples. O resto fica no registro.
  function simpleError(message = '') {
    const technical = /[{}<>\\]|\b(?:error|failed|exit|code|undefined|null|ffmpeg|ffprobe|python|yt-dlp|ollama|cuda|vulkan|whisper|http|status|timeout|stack|ENOENT|EPERM|EBUSY|ECONN\w*)\b/i;
    if (/ENOSPC|no space/i.test(message)) return 'Acabou o espaço no disco. Libere espaço e tente de novo.';
    if (/ECONN|ENOTFOUND|network|fetch failed|timed? ?out/i.test(message) && !/aborted due to timeout/i.test(message)) return 'A internet falhou no meio do caminho. Confira a conexão e tente de novo.';
    if (!message || message.length > 220 || technical.test(message)) return 'Algo deu errado neste vídeo. O que já foi feito está guardado.';
    return message;
  }

  window.cortesLibrary = {card,recents,wait,cover,status,remaining,simpleError,stageName,colorOf,guard,make,when};
})();
