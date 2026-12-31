'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const L=require('./caption-looks');
const cues=[{start:0,end:1.5,text:'Sobrou só eu.'},{start:1.5,end:2,text:'Contra'},{start:2.6,end:3,text:'três'}];
test('a palavra falada sai igual na prévia e no vídeo',()=>{
  for(const name of Object.keys(L.viral)){
    const rows=L.script(cues,{name}).split('\n').filter(l=>l.startsWith('Dialogue'));
    assert.equal(rows.length,5,name);
    for(const row of rows){
      const [,from,to]=row.split(','),sec=s=>s.split(':').reduce((a,b)=>a*60+Number(b),0),shown=L.at(cues,(sec(from)+sec(to))/2,name);
      const text=row.split(',,').at(-1).replace(/\{[^}]*\}/g,''),want=shown.group.map(w=>w.text).join(' ');
      assert.equal(text,name==='shout'?want.toLocaleUpperCase('pt-BR'):want);
    }
  }
  assert.equal(L.at(cues,2.3,'karaoke'),null);
  assert.deepEqual(L.at(cues,1.7,'karaoke').group.map(w=>w.text),['Contra'],'nova frase, nova linha');
});
test('cor, tamanho e lugar escolhidos chegam ao arquivo, e valor estranho é recusado',()=>{
  const pos=L.placeOf('top',false),text=L.script(cues,{name:'karaoke',look:{color:'#5ce9ff',scale:1.25},pos});
  assert.match(text,/\\1c&HFFE95C&/);assert.match(text,/pos\(540,269\)/);assert.match(text,/fs162/);
  assert.match(L.legacyAss('gold',{color:'#ff5fa2',scale:.8}),/FontSize=17\.6.*PrimaryColour=&H00A25FFF$/);
  assert.equal(L.legacyAss('clean'),require('./editor-layout').captionStyles.clean.ass);
  assert.equal(L.normalizeLook({color:null,scale:1}),null);
  for(const bad of [{color:'red'},{scale:9},{scale:'x'},{color:'#fff,1'}])assert.throws(()=>L.normalizeLook(bad));
  assert.equal(L.known('constructor'),false);
});
test('palavra comprida encolhe e chave de texto não vira comando',()=>{
  const row=L.script([{start:0,end:1,text:'inconstitucionalissimamente'},{start:1,end:2,text:'{\\an8}oi'}],{name:'pop'});
  assert.ok(Number(/fs([\d.]+)/.exec(row)[1])/1.41*27*.74<=1080);assert.match(row,/\(\/an8\)oi/);
});
test('Criar leva estilo, cor, tamanho e lugar para todos os cortes',()=>{
  const s=fs.readFileSync('server.js','utf8').replace(/\r/g,''),cut=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b));
  const run=vm.runInNewContext(cut('function simpleOptions(','function wrapTitle(')+'\n(v,t)=>simpleClip(simpleOptions(v),t)',{looks:L,composition:require('./editor-layout')});
  const clip=JSON.parse(JSON.stringify(run({layout:'full',captionStyle:'stamp',captionLook:{color:'#4DF0A0',scale:.8},captionPlace:'middle'},'x')));
  assert.equal(clip.captionStyle,'stamp');assert.deepEqual(clip.captionLook,{color:'#4df0a0',scale:.8});assert.deepEqual(clip.captionPos,{x:.5,y:.5});
  const wide=run({layout:'wide',captionStyle:'clean',captionPlace:'bottom'},'x');assert.equal(wide.captionPos.y,.86);assert.equal(wide.captionLook,undefined);
  assert.equal(run({layout:'full',captionStyle:'nada',captionPlace:'toString'},'x').captionPos,undefined);
});
test('frase editada mantém o estilo pronto na exportação',()=>{
  const R=require('./captions-render'),item={text:'oi',start:0,end:1,viral:'neon',look:{color:'#5ce9ff',scale:1}};
  assert.equal(R.normalize([item])[0].viral,'neon');assert.throws(()=>R.normalize([{...item,viral:'xx'}]));
});
test('legenda girada continua no lugar escolhido',()=>{
  // Com transform o giro empurra o texto para baixo. A posição usa translate, que vem antes do giro.
  const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'editor-theme.css'),'utf8');
  assert.match(css,/clip-caption-on-frame\.is-placed \{[^}]*[; ]translate:-50% -50%/);
  assert.doesNotMatch(css,/clip-caption-on-frame\.is-placed \{[^}]*transform:/);
});
