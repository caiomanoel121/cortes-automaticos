'use strict';

const {parseSrt} = require('./workflow-support');
const {captionPlace} = require('./editor-layout');

const pink = '&H009F55FF&';

const {timedWords} = require('./caption-words');

function stamp(time) {
  const units = Math.round(time*100);
  const pad = value => String(value).padStart(2,'0');
  return Math.floor(units/360000)+':'+pad(Math.floor(units/6000)%60)+':'+pad(Math.floor(units/100)%60)+'.'+pad(units%100);
}

function clean(text) {
  return text.replace(/\\/g,'/').replace(/\{/g,'(').replace(/\}/g,')');
}

function toAss(srt,words,{horizontal,captionY,captionPos,look}) {
  const lit = look?.color ? '&H00'+(look.color.slice(5)+look.color.slice(3,5)+look.color.slice(1,3)).toUpperCase()+'&' : pink;
  const width = horizontal ? 1920 : 1080;
  const height = horizontal ? 1080 : 1920;
  const place = captionPos && captionPlace(captionPos);
  const y = Math.round(height*(place ? place.y : captionY ?? (horizontal ? .8 : .39)));
  const x = Math.round(width*(place ? place.x : .5));
  const margin = place ? Math.round(width*(1-place.width*.9)/2) : 26;
  const fontSize = Math.round((horizontal ? 68 : 58)*(look?.scale || 1));
  const events = [];
  for (const cue of parseSrt(srt)) {
    const phrase = timedWords(cue,words);
    for (let index=0;index<phrase.length;index+=4) {
      const group = phrase.slice(index,index+4);
      for (const [active,word] of group.entries()) {
        if (Math.round(100*word.end) <= Math.round(100*word.start)) continue;
        const styled = group.map(({text},i) => {
          const safe = clean(text.toLocaleUpperCase('pt-BR'));
          return i === active ? '{\\c'+lit+'}'+safe+'{\\rDestaque}' : safe;
        }).join(' ');
        events.push('Dialogue: 0,'+stamp(word.start)+','+stamp(word.end)+',Destaque,,0,0,0,,{\\an5\\pos('+x+','+y+')}'+styled);
      }
    }
  }
  return [
    '[Script Info]','ScriptType: v4.00+','PlayResX: '+width,'PlayResY: '+height,'WrapStyle: '+(place ? 0 : 2),'ScaledBorderAndShadow: yes','',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Destaque,Arial Narrow,'+fontSize+',&H00FFFFFF,&H00FFFFFF,&H000D0A10,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,5,'+margin+','+margin+',0,1','',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',...events,''
  ].join('\n');
}

// Legenda comum em um lugar escolhido. Usa as mesmas medidas (384×288) que o FFmpeg dá a um SRT,
// para o estilo sair com o mesmo tamanho.
function placedAss(srt,{captionPos}) {
  const {x,y,width} = captionPlace(captionPos), margin = Math.round(384*(1-width*.9)/2), round = n => Math.round(n*10)/10;
  return [
    '[Script Info]','ScriptType: v4.00+','PlayResX: 384','PlayResY: 288','WrapStyle: 0','ScaledBorderAndShadow: yes','',
    '[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,16,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,5,'+margin+','+margin+',0,1','',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...parseSrt(srt).map(cue => 'Dialogue: 0,'+stamp(cue.start)+','+stamp(cue.end)+',Default,,0,0,0,,{\\an5\\pos('+round(384*x)+','+round(288*y)+')}'+clean(cue.text).replace(/\r?\n/g,'\\N')),''
  ].join('\n');
}

module.exports = {toAss,placedAss};

