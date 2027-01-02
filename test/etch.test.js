const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/etch-core.js');
const M = 60000, tr = n => Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), title: 'Song ' + (i + 1), durationMs: 3 * M }));
const plays = (ids, from = 0, gap = 3 * M) => ids.map((n, i) => ({ trackId: 't' + n, at: from + (i + 1) * gap }));

test('a record is finished when its last song ends after most of the others', () => {
  assert.equal(E.finished(tr(5), plays([1, 2, 3, 4, 5])), 15 * M);
  assert.equal(E.finished(tr(5), plays([1, 3, 5])), 9 * M);                     // two skipped
  assert.equal(E.finished(tr(5), plays([1, 5])), null);                         // only two of five
  assert.equal(E.finished(tr(5), plays([1, 2, 3, 4])), null);                   // stopped before the end
  assert.equal(E.finished(tr(5), plays([4, 2, 5, 1, 3])), 15 * M);              // shuffled, all of it
  assert.equal(E.finished(tr(5), [...plays([1, 2, 3, 4]), { trackId: 't5', at: 30 * 3600000 }]), null);   // the last one a day later
  assert.equal(E.finished(tr(1), plays([1])), 3 * M);
  assert.equal(E.finished([], plays([1])), null);
  const inst = [...tr(3), { id: 't4', title: 'Song 1 (Inst.)', durationMs: 3 * M }];
  assert.equal(E.finished(inst, plays([1, 2, 3])), 9 * M);                      // nobody waits for the instrumental
});
test('a line rests for a month after you leave it and after it was shown', () => {
  const a = { at: '2027-01-02' }, b = { at: '2026-01-01', seenAt: '2026-12-20' };
  assert.equal(E.backFrom(a), '2027-02-01');
  assert.equal(E.ready(a, '2027-01-31'), false); assert.equal(E.ready(a, '2027-02-01'), true);
  assert.equal(E.pick([a, b], '2027-01-10'), null);
  assert.equal(E.pick([a, b], '2027-01-19'), b); assert.equal(E.pick([a, b], '2027-03-01'), b); assert.equal(E.pick([], '2027-03-01'), null);
});
test('text: one line, at most 120 characters, split over rings between words', () => {
  assert.equal(E.clean('  a \n b  '), 'a b'); assert.equal(E.clean('x'.repeat(200)).length, 120);
  const r = E.rings('played this on repeat the week I got home from Japan', 24);
  assert.ok(r.every(x => x.length <= 24)); assert.equal(r.join(' '), 'played this on repeat the week I got home from Japan');
  const k = E.rings('가'.repeat(120), 56); assert.ok(k.length <= 4); assert.equal(k.join(''), '가'.repeat(120));
});
