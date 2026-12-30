'use strict';
// Modelos da pessoa: só o visual de um texto ou de uma legenda, nunca o conteúdo.
const fs = require('node:fs');
const {randomUUID} = require('node:crypto');
const {writeAtomicJson} = require('./project-store');
const looks = {
  caption(data) {
    const {text,start,end,...look} = require('./captions-render').normalize([{...data,text:'a',start:0,end:1}])[0];
    return look;
  },
  text(data) {
    const [layer] = require('./clip-effects').normalize({overlays:[{...data,kind:'text',text:'a',start:0,end:9}]},{start:0,end:9}).overlays;
    return Object.fromEntries(['style','color','size','x','y','opacity','rotate','anim'].filter(key => layer[key] !== undefined).map(key => [key,layer[key]]));
  }
};
function clean(item) {
  const name = typeof item?.name === 'string' ? item.name.trim().slice(0,60) : '';
  if (!name) throw new Error('Dê um nome ao modelo.');
  if (!Object.hasOwn(looks,item.kind)) throw new Error('Tipo de modelo desconhecido.');
  return {id:typeof item.id === 'string' ? item.id : randomUUID(),kind:item.kind,name,data:looks[item.kind](item.data || {})};
}
function list(file) {
  let items;
  try { items = JSON.parse(fs.readFileSync(file,'utf8')).items; } catch { return []; }
  return (Array.isArray(items) ? items : []).flatMap(item => { try { return [clean(item)]; } catch { return []; } });
}
function store(file,items) {
  // Um arquivo ilegível fica guardado ao lado, em vez de ser substituído.
  try { JSON.parse(fs.readFileSync(file,'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') fs.renameSync(file,file+'.ilegivel-'+Date.now()); }
  writeAtomicJson(file,{version:1,items});
  return items;
}
function save(file,{kind,name,data}) {
  const items = list(file);
  if (items.length >= 60) throw new Error('Você já tem 60 modelos. Apague um para salvar outro.');
  return store(file,[...items,clean({kind,name,data})]);
}
const remove = (file,id) => store(file,list(file).filter(item => item.id !== id));
module.exports = {list,save,remove};
