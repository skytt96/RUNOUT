/* RUNOUT — Year Recap core. Pure: award categories, who can be picked in a
   year, suggestions, the year's rating summary and the awards migration.
   window.RecapCore in the renderer, require() in main.js and Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecapCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // kind: what a pick's id points at. anyYear: no release-year rule.
  // suggest: 'score' = top-scored candidate, 'plays' = most played that year, null = never suggested.
  const CATS = [
    { key: 'release', label: 'Release of the year', kind: 'album', suggest: 'score' },
    { key: 'album', label: 'Album of the year', kind: 'album', suggest: 'score' },
    { key: 'song', label: 'Song of the year', kind: 'track', suggest: 'score' },
    { key: 'artist', label: 'Artist of the year', kind: 'artist', suggest: 'score' },
    { key: 'rookie', label: 'Rookie of the year', kind: 'artist', suggest: 'score' },
    { key: 'liveSet', label: 'Live set of the year', kind: 'setReview', suggest: 'score' },
    { key: 'letdown', label: 'Disappointment of the year', kind: 'album', suggest: null },
    { key: 'soundtrack', label: 'Soundtrack of the year', kind: 'track', suggest: 'plays', anyYear: true },
    { key: 'anticipated', label: 'Most anticipated', kind: 'tracked', suggest: null, anyYear: true }
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.key, c]));
  const RULE = {
    release: y => `Any release from ${y}`,
    album: y => `Full-length albums from ${y}`,
    song: y => `Any track on a ${y} release`,
    artist: y => `Artists with a release in ${y}`,
    rookie: y => `Artists whose first release is from ${y}`,
    liveSet: y => `Sets you reviewed at ${y} festivals`,
    letdown: y => `Any release from ${y}`,
    soundtrack: y => `Any track, any era — the one that defined ${y}`,
    anticipated: () => 'Upcoming releases you\'re tracking'
  };

  const num = v => { const f = parseFloat(v); return isNaN(f) ? null : f; };
  // A release's year: its year field, else the start of its Spotify release date.
  function relYear(al) {
    if (!al) return null;
    const y = parseInt(al.year, 10);
    if (y > 1000) return y;
    const d = parseInt(String(al.releaseDate || '').slice(0, 4), 10);
    return d > 1000 ? d : null;
  }
  const festYear = f => { const y = parseInt(String(f?.startDate || '').slice(0, 4), 10); return y > 1000 ? y : null; };

  // ── Library index (one pass, reused by every question below) ──────────────
  function index(lib) {
    const artistsById = new Map((lib.artists || []).map(a => [a.id, a]));
    const albumsById = new Map((lib.albums || []).map(a => [a.id, a]));
    const tracksById = new Map((lib.tracks || []).map(t => [t.id, t]));
    const firstYear = new Map(), byYear = new Map();
    for (const al of lib.albums || []) {
      const y = relYear(al); if (y == null) continue;
      if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(al);
      const f = firstYear.get(al.artistId); if (f == null || y < f) firstYear.set(al.artistId, y);
    }
    const tracksByAlbum = new Map();
    for (const t of lib.tracks || []) { if (!tracksByAlbum.has(t.albumId)) tracksByAlbum.set(t.albumId, []); tracksByAlbum.get(t.albumId).push(t); }
    return { lib, artistsById, albumsById, tracksById, firstYear, byYear, tracksByAlbum };
  }
  const I = x => (x && x.albumsById ? x : index(x));

  // ── Describing any pick target ─────────────────────────────────────────────
  // → { id, title, sub, score, cover, year, type, standout } or null when it's gone
  function describe(kind, id, libOrIdx) {
    const X = I(libOrIdx), L = X.lib;
    if (kind === 'album') {
      const al = X.albumsById.get(id); if (!al) return null;
      return { id, title: al.title, sub: X.artistsById.get(al.artistId)?.name || '', score: num(al.score), cover: al.cover || '', year: relYear(al), type: al.type || '', albumId: al.id, artistId: al.artistId };
    }
    if (kind === 'track') {
      const t = X.tracksById.get(id); if (!t) return null;
      const al = X.albumsById.get(t.albumId), ar = al && X.artistsById.get(al.artistId);
      return { id, title: t.title, sub: [ar?.name, al?.title].filter(Boolean).join(' · '), score: num(t.score), cover: al?.cover || '', year: relYear(al), standout: !!t.standout, albumId: al?.id, artistId: al?.artistId, artistName: ar?.name || '' };
    }
    if (kind === 'artist') {
      const a = X.artistsById.get(id); if (!a) return null;
      return { id, title: a.name, sub: '', score: null, cover: a.image || '', artistId: a.id };
    }
    if (kind === 'setReview') {
      const r = (L.setReviews || []).find(x => x.id === id); if (!r) return null;
      const slot = (L.festivalSlots || []).find(s => s.id === r.slotId);
      const act = slot && (L.festivalActs || []).find(a => a.id === slot.actId);
      const fest = slot && (L.festivals || []).find(f => f.id === slot.festivalId);
      const ar = act?.artistId ? X.artistsById.get(act.artistId) : null;
      return { id, title: act?.name || ar?.name || 'Unknown act', sub: fest?.name || '', score: num(r.score), cover: act?.image || ar?.image || '', year: festYear(fest), festivalId: fest?.id };
    }
    if (kind === 'tracked') {
      const r = (L.trackedReleases || []).find(x => x.id === id); if (!r) return null;
      return { id, title: r.title, sub: [r.artistName, r.date].filter(Boolean).join(' · '), score: null, cover: r.cover || r.artistImage || '', type: r.type || '' };
    }
    return null;
  }

  // ── Candidates per category and year ───────────────────────────────────────
  const byScore = (a, b) => (b.score ?? -1) - (a.score ?? -1) || String(a.title).localeCompare(String(b.title));
  function yearReleases(X, y) { return X.byYear.get(y) || []; }
  function artistYearScore(X, artistId, y, how) {
    const s = yearReleases(X, y).filter(a => a.artistId === artistId).map(a => num(a.score)).filter(v => v != null);
    if (!s.length) return null;
    return how === 'max' ? Math.max(...s) : s.reduce((a, b) => a + b, 0) / s.length;
  }
  function upcoming(r, today) {
    if (r.status !== 'announced') return false;
    if (!r.date) return true;
    return String(r.date) >= today.slice(0, String(r.date).length);
  }

  function candidates(key, y, libOrIdx, opts) {
    const X = I(libOrIdx), L = X.lib, o = opts || {};
    let out = [];
    if (key === 'release' || key === 'letdown') out = yearReleases(X, y).map(al => describe('album', al.id, X));
    else if (key === 'album') out = yearReleases(X, y).filter(al => (al.type || 'album') === 'album').map(al => describe('album', al.id, X));
    else if (key === 'song') out = yearReleases(X, y).flatMap(al => (X.tracksByAlbum.get(al.id) || []).map(t => describe('track', t.id, X)));
    else if (key === 'artist' || key === 'rookie') {
      const ids = [...new Set(yearReleases(X, y).map(a => a.artistId))].filter(id => X.artistsById.has(id));
      out = ids.filter(id => key === 'artist' || X.firstYear.get(id) === y)
        .map(id => ({ ...describe('artist', id, X), score: artistYearScore(X, id, y, key === 'rookie' ? 'max' : 'avg') }));
    } else if (key === 'liveSet') {
      out = (L.setReviews || []).map(r => describe('setReview', r.id, X)).filter(d => d && d.year === y);
    } else if (key === 'soundtrack') out = (L.tracks || []).map(t => describe('track', t.id, X));
    else if (key === 'anticipated') {
      const today = o.today || new Date().toISOString().slice(0, 10);
      out = (L.trackedReleases || []).filter(r => upcoming(r, today)).map(r => describe('tracked', r.id, X))
        .sort((a, b) => String(a.sub).localeCompare(String(b.sub)));
      return out;
    }
    out = out.filter(Boolean);
    if (key === 'soundtrack' && o.plays) {
      out.forEach(d => { d.plays = o.plays(d) || 0; });
      return out.sort((a, b) => b.plays - a.plays || byScore(a, b));
    }
    return out.sort(byScore);
  }

  // Can this id hold this award for year y? (anyYear categories: as long as it exists)
  function eligible(key, id, y, libOrIdx, opts) {
    const X = I(libOrIdx), c = CAT[key]; if (!c) return false;
    if (!describe(c.kind, id, X)) return false;
    if (c.anyYear) return true;
    return candidates(key, y, X, opts).some(d => d.id === id);
  }
  // Why an existing pick no longer fits, in words (null = fine)
  function whyIneligible(key, id, y, libOrIdx) {
    const X = I(libOrIdx), c = CAT[key]; if (!c || c.anyYear) return null;
    const d = describe(c.kind, id, X); if (!d) return null; // gone: handled as "removed"
    if (eligible(key, id, y, X)) return null;
    if (key === 'rookie') { const f = X.firstYear.get(id); return f != null ? `First release is from ${f} — not a ${y} rookie` : `No release in ${y}`; }
    if (c.kind === 'artist') return `No release in ${y}`;
    if (key === 'liveSet') return d.year ? `Festival was in ${d.year}, not ${y}` : 'Festival has no dates';
    if (key === 'album' && d.year === y) return `Not a full-length album (${d.type || 'no type'})`;
    return d.year ? `Released ${d.year}, not eligible for ${y}` : `No release date, not eligible for ${y}`;
  }

  // Faded suggestion for an empty slot: top-scored rated candidate (or most played).
  function suggestion(key, y, libOrIdx, opts) {
    const c = CAT[key]; if (!c || !c.suggest) return null;
    const list = candidates(key, y, libOrIdx, opts);
    if (c.suggest === 'plays') return list.find(d => d.plays > 0) || null;
    return list.find(d => d.score != null) || null;
  }

  // ── The year's ratings (releases from that year) ───────────────────────────
  const band = f => f >= 8 ? 'g' : f > 5.5 ? 'y' : f > 2 ? 'o' : 'r';
  function ratings(y, libOrIdx) {
    const X = I(libOrIdx);
    const rel = yearReleases(X, y);
    const rated = rel.filter(a => num(a.score) != null);
    const bands = { r: 0, o: 0, y: 0, g: 0 };
    rated.forEach(a => { bands[band(num(a.score))]++; });
    const avg = rated.length ? rated.reduce((s, a) => s + num(a.score), 0) / rated.length : null;
    const tracks = rel.flatMap(al => X.tracksByAlbum.get(al.id) || []);
    const ratedTracks = tracks.filter(t => num(t.score) != null);
    const topReleases = rated.map(a => describe('album', a.id, X)).sort(byScore).slice(0, 10);
    const topTracks = ratedTracks.map(t => describe('track', t.id, X)).sort(byScore).slice(0, 10);
    const unrated = rel.filter(a => num(a.score) == null).map(a => ({ ...describe('album', a.id, X), date: a.releaseDate || '' }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.title).localeCompare(String(b.title)));
    const undated = (X.lib.albums || []).filter(a => relYear(a) == null).length;
    return { total: rel.length, rated: rated.length, avg, bands, tracks: tracks.length, ratedTracks: ratedTracks.length, topReleases, topTracks, unrated, undated };
  }

  // Years for the switcher: library release years, the current year, years
  // with awards, and every Last.fm year (from the account's first year).
  function years(libOrIdx, now, o) {
    const X = I(libOrIdx), opt = o || {};
    const s = new Set([...X.byYear.keys(), now]);
    (X.lib.awards || []).forEach(a => { if (a.year) s.add(+a.year); });
    if (opt.lastfmFrom) for (let y = opt.lastfmFrom; y <= now; y++) s.add(y);
    return [...s].filter(y => y <= now + 1).sort((a, b) => b - a);
  }

  // ── Stored awards ──────────────────────────────────────────────────────────
  // Old: { year, aoty, soty } → new: { year, picks: { release, song }, finalizedAt }
  function migrateAward(a) {
    if (!a || typeof a !== 'object') return null;
    if (a.picks && typeof a.picks === 'object') return { year: +a.year, picks: a.picks, finalizedAt: a.finalizedAt || null };
    const picks = {};
    if (a.aoty) picks.release = { id: a.aoty, note: '' };
    if (a.soty) picks.song = { id: a.soty, note: '' };
    return { year: +a.year, picks, finalizedAt: null };
  }
  function migrateAwards(list) { return (list || []).map(migrateAward).filter(a => a && a.year); }

  // Snapshot of the pick's name, so a pick deleted from the library still reads.
  function makePick(key, id, note, libOrIdx) {
    const d = describe(CAT[key].kind, id, I(libOrIdx));
    return { id, note: String(note || '').slice(0, 140), label: d ? { title: d.title, sub: d.sub } : null };
  }

  return { CATS, CAT, RULE, relYear, festYear, index, describe, candidates, eligible, whyIneligible, suggestion, ratings, years, migrateAward, migrateAwards, makePick, band };
});
