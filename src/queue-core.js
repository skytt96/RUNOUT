/* RUNOUT — rating queue core. Pure functions: what is left to rate, and in which order.
   window.QueueCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QueueCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SKIP_DAYS = 14, DAY = 86400000;
  const num = v => { const n = v == null || v === '' ? NaN : parseFloat(v); return isNaN(n) ? null : n; };

  // "8,5" and "8.5" are 8.5, and so is "85": there is no score above 10.
  // → number, null for empty, undefined when it isn't a score
  function parseScore(raw) {
    let s = String(raw ?? '').trim().replace(',', '.'); if (!s) return null;
    if (/^\d{2,3}$/.test(s) && +s > 10) s = s[0] + '.' + s.slice(1);
    const v = /^\d*\.?\d*$/.test(s) ? Math.round(parseFloat(s) * 100) / 100 : NaN;
    return v >= 1 && v <= 10 ? v : undefined;
  }

  // c: { albums (the ones in scope), tracks, songs (each song once), plays(track) → number, resting(id) → true when skipped lately }
  // → { played, almost, heard, releases }: lists of { kind: 'track'|'release', id, albumId, plays }
  function piles(c) {
    const resting = c.resting || (() => false), plays = c.plays || (() => 0);
    const albums = new Map(c.albums.map(a => [a.id, a])), on = new Map();
    for (const t of c.tracks) if (albums.has(t.albumId)) { if (!on.has(t.albumId)) on.set(t.albumId, []); on.get(t.albumId).push(t); }
    const open = new Set(c.songs.filter(t => albums.has(t.albumId) && num(t.score) == null && !resting(t.id)).map(t => t.id));
    const item = t => ({ kind: 'track', id: t.id, albumId: t.albumId, plays: plays(t) || 0 });
    const inOrder = al => (on.get(al.id) || []).filter(t => open.has(t.id)).sort((a, b) => (a.num || 0) - (b.num || 0));
    const left = al => (on.get(al.id) || []).filter(t => num(t.score) == null).length, rated = al => (on.get(al.id) || []).length - left(al);
    const newest = (a, b) => String(b.releaseDate || b.year || '').localeCompare(String(a.releaseDate || a.year || ''));

    const played = [...open].map(id => c.songs.find(t => t.id === id)).map(item).filter(x => x.plays > 0).sort((a, b) => b.plays - a.plays);
    const almost = c.albums.filter(al => rated(al) && left(al)).sort((a, b) => left(a) - left(b) || newest(a, b)).flatMap(inOrder).map(item);
    const heard = c.albums.filter(al => !rated(al) && (al.listened || (on.get(al.id) || []).some(t => t.heard))).sort(newest).flatMap(inOrder).map(item);
    const releases = c.albums.filter(al => num(al.score) == null && !resting(al.id) && (on.get(al.id) || []).length && !left(al))
      .sort(newest).map(al => ({ kind: 'release', id: al.id, albumId: al.id, plays: 0 }));
    return { played, almost, heard, releases };
  }

  // After a song: does its release deserve a question of its own now?
  function asksRelease(al, tracks) {
    return !!al && num(al.score) == null && tracks.length > (al.type === 'single' ? 2 : 0) && tracks.every(t => num(t.score) != null);
  }
  const stillResting = (at, now) => !!at && now - at < SKIP_DAYS * DAY;
  return { SKIP_DAYS, parseScore, piles, asksRelease, stillResting };
});
