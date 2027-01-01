const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/version-core.js');
const R = require('../src/recap-core.js');

// rel: [title, type, date, tracks?, extra?]; a track is a title or [title, ms, score]
function lib(rels) {
  const L = { artists: [{ id: 'A', name: 'Artist' }], albums: [], tracks: [] };
  rels.forEach(([title, type, date, tracks, extra], i) => {
    L.albums.push({ id: 'r' + i, artistId: 'A', title, type, year: +date.slice(0, 4), releaseDate: date, score: null, ...extra });
    (tracks || []).forEach((t, k) => { const [n, ms, sc] = Array.isArray(t) ? t : [t]; L.tracks.push({ id: `r${i}t${k}`, albumId: 'r' + i, title: n, num: k + 1, durationMs: ms ?? 200000, score: sc ?? null }); });
  });
  return L;
}
const of = L => { const v = V.versions(L), name = id => L.albums.find(a => a.id === id)?.title; return Object.fromEntries([...v.parent].map(([k, p]) => [name(k), p && name(p)])); };

test('remixes, language versions and special editions fold under the original', () => {
  assert.deepEqual(of(lib([
    ['LEMONADE - The 2nd Album', 'album', '2026-05-29', ['LEMONADE']], ['LEMONADE - The 2nd Album (GISELLE Special Version)', 'album', '2026-05-28'],
    ['LEMONADE (Zedd Extended Mix)', 'single', '2026-07-14'], ['Rich Man - The 6th Mini Album', 'ep', '2025-09-05'], ['Rich Man (English Version)', 'single', '2025-09-12'],
    ['iScreaM Vol.39 : Rich Man Remixes', 'single', '2025-10-01'], ['ELEVEN', 'single', '2021-12-01'], ['ELEVEN -Japanese version-', 'single', '2022-10-01'],
    ['Desire', 'album', '2023-02-14'], ['Desire: Everasking Edition', 'album', '2024-02-14'], ['WDA (Whole Different Animal) (feat. G-DRAGON)', 'single', '2026-05-11']
  ])), {
    'LEMONADE - The 2nd Album (GISELLE Special Version)': 'LEMONADE - The 2nd Album', 'LEMONADE (Zedd Extended Mix)': 'LEMONADE - The 2nd Album',
    'Rich Man (English Version)': 'Rich Man - The 6th Mini Album', 'iScreaM Vol.39 : Rich Man Remixes': 'Rich Man - The 6th Mini Album',
    'ELEVEN -Japanese version-': 'ELEVEN', 'Desire: Everasking Edition': 'Desire' });
});
test('releases that only sound like versions stay', () => {
  assert.deepEqual(of(lib([['Red', 'album', '2012-10-22'], ["Red (Taylor's Version)", 'album', '2021-11-12'], ['&TWICE', 'album', '2019-11-20'], ['&TWICE (Repackage)', 'album', '2020-02-05'],
    ['ALIVE', 'ep', '2024-08-28'], ['Live at the Gaol', 'album', '2020-08-01', ['Big - Live', 'Too Real - Live']], ['Dogrel', 'album', '2019-04-12', ['Big', 'Too Real']],
    ['Regret of the Times (2024 Remake Version) - SM STATION', 'single', '2024-01-15'], ['Blind', 'ep', '2025-01-01', ['Blind', 'Metal']], ['Asleep', 'album', '2026-01-01', ['Blind', 'Metal', 'Other']]])), {});
});
test('the track list gives a version away when the title does not', () => {
  assert.deepEqual(of(lib([['Supernova', 'single', '2024-05-13', ['Supernova']], ['RE:WORKS', 'single', '2024-10-07', ['Supernova (KENZIE RE:WORKS)', 'Supernova']],
    ['Dark Arts', 'single', '2025-07-15', ['Dark Arts', 'Dark Arts - Instrumental']]])), { 'RE:WORKS': 'Supernova' });
});
test('without the original: remixes are set aside, unless one of them holds the song', () => {
  assert.deepEqual(of(lib([['Simmer (Some Remix)', 'single', '2020-01-01', ['Simmer - Some Remix']]])), { 'Simmer (Some Remix)': null });
  assert.deepEqual(of(lib([['Better (Dance Remix)', 'single', '2023-10-27', ['Better - Dance Remix', 'Better']], ['Better (RAYE Remix)', 'single', '2023-09-29', ['Better - RAYE Remix']]])), { 'Better (RAYE Remix)': 'Better (Dance Remix)' });
  assert.deepEqual(of(lib([['GOLD (English Ver.)', 'single', '2024-10-15']])), {});
});
test('the edition you rated is the main one, and your own choice wins', () => {
  assert.deepEqual(of(lib([['Choke', 'album', '2025-02-07'], ['Choke (Deluxe)', 'album', '2025-10-30', [], { score: 8.5 }], ['Choke (X Remix)', 'single', '2025-03-01']])), { Choke: 'Choke (Deluxe)', 'Choke (X Remix)': 'Choke (Deluxe)' });
  assert.deepEqual(of(lib([['Song', 'single', '2025-01-01'], ['Song (X Remix)', 'single', '2025-02-01', [], { versionOf: 'main' }], ['Odd', 'single', '2025-03-01', [], { versionOf: 'other' }]])), { Odd: null });
});
test('one song, one score: filled in, followed and cleared together', () => {
  const L = lib([['Blind', 'ep', '2025-01-01', [['Blind', 189320], ['Extra', 100000]]], ['Asleep', 'album', '2026-01-01', [['Blind', 189500, 8], ['Blind - Remix', 189320], ['Extra', 150000, 5]]]]);
  const t = id => L.tracks.find(x => x.id === id), snap = () => new Map(L.tracks.map(x => [x.id, x.score])); let was = snap();
  t('r1t0').ratedAt = '2026-12-30';
  assert.equal(V.share(L, x => was.get(x.id)).filled.length, 1);
  assert.deepEqual([t('r0t0').score, t('r0t0').ratedAt, t('r0t0').heard], [8, '2026-12-30', true]);
  assert.equal(t('r1t1').score, null); assert.equal(t('r0t1').score, null);     // a remix and a shorter recording are other songs
  was = snap(); t('r0t0').score = 9; V.share(L, x => was.get(x.id)); assert.equal(t('r1t0').score, 9);
  was = snap(); t('r1t0').score = null; V.share(L, x => was.get(x.id)); assert.equal(t('r0t0').score, null);
});
test('two different scores for a song are left alone until you change one', () => {
  const L = lib([['A', 'single', '2025-01-01', [['S', 100000, 7]]], ['B', 'album', '2026-01-01', [['S', 100000, 8]]]]), was = new Map(L.tracks.map(x => [x.id, x.score]));
  const r = V.share(L, x => was.get(x.id)); assert.equal(r.set.length + r.filled.length, 0);
});
test('recap lists a song once, but keeps a pick made on another release', () => {
  const L = lib([['Blind', 'ep', '2026-01-01', [['Blind', 189320, 8]]], ['Asleep', 'album', '2026-05-01', [['Blind', 189320, 8]]], ['Asleep (Deluxe)', 'album', '2026-06-01']]);
  assert.deepEqual(R.candidates('song', 2026, L).map(d => d.id), ['r1t0']); assert.ok(R.eligible('song', 'r0t0', 2026, L));
  assert.deepEqual(R.candidates('release', 2026, L).map(d => d.title).sort(), ['Asleep', 'Blind']); assert.ok(R.eligible('release', 'r2', 2026, L));
});
test('a later single of a song that was already out goes under the release that had it first', () => {
  const pure = ['Pureflow', 'BOOMPALA', 'CELEBRATION'];
  assert.deepEqual(of(lib([
    ['CELEBRATION', 'single', '2026-04-24', ['CELEBRATION']], ['CELEBRATION (Remixes)', 'single', '2026-04-25', ['CELEBRATION - X Remix']], ['PUREFLOW', 'full', '2026-05-22', pure],
    ['BOOMPALA (Remixes)', 'single', '2026-05-23'], ['BOOMPALA (feat. SANTOS BRAVOS)', 'single', '2026-06-05', ['BOOMPALA (feat. SANTOS BRAVOS)', 'BOOMPALA']],
    ['CELEBRATION (feat. Someone)', 'single', '2026-07-01', ['CELEBRATION (feat. Someone)']],
    ['Perfect Night', 'single', '2023-10-27', ['Perfect Night']], ['Perfect Night (for FEARNOT)', 'single', '2024-08-09', ['Perfect Night (for FEARNOT)', 'Perfect Night']],
    ['New song', 'single', '2026-08-01', ['New song', 'BOOMPALA']]])), {
    'CELEBRATION (Remixes)': 'CELEBRATION', 'BOOMPALA (Remixes)': 'PUREFLOW', 'BOOMPALA (feat. SANTOS BRAVOS)': 'PUREFLOW', 'CELEBRATION (feat. Someone)': 'CELEBRATION', 'Perfect Night (for FEARNOT)': 'Perfect Night' });
  // an EP that gathers earlier singles, a later album, and an unknown order all stay
  assert.deepEqual(of(lib([['A', 'single', '2025-01-01', ['A']], ['B', 'single', '2025-02-01', ['B']], ['Both', 'ep', '2025-03-01', ['A', 'B']], ['All', 'album', '2025-04-01', ['A', 'B']]])), {});
  const y = lib([['Long', 'album', '2025-03-01', ['S', 'T']], ['S', 'single', '2025-02-01', ['S']]]); y.albums.forEach(a => delete a.releaseDate); assert.deepEqual(of(y), {});
});
