const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/timeline-core.js');
const lib = x => ({ artists: [{ id: 'k', name: 'K', favorite: 0 }, { id: 'o', name: 'O' }], albums: [], tracks: [], ...x });
const run = (l, c) => T.build(l, { today: '2027-01-10', songs: l.tracks, isAlt: () => false, ...c });
const short = b => b.days.map(d => d.date + ' ' + d.items.map(i => i.type).join());

test('every dated score, with the one before it', () => {
  assert.deepEqual(T.scoreEvents({ score: 9, ratedAt: '2026-12-01', scoreLog: [{ score: 7, at: '2026-10-15', until: '2026-12-01' }] }), [{ date: '2026-10-15', score: 7, was: null }, { date: '2026-12-01', score: 9, was: 7 }]);
  assert.deepEqual(T.scoreEvents({ score: 9, ratedAt: '2026-12-01', scoreLog: [{ score: 7, at: null, until: '2026-12-01' }] }), [{ date: '2026-12-01', score: 9, was: 7 }]);
  assert.deepEqual(T.scoreEvents({ score: 8 }), []); assert.deepEqual(T.scoreEvents({ score: null }), []);
});
test('songs rated on one day share a card per release, and a month adds them up', () => {
  const b = run(lib({ albums: [{ id: 'al', artistId: 'k', score: 8.5, ratedAt: '2026-12-04' }, { id: 'old', artistId: 'k', score: 7 }],
    tracks: [{ id: 'b', albumId: 'al', num: 2, title: 'B', score: 9, ratedAt: '2026-12-04' }, { id: 'a', albumId: 'al', num: 1, title: 'A', score: 7, ratedAt: '2026-12-04' }, { id: 'u', albumId: 'old', title: 'U', score: 6 }] }));
  assert.deepEqual(short(b), ['2026-12-04 rate']);
  const it = b.days[0].items[0]; assert.deepEqual(it.songs.map(s => s.id), ['a', 'b']); assert.deepEqual(it.release, { score: 8.5, was: null });
  assert.equal(b.months[0].rated, 2); assert.equal(b.months[0].avg, 8); assert.equal(b.months[0].best.id, 'b'); assert.deepEqual(b.undated, { songs: 1, releases: 1 });
});
test('gigs you went to, past festivals, etchings without their words, duels and favourites\' releases', () => {
  const l = lib({ albums: [{ id: 'al', artistId: 'k', releaseDate: '2026-11-20', etchings: [{ id: 'e', text: 'secret', at: '2026-11-01', seenAt: '2026-12-24' }] }, { id: 'x', artistId: 'o', releaseDate: '2026-11-21' }, { id: 'early', artistId: 'k', releaseDate: '2020-01-01' }],
    gigs: [{ id: 'g', date: '2026-10-23', status: 'went', venue: 'Royal Arena', acts: [{ id: 's', name: 'K', role: 'head', artistId: 'k' }] }, { id: 'h', date: '2027-02-01', status: 'going', acts: [] }], setReviews: [{ slotId: 's', status: 'attended', score: 8 }],
    festivals: [{ id: 'f', name: 'RF', startDate: '2026-06-27', endDate: '2026-07-04' }, { id: 'n', name: 'Next', startDate: '2027-06-27', endDate: '2027-07-04' }],
    duelPools: [{ artistId: 'k', history: [{ at: '2026-12-30T12:00:00Z' }, { at: '2026-12-30T12:01:00Z' }] }] });
  const b = run(l);
  assert.deepEqual(short(b), ['2026-12-30 duels', '2026-12-24 back', '2026-11-20 release', '2026-11-01 etch', '2026-10-23 live', '2026-06-27 live']);
  assert.ok(!JSON.stringify(b.days.find(d => d.date === '2026-11-01')).includes('secret'));
  assert.equal(b.days[4].items[0].score, 8); assert.deepEqual([b.days[0].items[0].n, b.days[0].items[0].upTo], [2, 2]);
  assert.deepEqual(short(run(l, { off: new Set(['live', 'releases', 'etchings']) })), ['2026-12-30 duels']);
  assert.deepEqual(short(run(l, { only: 'o' })), []);
});
test('favourites keep their own order', () => {
  const a = ['x', 'y', 'z', 'w'].map(id => ({ id, name: id })), ids = () => T.favourites(a).map(x => x.id).join('');
  T.moveFavourite(a, 'z', null); T.moveFavourite(a, 'x', null); T.moveFavourite(a, 'y', null); assert.equal(ids(), 'zxy');
  T.moveFavourite(a, 'y', 'z'); assert.equal(ids(), 'yzx'); T.setFavourites(a, ['y', 'x']); assert.equal(ids(), 'yx'); assert.ok(!('favorite' in a[2]));
});
