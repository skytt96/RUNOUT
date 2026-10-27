/* RUNOUT — Lyrics core. Pure functions: Hangul romanization (Revised
   Romanization with the main sound-change rules), title cleaning for lookups,
   LRC stripping and search-result picking. window.LyrCore / require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LyrCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Hangul decomposition ───────────────────────────────────────────────────
  const BASE = 0xAC00, LAST = 0xD7A3;
  const INI = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  const MED = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  // Final consonant index → [romanization when it closes the syllable, carried-over initial index (or -1), what stays behind]
  // Finals: 0 none,1 ㄱ,2 ㄲ,3 ㄳ,4 ㄴ,5 ㄵ,6 ㄶ,7 ㄷ,8 ㄹ,9 ㄺ,10 ㄻ,11 ㄼ,12 ㄽ,13 ㄾ,14 ㄿ,15 ㅀ,16 ㅁ,17 ㅂ,18 ㅄ,19 ㅅ,20 ㅆ,21 ㅇ,22 ㅈ,23 ㅊ,24 ㅋ,25 ㅌ,26 ㅍ,27 ㅎ
  const FIN = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
  // Before a vowel (next initial ㅇ): [stays as final, moves to next initial (INI index), or -1 when nothing moves]
  const LIAISON = {
    1: ['', 0], 2: ['', 1], 3: ['k', 9], 4: ['', 2], 5: ['n', 12], 6: ['n', -1], 7: ['', 3], 8: ['', 5], 9: ['l', 0], 10: ['l', 6],
    11: ['l', 7], 12: ['l', 9], 13: ['l', 16], 14: ['l', 17], 15: ['', 5], 16: ['', 6], 17: ['', 7], 18: ['p', 9], 19: ['', 9], 20: ['', 10],
    22: ['', 12], 23: ['', 14], 24: ['', 15], 25: ['', 16], 26: ['', 17], 27: ['', -1]
  };
  const K_FINALS = new Set([1, 2, 3, 9, 24]), T_FINALS = new Set([7, 19, 20, 22, 23, 25, 27]), P_FINALS = new Set([14, 17, 18, 26]);
  const isHangul = c => { const x = c.charCodeAt(0); return x >= BASE && x <= LAST; };
  const hasHangul = s => /[가-힣]/.test(String(s || ''));
  const split = c => { const x = c.charCodeAt(0) - BASE; return { i: Math.floor(x / 588), m: Math.floor((x % 588) / 28), f: x % 28 }; };

  // Romanize one run of Hangul syllables (a word): applies rules between neighbours.
  function romanizeWord(chars) {
    const S = chars.map(split);
    let out = '';
    for (let n = 0; n < S.length; n++) {
      const cur = S[n], nxt = S[n + 1];
      let ini = INI[cur.i];
      if (cur._ini !== undefined) ini = cur._ini;           // set by the previous syllable
      else if (n === 0 && cur.i === 5) ini = 'r';            // word-initial ㄹ
      let fin = FIN[cur.f];
      if (nxt) {
        const ni = nxt.i;
        if (ni === 11 && cur.f && cur.f !== 21) {             // liaison: final carries over to a vowel
          const [stay, mv] = LIAISON[cur.f] || ['', -1];
          fin = stay;
          if (mv >= 0) {
            // palatalization: ㄷ/ㅌ + 이 → ji/chi
            if ((cur.f === 7 || cur.f === 25 || cur.f === 13) && nxt.m === 20) nxt._ini = cur.f === 7 ? 'j' : 'ch';
            else nxt._ini = INI[mv];
          } else nxt._ini = '';
        } else if (cur.f === 27 || cur.f === 6 || cur.f === 15) { // final ㅎ aspirates a following ㄱ/ㄷ/ㅈ, is silent before ㄴ
          const asp = { 0: 'k', 3: 't', 12: 'ch' }[ni];
          fin = cur.f === 27 ? '' : (cur.f === 6 ? 'n' : 'l');
          if (asp) nxt._ini = asp;
          else if (ni === 2 && cur.f === 27) fin = 'n';
          else if (ni === 9 && cur.f === 27) nxt._ini = 'ss';
        } else if (ni === 18 && (K_FINALS.has(cur.f) || T_FINALS.has(cur.f) || P_FINALS.has(cur.f) || cur.f === 22)) {
          // ㄱ/ㄷ/ㅂ/ㅈ + ㅎ → k/t/p/ch (h absorbed)
          nxt._ini = K_FINALS.has(cur.f) ? 'k' : P_FINALS.has(cur.f) ? 'p' : (cur.f === 22 ? 'ch' : 't'); fin = '';
        } else if (ni === 2 || ni === 6) {                     // nasalization before ㄴ/ㅁ
          if (K_FINALS.has(cur.f)) fin = 'ng'; else if (T_FINALS.has(cur.f)) fin = 'n'; else if (P_FINALS.has(cur.f)) fin = 'm';
          if (cur.f === 8 && ni === 2) nxt._ini = 'l';         // ㄹ+ㄴ → ll
        } else if (ni === 5) {                                 // before ㄹ
          if (cur.f === 8) nxt._ini = 'l';                     // ㄹ+ㄹ → ll
          else if (cur.f === 4) { fin = 'l'; nxt._ini = 'l'; } // ㄴ+ㄹ → ll
          else if (cur.f === 16 || cur.f === 21) nxt._ini = 'n';
          else if (K_FINALS.has(cur.f)) { fin = 'ng'; nxt._ini = 'n'; }
          else if (P_FINALS.has(cur.f)) { fin = 'm'; nxt._ini = 'n'; }
        }
      }
      out += ini + MED[cur.m] + fin;
    }
    return out;
  }

  // Romanize a line or text: Hangul runs are romanized, everything else kept.
  function romanize(text) {
    return String(text || '').split('\n').map(line => {
      let out = '', run = [];
      const flush = () => { if (run.length) { out += romanizeWord(run); run = []; } };
      for (const ch of line) { if (isHangul(ch)) run.push(ch); else { flush(); out += ch; } }
      flush();
      return out;
    }).join('\n');
  }

  // ── Lookup helpers ─────────────────────────────────────────────────────────
  const VERSION = /\b(remix|mix|inst|instrumental|live|acoustic|sped|slowed|edit|demo|ver|version|english|japanese|korean|chinese)\b/i;
  // "HOT (Prod. X)" → "HOT"; "Song - 2024 Remaster" → "Song"; keeps "(Remix)", "(English Ver.)"
  function cleanTitle(t) {
    let s = String(t || '');
    s = s.replace(/\s*[([{]([^)\]}]*)[)\]}]/g, (m, inner) => VERSION.test(inner) && !/^\s*(feat|ft|with|prod)\b/i.test(inner) ? m : '');
    s = s.replace(/\s+[-–—]\s+(.*)$/, (m, tail) => VERSION.test(tail) && !/remaster/i.test(tail) ? m : '');
    return s.replace(/\s{2,}/g, ' ').trim() || String(t || '').trim();
  }
  // Timed LRC → plain text
  function stripLrc(lrc) {
    return String(lrc || '').split('\n').map(l => l.replace(/^\s*(\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+\s*/, '')).filter(l => !/^\s*\[[a-z]+:.*\]\s*$/i.test(l)).join('\n').trim();
  }
  // Pick the best search result: duration within ±3 s, lyrics present, closest duration first
  function pickResult(results, durationSec) {
    const ok = (results || []).filter(r => r && (r.plainLyrics || r.syncedLyrics || r.instrumental) && (durationSec == null || r.duration == null || Math.abs(r.duration - durationSec) <= 3));
    ok.sort((a, b) => Math.abs((a.duration ?? durationSec) - durationSec) - Math.abs((b.duration ?? durationSec) - durationSec) || (b.plainLyrics ? 1 : 0) - (a.plainLyrics ? 1 : 0));
    return ok[0] || null;
  }
  // Normalised result for the renderer
  function toLyrics(r) {
    if (!r) return { status: 'none' };
    if (r.instrumental && !r.plainLyrics && !r.syncedLyrics) return { status: 'instrumental', source: { id: r.id, name: r.trackName || r.name, artist: r.artistName } };
    const text = (r.plainLyrics && r.plainLyrics.trim()) || stripLrc(r.syncedLyrics);
    return text ? { status: 'ok', lyrics: text.replace(/\r/g, ''), source: { id: r.id, name: r.trackName || r.name, artist: r.artistName } } : { status: 'none' };
  }
  return { romanize, romanizeWord, hasHangul, cleanTitle, stripLrc, pickResult, toLyrics };
});
