'use strict';
const {spoken,modelText} = require('./clip-text');
const {hasAudibleSamples} = require('./audio-hooks');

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

async function snapClipToScenes(runVideo,ffmpeg,video,clip,segments,duration,fixed=false) {
  if(fixed) {
    const scenes=await sceneNear(runVideo,ffmpeg,video,clip.end,duration);
    const clear=(a,b)=>!segments.some(s=>s.start<Math.max(a,b) && s.end>Math.min(a,b));
    for(const {time} of scenes){
      const start=time-(clip.end-clip.start);
      if(start<0 || time>duration || !clear(clip.start,start) || !clear(clip.end,time)) continue;
      clip.start=start;
      clip.end=time;
      break;
    }
    return;
  }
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
// Keeps captionSegments === segments when both start as the same list.
function cleanTranscript(segments,captionSegments,energy,loops) {
  const audible = hasAudibleSamples(energy);
  const spoken = segments.filter(audible);
  const silence = segments.length-spoken.length;
  if (silence) {
    captionSegments = captionSegments === segments ? spoken : captionSegments.filter(audible);
    segments = spoken;
  }
  const {segments:kept,discarded} = loops ? filterRecognitionLoops(segments) : {discarded:[]};
  if (discarded.length) {
    captionSegments = captionSegments === segments ? kept :
      captionSegments.filter(cue => !discarded.some(segment => cue.start >= segment.start && cue.end <= segment.end));
    segments = kept;
  }
  return {segments,captionSegments,silence,repeats:discarded.length};
}
function spokenSentences(clip,segments) {
  const overlapping = segments.filter(segment => segment.start < clip.end && segment.end > clip.start);
  const sentences = [];
  let unfinished = '', first, previous;
  const firstSegment = overlapping[0];
  const beforeClip = segments.findLast(segment => segment.end <= clip.start && segment !== firstSegment);
  const continuesFromEarlier = firstSegment && beforeClip &&
    firstSegment.start-beforeClip.end < .8 && !/[.!?…]["'”’]*$/u.test(beforeClip.text.trim());
  let startsInClip = Boolean(firstSegment?.start >= clip.start-.001 && !continuesFromEarlier);
  for (const segment of overlapping) {
    if (!unfinished) first = segment.start;
    if (previous && segment.start-previous.end >= .8) {
      unfinished = '';
      startsInClip = true;
      first = segment.start;
    }
    previous = segment;
    unfinished = (unfinished+' '+segment.text.trim()).trim();
    const completed = unfinished.match(/[^.!?…]+[.!?…]+(?:["'”’]+)?/gu) || [];
    for (const sentence of completed) {
      const text = sentence.trim();
      if (startsInClip && first >= clip.start-.001 && segment.end <= clip.end+.001 &&
          text.length <= 240 && (text.match(/\p{L}+/gu)||[]).length >= 3) {
        sentences.push({text,start:first,end:segment.end});
      }
      first = segment.start;
      startsInClip = true;
    }
    if (completed.length) unfinished = unfinished.slice(unfinished.lastIndexOf(completed.at(-1))+completed.at(-1).length).trim();
    if (unfinished.length > 480) {
      unfinished = '…';
      startsInClip = false;
    }
  }
  return sentences;
}

function compareWords(text) {
  return String(text || '').normalize('NFC').toLowerCase().replace(/[\s"'“”«»]+/gu,' ').trim()
    .replace(/[.!?…]+$/u,'');
}

function groundClip(clip,segments,suggestedTitle=clip.title,suggestedDescription) {
  const sentences = spokenSentences(clip,segments);
  const titleQuote = sentences.find(({text}) => text.length<=74 && compareWords(text)===compareWords(suggestedTitle));
  const evidence = titleQuote || sentences[0];
  const safeStart = Math.floor(Math.max(0,clip.start));
  const stamp = Math.floor(safeStart/60)+':'+String(safeStart%60).padStart(2,'0');
  const title = titleQuote ? titleQuote.text.replace(/([^.])\.$/,'$1') : 'Trecho da live · '+stamp;
  const speech = segments.filter(s=>s.end>clip.start+.05 && s.start<clip.end-.05).map(s=>s.text).join(' ');
  const freeTitle = !titleQuote && modelText(suggestedTitle,74);
  const checked = freeTitle && spoken(freeTitle,speech) ? freeTitle.charAt(0).toUpperCase()+freeTitle.slice(1) : '';
  const freeDescription = modelText(suggestedDescription ?? clip.description,220);
  const checkedDescription = freeDescription && freeDescription.split(/(?<=[.!?…])\s+/u).every(line => spoken(line,speech)) ? freeDescription : '';
  const exactDescription = sentences.find(({text}) => compareWords(text)===compareWords(suggestedDescription));
  const description = exactDescription || evidence;
  return {title:checked || title,description:checkedDescription || (description ? '“'+description.text+'”' : 'Trecho do vídeo original.'),
    reason:evidence ? 'Trecho sugerido pela IA com fala disponível para conferência.' : 'Trecho sugerido para revisão.',
    grounding:titleQuote ? 'quote' : checked ? 'checked' : 'neutral',evidence};
}

function matchedSpeech(clip,segments,cues) {
  const words = text => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
  const reference = ' '+words(cues.map(cue => cue.text).join(' '))+' ';
  return spokenSentences(clip,segments).filter(({text}) => reference.includes(' '+words(text)+' '));
}

// The clip starts at its hook, so the first full line introduces it.
function openingTitle(clip,segments) {
  const line = spokenSentences(clip,segments).slice(0,2).find(({text}) => text.length <= 90 && (text.match(/\p{L}+/gu) || []).length >= 4);
  return line ? line.text.replace(/([^.])\.$/,'$1') : '';
}

// Use complete utterances only. Cutting at a comma or stripping prefixes can reverse the meaning.
function reviewTitle(clip,segments,transcript) {
  const sentences = spokenSentences(clip,segments || []);
  const normalize = text => (text.toLowerCase().match(/\p{L}+/gu)||[]).join(' ');
  const reference = transcript && transcript!==segments
    ? ' '+normalize(transcript.filter(s=>s.start<clip.end && s.end>clip.start).map(s=>s.text).join(' '))+' ' : '';
  const speech = (segments || []).filter(s=>s.start>=clip.start-.01 && s.end<=clip.end+.01)
    .map(s=>s.text).join(' ').replace(/\s+/g,' ');
  const counts = new Map();
  for (const word of speech.toLowerCase().match(/\p{L}{4,}/gu) || []) counts.set(word,(counts.get(word)||0)+1);
  // Repeated plans can be complete clauses inside longer spoken sentences.
  for (const match of speech.matchAll(/(?:^|,\s+)(?:então )?((?:eu )?vou (?:pegar|escolher|jogar de|tentar) [^,.!?]{3,40})(?=[.!?])/giu)) {
    if (speech.toLowerCase().split(match[1].toLowerCase()).length >= 3) sentences.push({text:match[1]+'.'});
  }
  const topic = /\b(?:partida|portal|tanque|suportes?|personagem|feiticeir[ao]|tancar|matou|matar|cura|voando|gol|time|equipe|inimigo|ataque|defesa|campeonato|ultimate|live|jogo|problema|dinheiro|preço|desafio|ganhamos|perdemos|vencemos)\b/iu;
  let best, bestScore = -Infinity;
  for (const sentence of sentences) {
    const text = sentence.text.replace(/^[-–—]\s*/,'').trim();
    if (text.length > 64 || /(?:\.{2,}|…|[,;:]| (?:com|na|no|da|de|do|que|pra|para|e|mas|porque|se|é))[\s.!?]*$/iu.test(text)) continue;
    const words = text.toLowerCase().match(/\p{L}+/gu) || [];
    const distinct = new Set(words);
    if (words.length < 3 || distinct.size < words.length*.58) continue;
    const repeated = [...distinct].filter(word=>counts.get(word)>=2 && !/^(?:aqui|isso|está|cara|esse|essa|você|como|para|então|muito|dele|mais|agora|todo|bateu)$/.test(word));
    const confirmed = reference.includes(' '+normalize(text)+' ');
    const score = (confirmed ? 5 : 0) + Math.min(2,repeated.length)*2 + (topic.test(text) ? 10 : 0) + (/[!?]$/.test(text) ? 1 : 0)
      + Math.min(distinct.size,7) - (words.length-distinct.size)
      - (/\b(?:caralho|porra|foda|merda)\b/iu.test(text) ? 6 : 0);
    if (score > bestScore) { best=text; bestScore=score; }
  }
  if (bestScore < 8) {
    const recurring = [...counts].filter(([word,count])=>count>=3 && topic.test(word)).sort((a,b)=>b[1]-a[1]);
    if (recurring.length) {
      const keyword = recurring[0][0];
      const phrases = speech.split(/[,!?.]+/u).map(text=>text.trim()).filter(text=>
        text.length<=60 && text.toLowerCase().includes(keyword) && text.split(' ').length>=3 &&
        !/ (?:com|na|no|da|de|do|que|pra|para|e|mas|porque|se|é)$/iu.test(text));
      const question = phrases.find(text=>/^(?:como assim|por que|quem|onde|quando) /iu.test(text));
      if (question) return question.charAt(0).toUpperCase()+question.slice(1)+'?';
      return 'Em foco · '+keyword;
    }
  }
  if (best) return best.charAt(0).toUpperCase()+best.slice(1);
  const seconds = Math.floor(clip.start);
  return 'Trecho da live · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

module.exports = {openingTitle,reviewTitle,cleanTranscript,filterRecognitionLoops,snapClipToScenes,relatedClips,groundClip,spokenSentences,matchedSpeech};
