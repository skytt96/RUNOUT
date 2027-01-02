/* RUNOUT — timeline page: scores, gigs, duels, etchings and what your favourites released,
   in one stream. What goes on it lives in timeline-core.js. Also the favourite artists.
   Loaded before the app files: no page globals at load time. */

const TLC = window.TimelineCore;
const TL_CHIPS = [['ratings', 'Ratings'], ['live', 'Live'], ['duels', 'Duels'], ['etchings', 'Etchings'], ['releases', 'Favourites\' releases']];
const TL_STEP = 6, TL_SONGS = 5;
const _tl = { off: new Set(), artist: '', shown: TL_STEP, open: new Set(), top: new Map() };

const tlMonth = (key, o) => new Date(key + '-15T12:00:00').toLocaleDateString('en-GB', o || { month: 'long', year: 'numeric' });
const tlDay = d => { const x = new Date(d + 'T12:00:00'); return { n: x.getDate(), w: d === rdToday() ? 'Today' : x.toLocaleDateString('en-GB', { weekday: 'short' }) }; };
// Favourites first wherever you pick an artist from a list
function artistOptions(sel) {
  const fav = TLC.favourites(db.artists), rest = db.artists.filter(a => !TLC.isFav(a)).sort((a, b) => a.name.localeCompare(b.name));
  const o = l => l.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  return fav.length ? `<optgroup label="Favourites">${o(fav)}</optgroup><optgroup label="Other artists">${o(rest)}</optgroup>` : o(rest);
}

// ─── Page ────────────────────────────────────────────────────────────────────
function renderTimelineView() {
  const V = vx(), root = document.getElementById('view-root');
  if (_tl.artist && !getArtist(_tl.artist)) _tl.artist = '';
  const B = TLC.build(db, { today: rdToday(), songs: uniqueSongs(db.tracks), isAlt: V.isAlt, only: _tl.artist || null, off: _tl.off });
  const months = B.months.slice(0, _tl.shown), max = Math.max(1, ...B.months.map(m => m.weight)), noFav = !db.artists.some(TLC.isFav);
  let year = '';
  const rail = B.months.map((m, i) => { const y = m.key.slice(0, 4), head = y !== year ? `<div class="tl-ry">${year = y}</div>` : '';
    return `${head}<button onclick="tlJump(${i},'${m.key}')"><span>${tlMonth(m.key, { month: 'short' })}</span><i style="width:${Math.max(4, Math.round(Math.sqrt(m.weight / max) * 64))}px"></i></button>`; }).join('');
  const u = B.undated, before = !_tl.off.has('ratings') && u.songs + u.releases ? `${[u.songs && plural(u.songs, 'song'), u.releases && plural(u.releases, 'release')].filter(Boolean).join(' and ')} rated before RUNOUT saved dates ${u.songs + u.releases === 1 ? 'isn\'t' : 'aren\'t'} on here.` : '';
  root.innerHTML = `<div class="page-header"><div class="page-title">Timeline</div>
      <div class="page-actions"><select class="bias-filter" aria-label="Artist" onchange="_tl.artist=this.value;_tl.shown=${TL_STEP};renderTimelineView()"><option value="">Everything</option>${artistOptions(_tl.artist)}</select></div></div>
    <div class="tl-chips" role="group" aria-label="Show">${TL_CHIPS.map(([k, l]) => `<button class="tl-chip ${_tl.off.has(k) ? '' : 'on'}" aria-pressed="${!_tl.off.has(k)}" onclick="tlToggle('${k}')">${l}</button>`).join('')}</div>
    ${B.days.length ? `<div class="tl"><div class="tl-stream">${months.map(tlMonthHtml).join('')}
        ${B.months.length > months.length ? `<button class="btn tl-more" onclick="tlMore()"><i class="ti ti-arrow-down"></i> Earlier</button>` : ''}
        ${before && months.length === B.months.length ? `<div class="tl-before">${before}</div>` : ''}</div>
      <nav class="tl-rail" aria-label="Months">${rail}</nav></div>`
    : `<div class="empty-state"><i class="ti ti-timeline"></i><p>Nothing here yet.<br><span style="font-size:12px;">${_tl.artist || _tl.off.size ? 'Try showing more, or another artist.' : 'Rate a song, and today is the first day on it.'}</span></p></div>`}
    ${noFav && !_tl.off.has('releases') ? '<div class="tl-before">Give an artist a heart on the Artists page to see their releases here too.</div>' : ''}`;
}
function tlToggle(k) { _tl.off.has(k) ? _tl.off.delete(k) : _tl.off.add(k); renderTimelineView(); document.querySelector(`.tl-chip:nth-child(${TL_CHIPS.findIndex(c => c[0] === k) + 1})`)?.focus(); }
function tlMore() { const y = window.scrollY; _tl.shown += TL_STEP; renderTimelineView(); window.scrollTo(0, y); }
function tlJump(i, key) { if (i >= _tl.shown) { _tl.shown = i + TL_STEP; renderTimelineView(); } document.getElementById('tl-' + key)?.scrollIntoView({ block: 'start' }); }

function tlMonthHtml(m) {
  const best = m.best && m.rated > 2 ? ` · highest <button class="tl-best" onclick="tlAlbum('${m.best.albumId}')">${esc(m.best.title)}</button> <b class="cb-num">${fmtScore(m.best.score)}</b>` : '';
  return `<section class="tl-month" id="tl-${m.key}"><header><h2>${tlMonth(m.key)}</h2>${m.rated ? `<span>${plural(m.rated, 'song')} rated, ${fmtScore(m.avg)} on average${best}</span>` : ''}</header>
    ${m.days.map(d => { const t = tlDay(d.date); return `<div class="tl-day"><div class="tl-date"><b>${t.n}</b><span>${t.w}</span></div><div class="tl-items">${d.items.map(it => tlItem(it, d.date)).join('')}</div></div>`; }).join('')}</section>`;
}

// ─── Entries ─────────────────────────────────────────────────────────────────
function tlAlbum(id) { const al = db.albums.find(a => a.id === id); if (!al) return; state.artistId = al.artistId; state.memberId = null; document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active')); goAlbum(id); window.scrollTo(0, 0); }
const tlPic = (src, cls = '', icon = 'music') => `<div class="tl-pic ${cls}"><i class="ti ti-${icon}"></i>${src ? `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>`;
const tlWas = s => s.was == null || s.was === s.score ? '' : `<span class="tl-was"><i class="ti ti-arrow-${s.score > s.was ? 'up' : 'down'}"></i>was ${fmtScore(s.was)}</span>`;
const tlHead = (pic, title, sub, go, end = '') => `<button class="tl-head" onclick="${go}">${pic}<span class="tl-tt"><span class="tl-t">${title}</span><span class="tl-s">${sub}</span></span>${end}</button>`;

function tlItem(it, date) {
  const al = it.albumId && db.albums.find(a => a.id === it.albumId), ar = it.artistId && getArtist(it.artistId), go = al && `tlAlbum('${al.id}')`;
  if (it.type === 'rate') {
    // A single with one song of the same name: one line is enough
    const one = it.songs.length === 1 && NP.norm(it.songs[0].title) === NP.norm(al.title) ? it.songs[0] : null, rel = it.release || one; if (one) it = { ...it, songs: [] };
    const key = date + it.albumId, all = _tl.open.has(key) || it.songs.length <= TL_SONGS + 1, songs = all ? it.songs : it.songs.slice(0, TL_SONGS);
    return `<article class="tl-card">${tlHead(tlPic(al.cover), esc(al.title), esc(ar?.name || ''), go, rel ? `<span class="tl-rel">${tlWas(rel)}<b class="cb-num">${fmtScore(rel.score)}</b></span>` : '')}
      ${songs.length ? `<div class="tl-songs">${songs.map(s => `<div><span class="tl-song">${esc(s.title)}${s.standout ? ' <i class="ti ti-star-filled tl-star" title="Standout"></i>' : ''}</span>${tlWas(s)}<b class="cb-num">${fmtScore(s.score)}</b></div>`).join('')}
        ${all ? '' : `<button class="tl-all" onclick="_tl.open.add('${key}');this.closest('article').outerHTML=tlAgain('${date}','${it.albumId}')">${it.songs.length - TL_SONGS} more</button>`}</div>` : ''}</article>`;
  }
  if (it.type === 'live') {
    const fest = it.kind === 'festival', img = it.image || ar?.image || '', end = fest ? festDateRange(getFest(it.id)) : '';
    const sub = fest ? esc(end) : esc([it.place, it.songs ? plural(it.songs, 'song') + ' played' : ''].filter(Boolean).join(' · '));
    return `<article class="tl-card tl-live">${tlHead(tlPic(img, 'big', fest ? 'flag' : 'ticket'), esc(it.title), sub, fest ? `goFestival('${it.id}')` : `goGig('${it.id}')`, it.score == null ? '' : `<span class="tl-rel"><b class="cb-num">${fmtScore(it.score)}</b></span>`)}
      ${it.text ? `<p class="tl-text">${esc(it.text)}</p>` : ''}
      ${it.sets?.length ? `<div class="tl-songs">${it.sets.slice(0, 8).map(s => `<div><span class="tl-song">${esc(s.name)}</span>${s.score == null ? '' : `<b class="cb-num">${fmtScore(s.score)}</b>`}</div>`).join('')}</div>` : ''}</article>`;
  }
  if (it.type === 'release') return `<article class="tl-card">${tlHead(tlPic(al.cover), esc(al.title), `${esc(ar.name)} released ${{ single: 'a single', album: 'an album', full: 'an album', mini: 'an EP', ep: 'an EP' }[al.type] || 'a release'}`, go)}</article>`;
  if (it.type === 'etch') return `<article class="tl-card">${tlHead(tlPic(al.cover, 'round'), `An etching on ${esc(al.title)}`, 'You left a line in the runout', `etchRead('${al.id}','${it.eid}')`)}</article>`;
  if (it.type === 'back') return `<article class="tl-card">${tlHead(tlPic(al.cover, 'round'), esc(it.text), `Came back from ${esc(al.title)}, left ${etchDate(it.at)}`, `etchRead('${al.id}','${it.eid}')`)}</article>`;
  if (it.type === 'recap') {
    const id = it.award.picks?.release?.id, pick = id && db.albums.find(a => a.id === id);
    return `<article class="tl-card">${tlHead(tlPic(pick?.cover, '', 'trophy'), `You finalised ${it.year}`, pick ? `Release of the year: ${esc(pick.title)}` : 'Year Recap', `switchTab('awards');rcGo(${it.year})`)}</article>`;
  }
  // Duels: who was on top when you stopped that day
  const top = tlTop(it.key, it.upTo), bias = it.key === 'bias', who = bias ? null : getArtist(it.key);
  return `<article class="tl-card">${tlHead(tlPic(top?.image, bias ? 'round' : '', 'swords'), top ? `${esc(top.title)} came out on top` : plural(it.n, 'duel'), `${lfN(it.n)} ${it.n === 1 ? 'duel' : 'duels'} in ${bias ? 'Bias Duel' : `${esc(who?.name || '')}'s Power Ranking`}`,
    bias ? kpopOn() ? `switchTab('bias')` : '' : `goArtist('${it.key}');setArtistTab('ranking')`)}</article>`;
}
function tlAgain(date, albumId) {
  const B = TLC.build(db, { today: rdToday(), songs: uniqueSongs(db.tracks), isAlt: vx().isAlt, only: _tl.artist || null, off: new Set(TLC.TYPES.filter(t => t !== 'ratings')) });
  return tlItem(B.days.find(d => d.date === date).items.find(i => i.albumId === albumId), date);
}
function tlTop(key, upTo) {
  const pool = key === 'bias' ? biasPool() : getPool(key); if (!pool) return null;
  const k = `${key}:${upTo}:${pool.songs.length}`; if (_tl.top.has(k)) return _tl.top.get(k);
  const then = { songs: pool.songs.map(s => ({ ...s })), history: (pool.history || []).slice(0, upTo) };
  DC.recompute(then); const s = DC.ranked(then).find(x => x.wins), al = s && db.albums.find(a => a.id === s.albumId);
  const r = s ? { title: s.title, image: s.cover || al?.cover || '' } : null; _tl.top.set(k, r); return r;
}

// ─── Favourite artists ───────────────────────────────────────────────────────
const favHeart = (a, cls) => { const on = TLC.isFav(a), say = on ? `Remove ${a.name} from your favourites` : `Add ${a.name} to your favourites`;
  return `<button class="${cls} ${on ? 'on' : ''}" aria-pressed="${on}" title="${esc(say)}" aria-label="${esc(say)}" onclick="event.stopPropagation();favToggle('${a.id}')"><i class="ti ti-heart${on ? '-filled' : ''}"></i></button>`; };
async function favToggle(id) {
  const a = getArtist(id); if (!a) return; const on = !TLC.isFav(a);
  if (on) TLC.moveFavourite(db.artists, id, null); else TLC.setFavourites(db.artists, TLC.favourites(db.artists).map(x => x.id).filter(x => x !== id));
  await saveDb(); favRedraw(); toast(on ? `${a.name} is a favourite` : `${a.name} isn't a favourite any more`);
}
function favRedraw() {
  const h = document.querySelector('.ah-fav'); if (h && state.artistId) h.outerHTML = favHeart(getArtist(state.artistId), 'ah-fav');
  if (state.tab === 'artists' && !state.artistId) { const y = window.scrollY; renderArtistResults(); window.scrollTo(0, y); }
}
async function favMany(ids) { const cur = TLC.favourites(db.artists).map(a => a.id); TLC.setFavourites(db.artists, [...cur, ...ids.filter(i => !cur.includes(i))]); await saveDb(); }
// Drag a favourite onto another one to take its place
let _favDrag = null;
const favDragAttrs = id => `draggable="true" ondragstart="_favDrag='${id}';event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain','');this.classList.add('is-drag')" ondragend="_favDrag=null;this.classList.remove('is-drag')" ondragover="if(_favDrag&&_favDrag!=='${id}'){event.preventDefault();this.classList.add('is-over')}" ondragleave="this.classList.remove('is-over')" ondrop="event.preventDefault();favDrop('${id}')"`;
async function favDrop(on) {
  const id = _favDrag; _favDrag = null; if (!id || id === on) return favRedraw();
  const ids = TLC.favourites(db.artists).map(a => a.id), later = ids.indexOf(id) < ids.indexOf(on);
  TLC.moveFavourite(db.artists, id, later ? ids[ids.indexOf(on) + 1] || null : on);
  await saveDb(); favRedraw();
}
