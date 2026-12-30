// Mostra a interface no navegador com dados falsos. Não abre projetos nem processa vídeos.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(process.argv[3]||path.join(__dirname,'..')),port=Number(process.argv[2])||4179;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png'};

function fakes(){
  window.__requests=[];window.__saves=[];
  const values={
    sessionToken:'previa',updateStatus:{phase:'idle'},
    getStorageSettings:{ollamaInstallDir:'C:\\Ollama',aiModelsDir:'C:\\Ollama\\modelos',modelsFollowInstall:true,videosDir:'C:\\Videos',trashOriginal:false},
    getAiPerformance:{profile:'light',cpuThreads:0,gpuMode:'auto',gpuLayers:20,contextTokens:8192,adaptiveContext:true,twoPassRanking:false},
    getVideoEnhancements:{memoryProfile:'Geral',transcriptionModel:'large-v3',framing:'center',speakerEngine:'talknet',pythonPath:'',advancedAiDir:'C:\\IA',autoPython:true},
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
http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),name=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(name.startsWith('api/')){
    const generate=url.pathname==='/api/generate',code=url.searchParams.get('code');
    let body=replies[url.pathname]||{};
    if(url.pathname==='/api/projects/list'&&/vazio=1/.test(req.headers.referer||''))body={projects:[],page:1,hasOlder:false};
    if(generate)body={error:'Prévia da interface.',...(code?{code}:{})};
    res.writeHead(generate?400:200,{'content-type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify(body));
  }
  if(!/^[\w-]+\.(html|js|css|png)$/.test(name)||!fs.existsSync(path.join(root,name))){res.writeHead(404);return res.end();}
  let data=fs.readFileSync(path.join(root,name));
  if(name==='index.html')data=data.toString().replace('<head>','<head><script>('+fakes+')()</script>');
  res.writeHead(200,{'content-type':types[path.extname(name)],'cache-control':'no-store'});
  res.end(data);
}).listen(port,'127.0.0.1',()=>console.log('Prévia em http://127.0.0.1:'+port));
