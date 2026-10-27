/* RUNOUT — Stats Viz core. Pure data shaping for the Discography Map,
   Release Fingerprints and Duel Check, plus rating-date stamping.
   window.VizCore / require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VizCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => (v == null || v === '' ? null : parseFloat(v));
  const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  // ─── Discography Map ──────────────────────────────────────────────────────
  const BIG = new Set(['album', 'full', 'repackage', 'compilation', 'live', 'mixtape', 'soundtrack']);
  const MID = new Set(['mini', 'ep']);
  function typeSize(type) { const t = String(type || '').toLowerCase(); return BIG.has(t) ? 'lg' : MID.has(t) ? 'md' : 'sm'; }

  // How a release dot looks: unheard (hollow), listened (grey), rated (lit by score), top (≥ 9)
  function dotState(al) {
    const s = num(al.score);
    if (s != null) return { kind: s >= 9 ? 'top' : 'rated', level: Math.max(0, Math.min(1, (s - 4) / 5)) };
    return { kind: al.listened ? 'listened' : 'unheard', level: 0 };
  }

  function mapData(artists, albums, sort) {
    const yrs = albums.map(a => parseInt(a.year, 10)).filter(y => y > 1900);
    if (!yrs.length) return { years: [], rows: [] };
    const lo = Math.min(...yrs), hi = Math.max(...yrs);
    const years = []; for (let y = lo; y <= hi; y++) years.push(y);
    const byArtist = new Map();
    for (const al of albums) { const y = parseInt(al.year, 10); if (!(y > 1900)) continue; if (!byArtist.has(al.artistId)) byArtist.set(al.artistId, []); byArtist.get(al.artistId).push(al); }
    const rows = artists.filter(a => byArtist.has(a.id)).map(a => {
      const als = byArtist.get(a.id), cells = {};
      for (const al of als) (cells[parseInt(al.year, 10)] = cells[parseInt(al.year, 10)] || []).push(al);
      for (const y in cells) cells[y].sort((x, z) => String(x.releaseDate || x.date || '').localeCompare(String(z.releaseDate || z.date || '')) || String(x.title).localeCompare(String(z.title)));
      const rated = als.filter(x => num(x.score) != null);
      return { artist: a, n: als.length, nRated: rated.length, nListened: als.filter(x => x.listened || num(x.score) != null).length, avg: avg(rated.map(x => num(x.score))), cells };
    });
    const S = {
      count: (x, y) => y.n - x.n,
      name: (x, y) => 0,
      score: (x, y) => (y.avg ?? -1) - (x.avg ?? -1),
      heard: (x, y) => y.nListened / y.n - x.nListened / x.n,
    };
    rows.sort((x, y) => (S[sort] || S.count)(x, y) || String(x.artist.name).localeCompare(String(y.artist.name)));
    return { years, rows };
  }

  // ─── Release Fingerprints ─────────────────────────────────────────────────
  function prints(albums, tracks, opts = {}) {
    const minRated = opts.minRated ?? 3;
    const byAlbum = new Map();
    for (const t of tracks) { const s = num(t.score); if (s == null) continue; if (!byAlbum.has(t.albumId)) byAlbum.set(t.albumId, []); byAlbum.get(t.albumId).push({ id: t.id, title: t.title, score: s, num: t.num }); }
    const out = [];
    for (const al of albums) {
      const sc = byAlbum.get(al.id); if (!sc || sc.length < minRated) continue;
      const vals = sc.map(x => x.score), a = avg(vals), rs = num(al.score);
      out.push({ album: al, scores: sc.sort((x, y) => x.score - y.score), avg: a, min: Math.min(...vals), max: Math.max(...vals), spread: Math.max(...vals) - Math.min(...vals), releaseScore: rs, gap: rs != null ? rs - a : null });
    }
    const S = {
      spread: (x, y) => y.spread - x.spread,
      gap: (x, y) => (y.gap == null ? -1 : Math.abs(y.gap)) - (x.gap == null ? -1 : Math.abs(x.gap)),
      score: (x, y) => (y.releaseScore ?? y.avg) - (x.releaseScore ?? x.avg),
      newest: (x, y) => String(y.album.releaseDate || y.album.year || '').localeCompare(String(x.album.releaseDate || x.album.year || '')),
      even: (x, y) => x.spread - y.spread,
    };
    out.sort((x, y) => (S[opts.sort] || S.spread)(x, y) || String(x.album.title).localeCompare(String(y.album.title)));
    return out;
  }
  // Vertical lanes so dots with (nearly) the same score don't sit on top of each other
  function lanes(scores, minGap = 0.18) {
    const last = []; // last score placed in each lane
    return scores.map(s => {
      let lane = last.findIndex(v => s - v >= minGap);
      if (lane < 0) { lane = last.length; last.push(s); } else last[lane] = s;
      return lane;
    });
  }

  // ─── Duel Check ───────────────────────────────────────────────────────────
  // list: pool songs in duel order (best first). scoreOf(song) → number|null.
  function duelCheck(list, scoreOf, opts = {}) {
    const scored = list.map(s => ({ song: s, score: num(scoreOf(s)) })).filter(x => x.score != null);
    const M = scored.length;
    if (!M) return { points: [], disagreements: [], n: 0, threshold: 0, agreement: null };
    scored.forEach((x, i) => { x.duelRank = i + 1; });
    // score rank with ties sharing the average rank
    const byScore = [...scored].sort((a, b) => b.score - a.score);
    for (let i = 0; i < byScore.length;) {
      let j = i; while (j + 1 < byScore.length && byScore[j + 1].score === byScore[i].score) j++;
      const r = (i + j) / 2 + 1; for (let k = i; k <= j; k++) byScore[k].scoreRank = r;
      i = j + 1;
    }
    const threshold = opts.threshold ?? Math.max(3, Math.round(M * 0.2));
    const settledAt = opts.settledAt ?? 8;
    scored.forEach(x => { x.delta = x.scoreRank - x.duelRank; x.settled = (x.song.duels || 0) >= settledAt; x.off = Math.abs(x.delta) >= threshold; });
    // Spearman-style agreement (1 = same order, 0 = unrelated, −1 = reversed)
    let agreement = null;
    if (M >= 3) { const d2 = scored.reduce((a, x) => a + (x.duelRank - x.scoreRank) ** 2, 0); agreement = 1 - (6 * d2) / (M * (M * M - 1)); }
    const disagreements = scored.filter(x => x.off).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    return { points: scored, disagreements, n: M, threshold, agreement };
  }

  // ─── Rating dates ─────────────────────────────────────────────────────────
  function scoreSnapshot(db) {
    const m = new Map();
    for (const x of db.albums || []) m.set('a' + x.id, x.score == null ? null : String(x.score));
    for (const x of db.tracks || []) m.set('t' + x.id, x.score == null ? null : String(x.score));
    return m;
  }
  // Stamps ratedAt on every album/track whose score changed since `snap`; clears it when a score is removed.
  function stampRatings(db, snap, today) {
    let n = 0;
    const one = (x, key) => {
      const now = x.score == null || x.score === '' ? null : String(x.score);
      const was = snap.has(key) ? snap.get(key) : null;
      if (now === was) return;
      if (now == null) { if (x.ratedAt) { delete x.ratedAt; n++; } }
      else { x.ratedAt = today; n++; }
    };
    for (const x of db.albums || []) one(x, 'a' + x.id);
    for (const x of db.tracks || []) one(x, 't' + x.id);
    return n;
  }

  return { typeSize, dotState, mapData, prints, lanes, duelCheck, scoreSnapshot, stampRatings };
});
