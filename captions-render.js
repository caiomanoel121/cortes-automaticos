'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const clipTime = require('./clip-time');
const {captionPlace} = require('./editor-layout');

function normalize(items) {
  if (items == null) return undefined;
  if (!Array.isArray(items) || items.length>10000) throw Error('Lista de legendas inválida.');
  return items.map((item,i)=>{
    const {text,start,end,font='Arial',size=6,color='#ffffff',outline=2,background=false,x,y=80}=item||{};
    const between=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
    if (typeof text!=='string'||text.length>4096||text.includes('\0')||
        !Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||
        !['Arial','Verdana','Georgia','Impact'].includes(font)||!between(size,2,12)||
        typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||!between(outline,0,6)||
        typeof background!=='boolean'||!between(y,5,95)||(x!==undefined&&!between(x,20,80))) throw Error('Revise a legenda '+(i+1)+'.');
    return {text,start,end,font,size,color,outline,background,...(x===undefined?{}:{x}),y};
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

function script(cues,w,h) {
  const styles=[],events=[];
  for (const [i,c] of cues.entries()) {
    const unit=Math.min(w,h)/100,at=captionPlace({x:(c.x??50)/100,y:c.y/100}),room=w*at.width;
    const size=Math.min(c.size*unit,Math.sqrt(.65*room*h/Array.from(c.text).length));
    const edge=c.outline*unit/10;
    const color='&H00'+c.color.slice(5)+c.color.slice(3,5)+c.color.slice(1,3);
    styles.push(['Style: s'+i,c.font,size*1.12,color,color,'&H00000000','&H00000000',
      -1,0,0,0,100,100,0,0,c.background?3:1,c.background?Math.max(edge,size*.13):edge,
      0,5,Math.round((w-room*.9)/2),Math.round((w-room*.9)/2),0,1].join(','));
    const limit=Math.max(1,Math.floor(.89*room/size));
    const text=c.text.replace(/[{}\\]/g,ch=>({'{':'｛','}':'｝','\\':'＼'})[ch])
      .replace(/\S+/gu,word=>Array.from(word).map((ch,n)=>n&&n%limit===0?'\\N'+ch:ch).join(''))
      .replace(/\n/g,'\\N');
    const lines=c.text.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length*size*.65/(room*.89))),0);
    const inset=Math.min(h/2,lines*size*.65);
    const top=Math.round(Math.max(inset,Math.min(h-inset,h*c.y/100)));
    events.push('Dialogue: 0,'+stamp(c.start,true)+','+stamp(c.end,true)+',s'+i+',,0,0,0,,{\\pos('+Math.round(w*at.x)+','+top+')}'+text);
  }
  return ['[Script Info]','ScriptType: v4.00+','PlayResX: '+w,'PlayResY: '+h,'ScaledBorderAndShadow: yes',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,'[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...events,''].join('\n');
}

async function render({file,customCaptions,clip,keep,speed=1,tool,runVideo,burn,srt}) {
  const items=normalize(customCaptions);
  const cues=[];
  for (const range of keep) {
    for (const cue of items) {
      const start=Math.max(range.start,cue.start-clip.start);
      const end=Math.min(range.end,cue.end-clip.start);
      const text=cue.text.trim().replace(/\r\n?/g,'\n').replace(/\n\s*\n/g,'\n');
      if(end>start&&text) cues.push({...cue,text,start:clipTime.across(range,start,end).start/speed,
        end:clipTime.across(range,start,end).end/speed});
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
  const ass=path.join(cwd,name+'.ass'), output=path.join(cwd,name+'.mp4');
  try {
    await fs.writeFile(ass,script(cues,w,h));
    await runVideo(tool('ffmpeg'),['-nostdin','-v','error','-i',path.resolve(file),'-vf','ass='+path.basename(ass),
      '-c:v','libx264','-preset','veryfast','-crf','17','-c:a','copy','-movflags','+faststart',path.resolve(output)],null,null,cwd);
    await fs.rename(output,file);
    return true;
  } finally {
    await Promise.all([ass,output].map(p=>fs.rm(p,{force:true})));
  }
}
module.exports={normalize,render,script};
