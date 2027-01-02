/* RUNOUT — etchings: a private line in the runout of a record, below its last track.
   It stays out of sight and comes back when you finish the record again on Spotify.
   The rules live in etch-core.js. Loaded before the app files: no page globals at load time. */

const EC = window.EtchCore;
const _etch = { write: null, timer: null, last: 0, checked: 0, busy: false, queue: [], told: false, shown: null };

// Versions share their lines with the original
function etchHome(al) { const p = al && vx().parent.get(al.id); return p ? vx().albums.get(p) : al; }
const etchDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const etchWhen = e => `${etchDate(e.at)}${e.score != null ? `, when you gave it <b class="cb-num">${fmtScore(e.score)}</b>` : ''}`;
function etchSave(al, text) {
  const t = EC.clean(text); if (!al || !t) return false;
  const home = etchHome(al);
  (home.etchings = home.etchings || []).push({ id: uid(), text: t, at: rdToday(), score: home.score ?? null });
  return true;
}

// ─── The record ──────────────────────────────────────────────────────────────
let _etchN = 0;
function etchRecord(al, text, cls = '') {
  const id = 'er' + (++_etchN), R = [95, 83, 71, 60];
  const ring = r => `M160,${160 + r} A${r},${r} 0 1,1 160.01,${160 + r}`;
  const lines = EC.rings(text, 56).slice(0, 4);
  return `<svg class="etch-rec ${cls}" viewBox="0 0 320 320" role="img" aria-label="${esc(text || 'A record')}">
    <g class="er-disc"><circle cx="160" cy="160" r="158" class="er-vinyl"/>
      ${Array.from({ length: 15 }, (_, i) => `<circle cx="160" cy="160" r="${112 + i * 3}" class="er-groove${i % 5 === 2 ? ' gap' : ''}"/>`).join('')}
      <path d="M160,48 A112,112 0 0,1 250,227 Q214,262 166,263" class="er-lead"/>
      <clipPath id="${id}c"><circle cx="160" cy="160" r="48"/></clipPath>
      <circle cx="160" cy="160" r="48" class="er-label"/>${al.cover ? `<image href="${esc(al.cover)}" x="112" y="112" width="96" height="96" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}c)"/>` : ''}
      <circle cx="160" cy="160" r="4" class="er-hole"/>
      <g class="er-text">${lines.map((l, i) => `<path id="${id}p${i}" d="${ring(R[i])}" fill="none"/><text><textPath href="#${id}p${i}" startOffset="50%" text-anchor="middle">${esc(l)}</textPath></text>`).join('')}</g></g></svg>`;
}

// ─── Release page: the runout below the last track ───────────────────────────
function etchStrip(al) {
  const home = etchHome(al), list = home.etchings || [], last = list[list.length - 1];
  if (!list.length && !al.listened && al.score == null) return '';
  return `<div class="etch-strip" id="etch-strip"><span class="etch-lines" aria-hidden="true"></span>
    <span class="etch-say">${last ? `${plural(list.length, 'etching')} in the runout · last one left ${etchDate(last.at)}` : 'Nothing in the runout yet'}</span>
    ${last ? `<button class="btn btn-sm btn-ghost" onclick="etchRead('${home.id}')">Read</button>` : ''}
    <button class="btn btn-sm btn-ghost" onclick="etchWrite('${home.id}')"><i class="ti ti-writing"></i> Leave an etching</button></div>`;
}
function etchRedraw() { const el = document.getElementById('etch-strip'), al = el && db.albums.find(a => a.id === state.albumId); if (al) el.outerHTML = etchStrip(al); }

// ─── Writing and reading ─────────────────────────────────────────────────────
function etchWrite(id, text = '') {
  const al = db.albums.find(a => a.id === id); if (!al) return;
  _etch.write = id;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)etchWriteClose()"><div class="modal etch-modal">
    <div class="modal-title">Leave an etching on ${esc(al.title)}</div>
    <div id="etch-pv">${etchRecord(al, text)}</div>
    <input type="text" id="etch-text" maxlength="${EC.MAX}" value="${esc(text)}" placeholder="What does this record mean to you right now?" aria-label="Your etching" autocomplete="off"
      oninput="etchPreview()" onkeydown="if(event.key==='Enter'){event.preventDefault();etchWriteSave()}else if(event.key==='Escape'){event.stopPropagation();etchWriteClose()}">
    <div class="form-hint etch-hint"><span>Only you see it. It stays hidden until you finish this record again, from ${etchDate(EC.addDays(rdToday(), EC.REST_DAYS))} on.</span><b id="etch-n">${text.length}/${EC.MAX}</b></div>
    <div class="form-actions"><button class="btn" onclick="etchWriteClose()">Cancel</button><button class="btn btn-accent" onclick="etchWriteSave()">Etch it</button></div></div></div>`;
  document.getElementById('etch-text').focus();
}
function etchPreview() {
  const v = document.getElementById('etch-text').value, al = db.albums.find(a => a.id === _etch.write);
  document.getElementById('etch-n').textContent = `${v.length}/${EC.MAX}`;
  if (al) document.getElementById('etch-pv').innerHTML = etchRecord(al, v);
}
function etchWriteClose() {
  if (EC.clean(document.getElementById('etch-text')?.value) && !confirm('Discard this etching?')) return;
  _etch.write = null; closeModal();
}
async function etchWriteSave() {
  const al = db.albums.find(a => a.id === _etch.write), inp = document.getElementById('etch-text');
  if (!etchSave(al, inp.value)) { inp.focus(); return; }
  _etch.write = null; closeModal(); await saveDb(); etchRedraw();
  toast('Etched. It comes back when you finish the record again', 3500);
}
function etchRead(id, which) {
  const al = db.albums.find(a => a.id === id), list = [...(al?.etchings || [])].reverse(); if (!list.length) return closeModal();
  const e = list.find(x => x.id === which) || list[0], today = rdToday();
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal etch-modal">
    <div class="modal-title">${esc(al.title)}</div>
    ${etchRecord(al, e.text, which ? '' : 'spin')}
    <p class="etch-line">${esc(e.text)}</p><div class="etch-when">${etchWhen(e)}</div>
    <div class="form-hint etch-back">${EC.ready(e, today) ? 'Comes back the next time you finish this record' : `Comes back when you finish this record after ${etchDate(EC.backFrom(e))}`}</div>
    ${list.length > 1 ? `<div class="etch-list">${list.map(x => `<button class="${x.id === e.id ? 'on' : ''}" onclick="etchRead('${al.id}','${x.id}')"><span>${esc(x.text)}</span><em>${etchDate(x.at)}</em></button>`).join('')}</div>` : ''}
    <div class="form-actions"><button class="btn btn-ghost" style="margin-right:auto" onclick="etchDelete('${al.id}','${e.id}')"><i class="ti ti-trash"></i> Delete</button><button class="btn" onclick="closeModal()">Close</button></div></div></div>`;
}
async function etchDelete(id, eid) {
  const al = db.albums.find(a => a.id === id); if (!al || !confirm('Delete this etching? It can\'t be brought back.')) return;
  al.etchings = al.etchings.filter(e => e.id !== eid); if (!al.etchings.length) delete al.etchings;
  await saveDb(); etchRead(id); etchRedraw();
}

// ─── Coming back ─────────────────────────────────────────────────────────────
// Follows what Spotify plays, also while RUNOUT is hidden, but only when a line is
// waiting to come back. Spotify's list of recent songs decides if a record was finished.
const etchWaiting = () => db.albums.filter(al => EC.pick(al.etchings, rdToday()));
function etchPlay(sp) {   // → the release and track in the library
  if (!sp || sp.type !== 'track') return null;
  const al = sp.album?.id && db.albums.find(a => a.spotifyId === sp.album.id);
  const t = al && (db.tracks.find(x => x.albumId === al.id && x.spotifyId && x.spotifyId === sp.spotifyId) || db.tracks.find(x => x.albumId === al.id && NP.trackKey(x.title).base === NP.trackKey(sp.title).base));
  return t || npMatch(sp).track || null;
}
const etchTracks = albumId => db.tracks.filter(t => t.albumId === albumId).sort((a, b) => a.num - b.num);
async function etchTick() {
  clearTimeout(_etch.timer); let wait = 45000;
  try {
    const waiting = npReady() ? new Set(etchWaiting().map(a => a.id)) : new Set();
    if (waiting.size) {
      const res = npVisible() && _np.now ? { ok: true, data: _np.now } : await window.api.spotifyNowPlaying().catch(() => null);
      const np = res?.ok ? res.data : null, t = np?.playing ? etchPlay(np.track) : null, al = t && db.albums.find(a => a.id === t.albumId);
      const ours = al && waiting.has(etchHome(al).id), key = ours ? t.id : null;
      const list = ours ? etchTracks(al.id) : [], ending = ours && list.indexOf(t) >= Math.floor(list.length * 0.6);
      if (ending) wait = Math.max(4000, Math.min(wait, (np.track.durationMs || 0) - (np.progressMs || 0) + 4000));
      if (_etch.last && key !== _etch.last) { await etchLook(waiting); if (!_etch.queue.length) _etch.again = Date.now(); }
      // Spotify adds a song to the list a little after it ends
      else if (_etch.again && Date.now() - _etch.again < 60000 || Date.now() - _etch.checked > 600000) await etchLook(waiting);
      _etch.last = ending ? key : null;
      if (_etch.again && !_etch.queue.length && Date.now() - _etch.again < 60000) wait = Math.min(wait, 12000);
    }
  } catch (e) { console.error('Etchings', e); }
  clearTimeout(_etch.timer); _etch.timer = setTimeout(etchTick, wait);
}
async function etchLook(waiting) {
  if (_etch.busy) return; _etch.busy = true; _etch.checked = Date.now();
  try {
    const r = await window.api.spotifyRecentlyPlayed(); if (!r?.ok) return;
    const by = new Map();
    for (const x of r.data || []) { const t = etchPlay(x.track); if (!t) continue; if (!by.has(t.albumId)) by.set(t.albumId, []); by.get(t.albumId).push({ trackId: t.id, at: Date.parse(x.playedAt) || 0 }); }
    for (const [albumId, plays] of by) {
      const home = etchHome(db.albums.find(a => a.id === albumId)); if (!home || !waiting.has(home.id) || _etch.queue.some(q => q.id === home.id)) continue;
      const at = EC.finished(etchTracks(albumId), plays); if (!at) continue;
      const d = new Date(at), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const e = EC.pick(home.etchings, day); if (e) _etch.queue.push({ id: home.id, eid: e.id });   // resting on the day it finished: not yet
    }
    etchShow();
  } finally { _etch.busy = false; }
}
// The card waits while you record, duel, run an album, type or have a dialog open
function etchShow() {
  const q = _etch.queue[0]; if (!q) return;
  const al = db.albums.find(a => a.id === q.id), e = al?.etchings?.find(x => x.id === q.eid); if (!e) { _etch.queue.shift(); return etchShow(); }
  if (!npVisible()) { if (!_etch.told && settings.etchNotify !== false) { _etch.told = true; window.api.notice({ title: al.title, body: 'You left an etching on this record. Click to read it.' }); } return; }
  const ae = document.activeElement;
  if (_etch.shown || document.body.classList.contains('stream-on') || document.documentElement.classList.contains('duel-open') || runActive()
    || document.getElementById('modal-root').innerHTML.trim() || ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) { setTimeout(etchShow, 4000); return; }
  _etch.queue.shift(); _etch.told = false; _etch.shown = q;
  const el = document.createElement('div'); el.id = 'etch-card'; el.setAttribute('role', 'status');
  el.innerHTML = `<button class="icon-btn etch-x" title="Close" aria-label="Close" onclick="etchCardClose()"><i class="ti ti-x"></i></button>
    ${etchRecord(al, e.text, 'spin')}
    <div class="etch-eyebrow">From the runout of ${esc(al.title)}</div><p class="etch-line">${esc(e.text)}</p><div class="etch-when">${etchWhen(e)}</div>
    <div class="etch-acts"><button class="btn btn-sm btn-ghost" onclick="etchCardClose();npOpenAlbum('${al.id}')">Open release</button><button class="btn btn-sm" onclick="etchCardClose();etchWrite('${al.id}')"><i class="ti ti-writing"></i> Leave another</button></div>`;
  document.body.appendChild(el);
  e.seenAt = rdToday(); saveDb();
}
function etchCardClose() { document.getElementById('etch-card')?.remove(); _etch.shown = null; setTimeout(etchShow, 600); }
function etchStart() {
  document.addEventListener('visibilitychange', () => { if (npVisible()) { setTimeout(etchShow, 700); if (Date.now() - _etch.checked > 60000) { _etch.checked = 0; etchTick(); } } });
  setTimeout(etchTick, 8000);
}

// ─── Settings row and the field other places use ─────────────────────────────
const etchField = id => `<input type="text" id="${id}" class="etch-field" maxlength="${EC.MAX}" placeholder="Leave an etching (optional)" aria-label="Leave an etching (optional)" autocomplete="off" title="A private line. It comes back when you finish this record again">`;
function etchSettingsRow() {
  const on = settings.etchNotify !== false, b = (v, l) => `<button class="theme-switch-btn ${on === v ? 'on' : ''}" onclick="etchSetNotify(${v})">${l}</button>`;
  return `<div class="settings-row"><div><div class="settings-row-label">Etchings</div><div class="settings-row-hint">Get a Windows notification when a record with an etching ends while RUNOUT is hidden. It never shows your words. When off, the etching waits until you open RUNOUT.</div></div><div class="theme-switch-group">${b(true, 'On')}${b(false, 'Off')}</div></div>`;
}
async function etchSetNotify(on) { settings.etchNotify = on; await window.api.settingsWrite(settings); renderSettingsView(); }
