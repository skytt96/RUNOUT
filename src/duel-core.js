// RUNOUT — Song Duels core logic.
// Pure functions only (no DOM, no IPC) so they can be tested in Node and
// loaded in the renderer via a plain <script> tag.
(function (root) {
  'use strict';

  const START_RATING = 1500;
  const SETTLED_AT = 8;          // duels before a song counts as "settled"
  const K_NEW = 40, K_SETTLED = 20, K_SWITCH = 10;
  const NEAR_RATING = 150;       // preferred opponent window
  const RECENT_OPPONENTS = 5;    // don't re-face these if avoidable
  const DUP_DURATION_MS = 3000;  // ±3 s counts as the same recording

  // ─── Alternate-version detection ──────────────────────────────────────────
  // Only text inside brackets, or after " - ", is checked — so a song titled
  // "Live My Life" isn't caught, but "Song (Live)" and "Song - Live" are.
  // Order matters: more specific rules first ("Japanese ver." is a language
  // version, not a generic "ver.").
  const VERSION_RULES = [
    ['speed variant', /sped[\s-]*up|slowed|nightcore|speed[\s-]*up/i],
    ['instrumental', /\binst\b\.?|instrumental|mr[\s-]*removed|karaoke|off[\s-]*vocal/i],
    ['language version', /\b(japanese|english|korean|chinese|spanish|jpn?|eng|kor)\b[\s.\-]*(ver\b|version)/i],
    ['live / performance', /\blive\b|concert|stage[\s-]*ver|\btour\b/i],
    ['acoustic / stripped', /acoustic|stripped|unplugged/i],
    ['remix', /\bremix(es)?\b|\brmx\b|\bmix\b|\bedit\b|\brework\b/i],
    ['other version', /\bver\b\.?|\bversion\b|\bdemo\b|\bextended\b/i]
  ];

  const CREDIT_SEG = /^\s*(feat\.?|ft\.?|with|prod\.?)(\s|$)/i;

  function versionSegments(title) {
    const t = String(title || '');
    const segs = [];
    const re = /[\(\[]([^\)\]]*)[\)\]]/g;
    let m;
    while ((m = re.exec(t))) segs.push(m[1]);
    const dash = t.search(/\s[-–—]\s/);
    if (dash >= 0) segs.push(t.slice(dash + 3));
    return segs.filter(s => !CREDIT_SEG.test(s));
  }

  function classifyVersion(title) {
    const segs = versionSegments(title);
    for (const [reason, re] of VERSION_RULES) {
      for (const s of segs) {
        const m = s.match(re);
        if (m) return { reason, match: m[0].trim() };
      }
    }
    return null;
  }

  // Normalised title for duplicate matching: lowercase, featuring/with/prod
  // credits dropped, every non letter/number removed (keeps Hangul/kana).
  function normTitle(title) {
    let t = String(title || '').toLowerCase();
    t = t.replace(/[\(\[]\s*(feat\.?|ft\.?|with|prod\.?)(\s[^\)\]]*)?[\)\]]/gi, '');
    t = t.replace(/\s+(feat\.?|ft\.?)\s+.*$/i, '');
    return t.replace(/[^\p{L}\p{N}]/gu, '');
  }

  // ─── Candidate building ───────────────────────────────────────────────────
  // releases: [{ spotifyId, title, year, releaseDate, cover, coverMd,
  //              tracks:[{ spotifyId, title, num, disc, durationMs, uri }] }]
  // Returns one candidate per unique song (duplicates collapsed), each with
  // all its `versions` (rep = earliest release) and a default include flag.
  function buildCandidates(releases, opts) {
    opts = opts || {};
    const excludedIds = opts.excludedIds || new Set();

    const items = [];
    for (const rel of releases || []) {
      for (const t of rel.tracks || []) {
        items.push({
          spotifyId: t.spotifyId,
          title: t.title,
          uri: t.uri || (t.spotifyId && !/^dz:/.test(t.spotifyId) ? 'spotify:track:' + t.spotifyId : null),
          durationMs: t.durationMs || 0,
          num: t.num || 0,
          disc: t.disc || 1,
          releaseId: rel.spotifyId,
          releaseTitle: rel.title,
          releaseYear: parseInt(rel.year, 10) || null,
          releaseDate: rel.releaseDate || String(rel.year || ''),
          cover: rel.coverMd || rel.cover || null,
          coverLg: rel.cover || rel.coverMd || null
        });
      }
    }
    // Earliest release first, so the first item of a duplicate group is the original
    items.sort((a, b) =>
      (a.releaseDate || '').localeCompare(b.releaseDate || '') ||
      String(a.releaseTitle).localeCompare(String(b.releaseTitle)) ||
      a.disc - b.disc || a.num - b.num);

    const groups = new Map(); // normKey -> [cluster]
    const clusters = [];
    const seenIds = new Set();
    for (const it of items) {
      if (it.spotifyId && seenIds.has(it.spotifyId)) continue;
      if (it.spotifyId) seenIds.add(it.spotifyId);
      const key = normTitle(it.title) || ('id:' + it.spotifyId);
      let list = groups.get(key);
      if (!list) { list = []; groups.set(key, list); }
      let cluster = list.find(c => Math.abs(c.versions[0].durationMs - it.durationMs) <= DUP_DURATION_MS);
      if (!cluster) {
        cluster = { versions: [] };
        list.push(cluster);
        clusters.push(cluster);
      }
      cluster.versions.push(it);
    }

    return clusters.map(c => {
      const rep = c.versions[0];
      const cls = classifyVersion(rep.title);
      const prevExcluded = c.versions.some(v => excludedIds.has(v.spotifyId));
      let reason = cls ? cls.reason : null;
      let match = cls ? cls.match : null;
      if (!reason && prevExcluded) { reason = 'excluded before'; match = null; }
      return {
        key: rep.spotifyId || ('k' + Math.random().toString(36).slice(2)),
        versions: c.versions,
        repIndex: 0,
        reason,
        match,
        include: !reason
      };
    }).sort((a, b) =>
      (b.versions[0].releaseDate || '').localeCompare(a.versions[0].releaseDate || '') ||
      a.versions[0].num - b.versions[0].num);
  }

  // ─── Elo ─────────────────────────────────────────────────────────────────
  function expected(ra, rb) { return 1 / (1 + Math.pow(10, (rb - ra) / 400)); }
  function kFor(duels) { return duels < K_SWITCH ? K_NEW : K_SETTLED; }

  function resetStats(song) {
    song.rating = START_RATING;
    song.duels = 0; song.wins = 0; song.losses = 0; song.draws = 0;
  }

  function applyResult(a, b, result) {
    const ea = expected(a.rating, b.rating);
    const sa = result === 'a' ? 1 : result === 'b' ? 0 : 0.5;
    const ka = kFor(a.duels), kb = kFor(b.duels);
    a.rating += ka * (sa - ea);
    b.rating += kb * ((1 - sa) - (1 - ea));
    a.duels++; b.duels++;
    if (result === 'a') { a.wins++; b.losses++; }
    else if (result === 'b') { b.wins++; a.losses++; }
    else { a.draws++; b.draws++; }
  }

  // History is the source of truth; ratings are recomputed by replaying it.
  function recompute(pool) {
    const byId = new Map();
    for (const s of pool.songs) { resetStats(s); byId.set(s.id, s); }
    for (const h of pool.history || []) {
      const a = byId.get(h.a), b = byId.get(h.b);
      if (!a || !b) continue;
      applyResult(a, b, h.result);
    }
    return pool;
  }

  function recordDuel(pool, aId, bId, result, at) {
    if (!['a', 'b', 'draw'].includes(result)) throw new Error('bad result ' + result);
    pool.history = pool.history || [];
    pool.history.push({ a: aId, b: bId, result, at: at || new Date().toISOString() });
    const a = pool.songs.find(s => s.id === aId), b = pool.songs.find(s => s.id === bId);
    if (a && b) applyResult(a, b, result);
    return pool;
  }

  function undoLast(pool) {
    if (!pool.history || !pool.history.length) return null;
    const last = pool.history.pop();
    recompute(pool);
    return last;
  }

  // ─── Pairing ─────────────────────────────────────────────────────────────
  function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

  function recentOpponents(pool, id) {
    const out = new Set();
    const h = pool.history || [];
    for (let i = h.length - 1; i >= 0 && out.size < RECENT_OPPONENTS; i--) {
      if (h[i].a === id) out.add(h[i].b);
      else if (h[i].b === id) out.add(h[i].a);
    }
    return out;
  }

  // Fewest-duels song first; opponent within ±150 it hasn't faced in its last
  // 5 duels, else the closest-rated. Never repeats the previous pair or a pair
  // in `avoid` (e.g. skipped this session) unless the pool leaves no choice.
  function pickPair(pool, rng, avoid) {
    rng = rng || Math.random;
    avoid = avoid || new Set();
    const act = pool.songs.filter(s => s.active !== false);
    if (act.length < 2) return null;
    const last = (pool.history || []).at(-1);
    const lastKey = last ? pairKey(last.a, last.b) : null;

    const order = act.map(s => ({ s, r: rng() }))
      .sort((x, y) => x.s.duels - y.s.duels || x.r - y.r)
      .map(x => x.s);

    for (const strict of [true, false]) {
      for (const A of order) {
        const others = act.filter(s => {
          if (s.id === A.id) return false;
          const k = pairKey(A.id, s.id);
          if (k === lastKey && act.length > 2) return false;
          if (strict && avoid.has(k)) return false;
          return true;
        });
        if (!others.length) continue;
        const recent = recentOpponents(pool, A.id);
        const fresh = others.filter(s => !recent.has(s.id));
        const field = fresh.length ? fresh : others;
        const near = field.filter(s => Math.abs(s.rating - A.rating) <= NEAR_RATING);
        let B;
        if (near.length) {
          // Among near opponents, prefer the less-tested ones
          const minD = Math.min(...near.map(s => s.duels));
          const least = near.filter(s => s.duels <= minD + 2);
          B = least[Math.floor(rng() * least.length)];
        } else {
          B = field.reduce((best, s) =>
            Math.abs(s.rating - A.rating) < Math.abs(best.rating - A.rating) ? s : best);
        }
        return rng() < 0.5 ? [A, B] : [B, A];
      }
    }
    return null;
  }

  // ─── Ranking helpers ─────────────────────────────────────────────────────
  function ranked(pool) {
    return pool.songs.filter(s => s.active !== false)
      .slice()
      .sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.title.localeCompare(b.title));
  }

  function progress(pool) {
    const act = pool.songs.filter(s => s.active !== false);
    const settled = act.filter(s => s.duels >= SETTLED_AT).length;
    return { settled, total: act.length, duels: (pool.history || []).length };
  }

  // ─── Tiers (graded on a curve) ───────────────────────────────────────────
  // z = (rating − pool average) / pool spread, over active songs.
  // Boundaries belong to the higher tier. Visibility follows the average
  // duels per active song — thresholds chosen by simulation (see spec):
  // below 3 tiers are barely better than random, from 6 gross errors are rare.
  const TIERS = ['S', 'A', 'B', 'C', 'D'];
  const TIER_MIN_SONGS = 6, TIER_SHOW_AT = 3, TIER_FINAL_AT = 6;

  function tierForZ(z) {
    if (z >= 1.5) return 'S';
    if (z >= 0.5) return 'A';
    if (z >= -0.5) return 'B';
    if (z >= -1.5) return 'C';
    return 'D';
  }

  function computeTiers(pool) {
    const act = pool.songs.filter(s => s.active !== false);
    const n = act.length;
    const sumDuels = act.reduce((t, s) => t + s.duels, 0);
    const avgDuels = n ? sumDuels / n : 0;
    const duelsUntil = target => Math.max(0, Math.ceil((target * n - sumDuels) / 2));
    const base = {
      n, avgDuels, byId: new Map(), rows: { S: [], A: [], B: [], C: [], D: [] },
      duelsToShow: duelsUntil(TIER_SHOW_AT), duelsToFinal: duelsUntil(TIER_FINAL_AT)
    };
    if (n < TIER_MIN_SONGS) return { ...base, state: 'hidden', reason: 'too-few-songs' };
    const mean = act.reduce((t, s) => t + s.rating, 0) / n;
    const sd = Math.sqrt(act.reduce((t, s) => t + (s.rating - mean) ** 2, 0) / n);
    if (!sumDuels || sd < 1e-9) return { ...base, state: 'hidden', reason: 'no-duels', mean, sd };
    if (avgDuels < TIER_SHOW_AT) return { ...base, state: 'hidden', reason: 'too-few-duels', mean, sd };
    const state = avgDuels >= TIER_FINAL_AT ? 'final' : 'provisional';
    const sorted = act.slice().sort((a, b) => b.rating - a.rating);
    for (const s of sorted) {
      const t = tierForZ((s.rating - mean) / sd);
      base.byId.set(s.id, t);
      base.rows[t].push(s);
    }
    return { ...base, state, mean, sd };
  }

  function newSongFromCandidate(cand, id) {
    const v = cand.versions[cand.repIndex] || cand.versions[0];
    const s = {
      id,
      title: v.title,
      spotifyId: v.spotifyId,
      spotifyUri: v.uri,
      altIds: cand.versions.map(x => x.spotifyId).filter(Boolean),
      releaseTitle: v.releaseTitle,
      releaseYear: v.releaseYear,
      cover: v.cover,
      coverLg: v.coverLg,
      durationMs: v.durationMs,
      active: true
    };
    resetStats(s);
    return s;
  }

  const api = {
    START_RATING, SETTLED_AT, K_NEW, K_SETTLED, K_SWITCH, NEAR_RATING,
    VERSION_RULES, versionSegments, classifyVersion, normTitle, buildCandidates,
    expected, kFor, applyResult, recompute, recordDuel, undoLast,
    pairKey, recentOpponents, pickPair, ranked, progress, newSongFromCandidate, resetStats,
    TIERS, TIER_MIN_SONGS, TIER_SHOW_AT, TIER_FINAL_AT, tierForZ, computeTiers
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DuelCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
