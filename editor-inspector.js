// Barra de ferramentas do rodapé: o que aparece para cada tipo de item.
// Cada botão abre um painel (tools), faz uma ação (action) ou abre um menu (menu).
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesInspector = api;
})(function () {
  const panel = (id,label,icon,...tools) => ({id,label,icon,tools});
  const act = (id,label,icon,action,extra) => ({id,label,icon,action,...extra});
  const menu = (id,label,icon,name,extra) => ({id,label,icon,menu:name,...extra});
  const cut = {clipOnly:true}, split = act('split','Dividir','split','split',{edits:true});
  const remove = act('remove','Apagar','trash','delete',{edits:true}), copy = act('copy','Copiar','copy','copy');
  const DOCK = {
    clip:{title:'Corte',items:[
      act('edit','Editar','scissors','pick-piece',cut),split,
      menu('audio','Áudio','music','audio-menu',{edits:true}),menu('text','Texto','text','text-menu',{edits:true,...cut}),
      act('captions','Legendas','caption','pick-caption',cut),menu('overlay','Sobrepor','layers','media-menu',{edits:true}),
      act('speech','Falas','speech','speech'),
      panel('format','Formato','ratio','format','layers','find-webcam','copy-layout'),panel('background','Fundo','drop','background'),
      panel('title','Título','title','title'),panel('bounds','Início e fim','bounds','bounds')]},
    piece:{title:'Vídeo',items:[split,
      panel('speed','Velocidade','speed','speed','pace'),panel('volume','Volume','volume','volume','sound-fades'),
      panel('enhance','Melhorar','magic','enhance','detail','stabilize'),panel('look','Filtros','filter','look'),
      panel('transition','Transição','transition','transition'),panel('motion','Animação','key','motion','fades'),
      panel('frame','Zoom','zoom','zoom','rotate'),panel('follow','Seguir rosto','face','follow'),
      panel('cleanup','Limpeza','broom','cleanup'),panel('quality','Qualidade','ratio','resolution'),
      panel('copy-effects','Usar em outros','copy','copy-effects'),remove]},
    caption:{title:'Legenda',items:[
      panel('caption-text','Editar texto','text','caption-text'),panel('caption-style','Estilo','title','caption-style','caption-look'),
      panel('caption-place','Posição','bounds','caption-place'),panel('caption-words','Palavras','speech','caption-words'),
      panel('caption-burn','No vídeo','caption','caption-burn'),remove]},
    text:{title:'Texto',items:[
      panel('overlay-text','Editar texto','text','overlay-text'),panel('overlay-style','Estilo','title','overlay-style','overlay-color','overlay-size','overlay-opacity'),
      panel('overlay-motion','Animação','key','overlay-motion','motion'),panel('overlay-place','Posição','bounds','overlay-place','overlay-order'),
      panel('overlay-time','Tempo','clock','overlay-time'),panel('overlay-templates','Modelos','magic','overlay-templates'),copy,remove]},
    media:{title:'Imagem ou forma',items:[
      panel('overlay-look','Aparência','drop','overlay-size','overlay-color','overlay-file','overlay-opacity'),
      panel('overlay-motion','Animação','key','overlay-motion','motion'),panel('overlay-place','Posição','bounds','overlay-place','overlay-order'),
      panel('overlay-time','Tempo','clock','overlay-time'),panel('mask','Máscara','mask','mask'),
      panel('overlay-chroma','Fundo verde','face','overlay-chroma'),copy,remove]},
    track:{title:'Mídia',items:[split,panel('track-main','Ajustar','volume','track-main'),panel('track-more','Mais','layers','track-more'),
      panel('motion','Animação','key','motion'),panel('mask','Máscara','mask','mask'),copy,remove]},
    cut:{title:'Corte na montagem',items:[panel('cut','Este corte','scissors','cut'),panel('transition','Transição','transition','transition'),remove]}
  };
  // Desenhos de linha, em uma área de 24 por 24.
  const ICONS = {
    scissors:'M8 8l12 10M8 16L20 6M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    split:'M12 3v18M8 6H4v12h4M16 6h4v12h-4',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
    copy:'M9 9h11v11H9zM5 15H4V4h11v1',music:'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    text:'M5 7V4h14v3M12 4v16M9 20h6',caption:'M3 5h18v14H3zM7 15h4M13 15h4',layers:'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    speech:'M4 4h16v12H10l-5 4v-4H4zM8 9h8M8 12h5',ratio:'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4',
    drop:'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',title:'M4 19L10 5l6 14M6 14h8M17 19h4',bounds:'M5 4v16M19 4v16M8 12h8M8 12l3-3M8 12l3 3M16 12l-3-3M16 12l-3 3',
    speed:'M4 18a9 9 0 1 1 16 0M12 14l4-5',volume:'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
    magic:'M5 19L15 9M17 3v4M15 5h4M20 11v3M18.5 12.5h3M8 4v3M6.5 5.5h3',filter:'M9 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM15 20a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
    transition:'M3 5h7v14H3zM14 5h7v14h-7zM10 12h4',key:'M12 4l7 8-7 8-7-8z',zoom:'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21M10.5 8v5M8 10.5h5',
    face:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',broom:'M4 12h3l2-6 3 12 3-9 2 3h3',clock:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    mask:'M4 4h16v16H4zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',back:'M15 5l-7 7 7 7',check:'M5 12l5 5L20 7'
  };
  function kindOf(selection,clip) {
    if (selection.kind === 'caption') return 'caption';
    if (!selection.ids.length) return 'clip';
    if (selection.kind !== 'overlay') return selection.kind;
    const layer = clip?.effects?.overlays?.[Number(selection.ids[0])];
    return !layer ? 'clip' : layer.kind === 'text' ? 'text' : 'media';
  }
  return {DOCK,ICONS,kindOf};
});
