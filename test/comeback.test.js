const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/comeback-core.js');
const lib = () => ({
  albums: [
    { id: 'ep', artistId: 'a', title: 'PUREFLOW', year: 2026, type: 'mini', score: 8, releaseDate: '2026-05-22', listened: true },
    { id: 'sg', artistId: 'a', title: 'CELEBRATION', year: 2026, type: 'single', score: null, releaseDate: '2026-04-24', listened: true },
    { id: 'old', artistId: 'a', title: 'CELEBRATION', year: 2024, type: 'single', releaseDate: '2024-01-01' },
    { id: 'later', artistId: 'a', title: 'PUREFLOW (English)', year: 2026, type: 'single', score: 5, releaseDate: '2026-06-22' },
    { id: 'un', artistId: 'a', title: 'Unheard', year: 2026, type: 'mini' }],
  tracks: [
    { id: 't1', albumId: 'ep', title: 'PUREFLOW', score: 9 }, { id: 't2', albumId: 'ep', title: 'CELEBRATION (feat. X)', score: null }, { id: 't3', albumId: 'ep', title: 'Bloom', score: 7 },
    { id: 's1', albumId: 'sg', title: 'Celebration', score: 6 }, { id: 'l1', albumId: 'later', title: 'PUREFLOW - English', score: 5 }],
  comebacks: [], trackedReleases: []
});
const EP = L => L.albums[0];

test('a new comeback fills in its title track and pre-release', () => {
  const L = lib(), c = C.make(EP(L), L, 'c1');
  assert.deepEqual(c.titleTrackIds, ['t1']);
  assert.deepEqual(c.preTrackIds, ['t2']);   // the April single, not the 2024 one or the later English version
});
test('title track is found when the release name carries a volume', () => {
  for (const [title, hit] of [['PUREFLOW pt.1', 1], ['PUREFLOW : Part 2', 1], ['PUREFLOW EP', 1], ['Something else', 0], ['Pt. 1', 0]]) {
    const L = lib(); EP(L).title = title;
    assert.equal(C.titleTracks(EP(L), L).length, hit, title);
  }
});
test('weights: all four parts, 40/20/20/20', () => {
  const L = lib(), c = C.make(EP(L), L, 'c1');
  c.mvs = [{ id: 'm', score: 9 }, { id: 'n', score: 8 }]; c.perf.score = 7;
  const s = C.score(c, L);
  assert.equal(s.parts.pre.score, 6);        // rated on the single, unrated on the EP
  assert.ok(Math.abs(s.score - (8 * 40 + 8.5 * 20 + 6 * 20 + 7 * 20) / 100) < 1e-9);
  assert.deepEqual([s.done, s.total, s.complete], [4, 4, true]);
});
test('parts that do not exist never lower the score', () => {
  const L = lib(), c = C.make(EP(L), L, 'c1');
  c.preTrackIds = []; c.noPerf = true; c.mvs = [{ id: 'm', score: 8 }];
  const s = C.score(c, L);
  assert.equal(s.score, 8); assert.equal(s.complete, true); assert.deepEqual(s.share, { release: 67, mv: 33, pre: 0, perf: 0 });
});
test('unrated parts make it provisional, extras never count', () => {
  const L = lib(), c = C.make(EP(L), L, 'c1');
  c.extras = [{ id: 'x', kind: 'concept', label: 'Teaser', score: 1 }];
  const s = C.score(c, L);
  assert.ok(Math.abs(s.score - (8 * 40 + 6 * 20) / 60) < 1e-9);
  assert.deepEqual([s.done, s.total, s.complete], [2, 4, false]);
  c.mvs = [{ id: 'm', score: 9 }, { id: 'n', score: null }];
  assert.equal(C.score(c, L).parts.mv.state, 'open');
});
test('release part falls back to the track average', () => {
  const L = lib(); EP(L).score = null;
  const p = C.parts(C.make(EP(L), L, 'c'), L).release;
  assert.deepEqual([p.score, p.from], [8, 'tracks']);
});
test('custom weights, and nonsense weights fall back', () => {
  const L = lib(), c = C.make(EP(L), L, 'c1'); c.mvs = [{ id: 'm', score: 10 }];
  L.comebackWeights = { release: 0, mv: 50, pre: 0, perf: 0 };
  assert.deepEqual([C.score(c, L).score, C.score(c, L).total], [10, 1]);
  L.comebackWeights = { release: 0, mv: 0, pre: 0, perf: 0 };
  assert.deepEqual(C.weights(L.comebackWeights), C.DEFAULT_WEIGHTS);
});
test('add many: caught releases only, pre-release singles belong to their EP', () => {
  const L = lib();
  assert.deepEqual(C.candidates(L, () => true).map(a => a.id), ['ep', 'later']);
  L.comebacks = [C.make(EP(L), L, 'c1')];
  assert.deepEqual(C.candidates(L, () => true).map(a => a.id), ['later']);
});
test('rollout pre-releases are picked up', () => {
  const L = lib(); L.albums = L.albums.filter(a => a.id !== 'sg');
  L.trackedReleases = [{ id: 'p', albumId: 'ep' }, { id: 'q', rolloutOf: 'p', title: 'Bloom', status: 'on-project' }];
  assert.deepEqual(C.make(EP(L), L, 'c').preTrackIds, ['t3']);
});
test('prune drops what was deleted', () => {
  const L = lib(); L.comebacks = [C.make(EP(L), L, 'c1'), C.make(L.albums[3], L, 'c2')];
  L.albums = L.albums.filter(a => a.id !== 'later'); L.tracks = L.tracks.filter(t => t.id !== 't2');
  C.prune(L);
  assert.deepEqual(L.comebacks.map(c => [c.id, c.preTrackIds.length]), [['c1', 0]]);
});
