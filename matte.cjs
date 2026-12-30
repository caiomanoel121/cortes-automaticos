'use strict';
// Processo à parte que recorta a pessoa quadro a quadro (MODNet). Recebe um arquivo JSON com o trabalho.
const fs = require('node:fs'), {spawn} = require('node:child_process');

// Tira pontinhos soltos, limpa a borda e segura o recorte onde a imagem está parada.
function refine(alpha,rgb,last,w,h) {
  const n = w*h, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.min(1,Math.max(0,(alpha[i]-.08)/.84));
  const label = new Int32Array(n), stack = new Int32Array(n), sizes = [0];
  for (let s = 0; s < n; s++) {
    if (label[s] || out[s] < .3) continue;
    let top = 0, size = 0;
    const id = sizes.length;
    label[s] = id; stack[top++] = s;
    while (top) {
      const i = stack[--top], x = i%w;
      size++;
      for (const j of [x ? i-1 : -1,x < w-1 ? i+1 : -1,i-w,i+w]) if (j >= 0 && j < n && !label[j] && out[j] >= .3) { label[j] = id; stack[top++] = j; }
    }
    sizes.push(size);
  }
  const most = sizes.reduce((a,b) => Math.max(a,b),0);
  // Outra pessoa menor na cena continua; sobras com menos de 4% da maior saem.
  for (let i = 0; i < n; i++) if (label[i] && sizes[label[i]] < most*.04) out[i] = 0;
  if (last) {
    let moved = 0;
    for (let i = 0; i < n*3; i += 3) moved += Math.abs(rgb[i]-last.rgb[i]);
    // Troca de cena: o quadro anterior não serve de referência.
    if (moved/n < 30) for (let i = 0; i < n; i++) {
      const k = i*3, change = Math.abs(rgb[k]-last.rgb[k])+Math.abs(rgb[k+1]-last.rgb[k+1])+Math.abs(rgb[k+2]-last.rgb[k+2]);
      if (change < 24) out[i] = last.alpha[i]+(out[i]-last.alpha[i])*(.35+.65*change/24);
    }
  }
  return out;
}

async function open(job) {
  const ort = require(job.runtime);
  const start = async (device,runs) => {
    const [w,h] = job.sizes[device];
    const session = await ort.InferenceSession.create(job.model,device === 'dml' ? {executionProviders:['dml'],enableMemPattern:false,executionMode:'sequential',logSeverityLevel:3} :
      {executionProviders:['cpu'],intraOpNumThreads:job.threads,logSeverityLevel:3});
    const input = new Float32Array(w*h*3);
    const infer = async () => (await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,3,h,w])}))[session.outputNames[0]].data;
    await infer();
    const from = performance.now();
    for (let i = 0; i < runs; i++) await infer();
    return {device,w,h,input,infer,ms:(performance.now()-from)/runs};
  };
  let best;
  if (!job.cpu) try { best = await start('dml',3); } catch {}
  // Placa integrada antiga pode ser mais lenta que o processador.
  if (!best || best.ms > 120) try {
    const cpu = await start('cpu',2);
    if (!best || cpu.ms < best.ms) best = cpu;
  } catch (error) { if (!best) throw error; }
  return best;
}

async function work(job) {
  const run = await open(job), {w,h,input} = run, n = w*h;
  if (job.measure) return console.log('matte:medida '+JSON.stringify({device:run.device,ms:run.ms}));
  console.log('matte:'+run.device);
  const size = text => text.replaceAll('{size}',w+':'+h);
  const errors = [];
  const child = (args,stdio) => {
    const p = spawn(job.ffmpeg,args,{windowsHide:true,stdio,cwd:job.cwd});
    p.stderr.on('data',data => errors.push(String(data)));
    p.done = new Promise((resolve,reject) => p.once('error',reject).once('close',code => code ? reject(Error(errors.join('').slice(-400) || 'FFmpeg '+code)) : resolve()));
    p.done.catch(() => {});
    return p;
  };
  fs.writeFileSync(job.graph,size(job.text),'utf8');
  const reader = child(job.read,['ignore','pipe','pipe']);
  const writer = child(['-v','error','-y','-f','rawvideo','-pix_fmt','gray','-s',w+'x'+h,'-r',job.rate,'-i','-','-c:v','ffv1','-f','nut',job.mask],['pipe','ignore','pipe']);
  writer.stdin.on('error',() => {});
  // No processador, vídeo de 60 quadros recorta um quadro sim, outro não.
  const step = run.device === 'cpu' && job.fps > 31 ? 2 : 1;
  const frame = Buffer.alloc(n*3);
  let filled = 0, count = 0, last = null, bytes = null, shown = -1;
  for await (const chunk of reader.stdout) {
    for (let at = 0; at < chunk.length;) {
      const take = Math.min(chunk.length-at,frame.length-filled);
      chunk.copy(frame,filled,at,at+take);
      filled += take; at += take;
      if (filled < frame.length) continue;
      filled = 0;
      if (count % step === 0) {
        for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c*n+i] = frame[i*3+c]/127.5-1;
        const alpha = refine(await run.infer(),frame,last,w,h);
        last = {alpha,rgb:Buffer.from(frame)};
        bytes = Buffer.alloc(n);
        for (let i = 0; i < n; i++) bytes[i] = Math.round(alpha[i]*255);
      }
      count++;
      if (!writer.stdin.write(bytes)) await Promise.race([new Promise(resolve => writer.stdin.once('drain',resolve)),writer.done]);
      const percent = Math.min(99,Math.floor(count/job.frames*100));
      if (percent !== shown) console.log('matte:'+(shown = percent)+'%');
    }
  }
  await reader.done;
  writer.stdin.end();
  await writer.done;
  if (!count) throw Error('Nenhum quadro para recortar.');
}

module.exports = {refine};
if (require.main === module) work(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))).then(() => process.exit(0),error => { console.error(error.message); process.exit(1); });
