'use strict';
const path = require('node:path');
const {spawn} = require('node:child_process');
const engine = require('./engine-path');
const assets = path.join(engine.root,'face-assets');
const size = 640, pixels = size*size, shots = 8;
const clamp = n => Math.max(0,Math.min(1,n));
const median = list => list.sort((a,b)=>a-b)[list.length>>1];

// Rosto pequeno, no lado do canto escolhido, parado no mesmo lugar na maioria dos quadros.
function choose(facesPerFrame,corner) {
  const rows=facesPerFrame.map(row=>row.filter(f=>{
    const x=corner[1]==='r' ? 1-f.x : f.x, y=corner[0]==='b' ? 1-f.y : f.y;
    return x<.4 && y<.5 && f.w<=.2 && f.h<=.32;
  }));
  let best=null;
  for(const seed of rows.flat()) {
    const group=[];
    rows.forEach((row,frame)=>{
      let near=null, cost=1;
      for(const f of row) {
        const d=Math.hypot((f.x-seed.x)/seed.w,(f.y-seed.y)/seed.h), ratio=f.w/seed.w;
        if(d<cost && ratio>.6 && ratio<1.65) { near=f; cost=d; }
      }
      if(near) group.push({frame,f:near});
    });
    if(group.length*2<=rows.length || group.length<3) continue;
    if(!best || group.length>best.group.length || (group.length===best.group.length && seed.w>best.seed.w)) best={group,seed};
  }
  if(!best) return null;
  const mid=key=>median(best.group.map(g=>g.f[key]));
  return {x:mid('x'),y:mid('y'),w:mid('w'),h:mid('h'),frames:best.group.map(g=>g.frame)};
}

// Quanto cada ponto muda de um quadro para o outro: o jogo muda, o quarto não.
function change(frames) {
  const {width,height}=frames[0], out=new Float32Array(width*height);
  for(let k=1;k<frames.length;k++) {
    const a=frames[k-1].data, b=frames[k].data;
    for(let i=0;i<out.length;i++) out[i]+=Math.abs(a[i]-b[i])/(frames.length-1);
  }
  return out;
}

// Linhas verticais que ficam no mesmo lugar em todos os quadros. Para as horizontais, a imagem entra girada.
// at(linha,de,ate): parte da linha com borda fixa e parte com movimento só do lado de fora.
function lines(frames,moved,width,height,get) {
  const fixed=new Int32Array((width+1)*(height+1)), active=new Int32Array((width+1)*(height+1));
  const need=Math.ceil(frames.length*.6), stride=width+1;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    let hits=0;
    if(x>0) for(const f of frames) if(Math.abs(f.data[get(x,y)]-f.data[get(x-1,y)])>6 ||
      (x+1<width && Math.abs(f.data[get(x+1,y)]-f.data[get(x-1,y)])>12)) hits++;
    fixed[(y+1)*stride+x]=fixed[y*stride+x]+(hits>=need ? 1 : 0);
    active[(y+1)*stride+x]=active[y*stride+x]+(moved[get(x,y)]>10 ? 1 : 0);
  }
  return {
    fixed:(x,a,b)=>(fixed[b*stride+x]-fixed[a*stride+x])/(b-a),
    // out=-1: fora é à esquerda da linha; out=1: à direita.
    outside(x,a,b,out) {
      let sum=0, count=0;
      for(let i=2;i<8;i++) {
        const p=out<0 ? x-1-i : x+i;
        if(p<0 || p>=width) break;
        sum+=(active[b*stride+p]-active[a*stride+p])/(b-a);
        count++;
      }
      return count ? sum/count : null;
    }
  };
}

function candidates(map,from,to,a,b,edge) {
  const found=[];
  for(let x=Math.max(2,from);x<=to;x++) {
    const score=map.fixed(x,a,b);
    if(score>=.4) found.push({x,score});
  }
  found.sort((p,q)=>q.score-p.score);
  return [edge,...found.slice(0,14).map(p=>p.x)];
}

function edges(frames,face) {
  if(frames.length<3) return null;
  const {width,height}=frames[0], moved=change(frames);
  const cols=lines(frames,moved,width,height,(x,y)=>y*width+x);
  const rows=lines(frames,moved,height,width,(x,y)=>x*width+y);
  const fx=face.x*width, fy=face.y*height, fw=face.w*width, fh=face.h*height;
  const span=(c,r,max)=>[Math.max(0,Math.floor(c-r)),Math.min(max,Math.ceil(c+r))];
  const [y0,y1]=span(fy,fh*.6,height), [x0,x1]=span(fx,fw*.6,width);
  const left=candidates(cols,0,Math.floor(fx-fw*.6),y0,y1,0);
  const right=candidates(cols,Math.ceil(fx+fw*.6),width-2,y0,y1,width);
  const top=candidates(rows,0,Math.floor(fy-fh*.5),x0,x1,0);
  const bottom=candidates(rows,Math.ceil(fy+fh*.5),height-2,x0,x1,height);
  // Nota do lado, ou null quando não há prova de que ali acaba a câmera.
  const side=(map,x,a,b,out,max)=>{
    if(x===0 || x===max) return {score:1,still:0};
    const line=map.fixed(x,a,b);
    if(line<.5) return null;
    const game=map.outside(x,a,b,out) ?? 0;
    if(game<.35) return line<.85 ? null : {score:line,still:1};
    return {score:line+game/2,still:0};
  };
  let best=null;
  for(const l of left) for(const r of right) {
    if(r-l<fw*1.5 || r-l>width*.65) continue;
    for(const t of top) for(const b of bottom) {
      const ratio=(r-l)/(b-t);
      if(b-t<fh*1.2 || b-t>height*.75 || ratio<.5 || ratio>2.8) continue;
      const parts=[];
      for(const args of [[cols,l,t,b,-1,width],[cols,r,t,b,1,width],[rows,t,l,r,-1,height],[rows,b,l,r,1,height]]) {
        const part=side(...args);
        if(!part) break;
        parts.push(part);
      }
      if(parts.length<4 || parts.reduce((n,p)=>n+p.still,0)>1) continue;
      const score=parts.reduce((n,p)=>n+p.score,0);
      if(!best || score>best.score) best={score,l,r,t,b};
    }
  }
  return best && {x:best.l/width,y:best.t/height,w:(best.r-best.l)/width,h:(best.b-best.t)/height};
}

// Sem bordas: cabeça e ombros em 4:3. Se o resto da imagem também está parado, a câmera é a tela toda.
function around(frames,face) {
  const {width,height}=frames[0];
  const h=Math.min(1,face.h*2.4), w=Math.min(1,h*height*4/3/width);
  const x=Math.max(0,Math.min(1-w,face.x-w/2)), y=Math.max(0,Math.min(1-h,face.y-h*.42));
  const moved=change(frames);
  let active=0, total=0;
  for(let j=0;j<height;j+=2) for(let i=0;i<width;i+=2) {
    if(i>=x*width && i<=(x+w)*width && j>=y*height && j<=(y+h)*height) continue;
    total++;
    if(moved[j*width+i]>10) active++;
  }
  return active>=total*.3 ? {x,y,w,h} : null;
}

// PPM traz largura e altura no cabeçalho, então serve para qualquer proporção de vídeo.
function parse(ppm) {
  const head=/^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0,40).toString('latin1'));
  if(!head) return null;
  const width=+head[1], height=+head[2], rgb=ppm.subarray(head[0].length);
  if(rgb.length<width*height*3) return null;
  const data=new Uint8Array(width*height);
  for(let i=0;i<data.length;i++) data[i]=(rgb[i*3]+2*rgb[i*3+1]+rgb[i*3+2])>>2;
  return {width,height,rgb,data};
}

async function shot({file,ffmpeg,signal},time,quick) {
  signal.throwIfAborted();
  const child=spawn(ffmpeg,['-nostdin','-loglevel','error','-threads','2',...(quick ? ['-noaccurate_seek'] : []),
    '-ss',time.toFixed(3),'-i',file,'-frames:v','1','-an','-sn',
    '-vf','scale=640:640:force_original_aspect_ratio=decrease','-pix_fmt','rgb24','-c:v','ppm','-f','image2pipe','pipe:1'],
    {windowsHide:true,stdio:['ignore','pipe','ignore']});
  const abort=()=>child.kill();
  signal.addEventListener('abort',abort,{once:true});
  try {
    const chunks=[];
    child.stdout.on('data',chunk=>chunks.push(chunk));
    await new Promise((resolve,reject)=>{ child.once('error',reject); child.once('close',resolve); });
    signal.throwIfAborted();
    return parse(Buffer.concat(chunks));
  } finally {
    signal.removeEventListener('abort',abort);
  }
}

async function detect(frame,input,session) {
  const {width,height,rgb}=frame, data=input.data.fill(0);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const from=(y*width+x)*3, to=y*size+x;
    data[to]=rgb[from+2]; data[to+pixels]=rgb[from+1]; data[to+pixels*2]=rgb[from];
  }
  const out=await session.run({input}), faces=[];
  for(const stride of [8,16,32]) {
    const cls=out['cls_'+stride].data, obj=out['obj_'+stride].data, box=out['bbox_'+stride].data, side=size/stride;
    for(let i=0;i<cls.length;i++) {
      const score=Math.sqrt(clamp(cls[i])*clamp(obj[i]));
      if(score<.6) continue;
      faces.push({score,x:(i%side+box[i*4])*stride/width,y:(Math.floor(i/side)+box[i*4+1])*stride/height,
        w:Math.exp(box[i*4+2])*stride/width,h:Math.exp(box[i*4+3])*stride/height});
    }
  }
  const unique=[];
  for(const f of faces.sort((a,b)=>b.score-a.score))
    if(!unique.some(u=>Math.abs(u.x-f.x)<u.w/2 && Math.abs(u.y-f.y)<u.h/2)) unique.push(f);
  return unique;
}

async function search(options) {
  const {duration,corner,signal}=options;
  const times=Array.from({length:shots},(_,i)=>duration*(.08+.84*i/(shots-1)));
  const frames=new Array(shots), slow=AbortSignal.timeout(14000);
  // Em vídeo longo basta o quadro-chave mais próximo, bem mais rápido de abrir.
  const read=async part=>{
    for(let i=part;i<shots;i+=2) frames[i]=await shot({...options,signal:AbortSignal.any([signal,slow])},times[i],duration>120);
  };
  const results=await Promise.allSettled([read(0),read(1)]);
  signal.throwIfAborted();
  const failed=results.find(r=>r.status==='rejected');
  if(failed && !slow.aborted) throw failed.reason;
  const good=frames.filter(Boolean);
  if(good.length<5) return null;

  const model=await require('./face.cjs').prepare();
  const ort=require(path.join(assets,'runtime/node_modules/onnxruntime-node'));
  const session=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:2});
  const faces=[];
  try {
    const input=new ort.Tensor(new Float32Array(3*pixels),[1,3,size,size]);
    for(const frame of good) {
      signal.throwIfAborted();
      faces.push(await detect(frame,input,session));
    }
  } finally {
    await session.release();
  }
  signal.throwIfAborted();
  const face=choose(faces,corner);
  if(!face) return null;
  const seen=face.frames.map(i=>good[i]);
  return edges(seen,face) || around(seen,face);
}

async function find({file,duration,corner,ffmpeg,signal}) {
  signal?.throwIfAborted();
  if(!['tl','tr','bl','br'].includes(corner) || !(duration>0) || !Number.isFinite(duration)) return null;
  const limit=AbortSignal.timeout(20000);
  try {
    return await search({file,duration,corner,ffmpeg,signal:signal ? AbortSignal.any([signal,limit]) : limit});
  } catch(error) {
    signal?.throwIfAborted();
    if(limit.aborted) return null;
    throw error;
  }
}
module.exports = {find,choose,edges,around};
