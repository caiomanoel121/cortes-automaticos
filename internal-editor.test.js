const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
function harness(local=true){
 const events=[];
 const context=vm.createContext({document:{querySelectorAll:()=>[]},draftSubmitting:false,usingLocalVideo:local,
 flushEditorSave:async()=>{},flushCaptionDrafts:async()=>events.push('saved'),window:{cortesSecure:{chooseLocalVideo:async()=>null},cortesLayout:{showPage:p=>events.push(p)}},
 api:async(route)=>{events.push(route);return {draft:{}}},stopPolling(){},$:()=>({pause(){}}),draftVideo:{pause(){}},releaseSourcePreview(){},showDraftReview(){},enterEditMode:()=>events.push('edit'),toast:e=>{throw Error(e)}});
 vm.runInContext(source.slice(source.indexOf('let openingEditor'),source.indexOf('function setVideoSource')),context);
 return {events,open:context.openInternalEditor};
}
test('edição local sem IA ignora clique duplicado e não exporta',async()=>{
 const {events,open}=harness();await Promise.all([open(),open()]);
 assert.deepEqual(events,['saved','/api/projects/manual','review','edit']);
});
test('reabrir projeto usa cópia interna e cancelar seleção preserva projeto',async()=>{
 const {events,open}=harness(false);await open();assert.deepEqual(events,['saved']);
 await open('id');assert.deepEqual(events.slice(1),['saved','/api/projects/editor','review','edit']);
});
test('sem dependência ou redirecionamento externo',()=>{
 for(const name of ['app.js','project-review.js','pilot-ui.js','index.html','preload.js','electron-main.js','package.json','simple-mode.js']){
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname,name),'utf8'),/openConcat|concat:open|ConcatHost|concat\.exe|concat-project|no Concat|jub0t\/Concat/i);
 }
});
test('montagem conserva a ordem e adota a orientação do primeiro trecho',()=>{
 const {graph}=require('./timeline-render');
 const s=graph([{format:'vertical'},{format:'horizontal'}]);
 assert.match(s,/pad=1080:1920/);assert.match(s,/\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2/);
});
test('montagem não aceita caminho externo à saída',async()=>{
 await assert.rejects(require('./timeline-render').assemble({clips:[{name:'../x.mp4'}],downloadStage:'.'}),/inválido/);
});
