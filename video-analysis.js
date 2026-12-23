async function sceneNear(runVideo,ffmpeg,file,time,duration) {
  const from = Math.max(0,time-3), until = Math.min(duration,time+3);
  if (until <= from) return [];
  const frames = [];
  let frameTime = from;
  await runVideo(ffmpeg,['-hide_banner','-nostats','-ss',String(from),'-t',String(until-from),'-i',file,'-an',
    '-vf',"scale=320:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score",'-f','null','-'],line => {
    const timestamp = /pts_time:([0-9.]+)/.exec(line);
    if (timestamp) frameTime = from + Number(timestamp[1]);
    const score = /lavfi.scene_score=([0-9.]+)/.exec(line);
    if (score) frames.push({time:frameTime,score:Number(score[1])});
  });
  return frames.filter((frame,index) => {
    if (frame.score < 0.12 || Math.abs(frame.time-time) > 2) return false;
    const nearby = frames.slice(Math.max(0,index-4),index).concat(frames.slice(index+1,index+5));
    const mean = nearby.reduce((sum,item) => sum+item.score,0) / Math.max(1,nearby.length);
    return frame.score >= Math.max(0.12,mean*3);
  }).sort((a,b) => Math.abs(a.time-time)-Math.abs(b.time-time));
}

async function snapClipToScenes(runVideo,ffmpeg,video,clip,segments,duration) {
  for (const field of ['start','end']) {
    const original = clip[field];
    const scenes = await sceneNear(runVideo,ffmpeg,video,original,duration);
    const match = scenes.find(({time}) => {
      const from = Math.min(time,original), to = Math.max(time,original);
      const cutsSpeech = segments.some(segment => segment.start < to && segment.end > from);
      return !cutsSpeech && (field === 'start' ? clip.end-time : time-clip.start) >= 15;
    });
    if (match) clip[field] = match.time;
  }
}

function similarity(a,b) {
  let dot = 0, left = 0, right = 0;
  for (let index=0;index<a.length;index++) {
    dot += a[index]*b[index];
    left += a[index]**2;
    right += b[index]**2;
  }
  return dot / (Math.sqrt(left*right) || 1);
}

const words = text => new Set(text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []);

async function relatedClips(endpoint,candidates,allowEmbeddings,signal,onMethod) {
  const excerpts = candidates.map(clip => [clip.title,clip.quote || clip.text,clip.reason].filter(Boolean).join(' ').slice(0,1500) || 'Trecho');
  if (allowEmbeddings) {
    try {
      const response = await fetch(endpoint + '/api/embed',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model:'nomic-embed-text',input:excerpts,keep_alive:0}),
        signal:AbortSignal.any([signal,AbortSignal.timeout(45000)])});
      if (response.ok) {
        const {embeddings} = await response.json();
        if (embeddings?.length === excerpts.length && embeddings.every(row => Array.isArray(row) &&
            row.length === embeddings[0].length && row.length && row.every(Number.isFinite))) {
          onMethod('Variedade semântica · Ollama');
          return (a,b) => similarity(embeddings[a],embeddings[b]) >= 0.86;
        }
      }
    } catch { signal.throwIfAborted(); }
  }
  const terms = excerpts.map(words);
  onMethod('Variedade por palavras em comum');
  return (a,b) => {
    const common = [...terms[a]].filter(word => terms[b].has(word)).length;
    return common >= 3 && common / (terms[a].size + terms[b].size - common) >= 0.54;
  };
}

function filterRecognitionLoops(segments) {
  const key = line => line.text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,'').replace(/\s+/g,' ').trim();
  const kept = [], discarded = [];
  let i = 0;
  while (i < segments.length) {
    const first = segments[i];
    const text = key(first);
    let end = i+1;
    if (text.includes(' ') && first.end-first.start <= 2.5) {
      while (end < segments.length) {
        const item = segments[end];
        if (key(item) !== text || item.start-segments[end-1].end > .35 || item.end-item.start > 2.5) break;
        end++;
      }
    }
    if (end-i >= 6) {
      kept.push(first);
      for (let j=i+1;j<end;j++) discarded.push(segments[j]);
    } else {
      for (let j=i;j<end;j++) kept.push(segments[j]);
    }
    i=end;
  }
  return {segments:discarded.length ? kept : segments,discarded};
}
module.exports = {filterRecognitionLoops,snapClipToScenes,relatedClips};
