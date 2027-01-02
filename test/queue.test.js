const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../src/queue-core.js');

test('typing a score: comma, point or neither', () => {
  for (const [raw, v] of [['8.5', 8.5], ['8,5', 8.5], ['85', 8.5], ['875', 8.75], ['10', 10], ['7', 7], ['11', 1.1], [' 9 ', 9], ['', null]]) assert.equal(Q.parseScore(raw), v, raw);
  for (const raw of ['0', '0.5', '10.5', 'abc', '8.5.1', '1234', '.']) assert.equal(Q.parseScore(raw), undefined, raw);
});
test('the four piles', () => {
  const al = (id, x) => ({ id, type: 'mini', year: 2025, score: null, ...x }), t = (id, albumId, num, score, x) => ({ id, albumId, num, score, ...x });
  const albums = [al('half', { listened: true }), al('one', { listened: true }), al('heard', { listened: true }), al('new', {}), al('done', {}), al('scored', { score: 8 })];
  const tracks = [t('h2', 'half', 2, null), t('h1', 'half', 1, null), t('h3', 'half', 3, 8), t('o1', 'one', 1, 7), t('o2', 'one', 2, null), t('e1', 'heard', 1, null), t('n1', 'new', 1, null), t('d1', 'done', 1, 8), t('s1', 'scored', 1, 8)];
  const n = { n1: 90, e1: 120, h1: 3 }, P = Q.piles({ albums, tracks, songs: tracks, plays: x => n[x.id] }), ids = l => l.map(x => x.id).join();
  assert.equal(ids(P.played), 'e1,n1,h1');
  assert.equal(ids(P.almost), 'o2,h1,h2');   // fewest left first, then track order
  assert.equal(ids(P.heard), 'e1');
  assert.equal(ids(P.releases), 'done');
  const S = Q.piles({ albums, tracks, songs: tracks, resting: id => id === 'o2' || id === 'done' });
  assert.equal(ids(S.almost), 'h1,h2'); assert.equal(ids(S.releases), ''); assert.equal(ids(S.played), '');
});
test('asks for the release score once every song has one', () => {
  const ts = n => Array.from({ length: n }, () => ({ score: 8 }));
  assert.equal(Q.asksRelease({ type: 'mini', score: null }, ts(4)), true);
  assert.equal(Q.asksRelease({ type: 'mini', score: null }, [...ts(3), { score: null }]), false);
  assert.equal(Q.asksRelease({ type: 'mini', score: 7 }, ts(4)), false);
  assert.equal(Q.asksRelease({ type: 'single', score: null }, ts(1)), false);
});
