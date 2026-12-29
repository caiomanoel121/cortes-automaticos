'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {refine} = require('./editorial.cjs');
const speech = (...lines) => lines.map((text,i) => ({text,start:2*i,end:2*i+1.8}));

test('inclui pergunta próxima e recupera o fim da resposta', () => {
  const lines = speech('Você saiu?', 'Não, fiquei porque', 'a ponte caiu.', 'E amanhã?');
  assert.deepEqual(refine(lines,1,1), {start_id:0,end_id:2});
  assert.deepEqual(refine(lines,2,2), {start_id:0,end_id:2});
});

test('respeita pausas, perguntas consecutivas e mudança de assunto', () => {
  const lines = speech('Tudo certo?', 'Eu corro.', 'Eu posso?', 'Foi ontem?');
  lines[0].end = 0.5;
  assert.deepEqual(refine(lines,1,1), {start_id:1,end_id:1});
  assert.deepEqual(refine(lines,3,3), {start_id:3,end_id:3});
});

test('não inventa limites sem pontuação nem corrige IDs inválidos', () => {
  const lines = speech('essa', 'foi', 'a', 'última', 'vez');
  assert.deepEqual(refine(lines,3,3), {start_id:3,end_id:3});
  assert.deepEqual(refine(lines,-1,10), {start_id:-1,end_id:10});
});
