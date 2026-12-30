/* RUNOUT — comeback core. A comeback is one release plus everything around it.
   Four parts count towards its score: the release, the MV, pre-release tracks and
   the performance. Everything else (concepts, album versions, merch…) is optional
   and never changes the score. Pure; window.ComebackCore / require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ComebackCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PARTS = [
    { key: 'release', label: 'Release', hint: 'Release score, or its track average until you give it one' },
    { key: 'mv', label: 'Music video', hint: 'Average of the MVs you rated' },
    { key: 'pre', label: 'Pre-releases', hint: 'Average of the tracks released before it' },
    { key: 'perf', label: 'Performance', hint: 'Stage, live clip or dance practice' }
  ];
  const DEFAULT_WEIGHTS = { release: 40, mv: 20, pre: 20, perf: 20 };
  const EXTRA_KINDS = { concept: 'Concept', version: 'Album version', merch: 'Merch', other: 'Other' };
  // Types that can be a comeback of their own when adding many at once
  const MAIN_TYPES = ['album', 'mini', 'ep', 'single', 'repackage'];

  const num = v => { const f = parseFloat(v); return isNaN(f) ? null : f; };
  const avg = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
  const norm = s => String(s || '').toLowerCase().replace(/\s*[([](?:feat|ft|with|prod)[^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

  function weights(w) {
    const out = {};
    for (const p of PARTS) { const v = num(w && w[p.key]); out[p.key] = v == null || v < 0 ? DEFAULT_WEIGHTS[p.key] : Math.min(100, v); }
    return PARTS.some(p => out[p.key] > 0) ? out : { ...DEFAULT_WEIGHTS };
  }

  // One pass over the library, reused by everything below
  function index(lib) {
    const albums = new Map((lib.albums || []).map(a => [a.id, a])), tracks = new Map(), byAlbum = new Map(), twins = new Map();
    for (const t of lib.tracks || []) {
      tracks.set(t.id, t);
      if (!byAlbum.has(t.albumId)) byAlbum.set(t.albumId, []); byAlbum.get(t.albumId).push(t);
      const al = albums.get(t.albumId); if (!al || num(t.score) == null) continue;
      const k = al.artistId + '|' + norm(t.title); if (!twins.has(k)) twins.set(k, t);
    }
    return { lib, albums, tracks, byAlbum, twins, weights: weights(lib.comebackWeights) };
  }
  const I = x => (x && x.twins ? x : index(x));

  // A track's score, or the score you gave the same song on another release
  // (a pre-release rated as a single also counts on the EP, and the other way round).
  function trackScore(t, X) {
    if (!t) return null;
    const own = num(t.score); if (own != null) return own;
    const al = X.albums.get(t.albumId), twin = al && X.twins.get(al.artistId + '|' + norm(t.title));
    return twin ? num(twin.score) : null;
  }

  // → { state: 'rated' | 'open' | 'none', score, n, of }  (open can carry a score so far)
  const part = (scores, of) => { const r = scores.filter(v => v != null); return { state: r.length && r.length === of ? 'rated' : 'open', score: avg(r), n: r.length, of }; };
  const NONE = { state: 'none', score: null, n: 0, of: 0 };
  function parts(cb, lib) {
    const X = I(lib), al = X.albums.get(cb.releaseId);
    const own = num(al && al.score), ts = (X.byAlbum.get(cb.releaseId) || []).map(t => num(t.score)).filter(v => v != null);
    const pre = (cb.preTrackIds || []).map(id => X.tracks.get(id)).filter(Boolean);
    return {
      release: own != null ? { state: 'rated', score: own, n: 1, of: 1, from: 'score' } : ts.length ? { state: 'rated', score: avg(ts), n: 1, of: 1, from: 'tracks' } : { state: 'open', score: null, n: 0, of: 1 },
      mv: cb.noMv ? NONE : part((cb.mvs || []).map(m => num(m.score)), Math.max(1, (cb.mvs || []).length)),
      pre: pre.length ? part(pre.map(t => trackScore(t, X)), pre.length) : NONE,
      perf: cb.noPerf ? NONE : part([num(cb.perf && cb.perf.score)], 1)
    };
  }
  // Parts that don't exist are left out and the rest carry their weight, so a
  // comeback without a pre-release isn't marked down for it.
  // → { score, done, total, complete, parts, share: { key: percent of the score } }
  function score(cb, lib) {
    const X = I(lib), P = parts(cb, X), W = X.weights;
    const counted = PARTS.filter(p => P[p.key].state !== 'none' && W[p.key] > 0);
    const have = counted.filter(p => P[p.key].score != null);
    const sum = have.reduce((s, p) => s + W[p.key], 0), all = counted.reduce((s, p) => s + W[p.key], 0);
    const done = counted.filter(p => P[p.key].state === 'rated').length;
    const share = Object.fromEntries(PARTS.map(p => [p.key, counted.includes(p) ? Math.round(W[p.key] / all * 100) : 0]));
    return { score: sum ? have.reduce((s, p) => s + P[p.key].score * W[p.key], 0) / sum : null,
      done, total: counted.length, complete: counted.length > 0 && done === counted.length, parts: P, share };
  }

  // ── Making one ─────────────────────────────────────────────────────────────
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  const full = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  // Songs from `rel` that were out before it: earlier singles by the same artist
  // (up to 6 months), and pre-releases you tracked on the Releases page.
  // Returns the track on the release itself when it's there, else the single's.
  function preTracks(rel, lib) {
    const X = I(lib), mine = X.byAlbum.get(rel.id) || [], here = new Map(mine.map(t => [norm(t.title), t])), out = [];
    const add = id => { if (id && !out.includes(id)) out.push(id); };
    for (const al of X.lib.albums || []) {
      if (al.id === rel.id || al.artistId !== rel.artistId || al.type !== 'single') continue;
      if (full(al.releaseDate) && full(rel.releaseDate)) { const d = days(al.releaseDate, rel.releaseDate); if (d <= 0 || d > 183) continue; }
      else if (String(al.year) !== String(rel.year)) continue;
      for (const t of X.byAlbum.get(al.id) || []) if (here.has(norm(t.title))) add(here.get(norm(t.title)).id);
    }
    const project = (X.lib.trackedReleases || []).find(r => r.albumId === rel.id);
    for (const c of project ? (X.lib.trackedReleases || []).filter(r => r.rolloutOf === project.id && r.status !== 'dismissed') : []) {
      const t = here.get(norm(c.projectTrack || c.title)) || (c.albumId && X.byAlbum.get(c.albumId) || [])[0];
      add(t && t.id);
    }
    return out;
  }
  // The title track, when a track shares the release's name (or it's a one-track single)
  function titleTracks(rel, lib) {
    const X = I(lib), ts = X.byAlbum.get(rel.id) || [];
    if (ts.length === 1) return [ts[0].id];
    const name = norm(String(rel.title).replace(/[\s:–—-]*\b(?:pt|part|vol|volume|ep|chapter|the \d+\w* (?:mini |single )?album)\b\.?\s*[\divx]*\s*$/i, '')) || norm(rel.title);   // "PUREFLOW pt.1" → PUREFLOW
    const hit = ts.find(t => norm(t.title) === norm(rel.title)) || ts.find(t => norm(t.title) === name);
    return hit ? [hit.id] : [];
  }
  function make(rel, lib, id) {
    const X = I(lib);
    return { id, artistId: rel.artistId, releaseId: rel.id, titleTrackIds: titleTracks(rel, X), preTrackIds: rel.type === 'single' ? [] : preTracks(rel, X),
      mvs: [], noMv: false, perf: { score: null, url: '' }, noPerf: false, extras: [] };
  }
  const caught = (al, X) => !!al.listened || num(al.score) != null || (X.byAlbum.get(al.id) || []).some(t => num(t.score) != null);
  // Releases you listened to or rated that could be comebacks but aren't yet.
  // Singles that were a pre-release of something in the library belong to that one.
  function candidates(lib, isMine) {
    const X = I(lib), have = new Set((X.lib.comebacks || []).map(c => c.releaseId));
    const pool = (X.lib.albums || []).filter(al => isMine(al) && MAIN_TYPES.includes(al.type || 'album'));
    const preSongs = new Set();
    for (const al of pool) if (al.type !== 'single') for (const id of preTracks(al, X)) { const t = X.tracks.get(id); preSongs.add(al.artistId + '|' + norm(t.title)); }
    for (const c of X.lib.comebacks || []) for (const id of c.preTrackIds || []) { const t = X.tracks.get(id), al = t && X.albums.get(t.albumId); if (al) preSongs.add(al.artistId + '|' + norm(t.title)); }
    const isPre = al => al.type === 'single' && (X.byAlbum.get(al.id) || []).some(t => preSongs.has(al.artistId + '|' + norm(t.title)));
    return pool.filter(al => !have.has(al.id) && caught(al, X) && !isPre(al));
  }

  // After something was deleted: drop comebacks without a release and links to missing tracks.
  function prune(lib) {
    const albums = new Set((lib.albums || []).map(a => a.id)), tracks = new Set((lib.tracks || []).map(t => t.id));
    lib.comebacks = (lib.comebacks || []).filter(c => albums.has(c.releaseId));
    for (const c of lib.comebacks) for (const k of ['preTrackIds', 'titleTrackIds']) c[k] = (c[k] || []).filter(id => tracks.has(id));
    return lib;
  }

  return { PARTS, DEFAULT_WEIGHTS, EXTRA_KINDS, norm, weights, index, trackScore, parts, score, preTracks, titleTracks, make, candidates, prune };
});
