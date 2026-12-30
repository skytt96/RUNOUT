/* RUNOUT — Last.fm: Scrobbles page, play counts in the library, and
   "Played a lot, never rated". Read-only (username + API key).
   Loaded before the inline script: no page globals at load time. */

const LF = window.LfCore;
const _lf = { idx: null, idxLoading: false, idxError: null, info: null, recent: null, recentErr: null, top: { kind: 'artists', period: '7day', page: 1, items: null, totalPages: 1, loading: false, err: null } };
const LF_PERIODS = [['7day', '7 days'], ['1month', '1 month'], ['3month', '3 months'], ['6month', '6 months'], ['12month', '12 months'], ['overall', 'All time']];

function lfReady() { return !!(settings && settings.lastfmUser && settings.lastfmKey); }
function lfLib() { return LF.libIndex({ artists: db.artists, albums: db.albums, tracks: db.tracks }); }
const lfN = n => Number(n || 0).toLocaleString('da-DK');

// ─── All-time play-count index (cached 6 h in the main process) ──────────────
async function lfEnsureIndex() {
  if (!lfReady() || _lf.idx || _lf.idxLoading) return;
  _lf.idxLoading = true;
  const out = {};
  for (const kind of ['artists', 'albums', 'tracks']) {
    const r = await window.api.lastfmIndex(kind);
    if (!r.ok) { _lf.idxError = r.error; _lf.idxLoading = false; return; }
    out[kind] = r.data.items; out[kind + 'Map'] = LF.counts(r.data.items, kind); out.at = r.data.cachedAt || Date.now();
  }
  _lf.idx = out; _lf.idxLoading = false;
  lfDecorate();
  if (state.tab === 'stats' && statsFilter.tab === 'todo' && !state.albumId && !state.artistId) renderStatsResults();
}
// Fill play-count placeholders on artist pages, album pages and track rows
function lfDecorate() {
  if (!lfReady()) return;
  if (!_lf.idx) { if (document.querySelector('[data-lf-artist],[data-lf-album],[data-lf-track]')) lfEnsureIndex(); return; }
  document.querySelectorAll('[data-lf-artist]').forEach(el => { const n = LF.artistCount(_lf.idx.artistsMap, el.dataset.lfArtist); el.textContent = n ? `${lfN(n)} scrobbles` : ''; el.style.display = n ? '' : 'none'; });
  document.querySelectorAll('[data-lf-album]').forEach(el => { const [a, t] = el.dataset.lfAlbum.split('␟'); const n = LF.albumCount(_lf.idx.albumsMap, a, t); el.textContent = n ? `${lfN(n)} scrobbles` : ''; el.style.display = n ? '' : 'none'; });
  document.querySelectorAll('[data-lf-track]').forEach(el => { const [a, t] = el.dataset.lfTrack.split('␟'); const n = LF.trackCount(_lf.idx.tracksMap, a, t); el.textContent = n ? `${lfN(n)}×` : ''; el.title = n ? `${n} scrobbles on Last.fm` : ''; });
}
const lfKey = (a, b) => esc(`${a}␟${b}`);

// ─── Rating a Last.fm row ────────────────────────────────────────────────────
// In the library → save. Not in the library → find it on Spotify and add its release silently.
async function lfRate(artist, title, raw, el) {
  const v = String(raw).trim() === '' ? null : parseFloat(parseFloat(raw).toFixed(2));
  if (v !== null && (isNaN(v) || v < 1 || v > 10)) { toast('Scores go from 1 to 10'); return; }
  const L = lfLib(); let t = LF.trackOf(L, artist, title);
  if (t) { t.score = v; if (v != null) t.heard = true; await saveDb(); npRefreshUI(); lfAfterRate(el); return; }
  if (v == null) return;
  if (el) el.disabled = true;
  try {
    const r = await window.api.sessionSearchTracks(`${title} ${artist}`);
    const hit = r.ok ? r.data.find(x => NpCore.sameSong(x.title, title) && (x.artists || []).some(a => NpCore.normName(a.name) === NpCore.normName(artist))) : null;
    if (!hit) { toast(`Couldn't find “${title}” by ${artist} on ${catName()}`, 5000); if (el) { el.disabled = false; el.value = ''; } return; }
    t = await rateSpotifyTrack(hit, v);
    if (!t) { toast("Couldn't find this track on its release", 5000); if (el) el.disabled = false; return; }
    toast(`Added ${hit.album?.name || 'the release'} and rated ${title}`);
  } catch (e) { toast(e.message, 5000); if (el) el.disabled = false; return; }
  npRefreshUI(); lfAfterRate(el);
}
function lfAfterRate() {
  if (state.tab === 'scrobbles' && !state.artistId && !state.albumId) renderScrobblesView();
  else if (state.tab === 'stats' && statsFilter.tab === 'todo') renderStatsResults();
}
function lfScoreCell(artist, title, t) {
  return `<input type="number" class="ss-input lf-input" min="1" max="10" step="0.01" value="${t?.score != null ? t.score : ''}" placeholder="—" title="${t ? 'Score' : 'Score — finds it on '+catName()+' and adds the release to your library'}" onclick="event.stopPropagation()" onchange="lfRate(${esc(JSON.stringify(artist))},${esc(JSON.stringify(title))},this.value,this)" onkeydown="if(event.key==='Enter')this.blur()">`;
}
function lfOpenTrack(trackId) { const t = db.tracks.find(x => x.id === trackId); const al = t && db.albums.find(a => a.id === t.albumId); if (al) { goArtist(al.artistId); goAlbum(al.id); } }

// ─── Scrobbles page ──────────────────────────────────────────────────────────
async function lfLoadPage() {
  const [info, recent] = await Promise.all([window.api.lastfmInfo(), window.api.lastfmRecent()]);
  _lf.info = info.ok ? info.data : { error: info.error };
  if (recent.ok) { _lf.recent = recent.data.items; _lf.recentErr = null; } else _lf.recentErr = recent.error;
  if (state.tab === 'scrobbles') renderScrobblesView();
  lfLoadTop();
}
async function lfLoadTop(more) {
  const T = _lf.top; if (T.loading) return;
  T.loading = true; T.err = null; if (!more) { T.page = 1; T.items = null; }
  if (state.tab === 'scrobbles') renderScrobblesView();
  const r = await window.api.lastfmTop({ kind: T.kind, period: T.period, page: T.page });
  T.loading = false;
  if (r.ok) { T.items = (more ? (T.items || []) : []).concat(r.data.items); T.totalPages = r.data.totalPages; } else T.err = r.error;
  if (state.tab === 'scrobbles') renderScrobblesView();
}
function lfSetTop(k, v) { _lf.top[k] = v; lfLoadTop(); }
function lfMore() { _lf.top.page++; lfLoadTop(true); }
function lfAgo(ms) {
  const d = new Date(ms), now = new Date();
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  return days === 0 ? hm : days === 1 ? `Yesterday ${hm}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm}`;
}
function renderScrobblesView() {
  const root = document.getElementById('view-root');
  let h = `<div class="page-header"><div class="page-title">Scrobbles</div>${lfReady() ? `<div class="page-actions"><button class="btn btn-sm btn-ghost" onclick="lfLoadPage()"><i class="ti ti-refresh"></i> Refresh</button></div>` : ''}</div>`;
  if (!lfReady()) {
    root.innerHTML = h + `<div class="np-login"><i class="ti ti-brand-lastfm"></i><div><div class="np-title">Connect Last.fm</div>
      <div class="np-sub">Add your Last.fm username and a free API key in Settings to see what you've scrobbled. RUNOUT only reads — it never scrobbles.</div>
      <button class="btn btn-sm" style="margin-top:10px" onclick="switchTab('settings')">Open Settings</button></div></div>`;
    return;
  }
  if (!_lf.info && !_lf.loadingPage) { _lf.loadingPage = true; lfLoadPage().finally(() => { _lf.loadingPage = false; }); }
  const I = _lf.info, L = lfLib();
  if (I?.error) h += `<div class="lyr-msg">${esc(I.error)}</div>`;
  else if (I) {
    const days = I.registered ? Math.max(1, Math.round((Date.now() - I.registered) / 864e5)) : null;
    h += `<div class="stat-grid" style="margin-bottom:1.5rem">
      <div class="stat-card"><div class="stat-label">Scrobbles</div><div class="stat-value">${lfN(I.playcount)}</div></div>
      <div class="stat-card"><div class="stat-label">Since</div><div class="stat-value" style="font-size:22px">${I.registered ? new Date(I.registered).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</div></div>
      <div class="stat-card"><div class="stat-label">Per day</div><div class="stat-value">${days ? Math.round(I.playcount / days) : '—'}</div></div>
      <div class="stat-card"><div class="stat-label">User</div><div class="stat-value" style="font-size:20px">${esc(I.name || settings.lastfmUser)}</div></div>
    </div>`;
  } else h += `<div class="lyr-msg">Loading Last.fm…</div>`;

  // Top lists
  const T = _lf.top;
  h += `<div class="lf-grid"><div>
    <div class="stats-sec-hd"><div class="seg">${[['artists', 'Artists'], ['albums', 'Albums'], ['tracks', 'Tracks']].map(([k, l]) => `<button class="seg-btn ${T.kind === k ? 'on' : ''}" onclick="lfSetTop('kind','${k}')">${l}</button>`).join('')}</div>
      <select onchange="lfSetTop('period',this.value)">${LF_PERIODS.map(([k, l]) => `<option value="${k}" ${T.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  if (T.err) h += `<div class="lyr-msg">${esc(T.err)}</div>`;
  else if (!T.items) h += `<div class="lyr-msg">Loading…</div>`;
  else if (!T.items.length) h += `<div class="lyr-msg">Nothing scrobbled in this period.</div>`;
  else {
    const max = T.items[0]?.n || 1;
    h += `<div class="lf-list">` + T.items.map((x, i) => {
      let right = '', open = '', sub = '';
      if (T.kind === 'artists') {
        const a = LF.artistOf(L, x.artist), avg = a ? artistAvg(a.id) : null;
        right = `<span class="lf-mine">${a ? (avg != null ? fmtScore(avg) : 'unrated') : 'not in library'}</span>`;
        open = a ? `onclick="goArtist('${a.id}')"` : '';
      } else if (T.kind === 'albums') {
        const al = LF.albumOf(L, x.artist, x.title);
        right = `<span class="lf-mine">${al ? (al.score != null ? fmtScore(al.score) : 'unrated') : 'not in library'}</span>`;
        open = al ? `onclick="statsOpenAlbum('${al.id}')"` : ''; sub = esc(x.artist);
      } else {
        const t = LF.trackOf(L, x.artist, x.title);
        right = lfScoreCell(x.artist, x.title, t); open = t ? `onclick="lfOpenTrack('${t.id}')"` : ''; sub = esc(x.artist);
      }
      return `<div class="lf-row ${open ? 'clickable' : ''}" ${open}>
        <div class="top-rank">${i + 1}</div>
        <div class="top-info"><div class="top-title">${esc(T.kind === 'artists' ? x.artist : x.title)}</div>${sub ? `<div class="top-sub">${sub}</div>` : ''}
          <div class="lf-bar"><div style="width:${Math.max(2, x.n / max * 100)}%"></div></div></div>
        <div class="lf-n">${lfN(x.n)}</div>
        <div class="lf-right">${right}</div>
      </div>`;
    }).join('') + `</div>` + (T.page < T.totalPages ? `<button class="btn btn-sm btn-ghost" style="margin-top:10px" onclick="lfMore()" ${T.loading ? 'disabled' : ''}>Show more</button>` : '');
  }
  // Recent
  h += `</div><div>
    <div class="stats-sec-hd"><div class="section-label" style="margin:0">Recent scrobbles</div></div>`;
  if (_lf.recentErr) h += `<div class="lyr-msg">${esc(/private/i.test(_lf.recentErr) ? 'Your recent listening is hidden on Last.fm (privacy setting) — top lists still work.' : _lf.recentErr)}</div>`;
  else if (!_lf.recent) h += `<div class="lyr-msg">Loading…</div>`;
  else h += `<div class="lf-list">` + _lf.recent.map(x => {
    const t = LF.trackOf(L, x.artist, x.title);
    return `<div class="lf-row ${t ? 'clickable' : ''}" ${t ? `onclick="lfOpenTrack('${t.id}')"` : ''}>
      <div class="np-art-sm">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : ''}</div>
      <div class="top-info"><div class="top-title">${esc(x.title)}</div><div class="top-sub">${esc(x.artist)}${x.album ? ` · ${esc(x.album)}` : ''}</div></div>
      <div class="np-when">${x.nowPlaying ? '<span class="lf-now">Now</span>' : x.at ? lfAgo(x.at) : ''}</div>
      <div class="lf-right">${lfScoreCell(x.artist, x.title, t)}</div>
    </div>`;
  }).join('') + `</div>`;
  h += `</div></div>`;
  root.innerHTML = h;
}

// ─── Stats → To do: "Played a lot, never rated" ─────────────────────────────
function lfTodoHtml() {
  if (!lfReady()) return '';
  if (!_lf.idx) { lfEnsureIndex(); return `<div class="section-label" style="margin-bottom:10px;">Played a lot, never rated</div><p class="todo-empty">${_lf.idxError ? esc(_lf.idxError) : 'Loading your scrobble history…'}</p>`; }
  const rows = LF.playedUnrated(_lf.idx.tracks, lfLib(), 50);
  return `<div class="section-label" style="margin-bottom:10px;">Played a lot, never rated · ${rows.length}</div>` + (rows.length ? `<div class="backlog-list" style="margin-bottom:1.75rem;">` + rows.map(x => `<div class="backlog-row ${x.track ? 'clickable' : ''}" ${x.track ? `onclick="lfOpenTrack('${x.track.id}')"` : ''}>
      <div class="backlog-info"><div class="backlog-title">${esc(x.title)}</div><div class="backlog-sub">${esc(x.artist)} · ${lfN(x.n)} scrobbles${x.track ? '' : ' · not in library'}</div></div>
      <div class="rel-score">${lfScoreCell(x.artist, x.title, x.track)}</div></div>`).join('') + `</div>` : `<p class="todo-empty">Everything you play a lot is rated.</p>`);
}

// ─── Settings ────────────────────────────────────────────────────────────────
function lfSettingsHtml() {
  return `<div class="settings-section">
    <div class="settings-section-title">Last.fm</div>
    <div class="settings-row-hint" style="margin-bottom:14px;">Shows what you've scrobbled: the Scrobbles page, play counts in your library, and "Played a lot, never rated" in Stats. Read-only — RUNOUT never scrobbles. Get a free API key at last.fm/api/account/create (leave the callback URL empty; the shared secret isn't needed).</div>
    <div class="form-row"><label class="form-label">Username</label><input type="text" id="s-lf-user" value="${esc(settings.lastfmUser || '')}" autocomplete="off"></div>
    <div class="form-row"><label class="form-label">API key</label><input type="password" id="s-lf-key" value="${esc(settings.lastfmKey || '')}" autocomplete="off"></div>
    <div class="form-actions" style="justify-content:flex-start;"><button class="btn btn-accent" onclick="lfSaveSettings()">Save</button><button class="btn btn-ghost" onclick="lfTestSettings()">Test</button></div>
    <div id="s-lf-status" style="margin-top:10px;font-size:12px;font-family:var(--mono);"></div>
  </div>`;
}
async function lfSaveSettings() {
  settings.lastfmUser = document.getElementById('s-lf-user').value.trim();
  settings.lastfmKey = document.getElementById('s-lf-key').value.trim();
  await window.api.settingsWrite(settings);
  _lf.idx = null; _lf.info = null; _lf.recent = null; _lf.top.items = null; _lf.idxError = null;
  toast('Last.fm saved'); lfTestSettings();
}
async function lfTestSettings() {
  const el = document.getElementById('s-lf-status'); if (!el) return;
  el.textContent = 'Checking Last.fm…';
  const r = await window.api.lastfmTest({ user: document.getElementById('s-lf-user').value.trim(), key: document.getElementById('s-lf-key').value.trim() });
  el.innerHTML = r.ok ? `<span style="color:var(--aurora)">✓ ${esc(r.data.name)} · ${lfN(r.data.playcount)} scrobbles since ${new Date(r.data.registered).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>` : `<span class="pm-bad">${esc(r.error)}</span>`;
}
