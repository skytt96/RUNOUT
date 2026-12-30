/* RUNOUT — live core: gigs next to festivals. Pure; window.LiveCore / require().
   A gig: { id, date, doors, venue, city, status, acts, notes }. Its acts carry
   their own review in db.setReviews (slotId = the act's id), the same records
   festival sets use, so setlists, artist pages and Recap treat both alike. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LiveCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = v => { const f = parseFloat(v); return isNaN(f) ? null : f; };
  const avg = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  const isIso = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const daysTo = (d, today) => Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 864e5);

  const heads = g => { const h = (g.acts || []).filter(a => a.role !== 'support'); return h.length ? h : (g.acts || []).slice(0, 1); };
  const supports = g => { const h = new Set(heads(g)); return (g.acts || []).filter(a => !h.has(a)); };
  const gigName = g => heads(g).map(a => a.name).join(' + ') || 'Unnamed gig';

  // "today", "tomorrow", "in 12 days", "in 3 months", or how long ago
  function when(d, today) {
    if (!isIso(d)) return 'Date to be announced';
    const n = daysTo(d, today), a = Math.abs(n);
    if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday';
    const t = a < 60 ? `${a} days` : a < 700 ? `${Math.round(a / 30.4)} months` : `${Math.round(a / 365.25)} years`;
    return n > 0 ? `In ${t}` : `${t} ago`;
  }

  // Did you see it? The headliner decides; a gig you never confirmed is 'open'.
  function gigState(g, reviews, today) {
    if (g.status === 'cancelled') return 'cancelled';
    if (g.status === 'missed') return 'missed';
    if (g.status === 'went') return 'went';
    return isIso(g.date) && g.date < today ? 'open' : 'upcoming';
  }
  const seen = r => r && (r.status === 'attended' || r.status === 'partial');
  function gigScore(g, reviews) { return avg(heads(g).map(a => reviews.get(a.id)).filter(seen).map(r => num(r.score)).filter(v => v != null)); }

  function reviewMap(lib) { return new Map((lib.setReviews || []).map(r => [r.slotId, r])); }

  // Everything on the Live page: what's coming, what still needs an answer or a
  // score, and what you've been to, by year.
  function timeline(lib, today, kind) {
    const R = reviewMap(lib), up = [], todo = [], past = [];
    if (kind !== 'festivals') for (const g of lib.gigs || []) {
      const st = gigState(g, R, today), it = { kind: 'gig', id: g.id, date: g.date || '', name: gigName(g), gig: g, state: st, score: gigScore(g, R) };
      if (st === 'upcoming') up.push(it);
      else if (st === 'open' || (st === 'went' && it.score == null && !(g.noScore))) todo.push(it);
      else past.push(it);
    }
    if (kind !== 'gigs') for (const f of lib.festivals || []) {
      const end = f.endDate || f.startDate || '', slots = (lib.festivalSlots || []).filter(s => s.festivalId === f.id);
      const revs = slots.map(s => R.get(s.id)).filter(seen), scores = revs.map(r => num(r.score)).filter(v => v != null);
      const it = { kind: 'festival', id: f.id, date: f.startDate || '', name: f.name, fest: f, score: avg(scores), seen: revs.length, acts: (lib.festivalActs || []).filter(a => a.festivalId === f.id).length, planned: slots.filter(s => s.planned && !s.cancelled).length };
      if (!end || end >= today) { it.state = f.startDate && f.startDate <= today && end ? 'on' : 'upcoming'; up.push(it); } else { it.state = 'went'; past.push(it); }
    }
    up.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.name.localeCompare(b.name));
    todo.sort((a, b) => b.date.localeCompare(a.date));
    past.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    const years = [];
    for (const it of past) {
      const y = it.date.slice(0, 4) || 'No date'; let Y = years.find(x => x.year === y);
      if (!Y) years.push(Y = { year: y, items: [] });
      Y.items.push(it);
    }
    for (const Y of years) { const been = Y.items.filter(i => i.state === 'went'); Y.gigs = been.filter(i => i.kind === 'gig').length; Y.festivals = been.filter(i => i.kind === 'festival').length; }
    return { up, todo, years };
  }

  // A row of the quick add. → { gig, review } or { error } or null for an empty row
  function quickGig(row, today, id) {
    const name = String(row.artist || '').trim(), venue = String(row.venue || '').trim(), raw = String(row.score ?? '').trim().replace(',', '.');
    if (!name && !venue && !row.date && !raw) return null;
    if (!name) return { error: 'Who played?' };
    if (!isIso(row.date)) return { error: 'When was it?' };
    if (row.date > today) return { error: 'That date hasn\'t been yet' };
    const score = raw === '' ? null : num(raw);
    if (raw !== '' && (score == null || score < 1 || score > 10)) return { error: 'Scores go from 1 to 10' };
    const act = { id: id(), name, role: 'head', artistId: null, spotifyId: null, image: '' };
    return { gig: { id: id(), date: row.date, doors: '', venue, city: String(row.city || '').trim(), status: 'went', noScore: score == null, acts: [act], notes: '', createdAt: new Date().toISOString() },
      review: { id: id(), slotId: act.id, status: 'attended', score: score == null ? null : Math.round(score * 100) / 100, review: '', moments: '', setlist: [], reviewedAt: new Date().toISOString() } };
  }

  return { isIso, daysTo, heads, supports, gigName, when, gigState, gigScore, reviewMap, timeline, quickGig };
});
