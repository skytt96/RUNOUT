/* RUNOUT — Deezer catalogue (main process). Open, no key or account needed, so
   artist search, discographies and release checks work without a Spotify key.
   Answers have the same shape as main/spotify.js; every id is prefixed "dz:".
   Deezer allows 50 requests per 5 seconds: requests are spaced to stay under it. */
const { sleep, userAgent, httpsJson } = require('./util.js');

const API = 'https://api.deezer.com';
const GAP = 120;
let next = 0;

async function dzGet(pathOrUrl) {
  const url = pathOrUrl.startsWith(API) ? pathOrUrl : API + pathOrUrl;
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now(), at = Math.max(now, next); next = at + GAP;
    if (at > now) await sleep(at - now);
    const res = await httpsJson(url, { headers: { 'User-Agent': userAgent(), Accept: 'application/json' }, timeout: 12000 });
    const err = res.body?.error;
    if (err?.code === 4 || res.status === 429) { next = Date.now() + 5000; continue; }   // over the limit: let the 5 s window pass
    if (err && Object.keys(err).length) { const e = new Error(err.code === 800 ? "Deezer doesn't have this any more" : `Deezer: ${err.message || err.type}`); if (err.code === 800) e.status = 404; throw e; }
    if (!res.ok || !res.body) { const e = new Error(`Deezer answered HTTP ${res.status}`); e.status = res.status; throw e; }
    return res.body;
  }
  throw new Error('Deezer is busy — try again in a minute.');
}
async function dzAll(path, maxPages = 10) {
  let out = [], url = path;
  for (let i = 0; url && i < maxPages; i++) { const b = await dzGet(url); out = out.concat(b.data || []); url = b.next ? b.next.replace(/^http:/, 'https:') : null; }
  return out;
}

// ─── Shapes ──────────────────────────────────────────────────────────────────
const dzId = n => `dz:${n}`;
const rawId = id => {
  const m = /^dz:(\d+)$/.exec(String(id || ''));
  if (!m) throw new Error(`Invalid Deezer id: "${id}"`);
  return m[1];
};
const isDeezerId = id => /^dz:/.test(String(id || ''));
const date = d => (/^\d{4}/.test(d || '') && !/^0000/.test(d) ? d : null);
// Same rules as Spotify imports; Deezer already tells EPs apart. Lists don't give a track count.
function mapType(recordType, n) {
  if (recordType === 'single') return n > 3 ? 'ep' : 'single';
  if (recordType === 'ep') return 'ep';
  if (recordType === 'compile' || recordType === 'compilation') return 'compilation';
  return n && n <= 7 ? 'mini' : 'album';
}
const shapeAlbum = (a, artist) => ({
  spotifyId: dzId(a.id), title: a.title, artist: a.artist?.name || artist || '',
  year: date(a.release_date)?.slice(0, 4) || null, releaseDate: date(a.release_date),
  albumGroup: a.record_type || 'album', type: mapType(a.record_type, a.nb_tracks),
  cover: a.cover_xl || a.cover_big || null, coverMd: a.cover_medium || a.cover_big || null,
  spotifyUri: null, spotifyUrl: a.link || `https://www.deezer.com/album/${a.id}`, totalTracks: a.nb_tracks ?? null
});
const shapeTrack = (t, i) => ({
  spotifyId: dzId(t.id), title: t.title, num: t.track_position || i + 1, disc: t.disk_number || 1,
  durationMs: (t.duration || 0) * 1000, spotifyUri: null, uri: null, spotifyUrl: t.link || `https://www.deezer.com/track/${t.id}`
});
const shapeArtist = a => ({
  spotifyId: dzId(a.id), name: a.name, followers: a.nb_fan || 0, genres: [],
  image: a.picture_xl || a.picture_big || null, imageMd: a.picture_medium || null,
  spotifyUri: null, spotifyUrl: a.link || `https://www.deezer.com/artist/${a.id}`
});
// Listening Sessions use the Now Playing track shape
const shapeSessionTrack = (t, al) => ({
  type: 'track', isLocal: false, spotifyId: dzId(t.id), title: t.title, durationMs: (t.duration || 0) * 1000,
  artists: t.artist ? [{ id: dzId(t.artist.id), name: t.artist.name }] : [],
  albumArtists: al.artist ? [{ id: dzId(al.artist.id), name: al.artist.name }] : (t.artist ? [{ id: dzId(t.artist.id), name: t.artist.name }] : []),
  album: { id: dzId(al.id), name: al.title, type: al.record_type || null, tracks: al.nb_tracks || null, image: al.cover_medium || '', imageLarge: al.cover_xl || al.cover_medium || '' },
  uri: null, url: t.link || null
});
const newestFirst = (x, y) => String(y.releaseDate || '').localeCompare(String(x.releaseDate || ''));

// ─── Lookups ─────────────────────────────────────────────────────────────────
async function searchArtist(q) { return ((await dzGet(`/search/artist?limit=8&q=${encodeURIComponent(q)}`)).data || []).map(shapeArtist); }
// Search results have no release date: read each one's page for it
async function searchAlbum(q) {
  const hits = (await dzGet(`/search/album?limit=8&q=${encodeURIComponent(q)}`)).data || [];
  return Promise.all(hits.map(async h => { try { return shapeAlbum(await dzGet(`/album/${h.id}`)); } catch { return shapeAlbum(h); } }));
}
async function getAlbum(id) {
  const n = rawId(id), al = await dzGet(`/album/${n}`), tracks = await dzAll(`/album/${n}/tracks?limit=100`);
  return { ...shapeAlbum({ ...al, nb_tracks: al.nb_tracks || tracks.length }), label: al.label || '', tracks: tracks.map(shapeTrack) };
}
async function getArtist(id) { return shapeArtist(await dzGet(`/artist/${rawId(id)}`)); }
async function artistAlbums(id) {
  const seen = new Set();
  const main = (await dzAll(`/artist/${rawId(id)}/albums?limit=100`)).filter(a => !seen.has(a.id) && seen.add(a.id)).map(a => shapeAlbum(a)).sort(newestFirst);
  return { main, appearsOn: [], warnings: [] };
}
async function artistLatest(id) { return (await artistAlbums(id)).main.filter(a => a.type !== 'compilation').slice(0, 10); }
async function artistTracks(id, onProgress) {
  const me = +rawId(id), albums = (await artistAlbums(id)).main, out = [];
  onProgress({ phase: 'tracks', done: 0, total: albums.length });
  for (const al of albums) {
    const tracks = await dzAll(`/album/${rawId(al.spotifyId)}/tracks?limit=100`);
    out.push({ ...al, type: al.type === 'compilation' ? al.type : mapType(al.albumGroup, tracks.length),
      // Compilations can mix artists: keep only this artist's songs
      tracks: tracks.filter(t => al.type !== 'compilation' || !t.artist || t.artist.id === me).map(shapeTrack) });
    onProgress({ phase: 'tracks', done: out.length, total: albums.length });
  }
  return out;
}
async function searchTracks(q) { return ((await dzGet(`/search/track?limit=10&q=${encodeURIComponent(q)}`)).data || []).map(t => shapeSessionTrack(t, t.album || {})); }

// Deezer album/track link, or "deezer:album:<id>"
function parseLink(input) {
  const m = String(input || '').trim().match(/(?:deezer\.com\/(?:[a-z]{2}\/)?|deezer:)(album|track)[/:](\d+)/i);
  return m ? { kind: m[1].toLowerCase(), id: m[2] } : null;
}
async function albumOfLink(ref) {
  if (ref.kind === 'album') return { albumId: ref.id, trackTitle: null };
  const t = await dzGet(`/track/${ref.id}`);
  if (!t.album?.id) throw new Error('That track has no album on Deezer');
  return { albumId: t.album.id, trackTitle: t.title };
}
async function resolveLink(input) {
  const { albumId, trackTitle } = await albumOfLink(parseLink(input));
  const al = await dzGet(`/album/${albumId}`), who = al.contributors?.length ? al.contributors : [al.artist].filter(Boolean);
  return { albumId: dzId(al.id), title: al.title, trackTitle, type: mapType(al.record_type, al.nb_tracks), releaseDate: date(al.release_date), precision: 'day',
    label: al.label || '', artists: who.map(a => ({ id: dzId(a.id), name: a.name })), cover: al.cover_medium || null };
}
async function sessionResolve(input) {
  const ref = parseLink(input);
  if (ref.kind === 'track') { const t = await dzGet(`/track/${ref.id}`); return { kind: 'track', title: null, tracks: [shapeSessionTrack(t, t.album || {})], skipped: 0 }; }
  const al = await dzGet(`/album/${ref.id}`), tracks = await dzAll(`/album/${ref.id}/tracks?limit=100`);
  return { kind: 'album', title: `${al.title} — ${al.artist?.name || ''}`, tracks: tracks.map(t => shapeSessionTrack(t, al)), skipped: 0 };
}
const health = () => dzGet('/infos');

module.exports = { isDeezerId, parseLink, mapType, health, searchArtist, searchAlbum, searchTracks, getAlbum, getArtist, artistAlbums, artistLatest, artistTracks, resolveLink, sessionResolve };
