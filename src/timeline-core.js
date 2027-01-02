/* RUNOUT — timeline core. Pure functions: everything in the library that has a date, in
   one stream, newest first. window.TimelineCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TimelineCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => { const n = v == null || v === '' ? NaN : parseFloat(v); return isNaN(n) ? null : n; };
  const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  // The local day of a saved moment; a plain day stays itself
  function dayOf(at) {
    if (!at) return ''; if (isDay(at)) return at;
    const d = new Date(at); if (isNaN(d)) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Every score something ever had → [{ date, score, was }]. Without a date it isn't listed
  function scoreEvents(x) {
    const all = (x.scoreLog || []).map(e => ({ score: num(e.score), at: e.at, until: e.until }));
    if (num(x.score) != null) all.push({ score: num(x.score), at: x.ratedAt || null });
    return all.map((e, i) => ({ date: e.at || all[i - 1]?.until || '', score: e.score, was: i ? all[i - 1].score : null })).filter(e => isDay(e.date));
  }

  const TYPES = ['ratings', 'live', 'releases', 'etchings', 'duels'];
  const ORDER = { live: 0, recap: 1, back: 2, release: 3, rate: 4, etch: 5, duels: 6 };

  // c: { today, songs (each song once), isAlt(albumId), only: artistId or null, off: Set of TYPES }
  // → { days: [{ date, items }], months: [{ key, days, rated, avg, best, weight }], undated: { songs, releases } }
  function build(lib, c) {
    const off = c.off || new Set(), only = c.only || null, days = new Map(), today = c.today;
    const albums = new Map((lib.albums || []).map(a => [a.id, a])), artists = new Map((lib.artists || []).map(a => [a.id, a]));
    const mine = artistId => !only || artistId === only;
    const add = (date, item) => { if (!isDay(date) || date > today) return; if (!days.has(date)) days.set(date, []); days.get(date).push(item); };
    const undated = { songs: 0, releases: 0 };

    if (!off.has('ratings')) {
      const cards = new Map();
      const card = (date, al) => { const k = date + al.id; if (!cards.has(k)) { const it = { type: 'rate', albumId: al.id, artistId: al.artistId, release: null, songs: [] }; cards.set(k, it); add(date, it); } return cards.get(k); };
      for (const al of albums.values()) {
        if (!mine(al.artistId)) continue;
        for (const e of scoreEvents(al)) card(e.date, al).release = { score: e.score, was: e.was };
        if (num(al.score) != null && !al.ratedAt && !al.scoreLog) undated.releases++;
      }
      for (const t of c.songs) {
        const al = albums.get(t.albumId); if (!al || !mine(al.artistId)) continue;
        for (const e of scoreEvents(t)) card(e.date, al).songs.push({ id: t.id, title: t.title, num: t.num || 0, standout: !!t.standout, score: e.score, was: e.was });
        if (num(t.score) != null && !t.ratedAt && !t.scoreLog) undated.songs++;
      }
      for (const it of cards.values()) it.songs.sort((a, b) => a.num - b.num);
      if (!only) for (const a of lib.awards || []) if (a.finalizedAt) add(dayOf(a.finalizedAt), { type: 'recap', year: a.year, award: a });
    }

    if (!off.has('live')) {
      const R = new Map((lib.setReviews || []).map(r => [r.slotId, r])), seen = r => r && r.status === 'attended';
      const scores = l => { const v = l.map(r => num(r.score)).filter(n => n != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
      for (const g of lib.gigs || []) {
        if (g.status !== 'went' || only && !(g.acts || []).some(a => a.artistId === only)) continue;
        const heads = (g.acts || []).filter(a => a.role !== 'support'), revs = (g.acts || []).map(a => R.get(a.id)).filter(seen);
        add(g.date, { type: 'live', kind: 'gig', id: g.id, title: heads.map(a => a.name).join(' + ') || 'Gig', place: [g.venue, g.city].filter(Boolean).join(', '), artistId: heads.find(a => a.artistId)?.artistId || null,
          image: heads.find(a => a.image)?.image || '', score: scores(heads.map(a => R.get(a.id)).filter(seen)), text: revs.map(r => r.moments || r.review).find(Boolean) || '', songs: revs.reduce((n, r) => n + (r.setlist || []).length, 0) });
      }
      const acts = new Map((lib.festivalActs || []).map(a => [a.id, a]));
      for (const f of lib.festivals || []) {
        if (!f.endDate || f.endDate >= today) continue;
        const sets = (lib.festivalSlots || []).filter(s => s.festivalId === f.id && seen(R.get(s.id))).map(s => ({ act: acts.get(s.actId), r: R.get(s.id) })).filter(x => x.act && (!only || x.act.artistId === only));
        if (only && !sets.length) continue;
        add(f.startDate, { type: 'live', kind: 'festival', id: f.id, title: f.name, endDate: f.endDate, artistId: null, image: '', score: scores(sets.map(x => x.r)), text: '', songs: 0,
          sets: sets.map(x => ({ name: x.act.name, image: x.act.image || '', score: num(x.r.score) })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) });
      }
    }

    if (!off.has('etchings')) for (const al of albums.values()) for (const e of mine(al.artistId) && al.etchings || []) {
      add(e.at, { type: 'etch', albumId: al.id, artistId: al.artistId, eid: e.id });
      if (e.seenAt) add(e.seenAt, { type: 'back', albumId: al.id, artistId: al.artistId, eid: e.id, at: e.at, text: e.text });   // already shown: no secret any more
    }

    if (!off.has('duels')) {
      const pools = [...(lib.duelPools || []).map(p => [p.artistId, p]), ...(only || !lib.biasDuel ? [] : [['bias', lib.biasDuel.pool]])];
      for (const [key, pool] of pools) {
        if (key !== 'bias' && (!mine(key) || !artists.has(key))) continue;
        const per = new Map(); (pool?.history || []).forEach((h, i) => { const d = dayOf(h.at); per.set(d, { n: (per.get(d)?.n || 0) + 1, upTo: i + 1 }); });
        for (const [d, x] of per) add(d, { type: 'duels', key, ...x });
      }
    }

    // What your favourites released, but not from before your own first entry
    if (!off.has('releases')) {
      const first = [...days.keys()].sort()[0];
      if (first) for (const al of albums.values()) {
        const ar = artists.get(al.artistId);
        if (ar?.favorite != null && mine(ar.id) && !c.isAlt(al.id) && isDay(al.releaseDate) && al.releaseDate >= first) add(al.releaseDate, { type: 'release', albumId: al.id, artistId: ar.id });
      }
    }

    const list = [...days].map(([date, items]) => ({ date, items: items.sort((a, b) => ORDER[a.type] - ORDER[b.type] || (b.songs?.length || 0) - (a.songs?.length || 0)) })).sort((a, b) => b.date.localeCompare(a.date));
    const months = [];
    for (const d of list) {
      const key = d.date.slice(0, 7); let M = months[months.length - 1];
      if (!M || M.key !== key) months.push(M = { key, days: [], scores: [], best: null, weight: 0 });
      M.days.push(d);
      for (const it of d.items) {
        M.weight += it.type === 'rate' ? Math.max(1, it.songs.length) : it.type === 'live' ? 5 : 1;
        if (it.type === 'rate') for (const s of it.songs) { M.scores.push(s.score); if (!M.best || s.score > M.best.score) M.best = { ...s, albumId: it.albumId }; }
      }
    }
    for (const M of months) { M.rated = M.scores.length; M.avg = M.rated ? M.scores.reduce((a, b) => a + b, 0) / M.rated : null; delete M.scores; }
    return { days: list, months, undated };
  }

  // Favourite artists first, in their own order. favorite is the place in that order, from 0
  const isFav = a => a && a.favorite != null;
  const favourites = artists => artists.filter(isFav).sort((a, b) => a.favorite - b.favorite || a.name.localeCompare(b.name));
  function setFavourites(artists, ids) { for (const a of artists) { const i = ids.indexOf(a.id); if (i < 0) delete a.favorite; else a.favorite = i; } }
  // Put id where `before` is now (null: last)
  function moveFavourite(artists, id, before) {
    const ids = favourites(artists).map(a => a.id).filter(x => x !== id), i = before ? ids.indexOf(before) : -1;
    ids.splice(i < 0 ? ids.length : i, 0, id); setFavourites(artists, ids);
  }
  return { TYPES, dayOf, scoreEvents, build, isFav, favourites, setFavourites, moveFavourite };
});
