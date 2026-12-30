/* RUNOUT — Rollouts: pre-releases and a promo schedule attached to a tracked
   project (EP/album). Pre-releases are ordinary tracked releases with
   rolloutOf = <project id>; promo items live on the project as r.promo.
   Classic script sharing the page's globals (RC = window.RelCore from releases.js).
   Loaded before the main inline script: definitions only. */

const _ro = { showAllPromo: new Set(), promoRows: [] };
const RO_WHERE = { tba: 'Not announced', spotify: 'Spotify', youtube: 'YouTube only' };
const RO_OPEN = ['announced', 'youtube'];

// ─── Structure ───────────────────────────────────────────────────────────────
function roParent(r) { return r && r.rolloutOf ? getRel(r.rolloutOf) || null : null; }
function roChildren(p) { return trackedList().filter(c => c.rolloutOf === p.id && c.status !== 'dismissed'); }
function roFamily(r) { const p = roParent(r) || r; return [p, ...roChildren(p)]; }
function roRole(r) { return r.rolloutOf ? 'pre' : roChildren(r).length ? 'project' : undefined; }
// A pre-release is shown inside its project's card while the project is still being tracked.
function roIsNested(r) { const p = roParent(r); return !!p && !['dismissed', 'added'].includes(p.status) && r.status !== 'dismissed'; }
function roHasBlock(p) { return !p.rolloutOf && (roChildren(p).length > 0 || (p.promo || []).length > 0); }
function roProjectLabel(p) { return p ? `${p.title} ${relTypeLabel(p.type)}` : ''; }
// Where an upcoming rollout sorts: its nearest open step (a pre-release this week pulls the card up)
function roSortItem(p, today) {
  const items = [p, ...roChildren(p).filter(c => RC.bucket(c, today) === 'upcoming')];
  return items.sort((a, b) => RC.sortKey(a).localeCompare(RC.sortKey(b)))[0];
}

// ─── Resolving pre-releases against the project's tracklist ─────────────────
function roLibTracks(p) {
  const al = p.albumId ? db.albums.find(a => a.id === p.albumId) : libAlbumBySpotify(p.spotifyAlbumId);
  return al ? db.tracks.filter(t => t.albumId === al.id) : null;
}
function roResolveFrom(p, tracks, now) {
  let n = 0;
  for (const c of roChildren(p)) {
    if (!RO_OPEN.includes(c.status)) continue;
    const t = RC.trackOnProject(c.title, tracks);
    if (t) { c.status = 'on-project'; c.suggest = null; c.projectTrack = t.title; c.resolvedAt = now || new Date().toISOString(); n++; }
  }
  return n;
}
// No network: project already in the library, or a YouTube-only plan whose date passed
function roReconcile(today) {
  let changed = false;
  for (const c of trackedList()) {
    if (c.rolloutOf && c.status === 'announced' && c.where === 'youtube' && RC.isOut(c, today)) { c.status = 'youtube'; changed = true; }
  }
  for (const p of trackedList()) {
    if (p.rolloutOf || p.status !== 'added') continue;
    const tr = roLibTracks(p);
    if (tr && roResolveFrom(p, tr)) changed = true;
  }
  return changed;
}
// During a Spotify check: projects that just landed → fetch their tracklists once
async function roResolveProjects(now) {
  const cache = new Map();
  for (const p of trackedList()) {
    if (p.rolloutOf || !p.spotifyAlbumId || !['on-spotify', 'added'].includes(p.status)) continue;
    if (!roChildren(p).some(c => RO_OPEN.includes(c.status))) continue;
    let tracks = roLibTracks(p);
    if (!tracks) {
      if (!cache.has(p.spotifyAlbumId)) {
        const res = await window.api.spotifyGetAlbum(p.spotifyAlbumId);
        cache.set(p.spotifyAlbumId, res.ok ? res.data.tracks : null);
      }
      tracks = cache.get(p.spotifyAlbumId);
    }
    if (tracks) roResolveFrom(p, tracks, now);
  }
}

// ─── Card block (under a project row) ───────────────────────────────────────
function roDateShort(iso) {
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + iso.slice(8, 10) + '.' + iso.slice(5, 7);
}
function roChildState(c, today) {
  const out = RC.isOut(c, today);
  const d = RC.daysTo(c, today);
  const when = d == null ? '' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : d > 0 ? `in ${d} days` : `${-d} day${d === -1 ? '' : 's'} ago`;
  const lib = c.albumId ? db.albums.find(a => a.id === c.albumId) : null;
  const p = roParent(c);
  switch (c.status) {
    case 'on-spotify': return { dot: 'ready', text: 'On '+catName()+' · in Ready to add', when };
    case 'added': return { dot: 'done', text: lib ? `In your library` : 'Added', when, link: lib ? `goArtist('${lib.artistId}');goAlbum('${lib.id}')` : '' };
    case 'on-project': {
      const al = p && (p.albumId ? db.albums.find(a => a.id === p.albumId) : libAlbumBySpotify(p.spotifyAlbumId));
      return { dot: 'done', text: `On the ${relTypeLabel(p?.type || 'ep')}${c.skippedSingle ? ' · single skipped' : ''}`, when, link: al ? `goArtist('${al.artistId}');goAlbum('${al.id}')` : '' };
    }
    case 'youtube': return { dot: 'yt', text: 'Out · YouTube only', when };
  }
  if ((c.suggest || []).length) return { dot: 'ready', text: 'Possible match in Ready to add', when };
  if (out) return { dot: 'out', text: c.where === 'spotify' ? 'Out · not on '+catName()+' yet' : 'Out · not on '+catName()+' — YouTube only?', when, askYt: c.where !== 'spotify' };
  return { dot: 'up', text: `Where: ${RO_WHERE[c.where || 'tba']}`, when };
}
function roChildRow(c, today) {
  const s = roChildState(c, today);
  const thumb = c.ytThumb ? `<img class="ro-thumb" src="${esc(c.ytThumb)}" alt="" onerror="this.remove()">` : '';
  return `<div class="ro-item ro-${s.dot}">
    <span class="ro-dot"></span>
    <div class="ro-when"><div>${esc(RC.dateLabel(c.date))}</div><div class="ro-sub">${esc(s.when)}</div></div>
    <div class="ro-main">
      <div class="ro-title">${thumb}${esc(c.title)} <span class="rel-type">Pre-release</span></div>
      <div class="ro-meta">${s.link ? `<a href="#" onclick="${s.link};return false;">${esc(s.text)}</a>` : esc(s.text)}${c.notes ? ' · ' + esc(c.notes) : ''}</div>
    </div>
    <div class="rel-actions">
      ${c.ytUrl ? `<button class="icon-btn ro-yt" title="${esc(c.ytTitle || 'Open on YouTube')}" onclick="window.api.openExternal(${jsArg(c.ytUrl)})"><i class="ti ti-brand-youtube"></i></button>` : ''}
      ${s.askYt ? `<button class="btn btn-sm btn-ghost" onclick="roMarkYouTube('${c.id}')"><i class="ti ti-brand-youtube"></i> YouTube only</button>` : ''}
      <button class="icon-btn" title="Edit" onclick="openRelEdit('${c.id}')"><i class="ti ti-edit"></i></button>
    </div></div>`;
}
function roPromoHtml(p, today) {
  const items = [...(p.promo || [])].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  if (!items.length) return '';
  const seen = items.filter(i => i.seen).length;
  let shown = items;
  const all = _ro.showAllPromo.has(p.id);
  if (!all && items.length > 6) {
    let k = items.findIndex(i => i.date >= today); if (k < 0) k = items.length;
    const from = Math.max(0, Math.min(k - 2, items.length - 6));
    shown = items.slice(from, from + 6);
  }
  return `<div class="ro-promo">
    <div class="ro-promo-hd">Promo · ${seen} of ${items.length} seen${items.length > 6 ? ` · <a href="#" onclick="roTogglePromoAll('${p.id}');return false;">${all ? 'Show fewer' : `Show all ${items.length}`}</a>` : ''}</div>
    ${shown.map(i => {
      const cls = i.seen ? 'is-seen' : i.date === today ? 'is-today' : i.date < today ? 'is-past' : '';
      return `<div class="ro-promo-row ${cls}">
        <span class="ro-promo-date">${esc(roDateShort(i.date))}</span>
        <span class="ro-promo-time">${esc(i.time || '')}</span>
        <span class="ro-promo-label">${esc(i.label)}</span>
        ${i.url ? `<button class="icon-btn" title="${esc(i.url)}" onclick="window.api.openExternal(${jsArg(i.url)})"><i class="ti ti-external-link"></i></button>` : '<span></span>'}
        <button class="icon-btn ro-seen" title="${i.seen ? 'Seen — click to undo' : 'Mark as seen'}" onclick="roPromoSeen('${p.id}','${i.id}')"><i class="ti ${i.seen ? 'ti-eye-check' : 'ti-eye'}"></i></button>
        <button class="icon-btn ro-del" title="Remove" onclick="roPromoDelete('${p.id}','${i.id}')"><i class="ti ti-x"></i></button>
      </div>`;
    }).join('')}
  </div>`;
}
function roBlock(p, today) {
  if (!roHasBlock(p)) return '';
  const kids = roChildren(p).sort((a, b) => RC.sortKey(a).localeCompare(RC.sortKey(b)));
  return `<div class="ro-block">
    ${kids.length ? `<div class="ro-items">${kids.map(c => roChildRow(c, today)).join('')}
      <div class="ro-item ro-project"><span class="ro-dot"></span><div class="ro-when"><div>${esc(RC.dateLabel(p.date))}</div></div><div class="ro-main"><div class="ro-title">${esc(p.title)} <span class="rel-type">${esc(relTypeLabel(p.type))}</span></div></div></div></div>` : ''}
    ${roPromoHtml(p, today)}
    <div class="ro-foot"><button class="btn btn-sm btn-ghost" onclick="roOpenPre('${p.id}')"><i class="ti ti-plus"></i> Pre-release</button><button class="btn btn-sm btn-ghost" onclick="roOpenPromo('${p.id}')"><i class="ti ti-calendar-plus"></i> Promo</button></div>
  </div>`;
}
// Small button on project rows that have no rollout yet
function roStartBtn(r) {
  if (r.rolloutOf || roHasBlock(r) || r.status === 'dismissed') return '';
  return `<button class="icon-btn" title="Add a pre-release or promo schedule" onclick="roChooser('${r.id}')"><i class="ti ti-timeline"></i></button>`;
}
function roReadyNote(r) {
  const p = roParent(r); if (!p) return '';
  return ` · pre-release of ${esc(roProjectLabel(p))}`;
}
function roSkipBtn(r) {
  const p = roParent(r); if (!p) return '';
  return `<button class="btn btn-sm btn-ghost" onclick="roSkipSingle('${r.id}')" title="Don't add the single — rate the track on the ${esc(relTypeLabel(p.type))} instead">Skip, it's on the ${esc(relTypeLabel(p.type))}</button>`;
}

// ─── Actions ─────────────────────────────────────────────────────────────────
async function roSave() { await saveDb(); rerenderReleases(); }
function roTogglePromoAll(id) { if (_ro.showAllPromo.has(id)) _ro.showAllPromo.delete(id); else _ro.showAllPromo.add(id); rerenderReleases(); }
async function roPromoSeen(pid, iid) { const p = getRel(pid), i = (p?.promo || []).find(x => x.id === iid); if (!i) return; i.seen = !i.seen; await roSave(); }
async function roPromoDelete(pid, iid) { const p = getRel(pid); if (!p) return; p.promo = (p.promo || []).filter(x => x.id !== iid); await roSave(); }
async function roSkipSingle(id) {
  const r = getRel(id); if (!r) return;
  r.status = 'on-project'; r.skippedSingle = true; r.suggest = null; r.resolvedAt = new Date().toISOString();
  await roSave(); toast(`${r.title} — you'll rate it on the ${relTypeLabel(roParent(r)?.type || 'ep')}`);
}
function roChooser(id) {
  const r = getRel(id); if (!r) return;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:420px;">
      <div class="modal-title">Rollout for ${esc(r.title)}</div>
      <div class="ro-choose">
        <button class="ro-choice" onclick="roOpenPre('${id}')"><i class="ti ti-music"></i><div><b>Pre-release</b><span>A lead single or pre-release track ahead of the ${esc(relTypeLabel(r.type))} — on ${catName()}, YouTube only, or not announced yet.</span></div></button>
        <button class="ro-choice" onclick="roOpenPromo('${id}')"><i class="ti ti-calendar-plus"></i><div><b>Promo schedule</b><span>${kpopOn() ? 'Concept photos, teasers, highlight medley…' : 'Teasers, videos, listening parties…'} Paste the schedule line by line.</span></div></button>
      </div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>
    </div></div>`;
}

// Add a pre-release
function roOpenPre(pid) {
  const p = getRel(pid); if (!p) return;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">Pre-release for ${esc(p.title)}</div>
      <div class="form-hint" style="margin-bottom:12px;">${esc(p.artistName)} · ${esc(relTypeLabel(p.type))} · ${esc(RC.dateLabel(p.date))}</div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">Title</label><input type="text" id="ro-title" value="${esc(p.title)}"></div>
        <div class="form-row"><label class="form-label">Date</label><input type="text" id="ro-date" placeholder="2026-10-19 · Oct 19 · TBA"></div>
      </div>
      <div class="form-row"><label class="form-label">Where</label>
        <div class="theme-switch-group" id="ro-where">${Object.entries(RO_WHERE).map(([k, l]) => `<button type="button" class="theme-switch-btn ${k === 'tba' ? 'on' : ''}" data-v="${k}" onclick="roPickWhere(this)">${l}</button>`).join('')}</div></div>
      <div class="form-row"><label class="form-label">YouTube link <span style="color:var(--text3)">(optional)</span></label><input type="text" id="ro-yt" placeholder="https://www.youtube.com/watch?v=…"></div>
      <div class="form-row"><label class="form-label">Notes</label><input type="text" id="ro-notes" placeholder="Optional" onkeydown="if(event.key==='Enter')roSavePre('${pid}')"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="roSavePre('${pid}')">Add pre-release</button></div>
    </div></div>`;
  setTimeout(() => document.getElementById('ro-date')?.focus(), 0);
}
function roPickWhere(btn) { btn.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn)); }
function roWhereValue() { return document.querySelector('#ro-where .on')?.dataset.v || 'tba'; }
function roIsYouTube(url) { return /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(String(url || '').trim()); }
async function roFillYouTube(r) {
  if (!r.ytUrl) { delete r.ytTitle; delete r.ytThumb; return; }
  try { const res = await window.api.ytInfo(r.ytUrl); if (res?.ok) { r.ytTitle = res.data.title || ''; r.ytThumb = res.data.thumb || ''; } } catch {}
}
async function roSavePre(pid) {
  const p = getRel(pid); if (!p) return;
  const title = document.getElementById('ro-title').value.trim();
  if (!title) return toast('Add the title');
  const date = RC.parseDate(document.getElementById('ro-date').value, relToday());
  if (date === null) return toast('Date not understood — use 2026-10-19, Oct 19 or TBA');
  const yt = document.getElementById('ro-yt').value.trim();
  if (yt && !roIsYouTube(yt)) return toast('That doesn\'t look like a YouTube link');
  const where = roWhereValue();
  const c = newTracked({
    artistName: p.artistName, artistId: p.artistId || null, spotifyArtistId: p.spotifyArtistId || null, artistImage: p.artistImage || '',
    title, type: 'single', date, notes: document.getElementById('ro-notes').value.trim(), rolloutOf: p.id, where, ytUrl: yt || ''
  });
  if (where === 'youtube' && RC.isOut(c, relToday())) c.status = 'youtube';
  await roFillYouTube(c);
  db.trackedReleases.push(c);
  closeModal(); await roSave();
  toast(`Tracking ${title} as a pre-release`);
  if (where !== 'youtube' && RC.isDue(c, relToday())) checkReleases(false);
}

// Mark a pre-release as out on YouTube only
function roMarkYouTube(id) {
  const c = getRel(id); if (!c) return;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:460px;">
      <div class="modal-title">${esc(c.title)} — YouTube only</div>
      <div class="form-hint" style="margin-bottom:12px;">It stays on your radar: RUNOUT still looks for it on ${catName()} for two months, and when the ${esc(relTypeLabel(roParent(c)?.type || 'ep'))} lands with this track on it, it's marked as on the ${esc(relTypeLabel(roParent(c)?.type || 'ep'))}.</div>
      <div class="form-row"><label class="form-label">YouTube link <span style="color:var(--text3)">(optional)</span></label><input type="text" id="ro-yt" value="${esc(c.ytUrl || '')}" placeholder="https://www.youtube.com/watch?v=…" onkeydown="if(event.key==='Enter')roSaveYouTube('${id}')"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="roSaveYouTube('${id}')">Mark YouTube only</button></div>
    </div></div>`;
  setTimeout(() => document.getElementById('ro-yt')?.focus(), 0);
}
async function roSaveYouTube(id) {
  const c = getRel(id); if (!c) return;
  const yt = document.getElementById('ro-yt').value.trim();
  if (yt && !roIsYouTube(yt)) return toast('That doesn\'t look like a YouTube link');
  c.where = 'youtube'; c.status = 'youtube'; c.ytUrl = yt;
  await roFillYouTube(c);
  closeModal(); await roSave();
}

// Promo schedule: paste or type, one item per line
function roOpenPromo(pid) {
  const p = getRel(pid); if (!p) return;
  _ro.promoRows = [];
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:640px;">
      <div class="modal-title">Promo schedule · ${esc(p.title)}</div>
      <div class="form-hint" style="margin-bottom:8px;line-height:1.6;">One item per line: <b>date [time] what [link]</b>. Dates like 10.20 (month first), 2026-10-20 or Oct 20.</div>
      <textarea id="ro-promo-text" rows="7" style="font-family:var(--mono);font-size:12px;" placeholder="${kpopOn() ? '10.20 Concept Photo 1&#10;10.21 18:00 KST Concept Film&#10;10.23 Highlight Medley&#10;10.24 MV Teaser https://youtu.be/…' : '10.20 Cover reveal&#10;10.21 18:00 Video teaser https://youtu.be/…&#10;10.23 Track list'}" oninput="roPromoPreview('${pid}')"></textarea>
      <div id="ro-promo-prev" style="margin-top:12px;"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" id="ro-promo-go" onclick="roPromoImport('${pid}')" disabled>Add</button></div>
    </div></div>`;
  setTimeout(() => document.getElementById('ro-promo-text')?.focus(), 0);
}
function roPromoPreview(pid) {
  const p = getRel(pid);
  const rows = RC.parsePromo(document.getElementById('ro-promo-text')?.value || '', relToday());
  const have = new Set((p?.promo || []).map(i => i.date + '|' + RC.normTitle(i.label)));
  rows.forEach(r => { r.dup = !r.error && have.has(r.date + '|' + RC.normTitle(r.label)); });
  _ro.promoRows = rows;
  const ok = rows.filter(r => !r.error && !r.dup);
  const el = document.getElementById('ro-promo-prev'), go = document.getElementById('ro-promo-go');
  if (!rows.length) { el.innerHTML = ''; go.disabled = true; go.textContent = 'Add'; return; }
  el.innerHTML = `<div class="pm-table-wrap"><table class="tt-table pm-table"><tr><th>Date</th><th>Time</th><th>What</th><th></th></tr>
    ${rows.map(r => `<tr class="${r.error ? 'pm-row-bad' : ''}"><td>${r.date ? esc(roDateShort(r.date)) : '—'}</td><td>${esc(r.time)}</td><td>${esc(r.label)}${r.url ? ' <i class="ti ti-link"></i>' : ''}</td>
      <td>${r.error ? `<span class="pm-bad">${esc(r.error)}</span>` : r.dup ? '<span class="pm-muted">Already there</span>' : ''}</td></tr>`).join('')}</table></div>`;
  go.disabled = !ok.length; go.textContent = ok.length ? `Add ${ok.length}` : 'Add';
}
async function roPromoImport(pid) {
  const p = getRel(pid); if (!p) return;
  const ok = _ro.promoRows.filter(r => !r.error && !r.dup); if (!ok.length) return;
  p.promo = p.promo || [];
  for (const r of ok) p.promo.push({ id: uid(), date: r.date, time: r.time, label: r.label, url: r.url, seen: false });
  closeModal(); await roSave(); toast(`Added ${ok.length} promo item${ok.length !== 1 ? 's' : ''}`);
}

// ─── Edit modal: "Part of" + where/YouTube for pre-releases ─────────────────
function roProjectOptions(r) {
  return trackedList().filter(x => x !== r && !x.rolloutOf && x.status !== 'dismissed' && (x.status !== 'added' || x.id === r.rolloutOf)
    && RC.normName(x.artistName) === RC.normName(r.artistName));
}
function roEditFields(r) {
  if (roChildren(r).length) return `<div class="form-hint" style="margin:-4px 0 12px;">Has ${roChildren(r).length} pre-release${roChildren(r).length !== 1 ? 's' : ''}${(r.promo || []).length ? ` and ${(r.promo || []).length} promo items` : ''}.</div>`;
  const opts = roProjectOptions(r);
  const where = r.where || 'tba';
  return `<div class="form-row"><label class="form-label">Part of</label><select id="re-partof" onchange="document.getElementById('re-ro-extra').style.display=this.value?'':'none'">
      <option value="">— Standalone release —</option>${opts.map(o => `<option value="${o.id}" ${o.id === r.rolloutOf ? 'selected' : ''}>Pre-release of ${esc(o.title)} (${esc(relTypeLabel(o.type))} · ${esc(RC.dateLabel(o.date))})</option>`).join('')}</select></div>
    <div id="re-ro-extra" style="${r.rolloutOf ? '' : 'display:none'}">
      <div class="form-row"><label class="form-label">Where</label><div class="theme-switch-group" id="ro-where">${Object.entries(RO_WHERE).map(([k, l]) => `<button type="button" class="theme-switch-btn ${k === where ? 'on' : ''}" data-v="${k}" onclick="roPickWhere(this)">${l}</button>`).join('')}</div></div>
      <div class="form-row"><label class="form-label">YouTube link</label><input type="text" id="ro-yt" value="${esc(r.ytUrl || '')}" placeholder="https://www.youtube.com/watch?v=…"></div>
    </div>`;
}
// Returns false (and toasts) when the input is invalid
async function roApplyEdit(r) {
  const sel = document.getElementById('re-partof'); if (!sel) return true;
  const yt = document.getElementById('ro-yt')?.value.trim() || '';
  if (sel.value && yt && !roIsYouTube(yt)) { toast('That doesn\'t look like a YouTube link'); return false; }
  if (!sel.value) { delete r.rolloutOf; delete r.where; return true; }
  r.rolloutOf = sel.value; r.where = roWhereValue();
  const ytChanged = yt !== (r.ytUrl || ''); r.ytUrl = yt;
  if (r.status === 'youtube' && r.where !== 'youtube') r.status = 'announced';
  if (r.where === 'youtube' && r.status === 'announced' && RC.isOut(r, relToday())) r.status = 'youtube';
  if (ytChanged) await roFillYouTube(r);
  return true;
}
// Deleting a project keeps its pre-releases as standalone releases
function roDetachChildren(pid) { for (const c of trackedList()) if (c.rolloutOf === pid) { delete c.rolloutOf; } }

// Quick add: "Part of" select when the artist has tracked projects
function roQaPartOf() {
  const el = document.getElementById('qa-partof'); if (!el) return;
  const name = document.getElementById('qa-artist')?.value || '';
  const opts = name.trim() ? trackedList().filter(x => !x.rolloutOf && !['dismissed', 'added'].includes(x.status) && x.type !== 'single' && RC.normName(x.artistName) === RC.normName(name)) : [];
  const cur = el.value;
  el.innerHTML = `<option value="">Standalone</option>` + opts.map(o => `<option value="${o.id}" ${o.id === cur ? 'selected' : ''}>Pre-release of ${esc(o.title)}</option>`).join('');
  el.style.display = opts.length ? '' : 'none';
  if (!opts.length) el.value = '';
}
