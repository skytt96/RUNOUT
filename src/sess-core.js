/* RUNOUT — Listening Sessions core. Pure: link detection, lineup editing,
   current-track matching, wrap-up summary. window.SessCore / require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./np-core.js'));
  else root.SessCore = factory(root.NpCore);
})(typeof self !== 'undefined' ? self : this, function (NP) {
  'use strict';
  const LINK = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(track|album|playlist)[/:]([A-Za-z0-9]{22})/;
  const DZ_LINK = /deezer\.com\/(?:[a-z]{2}\/)?(track|album)\/\d+/;
  function linkKind(s) { const m = String(s || '').match(LINK) || String(s || '').match(DZ_LINK); return m ? m[1] : null; }

  // Add tracks, skipping ones already in the lineup (same Spotify id), keeping order.
  function addTracks(items, tracks, mkKey) {
    const have = new Set(items.map(i => i.track.spotifyId));
    const added = [];
    for (const t of tracks || []) { if (!t?.spotifyId || have.has(t.spotifyId)) continue; have.add(t.spotifyId); added.push({ key: mkKey(), track: t }); }
    return { items: items.concat(added), added: added.length, dupes: (tracks || []).length - added.length };
  }
  function move(items, from, to) {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items.slice();
    const a = items.slice(); const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
  }
  // Index of the lineup item that matches what Spotify plays (id, then same song by
  // the same artist — e.g. the single version of an album track). Duplicates: the
  // first one not rated yet. -1 when the song isn't in the lineup.
  function findCurrent(items, now, isRated) {
    if (!now || !now.spotifyId) return -1;
    const artistsOf = t => new Set((t.artists || []).map(a => a.id || NP.normName(a.name)));
    const same = it => {
      if (it.track.spotifyId === now.spotifyId) return true;
      if (!NP.sameSong(it.track.title, now.title)) return false;
      const A = artistsOf(it.track); return (now.artists || []).some(a => A.has(a.id) || A.has(NP.normName(a.name)));
    };
    const hits = items.map((it, i) => (same(it) ? i : -1)).filter(i => i >= 0);
    if (!hits.length) return -1;
    return hits.find(i => !isRated(items[i])) ?? hits[0];
  }
  // Wrap-up: rated tracks ranked, average, best/lowest
  function summary(items, scoreOf) {
    const rated = items.map(it => ({ it, s: scoreOf(it) })).filter(x => x.s != null).sort((a, b) => b.s - a.s);
    const avg = rated.length ? rated.reduce((a, x) => a + x.s, 0) / rated.length : null;
    return { ranked: rated, n: items.length, nRated: rated.length, avg, best: rated[0] || null, worst: rated.length > 1 ? rated[rated.length - 1] : null };
  }
  return { linkKind, addTracks, move, findCurrent, summary };
});
