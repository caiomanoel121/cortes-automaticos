const fs = require('node:fs');
const {writeAtomicJson} = require('./project-store');
const {profileKey} = require('./review-preferences');
const {normalizeSrt} = require('./subtitle-tools');

function words(text) {
  return [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu)].map(match => ({
    value:match[0], key:match[0].normalize('NFC').toLocaleLowerCase('pt-BR'), offset:match.index
  }));
}

function milliseconds(value) {
  const [h,m,s,ms] = value.split(/[:,.]/).map(Number);
  return ((h * 60 + m) * 60 + s) * 1000 + ms;
}

function cues(source) {
  return source.trim().split(/\r?\n(?:[ \t]*\r?\n)+/).map(block => {
    const [number,time,...lines] = block.split(/\r?\n/);
    const text = lines.join('\n');
    const [start,end] = (time || '').split(' --> ').map(milliseconds);
    return {number,time,start,end,text,tokens:words(text)};
  });
}

function context(list,index,start,end) {
  const cue = list[index];
  const previous = list[index-1], next = list[index+1];
  return {
    before:cue.tokens[start-1]?.key ?? (cue.start-previous?.end <= 1500 ? previous.tokens.at(-1)?.key : '') ?? '',
    after:cue.tokens[end]?.key ?? (next?.start-cue.end <= 1500 ? next.tokens[0]?.key : '') ?? ''
  };
}

function ruleKey(rule) {
  return JSON.stringify([rule.profile,rule.before,rule.from,rule.after]);
}

function extractRules(profile,original,corrected) {
  const source = cues(normalizeSrt(original));
  const edited = new Map(cues(normalizeSrt(corrected)).map(cue => [cue.time,cue]));
  const learned = new Map();
  for (let index = 0; index < source.length; index++) {
    const cue = source[index];
    const replacement = edited.get(cue.time);
    if (!replacement || replacement.text === cue.text) continue;
    const from = cue.tokens, to = replacement.tokens;
    let start = 0, left = from.length, right = to.length;
    while (start < left && start < right && from[start].value === to[start].value) start++;
    while (left > start && right > start && from[left-1].value === to[right-1].value) { left--; right--; }
    if (left === start || right === start || left-start > 4 || right-start > 4) continue;
    const text = replacement.text.slice(to[start].offset,to[right-1].offset+to[right-1].value.length)
      .replace(/\s+/g,' ');
    if (text.length > 100) continue;
    const rule = {profile,from:from.slice(start,left).map(word => word.key),text,...context(source,index,start,left)};
    learned.set(ruleKey(rule),rule);
  }
  return learned;
}

function applyRules(source,rules) {
  if (!source.trim() || !rules.length) return source;
  const byFirst = new Map();
  for (const rule of rules) {
    const first = rule.from[0];
    if (!byFirst.has(first)) byFirst.set(first,[]);
    byFirst.get(first).push(rule);
  }
  const list = cues(source);
  let changed = false;
  const output = list.map((cue,index) => {
    let cursor = 0, text = '';
    for (let start = 0; start < cue.tokens.length; start++) {
      const token = cue.tokens[start];
      const rule = byFirst.get(token.key)?.find(candidate => {
        const end = start + candidate.from.length;
        if (!candidate.from.every((key,i) => cue.tokens[start+i]?.key === key)) return false;
        const adjacent = context(list,index,start,end);
        return candidate.before === adjacent.before && candidate.after === adjacent.after;
      });
      if (!rule) continue;
      const last = cue.tokens[start + rule.from.length - 1];
      const endOffset = last.offset + last.value.length;
      changed ||= rule.text !== cue.text.slice(token.offset,endOffset);
      text += cue.text.slice(cursor,token.offset) + rule.text;
      cursor = endOffset;
      start += rule.from.length - 1;
    }
    return [cue.number,cue.time,text + cue.text.slice(cursor)].join('\n');
  });
  return changed ? output.join('\n\n') + '\n' : source;
}

function subtitleMemory(file) {
  const read = () => {
    try { return JSON.parse(fs.readFileSync(file,'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  };
  return {
    total() {
      const rules = read();
      if (!Array.isArray(rules)) throw new Error('Formato da memória de legendas inválido.');
      return rules.length;
    },
    learn(profile,original,corrected,{automatic=false} = {}) {
      if (automatic && (!original.trim() || !corrected.trim())) return {learned:0};
      const key = profileKey(profile);
      const newRules = extractRules(key,original,corrected);
      if (automatic && !newRules.size) return {learned:0};
      if (!newRules.size) throw new Error('Edite até quatro palavras por frase, mantendo o tempo da legenda, para ensinar uma correção. Outras alterações podem ser salvas no SRT.');
      const rules = new Map(read().map(rule => [ruleKey(rule),rule]));
      let learned = 0;
      for (const [id,rule] of newRules) {
        if (automatic && rules.get(id)?.text === rule.text) continue;
        rules.delete(id);
        rules.set(id,rule);
        learned++;
      }
      const saved = [...rules.values()].slice(-1500);
      if (learned) writeAtomicJson(file,saved);
      return {learned,total:saved.filter(rule => rule.profile === key).length};
    },
    apply(profile,source) {
      if (!source.trim()) return source;
      const key = profileKey(profile);
      let rules;
      try { rules = read().filter(rule => rule.profile === key); }
      catch (error) {
        console.warn('Não foi possível ler a memória de legendas:',error.message);
        return source;
      }
      return applyRules(source,rules);
    }
  };
}

module.exports = {subtitleMemory};
