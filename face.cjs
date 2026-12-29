'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {spawn} = require('node:child_process');
const assets = path.join(__dirname,'face-assets');
const hash = '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4';
const valid = data => createHash('sha256').update(data).digest('hex') === hash;
let loaded;
async function prepare() {
  const dir = path.join(process.env.CORTES_APP_DATA,'face');
  const model = path.join(dir,'yunet.onnx');
  await fs.mkdir(dir,{recursive:true});
  const current = await fs.readFile(model).catch(e => {
    if (e.code !== 'ENOENT') throw e;
    return Buffer.alloc(0);
  });
  if (!valid(current)) {
    const bytes = await fs.readFile(path.join(assets,'yunet.onnx'));
    if (!valid(bytes)) throw Error('Falha de integridade do YuNet.');
    const temp = model+'.'+randomUUID();
    await fs.writeFile(temp,bytes);
    await fs.rename(temp,model);
  }
  return model;
}

const clamp = n => Math.max(0,Math.min(1,n));
const size = 640, pixels = size*size;
// Sample luminance in mouth coordinates, using the nose as a motion control.
function patches(frame,k) {
  const dx=k[8]-k[6], dy=k[9]-k[7];
  if (!(Math.hypot(dx,dy)>=9)) return null;
  const values=[];
  for (const [cx,cy] of [[(k[6]+k[8])/2,(k[7]+k[9])/2],[k[4],k[5]]]) {
    const start=values.length;
    let sum=0;
    for(let j=-3;j<=3;j++) for(let i=-6;i<=6;i++) {
      const x=Math.round(cx+(dx*i-dy*j)/12);
      const y=Math.round(cy+(dy*i+dx*j)/12);
      if (!(x>=0 && y>=0 && x<size && y<size)) return null;
      const p=(y*size+x)*3;
      const luma=(frame[p]+2*frame[p+1]+frame[p+2])/4;
      values.push(luma);
      sum+=luma;
    }
    for(let i=start;i<values.length;i++) values[i]-=sum/(values.length-start);
  }
  return values;
}

function motion(a,b) {
  if(!a || !b) return 0;
  const n=a.length/2;
  let lips=0,nose=0;
  for(let i=0;i<n;i++) {
    lips+=Math.abs(a[i]-b[i]);
    nose+=Math.abs(a[i+n]-b[i+n]);
  }
  return Math.max(0,Math.min(25,(lips-nose)/n));
}

function speakers(frames,levels,fps) {
  let tracks=[], active, pending, onset=[];
  const points=[];
  for(const [i,row] of frames.entries()) {
    tracks=tracks.filter(t=>i-t.seen<=Math.ceil(fps*.4));

    // Resolve closest pairs first, before smoothing changes any coordinates.
    const pairs=[];
    for(const face of row) for(const t of tracks) {
      if(Math.abs(Math.log(t.r/face.r))>.45) continue;
      const d=Math.hypot(t.rawX-face.x,t.rawY-face.y);
      if(d<Math.min(.15,1.3*face.r)) pairs.push({face,t,d});
    }
    const matches=new Map(), taken=new Set();
    for(const {face,t} of pairs.sort((a,b)=>a.d-b.d)) {
      if(matches.has(face) || taken.has(t)) continue;
      matches.set(face,t);
      taken.add(t);
    }
    const visible=[];
    for(const face of row) {
      let best=matches.get(face);
      if(!best) {
        best={x:face.x,y:face.y,score:0};
        tracks.push(best);
      }
      if(best.seen!==i-1 || !face.patch || !best.patch) best.score=0;
      const moving=best.seen===i-1 && levels[i]>.005 ? motion(best.patch,face.patch) : 0;
      const voiced=levels[i]>.005;
      best.score=voiced ? .55*best.score+.45*moving : 0;
      const weight=best.seen===i-1 ? .3 : 0;
      best.x=weight*best.x+(1-weight)*face.x;
      best.y=weight*best.y+(1-weight)*face.y;
      best.rawX=face.x;
      best.rawY=face.y;
      Object.assign(best,{r:face.r,seen:i,patch:face.patch,moving});
      visible.push(best);
    }
    // Require fresh confirmation after silence or loss of the active mouth.
    if(active && (!(levels[i]>.005) || active.seen!==i || !active.patch)) active=null;
    // A stopped mouth cannot compete on stale evidence. Require agreement
    // between current and smoothed motion when several mouths are moving.
    const moving=visible.filter(t=>t.moving>=1);
    const first=moving.sort((a,b)=>b.score-a.score)[0];
    if(!first || first.score<3 || moving.some(t=>t!==first &&
       (first.score<t.score*1.3 || first.moving<t.moving*1.3))) {
      pending=null;
      onset=[];
      continue;
    }
    const point=[i/fps,first.x,first.y];
    if(first!==active) {
      if(pending!==first) onset=[];
      pending=first;
      onset.push(point);
      if(onset.length<(active?3:2)) continue;
      // Keep each original position, never interpolate across a break.
      active=first;
      points.push(...onset);
    } else {
      points.push(point);
    }
    pending=null;
    onset=[];
  }
  // Keep the endpoint and stay within normalizeFaceTrack's 2001-point limit.
  if(points.length<=2001) return points;
  return Array.from({length:2001},(_,i)=>points[Math.round(i*(points.length-1)/2000)]);
}

// The editor interpolates between points. Across a break, stay on the last
// speaker and cut to a distant one instead of panning through empty space.
function hold(points,fps) {
  const held=[];
  for(const p of points) {
    const q=held.at(-1);
    if(q && p[0]-q[0]>1.5/fps && Math.hypot(p[1]-q[1],p[2]-q[2])>.08)
      held.push([p[0]-.5/fps,q[1],q[2]]);
    held.push(p);
  }
  return held.length<=2001 ? held : points;
}

const nativeMeter=[path.join(__dirname,'speech.exe'),path.join(__dirname,'desktop/target/release/speech.exe')]
  .find(file=>require('node:fs').existsSync(file));
// Decode the same interval as video, preserving gaps and delayed audio.
async function audioLevels({file,from,to,ffmpeg,signal,meter=nativeMeter},fps) {
  const child=spawn(ffmpeg,['-nostdin','-loglevel','error','-ss',String(from),'-i',file,
    '-t',String(to-from),'-vn','-ac','1','-af',
    'aresample=8000:async=1:first_pts=0,highpass=f=120,lowpass=f=3400','-f','s16le','pipe:1'],
    {windowsHide:true,stdio:['ignore','pipe','ignore']});
  const closed=new Promise(resolve=>{
    child.once('error',resolve);
    child.once('close',resolve);
  });
  const abort=()=>child.kill();
  signal?.addEventListener('abort',abort,{once:true});
  if(fps===8 && meter){
    const reader=spawn(meter,['--levels'],{windowsHide:true,stdio:['pipe','pipe','ignore'],signal});
    const done=new Promise((resolve,reject)=>{
      reader.once('error',reject);
      reader.once('close',code=>code===0?resolve():reject(Error('Falha ao medir o áudio local.')));
    });
    const chunks=[];
    reader.stdout.on('data',data=>chunks.push(data));
    try{
      const [,code]=await Promise.all([require('node:stream/promises').pipeline(child.stdout,reader.stdin,{signal}),closed,done]);
      signal?.throwIfAborted();
      if(code instanceof Error)throw code;
      return code===0?JSON.parse(Buffer.concat(chunks).toString('utf8')):[];
    }catch(error){
      if(signal?.aborted)throw error;
    }finally{
      signal?.removeEventListener('abort',abort);
      if(child.exitCode===null)child.kill();
      if(reader.exitCode===null)reader.kill();
    }
    // The helper failed. Measure again with the JavaScript reader.
    return audioLevels({file,from,to,ffmpeg,signal,meter:null},fps);
  }
  const levels=[];
  let low, sum=0, count=0;
  try {
    for await(const chunk of child.stdout) {
      signal?.throwIfAborted();
      for(const byte of chunk) {
        if(low===undefined) {low=byte;continue;}
        const sample=((byte<<24)>>16)+low;
        low=undefined;
        sum+=sample*sample;
        if(++count===8000/fps) {
          levels.push(Math.sqrt(sum/count)/32768);
          count=sum=0;
        }
      }
    }
    const code=await closed;
    signal?.throwIfAborted();
    if(code instanceof Error) throw code;
    return code===0 ? levels : [];
  } finally {
    signal?.removeEventListener('abort',abort);
    if(child.exitCode===null) child.kill();
  }
}

async function detect(frame,input,session,automatic) {
  const data=input.data;
  for (let i=0;i<pixels;i++) {
    data[i] = frame[i*3];
    data[i+pixels] = frame[i*3+1];
    data[i+pixels*2] = frame[i*3+2];
  }
  const out = await session.run({input});
  const faces = [];
  for (const stride of [8,16,32]) {
    const cls = out['cls_'+stride].data, obj = out['obj_'+stride].data;
    const box = out['bbox_'+stride].data, width = size/stride;
    for (let i=0;i<cls.length;i++) {
      const score = Math.sqrt(clamp(cls[i])*clamp(obj[i]));
      if (score < 0.65) continue;
      const x = clamp((i%width+box[i*4])/width);
      const y = clamp((Math.floor(i/width)+box[i*4+1])/width);
      const k=automatic && Array.from(out['kps_'+stride].data.subarray(i*10,i*10+10),
        (v,j)=>stride*(v+(j%2?Math.floor(i/width):i%width)));
      faces.push({x,y,score,k,r:Math.exp(box[i*4+2])/width/2});
    }
  }
  const sorted=faces.sort((a,b)=>b.score-a.score).slice(0,64);
  if(!automatic) return sorted;
  const unique=[];
  for(const face of sorted) {
    if(unique.some(t=>Math.hypot(t.x-face.x,t.y-face.y)<face.r)) continue;
    const patch=patches(frame,face.k);
    if(patch) unique.push({x:face.x,y:face.y,r:face.r,patch:Float32Array.from(patch)});
  }
  return unique;
}
function follow(frames,anchor,fps) {
  if(!frames.length) return [];
  const start = Math.min(frames.length-1,Math.round(anchor.time*fps));
  const points = [];
  for (const direction of [1,-1]) {
    let last = anchor, misses = 0;
    for (let i=start;i>=0 && i<frames.length;i+=direction) {
      let best, cost = Infinity;
      for (const face of frames[i]) {
        const distance = Math.hypot(face.x-last.x,face.y-last.y);
        if (distance > Math.max(.13,Math.min(.3,face.r*2))) continue;
        const rank = distance + .15*(1-face.score);
        if (rank < cost) { cost = rank; best = face; }
      }
      if (!best) {
        if (++misses > fps) break;
        continue;
      }
      misses = 0;
      const smooth = (a,b) => .25*a+.75*b;
      last = {x:smooth(last.x,best.x),y:smooth(last.y,best.y)};
      if (direction===1 || i!==start) points.push([i/fps,last.x,last.y]);
    }
  }
  return points.sort((a,b)=>a[0]-b[0]);
}
async function track({file,from,to,anchor,ffmpeg,signal}) {
  signal?.throwIfAborted();
  if (![from,to].every(Number.isFinite)||from<0||to<=from) throw Error('Intervalo inválido.');
  if (anchor!=null && (![from,to,anchor?.time,anchor?.x,anchor?.y].every(Number.isFinite) ||
      from<0 || to<=from || anchor.time<0 || anchor.time>to-from ||
      anchor.x!==clamp(anchor.x) || anchor.y!==clamp(anchor.y))) throw Error('Âncora ou intervalo inválido.');
  const fps = anchor ? 4 : 8;
  const levels=anchor ? null : await audioLevels({file,from,to,ffmpeg,signal},fps);
  if(levels && !levels.some(level=>level>.005)) return [];
  const model = await prepare();
  const ort = require('./face-assets/runtime/node_modules/onnxruntime-node');
  loaded ||= ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:2})
    .catch(error=>{loaded=null;throw error;});
  const session = await loaded;
  signal?.throwIfAborted();
  // One tensor per request. Each inference finishes before the next refill.
  const input=new ort.Tensor(new Float32Array(3*pixels),[1,3,size,size]);
  const child = spawn(ffmpeg,['-nostdin','-loglevel','error','-ss',String(from),'-i',file,
    '-t',String(to-from),'-an','-vf','fps='+fps+',scale=640:640','-pix_fmt','bgr24','-f','rawvideo','pipe:1'],
    {windowsHide:true,stdio:['ignore','pipe','ignore']});
  const closed = new Promise(resolve=>{
    child.once('error',resolve);
    child.once('close',resolve);
  });
  const abort = () => child.kill();
  signal?.addEventListener('abort',abort,{once:true});
  const frame = Buffer.allocUnsafe(pixels*3), frames = [];
  let used = 0;
  try {
    for await (const chunk of child.stdout) {
      signal?.throwIfAborted();
      for (let pos=0;pos<chunk.length;) {
        const count = chunk.copy(frame,used,pos);
        pos += count;
        used += count;
        if (used===frame.length) {
          // Lip motion needs the previous frame, including at speech onset.
          const i=frames.length;
          const needed=anchor || levels[i]>.005 || levels[i+1]>.005;
          frames.push(needed ? await detect(frame,input,session,!anchor) : []);
          used = 0;
        }
      }
    }
    const code = await closed;
    signal?.throwIfAborted();
    if (code!==0 || used) throw Error('Falha ao extrair quadros com FFmpeg.');
    return anchor ? follow(frames,anchor,fps) : hold(speakers(frames,levels,fps),fps);
  } finally {
    signal?.removeEventListener('abort',abort);
    if (child.exitCode===null) child.kill();
  }
}
module.exports = {prepare,track,patches,speakers,hold,audioLevels};
