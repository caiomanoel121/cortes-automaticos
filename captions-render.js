'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const clipTime = require('./clip-time');
const {captionPlace} = require('./editor-layout');
const {timedWords} = require('./caption-words');
const looks = require('./caption-looks');

function normalize(items) {
  if (items == null) return undefined;
  if (!Array.isArray(items) || items.length>10000) throw Error('Lista de legendas inválida.');
  return items.map((item,i)=>{
    const {text,start,end,font='Arial',size=6,color='#ffffff',outline=2,background=false,x,y=80,highlight,effect,viral,look}=item||{};
    const between=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
    if (typeof text!=='string'||text.length>4096||text.includes('\0')||
        !Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||
        !['Arial','Verdana','Georgia','Impact'].includes(font)||!between(size,2,12)||
        typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||!between(outline,0,6)||
        typeof background!=='boolean'||!between(y,5,95)||(x!==undefined&&!between(x,20,80))||
        (highlight!==undefined&&!/^#[0-9a-f]{6}$/i.test(highlight))||(effect!==undefined&&!['fade','pop'].includes(effect))||(viral!==undefined&&!looks.isViral(viral))) throw Error('Revise a legenda '+(i+1)+'.');
    return {text,start,end,font,size,color,outline,background,...(x===undefined?{}:{x}),y,...(highlight===undefined?{}:{highlight}),...(effect===undefined?{}:{effect}),...(viral===undefined?{}:{viral,...(looks.normalizeLook(look)?{look:looks.normalizeLook(look)}:{})})};
  });
}

function stamp(seconds,ass=false) {
  const scale=ass?100:1000;
  const units=Math.round(seconds*scale);
  const whole=Math.floor(units/scale);
  const pad=n=>String(n).padStart(2,'0');
  const hour=Math.floor(whole/3600);
  return [ass?hour:pad(hour),pad(Math.floor(whole/60)%60),pad(whole%60)].join(':')+
    (ass?'.':',')+String(units%scale).padStart(ass?2:3,'0');
}

const assColor=hex=>'&H00'+hex.slice(5)+hex.slice(3,5)+hex.slice(1,3);
// Entrada da frase e cor da palavra falada, em milissegundos desde o começo da frase.
const enter={fade:'\\fad(180,0)',pop:'\\fscx70\\fscy70\\t(0,140,\\fscx100\\fscy100)'};
function paintWord(word,cue,n) {
  const time=cue.words?.[n];
  if (!cue.highlight||!time) return word;
  const at=Math.round(time.start*1000),off=Math.max(at+1,Math.round(time.end*1000)),plain=hex=>assColor(hex).replace('&H00','&H')+'&',base=plain(cue.color),lit=plain(cue.highlight);
  return '{\\1c'+(at<=0?lit:base+'\\t('+at+','+(at+1)+',\\1c'+lit+')')+'\\t('+off+','+(off+1)+',\\1c'+base+')}'+word+'{\\1c'+base+'}';
}

function script(cues,w,h) {
  const styles=[],events=[];
  for (const [i,c] of cues.entries()) {
    const unit=Math.min(w,h)/100,at=captionPlace({x:(c.x??50)/100,y:c.y/100}),room=w*at.width;
    const size=Math.min(c.size*unit,Math.sqrt(.65*room*h/Array.from(c.text).length));
    const edge=c.outline*unit/10;
    const color=assColor(c.color);
    styles.push(['Style: s'+i,c.font,size*1.12,color,color,'&H00000000','&H00000000',
      -1,0,0,0,100,100,0,0,c.background?3:1,c.background?Math.max(edge,size*.13):edge,
      0,5,Math.round((w-room*.9)/2),Math.round((w-room*.9)/2),0,1].join(','));
    const limit=Math.max(1,Math.floor(.89*room/size));
    let order=0;
    const text=c.text.replace(/[{}\\]/g,ch=>({'{':'｛','}':'｝','\\':'＼'})[ch])
      .replace(/\S+/gu,word=>Array.from(word).map((ch,n)=>n&&n%limit===0?'\\N'+ch:ch).join('')).replace(/\S+/gu,word=>paintWord(word,c,order++))
      .replace(/\n/g,'\\N');
    const lines=c.text.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length*size*.65/(room*.89))),0);
    const inset=Math.min(h/2,lines*size*.65);
    const top=Math.round(Math.max(inset,Math.min(h-inset,h*c.y/100)));
    events.push('Dialogue: 0,'+stamp(c.start,true)+','+stamp(c.end,true)+',s'+i+',,0,0,0,,{\\pos('+Math.round(w*at.x)+','+top+')'+(enter[c.effect]||'')+'}'+text);
  }
  return ['[Script Info]','ScriptType: v4.00+','PlayResX: '+w,'PlayResY: '+h,'ScaledBorderAndShadow: yes',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,'[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...events,''].join('\n');
}

async function render({file,customCaptions,clip,keep,speed=1,tool,runVideo,burn,srt,words=[]}) {
  const items=normalize(customCaptions);
  const cues=[];
  for (const cue of items) {
    for (const part of clipTime.appear(keep,cue.start-clip.start,cue.end-clip.start)) {
      const text=cue.text.trim().replace(/\r\n?/g,'\n').replace(/\n\s*\n/g,'\n');
      if(!text) continue;
      const from=part.start/speed;
      cues.push({...cue,text,start:from,end:part.end/speed,...(cue.highlight?{words:timedWords({...cue,text},words).map(word=>{
        const at=clipTime.appear(keep,word.start-clip.start,word.end-clip.start).find(w=>w.start>=part.start-.002&&w.end<=part.end+.002);
        return at&&{start:at.start/speed-from,end:at.end/speed-from};
      })}:{})});
    }
  }
  cues.sort((a,b)=>a.start-b.start);
  await fs.writeFile(srt,cues.map((c,i)=>(i+1)+'\n'+stamp(c.start)+' --> '+stamp(c.end)+'\n'+c.text+'\n\n').join(''));
  if (!burn||!cues.length) return false;
  let dimensions='';
  await runVideo(tool('ffprobe'),['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',file],line=>{dimensions+=line;});
  const [w,h]=dimensions.trim().split(',').map(Number);
  if(!(w>0&&h>0))throw Error('Dimensões do vídeo indisponíveis.');
  const cwd=path.dirname(file), name=randomUUID();
  // Cada estilo pronto e cada lugar vira um arquivo; as frases com estilo próprio ficam em outro.
  const groups=Map.groupBy(cues,c=>c.viral?JSON.stringify([c.viral,c.look,c.x,c.y]):'');
  const files=[...groups.keys()].map((key,i)=>path.join(cwd,name+'-'+i+'.ass')), output=path.join(cwd,name+'.mp4');
  try {
    for(const [i,list] of [...groups.values()].entries()){
      const {viral,look,x=50,y}=list[0];
      await fs.writeFile(files[i],viral?looks.script(list,{name:viral,look,pos:{x:x/100,y:y/100},frame:{w,h}}):script(list,w,h));
    }
    await runVideo(tool('ffmpeg'),['-nostdin','-v','error','-i',path.resolve(file),'-vf',files.map(f=>'ass='+path.basename(f)).join(','),
      '-c:v','libx264','-preset','veryfast','-crf','17','-c:a','copy','-movflags','+faststart',path.resolve(output)],null,null,cwd);
    await fs.rename(output,file);
    return true;
  } finally {
    await Promise.all([...files,output].map(p=>fs.rm(p,{force:true})));
  }
}
module.exports={normalize,render,script};
