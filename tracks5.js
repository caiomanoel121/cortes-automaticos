'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const motion = require('./motion');
const look = require('./look');
const clipTime = require('./clip-time');
const clipSource = require('./clip-source');
const {moveFilters} = require('./clip-render-effects');
const duck = require('./duck');

function normalize(tracks = []) {
  if (!Array.isArray(tracks)) throw new Error('Lista de faixas inválida.');
  return tracks.map((t,index)=>{
    const name = String(t?.name || 'Faixa '+(index+1)).slice(0,200);
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(t?.asset) ||
        !['audio','video'].includes(t.kind)) throw new Error('Fonte inválida em '+name);
    function number(key,def,min=0,max=Number.MAX_SAFE_INTEGER){
      const value = t[key] ?? def;
      if (!Number.isFinite(value) || value<min || value>max) throw new Error('Valor inválido em '+name+' ('+key+')');
      return value;
    }
    const start = number('start',0), end = number('end');
    if (end<=start) throw new Error('Intervalo inválido em '+name);
    return {id:String(t.id || randomUUID()),asset:t.asset,kind:t.kind,name,start,end,
      ...(typeof t.hasAudio==='boolean'?{hasAudio:t.hasAudio}:{}),offset:number('offset',0),x:number('x',0,0,1),y:number('y',0,0,1),
      w:number('w',1,.0001,1),h:number('h',1,.0001,1),
      volume:number('volume',1,0,2),opacity:number('opacity',1,0,1),
      muted:!!t.muted,hidden:!!t.hidden,locked:!!t.locked,linked:!!t.linked,...(t.voice===true?{voice:true}:{}),...(t.duck===undefined?{}:{duck:number('duck',0,0,1)}),...motion.normalize(t,'track'),...(t.kind==='video' ? look.normalize(t) : {})};
  });
}

function segments(track,duration,keep,speed){
  const rate = track.linked ? speed : 1;
  const ranges = track.linked && keep?.length ? keep : [{start:0,end:duration*rate,outputStart:0}];
  const result = [];
  let cursor = 0;
  for (const r of ranges){
    const from = Math.max(track.start,r.start);
    const to = Math.min(track.end,r.end), pace = clipTime.rateOf(r);
    const start = to>from && r.length!==undefined ? clipTime.across(r,from,to).start/rate : ((r.outputStart ?? cursor)+from-r.start)/rate;
    const length = Math.min((to-from)/rate/pace,duration-start);
    cursor += clipTime.lengthOf(r);
    if(length>0) result.push({start,length,rate:rate*pace,offset:track.offset+from-track.start,...(r.freeze?{freeze:true}:r.reverse?{reverse:true}:{})});
  }
  return result;
}

async function render({tracks,file,resolve,tool,runVideo,duration,horizontal,keep,speed=1,square,signal,speech=[]}){
  signal?.throwIfAborted();
  const items = normalize(tracks);
  if (!items.length && !square) return;
  if (!(Number.isFinite(duration) && duration>0 && Number.isFinite(speed) && speed>=.25 && speed<=4))
    throw new Error('Tempo ou velocidade inválida.');
  let width = square || !horizontal ? 1080 : 1920;
  let height = square || horizontal ? 1080 : 1920;
  // Em 720p ou 4K, posição e tamanho contam sobre o vídeo real.
  let measured = !!square;
  const measure = () => (measured = true,runVideo(tool('ffprobe'),['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',file],line=>{
    const [w,h] = String(line).trim().split(',').map(Number);
    if (w>1 && h>1) { width = w; height = h; }
  }));
  const args = ['-nostdin','-v','error','-filter_complex_threads','2','-i',file];
  const graph = [], audio = ['[0:a]'], sources = new Map();
  let picture = '[0:v]', count = 0;
  // Fala do vídeo e narrações: é quando as outras faixas abaixam.
  const talking = duck.merge([...speech,...items.filter(t=>t.voice && !t.muted).flatMap(t=>segments(t,duration,keep,speed).map(p=>[p.start,p.start+p.length]))]);
  if (square){
    graph.push('[0:v]scale=1080:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,pad=1080:1080:(ow-iw)/2:(oh-ih)/2[base]');
    picture = '[base]';
  }
  for (const t of items){
    signal?.throwIfAborted();
    let source = sources.get(t.asset);
    if (!source){
      try {
        const input = await resolve(t.asset);
        if (!path.isAbsolute(input) || !fs.statSync(input).isFile()) throw new Error('Arquivo ausente.');
        const streams = new Set();
        await runVideo(tool('ffprobe'),['-v','error','-show_entries','stream=codec_type','-of','csv=p=0',input],
          line=>streams.add(line.trim().split(',')[0]));
        source = {input,streams,index:sources.size+1};
        sources.set(t.asset,source);
        args.push('-i',input);
      } catch(error){
        signal?.throwIfAborted();
        throw new Error('Falha na fonte de '+t.name+': '+error.message);
      }
    }
    if (t.kind==='video' && !t.hidden && !measured) await measure();
    if (!source.streams.has(t.kind)) throw new Error('Mídia incompatível em '+t.name);
    const list = segments(t,duration,keep,speed), backward = list.reduce((sum,p)=>sum+(p.reverse ? p.length*p.rate : 0),0);
    for (const {start,length,rate,offset,freeze,reverse} of list){
      const id = ++count;
      const trim = 'trim=start='+offset.toFixed(6)+':duration='+(length*rate).toFixed(6);
      // Relógio dos pontos: o tempo da própria mídia.
      const moving = motion.isMoving(t,'track'), nodes = moving && motion.nodes(t,'track',t.end-t.start,t.offset);
      const media = freeze ? offset.toFixed(6)+'+0*t' : reverse ? (offset+length*rate).toFixed(6)+'-(t-'+start.toFixed(6)+')*'+rate : offset.toFixed(6)+'+(t-'+start.toFixed(6)+')*'+rate;
      // Ao contrário, o trecho todo fica na memória: um vídeo grande demais é reduzido antes.
      const place = (w,h) => {
        if (freeze) return `trim=start=${offset.toFixed(6)},trim=end_frame=1,setpts=0,loop=loop=-1:size=1:start=0,setpts=N/30/TB,trim=duration=${length.toFixed(6)},setpts=PTS+${start.toFixed(6)}/TB,`;
        if (!reverse) return `${trim},setpts=(PTS-STARTPTS)/${rate}+${start.toFixed(6)}/TB,`;
        const small = Math.min(1,Math.sqrt(5e8/(w*h*4*30*backward)));
        return `${trim},setpts=PTS-STARTPTS,fps=30,scale=${Math.max(2,Math.floor(w*small/2)*2)}:${Math.max(2,Math.floor(h*small/2)*2)}:force_original_aspect_ratio=decrease:force_divisible_by=2,reverse,setpts=(PTS-STARTPTS)/${rate}+${start.toFixed(6)}/TB,`;
      };
      if (moving && t.kind==='video' && !t.hidden){
        const most = motion.peak(nodes.scale,t.offset,t.end-t.start);
        const w = Math.max(2,Math.round(width*t.w*most/2)*2), h = Math.max(2,Math.round(height*t.h*most/2)*2);
        const at = (node,size,own) => { const s = motion.bind(node,media), i = s.indexOf(';')+1; return s.slice(0,i)+size+'*'+s.slice(i)+'-'+own+'/2'; };
        graph.push(`[${source.index}:v]`+place(w,h)+
          `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,format=rgba[s${id}]`);
        const shown = t.mask ? look.maskVideo(graph,`[s${id}]`,t.mask,id) : `[s${id}]`;
        graph.push(shown+(t.mask ? 'format=rgba,' : '')+moveFilters(nodes,media,most).join(',')+`[v${id}]`);
        look.compose(graph,{base:picture,layer:`[v${id}]`,next:`[out${id}]`,x:at(nodes.x,'W','w'),y:at(nodes.y,'H','h'),options:':eval=frame:eof_action=pass',blend:t.blend,width,height,
          enable:`gte(t,${start.toFixed(6)})*lt(t,${(start+length).toFixed(6)})`});
        picture = '[out'+id+']';
      } else if (t.kind==='video' && !t.hidden && t.opacity){
        const w = Math.max(2,Math.round(width*t.w/2)*2), h = Math.max(2,Math.round(height*t.h/2)*2);
        const x = Math.round(width*t.x), y = Math.round(height*t.y);
        graph.push(`[${source.index}:v]`+place(w,h)+
          `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1,`+
          `format=yuva420p${t.mask ? `[s${id}]` : `,colorchannelmixer=aa=${t.opacity}[v${id}]`}`);
        if (t.mask) graph.push(look.maskVideo(graph,`[s${id}]`,t.mask,id)+`colorchannelmixer=aa=${t.opacity}[v${id}]`);
        look.compose(graph,{base:picture,layer:`[v${id}]`,next:`[out${id}]`,x:`${x}+(${w}-w)/2`,y:`${y}+(${h}-h)/2`,options:':eof_action=pass',blend:t.blend,width,height,
          enable:`gte(t,${start.toFixed(6)})*lt(t,${(start+length).toFixed(6)})`});
        picture = '[out'+id+']';
      }
      const loud = nodes && nodes.volume, level = loud && loud.fixed ? loud.f() : t.volume;
      if (!t.muted && !freeze && !reverse && (level || loud && !loud.fixed) && source.streams.has('audio')){
        const tempo = rate===1 ? '' : clipSource.tempo(rate)+',';
        graph.push(`[${source.index}:a]a${trim},asetpts=PTS-STARTPTS,${tempo}atrim=duration=${length.toFixed(6)},`+
          `volume=${loud && !loud.fixed ? "'"+motion.bind(loud,offset.toFixed(6)+'+t*'+rate)+"':eval=frame" : level},aresample=48000,adelay=${Math.round(start*48000)}S:all=1${t.duck && !t.voice && talking.length ? ','+duck.filter(talking,t.duck) : ''}[a${id}]`);
        audio.push('[a'+id+']');
      }
    }
  }
  if (audio.length>1) graph.push(audio.join('')+`amix=inputs=${audio.length}:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[mix]`);
  if (!graph.length) return;
  const temp = path.join(path.dirname(file),randomUUID());
  try {
    fs.writeFileSync(temp+'.txt',graph.join(';'));
    args.push('-/filter_complex',temp+'.txt','-map',picture==='[0:v]'?'0:v:0':picture,
      '-map',audio.length>1?'[mix]':'0:a:0?', '-c:v',picture==='[0:v]'?'copy':'libx264');
    if (picture!=='[0:v]') args.push('-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-threads','4');
    args.push('-c:a',audio.length>1?'aac':'copy','-movflags','+faststart',temp+'.mp4');
    signal?.throwIfAborted();
    await runVideo(tool('ffmpeg'),args);
    signal?.throwIfAborted();
    fs.renameSync(temp+'.mp4',file);
  } finally {
    for(const ext of ['.txt','.mp4']) fs.rmSync(temp+ext,{force:true});
  }
}
module.exports = {segments,normalize,render};
