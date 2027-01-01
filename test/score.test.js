const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const SC = require('../src/score-core.js');
const { makeBackups } = require('../main/backup-core.js');
const set = (x, v, day) => { const was = SC.num(x.score); x.score = v; SC.change(x, was, day); return x; };

test('a later change keeps the old score with its dates', () => {
  const x = set({}, 7, '2026-11-02'); assert.equal(x.scoreLog, undefined); assert.equal(x.ratedAt, '2026-11-02');
  set(x, 8, '2027-01-01'); set(x, 8.5, '2027-02-01');
  assert.deepEqual(x.scoreLog, [{ score: 7, at: '2026-11-02', until: '2027-01-01' }, { score: 8, at: '2027-01-01', until: '2027-02-01' }]);
  assert.deepEqual(SC.history(x).map(r => [r.score, r.delta, !!r.current]), [[8.5, .5, true], [8, 1, false], [7, null, false]]);
});
test('trying scores out on one day is one change, and going back leaves no trace', () => {
  const x = set({}, 7, '2026-11-02');
  for (const v of [7.1, 7.2, 9, null, 8]) set(x, v, '2027-01-01');
  assert.deepEqual(x.scoreLog, [{ score: 7, at: '2026-11-02', until: '2027-01-01' }]); assert.equal(x.ratedAt, '2027-01-01');
  set(x, 7, '2027-01-01'); assert.deepEqual(x, { score: 7, ratedAt: '2026-11-02' });
});
test('a removed score is remembered, and scores from before dates work', () => {
  const x = { score: 6 }; set(x, null, '2027-01-01');
  assert.deepEqual(x, { score: null, scoreLog: [{ score: 6, at: null, until: '2027-01-01' }] });
  set(x, 6, '2027-03-01'); assert.equal(x.scoreLog.length, 1); assert.equal(x.ratedAt, '2027-03-01');
});
test('the same number written differently is not a change', () => {
  const x = { score: '7.0', ratedAt: '2026-11-02' }; assert.equal(SC.change(x, 7, '2027-01-01'), false); assert.equal(x.ratedAt, '2026-11-02');
});
test('past scores are found in older copies of the library', () => {
  const S = (date, s, at) => ({ date, scores: s == null ? {} : { a1: [s, at] } });
  const snaps = [S('2026-12-20', 8, '2026-12-18'), S('2026-11-10', 6), S('2026-12-01', 7, '2026-11-20'), S('2026-12-25', null), S('2026-12-28', 8.5, '2026-12-27')];
  assert.deepEqual(SC.fromSnapshots({ score: 9, ratedAt: '2026-12-30' }, 'a1', snaps, '2027-01-01'), [
    { score: 6, at: null, until: '2026-11-20' }, { score: 7, at: '2026-11-20', until: '2026-12-18' },
    { score: 8, at: '2026-12-18', until: '2026-12-27' }, { score: 8.5, at: '2026-12-27', until: '2026-12-30' }]);
  assert.deepEqual(SC.fromSnapshots({ score: 7, ratedAt: '2026-11-20' }, 'a1', [S('2026-12-01', 7, '2026-11-20')], '2027-01-01'), []);
  assert.deepEqual(SC.fromSnapshots({ score: 5 }, 'zz', snaps, '2027-01-01'), []);
});
test('backups hand over their scores, without the copies made before a restore', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-')), b = path.join(d, 'backups'); fs.mkdirSync(b);
  const lib = s => JSON.stringify({ artists: [], albums: [{ id: '1', score: s }, { id: '2', score: null }], tracks: [{ id: '9', score: 4, ratedAt: '2026-12-01' }] });
  fs.writeFileSync(path.join(b, 'runout-2026-12-20.json'), lib(7)); fs.writeFileSync(path.join(b, 'runout-pre-restore-2026-12-21-101010.json'), lib(1));
  fs.writeFileSync(path.join(b, 'runout-2026-12-22.json'), '{broken'); fs.writeFileSync(path.join(d, 'runout.pre-v7.json'), lib(6));
  const r = makeBackups(d).scores([path.join(d, 'runout.pre-v7.json'), path.join(d, 'nope.json')]);
  assert.equal(r.length, 2); assert.deepEqual(r[0], { date: '2026-12-20', scores: { a1: [7, null], t9: [4, '2026-12-01'] } });
  fs.rmSync(d, { recursive: true });
});
