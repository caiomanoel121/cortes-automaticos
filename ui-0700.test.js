const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const p=require('./create-prefs');

test('preferências voltam iguais e cookie ruim usa os padrões',()=>{
  const v={layout:'webcam',corner:'br',captionStyle:'off',autoExport:true};
  assert.deepEqual(p.parse('a=1; '+p.serialize(v).split(';')[0]),v);
  for(const bad of ['','cortesStyle=','cortesStyle=%E0%A4%A','cortesStyle=null','cortesStyle=%7B%22layout%22%3A%22x%22%7D'])
    assert.deepEqual(p.parse(bad),p.DEFAULTS);
});
test('um campo inválido não apaga as outras preferências',()=>{
  const cookie='cortesStyle='+encodeURIComponent(JSON.stringify({layout:'full',corner:'meio',captionStyle:'gold',autoExport:'sim'}));
  assert.deepEqual(p.parse(cookie),{layout:'full',corner:'tl',captionStyle:'gold',autoExport:false});
});
test('resumo descreve o que o app vai fazer',()=>{
  const base={...p.DEFAULTS,duration:'variable-short',count:'max'};
  assert.deepEqual(p.summary(base),{title:'Câmera em cima, legenda clássica',detail:'O app escolhe a quantidade e a duração'});
  assert.deepEqual(p.summary({...base,layout:'full',captionStyle:'off',count:'5',duration:'60',autoExport:true}),
    {title:'Tela cheia, sem legenda',detail:'5 cortes de 60 segundos, exportados sem revisar'});
  assert.equal(p.summary({...base,count:'1'}).detail,'1 corte, duração automática');
  assert.equal(p.summary({...base,duration:'60'}).detail,'Quantidade automática, cortes de 60 segundos');
  assert.equal(p.summary({...base,duration:'600'}).title,'Vídeo longo na horizontal');
});
