'use strict';
// Measures clip choice with the app's own code and a local model, over invented transcripts.
// node scripts/cut-quality.cjs <app folder> <ollama url> <model> <result.json> [A|B|C|all] [seconds|auto] [normal|maximum]
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module');
const [appArg,url,model,out,part='all',seconds='45',mode='normal']=process.argv.slice(2),root=path.resolve(appArg),automatic=seconds==='auto',duration=automatic?45:Number(seconds);
const OUT=path.resolve(out);
const lines=fs.readFileSync(path.join(__dirname,'cut-quality/roteiros.txt'),'utf8').split(/\r?\n/).filter(l=>l&&!l.startsWith('#'));
const blocks={},videos=[];let block;
for(const line of lines){
  if(line[0]==='@'){const [id,topic]=line.slice(1).split(' ');block=blocks[id]={id,topic,rows:[]}}
  else if('=~'.includes(line[0])){const order=line.slice(2).split(' ');videos.push(Object.assign(order,{set:line[0]==='~'?'C':order[0].includes('B')||order[0][0]==='B'?'B':'A'}))}
  else{const mark=/^[[\]] /.test(line)?line[0]:'';block.rows.push({text:mark?line.slice(2):line,mark})}
}
// Speech recognition breaks long sentences, so the fixture does the same.
function build(order){
  const segments=[],spans=[];let t=1;
  for(const id of order){
    const span={id,good:id[0]!=='F'};
    for(const {text,mark} of blocks[id].rows){
      const words=text.split(' '),parts=words.length>9?[words.slice(0,Math.ceil(words.length/2)),words.slice(Math.ceil(words.length/2))]:[words];
      parts.forEach((p,i)=>{const piece=p.join(' '),length=Math.max(.8,piece.length/13);segments.push({start:+t.toFixed(2),end:+(t+length).toFixed(2),text:piece});
        if(mark==='['&&!i)span.start=+t.toFixed(2);t+=length+.12;if(mark===']'&&i===parts.length-1)span.end=segments.at(-1).end});
      t+=.2;
    }
    span.start??=segments.find(s=>s.start>=(spans.at(-1)?.end??0)).start;span.end??=segments.at(-1).end;t+=.5;spans.push(span);
  }
  return {segments,spans,total:+t.toFixed(2)};
}
const data=fs.mkdtempSync(path.join(os.tmpdir(),'cut-quality-'));
Object.assign(process.env,{CORTES_APP_DATA:data,CORTES_PORT:'0',CORTES_EMBEDDED:'1',CORTES_VIDEOS_DIR:path.join(data,'videos')});
globalThis.CORTES_SESSION_TOKEN='medicao';process.chdir(root);
// Equal requests reuse the saved answer, so a change after the model step is compared in seconds.
const cache=path.join(path.dirname(OUT),'respostas');fs.mkdirSync(cache,{recursive:true});
const real=globalThis.fetch;let asked=0;
globalThis.fetch=async(target,options)=>{
  if(!String(target).endsWith('/api/chat'))return real(target,options);
  const saved=path.join(cache,require('node:crypto').createHash('sha256').update(options.body).digest('hex')+'.json');
  if(!fs.existsSync(saved)){const answer=await real(target,options);asked++;if(!answer.ok)return answer;fs.writeFileSync(saved,await answer.text())}
  return new Response(fs.readFileSync(saved),{headers:{'content-type':'application/json'}});
};
const file=path.join(root,'server.js'),load=Module.prototype._compile;
Module.prototype._compile=function(code,name){return load.call(this,name===file?code+`
;server.cutQuality=(record,options)=>{OLLAMA_URL=${JSON.stringify(url)};return analyzeProject(record,options)};`:code,name)};
const server=require(file);
const overlap=(a,b)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
(async()=>{
  const rows=[];
  for(const [v,order] of videos.entries()){
    const set=order.set;if(part!=='all'&&part!==set)continue;
    const {segments,spans,total}=build(order),started=Date.now(),wanted=spans.filter(s=>s.good).length;
    const record={id:'v'+v,meta:{title:'Vídeo de teste'},segments,sourceDuration:total,input:{fixed:!automatic,duration,count:automatic?'max':set==='C'?3:wanted,...(automatic?{contextRange:{min:15,max:180,long:false}}:{}),
      quality:{mode},ai:{provider:'ollama',model,plannedContext:mode==='maximum'?8192:4096},enhancements:{recognitionCleanup:true,diverse:false},signals:{}}};
    let clips=[],error;
    try{clips=(await server.cutQuality(record,{examples:[],signal:new AbortController().signal,seed:7,checkpoint:null,progress(){},withLearning:false})).proposals}catch(e){error=e.message}
    const got=new Set(),list=clips.map(c=>{
      const main=spans.slice().sort((a,b)=>overlap(c,b)-overlap(c,a))[0],inside=segments.filter(s=>s.end>c.start+.05&&s.start<c.end-.05),i=segments.indexOf(inside[0]),n=segments.indexOf(inside.at(-1));
      const ends=s=>/[.!?…]$/.test(s.text),good=main.good;
      const r={start:c.start,end:c.end,story:main.id,good,cleanStart:Math.abs(segments[i].start-c.start)<.3&&(!i||ends(segments[i-1])),cleanEnd:c.end>=segments[n].end-.1&&ends(segments[n]),
        setup:good&&c.start<=main.start+.1,payoff:good&&c.end>=main.end-.1,extra:+(1-overlap(c,main)/(c.end-c.start)).toFixed(2),score:c.score,title:c.title,description:c.description,grounding:c.grounding};
      r.complete=r.setup&&r.payoff&&r.cleanStart&&r.cleanEnd&&r.extra<=.2;if(good)got.add(main.id);return r;
    });
    rows.push({video:v+1,set,wanted,found:got.size,error,ms:Date.now()-started,clips:list});
  }
  const all=rows.flatMap(r=>r.clips),pct=f=>all.length?Math.round(100*all.filter(f).length/all.length):0,sum=k=>rows.reduce((a,r)=>a+r[k],0);
  const summary={modelo:model,perguntas:asked,parte:part,segundos:automatic?'auto':duration,cortes:all.length,historias:sum('found')+'/'+sum('wanted'),momentoFraco:all.filter(c=>!c.good).length,comecoLimpo:pct(c=>c.cleanStart),fimLimpo:pct(c=>c.cleanEnd),
    comecoDaHistoria:pct(c=>c.setup),desfecho:pct(c=>c.payoff),completos:pct(c=>c.complete),sobraMedia:Math.round(100*all.reduce((a,c)=>a+c.extra,0)/(all.length||1)),tituloGenerico:all.filter(c=>/^(Trecho d|Em foco)/.test(c.title)).length,segPorVideo:+(sum('ms')/rows.length/1000).toFixed(1),erros:rows.filter(r=>r.error).map(r=>r.error)};
  fs.writeFileSync(OUT,JSON.stringify({summary,rows},null,1));console.log(JSON.stringify(summary));
  server.close?.();fs.rmSync(data,{recursive:true,force:true});process.exit(0);
})();
