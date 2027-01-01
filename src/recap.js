/* RUNOUT — Year Recap (the "Awards" tab): awards limited to music from the
   year, the year's ratings, unrated releases and Last.fm listening for the
   calendar year. Loaded before the inline script: no page globals at load time. */

const RCP = window.RecapCore;
const _rc = { scope: 'all', dates: {}, year: null, lf: {}, lfFrom: null, lfInfoAsked: false, unratedAll: false, pick: null, keyH: null, progOff: null };

const rcNow = () => new Date().getFullYear();
const rcIdx = () => RCP.index(db);
// Categories you switched off (new categories show up on their own). Older
// settings stored the switched-on list instead; categories added since count as on.
const RC_ADDED_LATER = ['album', ...RCP.catsFor('kpop').map(c => c.key)];
const rcEnabled = scope => rcEnabledAll().filter(c => (c.scope || 'all') === (scope || _rc.scope));
function rcEnabledAll() {
  const off = settings && Array.isArray(settings.recapCategoriesOff) ? settings.recapCategoriesOff : null;
  if (off) return RCP.CATS.filter(c => !off.includes(c.key));
  const on = settings && Array.isArray(settings.recapCategories) ? settings.recapCategories : null;
  return RCP.CATS.filter(c => !on || on.includes(c.key) || RC_ADDED_LATER.includes(c.key));
}
function rcAward(y, create) {
  let a = (db.awards || []).find(x => +x.year === +y);
  if (a && !a.picks) { const m = RCP.migrateAward(a); Object.keys(a).forEach(k => delete a[k]); Object.assign(a, m); }
  if (!a && create) { a = { year: +y, picks: {}, finalizedAt: null }; db.awards.push(a); }
  return a || null;
}
const rcCover = (src, round) => `<span class="rc-cover${round ? ' round' : ''}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : '<i class="ti ti-disc"></i>'}</span>`;
const RC_ROUND = new Set(['artist', 'member']);
const rcScore = s => s == null ? `<span class="rc-noscore">unrated</span>` : `${meterHTML(s)}<span class="top-score">${fmtScore(s)}</span>`;
function rcOpen(d) {
  if (!d) return;
  if (d.albumId) { goArtist(d.artistId); goAlbum(d.albumId); }
  else if (d.artistId) goArtist(d.artistId);
  else if (d.gigId) goGig(d.gigId);
  else if (d.festivalId) { state.tab = 'festivals'; state.festivalId = d.festivalId; render(); }
}

// ─── Last.fm year data ───────────────────────────────────────────────────────
function rcLfFirstYear() {
  if (_rc.lfFrom == null && !_rc.lfInfoAsked && lfReady()) {
    _rc.lfInfoAsked = true;
    window.api.lastfmInfo().then(r => {
      const reg = r.ok && r.data.registered ? new Date(r.data.registered).getFullYear() : null;
      _rc.lfFrom = reg || null;
      if (state.tab === 'awards' && !state.artistId && !state.albumId) renderAwardsView();
    });
  }
  return _rc.lfFrom;
}
function rcLfShown(y) { return lfReady() && y <= rcNow() && (_rc.lfFrom == null || y >= _rc.lfFrom); }
async function rcEnsureYear(y) {
  if (!rcLfShown(y)) return;
  const L = _rc.lf[y] || (_rc.lf[y] = { loading: false, data: null, err: null, page: 0, pages: 0 });
  if (L.loading || (L.data && (L.data.complete || Date.now() - L.data.fetchedAt < 6 * 3600e3))) return;
  L.loading = true; L.err = null;
  if (!_rc.progOff) _rc.progOff = window.api.onLastfmYearProgress(p => {
    const T = _rc.lf[p.year]; if (!T) return; T.page = p.page; T.pages = p.pages;
    const el = document.getElementById('rc-lf-prog'); if (el && +el.dataset.year === p.year) el.textContent = `Loading ${p.year} scrobbles · page ${p.page} of ${p.pages}`;
  });
  const r = await window.api.lastfmYear(y);
  L.loading = false;
  if (r.ok) {
    L.data = r.data;
    L.maps = { artists: LF.counts(r.data.artists, 'artists'), albums: LF.counts(r.data.albums, 'albums'), tracks: LF.counts(r.data.tracks, 'tracks') };
  } else L.err = r.error;
  if (state.tab === 'awards' && !state.artistId && !state.albumId && _rc.year === y) {
    if (_rc.pick) rcPickerList(); else renderAwardsView();
  }
}
function rcPlays(y, d) {
  const M = _rc.lf[y]?.maps; if (!M || !d) return null;
  return LF.trackCount(M.tracks, d.artistName || (d.sub || '').split(' · ')[0], d.title);
}

// ─── Page ────────────────────────────────────────────────────────────────────
function renderAwardsView() {
  const root = document.getElementById('view-root');
  const now = rcNow(), X = rcIdx();
  const lfFrom = rcLfFirstYear();
  const years = RCP.years(X, now, { lastfmFrom: lfReady() ? (lfFrom || null) : null });
  if (_rc.year == null || !years.includes(_rc.year)) _rc.year = RCP.startYear(years, rdToday(), db.awards);
  const y = _rc.year, aw = rcAward(y), fin = !!aw?.finalizedAt;
  const i = years.indexOf(y);
  const dayOf = Math.floor((Date.now() - new Date(y, 0, 1)) / 864e5) + 1, daysIn = (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365;
  const hasKpop = kpopOn() && X.kpop.size > 0, kpop = hasKpop && _rc.scope === 'kpop'; if (!kpop) _rc.scope = 'all';
  const status = fin ? `<span class="rc-status fin"><i class="ti ti-lock"></i> Final · finalised ${esc(new Date(aw.finalizedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}</span>`
    : y === now ? `<span class="rc-status live"><i></i> In progress · day ${dayOf} of ${daysIn}</span>`
    : y > now ? `<span class="rc-status">Not started</span>` : `<span class="rc-status">Open — not finalised</span>`;

  let h = `<div class="page-header rc-head">
    <div><div class="rc-eyebrow">Year recap</div>
      <div class="rc-yearbar">
        <button class="icon-btn" title="Older" ${i >= years.length - 1 ? 'disabled' : ''} onclick="rcGo(${years[i + 1] || y})"><i class="ti ti-chevron-left"></i></button>
        <select class="rc-year" onchange="rcGo(+this.value)">${years.map(v => `<option value="${v}" ${v === y ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="icon-btn" title="Newer" ${i <= 0 ? 'disabled' : ''} onclick="rcGo(${years[i - 1] || y})"><i class="ti ti-chevron-right"></i></button>
        ${hasKpop ? `<div class="seg rc-scope"><button class="seg-btn ${kpop ? '' : 'on'}" onclick="rcScope('all')">All music</button><button class="seg-btn ${kpop ? 'on' : ''}" onclick="rcScope('kpop')">K-pop</button></div>` : ''}
      </div>${status}</div>
    <div class="page-actions">
      <button class="btn btn-sm btn-ghost" onclick="rcCategories()"><i class="ti ti-adjustments-horizontal"></i> Categories</button>
      <button class="btn btn-sm btn-ghost" onclick="ycOpen(${y},'${_rc.scope}')" ${y > now ? 'disabled' : ''}><i class="ti ti-photo-share"></i> Year card</button>
      ${fin ? `<button class="btn btn-sm" onclick="rcFinalise(false)"><i class="ti ti-lock-open"></i> Reopen</button>`
        : `<button class="btn btn-sm" onclick="rcFinalise(true)" ${y > now ? 'disabled' : ''}><i class="ti ti-lock"></i> Finalise ${y}</button>`}
    </div></div>`;

  // Awards
  h += `<div class="section-label">Awards</div><div class="rc-awards">${rcEnabled().map(c => rcAwardCard(c, y, aw, X, fin)).join('') || '<div class="award-empty">All categories are switched off — turn some on under Categories.</div>'}</div>`;
  if (kpop) { root.innerHTML = h + rcKpopHtml(y, X); rcKpopDates(y); return; }

  // Ratings
  const R = RCP.ratings(y, X), b = R.bands, nb = R.rated || 1;
  h += `<div class="rc-sec"><div class="section-label">Ratings · releases from ${y}</div>
    <div class="stat-grid rc-stats">
      <div class="stat-card"><div class="stat-label">Releases rated</div><div class="stat-value">${R.rated}<span class="rc-of"> / ${R.total}</span></div></div>
      <div class="stat-card"><div class="stat-label">Average release</div><div class="stat-value">${R.avg == null ? '—' : `<span class="st-big rc-big">${R.avg.toFixed(2)}</span>`}</div></div>
      <div class="stat-card"><div class="stat-label">Tracks rated</div><div class="stat-value">${R.ratedTracks}<span class="rc-of"> / ${R.tracks}</span></div></div>
      <div class="stat-card"><div class="stat-label">Score spread</div>
        ${R.rated ? `<div class="rc-spread">${['r', 'o', 'y', 'g'].map(k => b[k] ? `<i class="sb-${k}" style="flex:${b[k] / nb}" title="${b[k]}"></i>` : '').join('')}</div>
        <div class="rc-spread-lg">${[['r', '0–2'], ['o', '2.1–5.5'], ['y', '5.6–7.9'], ['g', '8–10']].map(([k, l]) => `<span><i class="sb-${k}"></i><em>${l}</em> <b>${b[k]}</b></span>`).join('')}</div>` : '<div class="rc-dim">Nothing rated yet</div>'}
      </div>
    </div>
    <div class="rc-cols">
      <div><div class="rc-sub">Top releases</div>${rcTopList(R.topReleases, 'No rated releases from this year yet')}</div>
      <div><div class="rc-sub">Top tracks</div>${rcTopList(R.topTracks, 'No rated tracks from this year yet')}</div>
    </div></div>`;

  // Unrated
  if (R.unrated.length) {
    const list = _rc.unratedAll ? R.unrated : R.unrated.slice(0, 12);
    h += `<div class="rc-sec"><div class="section-label">Unrated from ${y} · ${R.unrated.length}</div><div class="rc-unrated">${list.map(d => `
      <div class="rc-un-row">${rcCover(d.cover)}<div class="top-info"><div class="top-title">${esc(d.title)}</div><div class="top-sub">${esc(d.sub)}${d.date ? ` · ${esc(d.date)}` : ''}</div></div>
        ${d.type ? `<span class="type-pill tp-${esc(typeLabel(d.type))}">${esc(typeLabel(d.type))}</span>` : ''}
        <button class="btn btn-sm" onclick="rcOpen(RCP.describe('album','${d.id}',db))"><i class="ti ti-star"></i> Rate</button></div>`).join('')}</div>
      ${R.unrated.length > 12 ? `<button class="btn btn-sm btn-ghost rc-more" onclick="_rc.unratedAll=!_rc.unratedAll;renderAwardsView()">${_rc.unratedAll ? 'Show fewer' : `Show all ${R.unrated.length}`}</button>` : ''}</div>`;
  }
  if (R.undated) h += `<div class="rc-note"><i class="ti ti-calendar-off"></i> ${R.undated} release${R.undated === 1 ? ' has' : 's have'} no release date and ${R.undated === 1 ? 'isn\'t' : 'aren\'t'} counted in any year.</div>`;

  // Listening
  h += rcListening(y, X);
  root.innerHTML = h;
  rcEnsureYear(y);
}
function rcScope(s) { _rc.scope = s; renderAwardsView(); }
// Everything a category may need to find and order its candidates
function rcOpts(y) {
  const pool = typeof biasPool === 'function' ? biasPool() : { songs: [], history: [] }, ranked = DC.ranked(pool).map(s => `${s.artistId}:${s.memberId}`);
  const rest = kpopArtists().flatMap(a => biasCurrent(a).map(m => `${a.id}:${m.id}`)).filter(id => !ranked.includes(id));
  return { plays: d => rcPlays(y, d), biasOrder: [...ranked, ...rest], biasRanked: (pool.history || []).length > 0 };
}

// ─── K-pop tab: comebacks by score and by month ──────────────────────────────
const RC_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function rcKpopHtml(y, X) {
  const K = RCP.kpopYear(y, X), now = new Date();
  const rated = K.list.filter(d => d.score != null), full = rated.filter(d => !d.partial), open = rated.filter(d => d.partial), none = K.list.filter(d => d.score == null);
  const everything = cbCandidates({}).length;
  const add = (everything > K.missing.length ? `<button class="btn btn-sm" onclick="cbAddMany({})" title="Every K-pop artist, every year"><i class="ti ti-playlist-add"></i> Add from all years · ${everything}</button>` : '') + (K.missing.length ? `<button class="btn btn-sm ${K.list.length ? '' : 'btn-accent'}" onclick="cbAddMany({year:${y}})"><i class="ti ti-plus"></i> Add from ${y} · ${K.missing.length}</button>` : '');
  let h = `<div class="rc-sec"><div class="cb-hd" style="align-items:center"><div class="section-label" style="margin:0">Comebacks from ${y}</div><div class="page-actions"><button class="btn btn-sm btn-ghost" onclick="cbWeights()"><i class="ti ti-adjustments-horizontal"></i> Weights</button>${add}</div></div>`;
  if (!K.list.length) return h + `<div class="empty-state"><i class="ti ti-sparkles"></i><p>${K.missing.length ? `You've caught ${K.missing.length} K-pop release${K.missing.length === 1 ? '' : 's'} from ${y}. Add them as comebacks to rate and compare them.` : `No K-pop releases from ${y} that you've listened to or rated yet.`}</p></div></div>`;
  h += `<div class="stat-grid rc-stats">
      <div class="stat-card"><div class="stat-label">Comebacks</div><div class="stat-value">${K.list.length}</div></div>
      <div class="stat-card"><div class="stat-label">Artists</div><div class="stat-value">${K.groups}</div></div>
      <div class="stat-card"><div class="stat-label">Fully rated</div><div class="stat-value">${K.complete}<span class="rc-of"> / ${K.list.length}</span></div></div>
      <div class="stat-card"><div class="stat-label">Average</div><div class="stat-value">${K.avg == null ? '—' : `<span class="st-big rc-big">${K.avg.toFixed(2)}</span>`}</div></div></div>
    ${full.length ? `<div class="rc-sub">Ranking</div><div class="top-list">${full.map((d, i) => cbRow(d, i + 1)).join('')}</div>` : ''}
    ${open.length + none.length ? `<div class="rc-sub" style="margin-top:${full.length ? 18 : 0}px">Still missing a part · provisional scores</div><div class="top-list">${[...open, ...none].map(d => cbRow(d)).join('')}</div>` : ''}</div>`;
  const ev = d => `<div class="cb-ev" onclick='rcOpen(${esc(JSON.stringify({ albumId: d.albumId, artistId: d.artistId }))})' title="${esc(`${d.sub} — ${d.title}`)}"><span class="cb-day">${d.date.length > 7 ? +d.date.slice(8, 10) : ''}</span>${rcCover(d.cover)}<div class="top-info"><div class="top-title">${esc(d.title)}</div><div class="top-sub">${esc(d.sub)}</div></div><b class="cb-num${d.partial ? ' partial' : ''}">${fmtScore1(d.score)}</b></div>`;
  const last = y < now.getFullYear() ? 11 : now.getMonth(), upto = Math.max(last, ...K.months.map((l, i) => l.length ? i : 0));
  h += `<div class="rc-sec"><div class="section-label">Month by month</div><div class="cb-cal">${K.months.slice(0, upto + 1).map((l, i) => `<div class="cb-mon${l.length ? '' : ' blank'}${y === now.getFullYear() && i === now.getMonth() ? ' now' : ''}"><div class="cb-mon-hd"><span>${RC_MONTHS[i]}</span><span>${l.length || ''}</span></div>${l.map(ev).join('')}</div>`).join('')}</div>
    ${K.undated.length ? `<div class="rc-sub" style="margin-top:16px">No exact date</div><div class="cb-cal">${K.undated.map(d => `<div class="cb-mon">${ev(d)}</div>`).join('')}</div>` : ''}
    <div class="rc-foot" id="rc-dates">${_rc.dates[y] === 'busy' ? 'Looking up release dates…' : ''}</div></div>`;
  return h;
}
// Older imports have no full release date: look them up once per session and year
async function rcKpopDates(y) {
  if (_rc.dates[y]) return;
  const need = db.albums.filter(a => !a.releaseDate && a.spotifyId && RCP.relYear(a) === y && MC.isKpop(getArtist(a.artistId))); if (!need.length) return;
  _rc.dates[y] = 'busy'; const el = document.getElementById('rc-dates'); if (el) el.textContent = 'Looking up release dates…';
  let changed = false; try { changed = await cbEnsureDates(need); } catch {}
  _rc.dates[y] = 'done';
  if (state.tab !== 'awards' || state.artistId || _rc.year !== y || _rc.scope !== 'kpop' || _rc.pick) return;
  if (changed) renderAwardsView(); else { const e2 = document.getElementById('rc-dates'); if (e2) e2.textContent = ''; }
}
function rcGo(y) { _rc.year = y; _rc.unratedAll = false; renderAwardsView(); }

function rcTopList(list, empty) {
  if (!list.length) return `<div class="rc-dim rc-empty">${empty}</div>`;
  return `<div class="top-list">${list.map((d, n) => `<div class="top-row rc-click" onclick='rcOpen(${esc(JSON.stringify({ albumId: d.albumId, artistId: d.artistId }))})'>
    <span class="top-rank">${n + 1}</span>${rcCover(d.cover)}<div class="top-info"><div class="top-title">${esc(d.title)}${d.standout ? ' <i class="ti ti-star-filled rc-star" title="Standout"></i>' : ''}</div><div class="top-sub">${esc(d.sub)}</div></div>
    <span class="rc-sc">${rcScore(d.score)}</span></div>`).join('')}</div>`;
}

function rcAwardCard(c, y, aw, X, fin) {
  const p = aw?.picks?.[c.key];
  let body;
  if (p && p.id) {
    const d = RCP.describe(c.kind, p.id, X);
    const why = d ? RCP.whyIneligible(c.key, p.id, y, X) : null;
    const plays = c.key === 'soundtrack' ? rcPlays(y, d) : null;
    body = d ? `<div class="rc-aw-pick rc-click" onclick='rcOpen(${esc(JSON.stringify({ albumId: d.albumId, artistId: d.artistId, festivalId: d.festivalId, gigId: d.gigId }))})'>${rcCover(d.cover, RC_ROUND.has(c.kind))}
        <div class="top-info"><div class="rc-aw-title">${esc(d.title)}${d.standout ? ' <i class="ti ti-star-filled rc-star"></i>' : ''}</div><div class="top-sub">${esc(d.sub)}${c.anyYear && d.year ? ` · ${d.year}` : ''}${plays ? ` · ${lfN(plays)} plays in ${y}` : ''}${d.partial ? ` · ${d.done} of ${d.total} parts rated` : ''}</div></div>
        ${d.score != null ? `<span class="rc-sc">${rcScore(d.score)}</span>` : ''}</div>`
      : `<div class="rc-aw-pick gone">${rcCover('')}<div class="top-info"><div class="rc-aw-title">${esc(p.label?.title || 'Unknown')}</div><div class="top-sub">${esc(p.label?.sub || '')}</div></div></div>`;
    if (p.note) body += `<div class="rc-aw-note">“${esc(p.note)}”</div>`;
    if (!d) body += `<div class="rc-aw-warn"><i class="ti ti-alert-triangle"></i> Removed from library</div>`;
    else if (why) body += `<div class="rc-aw-warn"><i class="ti ti-alert-triangle"></i> ${esc(why)}</div>`;
    body += fin ? '' : `<div class="rc-aw-actions"><button class="btn btn-sm btn-ghost" onclick="rcPicker('${c.key}')"><i class="ti ti-pencil"></i> Change</button><button class="btn btn-sm btn-ghost" onclick="rcClear('${c.key}')"><i class="ti ti-x"></i> Clear</button></div>`;
    return `<div class="rc-aw${!d || why ? ' warn' : ''}"><div class="rc-aw-hd"><span>${esc(c.label)}</span><i class="ti ti-trophy"></i></div>${body}</div>`;
  }
  const s = RCP.suggestion(c.key, y, X, rcOpts(y));
  body = s ? `<div class="rc-aw-pick sugg">${rcCover(s.cover, RC_ROUND.has(c.kind))}<div class="top-info"><div class="rc-sugg-lbl">Suggested</div><div class="rc-aw-title">${esc(s.title)}</div><div class="top-sub">${esc(s.sub)}${s.plays ? ` · ${lfN(s.plays)} plays in ${y}` : ''}</div></div>${s.score != null ? `<span class="rc-sc">${rcScore(s.score)}</span>` : ''}</div>`
    : `<div class="rc-aw-none">${esc(RCP.RULE[c.key](y))}</div>`;
  return `<div class="rc-aw empty"><div class="rc-aw-hd"><span>${esc(c.label)}</span><i class="ti ti-trophy"></i></div>${body}
    <div class="rc-aw-actions">${fin ? '<span class="rc-dim">Not picked</span>' : `<button class="btn btn-sm${s ? '' : ' btn-accent'}" onclick="rcPicker('${c.key}')"><i class="ti ti-hand-finger"></i> Pick</button>${s ? `<button class="btn btn-sm btn-accent" onclick="rcPickNow('${c.key}','${s.id}')"><i class="ti ti-check"></i> Use suggestion</button>` : ''}`}</div></div>`;
}

function rcListening(y, X) {
  if (!lfReady()) return `<div class="rc-sec"><div class="section-label">Listening · ${y}</div><div class="rc-note"><i class="ti ti-brand-lastfm"></i> Add your Last.fm username and API key in Settings to see what you played in ${y}.</div></div>`;
  if (!rcLfShown(y)) return '';
  const L = _rc.lf[y];
  let h = `<div class="rc-sec"><div class="section-label">Listening · Last.fm, ${y}${y === rcNow() ? ' so far' : ''}</div>`;
  if (!L || (!L.data && !L.err)) return h + `<div class="search-loading" id="rc-lf-prog" data-year="${y}">${L && L.pages ? `Loading ${y} scrobbles · page ${L.page} of ${L.pages}` : `Loading ${y} scrobbles…`}</div></div>`;
  if (!L.data) return h + `<div class="rc-note"><i class="ti ti-alert-circle"></i> ${esc(L.err)} <button class="btn btn-sm btn-ghost" onclick="rcEnsureYear(${y})">Try again</button></div></div>`;
  const D = L.data, idx = lfLib();
  const mark = al => al && RCP.relYear(al) === y ? `<span class="rc-yr" title="Released in ${y}">${y}</span>` : '';
  const row = (n, r, kind) => {
    let sc = null, hit = null, title = kind === 'artists' ? r.artist : r.title, sub = kind === 'artists' ? '' : r.artist, tag = '';
    if (kind === 'artists') { hit = LF.artistOf(idx, r.artist); sc = hit ? artistAvg(hit.id) : null; }
    else if (kind === 'albums') { hit = LF.albumOf(idx, r.artist, r.title); sc = hit ? RCP.describe('album', hit.id, X)?.score : null; tag = mark(hit); }
    else { hit = LF.trackOf(idx, r.artist, r.title); sc = hit && hit.score != null ? parseFloat(hit.score) : null; tag = mark(hit && X.albumsById.get(hit.albumId)); }
    const go = hit ? (kind === 'artists' ? { artistId: hit.id } : kind === 'albums' ? { albumId: hit.id, artistId: hit.artistId } : { albumId: hit.albumId, artistId: X.albumsById.get(hit.albumId)?.artistId }) : null;
    return `<div class="top-row${go ? ' rc-click' : ''}"${go ? ` onclick='rcOpen(${esc(JSON.stringify(go))})'` : ''}><span class="top-rank">${n + 1}</span>
      <div class="top-info"><div class="top-title">${esc(title)} ${tag}</div>${sub ? `<div class="top-sub">${esc(sub)}</div>` : ''}</div>
      <span class="rc-plays" title="Scrobbles in ${y}">${lfN(r.n)}×</span><span class="rc-sc">${hit ? rcScore(sc) : '<span class="rc-noscore">not in library</span>'}</span></div>`;
  };
  const list = kind => (D[kind] || []).slice(0, 10).map((r, n) => row(n, r, kind)).join('') || '<div class="rc-dim rc-empty">No scrobbles</div>';
  h += `<div class="stat-grid rc-stats">
    <div class="stat-card"><div class="stat-label">Scrobbles</div><div class="stat-value">${lfN(D.total)}</div></div>
    <div class="stat-card"><div class="stat-label">Artists</div><div class="stat-value">${lfN(D.artists.length)}</div></div>
    <div class="stat-card"><div class="stat-label">Releases</div><div class="stat-value">${lfN(D.albums.length)}</div></div>
    <div class="stat-card"><div class="stat-label">Tracks</div><div class="stat-value">${lfN(D.tracks.length)}</div></div></div>
  <div class="rc-cols three rc-lf">
    <div><div class="rc-sub">Top artists</div><div class="top-list">${list('artists')}</div></div>
    <div><div class="rc-sub">Top releases</div><div class="top-list">${list('albums')}</div></div>
    <div><div class="rc-sub">Top tracks</div><div class="top-list">${list('tracks')}</div></div></div>
  <div class="rc-foot">1 January to 31 December, local time · <span class="rc-yr">${y}</span> marks music released in ${y}${D.stale ? ' · couldn\'t reach Last.fm, showing saved data' : ''}${!D.complete ? ` · updated ${esc(new Date(D.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}` : ''}</div></div>`;
  return h;
}

// ─── Saving picks ────────────────────────────────────────────────────────────
async function rcSetPick(key, id, note) {
  const a = rcAward(_rc.year, true);
  if (a.finalizedAt) { toast(`${_rc.year} is finalised — reopen it to change picks`); return false; }
  a.picks = a.picks || {};
  a.picks[key] = RCP.makePick(key, id, note, db);
  await saveDb(); return true;
}
async function rcPickNow(key, id) {
  const c = RCP.CAT[key];
  if (!c.anyYear && !RCP.eligible(key, id, _rc.year, db)) { toast('Not eligible for this year'); return; }
  if (await rcSetPick(key, id, '')) { renderAwardsView(); toast(`${c.label} ${_rc.year} set`); }
}
async function rcClear(key) {
  const a = rcAward(_rc.year); if (!a?.picks?.[key] || a.finalizedAt) return;
  delete a.picks[key];
  await saveDb(); renderAwardsView();
}
async function rcFinalise(on) {
  const y = _rc.year;
  if (on && !confirm(`Finalise ${y}? Picks are locked until you reopen the year.`)) return;
  const a = rcAward(y, true); a.finalizedAt = on ? new Date().toISOString() : null;
  await saveDb(); renderAwardsView(); toast(on ? `${y} finalised` : `${y} reopened`);
}

// ─── Categories ──────────────────────────────────────────────────────────────
function rcCategories() {
  const on = new Set(rcEnabled().map(c => c.key)), cats = RCP.catsFor(_rc.scope);
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="modal-title">${_rc.scope === 'kpop' ? 'K-pop award' : 'Award'} categories</div>
    <div class="rc-dim" style="margin:-8px 0 14px;font-size:12px;">Applies to every year. Switching one off hides it — picks stay saved.</div>
    <div class="rc-cats">${cats.map(c => `<label class="rc-cat"><input type="checkbox" value="${c.key}" ${on.has(c.key) ? 'checked' : ''}><span><b>${esc(c.label)}</b><em>${esc(RCP.RULE[c.key]('the year'))}</em></span></label>`).join('')}</div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="rcSaveCategories()">Save</button></div></div></div>`;
}
async function rcSaveCategories() {
  const keys = [...document.querySelectorAll('.rc-cat input:checked')].map(i => i.value);
  const here = new Set(RCP.catsFor(_rc.scope).map(c => c.key)), wasOn = new Set(rcEnabledAll().map(c => c.key));   // the other tab's choices stay
  settings.recapCategoriesOff = RCP.CATS.map(c => c.key).filter(k => here.has(k) ? !keys.includes(k) : !wasOn.has(k));
  settings.recapCategories = null;
  try { await window.api.settingsWrite(settings); } catch {}
  closeModal(); renderAwardsView();
}

// ─── Picker (one modal for every category) ───────────────────────────────────
function rcPicker(key) {
  const c = RCP.CAT[key], y = _rc.year, a = rcAward(y);
  if (a?.finalizedAt) { toast(`${y} is finalised — reopen it to change picks`); return; }
  const cur = a?.picks?.[key];
  _rc.pick = { key, sel: cur?.id || null, note: cur?.note || '', orig: { sel: cur?.id || null, note: cur?.note || '' }, q: '' };
  if (key === 'soundtrack') rcEnsureYear(y);
  const R = c.anyYear ? null : RCP.ratings(y, db);
  const unrated = R && ['release', 'song', 'letdown', 'artist', 'rookie'].includes(key) ? R.unrated.length : 0;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal modal-wide rc-picker">
    <div class="rc-pk-hd"><div><div class="rc-eyebrow">${y}</div><div class="modal-title">${esc(c.label)}</div></div><button class="icon-btn" title="Close (Esc)" onclick="rcPickerClose()"><i class="ti ti-x"></i></button></div>
    <div class="rc-dim rc-pk-rule">${esc(RCP.RULE[key](y))}${unrated ? ` · <span class="rc-warn-t">${unrated} release${unrated === 1 ? '' : 's'} from ${y} not rated yet</span>` : ''}</div>
    <input type="search" id="rc-pk-q" class="rc-pk-q" placeholder="Search…" oninput="_rc.pick.q=this.value;rcPickerList()">
    <div class="rc-pk-list" id="rc-pk-list"></div>
    <div class="form-row rc-pk-note"><label class="form-label">Note <span class="rc-dim">· optional, why this one</span></label>
      <input type="text" id="rc-pk-note" maxlength="140" value="${esc(_rc.pick.note)}" oninput="_rc.pick.note=this.value;document.getElementById('rc-pk-n').textContent=this.value.length+' / 140'"><span class="rc-dim rc-pk-n" id="rc-pk-n">${_rc.pick.note.length} / 140</span></div>
    <div class="form-actions"><button class="btn" onclick="rcPickerClose()">Cancel</button><button class="btn btn-accent" id="rc-pk-save" onclick="rcPickerSave()">Save</button></div>
  </div></div>`;
  if (!_rc.keyH) {
    _rc.keyH = e => {
      if (!_rc.pick) return;
      if (!document.querySelector('.rc-picker')) { _rc.pick = null; return; } // closed some other way
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); rcPickerClose(); }
    };
    document.addEventListener('keydown', _rc.keyH, true);
  }
  rcPickerList();
  setTimeout(() => document.getElementById('rc-pk-q')?.focus(), 30);
}
function rcPickerList() {
  const P = _rc.pick, el = document.getElementById('rc-pk-list'); if (!P || !el) return;
  const c = RCP.CAT[P.key], y = _rc.year;
  let list = RCP.candidates(P.key, y, db, rcOpts(y));
  const q = (P.q || '').trim().toLowerCase();
  if (q) list = list.filter(d => `${d.title} ${d.sub}`.toLowerCase().includes(q));
  const total = list.length, shown = list.slice(0, 200);
  const lfNote = P.key === 'soundtrack' && rcLfShown(y) && !_rc.lf[y]?.data ? `<div class="search-loading">Loading ${y} plays from Last.fm…</div>` : '';
  el.innerHTML = lfNote + (shown.length ? shown.map(d => `<div class="rc-pk-row${d.id === P.sel ? ' on' : ''}" onclick="rcPickerSel('${d.id}')">
      <span class="rc-radio"></span>${rcCover(d.cover, RC_ROUND.has(c.kind))}
      <div class="top-info"><div class="top-title">${esc(d.title)}${d.standout ? ' <i class="ti ti-star-filled rc-star" title="Standout"></i>' : ''}</div><div class="top-sub">${esc(d.sub)}${c.anyYear && d.year ? ` · ${d.year}` : ''}</div></div>
      ${d.type ? `<span class="type-pill tp-${esc(typeLabel(d.type))}">${esc(typeLabel(d.type))}</span>` : ''}
      ${d.partial ? `<span class="rc-noscore">${d.done} of ${d.total} parts</span>` : ''}
      ${d.plays ? `<span class="rc-plays" title="Plays in ${y}">${lfN(d.plays)}×</span>` : ''}
      ${c.kind === 'tracked' || c.kind === 'member' ? '' : `<span class="rc-sc">${rcScore(d.score)}</span>`}</div>`).join('')
    : `<div class="rc-dim rc-empty">${q ? 'No matches' : `Nothing eligible for ${y} yet`}</div>`)
    + (total > shown.length ? `<div class="rc-dim rc-empty">Showing ${shown.length} of ${total} — search to narrow</div>` : '');
}
function rcPickerSel(id) { _rc.pick.sel = id; rcPickerList(); }
function rcPickerDirty() { const P = _rc.pick; return !!P && (P.sel !== P.orig.sel || P.note.trim() !== P.orig.note.trim()); }
function rcPickerClose(force) {
  if (!_rc.pick) return;
  if (!force && rcPickerDirty() && !confirm('Discard unsaved changes to this pick?')) return;
  _rc.pick = null; closeModal();
}
async function rcPickerSave() {
  const P = _rc.pick; if (!P) return;
  if (!P.sel) { if (P.orig.sel) { rcPickerClose(true); await rcClear(P.key); } else rcPickerClose(true); return; }
  const c = RCP.CAT[P.key];
  if (!c.anyYear && !RCP.eligible(P.key, P.sel, _rc.year, db)) { toast('Not eligible for this year'); return; }
  if (await rcSetPick(P.key, P.sel, P.note.trim())) { rcPickerClose(true); renderAwardsView(); toast(`${c.label} ${_rc.year} saved`); }
}
