const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto');
const {projectStore}=require('./project-store');
const segments=Array.from({length:21600},(_,i)=>({start:i,end:i+.96,text:'Trecho de entrevista sobre jogos.'}));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cortes-bench-'));
const store=projectStore(dir);
function median(fn){let result;const times=[];for(let i=0;i<7;i++){const start=performance.now();result=fn();times.push(performance.now()-start)}return {ms:+times.sort((a,b)=>a-b)[3].toFixed(2),result}}
try{
for(let i=0;i<30;i++)store.save({version:1,id:randomUUID(),input:{},meta:{title:'Projeto '+i},segments:segments.slice(0,4000)});
store.list();
console.log('list',median(()=>store.list({metrics:true}).projects.length));
const index=fs.existsSync('./timeline-index.js')?require('./timeline-index'):null;
console.log('segments',median(()=>{let n=0;const data=segments.slice();for(let i=0;i<240;i++){const a=i*89,b=a+60;n+=(index?index.overlap(data,a,b):data.filter(s=>s.start<b&&s.end>a)).length}return n}));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
