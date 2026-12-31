'use strict';
// Titles and descriptions come from the speech. The model picks and may shorten a line; it may not reword it,
// because small models invent facts.
const plain=text=>String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const tokens=text=>[...plain(text).matchAll(/([\p{L}\p{N}]+)([^\p{L}\p{N}]*)/gu)].map(([,word,after])=>({word,stop:/[.!?…]/.test(after)}));
// Dropping one of these words changes what was said.
const KEEP=new Set('nao nunca jamais nem nenhum nenhuma ninguem sem quase se talvez parece parecia so acho achei achava'.split(' '));
const LOOSE=new Set('com na no nas nos da de do das dos que pra para e mas porque se em um uma o a os as por ao meu minha seu sua'.split(' '));
function spoken(text,speech){
  const own=tokens(text),heard=tokens(speech);
  if(own.length<3||LOOSE.has(own.at(-1).word))return false;
  const match=(from,at)=>{
    let i=from;
    for(let k=at;k<own.length;k++){
      let skipped=0;
      while(k&&heard[i]&&heard[i].word!==own[k].word){
        if(KEEP.has(heard[i].word)||heard[i-1]?.stop||heard[i].stop||++skipped>6)return false;
        i++;
      }
      if(heard[i]?.word!==own[k].word)return false;
      i++;
    }
    return true;
  };
  return heard.some((h,i)=>{
    if(h.word!==own[0].word)return false;
    for(let j=i-1;j>=Math.max(0,i-3)&&!heard[j].stop;j--)if(KEEP.has(heard[j].word))return false;
    return match(i,0);
  });
}
function modelText(text,limit){
  if(typeof text!=='string')return '';
  const clean=text.replace(/[\r\n\t]+/g,' ').replace(/\.{3,}/g,'…').replace(/\s+/g,' ').trim().replace(/^["“”'«]+|["“”'»]+$/g,'').trim();
  return clean.length<=limit?clean:'';
}
function tags(list){
  if(!Array.isArray(list))return [];
  const found=list.filter(t=>typeof t==='string'&&!/[<>]/.test(t)).map(t=>t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')).filter(t=>t.length>=3&&t.length<=24);
  return [...new Set(found)].slice(0,3).map(t=>'#'+t);
}
function networks({title,description,tags:list=[]}){
  const join=(parts,by)=>parts.filter(Boolean).join(by),short=title.length<=100?title:title.slice(0,100).replace(/\s+\S*$/,'')||title.slice(0,100);
  const closed=/[.!?…]$/.test(title)?title:title+'.';
  return {youtube:{title:short,description:join([description,[...list,'#Shorts'].join(' ')],'\n\n')},
    tiktok:{description:join([closed,description,list.join(' ')],' ')},
    instagram:{description:join([title,description,list.join(' ')],'\n\n')}};
}
module.exports={spoken,modelText,tags,networks};
