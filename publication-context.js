'use strict';

const sceneLabels = ['combat','objective','death','scoreboard','lobby','character_select','movement','browser','talk','other'];

const frameSchema = {
  type:'object',
  properties:{
    frames:{
      type:'array',
      items:{
        type:'object',
        properties:{index:{type:'integer'},label:{type:'string',enum:sceneLabels}},
        required:['index','label'],
        additionalProperties:false
      }
    }
  },
  required:['frames'],
  additionalProperties:false
};

const scenePrompt = 'Classifique o conteúdo VISÍVEL de cada imagem, na ordem. Use índices 0 a 4. '+
  'combat: ataque ou confronto visível. objective: disputa de área do objetivo visível. death: tela de eliminação com contagem de retorno ou aviso de derrota do personagem. '+
  'scoreboard: placar grande ocupa a tela. lobby: menu de espera pré ou pós-partida. character_select: tela de escolha do personagem. '+
  'movement: personagem se movimenta no mapa sem confronto claro. browser: janela do navegador visível. talk: pessoa real aparece falando em câmera; personagem 3D não conta. other: incerto. '+
  'Ignore chat, avisos sobre redes sociais, texto promocional e a legenda sobreposta. Um HUD com pontos não é placar. Tela vermelha sozinha não é eliminação. '+
  'Indique apenas uma classe por imagem em JSON no formato {"frames":[{"index":0,"label":"other"}]}.';

function describeScenes(data,frameTimes) {
  if (!Array.isArray(data?.frames) || data.frames.length !== frameTimes.length) return null;
  const labels = new Set(sceneLabels);
  const indexed = new Map();
  for (const item of data.frames) {
    if (!Number.isInteger(item?.index) || !labels.has(item.label) || indexed.has(item.index)) return null;
    indexed.set(item.index,item.label);
  }
  const first = indexed.has(0) ? 0 : 1;
  const frames = frameTimes.map((at,index) => ({at,label:indexed.get(first+index)}));
  if (frames.some(frame => !frame.label)) return null;

  const sequence = frames.map(frame => frame.label);
  const count = label => sequence.filter(scene => scene === label).length;
  const position = label => sequence.indexOf(label);
  const combatAt = sequence.findIndex(label => label === 'combat' || label === 'objective');
  const deathAt = position('death');
  const scoreboardAt = position('scoreboard');
  const movementLater = index => sequence.slice(index+1).includes('movement');
  let title, description;
  if (combatAt >= 0 && deathAt > combatAt && movementLater(deathAt)) {
    title = 'Combate, eliminação e volta ao jogo';
    description = 'O jogador entra no confronto, aparece na tela de eliminação e volta a se movimentar pelo mapa.';
  } else if (combatAt >= 0 && deathAt > combatAt) {
    title = 'Pressão no combate até a eliminação';
    description = 'O confronto termina com a tela de eliminação do jogador.';
  } else if (combatAt >= 0 && scoreboardAt > combatAt) {
    title = 'Do confronto ao placar da partida';
    description = 'O clipe acompanha a ação no jogo e mostra o placar em seguida.';
  } else if (count('lobby') >= 3) {
    title = 'Entre partidas, no lobby';
    description = 'A transmissão passa pelo lobby enquanto a próxima partida ainda não começou.';
  } else if (position('character_select') >= 0 && movementLater(position('character_select'))) {
    title = 'Da escolha do personagem à partida';
    description = 'O clipe passa pela seleção de personagem e segue para os primeiros movimentos pelo mapa.';
  } else if (count('objective') >= 2) {
    title = 'Confronto na área do objetivo';
    description = 'O jogador se aproxima da área disputada e acompanha a ação ao redor do objetivo.';
  } else if (combatAt >= 0 && count('combat') + count('objective') >= 2) {
    title = movementLater(combatAt) ? 'Confronto e movimentação pelo mapa' : 'Troca de ataques durante a partida';
    description = movementLater(combatAt)
      ? 'O jogador se envolve no combate e muda de posição pelo mapa.'
      : 'A câmera acompanha o jogador e a troca de ataques entre personagens.';
  } else if (count('scoreboard') >= 2) {
    title = 'O placar da partida em tela';
    description = 'O corte mostra o painel com o placar e as informações das equipes.';
  } else if (count('browser') >= 3) {
    title = 'A transmissão na tela do navegador';
    description = 'A tela mostra a transmissão aberta no navegador durante o clipe.';
  } else if (count('movement') >= 3) {
    title = 'Movimentação pelo mapa';
    description = 'A câmera acompanha o personagem se deslocando pelo cenário.';
  } else {
    return null;
  }
  return {title,description,grounding:'visual',frames};
}

module.exports = {frameSchema,scenePrompt,describeScenes};

