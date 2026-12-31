'use strict';
// Cartões de Meus cortes: contagem, capa tirada do vídeo e aviso de vídeo que saiu do lugar.
const fs = require('node:fs');
const path = require('node:path');

function projectCards({read,thumbnails,isFile,frame,duration}) {
  const known = new Map(), making = new Map();
  let queue = Promise.resolve();

  function facts(id,updatedAt) {
    const old = known.get(id);
    if (old?.updatedAt === updatedAt) return old;
    const record = read(id);
    const done = record.completed || [], names = new Set(done.map(clip => clip.proposalId));
    const list = record.proposals || [];
    const clip = list.find(item => !item.discarded) || list[0];
    const fact = {updatedAt,video:record.video,local:record.input?.localVideo,folder:path.join(record.archive || '','cortes'),
      cuts:list.filter(item => !item.discarded || names.has(item.id)).length || record.result?.clips?.length || 0,exported:done.length || record.result?.clips?.length || 0,
      at:clip ? Math.max(0,Math.min(clip.start+1,(clip.start+clip.end)/2)) : 5,
      parts:list.filter(item => item.sourceVideo).map(item => ({file:item.sourceVideo,at:Math.max(0,item.start+1-(item.sourceOffset || 0))})),
      files:done.map(item => item.name).filter(Boolean)};
    if (known.size > 200) known.delete(known.keys().next().value);
    known.set(id,fact);
    return fact;
  }
  function source(fact) {
    for (const file of [fact.video,fact.local]) if (file && isFile(file)) return {file,at:fact.at};
    return fact.parts.find(part => isFile(part.file)) || null;
  }
  function picture(fact) {
    const media = source(fact);
    if (media) return media;
    const file = fact.files.map(name => path.join(fact.folder,name)).find(isFile);
    return file ? {file,at:1} : null;
  }
  function describe(project) {
    try {
      const fact = facts(project.id,project.updatedAt), missing = !source(fact);
      // Projeto por link que ainda não baixou o vídeo só precisa continuar.
      const lost = missing && Boolean(fact.local || fact.cuts);
      return {...project,cuts:fact.cuts,exported:fact.exported,missing:lost,cover:Boolean(picture(fact))};
    } catch { return project; }
  }
  async function cover(id) {
    const record = read(id);
    if (!record) return null;
    const media = picture(facts(id,record.updatedAt));
    if (!media) return null;
    const file = path.join(thumbnails,id,'capa.jpg');
    try {
      const [image,video] = await Promise.all([fs.promises.readFile(file),fs.promises.stat(media.file)]);
      const made = await fs.promises.readFile(file+'.txt','utf8');
      if (image.length && made === [media.file,video.size,media.at].join('|')) return image;
    } catch {}
    if (!making.has(id)) {
      const work = queue.then(async () => {
        const image = await frame(media.file,media.at) || await frame(media.file,0);
        if (!image) return null;
        const {size} = await fs.promises.stat(media.file);
        await fs.promises.mkdir(path.dirname(file),{recursive:true});
        await fs.promises.writeFile(file,image);
        await fs.promises.writeFile(file+'.txt',[media.file,size,media.at].join('|'));
        return image;
      }).catch(() => null).finally(() => making.delete(id));
      queue = work;
      making.set(id,work);
    }
    return making.get(id);
  }
  // Aponta o projeto para o lugar novo do mesmo vídeo.
  async function locate(record,file) {
    if (!file || !isFile(file)) throw new Error('Escolha o vídeo deste projeto.');
    const length = await duration(file);
    if (record.sourceDuration > 0 && !(Math.abs(length-record.sourceDuration) <= 2)) throw new Error('Este não parece ser o mesmo vídeo. A duração é diferente.');
    record.video = file;
    // Arquivo escolhido pela pessoa nunca vai para a Lixeira.
    record.input = {...record.input,localVideo:file,trashOriginal:false};
    known.delete(record.id);
    return record;
  }
  return {describe,cover,locate,folder:id => facts(id,read(id).updatedAt).folder};
}

// A pessoa exporta um corte e continua escolhendo. Só vira projeto pronto quando não sobra nada marcado.
function pending(record) {
  const done = new Set(record.completed.map(clip => clip.proposalId));
  return record.proposals.filter(clip => !done.has(clip.id) && !clip.discarded);
}
const toExport = record => pending(record).filter(clip => clip.selected && (record.exportOnly === undefined || record.exportOnly === clip.id));
function keepChoosing(record) {
  delete record.staying;
  delete record.exportOnly;
  delete record.result;
  delete record.pausedPhase;
  delete record.reviewNotice;
  record.exportRequested = false;
  record.screened = true;
  record.input = {...record.input,reviewBeforeExport:true};
}
module.exports = {projectCards,toExport,pending,keepChoosing};
