/* RUNOUT — etchings core. Pure functions: when a record counts as finished, and which
   line comes back. window.EtchCore in the renderer, require() in Node tests.
   A release keeps its lines in etchings, oldest first:
   { id, text, at, score, seenAt }: left on `at` when the release had `score`, last shown on `seenAt`. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EtchCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX = 120, REST_DAYS = 30, DAY = 86400000;
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, MAX);
  const dayNo = d => Math.floor(Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / DAY);
  const addDays = (d, n) => new Date((dayNo(d) + n) * DAY).toISOString().slice(0, 10);

  // A line rests for a month after you leave it, and after each time it was shown
  const backFrom = e => addDays(e.seenAt || e.at, REST_DAYS);
  const ready = (e, today) => dayNo(today) >= dayNo(backFrom(e));
  // The one you haven't seen for the longest time
  function pick(list, today) {
    return (list || []).filter(e => ready(e, today)).sort((a, b) => dayNo(a.seenAt || a.at) - dayNo(b.seenAt || b.at))[0] || null;
  }

  // tracks: [{ id, title, durationMs }] in order. plays: [{ trackId, at (ms) }].
  // → when the record finished (ms), or null. Finished means: the last song ended after
  // most of the others, or every song was played in one sitting, in any order.
  function finished(tracks, plays) {
    if (!tracks.length) return null;
    const extra = t => /\b(inst(rumental)?|off vocal|karaoke)\b/i.test(t.title || '');
    const main = tracks.filter(t => !extra(t)), list = main.length ? main : tracks;
    const ids = new Set(list.map(t => t.id)), ends = new Set([list[list.length - 1].id, tracks[tracks.length - 1].id]);
    const sitting = tracks.reduce((n, t) => n + (t.durationMs || 210000), 0) * 1.5 + 3600000;
    const mine = plays.filter(p => ids.has(p.trackId) || ends.has(p.trackId)).sort((a, b) => b.at - a.at);
    for (const p of mine) {
      const heard = new Set(mine.filter(q => q.at <= p.at && q.at > p.at - sitting && ids.has(q.trackId)).map(q => q.trackId)).size;
      if (heard === ids.size || ends.has(p.trackId) && heard >= Math.ceil(ids.size * 0.6)) return p.at;
    }
    return null;
  }

  // Split a line over the rings around the label, between words where it can.
  // Korean, Japanese and Chinese letters take more room
  const width = s => [...s].reduce((n, c) => n + (c.codePointAt(0) >= 0x1100 ? 1.75 : 1), 0);
  function rings(text, perRing) {
    const out = [''];
    const add = (w, gap) => { const cur = out[out.length - 1]; if (cur && width(cur + gap + w) > perRing) out.push(w); else out[out.length - 1] = cur ? cur + gap + w : w; };
    for (const w of clean(text).split(' ')) {
      if (width(w) <= perRing) add(w, ' '); else [...w].forEach((c, i) => add(c, i ? '' : ' '));
    }
    return out;
  }
  return { MAX, REST_DAYS, clean, addDays, backFrom, ready, pick, finished, rings };
});
