/* RUNOUT — Release tracker UI. Classic script sharing the page's globals.
   Logic lives in rel-core.js (window.RelCore). Loaded before the main inline
   script, so nothing here runs at load time except definitions. */

const RC = window.RelCore;
function rdebounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const WATCH_INTERVAL_MS = 6 * 3600e3;
let _rel = { checking: false, lastCheck: null, error: null, banner: null, showDismissed: false, qa: null, spResults: [] };

// ─── Helpers ──────────────────────────────────────────────────────────────────
function relToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function trackedList() { return db.trackedReleases || []; }
function getRel(id) { return trackedList().find(r => r.id === id); }
function relArtist(r) {
  if (r.artistId) { const a = getArtist(r.artistId); if (a) return a; }
  if (r.spotifyArtistId) { const a = db.artists.find(x => x.spotifyId === r.spotifyArtistId); if (a) return a; }
  return db.artists.find(x => RC.normName(x.name) === RC.normName(r.artistName)) || null;
}
function relSpotifyArtistId(r) { return r.spotifyArtistId || relArtist(r)?.spotifyId || null; }
function libAlbumBySpotify(id) { return id ? db.albums.find(a => a.spotifyId === id) : null; }
function relTypeLabel(t) { return RC.TYPE_LABEL[t] || 'Release'; }
function relCountReady() { return trackedList().filter(r => r.status === 'on-spotify' || (r.suggest || []).length).length + (db.spottedReleases || []).filter(s => s.status === 'new').length; }
function updateReleasesBadge() {
  const el = document.getElementById('nav-rel-badge'); if (!el) return;
  const n = relCountReady(); el.textContent = n || ''; el.style.display = n ? '' : 'none';
}
function hhmm(iso) { if (!iso) return ''; const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function ago(iso) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

// Keep statuses honest: a tracked release whose Spotify album is already in
// the library (e.g. added by Discography sync) counts as added.
function reconcileReleases() {
  let changed = false;
  for (const r of trackedList()) {
    if (r.status === 'added' || r.status === 'dismissed') continue;
    const lib = libAlbumBySpotify(r.spotifyAlbumId);
    if (lib) { r.status = 'added'; r.albumId = lib.id; r.addedAt = r.addedAt || new Date().toISOString(); changed = true; }
  }
  for (const s of db.spottedReleases || []) {
    if (s.status === 'new' && libAlbumBySpotify(s.spotifyAlbumId)) { s.status = 'added'; changed = true; }
  }
  if (roReconcile(relToday())) changed = true;
  if (linkWatchesToLibrary()) changed = true;
  return changed;
}

// ─── Page ─────────────────────────────────────────────────────────────────────
function renderReleasesView() {
  const root = document.getElementById('view-root');
  if (reconcileReleases()) saveDb();
  const today = relToday();
  const list = trackedList();
  const by = k => list.filter(r => RC.bucket(r, today) === k);
  const flat = r => !roIsNested(r);
  const ready = by('ready'), out = by('out'), upcoming = by('upcoming');
  const suggest = [...out, ...upcoming].filter(r => (r.suggest || []).length);
  const waiting = out.filter(r => !(r.suggest || []).length && flat(r));
  const added = by('added').filter(r => flat(r) && r.addedAt && Date.now() - Date.parse(r.addedAt) < 30 * 864e5).sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
  const dismissed = by('dismissed');
  const spotted = (db.spottedReleases || []).filter(s => s.status === 'new').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const upFlat = upcoming.filter(flat);
  const nUp = upcoming.length;

  let h = `<div class="page-header"><div>
      <div class="fest-eyebrow">${nUp} upcoming · ${out.length} out · ${ready.length + suggest.length + spotted.length} ready to add</div>
      <div class="page-title">Releases</div></div>
    <div class="page-actions">
      <button class="btn btn-sm btn-ghost" onclick="openRelPaste()"><i class="ti ti-clipboard-text"></i> Paste</button>
      <button class="btn btn-sm" onclick="checkReleases(true)" ${_rel.checking ? 'disabled' : ''}><i class="ti ti-refresh"></i> ${_rel.checking ? 'Checking…' : 'Check now'}</button>
    </div></div>`;
  h += `<div class="rel-status">${_rel.error ? `<span class="pm-bad">Last check failed: ${esc(_rel.error)}</span>`
    : `Last ${catName()} check ${_rel.lastCheck ? ago(_rel.lastCheck) + ' (' + hhmm(_rel.lastCheck) + ')' : 'not run yet'}${_rel.banner ? ` · <b>${esc(_rel.banner)}</b>` : ''}`}</div>`;
  h += renderQuickAdd();

  if (ready.length || suggest.length || spotted.length) {
    h += `<div class="rel-sec"><div class="section-label">01 / Ready to add · ${ready.length + suggest.length + spotted.length}</div>`;
    h += ready.map(relReadyRow).join('') + suggest.map(relSuggestRow).join('');
    if (spotted.length) h += `<div class="rel-sub">Spotted from artists you watch</div>` + spotted.map(relSpottedRow).join('');
    h += `</div>`;
  }
  h += `<div class="rel-sec"><div class="section-label">02 / Out now, not on ${catName()} yet · ${waiting.length}</div>`;
  h += waiting.length ? waiting.sort((a, b) => RC.sortKey(b).localeCompare(RC.sortKey(a))).map(r => relRow(r, today, 'out')).join('')
    : `<div class="rel-empty">Nothing waiting. Releases move here when their date passes and ${catName()} doesn't have them yet.</div>`;
  h += `</div>`;
  h += `<div class="rel-sec"><div class="section-label">03 / Upcoming · ${nUp}</div>`;
  if (!nUp) h += `<div class="rel-empty">No upcoming releases. Add one above when a comeback is announced.</div>`;
  else {
    // a rollout sorts by its nearest open step (e.g. a pre-release this week)
    const sorted = upFlat.map(r => ({ r, k: roSortItem(r, today) })).sort((a, b) => RC.sortKey(a.k).localeCompare(RC.sortKey(b.k)));
    let group = null;
    for (const { r, k } of sorted) {
      const g = RC.upcomingGroup(k, today);
      if (g !== group) { h += `<div class="rel-group">${esc(g)}</div>`; group = g; }
      h += relRow(r, today, 'upcoming');
    }
  }
  h += `</div>`;
  if (added.length) h += `<div class="rel-sec"><div class="section-label">04 / Recently added · ${added.length}</div>${added.map(relAddedRow).join('')}</div>`;
  h += renderWatched();
  if (dismissed.length) {
    h += `<div class="rel-foot"><a href="#" onclick="_rel.showDismissed=!_rel.showDismissed;renderReleasesView();return false;">${_rel.showDismissed ? 'Hide' : 'Show'} ${dismissed.length} dismissed</a></div>`;
    if (_rel.showDismissed) h += dismissed.map(r => relRow(r, today, 'dismissed')).join('');
  }
  root.innerHTML = h;
  restoreQuickAdd();
  updateReleasesBadge();
}
function rerenderReleases() { const y = window.scrollY; if (state.tab === 'releases' && !state.artistId && !state.festivalId && !state.gigId) renderReleasesView(); else if (state.artistId && !state.albumId) { document.getElementById('artist-tab-content')?.remove(); renderArtistView(); } updateReleasesBadge(); window.scrollTo(0, y); }

function relCover(url) { return `<div class="lineup-img">${url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i class="ti ti-disc"></i></div>`; }
function relLinkBtn(r) { return r.sourceUrl ? `<button class="icon-btn" title="${esc(r.sourceUrl)}" onclick="window.api.openExternal(${jsArg(r.sourceUrl)})"><i class="ti ti-external-link"></i></button>` : ''; }

function relRow(r, today, kind) {
  const d = RC.daysTo(r, today);
  const when = kind === 'out' ? (d === 0 ? 'today' : `${-d} day${d === -1 ? '' : 's'} ago`) : d == null ? '' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`;
  const needsLink = kind !== 'dismissed' && r.needsLink;
  const lib = relArtist(r);
  return `<div class="rel-row ${kind === 'dismissed' ? 'is-dismissed' : ''}">
    <div class="rel-date"><div class="rel-date-main">${esc(RC.dateLabel(r.date))}</div><div class="rel-date-sub">${esc(when)}</div></div>
    <div class="lineup-main">
      <div class="lineup-name">${esc(r.title)} <span class="rel-type">${esc(relTypeLabel(r.type))}</span></div>
      <div class="lineup-meta">${lib ? `<span class="rel-artist-link" onclick="goArtist('${lib.id}')">${esc(r.artistName)}</span>` : esc(r.artistName)}${r.rolloutOf ? roReadyNote(r) : ''}${r.status === 'youtube' ? ' · YouTube only' : ''}${r.notes ? ' · ' + esc(r.notes) : ''}${kind === 'out' ? ` · checked ${r.lastCheckedAt ? ago(r.lastCheckedAt) : 'not yet'}` : ''}</div>
      ${needsLink ? `<div class="rel-warn">Couldn't find ${esc(r.artistName)} on ${catName()} for sure. <a href="#" onclick="openRelLinkArtist('${r.id}');return false;">Link the artist</a></div>` : ''}
    </div>
    <div class="lineup-actions rel-actions">
      ${relLinkBtn(r)}
      ${kind === 'dismissed' ? `<button class="btn btn-sm btn-ghost" onclick="relRestore('${r.id}')">Restore</button>` : `${roStartBtn(r)}<button class="icon-btn" title="Edit" onclick="openRelEdit('${r.id}')"><i class="ti ti-edit"></i></button>
      <button class="icon-btn" title="Dismiss" onclick="relDismiss('${r.id}')"><i class="ti ti-eye-off"></i></button>`}
    </div></div>${kind !== 'dismissed' ? roBlock(r, today) : ''}`;
}
function relReadyRow(r) {
  return `<div class="rel-row rel-ready">
    ${relCover(r.cover)}
    <div class="lineup-main">
      <div class="lineup-name">${esc(r.spotifyTitle || r.title)} <span class="rel-type">${esc(relTypeLabel(r.spotifyType || r.type))}</span> <span class="rel-new">On ${catName()}</span></div>
      <div class="lineup-meta">${esc(r.artistName)} · ${esc(RC.dateLabel(r.spotifyDate || r.date))}${r.totalTracks ? ` · ${r.totalTracks} track${r.totalTracks !== 1 ? 's' : ''}` : ''}${roReadyNote(r)}</div>
    </div>
    <div class="rel-actions">
      ${roSkipBtn(r)}
      <button class="btn btn-sm btn-ghost" onclick="relNotThis('${r.id}')">Not this one</button>
      ${srcOpenBtn('album', r.spotifyAlbumId)}
      <button class="btn btn-sm" onclick="reactToRelease('${r.spotifyAlbumId}')" title="Add its tracks to your listening session"><i class="ti ti-broadcast"></i> React</button>
      <button class="btn btn-sm btn-accent" onclick="addReleaseToLibrary('${r.id}')"><i class="ti ti-plus"></i> Add to library</button>
    </div></div>${roBlock(r, relToday())}`;
}
function relSuggestRow(r) {
  return `<div class="rel-row rel-suggest">
    <div class="lineup-main" style="flex:1">
      <div class="lineup-name">Is this ${esc(r.title)}? <span class="rel-type">${esc(r.artistName)}${r.rolloutOf ? ' · pre-release' : ''}</span></div>
      <div class="rel-options">${r.suggest.map((c, i) => `<div class="rel-option">${relCover(c.coverMd || c.cover)}
        <div class="lineup-main"><div class="lineup-name">${esc(c.title)} <span class="rel-type">${esc(relTypeLabel(c.type))}</span></div>
        <div class="lineup-meta">${esc(RC.dateLabel(c.releaseDate))}${c.totalTracks ? ` · ${c.totalTracks} tracks` : ''}</div></div>
        <button class="btn btn-sm" onclick="relPick('${r.id}',${i})">This one</button></div>`).join('')}</div>
    </div>
    <div class="rel-actions"><button class="btn btn-sm btn-ghost" onclick="relNoneOfThese('${r.id}')">None of these</button></div></div>`;
}
function relSpottedRow(s) {
  return `<div class="rel-row rel-ready">
    ${relCover(s.cover)}
    <div class="lineup-main">
      <div class="lineup-name">${esc(s.title)} <span class="rel-type">${esc(relTypeLabel(s.type))}</span> <span class="rel-new">Spotted</span></div>
      <div class="lineup-meta">${esc(s.artistName)} · ${esc(RC.dateLabel(s.date))}${s.totalTracks ? ` · ${s.totalTracks} tracks` : ''}</div>
    </div>
    <div class="rel-actions">
      <button class="btn btn-sm btn-ghost" onclick="spottedDismiss('${s.id}')">Dismiss</button>
      ${srcOpenBtn('album', s.spotifyAlbumId)}
      <button class="btn btn-sm" onclick="reactToRelease('${s.spotifyAlbumId}')" title="Add its tracks to your listening session"><i class="ti ti-broadcast"></i> React</button>
      <button class="btn btn-sm btn-accent" onclick="addSpottedToLibrary('${s.id}')"><i class="ti ti-plus"></i> Add to library</button>
    </div></div>`;
}
function relAddedRow(r) {
  const al = r.albumId ? db.albums.find(a => a.id === r.albumId) : null;
  return `<div class="rel-row" ${al ? `onclick="goArtist('${al.artistId}');goAlbum('${al.id}')" style="cursor:pointer"` : ''}>
    ${relCover(r.cover || al?.cover)}
    <div class="lineup-main"><div class="lineup-name">${esc(al?.title || r.title)} <span class="rel-type">${esc(relTypeLabel(r.spotifyType || r.type))}</span></div>
    <div class="lineup-meta">${esc(r.artistName)} · added ${esc(ago(r.addedAt))}${al ? (al.listened ? ' · listened' : ' · in your Backlog') : ''}${al?.score != null ? ' · ' + fmtScore(al.score) : ''}</div></div></div>`;
}

// ─── Quick add ────────────────────────────────────────────────────────────────
function renderQuickAdd() {
  const libOpts = [...db.artists].sort((a, b) => a.name.localeCompare(b.name)).map(a => `<option value="${esc(a.name)}"></option>`).join('');
  return `<div class="rel-qa">
    <div class="rel-qa-row">
      <div class="rel-qa-artist"><input type="text" id="qa-artist" list="qa-artists" placeholder="Artist — or paste a Spotify or Deezer link" autocomplete="off" oninput="qaArtistInput()" onpaste="qaPasteLink(event)"><datalist id="qa-artists">${libOpts}</datalist>
        <button class="icon-btn" title="Find on ${catName()}" onclick="qaFindSpotify()"><i class="ti ${catIcon()}"></i></button></div>
      <input type="text" id="qa-title" placeholder="Title" autocomplete="off">
      <select id="qa-type">${RC.TYPES.map(t => `<option value="${t}">${RC.TYPE_LABEL[t]}</option>`).join('')}</select>
      <input type="text" id="qa-date" placeholder="Date or TBA" autocomplete="off" oninput="qaDateHint()">
      <button class="btn btn-accent" onclick="quickAddRelease()"><i class="ti ti-plus"></i> Track</button>
    </div>
    <div class="rel-qa-row rel-qa-row2">
      <input type="text" id="qa-link" placeholder="Source link, or a Spotify / Deezer album or track link to fill everything in" autocomplete="off" oninput="qaLinkInput()" onpaste="setTimeout(qaLinkInput,0)">
      <select id="qa-partof" style="display:none" title="Part of a tracked project"></select>
      <input type="text" id="qa-notes" placeholder="Notes (optional)" autocomplete="off" onkeydown="if(event.key==='Enter')quickAddRelease()">
      <span class="rel-qa-hint" id="qa-hint"></span>
    </div>
    <div id="qa-sp"></div>
  </div>`;
}
function qaFields() { return ['artist', 'title', 'type', 'date', 'link', 'notes', 'partof'].reduce((o, k) => { const el = document.getElementById('qa-' + k); o[k] = el ? el.value : ''; return o; }, {}); }
function restoreQuickAdd() {
  roQaPartOf();
  if (!_rel.qa) return;
  for (const [k, v] of Object.entries(_rel.qa.fields || {})) { const el = document.getElementById('qa-' + k); if (el) el.value = v; }
  qaDateHint(); qaArtistInput(true);
}
function qaDateHint() {
  const el = document.getElementById('qa-hint'); if (!el) return;
  const raw = document.getElementById('qa-date').value, d = RC.parseDate(raw, relToday());
  const sp = _rel.qa?.spotify;
  const lib = db.artists.find(a => RC.normName(a.name) === RC.normName(document.getElementById('qa-artist').value));
  const who = sp ? `${catName()}: ${esc(sp.name)}` : lib ? `In your library${lib.spotifyId ? '' : ' (not linked to '+catName()+')'}` : document.getElementById('qa-artist').value.trim() ? 'New artist — tap the '+catName()+' icon to link it' : '';
  el.innerHTML = [who, raw.trim() ? (d === null ? `<span class="pm-bad">Date not understood</span>` : `→ ${esc(RC.dateLabel(d))}`) : ''].filter(Boolean).join(' · ');
}
function qaArtistInput(keep) {
  if (!keep && _rel.qa?.spotify && RC.normName(_rel.qa.spotify.name) !== RC.normName(document.getElementById('qa-artist').value)) _rel.qa.spotify = null;
  roQaPartOf();
  qaDateHint();
}
async function qaFindSpotify() {
  const q = document.getElementById('qa-artist').value.trim(); if (!q) return toast('Type an artist name first');
  const el = document.getElementById('qa-sp'); el.innerHTML = `<div class="search-loading">Searching ${catName()}…</div>`;
  const r = await window.api.spotifySearchArtist(q);
  if (!r.ok) { el.innerHTML = `<div class="search-loading">${esc(r.error || 'Search failed')}</div>`; return; }
  _rel.spResults = r.data;
  el.innerHTML = `<div class="spotify-results">${r.data.map((x, i) => `<div class="spotify-result" onclick="qaPickSpotify(${i})">
    <div class="sr-thumb round">${x.imageMd ? `<img src="${esc(x.imageMd)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
    <div class="sr-info"><div class="sr-title">${esc(x.name)}</div><div class="sr-meta">${(x.genres || []).slice(0, 2).map(esc).join(', ') || catName()+' artist'}</div></div></div>`).join('') || '<div class="search-loading">No results.</div>'}</div>`;
}
function qaPickSpotify(i) {
  const x = _rel.spResults[i]; if (!x) return;
  _rel.qa = _rel.qa || {}; _rel.qa.spotify = { id: x.spotifyId, name: x.name, image: x.imageMd || x.image || '' };
  document.getElementById('qa-artist').value = x.name;
  document.getElementById('qa-sp').innerHTML = '';
  qaDateHint(); document.getElementById('qa-title').focus();
}
// ─── Spotify link → fill the form ────────────────────────────────────────────
const SP_LINK = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(album|track)[/:]([A-Za-z0-9]{22})|deezer\.com\/(?:[a-z]{2}\/)?(album|track)\/\d+/;
function qaPasteLink(ev) {
  const txt = (ev.clipboardData || window.clipboardData)?.getData('text') || '';
  if (!SP_LINK.test(txt)) return; // ordinary artist name
  ev.preventDefault();
  document.getElementById('qa-link').value = txt.trim();
  qaLinkInput();
}
let _qaLinkSeq = 0;
async function qaLinkInput() {
  const url = document.getElementById('qa-link')?.value.trim() || '';
  if (!SP_LINK.test(url)) { if (_rel.qa) _rel.qa.spotifyAlbum = null; return; }
  if (_rel.qa?.spotifyAlbum?.url === url) return;
  const seq = ++_qaLinkSeq;
  const hint = document.getElementById('qa-hint'); if (hint) hint.textContent = 'Reading the link…';
  const r = await window.api.spotifyResolveLink(url);
  if (seq !== _qaLinkSeq) return;
  if (!r.ok) { if (hint) hint.innerHTML = `<span class="pm-bad">${esc(r.error || 'Could not read that link')}</span>`; return; }
  const d = r.data, a0 = d.artists[0] || { id: null, name: '' };
  const lib = db.artists.find(a => a.spotifyId && d.artists.some(x => x.id === a.spotifyId)) || db.artists.find(a => d.artists.some(x => RC.normName(x.name) === RC.normName(a.name)));
  const set = (k, v) => { const el = document.getElementById('qa-' + k); if (el) el.value = v; };
  set('artist', lib ? lib.name : a0.name);
  set('title', d.title);
  set('type', RC.TYPES.includes(d.type) ? d.type : 'other');
  set('date', d.precision === 'day' || d.precision === 'month' ? d.releaseDate : 'TBA');
  _rel.qa = _rel.qa || {};
  _rel.qa.spotify = lib?.spotifyId ? { id: lib.spotifyId, name: lib.name, image: lib.image || '' } : { id: a0.id, name: a0.name, image: '' };
  _rel.qa.spotifyAlbum = { url, ...d };
  qaDateHint();
  if (hint) hint.innerHTML = `Filled from ${srcName(d.albumId)}${d.trackTitle ? ` (track “${esc(d.trackTitle)}” is on this release)` : ''} · ${hint.innerHTML}`;
  document.getElementById('qa-title')?.focus();
}
function newTracked(fields) {
  return { id: uid(), artistName: '', artistId: null, spotifyArtistId: null, artistImage: '', title: '', type: 'single', date: '', sourceUrl: '', notes: '', status: 'announced', createdAt: new Date().toISOString(), ...fields };
}
async function quickAddRelease() {
  const f = qaFields();
  const artist = f.artist.trim(), title = f.title.trim();
  if (!artist) return toast('Add the artist');
  if (!title) return toast('Add the title');
  const date = RC.parseDate(f.date, relToday());
  if (date === null) return toast('Date not understood — use 2026-11-03, Nov 2026 or TBA');
  const sp = _rel.qa?.spotify;
  const spAl = _rel.qa?.spotifyAlbum && _rel.qa.spotifyAlbum.url === f.link.trim() ? _rel.qa.spotifyAlbum : null;
  const lib = (sp && db.artists.find(a => a.spotifyId === sp.id)) || db.artists.find(a => RC.normName(a.name) === RC.normName(artist));
  const dupe = trackedList().find(r => r.status !== 'dismissed' && RC.normName(r.artistName) === RC.normName(artist) && RC.normTitle(r.title) === RC.normTitle(title));
  if (dupe && !confirm(`${artist} – ${title} is already tracked. Add it again?`)) return;
  db.trackedReleases.push(newTracked({
    artistName: lib ? lib.name : (sp ? sp.name : artist), artistId: lib ? lib.id : null,
    spotifyArtistId: sp ? sp.id : (lib?.spotifyId || null), artistImage: sp?.image || '',
    title, type: f.type, date, sourceUrl: f.link.trim(), notes: f.notes.trim(),
    ...(f.partof && getRel(f.partof) ? { rolloutOf: f.partof, where: 'tba' } : {})
  }));
  // From a Spotify link and already out → ready to add straight away
  if (spAl && spAl.releaseDate && spAl.releaseDate.length === 10 && spAl.releaseDate <= relToday()) {
    applyMatch(db.trackedReleases.at(-1), { spotifyId: spAl.albumId, title: spAl.title, type: spAl.type, releaseDate: spAl.releaseDate, cover: spAl.cover });
  }
  _rel.qa = { fields: { artist: '', title: '', type: f.type, date: '', link: '', notes: '', partof: '' }, spotify: null, spotifyAlbum: null };
  await saveDb(); toast(db.trackedReleases.at(-1).status === 'on-spotify' ? `${title} is out — it's in Ready to add` : `Tracking ${title}`);
  rerenderReleases();
  setTimeout(() => document.getElementById('qa-artist')?.focus(), 0);
  if (RC.isDue(db.trackedReleases.at(-1), relToday())) checkReleases(false);
}

// ─── Edit, dismiss, link ─────────────────────────────────────────────────────
function openRelEdit(id) {
  const r = getRel(id); if (!r) return;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">Edit release</div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">Artist</label><input type="text" id="re-artist" value="${esc(r.artistName)}"></div>
        <div class="form-row"><label class="form-label">Title</label><input type="text" id="re-title" value="${esc(r.title)}"></div>
      </div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">Type</label><select id="re-type">${RC.TYPES.map(t => `<option value="${t}" ${t === r.type ? 'selected' : ''}>${RC.TYPE_LABEL[t]}</option>`).join('')}</select></div>
        <div class="form-row"><label class="form-label">Date</label><input type="text" id="re-date" value="${esc(r.date)}" placeholder="2026-11-03 · Nov 2026 · TBA"></div>
      </div>
      <div class="form-row"><label class="form-label">Source link</label><input type="text" id="re-link" value="${esc(r.sourceUrl || '')}"></div>
      <div class="form-row"><label class="form-label">Notes</label><input type="text" id="re-notes" value="${esc(r.notes || '')}"></div>
      ${roEditFields(r)}
      <div class="form-hint">${catName()} artist: ${r.spotifyArtistId || relArtist(r)?.spotifyId ? 'linked' : 'not linked'} · <a href="#" onclick="openRelLinkArtist('${r.id}');return false;">${r.spotifyArtistId ? 'change' : 'link'}</a></div>
      <div class="form-actions" style="justify-content:space-between;">
        <button class="btn btn-sm btn-danger" onclick="relDelete('${r.id}')"><i class="ti ti-trash"></i> Delete</button>
        <div style="display:flex;gap:8px;"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveRelEdit('${r.id}')">Save</button></div>
      </div>
    </div></div>`;
}
async function saveRelEdit(id) {
  const r = getRel(id); if (!r) return;
  const date = RC.parseDate(document.getElementById('re-date').value, relToday());
  if (date === null) return toast('Date not understood — use 2026-11-03, Nov 2026 or TBA');
  const newArtist = document.getElementById('re-artist').value.trim() || r.artistName;
  if (RC.normName(newArtist) !== RC.normName(r.artistName)) { r.artistId = null; r.spotifyArtistId = null; const lib = db.artists.find(a => RC.normName(a.name) === RC.normName(newArtist)); if (lib) { r.artistId = lib.id; r.spotifyArtistId = lib.spotifyId || null; } }
  const changedDate = date !== r.date, changedTitle = document.getElementById('re-title').value.trim() !== r.title;
  r.artistName = newArtist; r.title = document.getElementById('re-title').value.trim() || r.title;
  r.type = document.getElementById('re-type').value; r.date = date;
  r.sourceUrl = document.getElementById('re-link').value.trim(); r.notes = document.getElementById('re-notes').value.trim();
  if (!(await roApplyEdit(r))) return;
  if ((changedDate || changedTitle) && r.status === 'on-spotify') { clearMatch(r); }
  if (changedDate || changedTitle) { r.suggest = null; r.rejected = []; }
  await saveDb(); closeModal(); rerenderReleases();
}
function clearMatch(r) { r.status = 'announced'; ['spotifyAlbumId', 'spotifyTitle', 'spotifyType', 'spotifyDate', 'cover', 'totalTracks', 'matchedAt'].forEach(k => delete r[k]); }
async function relDelete(id) { if (!confirm('Delete this release from the tracker?')) return; roDetachChildren(id); db.trackedReleases = trackedList().filter(r => r.id !== id); await saveDb(); closeModal(); rerenderReleases(); }
async function relDismiss(id) { const r = getRel(id); r.prevStatus = r.status; r.status = 'dismissed'; await saveDb(); rerenderReleases(); toast(`Dismissed ${r.title}`); }
async function relRestore(id) { const r = getRel(id); r.status = r.prevStatus && r.prevStatus !== 'dismissed' ? r.prevStatus : 'announced'; await saveDb(); rerenderReleases(); }
async function relNotThis(id) {
  const r = getRel(id); r.rejected = [...(r.rejected || []), r.spotifyAlbumId]; clearMatch(r);
  await saveDb(); rerenderReleases(); toast('Got it — it will keep looking');
}
async function relPick(id, i) {
  const r = getRel(id), c = r.suggest[i]; applyMatch(r, c); r.suggest = null;
  await saveDb(); rerenderReleases();
}
async function relNoneOfThese(id) {
  const r = getRel(id); r.rejected = [...(r.rejected || []), ...r.suggest.map(c => c.spotifyId)]; r.suggest = null;
  await saveDb(); rerenderReleases();
}
function applyMatch(r, c) {
  r.status = 'on-spotify'; r.spotifyAlbumId = c.spotifyId; r.spotifyTitle = c.title; r.spotifyType = c.type;
  r.spotifyDate = c.releaseDate; r.cover = c.coverMd || c.cover || ''; r.totalTracks = c.totalTracks || null; r.matchedAt = new Date().toISOString();
}

function openRelLinkArtist(id) {
  const r = getRel(id); if (!r) return;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">Link ${esc(r.artistName)} to ${catName()}</div>
      <div class="lineup-add"><input type="search" id="rl-q" value="${esc(r.artistName)}" onkeydown="if(event.key==='Enter')relLinkSearch('${id}')"><button class="btn btn-accent" onclick="relLinkSearch('${id}')">Search</button></div>
      <div id="rl-res"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>
    </div></div>`;
  relLinkSearch(id);
}
async function relLinkSearch(id) {
  const q = document.getElementById('rl-q').value.trim(), el = document.getElementById('rl-res');
  el.innerHTML = `<div class="search-loading">Searching…</div>`;
  const res = await window.api.spotifySearchArtist(q);
  if (!res.ok) { el.innerHTML = `<div class="search-loading">${esc(res.error)}</div>`; return; }
  _rel.spResults = res.data;
  el.innerHTML = `<div class="spotify-results">${res.data.map((x, i) => `<div class="spotify-result" onclick="relLinkPick('${id}',${i})">
    <div class="sr-thumb round">${x.imageMd ? `<img src="${esc(x.imageMd)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
    <div class="sr-info"><div class="sr-title">${esc(x.name)}</div><div class="sr-meta">${(x.genres || []).slice(0, 2).map(esc).join(', ') || catName()+' artist'}</div></div></div>`).join('') || '<div class="search-loading">No results.</div>'}</div>`;
}
async function relLinkPick(id, i) {
  const r = getRel(id), x = _rel.spResults[i]; if (!r || !x) return;
  for (const o of trackedList()) if (o === r || (RC.normName(o.artistName) === RC.normName(r.artistName) && !o.spotifyArtistId)) { o.spotifyArtistId = x.spotifyId; o.artistImage = o.artistImage || x.imageMd || ''; o.needsLink = false; }
  await saveDb(); closeModal(); rerenderReleases(); toast(`Linked ${r.artistName}`);
  checkReleases(true);
}

// ─── Paste in bulk ────────────────────────────────────────────────────────────
let _relPaste = null;
function openRelPaste() {
  _relPaste = { rows: [] };
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:820px;">
      <div class="modal-title">Paste releases</div>
      <div class="form-hint" style="margin-bottom:8px;line-height:1.6;">One per line: <b>date artist - title (type)</b>. Dates like 2026-11-03, 3/11/2026, Nov 2026 or TBA. The type in brackets is optional: single, EP, mini album, album, repackage.</div>
      <textarea id="rp-text" rows="8" style="font-family:var(--mono);font-size:12px;" placeholder="2026-11-03 LE SSERAFIM - New Title (EP)&#10;Nov 2026 ILLIT - Something (single)&#10;TBA aespa - Next Album (album)" oninput="relPastePreview()"></textarea>
      <div id="rp-preview" style="margin-top:12px;"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" id="rp-go" onclick="relPasteImport()" disabled>Import</button></div>
    </div></div>`;
  setTimeout(() => document.getElementById('rp-text')?.focus(), 0);
}
const relPastePreview = rdebounce(() => {
  const txt = document.getElementById('rp-text')?.value || '';
  const rows = RC.parsePaste(txt, db.artists, relToday());
  rows.forEach(r => { if (!r.error) r.dup = trackedList().some(t => t.status !== 'dismissed' && RC.normName(t.artistName) === RC.normName(r.artistName) && RC.normTitle(t.title) === RC.normTitle(r.title)); });
  _relPaste.rows = rows;
  const ok = rows.filter(r => !r.error && !r.dup);
  const el = document.getElementById('rp-preview');
  if (!rows.length) { el.innerHTML = ''; document.getElementById('rp-go').disabled = true; return; }
  el.innerHTML = `<div class="pm-summary">${ok.length} of ${rows.length} lines ready${rows.filter(r => r.error).length ? ` · ${rows.filter(r => r.error).length} with problems (skipped)` : ''}</div>
    <div class="pm-table-wrap"><table class="tt-table pm-table"><tr><th>#</th><th>Date</th><th>Artist</th><th>Title</th><th>Type</th><th>Status</th></tr>
    ${rows.map(r => `<tr class="${r.error ? 'pm-row-bad' : ''}"><td>${r.line}</td><td>${r.date === null ? '—' : esc(RC.dateLabel(r.date))}</td><td>${esc(r.artistName || r.raw)}</td><td>${esc(r.title)}</td><td>${esc(r.type ? RC.TYPE_LABEL[r.type] : '—')}</td>
      <td>${r.error ? `<span class="pm-bad">${esc(r.error)}</span>` : r.dup ? '<span class="pm-muted">Already tracked — skipped</span>' : r.artistId ? '<span class="pm-ok">In library</span>' : '<span class="pm-new">New artist</span>'}</td></tr>`).join('')}
    </table></div>`;
  const go = document.getElementById('rp-go'); go.disabled = !ok.length; go.textContent = ok.length ? `Import ${ok.length}` : 'Import';
}, 200);
async function relPasteImport() {
  const ok = _relPaste.rows.filter(r => !r.error && !r.dup); if (!ok.length) return;
  for (const r of ok) {
    const lib = r.artistId ? getArtist(r.artistId) : null;
    db.trackedReleases.push(newTracked({ artistName: lib ? lib.name : r.artistName, artistId: r.artistId, spotifyArtistId: lib?.spotifyId || null, title: r.title, type: r.type || 'single', date: r.date }));
  }
  await saveDb(); closeModal(); rerenderReleases(); toast(`Tracking ${ok.length} release${ok.length !== 1 ? 's' : ''}`);
  checkReleases(false);
}

// ─── Spotify check ───────────────────────────────────────────────────────────
async function resolveSpotifyArtist(name) {
  const r = await window.api.spotifySearchArtist(name);
  if (!r.ok) throw new Error(r.error || catName()+' search failed');
  const exact = r.data.filter(x => RC.normName(x.name) === RC.normName(name));
  return exact.length === 1 ? exact[0] : null;
}
async function checkReleases(manual) {
  if (_rel.checking) return;
  _rel.checking = true; _rel.error = null; if (state.tab === 'releases') rerenderReleases();
  const today = relToday(), now = new Date().toISOString();
  let newlyReady = 0, newlySpotted = 0;
  try {
    reconcileReleases();
    const due = trackedList().filter(r => RC.isDue(r, today));
    // group by artist so each artist costs one Spotify request
    const groups = new Map();
    for (const r of due) {
      const key = relSpotifyArtistId(r) || 'name:' + RC.normName(r.artistName);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const latestCache = new Map(), locked = new Set();   // locked: linked to Spotify, but there's no key now
    const canRead = (id, name) => { const ok = isDz(id) || hasSpotifyKey(); if (!ok) locked.add(name); return ok; };
    const latest = async id => { if (!latestCache.has(id)) { const res = await window.api.spotifyArtistLatest(id); if (!res.ok) throw new Error(res.error); latestCache.set(id, res.data); } return latestCache.get(id); };
    for (const [key, rels] of groups) {
      let spId = key.startsWith('name:') ? null : key;
      if (!spId) {
        if (!manual && rels.every(r => r.needsLink)) continue; // retried on Check now or after linking
        const hit = await resolveSpotifyArtist(rels[0].artistName);
        if (!hit) { rels.forEach(r => { r.needsLink = true; r.lastCheckedAt = now; }); continue; }
        spId = hit.spotifyId; rels.forEach(r => { r.spotifyArtistId = spId; r.artistImage = r.artistImage || hit.imageMd || ''; r.needsLink = false; });
      }
      if (!canRead(spId, rels[0].artistName)) continue;
      const cands = await latest(spId);
      // pre-releases first, so their Spotify releases are claimed before the project looks
      rels.sort((a, b) => (b.rolloutOf ? 1 : 0) - (a.rolloutOf ? 1 : 0));
      for (const r of rels) {
        r.lastCheckedAt = now;
        const role = roRole(r);
        const claimed = new Set(role ? roFamily(r).filter(x => x !== r && x.spotifyAlbumId && x.status !== 'dismissed').map(x => x.spotifyAlbumId) : []);
        const pool = cands.filter(c => !(r.rejected || []).includes(c.spotifyId) && !claimed.has(c.spotifyId));
        const lib = pool.find(c => libAlbumBySpotify(c.spotifyId) && RC.matchRelease(r, [c], { role }).result === 'match');
        if (lib) { applyMatch(r, lib); r.status = 'added'; r.albumId = libAlbumBySpotify(lib.spotifyId).id; r.addedAt = now; continue; }
        const m = RC.matchRelease(r, pool, { role });
        if (m.result === 'match') { applyMatch(r, m.match); r.suggest = null; newlyReady++; }
        else if (m.result === 'ambiguous') { const had = (r.suggest || []).length; r.suggest = m.options.slice(0, 4); if (!had) newlyReady++; }
        else r.suggest = null;
      }
    }
    await roResolveProjects(now);
    // watched artists: at most every 6 hours unless you press Check now
    for (const w of db.watchedArtists || []) {
      if (!manual && w.lastCheckedAt && Date.now() - Date.parse(w.lastCheckedAt) < WATCH_INTERVAL_MS) continue;
      if (!canRead(w.spotifyArtistId, w.name)) continue;
      const cands = await latest(w.spotifyArtistId);
      const known = new Set([...(w.seenAlbumIds || []), ...trackedList().map(r => r.spotifyAlbumId).filter(Boolean), ...db.albums.map(a => a.spotifyId).filter(Boolean), ...(db.spottedReleases || []).map(s => s.spotifyAlbumId)]);
      for (const c of RC.spotted(cands, known, RC.addDays((w.addedAt || now).slice(0, 10), -14))) {
        db.spottedReleases.push({ id: uid(), watchedArtistId: w.id, artistName: w.name, spotifyArtistId: w.spotifyArtistId, spotifyAlbumId: c.spotifyId, title: c.title, type: c.type, date: c.releaseDate, cover: c.coverMd || c.cover || '', totalTracks: c.totalTracks, status: 'new', foundAt: now });
        newlySpotted++;
      }
      w.seenAlbumIds = [...new Set([...(w.seenAlbumIds || []), ...cands.map(c => c.spotifyId)])];
      w.lastCheckedAt = now;
    }
    _rel.lastCheck = now;
    const bits = [];
    if (newlyReady) bits.push(`${newlyReady} release${newlyReady !== 1 ? 's are' : ' is'} now on ${catName()}`);
    if (newlySpotted) bits.push(`${newlySpotted} new from artists you watch`);
    if (locked.size) bits.push(`${locked.size} artist${locked.size !== 1 ? 's' : ''} skipped — linked to Spotify, which needs your key`);
    _rel.banner = bits.join(' · ') || (manual ? 'Nothing new' : null);
    await saveDb();
  } catch (e) {
    _rel.error = e.message || String(e);
    await saveDb();
  } finally {
    _rel.checking = false;
    rerenderReleases();
  }
}

// ─── Add to library ──────────────────────────────────────────────────────────
async function libraryAddSpotifyAlbum({ spotifyAlbumId, spotifyArtistId, artistName, artistId, artistImage, typeHint }) {
  const existing = libAlbumBySpotify(spotifyAlbumId);
  if (existing) return { album: existing, created: false };
  const res = await window.api.spotifyGetAlbum(spotifyAlbumId);
  if (!res.ok) throw new Error(res.error || 'Could not load the release from '+catName());
  const sa = res.data;
  let artist = (artistId && getArtist(artistId))
    || (spotifyArtistId && db.artists.find(a => a.spotifyId === spotifyArtistId))
    || db.artists.find(a => RC.normName(a.name) === RC.normName(artistName));
  let newArtist = false;
  if (!artist) {
    artist = { id: uid(), name: artistName, kind: 'group', image: artistImage || '', debut: null, label: '', country: '', tags: [], members: [], spotifyId: spotifyArtistId || null };
    db.artists.push(artist); newArtist = true;
  } else if (!artist.spotifyId && spotifyArtistId) artist.spotifyId = spotifyArtistId;
  const album = {
    id: uid(), artistId: artist.id, title: sa.title, year: parseInt(sa.year) || new Date().getFullYear(),
    type: typeHint === 'repackage' ? 'repackage' : sa.type, score: null, note: '', cover: sa.cover || '',
    listened: false, standoutMembers: [], spotifyUri: sa.spotifyUri, spotifyUrl: sa.spotifyUrl, spotifyId: sa.spotifyId, releaseDate: sa.releaseDate || null
  };
  db.albums.push(album);
  for (const t of sa.tracks) db.tracks.push({ id: uid(), albumId: album.id, title: t.title, num: t.num, score: null, standout: false, standoutMembers: [], spotifyUri: t.spotifyUri, spotifyUrl: t.spotifyUrl, spotifyId: t.spotifyId, durationMs: t.durationMs });
  return { album, created: true, newArtist, artist };
}
function addReleaseToLibrary(id) {
  const r = getRel(id); if (!r?.spotifyAlbumId) return;
  openLibraryAdd({
    spotifyAlbumId: r.spotifyAlbumId, typeHint: r.type,
    who: { artistId: r.artistId || null, spotifyArtistId: relSpotifyArtistId(r), artistName: r.artistName },
    onAdded: async out => {
      r.status = 'added'; r.albumId = out.album.id; r.artistId = out.album.artistId; r.addedAt = new Date().toISOString();
      await saveDb(); rerenderReleases();
    }
  });
}
function addSpottedToLibrary(id) {
  const s = (db.spottedReleases || []).find(x => x.id === id); if (!s) return;
  const w = (db.watchedArtists || []).find(x => x.id === s.watchedArtistId);
  openLibraryAdd({
    spotifyAlbumId: s.spotifyAlbumId,
    who: { artistId: w?.artistId || null, spotifyArtistId: s.spotifyArtistId, artistName: s.artistName },
    onAdded: async out => {
      s.status = 'added'; s.albumId = out.album.id;
      if (w && !w.artistId) w.artistId = out.album.artistId;
      await saveDb(); rerenderReleases();
    }
  });
}
async function spottedDismiss(id) { const s = db.spottedReleases.find(x => x.id === id); s.status = 'dismissed'; await saveDb(); rerenderReleases(); }

// ─── Watching artists ────────────────────────────────────────────────────────
// One watch list (db.watchedArtists), keyed by Spotify artist ID: watching is a
// Spotify check, so an artist must be linked to Spotify to be watched.
function watchFor(spotifyArtistId) { return spotifyArtistId ? (db.watchedArtists || []).find(w => w.spotifyArtistId === spotifyArtistId) : null; }
function artistWatch(a) { return a && a.spotifyId ? watchFor(a.spotifyId) : null; }
// Re-draw whatever is on screen that shows watch state
function watchRerender() {
  rerenderReleases();
  if (state.tab === 'artists' && !state.artistId && typeof renderArtistResults === 'function' && document.getElementById('artists-results')) { const y = window.scrollY; renderArtistResults(); window.scrollTo(0, y); }
}
// Watches made before the Artists-page toggle may lack the library link
function linkWatchesToLibrary() {
  let changed = false;
  for (const w of db.watchedArtists || []) {
    if (w.artistId && getArtist(w.artistId)) continue;
    const a = db.artists.find(x => x.spotifyId && x.spotifyId === w.spotifyArtistId);
    if (a) { w.artistId = a.id; changed = true; } else if (w.artistId) { w.artistId = null; changed = true; }
  }
  return changed;
}
async function toggleWatchArtist(artistId) {
  const a = getArtist(artistId); if (!a) return;
  if (!a.spotifyId) { toast(`Link ${a.name} to ${catName()} first — watching checks ${catName()}`); openModal('linkArtist', a.id); return; }
  const w = watchFor(a.spotifyId);
  if (w) return unwatch(w.id);
  await startWatching({ name: a.name, spotifyArtistId: a.spotifyId, artistId: a.id });
}
// Seed with what's already out, so only releases from now on are "spotted"
async function newWatch({ name, spotifyArtistId, artistId }) {
  const w = { id: uid(), name, spotifyArtistId, artistId: artistId || null, seenAlbumIds: [], addedAt: new Date().toISOString(), lastCheckedAt: null };
  const res = await window.api.spotifyArtistLatest(spotifyArtistId);
  if (res.ok) { w.seenAlbumIds = res.data.map(c => c.spotifyId); w.lastCheckedAt = new Date().toISOString(); }
  return { w, baseline: res.ok };
}
async function startWatching({ name, spotifyArtistId, artistId }) {
  if (watchFor(spotifyArtistId)) return;
  const { w, baseline } = await newWatch({ name, spotifyArtistId, artistId });
  if (watchFor(spotifyArtistId)) return; // double click while the baseline loaded
  db.watchedArtists.push(w);
  await saveDb(); toast(baseline ? `Watching ${name}` : `Watching ${name} — couldn't reach ${catName()}, the baseline is set on the next check`);
  watchRerender();
}
// Several library artists at once (Artists page multi-select)
async function watchMany(artistIds) {
  const arts = artistIds.map(getArtist).filter(Boolean);
  const unlinked = arts.filter(a => !a.spotifyId);
  const already = arts.filter(a => a.spotifyId && watchFor(a.spotifyId));
  const todo = arts.filter(a => a.spotifyId && !watchFor(a.spotifyId));
  let noBase = 0;
  for (let i = 0; i < todo.length; i++) {
    const a = todo[i];
    if (todo.length > 1) toast(`Watching… ${i + 1} / ${todo.length}`, 60000);
    if (watchFor(a.spotifyId)) continue;
    const { w, baseline } = await newWatch({ name: a.name, spotifyArtistId: a.spotifyId, artistId: a.id });
    if (!baseline) noBase++;
    db.watchedArtists.push(w);
  }
  if (todo.length) await saveDb();
  const bits = [todo.length ? `Watching ${todo.length === 1 ? todo[0].name : todo.length + ' artists'}` : 'Nothing new to watch'];
  if (already.length) bits.push(`${already.length} already watched`);
  if (unlinked.length) bits.push(`${unlinked.length} skipped — not linked to ${catName()}`);
  if (noBase) bits.push(`${noBase} baseline${noBase !== 1 ? 's' : ''} set on next check`);
  toast(bits.join(' · '), unlinked.length || noBase ? 5000 : 3000);
  watchRerender();
}
async function unwatch(id) {
  const w = (db.watchedArtists || []).find(x => x.id === id); if (!w) return;
  const pending = (db.spottedReleases || []).filter(s => s.status === 'new' && s.watchedArtistId === id);
  if (pending.length && !confirm(`${w.name} has ${pending.length} spotted release${pending.length !== 1 ? 's' : ''} waiting in Ready to add.\n\nOK — stop watching and keep ${pending.length !== 1 ? 'them' : 'it'}\nCancel — keep watching`)) return;
  db.watchedArtists = db.watchedArtists.filter(x => x !== w);
  await saveDb(); toast(`Stopped watching ${w.name}`); watchRerender();
}
function renderWatched() {
  const ws = [...(db.watchedArtists || [])].sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="rel-sec"><div class="section-label">05 / Watching · ${ws.length}</div>
    <div class="rel-empty" style="margin-bottom:8px;">Watched artists' new ${catName()} releases show up under Ready to add, even ones you didn't type in. Checked at most every 6 hours, or with Check now. You can also watch from the Artists page.</div>
    <div class="rel-watch-add"><input type="text" id="rw-q" placeholder="Watch an artist…" autocomplete="off" oninput="watchLibSuggest()" onkeydown="if(event.key==='Enter')watchEnter()"><button class="btn btn-sm" onclick="watchSearch()" title="Search ${catName()}"><i class="ti ti-brand-spotify"></i> Find</button></div>
    <div id="rw-res"></div>
    <div class="rel-watch">${ws.map(w => { const a = w.artistId ? getArtist(w.artistId) : null; return `<span class="rel-watch-chip" title="${esc(w.name)}">${a ? `<span class="rel-watch-name rel-artist-link" onclick="goArtist('${a.id}')">${esc(w.name)}</span>` : `<span class="rel-watch-name">${esc(w.name)}</span>`}<button class="icon-btn" title="Stop watching" onclick="unwatch('${w.id}')"><i class="ti ti-x"></i></button></span>`; }).join('')}</div></div>`;
}
function watchLibMatches(q) {
  const n = RC.normName(q); if (!n) return [];
  return db.artists.filter(a => RC.normName(a.name).includes(n))
    .sort((a, b) => (RC.normName(a.name).startsWith(n) ? 0 : 1) - (RC.normName(b.name).startsWith(n) ? 0 : 1) || a.name.localeCompare(b.name)).slice(0, 8);
}
// Library artists first, as you type — no Spotify search needed for them
function watchLibSuggest() {
  const q = document.getElementById('rw-q')?.value.trim() || '', el = document.getElementById('rw-res'); if (!el) return;
  const hits = watchLibMatches(q);
  if (!hits.length) { el.innerHTML = q ? `<div class="rel-empty" style="margin-top:6px;">Not in your library — press Find to search ${catName()}.</div>` : ''; return; }
  el.innerHTML = `<div class="spotify-results">${hits.map(a => { const w = artistWatch(a);
    return `<div class="spotify-result ${w ? 'is-dup' : ''}" onclick="${w ? '' : `watchLibPick('${a.id}')`}">
    <div class="sr-thumb round">${a.image ? `<img src="${esc(a.image)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
    <div class="sr-info"><div class="sr-title">${esc(a.name)}</div><div class="sr-meta">${w ? 'already watching' : a.spotifyId ? 'In your library' : 'In your library · not linked to '+catName()+' — click to link'}</div></div></div>`; }).join('')}</div>`;
}
async function watchLibPick(artistId) {
  const a = getArtist(artistId); if (!a) return;
  const inp = document.getElementById('rw-q'); if (inp) inp.value = '';
  const el = document.getElementById('rw-res'); if (el) el.innerHTML = '';
  await toggleWatchArtist(a.id);
}
// Enter: an exact library name watches straight away, otherwise search Spotify
function watchEnter() {
  const q = document.getElementById('rw-q').value.trim(); if (!q) return;
  const exact = db.artists.filter(a => RC.normName(a.name) === RC.normName(q));
  if (exact.length === 1 && !artistWatch(exact[0])) return watchLibPick(exact[0].id);
  watchSearch();
}
async function watchSearch() {
  const q = document.getElementById('rw-q').value.trim(); if (!q) return;
  const el = document.getElementById('rw-res'); el.innerHTML = `<div class="search-loading">Searching ${catName()}…</div>`;
  const r = await window.api.spotifySearchArtist(q);
  if (!r.ok) { el.innerHTML = `<div class="search-loading">${esc(r.error)}</div>`; return; }
  _rel.spResults = r.data;
  el.innerHTML = `<div class="spotify-results">${r.data.map((x, i) => `<div class="spotify-result ${watchFor(x.spotifyId) ? 'is-dup' : ''}" onclick="${watchFor(x.spotifyId) ? '' : `watchPick(${i})`}">
    <div class="sr-thumb round">${x.imageMd ? `<img src="${esc(x.imageMd)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
    <div class="sr-info"><div class="sr-title">${esc(x.name)}</div><div class="sr-meta">${watchFor(x.spotifyId) ? 'already watching' : db.artists.some(a => a.spotifyId === x.spotifyId) ? 'In your library' : (x.genres || []).slice(0, 2).map(esc).join(', ') || 'Spotify artist'}</div></div></div>`).join('') || '<div class="search-loading">No results.</div>'}</div>`;
}
async function watchPick(i) {
  const x = _rel.spResults[i]; if (!x) return;
  const lib = db.artists.find(a => a.spotifyId === x.spotifyId) || db.artists.find(a => !a.spotifyId && RC.normName(a.name) === RC.normName(x.name));
  await startWatching({ name: lib?.spotifyId ? lib.name : x.name, spotifyArtistId: x.spotifyId, artistId: lib?.id });
}

// ─── Artist page strip ───────────────────────────────────────────────────────
function artistTrackedReleases(a) {
  return trackedList().filter(r => !['added', 'dismissed', 'on-project'].includes(r.status) && (r.artistId === a.id || (a.spotifyId && r.spotifyArtistId === a.spotifyId) || RC.normName(r.artistName) === RC.normName(a.name)))
    .sort((x, y) => RC.sortKey(x).localeCompare(RC.sortKey(y)));
}
function renderArtistReleaseStrip(a) {
  const list = artistTrackedReleases(a), today = relToday(), gigs = gigsUpcomingFor(a.id);
  const w = artistWatch(a);
  return `<div class="rel-strip">
    <span class="rel-strip-label">Upcoming</span>
    ${gigs.map(g => `<span class="rel-strip-chip is-gig" onclick="goGig('${g.id}')"><i class="ti ti-ticket"></i> ${esc(gigDate(g.date))} · ${esc(gigPlace(g) || 'Gig')}</span>`).join('')}
    ${list.map(r => { const b = RC.bucket(r, today); return `<span class="rel-strip-chip ${b === 'ready' ? 'is-ready' : ''}" onclick="switchTab('releases')">${esc(RC.dateLabel(r.date))} · ${esc(r.title)} <span class="rel-type">${esc(relTypeLabel(r.type))}</span>${b === 'ready' ? ' <span class="rel-new">On '+catName()+'</span>' : b === 'out' ? ' <span class="rel-type">out</span>' : ''}</span>`; }).join('') || (gigs.length ? '' : '<span class="rel-strip-none">Nothing tracked</span>')}
    <span class="rel-strip-actions">
      <button class="btn btn-sm btn-ghost" onclick="trackForArtist('${a.id}')"><i class="ti ti-plus"></i> Track a release</button>
      <button class="btn btn-sm ${w ? 'is-on' : 'btn-ghost'}" onclick="toggleWatchArtist('${a.id}')" title="${w ? 'Stop watching for new releases' : a.spotifyId ? 'Watch for new releases on '+catName()+'' : 'Link to '+catName()+' to watch for new releases'}"><i class="ti ti-eye"></i> ${w ? 'Watching' : 'Watch releases'}</button>
    </span></div>`;
}
function trackForArtist(artistId) {
  const a = getArtist(artistId);
  _rel.qa = { fields: { artist: a.name, title: '', type: 'single', date: '', link: '', notes: '' }, spotify: a.spotifyId ? { id: a.spotifyId, name: a.name, image: a.image || '' } : null };
  switchTab('releases');
  setTimeout(() => document.getElementById('qa-title')?.focus(), 0);
}
