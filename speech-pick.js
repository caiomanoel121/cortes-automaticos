'use strict';
// Escolhe os momentos só pela transcrição, pelas pausas e pela energia do áudio. Não usa IA.
const plain = text => String(text || '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const STOP = new Set(('para pela pelo pelos pelas como mais mas que com uma uns umas dos das nos nas num numa por sem sob ate isso isto esse essa esses essas este esta aquele aquela aquilo ele ela eles elas voce voces meu minha seu sua nosso nossa ' +
  'foi era sao ser estar esta estao tava tinha tem ter vai vou vamos fazer faz fez muito muita aqui ali entao porque quando onde quem qual cara gente tipo assim agora depois antes ainda tambem tudo todo toda nao sim bem coisa mesmo').split(' '));
const HOOK = /\b(?:voce (?:ja|sabe|sabia)|sabe (?:o que|quando|qual|por)|imagina|todo mundo|ninguem|nunca|a verdade|verdade e que|mentira|segredo|o maior|a maior|o pior|a pior|erro|o dia (?:em )?que|uma vez|quase|perdi|descobri|o que aconteceu|olha (?:so|isso|o que)|presta atencao|se eu|se voce|por que|e se )\b/;
const OPEN = /^(?:e|mas|ai|dai|entao|porque|que|isso|esse|essa|ele|ela|eles|elas|so que|ne|tipo|por isso|dai|alem disso|tambem|ou|nem|la)\b/;
const REACT = /\b(?:meu deus|caraca|caramba|nossa|caralho|porra|puta|mano do ceu|nao acredito|nao e possivel|serio|que isso|kkk+|haha+|socorro|absurdo|incrivel|loucura|ganhei|ganhamos|perdemos|consegui|acertei|morri|chorei|chorando|rindo|gritou|medo|vergonha)\b/;
const PAYOFF = /\b(?:por isso|no final|no fim|resultado|desde entao|desde aquele|hoje eu|ate hoje|moral|foi assim|descobri|deu certo|deu errado|ganhamos|ganhei|vencemos|venci|perdemos|consegui|acertei|nunca mais|acabou|resolveu|aprendi|ou seja|na verdade|a partir dai)\b/;
const FILLER = /\b(?:se inscrev\w*|inscrito|deixa? o like|sininho|patrocin\w*|cupom|link na|bom dia|boa tarde|boa noite|obrigad[oa] pel\w*|salve|valeu pel\w*|testando|microfone|obs|fps|bitrate|ta me ouvindo|voces (?:tao|estao) (?:me )?ouvindo|ja volto|volto ja|vou (?:pegar|beber) (?:uma )?agua|carregando|abrir a live|configura\w*)\b/;
// Papo genérico, que não leva a lugar nenhum.
const VAGUE = /\b(?:cada (?:um|caso)|depende (?:muito|da|do|de)|e complicado|a vida e assim|posso estar errado|e o que eu acho|faz parte|e isso ai|sei la|o que (?:e que )?(?:eu )?(?:posso fazer|faco|vou fazer)|nao tenho o que dizer|conto (?:isso )?(?:depois|outro dia|em outr\w+)|historia e longa|vamos seguir|vamos continuar|apoio d[aeo]|oferecimento)\b/;
// Começo de história: apresenta alguém, um lugar ou um tempo.
const INTRO = /^(?:um|uma|quando|teve|tinha|era|eu|a gente|em|no|na|ha|faz|alguem|vocês?|voces|todo|toda|essa|esse|todos|\d+|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/;
// Continua o que veio antes: tirar esta frase deixa a história pela metade.
const CONTINUES = /^(?:e|mas|ai|dai|entao|ele|ela|eles|elas|so que|por isso|no dia seguinte|na hora|depois|no fim|no final|ate que|de repente|naquel[ae]|nisso|resultado|quando ele|quando ela|o cara|a mulher|o homem)\b/;
const clamp = (value,low,high) => Math.max(low,Math.min(high,value));
const ends = text => /[.!?…]["'’”)]?\s*$/.test(text);

// O reconhecimento costuma pular o ponto, mas começa a frase nova com maiúscula.
const STARTS = new Set('a ah ai agora ainda ali antes ao aqui as assim ate bom cada cara com como da dai de depois do e ela ele eles em entao era essa esse esta eu faz foi gente ha hoje imagina isso ja la mais mano mas me meu minha muita na nada nao ne nem nessa nesse ninguem no nos nossa num numa o olha onde os ou para pessoal pois por porque porra pra primeiro qual quando quanto que quem se sem ser seu sim so tem tinha tipo todo tudo um uma vai vamos velho voce voces'.split(' '));
const starts = text => /^[^\p{L}]*\p{Lu}/u.test(text) && STARTS.has(plain(text).match(/[a-z]+/)?.[0]);
const size = text => text.split(/\s+/).length;
function words(text) { return (plain(text).match(/[a-z0-9]{3,}/g) || []).filter(word => !STOP.has(word)).map(word => word.slice(0,6)); }

// Junta os pedaços do reconhecimento em frases inteiras.
function sentences(segments) {
  const list = [];
  let open = null;
  segments.forEach((segment,index) => {
    const text = String(segment.text || '').trim();
    if (!text || !(segment.end > segment.start)) return;
    const word = !/\s/.test(text);
    if (open && (segment.start - open.end >= .7 || word && size(open.text) > 2 && starts(text) || word && size(open.text) >= 24 && /,$/.test(open.text))) { list.push(open); open = null; }
    if (open) { open.end = Math.max(open.end,segment.end); open.last = index; open.text += ' ' + text; }
    else open = {start:segment.start,end:segment.end,first:index,last:index,text};
    if (ends(text) || open.end - open.start >= 18) { list.push(open); open = null; }
  });
  if (open) list.push(open);
  return list;
}

function describe(list,{peaks = [],request = '',replay = () => undefined} = {}) {
  const wanted = new Set(words(request));
  const bags = list.map(item => new Set(words(item.text)));
  const speed = list.map(item => item.text.split(/\s+/).length / Math.max(.5,item.end - item.start));
  const usual = [...speed].sort((a,b) => a - b)[Math.floor(speed.length / 2)] || 1;
  // Quanto o assunto muda entre a frase anterior e esta.
  const shift = list.map((_,index) => {
    if (!index) return 1;
    const before = new Set(bags.slice(Math.max(0,index - 4),index).flatMap(bag => [...bag]));
    const after = new Set(bags.slice(index,index + 4).flatMap(bag => [...bag]));
    let shared = 0; for (const word of after) if (before.has(word)) shared++;
    return 1 - Math.min(1,shared / Math.max(1,Math.min(before.size,after.size)) * 4);
  });
  let peak = 0;
  return list.map((item,index) => {
    const text = plain(item.text), gap = index ? item.start - list[index - 1].end : 3, next = index + 1 < list.length ? list[index + 1].start - item.end : 3;
    while (peak < peaks.length && peaks[peak] < item.start) peak++;
    let loud = 0; for (let i = peak; i < peaks.length && peaks[i] < item.end; i++) loud++;
    const question = /\?/.test(item.text), filler = FILLER.test(text) || VAGUE.test(text);
    const following = index + 1 < list.length && next < 1.5 ? plain(list[index + 1].text) : '';
    return {...item,shift:shift[index],filler,asked:[...bags[index]].filter(word => wanted.has(word)).length,
      open:(question ? 7 : 0) + (HOOK.test(text) ? 9 : 0) + (/\d|\b(?:mil|cem|milhoes)\b/.test(text) ? 2 : 0) + (OPEN.test(text) && !/^ess[ea] \w+ (?:que|e|foi)\b/.test(text) ? -9 : INTRO.test(text) ? 6 : /^(?:o|a|os|as)\b/.test(text) ? -2 : 2)
        + clamp(gap * 6,0,7) + shift[index] * 6 + (REACT.test(text) ? 2 : 0) - (filler ? 25 : 0) - (item.text.split(/\s+/).length < 3 ? 4 : 0),
      close:(ends(item.text) ? 3 : -5) + (PAYOFF.test(text) ? 8 : 0) + (REACT.test(text) ? 4 : 0) + (/!/.test(item.text) ? 3 : 0) + (question ? -14 : 0)
        + clamp(next * 6,0,7) + (index + 1 < list.length ? shift[index + 1] * 6 : 6) - (filler ? 25 : 0) - (CONTINUES.test(following) && !FILLER.test(following) && !VAGUE.test(following) ? 12 : 0),
      body:(REACT.test(text) ? 5 : 0) + (/!/.test(item.text) ? 3 : 0) + (question ? 2 : 0) + (HOOK.test(text) ? 2 : 0) + Math.min(6,loud * 3) + clamp((speed[index] / usual - 1) * 5,-2,4) - (filler ? 14 : 0)};
  });
}

// A fala que mais chama atenção no corte, copiada como foi dita. O fim da história fica de fora.
function headline(text) {
  const all = (Array.isArray(text) ? text : [String(text || '')]).flatMap(line => line.split(/(?<=[.!?…])\s+/)).map(line => line.trim()).filter(Boolean);
  const lines = all.length > 1 ? all.slice(0,-1) : all;
  const options = lines.flatMap((line,index) => (line.length <= 74 ? [line] : [...line.split(/,\s+/).reduce((all,part) => all.done || (all.text + ', ' + part).length > 74 && all.text ? {...all,done:true} : {text:all.text ? all.text + ', ' + part : part},{text:''}).text.split('\n'),...line.split(/,\s+/)]).map((part,piece) => {
    const clean = part.replace(/[\s.,;:]+$/,''), value = plain(clean), count = clean.split(/\s+/).length;
    return clean.length < 18 || clean.length > 74 || count < 4 || FILLER.test(value) || VAGUE.test(value) || /\b(?:caralho|porra|puta|merda|foder|foda)\b/.test(value) ? null
      : {text:clean,score:(HOOK.test(value) ? 9 : 0) + (/\?$/.test(clean) ? 7 : 0) + (REACT.test(value) ? 4 : 0) + (/\d/.test(value) ? 2 : 0) + (OPEN.test(value) ? -7 : 2) + Math.min(5,words(clean).length) - index * .6 - piece * 2};
  })).filter(Boolean).sort((a,b) => b.score - a.score);
  return options[0] ? options[0].text[0].toUpperCase() + options[0].text.slice(1) : '';
}

// limits: {min,max,exact}. exact mantém a duração pedida nos vídeos longos.
function pick(segments,{words:timed,min,max,ideal = 0,exact = false,limit = 12,ranges,videoEnd,peaks,request,replay} = {}) {
  // Com o tempo de cada palavra, o corte começa e termina na frase certa.
  const fine = timed?.length > segments.length * 2 && timed.every(item => !/\s/.test(String(item.text || '').trim()));
  const list = describe(sentences(fine ? timed : segments),{peaks,request}), found = [];
  const body = [0], broken = [0], quiet = [0], asked = [0];
  list.forEach((item,index) => {
    body.push(body[index] + item.body);
    asked.push(asked[index] + item.asked);
    broken.push(broken[index] + (index ? Math.max(0,item.shift - .75) * 4 : 0) + (item.filler ? 1.5 : 0));
    quiet.push(quiet[index] + (index ? Math.max(0,item.start - list[index - 1].end - 1) : 0));
  });
  // Corte curto demais perde a história: abaixo da duração desejada, cada segundo a menos custa.
  const wish = clamp(ideal,min,max), growth = ideal ? .3 : .4;
  const whole = ranges || [{start:0,end:videoEnd ?? list.at(-1)?.end ?? 0}], chosen = [];
  const search = areas => { for (const range of areas) {
    if (exact) {
      // O trecho tem tamanho fixo: perto do fim ele recua para caber.
      let tail = 0;
      for (let first = 0; first < list.length; first++) {
        const start = Math.min(list[first].start,range.end - max), end = start + max;
        if (start < range.start - .01 || list[first].start < range.start || list[first].start >= range.end) continue;
        tail = Math.max(tail,first);
        while (tail + 1 < list.length && list[tail + 1].start < end) tail++;
        const raw = 40 + list[first].open + clamp((body[tail + 1] - body[first]) / Math.sqrt(tail - first + 1) * 1.6,-20,30)
          - clamp((quiet[tail + 1] - quiet[first + 1]) / 15,0,20) + clamp((asked[tail + 1] - asked[first]) * 4,0,30) + ((replay?.(start,end) ?? 50) - 50) * .16;
        found.push({start,end,first,last:tail,raw});
      }
      continue;
    }
    for (let first = 0; first < list.length; first++) {
      const from = list[first];
      if (from.start < range.start || from.start >= range.end) continue;
      let best = null;
      for (let last = first; last < list.length; last++) {
        const to = list[last], end = to.end, length = end - from.start;
        if (end > range.end + .01 || length > max + .01) break;
        if (length < min) continue;
        const count = last - first + 1, heat = replay?.(from.start,end);
        // Frases a mais só valem se trouxerem algo: a média segura a duração.
        const score = 50 + from.open + to.close + clamp((body[last + 1] - body[first]) / Math.pow(count,growth) * 1.5,-20,26)
          - (broken[last + 1] - broken[first + 1]) * (max > 300 ? .4 : 2.2) - clamp((quiet[last + 1] - quiet[first + 1]) * 1.5,0,18)
          - (length < 18 ? 5 : 0) - (ideal ? Math.max(0,1 - length / wish) * 24 + clamp((length / wish - 1.6) * 6,0,10) : 0) + clamp((asked[last + 1] - asked[first]) * 9,0,36) + (Number.isFinite(heat) ? (heat - 50) * .16 : 0);
        if (!best || score > best.raw) best = {start:from.start,end,first,last,raw:score};
      }
      if (best) found.push(best);
    }
  } };
  const choose = () => { for (const item of found.sort((a,b) => b.raw - a.raw || a.start - b.start)) {
    if (chosen.length >= limit) break;
    if (chosen.some(other => item.end > other.start && item.start < other.end)) continue;
    // A mesma história contada de novo não vira outro corte.
    item.bag ??= new Set(words(list.slice(item.first,item.last + 1).map(row => row.text).join(' ')));
    if (max <= 300 && chosen.some(other => { let same = 0; for (const word of item.bag) if (other.bag.has(word)) same++; return same >= 8 && same / Math.min(item.bag.size,other.bag.size) > .8; })) continue;
    chosen.push(item);
  } };
  search(whole); choose();
  // O que sobrou entre os escolhidos pode ter outro momento bom, só que mais curto.
  for (let turn = 0; ideal && turn < 4 && chosen.length && chosen.length < limit; turn++) {
    const before = chosen.length, taken = chosen.slice().sort((a,b) => a.start - b.start), gaps = [];
    for (const range of whole) {
      let from = range.start;
      for (const item of taken) if (item.end > range.start && item.start < range.end) { if (item.start - from >= min) gaps.push({start:from,end:item.start}); from = Math.max(from,item.end); }
      if (range.end - from >= min) gaps.push({start:from,end:range.end});
    }
    found.length = 0; search(gaps); choose();
    if (chosen.length === before) break;
  }
  return chosen.sort((a,b) => b.raw - a.raw || a.start - b.start).map(item => ({start:item.start,end:item.end,score:Math.round(clamp(item.raw,0,100)),
    text:list.slice(item.first,item.last + 1).map(row => row.text).join(' '),
    headline:headline(list.slice(item.first,item.last + 1).map(row => row.text)),
    before:list.slice(Math.max(0,item.first - 2),item.first).map(row => row.text).join(' ').slice(-240),
    after:list.slice(item.last + 1,item.last + 3).map(row => row.text).join(' ').slice(0,240)}));
}
module.exports = {pick,sentences,headline};
