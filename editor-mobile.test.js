const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r\n/g,'\n'),page=read('index.html');
function bounds(){
  const code=read('project-review.js'),from=code.indexOf('function readDraftBounds('),to=code.indexOf('function setDraftBoundsFromTimeline(');
  const nodes={'#draft-start':{value:'07:12.60'},'#draft-end':{value:'07:53.80'},'#draft-message':{textContent:''}};
  const clip={start:432.6,end:473.8},app=read('app.js'),none=()=>{};
  const context=vm.createContext({$:id=>nodes[id],draftProject:{clips:[clip],duration:2959},draftIndex:0,draftMediaBounds:()=>({start:0,end:2959}),
    cortesTime:{},window:{},draftVideo:{pause:none},resetDraftRange:none,renderDraftDuration:none,queueEditorSave:none,refreshDraftCaptions:none});
  vm.runInContext(app.slice(app.indexOf('function formatBound('),app.indexOf('function releaseSourcePreview('))+code.slice(from,to),context);
  return {nodes,clip,read:()=>vm.runInContext('readDraftBounds()',context)};
}
test('tempo inválido volta ao anterior e não prende o editor',()=>{
  for(const [field,value] of [['#draft-end','00:30'],['#draft-start','abc'],['#draft-end','99:00'],['#draft-start','07:53.50']]){
    const b=bounds();b.nodes[field].value=value;
    assert.equal(b.read(),false);
    assert.deepEqual([b.nodes['#draft-start'].value,b.nodes['#draft-end'].value],['07:12.60','07:53.80']);
    assert.match(b.nodes['#draft-message'].textContent,/00:00 a 49:19/);
    assert.equal(b.read(),true,'tocar e trocar de corte funcionam em seguida');
    assert.deepEqual([b.clip.start,b.clip.end],[432.6,473.8]);
  }
});
test('tempo válido continua sendo aplicado',()=>{
  const b=bounds();b.nodes['#draft-end'].value='07:40';
  assert.equal(b.read(),true);assert.deepEqual([b.clip.start,b.clip.end],[432.6,460]);
});
test('Quadrado fica na lista de formatos',()=>{
  assert.match(page,/<select id="clip-output-format">.*value="square">Quadrado \(1:1\)/);
  for(const file of ['index.html','studio5.js','captions5.js'])assert.doesNotMatch(read(file),/get\('square5'\)|id="square5"|#square5/);
});
test('a tela não chama o vídeo de gameplay nem mostra a nota técnica',()=>{
  const editor=page.slice(page.indexOf('id="draft-review"'),page.indexOf('id="results"'));
  assert.doesNotMatch(editor.replace(/<[^>]+>/g,' '),/gameplay/i);
  const code=read('project-review.js'),at=code.indexOf("$('#draft-quality-alerts')");
  assert.doesNotMatch(code.slice(at,at+400),/clip\.estimate/);
  assert.match(read('clip-editor.js'),/item\.estimate/,'a nota continua em "Por que a IA sugeriu"');
});
test('linha do tempo: abre com blocos legíveis e o zoom mínimo mostra tudo',()=>{
  const {fit}=require('./editor-timeline');
  assert.deepEqual(fit(1800,41.2,80),{least:860/41.2,most:240,scale:80});
  assert.equal(fit(1800,41.2,null).scale,860/41.2);
  assert.equal(fit(1800,41.2,9999).scale,240);
  assert.equal(fit(1800,41.2,1).scale,860/41.2);
  const short=fit(1800,2,80);assert.equal(short.scale,430);assert.equal(short.most,430);
});
test('quadros do vídeo: poucos, dentro do corte e sem repetir',()=>{
  const {times,nearest}=require('./editor-strip');
  const all=times([{start:40,end:75},{start:60,end:90}]);
  assert.ok(all.length<=24&&all.every(t=>t>=40&&t<90));
  assert.equal(new Set(all).size,all.length);assert.deepEqual([...all].sort((a,b)=>a-b),all);
  assert.ok(times([{start:0,end:7200}]).length<=24);assert.equal(times([{start:5,end:6}]).length,1);
  assert.equal(nearest([10,20,30],24),20);assert.equal(nearest([],3),undefined);
});
test('YouTube pediu login: usa a sessão salva uma vez, sem insistir',()=>{
  const app=read('app.js'),from=app.indexOf('function retryWithSession('),code=app.slice(from,app.indexOf('\n}\n',from)+3);
  assert.ok(from>0);
  const run=(over={})=>{
    const sent=[],box={checked:false,...over.box};
    const context=vm.createContext({sentLink:'https://youtu.be/a',youtubeSessionSource:'browser',useYoutubeSession:box,urlInput:{value:'https://youtu.be/a'},usingLocalVideo:false,
      toast(){},setTimeout:f=>f(),$:()=>({requestSubmit:()=>sent.push(box.checked)}),...over});
    const again=()=>vm.runInContext('retryWithSession({youtubeLoginRequired:true})',context);
    vm.runInContext(code,context);
    return {first:again(),second:again(),sent};
  };
  assert.deepEqual(run(),{first:true,second:false,sent:[true]});
  for(const over of [{youtubeSessionSource:null},{sentLink:null},{urlInput:{value:'https://youtu.be/b'}},{usingLocalVideo:true},{box:{checked:true}}])assert.deepEqual(run(over).sent,[],JSON.stringify(over));
  assert.match(app,/if \(retryWithSession\(job\)\) return;/);
});
test('o botão do erro abre o login direto',()=>{
  assert.match(read('create-ui.js'),/code === 'youtube'[^\n]*cortesYoutubeLogin/);
  assert.match(read('app.js'),/window\.cortesYoutubeLogin = /);
});
test('limpar notificações: some tudo, os avisos do corte não voltam e erros novos aparecem',()=>{
  const code=read('pilot-ui.js'),from=code.indexOf('const dismissed='),to=code.indexOf('// fim da limpeza');
  assert.ok(from>0&&to>from);
  const {dismissed,shown}=vm.runInNewContext('(()=>{'+code.slice(from,to)+';return {dismissed,shown}})()');
  const list=[{key:'error/a',text:'a'},{key:'memory-1',text:'m'},{key:'p/1/captions',text:'c',project:'p',clip:1},{key:'p/1/adjust',text:'d'}];
  const all=dismissed(list,list);
  assert.equal(shown(all).length,0);
  assert.deepEqual(JSON.parse(JSON.stringify(all)),[{key:'p/1/captions',cleared:true},{key:'p/1/adjust',cleared:true}]);
  const one=dismissed(list,[list[2]]);
  assert.equal(shown(one).map(x=>x.key).join(),'error/a,memory-1,p/1/adjust');
  assert.equal(one.at(-1).cleared,true,'o registro do que foi limpo fica no fim, para não tomar o lugar dos avisos');
  assert.equal(list.length,4);
  assert.doesNotMatch(code,/\bmode\(true\)/);
});
test('a linha do tempo responde ao arraste na área toda',()=>{
  const code=require('node:fs').readFileSync(require('node:path').join(__dirname,'editor-screen.js'),'utf8');
  assert.match(code,/scroll\.addEventListener\('pointerdown'/);
  assert.doesNotMatch(code,/(?:lanes|ruler)\.addEventListener\('pointerdown'/);
});
