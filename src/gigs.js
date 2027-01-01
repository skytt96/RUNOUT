/* RUNOUT — Live: the timeline of gigs and festivals, the gig page, the gig form
   and the quick add for gigs you've already been to. Festival planning stays in
   festival.js; the review form is shared (see reviewBody there). Loaded before
   the app files: no page globals at load time. */

const LV = window.LiveCore;
const _lv = { kind: 'all', form: null, results: null, quick: null, tok: 0 };

const gigList = () => db.gigs || (db.gigs = []);
const getGig = id => gigList().find(g => g.id === id);
const gigOfAct = actId => gigList().find(g => g.acts.some(a => a.id === actId));
const gigActById = id => gigOfAct(id)?.acts.find(a => a.id === id) || null;
const gigPlace = g => [g.venue, g.city].filter(Boolean).join(', ');
const gigDate = (d, year) => LV.isIso(d) ? FC.dayLabel(d) + (year ? ' ' + d.slice(0, 4) : '') : 'Date TBA';

function goGig(id) {
  state.gigId = id; state.festivalId = null; state.artistId = null; state.albumId = null; state.memberId = null; state.tab = 'festivals';
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.tab === 'festivals'));
  render(); window.scrollTo(0, 0);
}
function rerenderGig() { const y = window.scrollY; renderGigView(); window.scrollTo(0, y); }

// ─── Live page ───────────────────────────────────────────────────────────────
function renderLiveView() {
  const root = document.getElementById('view-root'), today = todayIso(), T = LV.timeline(db, today, _lv.kind);
  const nG = gigList().length, nF = (db.festivals || []).length;
  const seg = (k, l, n) => `<button class="seg-btn ${_lv.kind === k ? 'on' : ''}" onclick="_lv.kind='${k}';renderLiveView()">${l} <span class="seg-n">${n}</span></button>`;
  let h = `<div class="page-header"><div class="page-title">Live</div><div class="page-actions">
      <button class="btn btn-sm btn-ghost" onclick="gigQuick()"><i class="ti ti-history"></i> Add past gigs</button>
      <button class="btn btn-sm" onclick="openFestivalModal()"><i class="ti ti-tent"></i> Festival</button>
      <button class="btn btn-sm btn-accent" onclick="gigForm()"><i class="ti ti-plus"></i> Gig</button></div></div>`;
  if (!nG && !nF) return root.innerHTML = h + `<div class="empty-state"><i class="ti ti-ticket"></i><p>Every gig and festival you go to, in one place.<br><span style="font-size:12px;">Add one you're looking forward to, or fill in the ones you've already been to.</span></p></div>`;
  h += `<div class="seg" style="margin-bottom:22px;">${seg('all', 'All', nG + nF)}${seg('gigs', 'Gigs', nG)}${seg('festivals', 'Festivals', nF)}</div>`;
  const sec = (t, body) => `<section class="lv-sec"><div class="section-label">${t}</div>${body}</section>`;
  if (T.up.length) h += sec(`Coming up · ${T.up.length}`, `<div class="lv-cards">${T.up.map(it => lvCard(it, today)).join('')}</div>`);
  if (T.todo.length) h += sec(`How was it? · ${T.todo.length}`, `<div class="lv-list">${T.todo.map(lvTodoRow).join('')}</div>`);
  for (const Y of T.years) {
    const n = [Y.gigs && `${Y.gigs} gig${Y.gigs === 1 ? '' : 's'}`, Y.festivals && `${Y.festivals} festival${Y.festivals === 1 ? '' : 's'}`].filter(Boolean).join(', ');
    h += sec(`${Y.year}${n ? ' · ' + n : ''}`, `<div class="lv-list">${Y.items.map(lvRow).join('')}</div>`);
  }
  if (!T.up.length && !T.todo.length && !T.years.length) h += `<div class="empty-state"><p>No ${_lv.kind} yet.</p></div>`;
  root.innerHTML = h;
}
const lvGo = it => it.kind === 'gig' ? `goGig('${it.id}')` : `goFestival('${it.id}')`;
const lvImg = it => it.kind === 'gig' ? actImage(LV.heads(it.gig)[0]) : '';
function lvCard(it, today) {
  const g = it.gig, img = lvImg(it), sup = g ? LV.supports(g) : [];
  const sub = g ? [gigPlace(g), sup.length ? 'with ' + sup.map(a => a.name).join(', ') : ''].filter(Boolean).join(' · ') : `${it.acts} act${it.acts === 1 ? '' : 's'} · ${it.planned} planned`;
  const date = g ? gigDate(it.date, true) + (g.doors ? ' · ' + g.doors : '') : festDateRange(it.fest);
  return `<div class="lv-card ${it.kind}" onclick="${lvGo(it)}"><div class="lv-pic">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i class="ti ti-${g ? 'ticket' : 'tent'}"></i></div>
    <div class="lv-card-main"><div class="lv-when">${it.state === 'on' ? 'Happening now' : esc(LV.when(it.date, today))}${g?.status === 'interested' ? '<span class="lv-tag">Interested</span>' : ''}</div>
      <div class="lv-name">${esc(it.name)}</div><div class="lineup-meta">${esc(date)}</div>${sub ? `<div class="lineup-meta">${esc(sub)}</div>` : ''}</div></div>`;
}
function lvTodoRow(it) {
  const g = it.gig, img = lvImg(it);
  return `<div class="lv-row" onclick="${lvGo(it)}"><div class="lineup-img">${img ? `<img src="${esc(img)}" alt="" onerror="this.remove()">` : ''}<i class="ti ti-ticket"></i></div>
    <div class="lineup-main"><div class="lineup-name">${esc(it.name)}</div><div class="lineup-meta">${esc([gigDate(it.date, true), gigPlace(g)].filter(Boolean).join(' · '))}</div></div>
    <div class="lv-ask" onclick="event.stopPropagation()">${it.state === 'open' ? `<button class="btn btn-sm btn-ghost" onclick="gigAnswer('${g.id}','missed')">Didn't go</button><button class="btn btn-sm btn-accent" onclick="gigAnswer('${g.id}','went',true)">I went</button>`
      : `<button class="btn btn-sm btn-ghost" onclick="gigNoScore('${g.id}')">No score</button><button class="btn btn-sm btn-accent" onclick="goGig('${g.id}')"><i class="ti ti-star"></i> Rate</button>`}</div></div>`;
}
function lvRow(it) {
  const g = it.gig, off = it.state !== 'went', d = LV.isIso(it.date) ? FC.dayLabel(it.date).split(' ') : null;
  const sup = g ? LV.supports(g) : [];
  const sub = g ? [gigPlace(g), sup.length ? 'with ' + sup.map(a => a.name).join(', ') : ''] : [festDateRange(it.fest), `${it.seen} set${it.seen === 1 ? '' : 's'} seen`];
  return `<div class="lv-row${off ? ' off' : ''}" onclick="${lvGo(it)}"><div class="lv-date">${d ? `<b>${d[1]}</b><span>${d[2]}</span>` : '<span>TBA</span>'}</div>
    <div class="lineup-main"><div class="lineup-name">${esc(it.name)}${g ? '' : ' <span class="lv-tag">Festival</span>'}${off ? ` <span class="lv-tag">${it.state === 'cancelled' ? 'Cancelled' : 'Didn\'t go'}</span>` : ''}</div><div class="lineup-meta">${esc(sub.filter(Boolean).join(' · '))}</div></div>
    ${off ? '' : `<span class="rc-sc">${it.score == null ? '<span class="rc-noscore">no score</span>' : `${meterHTML(it.score)}<span class="top-score">${fmtScore(it.score)}</span>`}</span>`}</div>`;
}
async function gigAnswer(id, st, open) {
  const g = getGig(id); if (!g) return;
  g.status = st;
  if (st === 'went') for (const a of LV.heads(g)) { const r = ensureReview(a.id); if (!r.status) { r.status = 'attended'; r.reviewedAt = new Date().toISOString(); } }
  await saveDb();
  if (open) goGig(id); else render();
}
async function gigNoScore(id) { const g = getGig(id); if (!g) return; g.noScore = true; await saveDb(); render(); }

// ─── Gig page ────────────────────────────────────────────────────────────────
function renderGigView() {
  const root = document.getElementById('view-root'), g = getGig(state.gigId), today = todayIso();
  if (!g) { state.gigId = null; return renderLiveView(); }
  const R = LV.reviewMap(db), st = LV.gigState(g, R, today), score = LV.gigScore(g, R), before = st === 'upcoming';
  const opt = (k, l) => `<button class="seg-btn ${(g.status || 'going') === k ? 'on' : ''}" onclick="gigStatus('${k}')">${l}</button>`;
  const status = before ? opt('interested', 'Interested') + opt('going', 'Going') + opt('cancelled', 'Cancelled') : opt('went', 'I went') + opt('missed', 'Didn\'t go') + opt('cancelled', 'Cancelled');
  let h = `<div class="page-header"><div>
      <div class="fest-eyebrow">${esc(gigDate(g.date, true))}${LV.isIso(g.date) ? ' · ' + esc(LV.when(g.date, today)) : ''}</div>
      <div class="page-title">${esc(LV.gigName(g))}</div>
      <div class="lv-place">${esc([gigPlace(g), g.doors ? 'doors ' + g.doors : ''].filter(Boolean).join(' · ') || 'No venue yet')}</div></div>
    <div class="page-actions"><div class="seg">${status}</div>
      ${before && LV.isIso(g.date) ? `<button class="btn btn-sm btn-ghost" onclick="gigIcs('${g.id}')"><i class="ti ti-calendar-plus"></i> Calendar</button>` : ''}
      <button class="btn btn-sm btn-ghost" onclick="gigForm('${g.id}')"><i class="ti ti-edit"></i> Edit</button></div></div>`;
  if (g.notes) h += `<div class="artist-note-block">${esc(g.notes)}</div>`;
  if (st === 'went') {
    h += `<div class="section-label">Review <b id="gig-score" class="cb-num">${score != null ? fmtScore(score) : ''}</b></div><div class="rv-list">${g.acts.map(a => gigReviewCard(g, a)).join('')}</div>`;
  } else if (st === 'open') {
    h += `<div class="lv-open"><b>Did you go?</b><button class="btn btn-sm btn-ghost" onclick="gigAnswer('${g.id}','missed')">Didn't go</button><button class="btn btn-sm btn-accent" onclick="gigAnswer('${g.id}','went')">I went</button></div>`;
  }
  if (before) h += g.acts.map(gigPrep).join('');
  root.innerHTML = h;
}
const gigSupportTag = (g, a) => LV.supports(g).includes(a) ? ' <span class="lv-tag">Support</span>' : '';
function gigReviewCard(g, a) {
  const r = reviewFor(a.id) || {}, art = actArtist(a), img = actImage(a);
  return `<div class="rv-card ${r.status ? 'rv-' + r.status : ''}"><div class="rv-head">
      <div class="lineup-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i class="ti ti-microphone-2"></i></div>
      <div class="lineup-main"><div class="lineup-name">${art ? `<a class="lv-link" onclick="goArtist('${art.id}')">${esc(a.name)}</a>` : esc(a.name)}${gigSupportTag(g, a)}</div></div>
      <div class="seg">${[['attended', 'Saw it'], ['partial', 'Part of it'], ['missed', 'Missed it']].map(([k, l]) => `<button class="seg-btn ${r.status === k ? 'on' : ''}" onclick="setReviewStatus('${a.id}','${k}')">${l}</button>`).join('')}</div>
    </div>${reviewBody(a.id, a, r)}</div>`;
}
// Before a gig: the songs you rate highest, and what you haven't rated yet
function gigPrep(a) {
  const art = actArtist(a), g = gigOfAct(a.id), img = actImage(a);
  const head = `<div class="lv-prep-hd"><div class="lineup-img">${img ? `<img src="${esc(img)}" alt="" onerror="this.remove()">` : ''}<i class="ti ti-microphone-2"></i></div><div class="lineup-main"><div class="lineup-name">${art ? `<a class="lv-link" onclick="goArtist('${art.id}')">${esc(a.name)}</a>` : esc(a.name)}${gigSupportTag(g, a)}</div>${art && artistAvg(art.id) != null ? `<div class="lineup-meta">${fmtScore(artistAvg(art.id))} average</div>` : ''}</div>`;
  if (!art) return `<div class="lv-prep">${head}<button class="btn btn-sm" onclick="gigAddArtist('${a.id}')"><i class="ti ti-plus"></i> Add to library</button></div></div>`;
  const albums = db.albums.filter(x => x.artistId === art.id), ids = new Set(albums.map(x => x.id)), seen = new Set();
  const top = db.tracks.filter(t => ids.has(t.albumId) && t.score != null).sort((x, y) => parseFloat(y.score) - parseFloat(x.score)).filter(t => { const k = FC.normName(t.title); return !seen.has(k) && seen.add(k); }).slice(0, 6);
  const todo = mainReleases(albums).filter(x => x.score == null && trackAvg(x.id) == null).sort((x, y) => String(y.releaseDate || y.year).localeCompare(String(x.releaseDate || x.year)));
  const by = new Map(albums.map(x => [x.id, x]));
  return `<div class="lv-prep">${head}</div><div class="rc-cols">
      <div><div class="rc-sub">Songs to look forward to</div>${top.length ? `<div class="top-list">${top.map((t, i) => `<div class="top-row"><span class="top-rank">${i + 1}</span><div class="top-info"><div class="top-title">${esc(t.title)}</div><div class="top-sub">${esc(by.get(t.albumId)?.title || '')}</div></div><span class="top-score">${fmtScore(t.score)}</span></div>`).join('')}</div>` : '<div class="rc-dim rc-empty">You haven\'t rated any of their songs yet</div>'}</div>
      <div><div class="rc-sub">Not rated yet${todo.length ? ` · ${todo.length}` : ''}</div>${todo.length ? `<div class="top-list">${todo.slice(0, 6).map(x => `<div class="top-row rc-click" onclick="goArtist('${art.id}');goAlbum('${x.id}')">${rcCover(x.cover)}<div class="top-info"><div class="top-title">${esc(x.title)}</div><div class="top-sub">${esc(x.type)} · ${esc(x.year)}</div></div><i class="ti ti-chevron-right rc-dim"></i></div>`).join('')}</div>` : '<div class="rc-dim rc-empty">You\'ve rated everything in your library</div>'}</div>
    </div></div>`;
}
function gigAddArtist(actId) {
  const a = gigActById(actId); if (!a) return;
  openModal('artist');
  const n = document.getElementById('f-name'); if (n) { n.value = a.name; artistSearchAsYouType(true); }
}
async function gigStatus(k) {
  const g = getGig(state.gigId); if (!g) return;
  if (k === 'went') return gigAnswer(g.id, 'went');
  g.status = k; await saveDb(); rerenderGig();
}
async function gigIcs(id) {
  const g = getGig(id), s = FC.hm(g.doors) ?? 19 * 60;
  const ics = FC.buildIcs(LV.gigName(g), [{ uid: `${g.id}@runout-gig`, day: g.date, s, e: s + 240, title: LV.gigName(g), location: gigPlace(g), desc: LV.supports(g).length ? 'With ' + LV.supports(g).map(a => a.name).join(', ') : '', alarmMin: 180 }]);
  const r = await window.api.saveText(ics, `${LV.gigName(g).replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'gig'}.ics`, 'Calendar', 'ics');
  if (r.ok) toast('Saved. Open the file to add it to your calendar');
}

// ─── Gig form ────────────────────────────────────────────────────────────────
function gigForm(id, actOf) {
  const g = id && getGig(id);
  _lv.form = g ? JSON.parse(JSON.stringify(g)) : { id: null, date: '', doors: '', venue: '', city: '', status: 'going', acts: [], notes: '' };
  if (actOf) _lv.form.acts.push(gigNewAct({ name: actOf.name, artistId: actOf.id, spotifyId: actOf.spotifyId || null }));
  _lv.orig = JSON.stringify(_lv.form); _lv.results = null; gigRenderForm();
  setTimeout(() => document.getElementById('gf-q')?.focus(), 30);
}
const gigNewAct = x => ({ id: uid(), name: '', role: 'head', artistId: null, spotifyId: null, image: '', ...x });
const gigPlaces = k => [...new Set(gigList().map(g => g[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function gigRenderForm() {
  const F = _lv.form, q = document.getElementById('gf-q')?.value || '';
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal gf">
    <div class="modal-title">${F.id ? 'Edit gig' : 'New gig'}</div>
    <div class="form-row"><label class="form-label">Who's playing</label>
      ${F.acts.map((a, i) => { const img = actImage(a); return `<div class="gf-act"><div class="sr-thumb round">${img ? `<img src="${esc(img)}" alt="">` : '<i class="ti ti-user"></i>'}</div><span>${esc(a.name)}</span>
        <div class="seg"><button class="seg-btn ${a.role !== 'support' ? 'on' : ''}" onclick="_lv.form.acts[${i}].role='head';gigRenderForm()">Headliner</button><button class="seg-btn ${a.role === 'support' ? 'on' : ''}" onclick="_lv.form.acts[${i}].role='support';gigRenderForm()">Support</button></div>
        <button class="icon-btn" title="Remove" onclick="gigDropAct(${i})"><i class="ti ti-x"></i></button></div>`; }).join('')}
      <input type="search" id="gf-q" value="${esc(q)}" placeholder="${F.acts.length ? 'Add another act' : 'Search your library or ' + catName()}" oninput="gigFormSearch()" onkeydown="if(event.key==='Enter'){event.preventDefault();gigEnter()}"><div id="gf-res">${gigResultsHtml(q)}</div></div>
    <div class="fm-grid2"><div class="form-row"><label class="form-label">Date</label><input type="date" class="cb-date" style="width:100%" value="${esc(F.date)}" onchange="_lv.form.date=this.value"><div class="form-hint">Leave empty if it isn't announced</div></div>
      <div class="form-row"><label class="form-label">Doors</label><input type="text" value="${esc(F.doors)}" placeholder="19:00" oninput="_lv.form.doors=this.value"></div></div>
    <div class="fm-grid2"><div class="form-row"><label class="form-label">Venue</label><input type="text" id="gf-venue" list="gf-venues" value="${esc(F.venue)}" oninput="gigVenue(this.value)"><datalist id="gf-venues">${gigPlaces('venue').map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>
      <div class="form-row"><label class="form-label">City</label><input type="text" id="gf-city" list="gf-cities" value="${esc(F.city)}" oninput="_lv.form.city=this.value"><datalist id="gf-cities">${gigPlaces('city').map(v => `<option value="${esc(v)}">`).join('')}</datalist></div></div>
    <div class="form-row"><label class="form-label">Notes</label><input type="text" value="${esc(F.notes)}" placeholder="Seat, who you're going with…" oninput="_lv.form.notes=this.value"></div>
    ${F.id ? '' : `<div class="form-row"><div class="seg"><button class="seg-btn ${F.status === 'going' ? 'on' : ''}" onclick="_lv.form.status='going';gigRenderForm()">Going</button><button class="seg-btn ${F.status === 'interested' ? 'on' : ''}" onclick="_lv.form.status='interested';gigRenderForm()">Interested</button></div></div>`}
    <div class="form-actions">${F.id ? `<button class="btn btn-ghost" style="margin-right:auto" onclick="gigDelete('${F.id}')"><i class="ti ti-trash"></i> Delete</button>` : ''}<button class="btn" onclick="gigFormClose()">Cancel</button><button class="btn btn-accent" onclick="gigSave()">Save</button></div>
  </div></div>`;
}
// The venue you've been to before fills in its city
function gigVenue(v) {
  _lv.form.venue = v; const known = gigList().find(g => g.venue && g.venue.toLowerCase() === v.trim().toLowerCase() && g.city), c = document.getElementById('gf-city');
  if (known && c && !c.value) c.value = _lv.form.city = known.city;
}
const gigLibHits = q => q.trim() ? db.artists.filter(a => a.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 4) : [];
function gigResultsHtml(q) {
  if (!q.trim()) return '';
  const lib = gigLibHits(q), cat = (_lv.results?.q === q.trim() ? _lv.results.list : []).filter(x => !lib.some(a => a.spotifyId === x.spotifyId || FC.normName(a.name) === FC.normName(x.name))).slice(0, 4);
  const row = (img, name, meta, fn) => `<div class="spotify-result" onclick="${fn}"><div class="sr-thumb round">${img ? `<img src="${esc(img)}" alt="">` : '<i class="ti ti-user"></i>'}</div><div class="sr-info"><div class="sr-title">${esc(name)}</div><div class="sr-meta">${meta}</div></div><i class="ti ti-plus sr-add"></i></div>`;
  return `<div class="spotify-results">${lib.map(a => row(a.image, a.name, 'In your library', `gigPickLib('${a.id}')`)).join('')}${cat.map((x, i) => row(x.imageMd || x.image, x.name, catName(), `gigPickCat('${x.spotifyId}')`)).join('')}${row('', q.trim(), 'Add as a plain name', 'gigPickPlain()')}</div>`;
}
function gigFormSearch() {
  const q = document.getElementById('gf-q').value, tok = ++_lv.tok; document.getElementById('gf-res').innerHTML = gigResultsHtml(q);
  if (q.trim().length < 2) return;
  setTimeout(async () => {
    if (tok !== _lv.tok) return;
    const r = await window.api.spotifySearchArtist(q.trim()).catch(() => null), el = document.getElementById('gf-res');
    if (tok !== _lv.tok || !el) return;
    _lv.results = { q: q.trim(), list: r?.ok ? r.data : [] }; el.innerHTML = gigResultsHtml(q);
  }, 400);
}
function gigAddAct(x) {
  const F = _lv.form, q = document.getElementById('gf-q'); _lv.tok++;
  F.acts.push(gigNewAct({ ...x, role: F.acts.length ? 'support' : 'head' }));
  if (q) q.value = ''; gigRenderForm(); document.getElementById('gf-q')?.focus();
}
const gigPickLib = id => { const a = getArtist(id); gigAddAct({ name: a.name, artistId: a.id, spotifyId: a.spotifyId || null }); };
const gigPickCat = sid => { const x = _lv.results.list.find(r => r.spotifyId === sid); if (x) gigAddAct({ name: x.name, spotifyId: x.spotifyId, image: x.imageMd || x.image || '' }); };
const gigPickPlain = () => { const v = document.getElementById('gf-q').value.trim(); if (v) gigAddAct({ name: v }); };
function gigEnter() { const v = document.getElementById('gf-q').value.trim(); if (!v) return; const a = db.artists.find(x => FC.normName(x.name) === FC.normName(v)); a ? gigPickLib(a.id) : gigPickPlain(); }
function gigDropAct(i) {
  const a = _lv.form.acts[i], r = reviewFor(a.id);
  if (r && (r.score != null || r.review || (r.setlist || []).length) && !confirm(`${a.name} has a review. Remove the act and its review?`)) return;
  _lv.form.acts.splice(i, 1); gigRenderForm();
}
function gigFormClose() { if (JSON.stringify(_lv.form) !== _lv.orig && !confirm('Discard your changes to this gig?')) return; _lv.form = null; closeModal(); }
async function gigSave() {
  const F = _lv.form, typed = document.getElementById('gf-q')?.value.trim();
  if (typed && !F.acts.length) F.acts.push(gigNewAct({ name: typed, artistId: db.artists.find(x => FC.normName(x.name) === FC.normName(typed))?.id || null }));
  if (!F.acts.length) return toast('Add who\'s playing');
  if (F.doors.trim()) { const t = FC.normTime(F.doors); if (!t) return toast('Doors should be a time, like 19:00'); F.doors = t; }
  F.venue = F.venue.trim(); F.city = F.city.trim();
  let g = F.id && getGig(F.id);
  if (g) {
    const keep = new Set(F.acts.map(a => a.id)), gone = new Set(g.acts.filter(a => !keep.has(a.id)).map(a => a.id));
    db.setReviews = db.setReviews.filter(r => !gone.has(r.slotId)); Object.assign(g, F);
    if (LV.isIso(g.date) && g.date >= todayIso() && ['went', 'missed'].includes(g.status)) g.status = 'going';   // moved to a new date
  } else { g = { ...F, id: uid(), createdAt: new Date().toISOString() }; gigList().push(g); }
  _lv.form = null; await saveDb(); closeModal(); goGig(g.id);
}
async function gigDelete(id) {
  const g = getGig(id), ids = new Set(g.acts.map(a => a.id)), n = db.setReviews.filter(r => ids.has(r.slotId)).length;
  if (!confirm(`Delete ${LV.gigName(g)}${n ? ' and its review' + (n > 1 ? 's' : '') : ''}? Your library artists are not touched.`)) return;
  db.gigs = gigList().filter(x => x.id !== id); db.setReviews = db.setReviews.filter(r => !ids.has(r.slotId));
  _lv.form = null; await saveDb(); closeModal(); state.gigId = null; switchTab('festivals');
}

// ─── Quick add: gigs you've already been to ──────────────────────────────────
function gigQuick() { _lv.quick = Array.from({ length: 5 }, () => ({})); gigRenderQuick(); setTimeout(() => document.querySelector('.gq-row input')?.focus(), 30); }
function gigRenderQuick() {
  const Q = _lv.quick, cell = (i, k, extra) => `<input ${extra} value="${esc(Q[i][k] || '')}" oninput="gigQuickSet(${i},'${k}',this.value)">`;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal modal-wide gq">
    <div class="modal-title">Gigs you've been to</div>
    <div class="rc-dim cb-add-note">One line per gig. Only the artist and date are needed; setlists and notes can come later.</div>
    <div class="gq-row gq-hd"><span>Artist</span><span>Date</span><span>Venue</span><span>City</span><span>Score</span></div>
    <div id="gq-rows">${Q.map((r, i) => `<div class="gq-row">${cell(i, 'artist', 'type="text" list="gq-artists"')}${cell(i, 'date', `type="date" class="cb-date" max="${todayIso()}"`)}${cell(i, 'venue', 'type="text" list="gq-venues"')}${cell(i, 'city', `type="text" list="gq-cities" data-city="${i}"`)}${cell(i, 'score', 'type="text" inputmode="decimal" placeholder="—"')}<div class="gq-err" id="gq-err-${i}"></div></div>`).join('')}</div>
    <datalist id="gq-artists">${db.artists.map(a => `<option value="${esc(a.name)}">`).join('')}</datalist><datalist id="gq-venues">${gigPlaces('venue').map(v => `<option value="${esc(v)}">`).join('')}</datalist><datalist id="gq-cities">${gigPlaces('city').map(v => `<option value="${esc(v)}">`).join('')}</datalist>
    <div class="form-actions"><button class="btn btn-ghost" style="margin-right:auto" onclick="_lv.quick.push({},{},{});gigRenderQuick()"><i class="ti ti-plus"></i> More lines</button><button class="btn" onclick="gigQuickClose()">Cancel</button><button class="btn btn-accent" onclick="gigQuickSave()">Add gigs</button></div></div></div>`;
}
function gigQuickSet(i, k, v) {
  _lv.quick[i][k] = v; const e = document.getElementById('gq-err-' + i); if (e) e.textContent = '';
  if (k !== 'venue') return;
  const known = [...gigList(), ..._lv.quick.filter((_, j) => j !== i)].find(g => g.venue && g.city && g.venue.toLowerCase() === v.trim().toLowerCase()), c = document.querySelector(`[data-city="${i}"]`);
  if (known && c && !c.value) c.value = _lv.quick[i].city = known.city;
}
function gigQuickClose() { if (_lv.quick.some(r => Object.values(r).some(Boolean)) && !confirm('Discard these gigs?')) return; _lv.quick = null; closeModal(); }
async function gigQuickSave() {
  const out = _lv.quick.map(r => LV.quickGig(r, todayIso(), uid)); let bad = false;
  out.forEach((o, i) => { const e = document.getElementById('gq-err-' + i); if (e) e.textContent = o?.error || ''; if (o?.error) bad = true; });
  if (bad) return;
  const add = out.filter(Boolean); if (!add.length) return toast('Fill in at least one line');
  for (const { gig, review } of add) {
    const a = gig.acts[0], lib = db.artists.find(x => FC.normName(x.name) === FC.normName(a.name));
    if (lib) { a.artistId = lib.id; a.spotifyId = lib.spotifyId || null; a.name = lib.name; }
    gigList().push(gig); db.setReviews.push(review);
  }
  _lv.quick = null; await saveDb(); closeModal(); render(); toast(`Added ${add.length} gig${add.length === 1 ? '' : 's'}`);
}

// ─── Artist page ─────────────────────────────────────────────────────────────
const gigsWith = artistId => gigList().filter(g => g.acts.some(a => actArtist(a)?.id === artistId));
const gigsUpcomingFor = artistId => gigsWith(artistId).filter(g => LV.gigState(g, null, todayIso()) === 'upcoming' && g.status !== 'cancelled').sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));

// Esc in a form with typed text asks before throwing it away
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const close = document.querySelector('.gf') ? gigFormClose : document.querySelector('.gq') ? gigQuickClose : document.querySelector('.cb-edit') ? () => cbEditClose(true) : null;
  if (close) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
}, true);
