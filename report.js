'use strict';
// Relatório para corrigir erros: só guarda se a pessoa ligar, fica no PC e nunca é enviado sozinho.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {writeAtomicJson} = require('./project-store');
const LIMIT = 20, REPO = 'https://github.com/caiomanoel121/cortes-automaticos';
const STAGES = {ai_setup:'preparar a IA',starting:'começar',metadata:'ler o vídeo',download:'baixar o vídeo',audio:'separar o áudio',
  transcribe:'transcrever',ranking:'escolher os cortes',selected:'preparar os cortes',export:'exportar'};
const OPTIONS = ['count','duration','fixed','horizontal','simple','quality','signals','audioFirst','whisperX','downloadResolution','memoryProfile','contextRange','burnSubtitles'];
const SECRET = /(?:key|token|cookie|password|passwd|senha|secret|authorization|credential)s?$/i;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function cleanLink(value) {
  try {
    const link = new URL(value);
    link.username = link.password = link.hash = '';
    for (const key of [...link.searchParams.keys()]) if (!['v','t'].includes(key)) link.searchParams.delete(key);
    return link.href;
  } catch { return ''; }
}
function scrubber({user = os.userInfo().username,secrets = []} = {}) {
  const known = secrets.filter(value => typeof value === 'string' && value.length > 5);
  const text = value => {
    for (const secret of known) value = value.split(secret).join('(removido)');
    value = value.replace(/https?:\/\/[^\s"'<>]+/gi,link => cleanLink(link) || '(link)')
      .replace(/([a-z]:[\\/]+(?:users|usuários|usuarios)[\\/]+)[^\\/"\r\n]+/gi,'$1(usuário)')
      .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu,'(e-mail)')
      .replace(/\b(?:sk|gsk|hf|ghp|gho|github_pat|AIza)[-_]?[A-Za-z0-9_-]{16,}/g,'(removido)')
      .replace(/\b(bearer|cookie:|authorization:)\s*[^\r\n"]+/gi,'$1 (removido)')
      .replace(/(--(?:cookies(?:-from-browser)?|username|password|video-password)[ =]+)\S+/gi,'$1(removido)');
    if (user) value = value.replace(new RegExp('([\\\\/])' + escape(user) + '(?=[\\\\/])','gi'),'$1(usuário)');
    return value;
  };
  const clean = value => {
    if (typeof value === 'string') return text(value);
    if (Array.isArray(value)) return value.map(clean);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([key,item]) => !SECRET.test(key) || typeof item === 'number' || typeof item === 'boolean')
      .map(([key,item]) => [key,clean(item)]));
  };
  return clean;
}

function store(file,{scrub = scrubber,now = Date.now} = {}) {
  const read = () => {
    try {
      const saved = JSON.parse(fs.readFileSync(file,'utf8'));
      return {on:saved.on === true,videos:Array.isArray(saved.videos) ? saved.videos.slice(-LIMIT) : []};
    } catch { return {on:false,videos:[]}; }
  };
  return {
    read,
    turn(on) { const saved = read(); if (saved.on !== (on === true)) writeAtomicJson(file,{...saved,on:on === true}); },
    clear() { const {on} = read(); if (on) writeAtomicJson(file,{on,videos:[]}); else fs.rmSync(file,{force:true}); },
    add(job) {
      const saved = read();
      if (!saved.on) return;
      const entry = scrub()(video(job,now()));
      writeAtomicJson(file,{on:true,videos:[...saved.videos.filter(item => item.id !== entry.id),entry].slice(-LIMIT)});
    }
  };
}

function video(job,when) {
  const {record} = job, {input = {},meta = {}} = record;
  const times = Object.fromEntries(Object.keys(STAGES).filter(key => record.diagnostics?.[key] > 0).map(key => [key,record.diagnostics[key]]));
  return {
    id:record.id, when:new Date(when).toISOString(),
    result:job.phase === 'error' ? 'error' : job.phase === 'cancelled' ? 'cancelled' : 'ready',
    title:meta.title || '', link:input.localVideo ? path.win32.basename(String(input.localVideo.path || input.localVideo.name || input.localVideo)) : cleanLink(input.url || ''),
    duration:meta.duration, clips:record.proposals?.length || 0, message:job.message, percent:job.percent, failure:job.failure || null,
    totalMs:Object.values(times).reduce((sum,ms) => sum + ms,0), times, diagnostics:record.diagnostics,
    options:Object.fromEntries(OPTIONS.filter(key => input[key] !== undefined).map(key => [key,input[key]])), settings:input.enhancements,
    speech:(record.segments || []).map(({start,end,text}) => [start,end,text])
  };
}

const minutes = ms => ms < 60000 ? 'menos de 1 min' : Math.round(ms / 60000) + ' min';
function outcome(item) {
  const time = item.totalMs ? ', ' + minutes(item.totalMs) : '';
  if (item.result === 'cancelled') return 'Cancelado' + time;
  if (item.failure) return 'Falhou ao ' + (STAGES[item.failure.phase] || 'processar') + time;
  if (item.result === 'error') return 'Falhou' + time;
  return item.clips + (item.clips === 1 ? ' corte pronto' : ' cortes prontos') + time;
}
function pc(hw = {}) {
  const cpu = String(hw.cpu || '').replace(/\((?:R|TM)\)|\b\d+-Core Processor|\bCPU\b.*$|\bwith .*$/gi,'').replace(/\s+/g,' ').trim();
  return [cpu,hw.ramGB && Math.round(hw.ramGB) + ' GB',...(hw.gpus || []).map(gpu => gpu.name)].filter(Boolean).join(', ');
}
const list = saved => [...saved.videos].reverse().map(item => ({title:item.title || item.link || 'Vídeo sem título',result:outcome(item)}));

// O GitHub é público: sem título, link, caminhos ou falas.
function technical(value,titles) {
  let text = String(value || '');
  for (const title of titles) if (title) text = text.split(title).join('(vídeo)');
  return text.replace(/https?:\/\/\S+/gi,'(link)').replace(/(?:[a-z]:[\\/]|\\\\)[^"'\r\n]*/gi,'(arquivo)').replace(/\s+/g,' ').replace(/[`<>@#]/g,'').trim().slice(0,300);
}
function githubLink({version,windows,hardware,videos}) {
  const lines = ['**O que aconteceu?**','(escreva aqui)','','Versão ' + version + ', ' + windows,'PC: ' + pc(hardware),''];
  const recent = [...videos].reverse(), failed = recent.filter(item => item.failure || item.result === 'error');
  for (const item of (failed.length ? failed : recent).slice(0,3)) {
    lines.push('- ' + outcome(item) + ', vídeo de ' + minutes((item.duration || 0) * 1000) + '.');
    if (item.failure) lines.push('  Erro: ' + technical(item.failure.message,videos.flatMap(({title,link}) => [title,link])));
    lines.push('  Tempos: ' + (Object.entries(item.times || {}).map(([key,ms]) => STAGES[key] + ' ' + Math.round(ms / 1000) + ' s').join(', ') || 'nenhum') + '.');
  }
  const link = body => REPO + '/issues/new?' + new URLSearchParams({title:'Erro na versão ' + version,body});
  while (link(lines.join('\n')).length > 6000) lines.pop();
  return link(lines.join('\n'));
}
module.exports = {store,scrubber,video,outcome,pc,list,githubLink,LIMIT,REPO};
