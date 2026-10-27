/* RUNOUT — Album review core: compose the post, X's weighted length, hashtags.
   Pure functions. window.ReviewCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReviewCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const FOLD = 280; // X shows "Show more" on long posts at about 280 weighted characters

  // X counts Latin and common punctuation as 1, everything else (Hangul, CJK, emoji) as 2.
  function cpWeight(cp) {
    return (cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247)) ? 1 : 2;
  }
  function weighted(text) { let n = 0; for (const ch of String(text || '')) n += cpWeight(ch.codePointAt(0)); return n; }
  // String index where the weighted length passes `limit` (or -1 if it never does)
  function foldIndex(text, limit = FOLD) {
    let n = 0, i = 0;
    for (const ch of String(text || '')) { n += cpWeight(ch.codePointAt(0)); if (n > limit) return i; i += ch.length; }
    return -1;
  }

  // "#TUIDE 튜이드, Groovy Room" → "#TUIDE #튜이드 #GroovyRoom"
  function normTags(raw) {
    const out = [], seen = new Set();
    String(raw || '').split(/[\s,]+(?=#)|,/).forEach(chunk => {
      const t = chunk.trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push('#' + t); }
    });
    return out.join(' ');
  }
  function defaultTags(artistName) { return normTags('#' + String(artistName || '')); }

  function scoreLine(score) {
    const f = parseFloat(score);
    return `Overall: ${isNaN(f) ? '—' : f.toFixed(1)}/10`;
  }
  // fields: { overall, detail, verdict, tags }
  function compose({ artist, title, score }, f) {
    const clean = s => String(s || '').trim().replace(/\n{3,}/g, '\n\n');
    const parts = [`Review: ${artist} - ${title}`, clean(f.overall), clean(f.detail), clean(f.verdict), scoreLine(score), normTags(f.tags)];
    return parts.filter(Boolean).join('\n\n');
  }
  function sentences(text) { const t = String(text || '').trim(); if (!t) return 0; const n = (t.match(/[.!?…]+(?=\s|$)/g) || []).length; return /[.!?…]$/.test(t) ? n : n + 1; }

  return { FOLD, weighted, foldIndex, normTags, defaultTags, scoreLine, compose, sentences };
});
