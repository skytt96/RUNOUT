/* RUNOUT — Last.fm core. Pure: match Last.fm rows (artist + title, no Spotify
   ids) to library artists/albums/tracks, and build play-count lookups.
   window.LfCore / require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./np-core.js'));
  else root.LfCore = factory(root.NpCore);
})(typeof self !== 'undefined' ? self : this, function (NP) {
  'use strict';
  const nn = s => NP.normName(s);
  const tk = (artist, title) => { const k = NP.trackKey(title); return `${nn(artist)}|${k.base}|${k.ver}`; };
  const ak = (artist, album) => `${nn(artist)}|${NP.trackKey(album).base}`;

  // Library lookups. lib: { artists, albums, tracks }
  function libIndex(lib) {
    const artistsById = new Map((lib.artists || []).map(a => [a.id, a]));
    const albumsById = new Map((lib.albums || []).map(a => [a.id, a]));
    const artistByKey = new Map(), albumByKey = new Map(), tracksByKey = new Map();
    for (const a of lib.artists || []) if (!artistByKey.has(nn(a.name))) artistByKey.set(nn(a.name), a);
    for (const al of lib.albums || []) { const ar = artistsById.get(al.artistId); if (!ar) continue; const k = ak(ar.name, al.title); if (!albumByKey.has(k)) albumByKey.set(k, al); }
    for (const t of lib.tracks || []) {
      const al = albumsById.get(t.albumId), ar = al && artistsById.get(al.artistId); if (!ar) continue;
      const k = tk(ar.name, t.title); if (!tracksByKey.has(k)) tracksByKey.set(k, []); tracksByKey.get(k).push(t);
    }
    return { artistsById, albumsById, artistByKey, albumByKey, tracksByKey };
  }
  const artistOf = (L, name) => L.artistByKey.get(nn(name)) || null;
  const albumOf = (L, artist, title) => L.albumByKey.get(ak(artist, title)) || null;
  // Several versions in the library (single + album): rated first, then the album version.
  function trackOf(L, artist, title) {
    const c = L.tracksByKey.get(tk(artist, title)); if (!c || !c.length) return null;
    const rank = t => (t.score != null ? 0 : 2) + ((L.albumsById.get(t.albumId)?.type === 'single') ? 1 : 0);
    return c.slice().sort((a, b) => rank(a) - rank(b))[0];
  }
  // Play-count lookups from the all-time index rows ({artist, title?, n})
  function counts(rows, kind) {
    const m = new Map();
    for (const r of rows || []) {
      const k = kind === 'artists' ? nn(r.artist) : kind === 'albums' ? ak(r.artist, r.title) : tk(r.artist, r.title);
      m.set(k, (m.get(k) || 0) + (r.n || 0)); // same song scrobbled under slightly different titles adds up
    }
    return m;
  }
  const trackCount = (m, artist, title) => m?.get(tk(artist, title)) ?? null;
  const albumCount = (m, artist, title) => m?.get(ak(artist, title)) ?? null;
  const artistCount = (m, name) => m?.get(nn(name)) ?? null;
  // Most-played tracks without a score (library or not)
  function playedUnrated(trackRows, L, limit) {
    const out = [];
    for (const r of trackRows || []) {
      const t = trackOf(L, r.artist, r.title);
      if (t && t.score != null) continue;
      out.push({ ...r, track: t || null });
      if (out.length >= (limit || 50)) break;
    }
    return out;
  }
  return { libIndex, artistOf, albumOf, trackOf, counts, trackCount, albumCount, artistCount, playedUnrated, tk, ak };
});
