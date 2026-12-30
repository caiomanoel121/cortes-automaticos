const fs = require('node:fs');
const {isDeepStrictEqual} = require('node:util');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const {discardReasons} = require('./review-preferences');
const {measuredPhases,processingTotals} = require('./performance-plan');

function writeAtomicJson(file,value) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    const descriptor = fs.openSync(temporary,'wx',0o600);
    try {
      fs.writeFileSync(descriptor,JSON.stringify(value),'utf8');
      fs.fsyncSync(descriptor);
    } finally { fs.closeSync(descriptor); }
    fs.renameSync(temporary,file);
  } finally {
    try { fs.rmSync(temporary,{force:true}); } catch {}
  }
}

function projectStore(directory) {
  const summaries = new Map(), originals = new Set();
  const usesNewFields = record => record.proposals?.some(clip => clip.pieces || clip.markers?.length || clip.captionPos);
  const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
  const fileFor = id => path.join(directory, id + '.json');
  const backupFor = id => path.join(directory, id + '.antes-0.8.json');

  function read(id) {
    if (!validId(id)) return null;
    const record = JSON.parse(fs.readFileSync(fileFor(id), 'utf8'));
    if (record.version !== 1 || record.id !== id) throw new Error('Formato de projeto incompatível.');
    return record;
  }

  // As versões anteriores não entendem trechos: guarda o projeto como estava, uma única vez.
  function keepOriginal(id) {
    if (originals.has(id)) return;
    try {
      if (!usesNewFields(JSON.parse(fs.readFileSync(fileFor(id),'utf8')))) fs.copyFileSync(fileFor(id),backupFor(id),fs.constants.COPYFILE_EXCL);
    } catch (error) { if (!['EEXIST','ENOENT'].includes(error.code)) throw error; }
    originals.add(id);
  }

  function save(record) {
    if (!validId(record.id)) throw Error('Identificador de projeto inválido.');
    summaries.delete(record.id);
    if (usesNewFields(record)) keepOriginal(record.id);
    record.updatedAt = Date.now();
    writeAtomicJson(fileFor(record.id),record);
  }

  function remove(id) {
    if (!validId(id)) return false;
    summaries.delete(id);
    fs.rmSync(backupFor(id),{force:true});
    try { fs.unlinkSync(fileFor(id)); }
    catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
    return true;
  }

  function list({metrics = false, page = 1} = {}) {
    const perPage = 30;
    const entries = (fs.existsSync(directory) ? fs.readdirSync(directory) : [])
      .filter(name => name.endsWith('.json') && validId(name.slice(0,-5)))
      .map(name => {
        const stat=fs.statSync(path.join(directory,name),{throwIfNoEntry:false});
        return {id:name.slice(0,-5),time:stat?.mtimeMs||0,stamp:stat && [stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':')};
      })
      .sort((a,b) => b.time-a.time || a.id.localeCompare(b.id));
    const lastPage = Math.max(1,Math.ceil(entries.length / perPage));
    const currentPage = Math.min(Math.max(1,Number.isSafeInteger(page) ? page : 1),lastPage);
    const start = (currentPage - 1) * perPage;
    const projects = entries.slice(start,start + perPage).flatMap(({id,stamp}) => {
      try {
        const cached=summaries.get(id);
        if(stamp && cached?.stamp===stamp) return [structuredClone(metrics?cached.full:cached.basic)];
        const record = read(id);
        const project = {id,title:record.meta?.title || path.basename(record.input.localVideo || '') || 'Projeto por link',
          updatedAt:record.updatedAt,state:record.result ? 'done' : record.pausedPhase ? 'paused' : record.proposals ? 'review' : 'resume'};
        const basic={...project};
        {
          const diagnostics = record.diagnostics || {};
          project.timings = Object.fromEntries(measuredPhases
            .filter(key => Number.isFinite(diagnostics[key]) && diagnostics[key] > 0).map(key => [key,diagnostics[key]]));
          const totals = processingTotals(diagnostics);
          project.toReview = diagnostics.toReviewMs ?? totals.review;
          project.toExport = record.result ? (diagnostics.toExportMs ?? totals.total) : 0;
          project.exported = record.result?.clips?.length ?? record.completed?.length ?? 0;
          if (diagnostics.tokens > 0 && diagnostics.generationNs > 0) {
            project.tokensPerSecond = Math.round(diagnostics.tokens/diagnostics.generationNs*1e9);
          }
        }
        if(summaries.size>=90) summaries.delete(summaries.keys().next().value);
        summaries.set(id,{stamp,full:project,basic});
        return [structuredClone(metrics?project:basic)];
      } catch { return []; }
    });
    return {projects,page:currentPage,hasOlder:currentPage < lastPage};
  }

  return { read, save, remove, list };
}

function prepareSelections(proposals, edits, duration) {
  if (!Array.isArray(edits) || edits.length !== proposals.length) throw new Error('Confira os cortes deste projeto.');
  return proposals.map((proposal,index) => {
    const edit = edits[index];
    if (edit?.id !== proposal.id || typeof edit.selected !== 'boolean' || !Number.isFinite(edit.start) ||
        !Number.isFinite(edit.end) || edit.start < 0 || edit.end - edit.start < 1 || edit.end > duration + 0.001) {
      throw new Error('Cada corte deve ter pelo menos um segundo e ficar dentro do vídeo.');
    }
    if (edit.discardReason && (typeof edit.discardReason !== 'string' || !Object.hasOwn(discardReasons,edit.discardReason))) throw new Error('Escolha um motivo de descarte válido.');
    const discardReason = edit.selected ? undefined : edit.discardReason;
    return {...proposal, discardReason, suggestedStart:proposal.suggestedStart ?? proposal.start,
      suggestedEnd:proposal.suggestedEnd ?? proposal.end, start:edit.start, end:edit.end, selected:edit.selected,
      manualBounds:typeof edit.manualBounds === 'boolean' ? edit.manualBounds :
        proposal.manualBounds || edit.start !== proposal.start || edit.end !== proposal.end};
  });
}

function splitSelection(clip,at,nextId) {
  if (!Number.isFinite(at)) throw new Error('Posicione o cursor dentro do corte.');
  const time = Math.round(at*1000)/1000;
  if (time-clip.start < 1 || clip.end-time < 1) {
    throw new Error('Deixe pelo menos um segundo em cada parte do corte.');
  }
  const title = String(clip.title || 'Corte').slice(0,78);
  return [
    {...clip,end:time,suggestedEnd:time,manualBounds:true,title:title+' · Parte 1'},
    {...clip,id:nextId,start:time,suggestedStart:time,manualBounds:true,title:title+' · Parte 2'}
  ];
}

function joinSelections(first,second) {
  if (!second || Math.abs(first.end-second.start) > .001) {
    throw new Error('Ajuste o fim deste corte para coincidir com o começo do próximo.');
  }
  const properties = ['format','layout','faceTrack','effects','captionStyle','burnCaptions',
    'captionAlternative','captionEdits','captionTimes'];
  if (properties.some(key => !isDeepStrictEqual(first[key] ?? null,second[key] ?? null))) {
    throw new Error('Os dois trechos precisam ter os mesmos efeitos, enquadramento e configurações de legenda.');
  }
  const selected = first.selected || second.selected;
  return {...first,end:second.end,suggestedEnd:second.end,manualBounds:true,selected,
    discardReason:selected ? undefined : first.discardReason,title:first.title?.replace(/ · Parte 1$/,'')};
}

module.exports = {projectStore,prepareSelections,splitSelection,joinSelections,writeAtomicJson};
