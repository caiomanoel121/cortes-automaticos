const fs = require('node:fs');
const path = require('node:path');
const clipTime = require('./clip-time');
const {normalizeSrt} = require('./subtitle-tools');
const {writeAtomicJson} = require('./project-store');

// Nome do arquivo igual ao título. Só sai o que o Windows não aceita.
function exportName(title) {
  const clean = String(title || '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/:\s+/g,' - ').replace(/[:/\\]/g,'-')
    .replace(/[<>"|?*]/g,'').replace(/\s+/g,' ').trim();
  const name = [...clean].slice(0,100).join('').replace(/^[. ]+|[. ]+$/g,'') || 'Corte';
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) ? name.replace(/^[^.]+/,'$&_') : name;
}
// Nunca grava por cima do arquivo de outro corte.
function freeName(folder,title,taken = new Set()) {
  const name = exportName(title);
  for (let n = 1;;n++) {
    const next = n === 1 ? name : name + ' (' + n + ')';
    if (!taken.has(next.toLowerCase()) && !['.mp4','.jpg'].some(ext => fs.existsSync(path.join(folder,next + ext)))) return next;
  }
}

// Vários projetos dividem a mesma pasta. A marca diz se o arquivo ainda é o que este projeto gravou.
function fileStamp(file) {
  const stat = fs.statSync(file,{throwIfNoEntry:false});
  return stat?.isFile() ? {size:stat.size,time:Math.round(stat.mtimeMs)} : undefined;
}
// `claimed` responde se outro projeto cita o mesmo nome.
function ownsFile(file,stamp,claimed) {
  const now = fileStamp(file);
  if (now && stamp) return now.size === stamp.size && now.time === stamp.time;
  return !claimed();
}

// O motivo técnico fica no registro. Aqui vai só o que a pessoa pode resolver.
function exportProblem(error) {
  const text = [error?.code,error?.message].join(' ');
  return /ENOSPC|no space left|not enough space|espaço insuficiente/i.test(text) ? 'Falta espaço no disco. Libere espaço e exporte de novo.'
    : /EPERM|EBUSY|EACCES|permission denied|being used by another/i.test(text) ? 'O Windows não deixou gravar o arquivo. Feche o vídeo se ele estiver aberto em outro programa e exporte de novo.'
    : 'Não deu para exportar este corte. Tente de novo.';
}

// O app usa a legenda para reabrir e ajustar o corte, então ela sai da vista sem ser apagada.
function captionFile(mp4) {
  return path.join(path.dirname(mp4),'.legendas',path.basename(mp4).replace(/\.mp4$/i,'') + '.srt');
}
// Até a 0.14.1 a legenda ficava ao lado do vídeo.
function readableCaption(mp4) {
  const file = captionFile(mp4), old = mp4.replace(/\.mp4$/i,'.srt');
  return !fs.existsSync(file) && fs.existsSync(old) ? old : file;
}
function prepareCaptionFolder(file) {
  const folder = path.dirname(file);
  if (path.basename(folder) !== '.legendas' || fs.existsSync(folder)) return;
  fs.mkdirSync(folder,{recursive:true});
  if (process.platform === 'win32') {
    try { require('node:child_process').execFileSync('attrib',['+h',folder],{windowsHide:true,timeout:5000,stdio:'ignore'}); } catch {}
  }
}

function publishClip(srt,mp4,nextSrt,nextMp4) {
  for (const file of [nextSrt,nextMp4]) {
    const current = fs.lstatSync(file,{throwIfNoEntry:false});
    if (current && !current.isFile()) throw new Error('A saída do corte está bloqueada por outro item.');
  }
  prepareCaptionFolder(nextSrt);
  const backup = srt + '.previous';
  const hadSrt = fs.existsSync(nextSrt);
  if (hadSrt) fs.copyFileSync(nextSrt,backup);
  fs.renameSync(srt,nextSrt);
  try { fs.renameSync(mp4,nextMp4); }
  catch (error) {
    if (hadSrt) fs.renameSync(backup,nextSrt);
    else fs.unlinkSync(nextSrt);
    throw error;
  }
}

function parseSrt(text) {
  if (!text.trim()) return [];
  const seconds = stamp => stamp.split(/[:,]/).reduce((a,v,i) => i === 3 ? a + Number(v)/1000 : a*60 + Number(v),0);
  return normalizeSrt(text).trim().split('\n\n').map(block => {
    const [,timing,...lines] = block.split('\n');
    const [start,end] = timing.split(' --> ').map(seconds);
    return {start,end,text:lines.join('\n')};
  });
}

function intersect(cue,start,end,shift=0) {
  const from = Math.max(cue.start,start), to = Math.min(cue.end,end);
  return to > from ? [{...cue,start:from+shift,end:to+shift}] : [];
}

function rebaseCaptions(srt,previous,next,timeline,automatic) {
  const reviewed = parseSrt(srt);
  let cursor = next.start;
  const output = [];
  for (const range of timeline) {
    const from = previous.start + range.start, to = previous.start + range.end;
    const left = Math.max(next.start,from), right = Math.min(next.end,to);
    if (right <= left) continue;
    output.push(...automatic.flatMap(cue => intersect(cue,cursor,left,-next.start)));
    for (const cue of reviewed) {
      const original = range.length === undefined ? intersect(cue,range.outputStart,range.outputStart+to-from,from-range.outputStart) :
        intersect(cue,range.outputStart,range.outputStart+range.length,0).map(item => {
          const [start,end] = [clipTime.inAt(range,item.start),clipTime.inAt(range,item.end)].sort((a,b) => a-b);
          return {...item,start:previous.start+start,end:previous.start+end};
        });
      output.push(...original.flatMap(item => intersect(item,left,right,-next.start)));
    }
    cursor = right;
  }
  output.push(...automatic.flatMap(cue => intersect(cue,cursor,next.end,-next.start)));
  return output.sort((a,b) => a.start-b.start || a.end-b.end);
}

function resumeChunks(file,signature) {
  let chunks = [];
  if (file) {
    try {
      const saved = JSON.parse(fs.readFileSync(file,'utf8'));
      if (saved.signature === signature && Array.isArray(saved.chunks)) chunks = saved.chunks;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }
  return {
    get: index => chunks[index],
    save(index,value) {
      if (!file) return;
      chunks[index] = value;
      writeAtomicJson(file,{signature,chunks});
    }
  };
}

function auditCaptions(cues,speech = []) {
  const visible = cues.filter(cue => cue.text);
  if (!visible.length) return [{reason:'Sem legendas neste corte'}];
  let previousEnd = -Infinity;
  const alerts = visible.flatMap(cue => {
    const reasons = [];
    if (cue.end-cue.start < .35) reasons.push('legenda curta demais na tela');
    if (cue.text.split('\n').some(line => line.length > 42)) reasons.push('linha longa');
    if (cue.text.replace(/\s+/g,' ').length/(cue.end-cue.start) > 20) reasons.push('leitura rápida');
    if (cue.start < previousEnd - 0.08) reasons.push('tempos sobrepostos');
    previousEnd = Math.max(previousEnd,cue.end);
    return reasons.length ? [{at:cue.start,text:cue.text.slice(0,110),reason:reasons.join(', ')}] : [];
  });
  let first = 0;
  for (const line of speech) {
    let cursor = line.start;
    while (first < visible.length && visible[first].end <= cursor) first++;
    for (let i = first; i < visible.length && visible[i].start < line.end && cursor < line.end; i++) {
      const cue = visible[i];
      if (cue.start-cursor > 1.2) alerts.push({at:cursor,reason:'trecho com fala sem legenda'});
      cursor = Math.max(cursor,cue.end);
    }
    if (line.end-cursor > 1.2) alerts.push({at:cursor,reason:'trecho com fala sem legenda'});
  }
  return alerts.sort((a,b) => a.at-b.at);
}

function diagnosticFailure(error,phase) {
  const text = String(error?.message || '');
  const http = /(?:HTTP(?: Error)?\s+)([1-5]\d{2})/i.exec(text)?.[1];
  const exit = /Código de saída:\s*(0x[0-9a-f]+|\d+)/i.exec(text)?.[1];
  const cause = /cancelad/i.test(text) ? 'Operação cancelada'
    : /quota|cota|limite.*conta|429/i.test(text) ? 'Limite de uso do serviço'
    : /login|sign in|cookie/i.test(text) ? 'Sessão ou login do provedor'
    : /401|403|recusou a chave/i.test(text) ? 'Acesso recusado pelo provedor'
    : /tempo limite|timeout|demorou/i.test(text) ? 'Tempo limite excedido'
    : /arquivo|pasta|bloqueada|permissão|EPERM|EACCES|ENOENT/i.test(text) ? 'Arquivo, pasta ou permissão de acesso'
    : 'Falha durante a execução da etapa';
  return {phase,cause,http,exit,at:new Date().toISOString()};
}

module.exports = {exportProblem,fileStamp,ownsFile,exportName,freeName,captionFile,readableCaption,prepareCaptionFolder,publishClip,parseSrt,rebaseCaptions,resumeChunks,auditCaptions,diagnosticFailure};
