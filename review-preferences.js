const discardReasons = Object.freeze({
  context:'Faltou contexto',
  repeat:'Assunto repetido',
  hook:'Gancho fraco',
  quality:'Problema no áudio ou na imagem',
  mismatch:'Fora do estilo do canal',
  length:'Duração inadequada'
});

function profileName(value) {
  return (typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,60) : '') || 'Geral';
}

function profileKey(value) {
  return profileName(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
}

module.exports = {discardReasons,profileName,profileKey};
