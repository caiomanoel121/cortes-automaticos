'use strict';
// Sites change often and break older yt-dlp builds. When a download fails that way,
// the app fetches the current official build, checks its hash and tries once more.
const fs=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const BASE='https://github.com/yt-dlp/yt-dlp/releases/',MAX=120*2**20,WAIT=6*3600e3;
const hash=data=>createHash('sha256').update(data).digest('hex');
const LOGIN=/sign in to confirm|login required|private video|video unavailable|members-only/i;
const OLD=/unable to extract|(?:signature|nsig|n challenge)[^.]{0,60}(?:fail|error)|failed to (?:extract|parse|decrypt)|HTTP Error 40[03]|please report this issue|requested format is not available|unsupported url|confirm you are on the latest version/i;
const outdated=text=>!LOGIN.test(String(text))&&OLD.test(String(text));

function create({folder,bundled}){
  const exe=path.join(folder,'yt-dlp.exe'),record=path.join(folder,'yt-dlp.json');
  let checked=0,running=null;
  const stamp=()=>{try{const {size,mtimeMs}=fs.statSync(bundled());return size+'-'+Math.round(mtimeMs)}catch{return ''}};
  function current(){
    try{
      const saved=JSON.parse(fs.readFileSync(record,'utf8'));
      // A newer app may ship a newer yt-dlp, so a copy made for another package is ignored.
      if(saved.bundled===stamp()&&fs.statSync(exe).size===saved.size)return exe;
    }catch{}
    return bundled();
  }
  async function download({fetch=globalThis.fetch,signal}){
    const limit=ms=>AbortSignal.any([AbortSignal.timeout(ms),...(signal?[signal]:[])]);
    const latest=await fetch(BASE+'latest',{redirect:'manual',signal:limit(15000)});
    const tag=(latest.headers.get('location')||'').match(/^https:\/\/github\.com\/yt-dlp\/yt-dlp\/releases\/tag\/([\w.-]{1,40})$/)?.[1];
    if(!tag)return null;
    const get=async(name,ms)=>{
      const answer=await fetch(BASE+'download/'+tag+'/'+name,{signal:limit(ms)});
      if(!answer.ok||Number(answer.headers.get('content-length'))>MAX)throw Error('Download recusado.');
      return Buffer.from(await answer.arrayBuffer());
    };
    const expected=(await get('SHA2-256SUMS',15000)).toString('utf8').match(/^([0-9a-f]{64})\s+\*?yt-dlp\.exe$/mi)?.[1].toLowerCase();
    if(!expected||hash(fs.readFileSync(current()))===expected)return null;
    const data=await get('yt-dlp.exe',180000);
    if(hash(data)!==expected)return null;
    fs.mkdirSync(folder,{recursive:true});
    const part=exe+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(part,data);
      fs.rmSync(record,{force:true});
      fs.renameSync(part,exe);
      fs.writeFileSync(record,JSON.stringify({version:tag,size:data.length,bundled:stamp()}));
    }finally{fs.rmSync(part,{force:true})}
    return exe;
  }
  function update(options={}){
    if(running)return running;
    if(Date.now()-checked<WAIT)return Promise.resolve(null);
    checked=Date.now();
    running=download(options).catch(()=>null).finally(()=>{running=null});
    return running;
  }
  async function attempt(run,options={}){
    const used=current();
    try{return await run(used)}
    catch(error){
      options.signal?.throwIfAborted();
      if(!outdated(error.message))throw error;
      options.onUpdate?.();
      const fresh=await update(options);
      options.signal?.throwIfAborted();
      if(!fresh||fresh===used)throw error;
      return run(fresh);
    }
  }
  return {current,update,attempt};
}
module.exports={create,outdated};
