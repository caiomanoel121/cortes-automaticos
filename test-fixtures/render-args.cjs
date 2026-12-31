// Roda renderClip do servidor com um FFmpeg falso e devolve os comandos que ele montaria.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'server.js'),'utf8').replace(/\r\n/g,'\n');
function pick(name){
  const at=source.search(new RegExp('^(async )?function '+name+'\\(','m'));
  if(at<0)return '';
  const end=source.slice(at+1).search(/\n(?=(?:async )?function |const |let |if |\/\/)/);
  return source.slice(at,at+1+end)+'\n';
}
async function commands(clip,keep,{input={},media,reframe,fail,missing}={}){
  const calls=[],written={};
  const c={title:'Corte',...clip};
  const context={console,path,Math,Object,Array,Number,String,Boolean,JSON,globalThis:{},process:{platform:'win32',env:{}},
    fs:{writeFileSync:(f,v)=>{written[path.basename(f)]=v},existsSync:f=>!missing?.test(f),copyFileSync(){},readFileSync:f=>written[path.basename(f)],rmSync(){}},
    composition:require(root+'/editor-layout'),looks:require(root+'/caption-looks'),singleWords:require(root+'/caption-words').singleWords,editorEffects:require(root+'/clip-effects'),renderEffects:require(root+'/clip-render-effects'),
    transitions:require(root+'/transitions'),clipTime:require(root+'/clip-time'),clipSource:fs.existsSync(root+'/clip-source.js')?require(root+'/clip-source'):null,
    voiceClean:fs.existsSync(root+'/voice-clean.js')?require(root+'/voice-clean'):null,backdrop:{...require(root+'/backdrop'),available:()=>true,frameRate:async()=>({rate:'30/1',fps:30}),mask:async o=>{calls.push(['recorte','matte.cjs',o.picture]);return 'pasta/recorte.nut'}},learnedSubtitles:{apply:(_,srt)=>srt},highlightCaptions:()=>'',singleWordSrt:s=>s,parseSrt:require(root+'/workflow-support').parseSrt,
    tool:n=>n,TOOLS:'tools',EDITOR_ASSETS:'assets',processingPreferences:()=>({profile:'balanced',device:'auto'}),diag:null,scheduler:{exporting:()=>({hardware:false})},lowMemory:()=>false,processingThreads:()=>4,
    speakerReframePython:()=>reframe?'python':null,createVideoEncoder:()=>{throw Error('largura')},wrapTitle:s=>s,WeakMap,
    encodeVideo:async(run,before,after)=>run([...before,'<codec>',...after],()=>{})};
  vm.createContext(context);
  vm.runInContext(['timecode','formatSrt','subtitleCues','writeSrt','subtitleFilter','localBounds','scaleSrt','stageClipLayers','editorAsset','exportFilter','concatSourceFilter','renderClip'].map(pick).join('')+';this.renderClip=renderClip',context);
  await context.renderClip({runVideo:async(exe,args)=>{calls.push([exe,...args]);if(fail?.test(exe))throw Error('falhou')},signal:new AbortController().signal,
    media:media||{file:'fonte.mp4',start:0,end:600,full:true},folder:'pasta',base:'base',mp4:'pasta/base.mp4',srt:'pasta/base.srt',c,keep,
    captionSegments:[{start:c.start,end:c.end,text:'Uma fala de teste'}],projectId:'22222222-2222-4222-8222-222222222222',
    input:{horizontal:false,burnSubtitles:true,...input,enhancements:{framing:'center',...input.enhancements}}});
  return JSON.parse(JSON.stringify({calls,written}));
}
const clip={id:1,start:20,end:50},full=[{start:0,end:30,outputStart:0}],pauses=[{start:0,end:8,outputStart:0},{start:12,end:30,outputStart:8}];
const cases={
  vertical:[clip,full],horizontal:[{...clip,format:'horizontal'},full],pausas:[clip,pauses],
  efeitos:[{...clip,effects:{speed:1.5,volume:150,look:'warm',videoIn:1,overlays:[{kind:'text',text:'Oi',start:22,end:30,x:50,y:50,size:5,color:'#ffffff',opacity:100,style:'plain'}]}},pauses],
  abertura:[{...clip,teaser:{start:30,end:35}},require(root+'/pilot').ranges(clip,{start:30,end:35})],
  enquadramento:[{...clip,layout:{...require(root+'/editor-layout').preset('split'),title:{text:'Título',x:.5,y:.06}}},full],
  rosto:[{...clip,faceTrack:[[20,.3,.5],[50,.7,.5]]},pauses],
  trecho:[clip,full,{media:{file:'parte.mp4',start:12,end:60}}],mudo:[clip,full,{input:{silentSource:true}}],
  quemFala:[clip,pauses,{reframe:true,input:{enhancements:{speakerReframe:true,speakerEngine:'talknet'}}}]
};
module.exports={commands,cases};
if(require.main===module)(async()=>{
  const out={};for(const [name,args] of Object.entries(cases))out[name]=await commands(...args);
  fs.writeFileSync(path.join(__dirname,'ffmpeg-070.json'),JSON.stringify(out,null,1)+'\n');
  for(const [n,v] of Object.entries(out))console.log(n,v.calls.length,JSON.stringify(v.calls[0]).length,Object.keys(v.written).join());
})();
