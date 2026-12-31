'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const P=require('./create-prefs'),composition=require('./editor-layout');
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const server=read('server.js'),cut=name=>{const at=server.indexOf('function '+name+'(');return server.slice(at,server.indexOf('\n}\n',at)+3);};
const box=vm.createContext({composition,looks:require('./caption-looks')});vm.runInContext(cut('simpleOptions')+cut('simpleClip'),box);
const make=options=>JSON.parse(JSON.stringify(box.simpleClip(box.simpleOptions(options),'Título')));

test('a escolha horizontal fica guardada e aparece no resumo',()=>{
  const cookie=P.serialize({...P.DEFAULTS,layout:'wide',captionStyle:'gold'}).split(';')[0];
  assert.equal(P.parse(cookie).layout,'wide');
  assert.equal(P.parse('').layout,'split');
  assert.equal(P.summary({layout:'wide',captionStyle:'gold',duration:'variable-short',count:'max'}).title,'Horizontal, legenda amarela');
});
test('o corte horizontal sai em 16:9, com a legenda escolhida e sem divisão de tela',()=>{
  for(const captionStyle of ['clean','bold','pink','gold','box']){
    const clip=make({layout:'wide',captionStyle,hook:false});
    assert.equal(clip.format,'horizontal');assert.equal(clip.captionStyle,captionStyle);assert.equal(clip.layout,undefined);
    assert.equal(composition.clipFormat(clip,false),'horizontal');
  }
  for(const layout of ['split','full','webcam'])assert.equal(make({layout}).format,'vertical');
  assert.equal(make({layout:'outro'}).format,'vertical');
});
test('o projeto fica marcado como horizontal e a tela esconde o canto da câmera',()=>{
  assert.match(server,/input\.horizontal = input\.simple\.layout === 'wide';/);
  assert.match(read('index.html'),/data-pick="layout" data-value="wide"/);
  assert.match(read('create-ui.js'),/\['full','wide'\]\.includes\(state\.layout\)/);
});
