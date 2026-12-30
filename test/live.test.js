const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/live-core.js');
const R = require('../src/recap-core.js');
const T = '2026-12-30';
const act = (id, name, role = 'head') => ({ id, name, role, artistId: null });
const gig = (id, date, status, acts, extra) => ({ id, date, status, acts, venue: 'VEGA', city: 'Copenhagen', ...extra });
const rev = (slotId, score, status = 'attended') => ({ id: 'r' + slotId, slotId, status, score });
const lib = () => ({
  artists: [], albums: [], tracks: [], festivalActs: [{ id: 'fa', festivalId: 'f', name: 'Fest act' }],
  festivals: [{ id: 'f', name: 'Roskilde', startDate: '2026-06-27', endDate: '2026-07-04' }, { id: 'n', name: 'Next', startDate: '2027-06-26', endDate: '2027-07-03' }],
  festivalSlots: [{ id: 's', festivalId: 'f', actId: 'fa' }],
  gigs: [gig('soon', '2027-03-12', 'going', [act('a1', 'yeule')]), gig('tba', '', 'interested', [act('a2', 'aespa')]), gig('open', '2026-12-01', 'going', [act('a3', 'Mitski')]),
    gig('unrated', '2026-11-01', 'went', [act('a4', 'Laufey')]), gig('great', '2026-05-02', 'went', [act('a5', 'Charli'), act('a6', 'Opener', 'support')]),
    gig('duo', '2025-02-01', 'went', [act('a7', 'A'), act('a8', 'B')]), gig('missed', '2025-01-01', 'missed', [act('a9', 'C')])],
  setReviews: [rev('s', 8), rev('a5', 9), rev('a6', 4), rev('a7', 8), rev('a8', 7), rev('a4', null)]
});
test('timeline: coming up, still to answer, and years', () => {
  const t = L.timeline(lib(), T, 'all');
  assert.deepEqual(t.up.map(i => i.id), ['soon', 'n', 'tba']);
  assert.deepEqual(t.todo.map(i => [i.id, i.state]), [['open', 'open'], ['unrated', 'went']]);
  assert.deepEqual(t.years.map(y => [y.year, y.items.map(i => i.id), y.gigs, y.festivals]), [['2026', ['f', 'great'], 1, 1], ['2025', ['duo', 'missed'], 1, 0]]);
  assert.deepEqual(L.timeline(lib(), T, 'gigs').years[0].items.map(i => i.id), ['great']);
});
test('the headliner makes the score; two headliners share it; a missed act does not count', () => {
  const D = lib(), M = L.reviewMap(D), g = id => D.gigs.find(x => x.id === id);
  assert.equal(L.gigScore(g('great'), M), 9); assert.equal(L.gigScore(g('duo'), M), 7.5); assert.equal(L.gigName(g('duo')), 'A + B');
  M.get('a5').status = 'missed'; assert.equal(L.gigScore(g('great'), M), null);
});
test('today still counts as upcoming, and dates read naturally', () => {
  assert.equal(L.gigState(gig('x', T, 'going', []), null, T), 'upcoming');
  assert.deepEqual(['2026-12-30', '2026-12-31', '2027-01-11', '2027-03-30', '2024-12-30', ''].map(d => L.when(d, T)), ['Today', 'Tomorrow', 'In 12 days', 'In 3 months', '2 years ago', 'Date to be announced']);
});
test('quick add: empty lines are skipped, wrong ones say why', () => {
  let n = 0; const id = () => 'i' + n++;
  assert.equal(L.quickGig({}, T, id), null);
  assert.equal(L.quickGig({ artist: 'X' }, T, id).error, 'When was it?'); assert.match(L.quickGig({ artist: 'X', date: '2027-01-01' }, T, id).error, /hasn't been/); assert.match(L.quickGig({ artist: 'X', date: '2020-01-01', score: '11' }, T, id).error, /1 to 10/);
  const { gig: g, review: r } = L.quickGig({ artist: ' X ', date: '2020-01-01', score: '8,5' }, T, id);
  assert.deepEqual([g.acts[0].name, r.score, r.slotId === g.acts[0].id, g.noScore], ['X', 8.5, true, false]);
});
test('Live set of the year counts gigs and festival sets', () => {
  assert.deepEqual(R.candidates('liveSet', 2026, lib()).map(d => [d.title, d.score]), [['Charli', 9], ['Fest act', 8], ['Opener', 4], ['Laufey', null]]);
  assert.match(R.whyIneligible('liveSet', 'ra7', 2026, lib()), /2025/);
});
