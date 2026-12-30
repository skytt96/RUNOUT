// Deezer answers (trimmed from real recorded ones) → the shapes the app imports.
const test = require('node:test');
const assert = require('node:assert');
const util = require('../main/util.js');

const artist = { id: 27, name: 'Daft Punk', link: 'https://www.deezer.com/artist/27', picture_medium: 'https://img/a-m.jpg', picture_xl: 'https://img/a-xl.jpg', nb_album: 32, nb_fan: 4117751, type: 'artist' };
const track = (n, extra) => ({ id: 3135550 + n, title: `Song ${n}`, link: `https://www.deezer.com/track/${3135550 + n}`, duration: 320, track_position: n, disk_number: 1, artist: { id: 27, name: 'Daft Punk' }, type: 'track', ...extra });
const album = { id: 302127, title: 'Discovery', link: 'https://www.deezer.com/album/302127', cover_medium: 'https://img/c-m.jpg', cover_xl: 'https://img/c-xl.jpg', label: 'Parlophone', nb_tracks: 14, release_date: '2001-03-07', record_type: 'album', artist, contributors: [artist] };
const listed = (id, title, release_date, record_type) => ({ id, title, link: `https://www.deezer.com/album/${id}`, cover_medium: 'm', cover_xl: 'x', release_date, record_type, type: 'album' });
const B = 'https://api.deezer.com';

const answers = {
  '/search/artist?limit=8&q=daft%20punk': { data: [artist], total: 1 },
  '/album/302127': album,
  '/album/302127/tracks?limit=100': { data: [track(1), track(2)], total: 3, next: `${B}/album/302127/tracks?limit=100&index=2` },
  '/album/302127/tracks?limit=100&index=2': { data: [track(3)], total: 3 },
  '/artist/27': artist,
  '/artist/27/albums?limit=100': { data: [listed(1, 'Old', '1997-01-20', 'album'), listed(2, 'New single', '2013-04-19', 'single'), listed(2, 'New single', '2013-04-19', 'single'), listed(3, 'Hits', '2020-01-01', 'compile'), listed(4, 'No date', '0000-00-00', 'ep')], total: 5 },
  '/album/1/tracks?limit=100': { data: [1, 2, 3, 4, 5, 6].map(n => track(n)) },
  '/album/2/tracks?limit=100': { data: [track(1)] },
  '/album/3/tracks?limit=100': { data: [track(1), track(9, { artist: { id: 99, name: 'Someone' } })] },
  '/album/4/tracks?limit=100': { data: [] },
  '/album/404': { error: { type: 'DataException', message: 'no data', code: 800 } }
};
util.httpsJson = async url => {
  const body = answers[url.slice(B.length)];
  if (!body) throw new Error('unexpected request ' + url);
  return { status: 200, ok: true, body };
};
const Deezer = require('../main/deezer.js');

test('artist search and lookup', async () => {
  const [a] = await Deezer.searchArtist('daft punk');
  assert.deepEqual([a.spotifyId, a.name, a.followers, a.imageMd, a.spotifyUri], ['dz:27', 'Daft Punk', 4117751, 'https://img/a-m.jpg', null]);
  assert.equal((await Deezer.getArtist('dz:27')).name, 'Daft Punk');
});
test('an album brings every page of tracks and its full date', async () => {
  const al = await Deezer.getAlbum('dz:302127');
  assert.deepEqual([al.title, al.year, al.releaseDate, al.type, al.label, al.artist], ['Discovery', '2001', '2001-03-07', 'album', 'Parlophone', 'Daft Punk']);
  assert.deepEqual(al.tracks.map(t => [t.spotifyId, t.num, t.durationMs]), [['dz:3135551', 1, 320000], ['dz:3135552', 2, 320000], ['dz:3135553', 3, 320000]]);
});
test('discography: newest first, no doubles, empty dates are empty', async () => {
  const { main } = await Deezer.artistAlbums('dz:27');
  assert.deepEqual(main.map(a => a.title), ['Hits', 'New single', 'Old', 'No date']);
  assert.equal(main.at(-1).releaseDate, null);
  assert.deepEqual((await Deezer.artistLatest('dz:27')).map(a => a.title), ['New single', 'Old', 'No date']);
});
test('duel pool: type from the track count, other artists on compilations left out', async () => {
  const progress = [], list = await Deezer.artistTracks('dz:27', p => progress.push(p));
  assert.equal(list.find(a => a.title === 'Old').type, 'mini');
  assert.equal(list.find(a => a.title === 'Hits').tracks.length, 1);
  assert.deepEqual(progress.at(-1), { phase: 'tracks', done: 4, total: 4 });
});
test('links, session lineup and errors', async () => {
  assert.deepEqual(Deezer.parseLink('https://www.deezer.com/en/album/302127?x=1'), { kind: 'album', id: '302127' });
  assert.equal(Deezer.parseLink('https://open.spotify.com/album/302127'), null);
  assert.equal((await Deezer.resolveLink('deezer:album:302127')).artists[0].id, 'dz:27');
  const s = await Deezer.sessionResolve('deezer:album:302127');
  assert.deepEqual([s.title, s.tracks.length, s.tracks[0].album.id], ['Discovery — Daft Punk', 3, 'dz:302127']);
  await assert.rejects(Deezer.getAlbum('dz:404'), /doesn't have this/);
  await assert.rejects(Deezer.getAlbum('4aawyAB9vmqN3uQ7FjRGTy'), /Invalid Deezer id/);
});
test('waits and retries when Deezer says the limit is reached', async () => {
  const real = util.httpsJson; let n = 0;
  answers['/artist/27'] = artist;
  const slow = Date.now();
  const D = (() => { delete require.cache[require.resolve('../main/deezer.js')]; util.httpsJson = async () => (++n === 1 ? { status: 200, ok: true, body: { error: { code: 4, message: 'Quota limit exceeded' } } } : { status: 200, ok: true, body: artist }); return require('../main/deezer.js'); })();
  util.httpsJson = real;
  assert.equal((await D.getArtist('dz:27')).name, 'Daft Punk');
  assert.equal(n, 2); assert.ok(Date.now() - slow >= 4900);
});
