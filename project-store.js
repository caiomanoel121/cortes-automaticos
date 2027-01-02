const Time = require('./clip-time');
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
  const usesNewFields = record => record.proposals?.some(clip => clip.pieces || clip.markers?.length || clip.captionPos || clip.captionLook || /"(curve|freeze|reverse|mask|blend|keys|anim|ownPauses|transition)":/.test(JSON.stringify(clip)));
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

  // Diz se outro projeto exportou um corte com este nome, na mesma pasta.
  function claims(name,archive,exceptId) {
    const wanted = name.toLowerCase(), folder = path.resolve(archive).toLowerCase();
    return (fs.existsSync(directory) ? fs.readdirSync(directory) : []).some(file => {
      const id = file.slice(0,-5);
      if (!file.endsWith('.json') || !validId(id) || id === exceptId) return false;
      try {
        const text = fs.readFileSync(path.join(directory,file),'utf8');
        if (!text.toLowerCase().includes(JSON.stringify(wanted).slice(1,-1))) return false;
        const record = JSON.parse(text);
        return Boolean(record.archive) && path.resolve(record.archive).toLowerCase() === folder &&
          [...(record.completed || []),...(record.result?.clips || [])].some(clip => [clip.name,clip.captionedName].some(item => item?.toLowerCase() === wanted));
      } catch { return true; } // Sem conseguir ler, não arrisca.
    });
  }

  return { read, save, remove, list, claims };
}

function prepareSelections(proposals, edits, duration) {
  if (!Array.isArray(edits) || edits.length !== proposals.length) throw new Error('Confira os cortes deste projeto.');
  return proposals.map((proposal,index) => {
    const edit = edits[index];
    if (edit?.id !== proposal.id || typeof edit.selected !== 'boolean' || !Number.isFinite(edit.start) ||
        !Number.isFinite(edit.end) || edit.start < 0 || edit.end - edit.start < (Array.isArray(edit.pieces) ? .1-1e-6 : 1) || edit.end > duration + 0.001) {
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

function splitSelection(clip,at,nextId,pieceId) {
  if (!Number.isFinite(at)) throw new Error('Posicione o cursor dentro do corte.');
  const time = Math.round(at*1000)/1000;
  // A abertura do corte também é uma ordem de trechos.
  if (!clip.pieces && pieceId !== undefined && Time.openingRanges(clip)) clip = {...clip,pieces:Time.pieces(clip)};
  if (clip.pieces) {
    const name = String(clip.title || 'Corte').slice(0,78), bare = {...clip,tracks:undefined}, id = randomUUID();
    const {pieces} = Time.split(bare,pieceId,time,id), middle = pieces.findIndex(p => p.id === id);
    return [pieces.slice(0,middle),pieces.slice(middle)].map((list,i) => {
      const {transition,...first} = list[0];
      const part = {...Time.withPieces(bare,[first,...list.slice(1)]),title:name+' · Parte '+(i+1),...(i ? {id:nextId} : {})};
      if (i) delete part.transition;
      return {...part,tracks:clip.tracks,[i ? 'suggestedStart' : 'suggestedEnd']:i ? part.start : part.end};
    });
  }
  if (time-clip.start < 1 || clip.end-time < 1) {
    throw new Error('Deixe pelo menos um segundo em cada parte do corte.');
  }
  const title = String(clip.title || 'Corte').slice(0,78), {transition,...rest} = clip;
  return [
    {...clip,end:time,suggestedEnd:time,manualBounds:true,title:title+' · Parte 1'},
    {...rest,id:nextId,start:time,suggestedStart:time,manualBounds:true,title:title+' · Parte 2'}
  ];
}

function joinSelections(first,second) {
  if (!second) throw new Error('Não há um próximo corte para juntar.');
  const properties = ['format','layout','faceTrack','effects','captionStyle','captionLook','burnCaptions',
    'captionAlternative','captionEdits','captionTimes','captionPos','square'];
  const plain = value => value === false || Array.isArray(value) && !value.length ? null : value ?? null;
  if (properties.some(key => !isDeepStrictEqual(plain(first[key]),plain(second[key])))) {
    throw new Error('Os dois trechos precisam ter os mesmos efeitos, enquadramento e configurações de legenda.');
  }
  const selected = first.selected || second.selected;
  const joined = {...first,end:second.end,suggestedEnd:second.end,manualBounds:true,selected,
    discardReason:selected ? undefined : first.discardReason,title:first.title?.replace(/ · Parte 1$/,'')};
  // Pausas já revisadas em um dos lados não podem ser cortadas de novo.
  if (first.ownPauses || second.ownPauses) joined.ownPauses = true;
  const enter = Time.normalizeTransition(second.transition);
  if (second.markers?.length) joined.markers = [...first.markers || [],...second.markers];
  if (!enter && ![first,second].some(clip => clip.pieces || Time.openingRanges(clip)) && Math.abs(first.end-second.start) <= .001) return joined;
  const pieces = [Time.pieces(first),Time.pieces(second)].flatMap((list,side) => list.map((piece,i) => {
    const {start,end,transition} = piece;
    const entry = side && !i ? enter : i ? transition : undefined;
    return {id:randomUUID(),start,end,...Time.pace(piece),...(entry ? {transition:entry} : {})};
  }));
  Object.assign(joined,Time.withPieces({...first,tracks:undefined},pieces),{...(joined.markers ? {markers:joined.markers} : {}),...(joined.ownPauses ? {ownPauses:true} : {}),pieces,tracks:first.tracks});
  return {...joined,suggestedStart:joined.start,suggestedEnd:joined.end};
}

function moveSelection(clips,id,step) {
  const from = clips.findIndex(clip => clip.id === id), to = from+step;
  if (from < 0 || !Number.isInteger(step) || !step || !clips[to]) throw new Error('Este corte não pode ser movido.');
  const list = clips.filter((_,i) => i !== from);
  list.splice(to,0,clips[from]);
  return list;
}

module.exports = {projectStore,prepareSelections,splitSelection,joinSelections,moveSelection,writeAtomicJson};
