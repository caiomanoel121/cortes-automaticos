// O que aparece à direita para cada tipo de item. "main" fica à vista; "more" fica em "Mais ajustes".
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesInspector = api;
})(function () {
  const INSPECTOR = {
    clip:{title:'Corte',main:['format','square','layers','background'],more:['title','copy-layout','find-webcam','bounds']},
    piece:{title:'Vídeo',main:['volume','enhance','speed','pace','transition'],
      more:['follow','motion','look','zoom','rotate','fades','stabilize','detail','cleanup','sound-fades','resolution','copy-effects']},
    caption:{title:'Legenda',main:['caption-text','caption-place','caption-style','caption-burn'],more:['caption-look','caption-words']},
    text:{title:'Texto',main:['overlay-text','overlay-style','overlay-color','overlay-size'],
      more:['motion','overlay-templates','overlay-time','overlay-place','overlay-motion','overlay-order','overlay-opacity']},
    media:{title:'Imagem ou forma',main:['overlay-size','overlay-color','overlay-file'],
      more:['motion','mask','overlay-chroma','overlay-time','overlay-place','overlay-motion','overlay-order','overlay-opacity']},
    track:{title:'Mídia',main:['track-main'],more:['motion','mask','track-more']},
    cut:{title:'Corte na montagem',main:['transition','cut'],more:[]}
  };
  function kindOf(selection,clip) {
    if (selection.kind === 'caption') return 'caption';
    if (!selection.ids.length) return 'clip';
    if (selection.kind !== 'overlay') return selection.kind;
    const layer = clip?.effects?.overlays?.[Number(selection.ids[0])];
    return !layer ? 'clip' : layer.kind === 'text' ? 'text' : 'media';
  }
  return {INSPECTOR,kindOf};
});
