/* RUNOUT — Now Playing core. Pure functions: matching a Spotify track to the library.
   window.NpCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NpCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const norm = s => String(s || '').normalize('NFKC').toLowerCase()
    .replace(/[\s\-–—_'"`’‘“”.,!?:;/\\|·•~*&+#@$%^=()[\]{}<>「」『』]+/g, '');
  function normName(s) { return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿가-힯]+/g, ''); }

  // Words that make a different recording (kept in the key), vs. credits and
  // remasters (dropped, so "HOT (Prod. X)" and "HOT - 2024 Remaster" match "HOT").
  const VERSION = /\b(remix|mix|inst|instrumental|ver|version|live|acoustic|sped|slowed|edit|demo|karaoke|acapella|a cappella|cover|remake|rework|vip|extended|unplugged|orchestral|orchestra|piano|lofi|lo-fi|mr)\b/i;
  const CREDIT = /^\s*(feat|ft|featuring|with|prod|produced|from)\b/i;

  // "Title (Remix)" → { base: 'title', ver: 'remix' }.  "Title (feat. X)" → { base: 'title', ver: '' }
  function trackKey(title) {
    let s = String(title || '');
    const parts = [];
    s = s.replace(/\(([^)]*)\)|\[([^\]]*)\]|\{([^}]*)\}/g, (m, a, b, c) => { parts.push(a || b || c || ''); return ' '; });
    const dash = s.match(/\s[-–—]\s(.+)$/);
    if (dash) { parts.push(dash[1]); s = s.slice(0, dash.index); }
    const ver = parts.filter(p => VERSION.test(p) && !CREDIT.test(p)).map(norm).sort().join('|');
    const base = norm(s) || norm(title);
    return { base, ver };
  }
  const sameSong = (a, b) => { const x = trackKey(a), y = trackKey(b); return !!x.base && x.base === y.base && x.ver === y.ver; };

  // Library artists credited on a Spotify track (by Spotify ID or exact name).
  function creditedArtists(sp, artists) {
    const ids = new Set((sp.artists || []).map(a => a.id).filter(Boolean));
    const names = new Set((sp.artists || []).map(a => normName(a.name)).filter(Boolean));
    return (artists || []).filter(a => (a.spotifyId && ids.has(a.spotifyId)) || names.has(normName(a.name)));
  }

  const isHeard = t => !!(t && (t.heard || t.score != null));
  const SINGLE_TYPES = new Set(['single']);

  // Pick one library track when several match: rated first, then heard, then a
  // non-single release (the album version), then the earliest added.
  function pick(cands, albumsById) {
    const rank = t => (t.score != null ? 0 : 4) + (isHeard(t) ? 0 : 2) + (SINGLE_TYPES.has(albumsById.get(t.albumId)?.type) ? 1 : 0);
    return cands.slice().sort((a, b) => rank(a) - rank(b))[0];
  }

  // sp: { spotifyId, title, artists:[{id,name}], type? }   lib: { tracks, albums, artists }
  // → { state, track?, album?, artist?, via?, credited:[library artists] }
  function match(sp, lib) {
    if (!sp || sp.type === 'episode' || sp.isLocal || !sp.spotifyId) return { state: 'not-music', credited: [] };
    const albumsById = new Map((lib.albums || []).map(a => [a.id, a]));
    const artistsById = new Map((lib.artists || []).map(a => [a.id, a]));
    const credited = creditedArtists(sp, lib.artists);
    const done = (t, via) => {
      const album = albumsById.get(t.albumId) || null;
      return { state: t.score != null ? 'rated' : 'unrated', track: t, album, artist: album ? artistsById.get(album.artistId) || null : null, via, credited };
    };
    const byId = (lib.tracks || []).filter(t => t.spotifyId && t.spotifyId === sp.spotifyId);
    if (byId.length) return done(pick(byId, albumsById), 'id');
    if (credited.length) {
      const artistIds = new Set(credited.map(a => a.id));
      const byTitle = (lib.tracks || []).filter(t => { const al = albumsById.get(t.albumId); return al && artistIds.has(al.artistId) && sameSong(t.title, sp.title); });
      if (byTitle.length) return done(pick(byTitle, albumsById), 'title');
      return { state: 'missing', credited };
    }
    return { state: 'new-artist', credited };
  }

  // Which credited Spotify artist to file a new album under: a library artist if
  // one is credited, otherwise the album's first artist.
  function primaryArtist(sp, credited) {
    if (credited && credited.length) {
      const lib = credited[0];
      const spA = (sp.artists || []).find(a => (lib.spotifyId && a.id === lib.spotifyId) || normName(a.name) === normName(lib.name));
      return { artistId: lib.id, spotifyArtistId: lib.spotifyId || spA?.id || null, artistName: lib.name };
    }
    const a = (sp.albumArtists && sp.albumArtists[0]) || (sp.artists || [])[0] || {};
    return { artistId: null, spotifyArtistId: a.id || null, artistName: a.name || 'Unknown artist' };
  }

  // Bulk linking: order Spotify search results for a library artist name.
  // Exact (normalised) name matches first, in Spotify's relevance order.
  function rankArtistCandidates(name, cands) {
    const n = normName(name);
    const list = (cands || []).filter(c => c && c.spotifyId);
    const exact = list.filter(c => normName(c.name) === n);
    const rest = list.filter(c => normName(c.name) !== n);
    return { ordered: [...exact, ...rest], exact: exact.length > 0, ambiguous: exact.length > 1 };
  }

  // Poll cadence (ms): 5 s while playing, 15 s while paused/stopped, none when hidden.
  function pollDelay({ visible, playing }) { return !visible ? null : playing ? 5000 : 15000; }

  return { rankArtistCandidates, trackKey, sameSong, creditedArtists, isHeard, match, primaryArtist, pollDelay, normName, norm };
});
