'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const valid=v=>v && typeof v.backend==='string' && Array.isArray(v.cues) &&
 v.cues.length>0 && v.cues.every((c,i,a)=>typeof c.text==='string' && Number.isFinite(c.start)&&
 Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&(!i||a[i-1].start<=c.start));
function query(dir,fn){
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(path.join(dir,'speech-v1.sqlite'));
 try{
  db.exec('CREATE TABLE IF NOT EXISTS speech(id TEXT PRIMARY KEY, ts INTEGER NOT NULL, data TEXT NOT NULL)');
  db.prepare('DELETE FROM speech WHERE ts < ?').run(Date.now()-7*86400000);
  return fn(db);
 }finally{db.close()}
}
async function recognize(dir,file,dependencies,options,signal,compute){
 let id,hit;
 signal.throwIfAborted();
 try{
  const stamp=dependencies.map(p=>{const s=fs.statSync(p,{bigint:true});return [p,String(s.size),String(s.mtimeNs),String(s.ctimeNs)]});
  const h=crypto.createHash('sha256').update(JSON.stringify([1,stamp,options]));
  for await(const chunk of fs.createReadStream(file,{signal,highWaterMark:1024*1024}))h.update(chunk);
  id=h.digest('hex');
  const row=query(dir,db=>db.prepare('SELECT data FROM speech WHERE id=?').get(id));
  if(row)hit=JSON.parse(row.data);
 }catch{signal.throwIfAborted()}
 signal.throwIfAborted();
 if(valid(hit))return {...hit,cacheHit:true};
 const fresh=await compute();
 signal.throwIfAborted();
 if(id&&valid(fresh)){
  try{
   const data=JSON.stringify(fresh);
   if(Buffer.byteLength(data)<8*1024*1024)query(dir,db=>{
    db.prepare('INSERT OR REPLACE INTO speech VALUES(?,?,?)').run(id,Date.now(),data);
    db.exec('DELETE FROM speech WHERE id IN (SELECT id FROM speech ORDER BY ts DESC LIMIT -1 OFFSET 16)');
   });
  }catch{/* cache opcional */}
 }
 return fresh;
}
module.exports={recognize};
