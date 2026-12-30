const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {normalize,render} = require('./captions-render');
const tool = name => path.resolve('tools',name+'.exe');

test('mantém frases longas e rejeita tempo invertido e cor inválida',()=>{
  const text = 'Atenção! '.repeat(120).trim();
  const cue = {text,start:1,end:3};
  assert.equal(normalize([cue])[0].text,text);
  assert.throws(()=>normalize([{...cue,end:0}]));
  assert.throws(()=>normalize([{...cue,color:'red,'}]));
  assert.equal(normalize(undefined),undefined);
});

test('FFmpeg grava pixels e SRT segue gancho, pausa e velocidade',{skip:!fs.existsSync(tool('ffmpeg'))},async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'legenda '));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'vídeo.mp4'), srt=path.join(dir,'vídeo.srt');
  const runVideo=(exe,args,line,env,cwd)=>{
    const result=execFileSync(exe,args,{cwd,windowsHide:true});
    if(line) line(result.toString());
  };
  runVideo(tool('ffmpeg'),['-v','error','-f','lavfi','-i','color=black:s=320x180:d=2',file]);
  const options={file,srt,tool,runVideo,clip:{start:10,end:16},speed:2,burn:true,
    keep:[{start:4,end:6,outputStart:0},{start:0,end:2,outputStart:2}],
    customCaptions:[{start:11,end:15,text:'Ação!'}]};
  const original=fs.readFileSync(file);
  await assert.rejects(render({...options,runVideo:(exe,...args)=>{
    if(exe===tool('ffmpeg'))throw Error('cancelado');
    return runVideo(exe,...args);
  }}),/cancelado/);
  assert.deepEqual(fs.readFileSync(file),original);
  await render(options);
  const result=fs.readFileSync(srt,'utf8');
  assert.match(result,/00:00:00,000 --> 00:00:00,500/);
  assert.match(result,/00:00:01,500 --> 00:00:02,000/);
  const bright=time=>execFileSync(tool('ffmpeg'),['-v','error','-ss',time,'-i',file,'-frames:v','1','-pix_fmt','gray','-f','rawvideo','-']).some(v=>v>100);
  assert.ok(bright('0.2'));
  assert.ok(!bright('1'));
});
test('editor enquadra 1:1, abre pelo texto e volta edições pelo desfazer único',async()=>{
  const controls=new Map();
  function element(){
    return {style:{},dataset:{},children:[],value:'',offsetHeight:20,
      querySelector:get,querySelectorAll:()=>[],addEventListener(){},click(){},select(){},focus(){},
      setAttribute(){},append(node){this.children.push(node);},
      replaceChildren(...nodes){this.children=this.options=nodes;},
      get childElementCount(){return this.children.length;},
      getBoundingClientRect:()=>({width:600,height:400,left:0,top:0})};
  }
  function get(selector){
    if(!controls.has(selector))controls.set(selector,element());
    return controls.get(selector);
  }
  const clip={start:10,end:20,square:true};
  get('#clip-preview-captions').checked=true;
  let closed=false,paused=false;
  const store=require('./editor-store').createStore({save:async()=>{},setTimer(){},clearTimer(){}});
  store.open({id:1,clips:[clip]});
  const step=async side=>{assert.equal(await store[side](),true);ctx.window.captionStudio.refresh();};
  const ctx={document:{querySelector:get,querySelectorAll:()=>[],createElement:element,createDocumentFragment:element},
    window:{cortesComposition:require('./editor-layout'),trackStudio:{close(){closed=true;}}},draftProject:{clips:[clip]},draftIndex:0,
    draftCaptionPanel:{},draftCaptionBurn:{},draftSubmitting:false,draftEnd:null,
    draftVideo:{pause(){paused=true;}},draftMediaBounds:()=>clip,draftTime:()=>12,
    previewCues:[],seekDraftTime(){},resetDraftRange(){},queueEditorSave(group){store.commit('Legenda',{group});},refreshDraftCaptions(){},
    ResizeObserver:class{observe(){}},Option:class{},performance};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'captions5.js'),'utf8'),ctx);
  ctx.window.captionStudio.refresh();
  ctx.window.captionStudio.add();
  const overlay=get('#clip-player').children[0];
  assert.equal(overlay.style.width,'400px');
  assert.equal(overlay.style.left,'100px');
  paused=closed=false;
  overlay.children[0].onclick({stopPropagation(){}});
  assert.ok(closed&&paused);
  get('textarea').value='Casa azul';
  get('textarea').oninput();
  assert.equal(overlay.children[0].textContent,'Casa azul');
  await step('undo');
  assert.equal(clip.customCaptions[0].text,'Nova legenda');
  await step('redo');
  assert.equal(clip.customCaptions[0].text,'Casa azul');
  clip.customCaptions=[];store.commit('Apagar legenda');ctx.window.captionStudio.refresh();
  assert.equal(overlay.children.length,0);
  await step('undo');
  assert.equal(overlay.children[0].textContent,'Casa azul');
});
