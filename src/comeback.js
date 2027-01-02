/* RUNOUT — comebacks (K-pop): the card on a release page, the editor, adding many
   at once, the artist's Comebacks tab and the part weights. Scoring lives in
   comeback-core.js. Loaded before the app files: no page globals at load time. */

const CB = window.ComebackCore;
const _cb = { edit: null, add: null };

const cbList = () => db.comebacks || (db.comebacks = []);
const cbGet = id => cbList().find(c => c.id === id);
const cbFor = albumId => cbList().find(c => c.releaseId === albumId);
const cbAlbum = c => db.albums.find(a => a.id === c.releaseId);
const cbScoreVal = raw => { const s = String(raw ?? '').trim().replace(',', '.'); if (s === '') return null; const v = parseFloat(parseFloat(s).toFixed(2)); return isNaN(v) || v < 1 || v > 10 ? undefined : v; };
const cbDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : (d || '');
const cbPartsLabel = s => s.complete ? `${s.total} of ${s.total} parts rated` : `${s.done} of ${s.total} parts rated · provisional`;

// ─── Card on the release page ────────────────────────────────────────────────
function cbCardHtml(al) {
  if (!kpopOn() || !MC.isKpop(getArtist(al.artistId))) return '';
  const c = cbFor(al.id);
  if (!c) return `<div class="cb-start"><i class="ti ti-sparkles"></i><span>Rate the whole comeback: release, MV, pre-releases and performance.</span><button class="btn btn-sm" onclick="cbCreate('${al.id}')"><i class="ti ti-plus"></i> Add comeback</button></div>`;
  const s = CB.score(c, db), P = s.parts;
  const head = k => { const p = CB.PARTS.find(x => x.key === k); return `<div class="cb-part-hd" title="${esc(p.hint)}"><span>${p.label}</span><em>${s.share[k] ? s.share[k] + '%' : '—'}</em></div>`; };
  const input = (key, v, onchange, title) => `<input type="number" class="cb-in" data-cbk="${key}" min="1" max="10" step="0.01" value="${v ?? ''}" placeholder="—" title="${esc(title)}" onchange="${onchange}" onkeydown="if(event.key==='Enter')this.blur()">`;
  const none = (k, label) => `<div class="cb-part none">${head(k)}<div class="cb-line"><span class="rc-dim">${label}</span><button class="btn btn-sm btn-ghost" onclick="cbToggleNone('${c.id}','${k}',false)">Undo</button></div></div>`;

  const release = `<div class="cb-part">${head('release')}<div class="cb-line"><span class="cb-num">${fmtScore(P.release.score)}</span><span class="cb-sub">${P.release.from === 'tracks' ? 'track average' : P.release.from ? 'your release score' : 'not rated yet'}</span></div></div>`;
  const mvs = c.mvs.length ? c.mvs : [{ id: 'new', title: '', url: '', score: null }];
  const mv = c.noMv ? none('mv', 'No MV') : `<div class="cb-part">${head('mv')}${mvs.map(m => `<div class="cb-line">${input('mv-' + m.id, m.score, `cbRateMv('${c.id}','${m.id}',this.value)`, 'MV score 1–10')}
      ${m.url ? `<a class="cb-link" href="${esc(m.url)}" title="${esc(m.title || m.url)}">${esc(m.title || 'Watch')}</a>` : `<button class="btn btn-sm btn-ghost" onclick="cbYouTube('${c.id}','MV')" title="Search YouTube in your browser"><i class="ti ti-brand-youtube"></i> Find</button>${c.mvs.length ? '' : `<button class="btn btn-sm btn-ghost" onclick="cbToggleNone('${c.id}','mv',true)">No MV</button>`}`}</div>`).join('')}</div>`;
  const X = CB.index(db), pres = c.preTrackIds.map(id => X.tracks.get(id)).filter(Boolean), titles = c.titleTrackIds.map(id => X.tracks.get(id)?.title).filter(Boolean);
  const pre = `<div class="cb-part${pres.length ? '' : ' none'}">${head('pre')}${pres.map(t => `<div class="cb-line">${input('pre-' + t.id, CB.trackScore(t, X), `cbRatePre('${t.id}',this)`, 'Track score 1–10')}<span class="cb-sub" title="${esc(t.title)}">${esc(t.title)}</span></div>`).join('') || `<div class="cb-line"><span class="rc-dim">None</span><button class="btn btn-sm btn-ghost" onclick="cbEdit('${c.id}')">Add</button></div>`}</div>`;
  const perf = c.noPerf ? none('perf', 'None') : `<div class="cb-part">${head('perf')}<div class="cb-line">${input('perf', c.perf?.score, `cbRatePerf('${c.id}',this.value)`, 'Performance score 1–10')}
      ${c.perf?.url ? `<a class="cb-link" href="${esc(c.perf.url)}" title="${esc(c.perf.title || c.perf.url)}">${esc(c.perf.title || 'Watch')}</a>` : `${c.perf?.title ? `<span class="cb-sub" title="${esc(c.perf.title)}">${esc(c.perf.title)}</span>` : ''}<button class="btn btn-sm btn-ghost" onclick="cbYouTube('${c.id}','performance')" title="Search YouTube in your browser"><i class="ti ti-brand-youtube"></i> Find</button><button class="btn btn-sm btn-ghost" onclick="cbToggleNone('${c.id}','perf',true)">None</button>`}</div></div>`;

  return `<div class="cb-card" id="cb-card" data-id="${c.id}">
    <div class="cb-hd"><div><div class="rc-eyebrow">Comeback</div><div class="cb-total"><span class="cb-num big">${fmtScore(s.score)}</span>${meterHTML(s.score, 'lg')}<span class="cb-sub">${cbPartsLabel(s)}</span></div></div>
      <div class="page-actions"><button class="btn btn-sm btn-ghost" onclick="cbWeights()"><i class="ti ti-adjustments-horizontal"></i> Weights</button><button class="btn btn-sm btn-ghost" onclick="cbEdit('${c.id}')"><i class="ti ti-edit"></i> Edit comeback</button></div></div>
    <div class="cb-parts">${release}${mv}${pre}${perf}</div>
    <div class="cb-title">${titles.length ? `Title track${titles.length > 1 ? 's' : ''}: <b>${esc(titles.join(', '))}</b>` : `No title track set. <button class="btn btn-sm btn-ghost" onclick="cbEdit('${c.id}')">Pick it</button>`}</div>
    ${c.extras.length ? `<div class="cb-extras">${c.extras.map(e => `<span class="cb-extra" title="${esc(e.note || '')}"><em>${esc(CB.EXTRA_KINDS[e.kind] || 'Other')}</em>${e.url ? `<a href="${esc(e.url)}">${esc(e.label)}</a>` : esc(e.label)}${e.owned ? ' <i class="ti ti-check" title="Owned"></i>' : ''}${e.score != null ? ` <b class="cb-num">${fmtScore(e.score)}</b>` : ''}</span>`).join('')}</div>` : ''}
  </div>`;
}
// Redraw the card in place; keeps the box you tabbed into focused.
function cbRefreshCard() {
  const el = document.getElementById('cb-card'); if (!el) return;
  const c = cbGet(el.dataset.id), al = c && cbAlbum(c); if (!al) return;
  const key = el.contains(document.activeElement) ? document.activeElement.dataset.cbk : null;
  el.outerHTML = cbCardHtml(al);
  if (key) { const n = document.querySelector(`[data-cbk="${key}"]`); if (n) { n.focus(); n.select?.(); } }
}
async function cbSaved() { await saveDb(); if (state.albumId) cbRefreshCard(); else render(); }
const cbBad = () => { toast('Scores go from 1 to 10'); cbRefreshCard(); };

async function cbCreate(albumId) {
  const al = db.albums.find(a => a.id === albumId); if (!al || cbFor(albumId)) return;
  cbList().push(CB.make(al, db, uid()));
  await saveDb(); render();
}
async function cbRateMv(id, mvId, raw) {
  const c = cbGet(id), v = cbScoreVal(raw); if (!c) return; if (v === undefined) return cbBad();
  let m = c.mvs.find(x => x.id === mvId);
  if (!m) { if (v == null) return; m = { id: uid(), url: '', title: '', thumb: '', score: null }; c.mvs.push(m); }
  m.score = v; await cbSaved();
}
async function cbRatePre(trackId, el) { if (cbScoreVal(el.value) === undefined) return cbBad(); await inlineScoreTrack(trackId, el.value.replace(',', '.')); const row = document.querySelector(`.track-row[data-track-id="${trackId}"] .track-score-input`); if (row) { row.value = el.value; liveMeter(row); } cbRefreshCard(); }
async function cbRatePerf(id, raw) {
  const c = cbGet(id), v = cbScoreVal(raw); if (!c) return; if (v === undefined) return cbBad();
  c.perf = { ...(c.perf || {}), score: v }; await cbSaved();
}
async function cbToggleNone(id, part, on) { const c = cbGet(id); if (!c) return; c[part === 'mv' ? 'noMv' : 'noPerf'] = on; await cbSaved(); }
function cbYouTube(id, what) {
  const c = _cb.edit?.id === id ? _cb.edit : cbGet(id), al = c && cbAlbum(c); if (!al) return;
  const title = db.tracks.find(t => t.id === c.titleTrackIds[0])?.title || al.title;
  window.api.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(`${getArtist(al.artistId)?.name || ''} ${title} ${what}`));
}

// ─── Editor ──────────────────────────────────────────────────────────────────
function cbEdit(id) {
  const c = cbGet(id); if (!c) return;
  _cb.edit = JSON.parse(JSON.stringify(c));
  _cb.edit.date = cbAlbum(c)?.releaseDate || '';
  _cb.perf = { url: (c.perf?.url || '').trim(), req: null, t: null };
  cbRenderEdit();
  if (_cb.perf.url && !c.perf.thumb) cbPerfFill(c);   // linked before RUNOUT kept the name and picture
}
function cbRenderEdit() {
  const E = _cb.edit, al = E && cbAlbum(E); if (!al) return;
  const scroll = document.querySelector('.cb-edit')?.scrollTop || 0;
  const tracks = db.tracks.filter(t => t.albumId === al.id).sort((a, b) => a.num - b.num);
  const here = new Set(tracks.map(t => CB.norm(t.title)));
  // Songs from the artist's singles that aren't on this release can be pre-releases too
  const singles = db.albums.filter(a => a.artistId === al.artistId && a.id !== al.id && a.type === 'single' && Math.abs((+a.year || 0) - (+al.year || 0)) <= 1);
  const other = singles.flatMap(a => db.tracks.filter(t => t.albumId === a.id && !here.has(CB.norm(t.title))));
  const chips = (list, key) => list.map(t => `<span class="pick-chip ${E[key].includes(t.id) ? 'on' : ''}" onclick="cbPick('${key}','${t.id}')">${esc(t.title)}</span>`).join('');
  const set = path => `oninput="cbSet('${path}',this.value)"`;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal modal-wide cb-edit">
    <div class="modal-title">Comeback · ${esc(al.title)}</div>
    <div class="form-row"><label class="form-label">Release date</label><input type="date" class="cb-date" value="${/^\d{4}-\d{2}-\d{2}$/.test(E.date) ? E.date : ''}" onchange="cbSet('date',this.value)"></div>
    <div class="form-row"><label class="form-label">Title track</label><div class="pick-grid">${chips(tracks, 'titleTrackIds') || '<span class="rc-dim">No tracks on this release yet</span>'}</div></div>
    <div class="form-row"><label class="form-label">Released before it</label><div class="pick-grid">${chips([...tracks, ...other], 'preTrackIds')}</div><div class="form-hint">Leave empty if there was no pre-release: the score then ignores that part.</div></div>
    <hr class="form-divider">
    <div class="form-row"><label class="form-label">Music videos</label>
      ${E.noMv ? '' : E.mvs.map((m, i) => `<div class="cb-row">${cbThumb(m.thumb)}<input type="text" value="${esc(m.title || '')}" placeholder="Title (optional)" ${set(`mvs.${i}.title`)}><input type="number" class="cb-in" min="1" max="10" step="0.01" value="${m.score ?? ''}" placeholder="—" title="Score 1–10" ${set(`mvs.${i}.score`)}><button class="icon-btn" title="Remove" onclick="cbDrop('mvs',${i})"><i class="ti ti-x"></i></button></div>`).join('')
        + `<div class="cb-row"><input type="text" id="cb-mv-url" placeholder="Paste a YouTube link" onkeydown="if(event.key==='Enter'){event.preventDefault();cbAddMv()}"><button class="btn btn-sm" onclick="cbAddMv()"><i class="ti ti-plus"></i> Add</button><button class="btn btn-sm btn-ghost" onclick="cbYouTube('${E.id}','MV')"><i class="ti ti-brand-youtube"></i> Search</button></div>`}
      <label class="check-row"><input type="checkbox" ${E.noMv ? 'checked' : ''} onchange="cbSet('noMv',this.checked);cbRenderEdit()"> This comeback has no MV</label></div>
    <div class="form-row"><label class="form-label">Performance</label>
      ${E.noPerf ? '' : `<div class="cb-row"><input type="text" value="${esc(E.perf.url || '')}" placeholder="Paste a YouTube link to the stage or dance practice (optional)" oninput="cbSet('perf.url',this.value);cbPerfUrl()"><input type="number" class="cb-in" min="1" max="10" step="0.01" value="${E.perf.score ?? ''}" placeholder="—" title="Score 1–10" ${set('perf.score')}><button class="btn btn-sm btn-ghost" onclick="cbYouTube('${E.id}','performance')"><i class="ti ti-brand-youtube"></i> Search</button></div>
        <div class="cb-row"><span id="cb-perf-thumb">${cbThumb(E.perf.thumb)}</span><input type="text" id="cb-perf-title" value="${esc(E.perf.title || '')}" placeholder="Name (fills in from the link)" aria-label="Name of the performance" ${set('perf.title')}></div>`}
      <label class="check-row"><input type="checkbox" ${E.noPerf ? 'checked' : ''} onchange="cbSet('noPerf',this.checked);cbRenderEdit()"> No performance</label></div>
    <hr class="form-divider">
    <div class="form-row"><label class="form-label">Extras <span class="rc-dim">· optional, never part of the score</span></label>
      ${E.extras.map((x, i) => `<div class="cb-row"><select onchange="cbSet('extras.${i}.kind',this.value)">${Object.entries(CB.EXTRA_KINDS).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input type="text" value="${esc(x.label || '')}" placeholder="What it is" ${set(`extras.${i}.label`)}><input type="text" value="${esc(x.note || '')}" placeholder="Note" ${set(`extras.${i}.note`)}>
        <input type="number" class="cb-in" min="1" max="10" step="0.01" value="${x.score ?? ''}" placeholder="—" title="Score, just for you" ${set(`extras.${i}.score`)}>
        <label class="check-row" title="I own this"><input type="checkbox" ${x.owned ? 'checked' : ''} onchange="cbSet('extras.${i}.owned',this.checked)"> Own</label>
        <button class="icon-btn" title="Remove" onclick="cbDrop('extras',${i})"><i class="ti ti-x"></i></button></div>`).join('')}
      <button class="btn btn-sm btn-ghost" onclick="_cb.edit.extras.push({id:uid(),kind:'concept',label:'',note:'',score:null,owned:false,url:''});cbRenderEdit()"><i class="ti ti-plus"></i> Add extra</button></div>
    <div class="form-actions"><button class="btn btn-ghost" style="margin-right:auto" onclick="cbRemove('${E.id}')"><i class="ti ti-trash"></i> Remove comeback</button>
      <button class="btn" onclick="cbEditClose(true)">Cancel</button><button class="btn btn-accent" onclick="cbEditSave()">Save</button></div>
  </div></div>`;
  document.querySelector('.cb-edit').scrollTop = scroll;
}
const cbThumb = src => src ? `<img class="cb-thumb" src="${esc(src)}" alt="" onerror="this.remove()">` : '';
// Performance: a pasted link fills in the video's name, which stays yours to shorten.
// _cb.perf.url is the video the name belongs to; a different link replaces the name.
function cbPerfUrl() { clearTimeout(_cb.perf.t); _cb.perf.t = setTimeout(cbPerfFill, 300); }
function cbPerfFill(saved) {
  const E = _cb.edit, P = _cb.perf, url = (E?.perf.url || '').trim(); clearTimeout(P?.t);
  if (!E || !saved && url === P.url) return P?.req;
  const other = !!P.url && url !== P.url;
  if (other) { E.perf.thumb = ''; E.perf.title = ''; cbPerfShow(); }
  P.url = url; P.req = null;
  if (!roIsYouTube(url)) return null;
  const before = E.perf.title || '';
  return P.req = window.api.ytInfo(url).catch(() => null).then(r => {
    if (!r?.ok || P.url !== url) return;
    // typed a name meanwhile, or before pasting the link: keep it
    for (const perf of [E.perf, saved?.perf].filter(Boolean)) { perf.title = !before && !perf.title ? r.data.title : perf.title || ''; perf.thumb = r.data.thumb || ''; }
    if (saved) saveDb();
    if (_cb.edit === E) cbPerfShow();
  });
}
function cbPerfShow() {
  const t = document.getElementById('cb-perf-title'), th = document.getElementById('cb-perf-thumb'), p = _cb.edit.perf;
  if (t && t.value !== (p.title || '')) t.value = p.title || '';
  if (th) th.innerHTML = cbThumb(p.thumb);
}
function cbSet(path, v) { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], _cb.edit)[last] = v; }
function cbPick(key, id) { const l = _cb.edit[key], i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id); cbRenderEdit(); }
function cbDrop(key, i) { _cb.edit[key].splice(i, 1); cbRenderEdit(); }
async function cbAddMv() {
  const url = document.getElementById('cb-mv-url').value.trim(); if (!url) return;
  if (!roIsYouTube(url)) { toast('That doesn\'t look like a YouTube link'); return; }
  const E = _cb.edit, r = await window.api.ytInfo(url).catch(() => null);
  if (_cb.edit !== E) return;
  const got = { url, title: r?.ok ? r.data.title : '', thumb: r?.ok ? r.data.thumb : '' };
  const bare = E.mvs.find(m => !m.url);   // a score given before the link was known
  if (bare) Object.assign(bare, got, { title: bare.title || got.title }); else E.mvs.push({ id: uid(), score: null, ...got });
  cbRenderEdit();
}
const cbDirty = () => { const E = _cb.edit, c = E && cbGet(E.id); return !!c && JSON.stringify({ ...E, date: undefined }) !== JSON.stringify(c); };
function cbEditClose(ask) { if (ask && cbDirty() && !confirm('Discard your changes to this comeback?')) return; _cb.edit = null; closeModal(); }
async function cbEditSave() {
  const E = _cb.edit, c = cbGet(E?.id); if (!c) return cbEditClose();
  const rated = [...E.mvs, E.perf, ...E.extras];
  for (const o of rated) { const v = cbScoreVal(o.score); if (v === undefined) { toast('Scores go from 1 to 10'); return; } o.score = v; }
  if (E.perf.url && !/^https?:\/\//i.test(E.perf.url.trim())) { toast('The performance link should start with https://'); return; }
  E.perf.url = (E.perf.url || '').trim(); await cbPerfFill();   // saved before the name came back
  if (_cb.edit !== E) return;
  E.perf.title = (E.perf.title || '').trim();
  E.extras = E.extras.filter(x => (x.label || '').trim());
  const al = cbAlbum(c);
  if (al && E.date && E.date !== al.releaseDate) { al.releaseDate = E.date; al.year = +E.date.slice(0, 4); }
  delete E.date;
  Object.assign(c, E);
  cbEditClose(); await saveDb(); render();
}
async function cbRemove(id) {
  if (!confirm('Remove this comeback? The release and its track scores stay; the MV and performance scores and extras go.')) return;
  db.comebacks = cbList().filter(c => c.id !== id);
  cbEditClose(); await saveDb(); render();
}

// ─── Release dates ───────────────────────────────────────────────────────────
// Releases imported before RUNOUT stored full dates get them here: one lookup per
// linked artist. onArtist(done, total) can return false to stop. → true when something changed
async function cbEnsureDates(albums, onArtist, listOnly) {
  const need = albums.filter(a => !a.releaseDate && a.spotifyId); if (!need.length) return false;
  let changed = false, done = 0;
  const artists = [...new Set(need.map(a => a.artistId))];
  for (const artistId of artists) {
    if (onArtist && onArtist(done++, artists.length) === false) break;
    const a = getArtist(artistId), mine = need.filter(x => x.artistId === artistId);
    const src = a?.spotifyId ? await window.api.spotifyArtistAlbums(a.spotifyId).catch(() => null) : null;
    const dates = new Map(src?.ok ? [...src.data.main, ...src.data.appearsOn].map(r => [r.spotifyId, r.releaseDate]) : []);
    if (src && !src.ok) break;   // offline or over the limit: try again next time
    for (const al of db.albums) if (al.artistId === artistId && !al.releaseDate && dates.get(al.spotifyId)) { al.releaseDate = dates.get(al.spotifyId); changed = true; }
    if (!listOnly) for (const al of mine) if (!al.releaseDate) { const r = await window.api.spotifyGetAlbum(al.spotifyId).catch(() => null); if (r?.ok && r.data.releaseDate) { al.releaseDate = r.data.releaseDate; changed = true; } }
  }
  if (changed) await saveDb();
  return changed;
}

// ─── Add many ────────────────────────────────────────────────────────────────
// filter: { artistId }, { year } or {} for every K-pop artist and year
const cbCandidates = f => CB.candidates(db, al => !isAlt(al) && MC.isKpop(getArtist(al.artistId)) && (!f.artistId || al.artistId === f.artistId) && (!f.year || RCP.relYear(al) === f.year));
async function cbAddMany(filter) {
  const mr = document.getElementById('modal-root'), tok = _cb.add = { filter, off: new Set() };
  mr.innerHTML = `<div class="modal-backdrop"><div class="modal"><div class="modal-title">Add comebacks</div><div class="search-loading" id="cb-add-prog">Checking release dates…</div>
    <div class="form-actions"><button class="btn" onclick="cbAddClose()">Cancel</button></div></div></div>`;
  await cbEnsureDates(cbCandidates(filter), (i, n) => {
    const el = document.getElementById('cb-add-prog'); if (_cb.add !== tok || !el) return false;
    if (n > 1) el.textContent = `Checking release dates… artist ${i + 1} of ${n}`;
  });
  if (_cb.add !== tok || mr.querySelector('.modal-title')?.textContent !== 'Add comebacks') return;   // closed meanwhile
  tok.list = cbCandidates(filter).sort((a, b) => String(b.releaseDate || b.year).localeCompare(String(a.releaseDate || a.year)));
  cbRenderAdd();
}
function cbRenderAdd() {
  const A = _cb.add, X = CB.index(db), n = A.list.length - A.off.size, top = document.querySelector('.cb-add-list')?.scrollTop || 0;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)cbAddClose()"><div class="modal modal-wide cb-add">
    <div class="modal-title">Add comebacks</div>
    <div class="rc-dim cb-add-note">K-pop releases you've listened to or rated. Title tracks and pre-releases are filled in where RUNOUT can tell, and you can change them later.</div>
    ${A.list.length > 5 ? `<div class="cb-add-all"><span class="rc-dim">${n} of ${A.list.length} selected</span><button class="btn btn-sm btn-ghost" onclick="_cb.add.off.clear();cbRenderAdd()">All</button><button class="btn btn-sm btn-ghost" onclick="_cb.add.off=new Set(_cb.add.list.map(a=>a.id));cbRenderAdd()">None</button></div>` : ''}
    <div class="cb-add-list">${A.list.map(al => { const pre = al.type === 'single' ? [] : CB.preTracks(al, X).map(id => X.tracks.get(id).title); return `<label class="rc-cat"><input type="checkbox" ${A.off.has(al.id) ? '' : 'checked'} onchange="_cb.add.off[this.checked?'delete':'add']('${al.id}');cbRenderAdd()">${rcCover(al.cover)}
      <span><b>${esc(al.title)}</b><em>${esc(getArtist(al.artistId)?.name)} · ${esc(cbDate(al.releaseDate) || al.year)}${pre.length ? ` · pre-release: ${esc(pre.join(', '))}` : ''}</em></span><span class="type-pill tp-${esc(typeLabel(al.type))}">${esc(typeLabel(al.type))}</span></label>`; }).join('') || '<div class="rc-dim rc-empty">Nothing to add. Every K-pop release you\'ve caught here is already a comeback.</div>'}</div>
    <div class="form-actions"><button class="btn" onclick="cbAddClose()">Cancel</button><button class="btn btn-accent" onclick="cbAddSave()" ${n ? '' : 'disabled'}>Add ${n || ''}</button></div></div></div>`;
  document.querySelector('.cb-add-list').scrollTop = top;
}
function cbAddClose() { _cb.add = null; closeModal(); }
async function cbAddSave() {
  const list = _cb.add.list.filter(al => !_cb.add.off.has(al.id)), X = CB.index(db);
  list.forEach(al => cbList().push(CB.make(al, X, uid())));
  cbAddClose(); await saveDb();
  document.getElementById('artist-tab-content')?.remove(); render();
  toast(`Added ${list.length} comeback${list.length === 1 ? '' : 's'}`);
}

// ─── Lists (artist tab and the K-pop recap) ──────────────────────────────────
// d: a described comeback from recap-core
function cbRow(d, n) {
  const bit = k => { const p = d.parts[k], l = { release: 'Rel', mv: 'MV', pre: 'Pre', perf: 'Perf' }[k]; return `<span class="cb-bit${p.state === 'none' ? ' none' : ''}" title="${esc(CB.PARTS.find(x => x.key === k).label)}${p.state === 'none' ? ': not part of this comeback' : p.score == null ? ': not rated yet' : ''}"><em>${l}</em><b class="cb-num">${p.state === 'none' ? '·' : fmtScore1(p.score)}</b></span>`; };
  return `<div class="top-row rc-click" onclick='rcOpen(${esc(JSON.stringify({ albumId: d.albumId, artistId: d.artistId }))})'>${n == null ? '' : `<span class="top-rank">${n}</span>`}${rcCover(d.cover)}
    <div class="top-info"><div class="top-title">${esc(d.title)}</div><div class="top-sub">${esc([state.artistId ? '' : d.sub, cbDate(d.date) || d.year].filter(Boolean).join(' · '))}</div></div>
    <div class="cb-bits">${CB.PARTS.map(p => bit(p.key)).join('')}</div>
    <span class="cb-tot${d.partial ? ' partial' : ''}" title="${d.done} of ${d.total} parts rated"><b class="cb-num">${fmtScore(d.score)}</b><em>${d.partial ? `${d.done}/${d.total}` : ''}</em></span></div>`;
}
function renderComebacksTab(a) {
  const X = RCP.index(db), list = cbList().filter(c => c.artistId === a.id).map(c => RCP.describe('comeback', c.id, X)).filter(Boolean)
    .sort((x, y) => String(y.date || y.year).localeCompare(String(x.date || x.year)));
  const more = cbCandidates({ artistId: a.id }).length;
  return `<div class="filter-bar"><button class="btn btn-sm ${more ? 'btn-accent' : ''}" onclick="cbAddMany({artistId:'${a.id}'})" ${more ? '' : 'disabled'}><i class="ti ti-plus"></i> Add comebacks${more ? ` · ${more}` : ''}</button>
      <button class="btn btn-sm btn-ghost" onclick="cbWeights()"><i class="ti ti-adjustments-horizontal"></i> Weights</button><span class="filter-count">${list.length} comeback${list.length === 1 ? '' : 's'}</span></div>
    ${list.length ? `<div class="top-list">${list.map(d => cbRow(d)).join('')}</div>` : `<div class="empty-state"><i class="ti ti-sparkles"></i><p>No comebacks yet.<br><span style="font-size:12px;">${more ? 'Add the releases you\'ve caught, then rate the MV and performance.' : 'Listen to or rate a release first.'}</span></p></div>`}`;
}

// ─── Weights ─────────────────────────────────────────────────────────────────
function cbWeights() {
  const w = CB.weights(db.comebackWeights);
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="modal-title">What a comeback is made of</div>
    <div class="rc-dim cb-add-note">Applies to every comeback. If one has no MV, pre-release or performance, that part is left out and the others share its weight.</div>
    ${CB.PARTS.map(p => `<div class="cb-w"><span>${p.label}</span><input type="range" min="0" max="100" step="5" data-w="${p.key}" value="${w[p.key]}" oninput="cbWeightsShow()"><b id="cb-w-${p.key}"></b></div>`).join('')}
    <div class="form-actions"><button class="btn btn-ghost" style="margin-right:auto" onclick="document.querySelectorAll('[data-w]').forEach(i=>i.value=CB.DEFAULT_WEIGHTS[i.dataset.w]);cbWeightsShow()">Reset</button><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" id="cb-w-save" onclick="cbWeightsSave()">Save</button></div></div></div>`;
  cbWeightsShow();
}
const cbWeightsRead = () => Object.fromEntries([...document.querySelectorAll('[data-w]')].map(i => [i.dataset.w, +i.value]));
function cbWeightsShow() {
  const w = cbWeightsRead(), sum = Object.values(w).reduce((a, b) => a + b, 0);
  for (const k in w) document.getElementById('cb-w-' + k).textContent = sum ? Math.round(w[k] / sum * 100) + '%' : '0%';
  document.getElementById('cb-w-save').disabled = !sum;
}
async function cbWeightsSave() { db.comebackWeights = cbWeightsRead(); closeModal(); await saveDb(); document.getElementById('artist-tab-content')?.remove(); render(); }
