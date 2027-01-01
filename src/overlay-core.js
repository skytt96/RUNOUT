/* RUNOUT — game overlay. Pure functions: options, position on the screen, when to
   show it and when to ask Spotify again.
   window.OverlayCore in the renderer, require() in the main process and tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OverlayCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // x and y go from 0 (left, top) to 1 (right, bottom) of the screen it's on
  const DEFAULTS = { on: false, layout: 'two', opacity: 80, size: 'm', back: false, when: 'always', x: 0, y: 0, display: null };
  const SCALE = { s: 0.85, m: 1, l: 1.35 };
  const PEEK_MS = 8000, MIN_OPACITY = 10;
  const clamp = (v, lo, hi, or) => { const n = typeof v === 'number' ? v : NaN; return isNaN(n) ? or : Math.max(lo, Math.min(hi, n)); };
  const oneOf = (v, list, or) => list.includes(v) ? v : or;

  function opts(o) {
    o = { ...DEFAULTS, ...(o || {}) };
    return { on: o.on === true, back: o.back === true, display: o.display ?? null,
      layout: oneOf(o.layout, ['one', 'two', 'cover'], 'two'), size: oneOf(o.size, ['s', 'm', 'l'], 'm'), when: oneOf(o.when, ['always', 'change'], 'always'),
      opacity: Math.round(clamp(o.opacity, MIN_OPACITY, 100, DEFAULTS.opacity)), x: clamp(o.x, 0, 1, 0), y: clamp(o.y, 0, 1, 0) };
  }
  const windowSize = o => { const k = SCALE[o.size]; return { width: Math.round(540 * k), height: Math.round((o.layout === 'one' ? 56 : o.layout === 'two' ? 76 : 84) * k) }; };
  // b: the screen's bounds
  function place(o, b) {
    const s = windowSize(o);
    return { ...s, x: Math.round(b.x + o.x * (b.width - s.width)), y: Math.round(b.y + o.y * (b.height - s.height)) };
  }
  function toFraction(r, b) {
    const f = (v, from, room) => room > 0 ? Math.round(Math.max(0, Math.min(1, (v - from) / room)) * 10000) / 10000 : 0;
    return { x: f(r.x, b.x, b.width - r.width), y: f(r.y, b.y, b.height - r.height) };
  }
  const third = v => v < 1 / 3 ? 'start' : v > 2 / 3 ? 'end' : 'center';
  const align = o => ({ h: third(o.x), v: third(o.y) });

  const songKey = np => np && np.playing && np.track ? (np.track.spotifyId || np.track.title || '') : '';
  // c: { o, np, hidden, placing, previewUntil, since (when this song started showing), now }
  function visible(c) {
    if (c.placing || c.now < (c.previewUntil || 0)) return true;
    if (!c.o.on || !songKey(c.np)) return false;
    if (c.o.when === 'change') return c.now - (c.since || 0) < PEEK_MS;
    return !c.hidden;
  }
  // Every 3 s while playing, sooner when the song is about to end
  function nextCheck(np) {
    if (!songKey(np)) return 8000;
    const left = np.track.durationMs && np.progressMs != null ? np.track.durationMs - np.progressMs : Infinity;
    return Math.max(700, Math.min(3000, left + 600));
  }
  return { DEFAULTS, PEEK_MS, MIN_OPACITY, opts, windowSize, place, toFraction, align, songKey, visible, nextCheck };
});
