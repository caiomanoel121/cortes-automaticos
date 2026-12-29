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
async function detect(frame,ort,session) {
  const data = new Float32Array(3*pixels);
  for (let i=0;i<pixels;i++) {
    data[i] = frame[i*3];
    data[i+pixels] = frame[i*3+1];
    data[i+pixels*2] = frame[i*3+2];
  }
  const out = await session.run({input:new ort.Tensor(data,[1,3,size,size])});
  const faces = [];
  for (const stride of [8,16,32]) {
    const cls = out['cls_'+stride].data, obj = out['obj_'+stride].data;
    const box = out['bbox_'+stride].data, width = size/stride;
    for (let i=0;i<cls.length;i++) {
      const score = Math.sqrt(clamp(cls[i])*clamp(obj[i]));
      if (score < 0.65) continue;
      const x = clamp((i%width+box[i*4])/width);
      const y = clamp((Math.floor(i/width)+box[i*4+1])/width);
      faces.push({x,y,score,r:Math.exp(box[i*4+2])/width/2});
    }
  }
  return faces.sort((a,b)=>b.score-a.score).slice(0,64);
}
function follow(frames,anchor,fps) {
  if(!anchor){
    const i=frames.findIndex(row=>row.length);
    if(i<0)return [];
    anchor={time:i/fps,x:frames[i][0].x,y:frames[i][0].y};
  }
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
  const model = await prepare();
  const ort = require('./face-assets/runtime/node_modules/onnxruntime-node');
  loaded ||= ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:2})
    .catch(error=>{loaded=null;throw error;});
  const session = await loaded;
  signal?.throwIfAborted();
  const fps = 4;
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
          frames.push(await detect(frame,ort,session));
          used = 0;
        }
      }
    }
    const code = await closed;
    signal?.throwIfAborted();
    if (code!==0 || used) throw Error('Falha ao extrair quadros com FFmpeg.');
    return follow(frames,anchor,fps);
  } finally {
    signal?.removeEventListener('abort',abort);
    if (child.exitCode===null) child.kill();
  }
}
module.exports = {prepare,track};
