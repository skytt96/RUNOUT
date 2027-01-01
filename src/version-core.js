/* RUNOUT — other versions and shared songs. Pure functions:
   which releases are another version (remix, language version, special edition) of a main
   release, and which tracks are the same recording on several releases.
   window.VersionCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./np-core.js'), require('./score-core.js'));
  else root.VersionCore = factory(root.NpCore, root.ScoreCore);
})(typeof self !== 'undefined' ? self : this, function (NP, SC) {
  'use strict';
  const norm = NP.norm;

  // ── Reading a title ────────────────────────────────────────────────────────
  // mix: another take on the song, never a main release on its own.
  // edition / version: only counts when the original is in the library too.
  const MIX = /\b(remix(es|ed)?|rmx|mix|mixes|flips?|vip|re:?works?|edit|bootleg|dub|sped[ -]?up|speed up|slowed|nightcore|inst|instrumentals?|karaoke|a ?cappella|live|acoustic|unplugged|stripped|demos?|piano|orchestral|lo-?fi)\b/i;
  const EDITION = /\b(deluxe|edition|expanded|extended|anniversary|remaster(ed)?|bonus|director'?s cut|(special|limited|cd|digital|standard|explicit|clean) ver(sion|\.)?)(?![a-z])/i;
  const VERSION = /\b(version|versions|ver|remake)\b/i;
  const NOT = /\b(dj mix|taylor'?s version)\b/i;
  const CREDIT = /^\s*(feat|ft|featuring|with|prod|produced|from|original)\b/i;
  // "LEMONADE - The 2nd Album" and the like, also when brackets follow
  const DESCRIPTOR = /\s+[-–—]\s+((the\s+)?\d+(st|nd|rd|th)\s+[^()[\]]*|(special\s+|digital\s+)*(single|ep|album)|sm station)\s*(?=[([]|$)/i;
  const kindOf = s => { s = s.replace(/[’]/g, "'"); return NOT.test(s) ? null : EDITION.test(s) && !/\bmix\b/i.test(s) ? 'edition' : MIX.test(s) ? 'mix' : VERSION.test(s) ? 'version' : null; };

  // → { base, loose, kind }. base: the title without what makes it a version;
  // loose: without any brackets at all
  function readTitle(title) {
    let s = String(title || '').replace(DESCRIPTOR, ' ').trim(), kind = null, all = s;
    const seg = (m, ...g) => {
      const t = g.slice(0, 4).find(x => x != null) || '';
      if (CREDIT.test(t)) return ' ';
      const k = kindOf(t); if (!k) return m;
      if (!kind || k === 'mix') kind = k; return ' ';
    };
    s = s.replace(/\(([^()]*)\)|\[([^\]]*)\]|\{([^}]*)\}|\s-([^-]+)-\s*$/g, seg);
    s = s.replace(DESCRIPTOR, ' ').trim();
    const tail = s.match(/(\s[-–—]\s|:\s)([^:]+)$/);
    if (tail) { const k = kindOf(tail[2]); if (k && !(tail[1][0] === ':' && k !== 'edition')) { kind = kind || k; s = s.slice(0, tail.index); } }
    const rm = !kind && s.match(/^(.*?)\bremix(es)?\s*$/i);          // "iScreaM Vol.39 : RUDE! Remixes"
    if (rm) { kind = 'mix'; s = rm[1].replace(/^.*\s?:\s/, '').split(/\s\/\s/)[0].replace(/^\s*the\s*$/i, ''); }
    all = all.replace(/\([^()]*\)|\[[^\]]*\]|\s-[^-]+-\s*$/g, ' ');
    return { base: norm(s), loose: norm(rm ? s : all), kind };
  }

  const num = v => SC.num(v);
  const dateOf = al => String(al.releaseDate || al.year || '');
  const SIZE = { album: 0, full: 0, repackage: 0, mini: 1, ep: 1, compilation: 3, single: 2 };
  const size = al => SIZE[al.type] ?? 1;
  const BIG = new Set(['album', 'full', 'repackage', 'compilation', 'live', 'mixtape', 'soundtrack']);   // never folded for its songs alone
  // Was a out before b? true, false, or null when only the year is known
  function outBefore(a, b) {
    const x = dateOf(a), y = dateOf(b), n = Math.min(x.length, y.length);
    if (x.slice(0, n) !== y.slice(0, n)) return x < y;
    return n < 10 ? null : size(a) < size(b);                       // same day: the bigger one comes first
  }
  const songKey = t => norm(t.title);
  const DUR = 3000;

  // ── Same recording on several releases ─────────────────────────────────────
  // Same artist, same title (remix and feat. included) and the same length, or
  // the same Spotify/Deezer track. → Map(trackId → [tracks]), groups of 2 or more
  function sameSongs(lib) {
    const artistOf = new Map((lib.albums || []).map(a => [a.id, a.artistId])), groups = new Map(), byId = new Map(), out = new Map();
    for (const t of lib.tracks || []) {
      const ar = artistOf.get(t.albumId); if (ar == null) continue;
      const own = t.spotifyId && byId.get(t.spotifyId), k = ar + '|' + songKey(t);
      if (!groups.has(k)) groups.set(k, []);
      const list = groups.get(k);
      let g = own || (songKey(t) ? list.find(c => c[0].durationMs && t.durationMs && Math.abs(c[0].durationMs - t.durationMs) <= DUR && !c.some(x => x.albumId === t.albumId)) : null);
      if (!g) { g = []; list.push(g); }
      g.push(t); if (t.spotifyId) byId.set(t.spotifyId, g);
      if (g.length > 1) for (const x of g) out.set(x.id, g);
    }
    return out;
  }

  // ── Main releases and their other versions ─────────────────────────────────
  // al.versionOf is your own choice: 'main' or 'other' (missing = decided here).
  // → { parent: Map(id → main id, or null when there's no original), kids: Map(main id → [releases]) }
  function versions(lib) {
    const titles = new Map(), read = t => { if (!titles.has(t)) titles.set(t, readTitle(t)); return titles.get(t); };
    const byArtist = new Map(), tracksOf = new Map(), parent = new Map(), kids = new Map();
    for (const t of lib.tracks || []) { if (!tracksOf.has(t.albumId)) tracksOf.set(t.albumId, []); tracksOf.get(t.albumId).push(t); }
    for (const a of lib.albums || []) { if (!byArtist.has(a.artistId)) byArtist.set(a.artistId, []); byArtist.get(a.artistId).push(a); }
    for (const list of byArtist.values()) {
      const R = list.map(al => {
        const r = { al, ...readTitle(al.title), ts: (tracksOf.get(al.id) || []).map(t => read(t.title)) };
        r.alt = al.versionOf === 'main' ? null : r.kind || (al.versionOf === 'other' ? 'mix' : null);
        r.plain = b => r.ts.some(k => k.base === b && !k.kind);
        return r;
      });
      const mine = r => r.al.versionOf === 'main';
      const nearest = (xs, r) => xs.sort((a, b) => size(a.al) - size(b.al) || Math.abs(+a.al.year - +r.al.year) - Math.abs(+b.al.year - +r.al.year) || dateOf(a.al).localeCompare(dateOf(b.al)))[0] || null;
      const keep = (a, b) => (num(b.al.score) != null) - (num(a.al.score) != null) || !!b.al.listened - !!a.al.listened || b.ts.length - a.ts.length || dateOf(a.al).localeCompare(dateOf(b.al));

      // The same release listed twice
      const seen = new Map();
      for (const r of R.filter(r => !mine(r)).sort(keep)) {
        if (!norm(r.al.title)) continue;
        const k = norm(r.al.title) + '|' + r.al.type, had = seen.get(k);
        if (had && Math.abs(+had.al.year - +r.al.year) <= 1) { r.alt = 'copy'; r.of = had; } else if (!had) seen.set(k, r);
      }
      // Nothing in the title, but every song is a version or copy of one that was already out.
      // Albums are left alone: a live album is a release of its own
      for (const r of R) {
        if (r.alt || mine(r) || BIG.has(r.al.type) || !r.ts.some(k => k.kind)) continue;
        const from = r.ts.map(k => nearest(R.filter(o => o !== r && !o.alt && dateOf(o.al) < dateOf(r.al) && o.plain(k.base)), r));
        if (from.every(Boolean)) { r.alt = 'mix'; r.of = from[0]; }
      }
      // A later single of a song that was already out, like one with a new guest: 'again'.
      // Every song on it has to be on that one earlier release. A pre-release came first, so it stays
      for (const r of R.slice().sort((a, b) => dateOf(a.al).localeCompare(dateOf(b.al)))) {
        if (r.alt || mine(r) || BIG.has(r.al.type) || !r.ts.length) continue;
        const own = new Set(r.ts.filter(k => !k.kind).map(k => k.base));
        const songs = r.ts.map(k => k.loose !== k.base && own.has(k.loose) ? k.loose : k.base), twice = new Set(songs).size < songs.length;
        const from = R.filter(o => {
          if (o === r || o.alt || size(o.al) > size(r.al) || !songs.every(b => b && o.plain(b))) return false;
          const first = outBefore(o.al, r.al); return first ?? (twice && !o.ts.some((k, i) => o.ts.findIndex(x => x.base === k.base) !== i));
        });
        if (from.length) { r.alt = 'again'; r.of = from.find(o => o.base === songs[0]) || nearest(from, r); }
      }
      const main = R.filter(r => !r.alt), orphans = new Map();
      for (const r of R) {
        if (!r.alt || r.of) continue;
        r.of = (r.base && nearest(main.filter(o => o.base === r.base), r)) || (r.loose && nearest(main.filter(o => o.loose === r.loose), r))
          || (r.base && nearest(main.filter(o => o.plain(r.base)), r)) || null;
        if (!r.of && r.alt !== 'mix' && r.al.versionOf !== 'other') r.alt = null;            // no original here: it is the release you have
        else if (!r.of && r.base) { if (!orphans.has(r.base)) orphans.set(r.base, []); orphans.get(r.base).push(r); }
      }
      // Only remixes in the library, but one of them has the original song on it: that one stands in
      for (const [base, rs] of orphans) {
        const stand = R.find(r => !r.alt && r.base === base) || rs.filter(r => r.plain(base) && r.al.versionOf !== 'other').sort(keep)[0]; if (!stand) continue;
        stand.alt = null; for (const r of rs) if (r !== stand) r.of = stand;
      }
      // You rated a special edition and not the original: the one you rated is the main one
      for (const m of R.filter(r => !r.alt && num(r.al.score) == null && !mine(r))) {
        const own = R.filter(r => r.alt && r.of === m), pick = own.filter(r => (r.alt === 'edition' || r.alt === 'copy') && num(r.al.score) != null).sort(keep)[0]; if (!pick) continue;
        pick.alt = null; pick.of = null; m.alt = 'edition'; m.of = pick; for (const r of own) if (r !== pick) r.of = pick;
      }
      for (const r of R) if (r.alt) {
        let p = r.of; while (p && p.alt && p.of && p !== r) p = p.of;
        p = p && !p.alt ? p.al : null;
        parent.set(r.al.id, p ? p.id : null);
        if (p) { if (!kids.has(p.id)) kids.set(p.id, []); kids.get(p.id).push(r.al); }
      }
    }
    for (const k of kids.values()) k.sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.title.localeCompare(b.title));
    return { parent, kids, isAlt: id => parent.has(id) };
  }

  // One track per song, for lists and counts: from a main release, then the biggest, then the first
  function unique(tracks, songs, albumsById, isAlt) {
    const seen = new Set(), here = new Set(tracks);
    return tracks.filter(t => {
      const g = songs.get(t.id); if (!g) return true;
      if (seen.has(g)) return false;
      const rank = x => { const al = albumsById.get(x.albumId) || {}; return [isAlt(x.albumId) ? 1 : 0, size(al), dateOf(al)]; };
      const best = g.filter(x => here.has(x)).sort((a, b) => { const p = rank(a), q = rank(b); return p[0] - q[0] || p[1] - q[1] || p[2].localeCompare(q[2]); })[0];
      if (best !== t) return false;
      seen.add(g); return true;
    });
  }

  // One song, one score. was(track) → its score at the last save, undefined for a new track.
  // A score you just changed goes to the song's other releases; a track without one gets it.
  // → { set: [tracks that follow a change], filled: [tracks that had no score] }
  function share(lib, was) {
    const set = [], filled = [], done = new Set();
    for (const g of sameSongs(lib).values()) {
      if (done.has(g)) continue; done.add(g);
      const changed = g.filter(t => { const w = was(t); return w !== undefined && num(w) !== num(t.score); }), src = changed[changed.length - 1];
      if (src) { for (const t of g) if (num(t.score) !== num(src.score)) { t.score = src.score; if (src.score != null) t.heard = true; set.push(t); } continue; }
      const from = g.filter(t => num(t.score) != null).sort((a, b) => String(b.ratedAt || '').localeCompare(String(a.ratedAt || '')))[0];
      if (from) for (const t of g) if (num(t.score) == null) { t.score = from.score; t.heard = true; if (from.ratedAt) t.ratedAt = from.ratedAt; filled.push(t); }
    }
    return { set, filled };
  }
  return { readTitle, sameSongs, versions, unique, share };
});
