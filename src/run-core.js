/* RUNOUT — Album Run core: pure logic, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RunCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MIN_LISTEN_MS = 30000;   // Spotify's own "counts as played" threshold

  function newRun(albumId, trackIds, now) {
    return { v: 1, albumId, started: now, order: [...trackIds], played: {}, done: {}, nowId: null, nowSince: 0, phase: 'run' };
  }
  // Called on every Now Playing poll with the run track that's playing (or null).
  // A run track that played ≥30 s and then changed counts as played.
  function observeNow(run, trackId, now) {
    if (trackId === run.nowId) return false;
    if (run.nowId && now - run.nowSince >= MIN_LISTEN_MS) run.played[run.nowId] = true;
    run.nowId = trackId || null; run.nowSince = now;
    return true;
  }
  // Recently played items already mapped to run track ids: [{ trackId, playedAt (ms) }]
  function observeRecent(run, items) {
    let n = 0;
    for (const it of items || []) {
      if (!it.trackId || !run.order.includes(it.trackId)) continue;
      if (it.playedAt >= run.started - 5000 && !run.played[it.trackId]) { run.played[it.trackId] = true; n++; }
    }
    return n;
  }
  // Tracks that already carry a score count as done.
  function syncScores(run, scoreOf) {
    for (const id of run.order) if (!run.done[id] && scoreOf(id) != null) run.done[id] = 'scored';
  }
  function due(run) { return run.order.filter(id => run.played[id] && !run.done[id]); }
  function complete(run) { return run.order.length > 0 && run.order.every(id => run.done[id]); }
  function progress(run, scoreOf) {
    const scored = run.order.filter(id => scoreOf(id) != null).length;
    return { scored, total: run.order.length, skipped: run.order.filter(id => run.done[id] === 'skipped').length };
  }
  function suggest(scores) {
    const v = scores.filter(x => x != null && !isNaN(parseFloat(x))).map(Number);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 100) / 100 : null;
  }
  // Random unheard, unscored release — preferring artists you've rated something from.
  function pickSuggestion({ albums, tracks }, { exclude = [], rnd = Math.random } = {}) {
    const ratedArtists = new Set(albums.filter(a => a.score != null).map(a => a.artistId));
    const albumArtist = new Map(albums.map(a => [a.id, a.artistId]));
    for (const t of tracks) if (t.score != null && albumArtist.has(t.albumId)) ratedArtists.add(albumArtist.get(t.albumId));
    const backlog = albums.filter(a => !a.listened && a.score == null && !exclude.includes(a.id));
    const pool = backlog.filter(a => ratedArtists.has(a.artistId));
    const from = pool.length ? pool : backlog;
    return from.length ? from[Math.floor(rnd() * from.length)] : null;
  }
  return { newRun, observeNow, observeRecent, syncScores, due, complete, progress, suggest, pickSuggestion, MIN_LISTEN_MS };
});
