const fs = require('node:fs');
const {randomUUID} = require('node:crypto');
const {writeAtomicJson} = require('./project-store');

// Com código, só a pessoa resolve (espaço, memória ou IA). Sem código, é só esperar a vez.
function refusal(status,{error,code}) {
  const pause = status === 409 && Boolean(code);
  const message = String(error || 'Falha ao iniciar.').slice(0,220);
  return {state:status === 409 ? 'waiting' : 'error',error:status === 409 && !pause ? undefined : message,pause};
}

function projectQueue(file,readProject) {
  let items = [];
  try { items = JSON.parse(fs.readFileSync(file,'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') console.warn('Não consegui ler a fila de vídeos.'); }
  if (!Array.isArray(items)) items = [];
  for (const item of items) {
    if (item.state !== 'running') continue;
    let record;
    try { record = readProject(item.projectId); } catch {}
    item.state = record?.pausedPhase ? 'paused' : record?.proposals ? 'ready' : 'interrupted';
  }
  let running = false;
  const save = next => {writeAtomicJson(file,next); items=next;};
  return {
    get running() {return running;},
    set running(value) {running=value;},
    get active() {return items.find(item => item.state === 'running');},
    get next() {return items.find(item => item.state === 'waiting');},
    snapshot() {return {running,items:items.map(({id,title,state,projectId,error,notice}) => ({id,title,state,projectId,error,notice}))};},
    add(entries) {
      const next = items.concat(entries.map(entry => ({...entry,id:randomUUID(),state:'waiting'})));
      if (next.length > 100) throw new Error('Remova itens concluídos antes de ultrapassar 100 vídeos na fila.');
      save(next);
    },
    set(id,fields) {save(items.map(item => item.id === id ? {...item,...fields} : item));},
    forgetProject(projectId) {
      const remaining = items.filter(item => item.projectId !== projectId);
      if (remaining.length !== items.length) save(remaining);
    },
    remove(id) {save(items.filter(item => item.id !== id || item.state === 'running'));}
  };
}

module.exports = {projectQueue,refusal};
