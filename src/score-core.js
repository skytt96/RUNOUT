/* RUNOUT — score history core. Pure functions: what to remember when a score changes.
   window.ScoreCore in the renderer, require() in Node tests.
   A release or track keeps its past scores in scoreLog, oldest first:
   { score, at, until }: given on `at` (null = before RUNOUT saved dates), replaced on `until`.
   The current score stays where it was: score + ratedAt. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoreCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => { const n = v == null || v === '' ? NaN : parseFloat(v); return isNaN(n) ? null : n; };

  // x already has its new score, x.ratedAt is still the old date. → changed or not
  // Scores you try out on the same day aren't history, and going back to the score
  // from before today leaves no trace.
  function change(x, was, today) {
    const now = num(x.score), at = x.ratedAt || null;
    if (now === was) return false;
    const log = x.scoreLog || [];
    if (was != null && at !== today) log.push({ score: was, at, until: today });
    const last = log[log.length - 1];
    if (now != null && last && last.until === today && last.score === now) { log.pop(); if (last.at) x.ratedAt = last.at; else delete x.ratedAt; }
    else if (now == null) delete x.ratedAt;
    else x.ratedAt = today;
    if (log.length) x.scoreLog = log; else delete x.scoreLog;
    return true;
  }

  // Past scores found in older copies of the library. snaps: [{ date, scores: { key: [score, ratedAt] } }]
  function fromSnapshots(x, key, snaps, today) {
    const seen = []; let gone = null;
    for (const s of [...snaps].sort((a, b) => a.date < b.date ? -1 : 1)) {
      const hit = s.scores[key], v = hit ? num(hit[0]) : null, prev = seen[seen.length - 1];
      if (v == null) { if (prev && !gone) gone = s.date; continue; }
      if (prev && prev.score === v) { gone = null; prev.at = prev.at || hit[1] || null; continue; }
      if (prev) prev.until = hit[1] || gone || s.date;
      seen.push({ score: v, at: hit[1] || null }); gone = null;
    }
    const now = num(x.score), last = seen[seen.length - 1];
    if (last && last.score === now) seen.pop();
    else if (last) last.until = (now != null && x.ratedAt) || gone || today;
    return seen.filter(e => !(e.at && e.at >= e.until)).map(e => ({ score: e.score, at: e.at, until: e.until }));
  }

  // Newest first, the current score on top; delta against the score before it
  function history(x) {
    const now = num(x.score), rows = (x.scoreLog || []).map((e, i) => ({ ...e, i }));
    if (now != null) rows.push({ score: now, at: x.ratedAt || null, until: null, current: true });
    rows.forEach((r, i) => { r.delta = i ? Math.round((r.score - rows[i - 1].score) * 100) / 100 : null; });
    return rows.reverse();
  }
  return { num, change, fromSnapshots, history };
});
