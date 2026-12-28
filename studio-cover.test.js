const test = require('node:test');
const assert = require('node:assert/strict');
const {hookTimes,frameScore} = require('./studio-cover');

test('usa o tempo absoluto do gancho e respeita cortes curtos', () => {
  for (const end of [80.5,110]) {
    const times = hookTimes(80,end);
    assert.equal(new Set(times).size,6);
    assert.ok(times.every(t => t >= 80 && t < Math.min(end,84)));
  }
});

test('prefere detalhes visíveis a quadros pretos, brancos ou planos', () => {
  const score = (...values) => frameScore(values.flatMap(x => [x,x,x,255]),2);
  for (const gray of [0,128,255]) {
    assert.ok(score(70,140,150,60) > score(gray,gray,gray,gray));
  }
});
