'use strict';

const {parseSrt} = require('./workflow-support');

const pink = '&H009F55FF&';

function normalWord(text) {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
}

function timedWords(cue,measured) {
  const words = cue.text.trim().split(/\s+/).filter(Boolean);
  const candidates = measured.filter(word => word.start < cue.end + .015 && word.end > cue.start + .015);
  const same = candidates.length === words.length &&
    words.every((word,index) => normalWord(word) === normalWord(candidates[index].text));
  const weight = word => Math.max(1,normalWord(word).length);
  const total = words.reduce((sum,word) => sum + weight(word),0);
  let cursor = cue.start;
  return words.map((text,index) => {
    const start = index === 0 ? cue.start : same ? Math.max(cursor,Math.min(cue.end,candidates[index].start)) : cursor;
    const end = index === words.length-1 ? cue.end : same
      ? Math.max(start,Math.min(cue.end,candidates[index+1].start))
      : start + (cue.end-cue.start)*weight(text)/total;
    cursor = end;
    return {text,start,end};
  });
}

function stamp(time) {
  const units = Math.round(time*100);
  const pad = value => String(value).padStart(2,'0');
  return Math.floor(units/360000)+':'+pad(Math.floor(units/6000)%60)+':'+pad(Math.floor(units/100)%60)+'.'+pad(units%100);
}

function toAss(srt,words,{horizontal,captionY}) {
  const width = horizontal ? 1920 : 1080;
  const height = horizontal ? 1080 : 1920;
  const y = Math.round(height*(captionY ?? (horizontal ? .8 : .39)));
  const fontSize = horizontal ? 68 : 58;
  const events = [];
  for (const cue of parseSrt(srt)) {
    const phrase = timedWords(cue,words);
    for (let index=0;index<phrase.length;index+=4) {
      const group = phrase.slice(index,index+4);
      for (const [active,word] of group.entries()) {
        if (Math.round(100*word.end) <= Math.round(100*word.start)) continue;
        const styled = group.map(({text},i) => {
          const safe = text.toLocaleUpperCase('pt-BR').replace(/\\/g,'/').replace(/\{/g,'(').replace(/\}/g,')');
          return i === active ? '{\\c'+pink+'}'+safe+'{\\rDestaque}' : safe;
        }).join(' ');
        events.push('Dialogue: 0,'+stamp(word.start)+','+stamp(word.end)+',Destaque,,0,0,0,,{\\an5\\pos('+width/2+','+y+')}'+styled);
      }
    }
  }
  return [
    '[Script Info]','ScriptType: v4.00+','PlayResX: '+width,'PlayResY: '+height,'WrapStyle: 2','ScaledBorderAndShadow: yes','',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Destaque,Arial Narrow,'+fontSize+',&H00FFFFFF,&H00FFFFFF,&H000D0A10,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,5,26,26,0,1','',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...events,''
  ].join('\n');
}

module.exports = {toAss};

