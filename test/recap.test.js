const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/recap-core.js');
const al = (id, artistId, title, year, type, score, releaseDate) => ({ id, artistId, title, year, type, score, releaseDate, listened: true });
const tr = (id, albumId, title, score) => ({ id, albumId, title, score });
const lib = () => ({
  artists: [{ id: 'k', name: 'ILLIT', tags: ['K-Pop'], debut: 2026, members: [{ id: 'm', name: 'Wonhee' }] }, { id: 'x', name: 'yeule', tags: ['art pop'] }],
  albums: [al('mini', 'k', 'bomb', 2026, 'mini', 8, '2026-06-16'), al('pre', 'k', 'Cherish', 2026, 'single', 7, '2026-05-01'), al('lp', 'x', 'Softscars', 2026, 'album', 7.5), al('old', 'x', 'Older', 2020, 'album', 9)],
  tracks: [tr('t1', 'mini', 'bomb', 9), tr('t2', 'mini', 'Cherish', null), tr('t3', 'mini', 'jellyous', 8.5), tr('s1', 'pre', 'Cherish', 7), tr('l1', 'lp', 'dazies', 9.5)],
  comebacks: [{ id: 'c', artistId: 'k', releaseId: 'mini', titleTrackIds: ['t1'], preTrackIds: ['t2'], mvs: [{ id: 'v', title: '', score: 9 }], perf: { score: 8 }, extras: [] }], awards: []
});
const ids = (key, L = lib(), o) => R.candidates(key, 2026, L, o).map(d => d.id);

test('general awards ignore the K-pop scope and stay within the year', () => {
  assert.deepEqual(R.catsFor('all').some(c => c.key[0] === 'k'), false);
  assert.deepEqual(ids('album'), ['lp']);
  assert.equal(R.whyIneligible('album', 'mini', 2026, lib()), 'Not a full-length album (mini)');
  assert.equal(R.whyIneligible('release', 'old', 2026, lib()), 'Released 2020, not eligible for 2026');
});
test('K-pop awards: who can be picked', () => {
  assert.deepEqual(ids('kComeback'), ['c']); assert.deepEqual(ids('kTitle'), ['t1']); assert.deepEqual(ids('kBside'), ['t3']);
  assert.deepEqual(ids('kMv'), ['v']); assert.deepEqual(ids('kPerf'), ['c']); assert.deepEqual(ids('kRookie'), ['k']);
  assert.deepEqual(ids('kBias', lib(), { biasOrder: ['k:m', 'k:gone'] }), ['k:m']);
});
test('only fully rated comebacks are suggested; the bias needs duels first', () => {
  const L = lib(); assert.equal(R.suggestion('kComeback', 2026, L).id, 'c');
  L.comebacks[0].perf.score = null; assert.equal(R.suggestion('kComeback', 2026, L), null);
  const o = { biasOrder: ['k:m'] };
  assert.equal(R.suggestion('kBias', 2026, L, o), null); assert.equal(R.suggestion('kBias', 2026, L, { ...o, biasRanked: true }).id, 'k:m');
});
test('the K-pop year: months, averages and what is left to add', () => {
  const L = lib(); let K = R.kpopYear(2026, L);
  assert.deepEqual([K.months[5].length, K.undated.length, K.groups, K.complete, K.missing.length], [1, 0, 1, 1, 0]);
  L.comebacks = []; K = R.kpopYear(2026, L);
  assert.deepEqual(K.missing.map(a => a.id), ['mini']);   // the May single belongs to the mini album
});
test('awards from before Year Recap still convert', () => {
  assert.deepEqual(R.migrateAwards([{ year: 2024, aoty: 'a', soty: 'b' }, null]), [{ year: 2024, picks: { release: { id: 'a', note: '' }, song: { id: 'b', note: '' } }, finalizedAt: null }]);
});

test('Recap opens on last year in January, until that year is finalised', () => {
  const RC = require('../src/recap-core.js'), ys = [2027, 2026, 2025];
  assert.equal(RC.startYear(ys, '2027-01-01', []), 2026);
  assert.equal(RC.startYear(ys, '2027-01-31', [{ year: 2026, finalizedAt: null }]), 2026);
  assert.equal(RC.startYear(ys, '2027-01-05', [{ year: '2026', finalizedAt: '2027-01-04' }]), 2027);
  assert.equal(RC.startYear(ys, '2027-02-01', []), 2027);
  assert.equal(RC.startYear([2027], '2027-01-01', []), 2027);
});
test('a performance goes by the name of its video, and by its release without one', () => {
  const R = require('../src/recap-core.js');
  const lib = perf => ({ artists: [{ id: 'k', name: 'LE SSERAFIM', tags: ['k-pop'] }], tracks: [], awards: [],
    albums: [{ id: 'al', artistId: 'k', title: 'PUREFLOW', year: 2026, type: 'mini', cover: 'cover.jpg' }],
    comebacks: [{ id: 'c', artistId: 'k', releaseId: 'al', titleTrackIds: [], preTrackIds: [], mvs: [], extras: [], perf }] });
  const d = perf => { const { title, sub, cover, score } = R.describe('perf', 'c', lib(perf)); return { title, sub, cover, score }; };
  assert.deepEqual(d({ score: 10, url: 'https://youtu.be/x', title: 'BOOMPALA stage', thumb: 't.jpg' }), { title: 'BOOMPALA stage', sub: 'LE SSERAFIM · PUREFLOW', cover: 't.jpg', score: 10 });
  assert.deepEqual(d({ score: 9, url: '' }), { title: 'PUREFLOW', sub: 'LE SSERAFIM', cover: 'cover.jpg', score: 9 });
});
