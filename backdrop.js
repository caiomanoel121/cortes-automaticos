// Remover fundo: gera o recorte da pessoa e troca o que está atrás dela.
const fs = require('node:fs'), path = require('node:path');
const engine = require('./engine-path');
const assets = path.join(engine.root,'face-assets');
const model = path.join(assets,'modnet.onnx');
const base = threads => ({runtime:path.join(assets,'runtime/node_modules/onnxruntime-node'),model,threads:Math.max(1,Math.min(8,threads))});
const sizes = horizontal => horizontal ? {dml:[896,512],cpu:[512,288]} : {dml:[288,512],cpu:[288,512]};
const available = () => fs.existsSync(model);
const active = (fx,layout) => fx.backdrop && fx.backdrop !== 'none' && !layout;

const start = (runVideo,file,onLine) => runVideo(process.execPath,[path.join(__dirname,'matte.cjs'),file],onLine,{ELECTRON_RUN_AS_NODE:'1'});

// Em gravação de tela a média é baixa nas partes paradas; vale a taxa maior, para não perder quadros nas partes em movimento.
async function frameRate({runVideo,ffprobe,file,floor = 0}) {
  let found = [];
  try {
    await runVideo(ffprobe,['-v','error','-select_streams','v:0','-show_entries','stream=r_frame_rate,avg_frame_rate','-of','csv=p=0',file],
      line => { if (!found.length) found = (line.match(/\d+\/\d+/g) || []).map(rate => ({rate,fps:rate.split('/').reduce((up,down) => up/down)})).filter(item => item.fps >= 5); });
  } catch {}
  const best = found.sort((x,y) => y.fps-x.fps)[0];
  if (!best || best.fps < floor) return {rate:'30/1',fps:30};
  return best.fps > 61 ? {rate:'60/1',fps:60} : best;
}

// Desenha o mesmo quadro que o vídeo final teria, em tamanho pequeno, e guarda o recorte em um vídeo cinza.
async function mask({runVideo,ffmpeg,before,parts,picture,audio,rate,fps,seconds,horizontal,folder,name,threads,signal,cwd,onStatus}) {
  const out = path.join(folder,name+'_fundo.nut'), file = path.join(folder,name+'_fundo.json'), graph = path.join(folder,name+'_fundo.ffgraph');
  const text = [...parts,picture+'fps='+rate+',scale={size},format=rgb24[recorte]',...(/^\[\d+:a\]$/.test(audio) || !/^\[/.test(audio) ? [] : [audio+'anullsink'])].join(';');
  const job = {...base(threads),ffmpeg,cwd,rate,fps,graph,text,frames:Math.max(1,Math.round(seconds*fps)),sizes:sizes(horizontal),mask:out,
    read:['-v','error',...before.filter(arg => arg !== '-y'),'-/filter_complex',graph,'-map','[recorte]','-t',seconds.toFixed(6),'-f','rawvideo','-']};
  const run = async cpu => {
    fs.writeFileSync(file,JSON.stringify({...job,cpu}),'utf8');
    await start(runVideo,file,line => { const percent = /^matte:(\d+)%/.exec(line); if (percent) onStatus?.('Removendo o fundo… '+percent[1]+'%'); });
  };
  try {
    try { await run(false); }
    catch (error) {
      if (signal?.aborted) throw error;
      console.warn('Recorte na placa de vídeo falhou; tentando no processador.',error.message);
      await run(true);
    }
    return out;
  } finally { for (const temp of [file,graph]) try { fs.rmSync(temp,{force:true}); } catch {} }
}

// input: posição do recorte; input+1: imagem da pessoa, quando houver.
function compose(parts,picture,fx,{input,rate,horizontal}) {
  const [w,h] = horizontal ? [1920,1080] : [1080,1920], size = w+':'+h;
  parts.push('['+input+':v]setpts=N/('+rate+'*TB),scale='+size+':flags=bicubic,format=gray,setsar=1,tpad=stop_mode=clone:stop_duration=1[recorte]');
  if (fx.backdrop === 'blur') {
    parts.push(picture+'fps='+rate+',setsar=1,split=2[pessoa][atras]');
    parts.push('[atras]scale='+w/4+':'+h/4+',gblur=sigma=9,scale='+size+',setsar=1[fundo]');
  } else {
    parts.push(picture+'fps='+rate+',setsar=1[pessoa]');
    parts.push(fx.backdrop === 'image' ? '['+(input+1)+':v]scale='+size+':force_original_aspect_ratio=increase,crop='+size+',setsar=1,format=yuv420p,loop=loop=-1:size=1,setpts=N/('+rate+'*TB),fps='+rate+'[fundo]' :
      'color=c=0x'+fx.backdropColor.slice(1)+':s='+w+'x'+h+':r='+rate+'[fundo]');
  }
  parts.push('[pessoa][recorte]alphamerge[solta]','[fundo][solta]overlay=shortest=1:format=auto,format=yuv420p[trocado]');
  return '[trocado]';
}

let measured;
const cost = ({ms,device},fps) => ({device,perMinute:Math.max(1,Math.round((ms+16)*1.8*(device === 'dml' ? Math.min(2,fps/30) : 1)))});
// Quanto tempo o recorte leva neste PC, por minuto de vídeo na vertical.
async function measure({runVideo,folder,threads,fps = 30}) {
  if (measured) return cost(measured,fps);
  const file = path.join(folder,'medida-fundo-'+process.pid+'.json');
  let found;
  try {
    fs.writeFileSync(file,JSON.stringify({...base(threads),sizes:sizes(false),measure:true}),'utf8');
    await start(runVideo,file,line => { if (line.startsWith('matte:medida ')) found = JSON.parse(line.slice(13)); });
  } finally { try { fs.rmSync(file,{force:true}); } catch {} }
  if (!found) throw Error('Não consegui medir este PC.');
  measured = found;
  return cost(measured,fps);
}

module.exports = {available,active,frameRate,mask,compose,measure};
