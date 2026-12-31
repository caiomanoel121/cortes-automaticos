// Mostra a interface no navegador com dados falsos. Não abre projetos nem processa vídeos.
// Uso: node scripts/preview-ui.cjs [porta] [pasta] ; PREVIA_VIDEO=arquivo.mp4 toca um vídeo de teste no editor.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[3]||path.join(__dirname,'..')),port=Number(process.argv[2])||4179;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'};

function fakes(){
  window.__requests=[];window.__saves=[];
  const values={
    sessionToken:'previa',updateStatus:{phase:'idle'},
    getStorageSettings:{ollamaInstallDir:'C:\\Ollama',aiModelsDir:'C:\\Ollama\\modelos',modelsFollowInstall:true,videosDir:'C:\\Videos',trashOriginal:false},
    getAiPerformance:{profile:'light',cpuThreads:0,gpuMode:'auto',gpuLayers:20,contextTokens:8192,adaptiveContext:true,twoPassRanking:false},
    getVideoEnhancements:{memoryProfile:'Geral',transcriptionModel:'auto',framing:'center',speakerEngine:'talknet',pythonPath:'',advancedAiDir:'C:\\IA',autoPython:true},
    maintenance:{missing:[],thumbnailBytes:0,free:9e10,limit:0},
  };
  window.cortesSecure=new Proxy({},{get:(_,name)=>name==='then'?undefined:async(...args)=>{
    if(/^save/.test(name)){
      window.__saves.push({name,args});
      if(window.__failSave===name)throw Error('Espere o processamento atual terminar antes de alterar as pastas.');
      if(name==='saveTrashOriginal')return args[0];
      return structuredClone(args[0]??{});
    }
    return structuredClone(values[name]??{});
  }});
  const real=window.fetch;
  window.labCall=async(action,args)=>{
    if(action==='report'){const s=window.__report||={on:false,videos:[{title:'GTA 6, iate de ouro',result:'Falhou ao escolher os cortes, 31 min'},{title:'Live de sábado',result:'5 cortes prontos, 12 min'}]};if(args[0]==='turn')s.on=args[1];if(args[0]==='clear')s.videos=[];return args[0]==='full'?JSON.stringify({version:'0.14.0',videos:s.videos},null,1):{on:s.on,pc:'AMD Ryzen 3 3200G, 16 GB, NVIDIA GeForce GTX 1650',videos:s.videos};}
    if(action==='speechPlan'){const chosen=args[0]==='auto'?null:args[0];return {chosen,using:chosen||'rapida',ask:!chosen,hardware:'NVIDIA GeForce GTX 1650 com 4 GB',options:[{id:'large-v3',recommended:false,minutes:24},{id:'rapida',recommended:true,minutes:5}]};}
    if(action!=='modelPlan')return {phase:'idle',results:[],hardware:{}};
    const big={id:'qwen3.5:35b-a3b',quant:'Q4_K_M',bytes:22.07e9},small={id:'qwen3.5:9b',quant:'Q4_K_M',bytes:6.6e9,installed:true};
    const it=args[0]==='maximum'?big:small;
    return {manual:false,model:it.id,quant:it.quant,catalog:[small,big],pair:{normal:small,maximum:big},hardware:'32 GB de memória e Radeon RX 5700 XT',memoryGB:7.3,context:8192,backend:'Vulkan',reason:'Escolhida pelo tamanho que cabe na memória deste PC.'};
  };
  window.fetch=(url,options)=>{
    if(options?.method==='POST'&&options.body)window.__requests.push({url:String(url),body:JSON.parse(options.body)});
    return real(url,options);
  };
}
const projects=[['a','Live de sábado','review'],['b','Podcast com convidados','done']].map(([id,title,state],i)=>
  ({id,title,state,clips:4+i,count:4+i,updatedAt:new Date(2026,11,28-i).toISOString(),date:new Date(2026,11,28-i).toISOString()}));
const replies={
  '/api/status':{ready:true,job:null},
  '/api/ai/config':{provider:'ollama',apiEndpoint:'https://api.openai.com/v1',apiModel:''},
  '/api/ollama/status':{available:true,selectedInstalled:true,selectedModel:'qwen3.5:9b',models:['qwen3.5:9b']},
  '/api/projects/list':{projects,page:1,hasOlder:false},
  '/api/projects/pilot-history':{items:[]},'/api/queue':{items:[],running:false},
};
const track=(id,name,kind,start,end,linked)=>({id,asset:'11111111-1111-4111-8111-111111111111',name,kind,hasAudio:true,start,end,offset:0,x:.05,y:.05,w:.4,h:.4,opacity:1,volume:1,hidden:false,locked:false,muted:false,linked});
const cut=(id,title,start,end,extra)=>({id,title,start,end,selected:true,exported:false,format:'vertical',reason:'A fala tem começo, meio e fim.',score:82,warnings:{},...extra});
const draft={id:'previa',title:'Live de sábado',duration:600,horizontal:false,hasFullVideo:true,canGenerateMore:true,canSkipPauses:true,learning:false,discardReasons:{},memoryProfile:'Geral',whisperAlignment:true,
  globalTracks:[track('g1','Trilha de fundo','audio',2,30,false)],
  clips:[cut(1,'O erro que quase acabou com a live',40,75,{pieces:[{id:'a',start:40,end:52},{id:'b',start:55,end:75},{id:'c',start:41,end:44}],
      effects:{overlays:[{kind:'text',text:'Olha isso',style:'hook',start:41,end:44,x:50,y:20,toX:50,toY:20,size:7,color:'#ffffff',opacity:100,animate:false}]},
      tracks:[track('t1','Música animada','audio',0,20,false)],markers:[{id:'m1',time:60,label:''}]}),
    cut(2,'A melhor jogada da noite',120,150,{format:'horizontal'}),cut(3,'Resposta para quem está começando',300,341,{exported:true})]};
const saved=[];
const cues=(from,to)=>Array.from({length:Math.floor((to-from)/3)},(_,i)=>({id:i,start:from+i*3,end:from+i*3+2.6,original:['Olha o que aconteceu aqui','eu não esperava por isso','e foi assim que terminou'][i%3]}));
const body=req=>new Promise(done=>{let s='';req.on('data',c=>s+=c).on('end',()=>{try{done(JSON.parse(s))}catch{done({})}})});
http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),name=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(name.startsWith('api/')){
    const generate=url.pathname==='/api/generate',code=url.searchParams.get('code');
    let reply=replies[url.pathname]||{};
    if(url.pathname==='/api/projects/list'&&/vazio=1/.test(req.headers.referer||''))reply={projects:[],page:1,hasOlder:false};
    if(/^\/api\/projects\/(editor|manual)$/.test(url.pathname))reply={draft};
    if(url.pathname==='/api/review/original'&&process.env.PREVIA_VIDEO){
      const size=fs.statSync(process.env.PREVIA_VIDEO).size,[,from=0,to]=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'')||[],last=to?Math.min(Number(to),size-1):size-1;
      res.writeHead(206,{'content-type':'video/mp4','accept-ranges':'bytes','content-range':'bytes '+from+'-'+last+'/'+size,'content-length':last-from+1});
      return fs.createReadStream(process.env.PREVIA_VIDEO,{start:Number(from),end:last}).on('error',()=>res.destroy()).pipe(res);
    }
    const cuts=/^\/api\/projects\/(move-cut|split|join-cut|delete-cut)$/.exec(url.pathname);
    if(cuts){
      const store=require('../project-store'),b=await body(req),at=draft.clips.findIndex(c=>c.id===b.clipId);
      try{
        if(cuts[1]==='move-cut')draft.clips=store.moveSelection(draft.clips,b.clipId,b.step);
        if(cuts[1]==='split')draft.clips.splice(at,1,...store.splitSelection(draft.clips[at],b.at,Math.max(...draft.clips.map(c=>c.id))+1,b.pieceId));
        if(cuts[1]==='join-cut')draft.clips.splice(at,2,store.joinSelections(draft.clips[at],draft.clips[at+1]));
        if(cuts[1]==='delete-cut')draft.clips.splice(at,1);
        reply={draft:{...draft,currentClipId:b.clipId}};
      }catch(error){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({error:error.message}));}
    }
    if(url.pathname==='/api/editor/templates'){const b=req.method==='POST'?await body(req):{};if(b.remove)saved.splice(saved.findIndex(i=>i.id===b.remove),1);else if(b.name)saved.push({...b,id:'m'+Date.now()});reply={items:saved};}
    if(url.pathname==='/api/projects/clip-audio')reply={asset:'11111111-1111-4111-8111-111111111111',offset:40};
    if(url.pathname==='/api/projects/captions'){const {from,to}=await body(req);const list=cues(from,to);reply={cues:list,words:list.flatMap(c=>c.original.split(' ').map((text,i,all)=>({text,start:c.start+i*2.6/all.length,end:c.start+(i+.8)*2.6/all.length})))};}
    if(/waveform$|track-peaks$/.test(url.pathname))reply={peaks:Array.from({length:200},(_,i)=>Math.abs(Math.sin(i/7))*.8+.1)};
    if(generate)reply={error:'Prévia da interface.',...(code?{code}:{})};
    res.writeHead(generate?400:200,{'content-type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify(reply));
  }
  if(!/^[\w-]+\.(html|js|css|png)$/.test(name)||!fs.existsSync(path.join(root,name))){res.writeHead(404);return res.end();}
  let data=fs.readFileSync(path.join(root,name));
  if(name==='index.html')data=data.toString().replace('<head>','<head><script>('+fakes+')()</script>');
  res.writeHead(200,{'content-type':types[path.extname(name)],'cache-control':'no-store'});
  res.end(data);
}).listen(port,'127.0.0.1',()=>console.log('Prévia em http://127.0.0.1:'+port));
