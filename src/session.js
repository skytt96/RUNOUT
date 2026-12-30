/* RUNOUT — Listening Sessions: plan a lineup to react to (song, album or a custom
   mix), follow along with Spotify, rate live, show a clean Stream view, wrap up.
   Throwaway: one session at a time, kept in settings.session until you end it.
   Loaded before the inline script: no page globals at load time. */

const SC = window.SessCore;
const _ss = { results: null, busy: false, msg: '', stream: false, wrap: false, dragFrom: -1, saveT: null, sig: '' };

function sess() { return settings && settings.session ? settings.session : null; }
function sessEnsure() { if (!settings.session) settings.session = { title: '', items: [], playlistId: null, newArtists: [], createdAt: new Date().toISOString() }; return settings.session; }
function sessSave() { clearTimeout(_ss.saveT); _ss.saveT = setTimeout(() => { window.api.settingsWrite(settings).catch(() => {}); }, 300); }
function sessKey() { return 's' + Math.random().toString(36).slice(2, 9); }
function sessScoreOf(it) { const m = npMatch(it.track); return m.track && m.track.score != null ? parseFloat(m.track.score) : null; }
function sessCur() { const s = sess(); if (!s) return -1; return SC.findCurrent(s.items, _np?.now?.track || null, it => sessScoreOf(it) != null); }
function sessOnPage() { return state.tab === 'nowplaying' && state.npTab === 'session' && !state.artistId && !state.festivalId && !state.gigId && !state.albumId; }

// ─── Adding ──────────────────────────────────────────────────────────────────
async function sessAddFromInput() {
  const el = document.getElementById('ss-q'); const q = el?.value.trim(); if (!q) return;
  if (SC.linkKind(q)) {
    _ss.busy = true; _ss.msg = 'Reading the link…'; sessRerender();
    const r = await window.api.sessionResolve(q);
    _ss.busy = false;
    if (!r.ok) { _ss.msg = r.error; sessRerender(); return; }
    const s = sessEnsure();
    if (!s.title && r.data.title) s.title = r.data.title;
    const res = SC.addTracks(s.items, r.data.tracks, sessKey); s.items = res.items;
    _ss.msg = `Added ${res.added} track${res.added === 1 ? '' : 's'}${res.dupes ? ` · ${res.dupes} already in the lineup` : ''}${r.data.skipped ? ` · ${r.data.skipped} skipped (only the first 100 public tracks)` : ''}`;
    el.value = ''; _ss.results = null; sessSave(); sessRerender();
    return;
  }
  _ss.busy = true; _ss.msg = 'Searching '+catName()+'…'; sessRerender();
  const r = await window.api.sessionSearchTracks(q);
  _ss.busy = false; _ss.msg = r.ok ? '' : r.error; _ss.results = r.ok ? r.data : null; sessRerender();
}
function sessAddResult(i) {
  const t = _ss.results?.[i]; if (!t) return;
  const s = sessEnsure(); const res = SC.addTracks(s.items, [t], sessKey); s.items = res.items;
  _ss.msg = res.added ? `Added ${t.title}` : `${t.title} is already in the lineup`; sessSave(); sessRerender();
}
// "React" buttons on Releases items and album pages
async function reactToRelease(spotifyAlbumId) {
  if (!spotifyAlbumId) return;
  toast('Adding to your listening session…');
  const r = await window.api.sessionResolve(isDz(spotifyAlbumId) ? 'deezer:album:' + spotifyAlbumId.slice(3) : 'spotify:album:' + spotifyAlbumId);
  if (!r.ok) { toast(r.error, 5000); return; }
  const s = sessEnsure(); if (!s.title && r.data.title) s.title = r.data.title;
  const res = SC.addTracks(s.items, r.data.tracks, sessKey); s.items = res.items; sessSave();
  state.npTab = 'session'; switchTab('nowplaying');
  toast(`Added ${res.added} track${res.added === 1 ? '' : 's'} to the session`);
}
function sessRemove(i) { const s = sess(); if (!s) return; s.items.splice(i, 1); sessSave(); sessRerender(); }
function sessTitle(v) { sessEnsure().title = v; sessSave(); }
function sessDragStart(i) { _ss.dragFrom = i; }
function sessDrop(i) { const s = sess(); if (!s || _ss.dragFrom < 0) return; s.items = SC.move(s.items, _ss.dragFrom, i); _ss.dragFrom = -1; sessSave(); sessRerender(); }
function sessEnd() {
  if (!sess()) return;
  settings.session = null; _ss.results = null; _ss.msg = ''; _ss.wrap = false; sessExitStream();
  window.api.settingsWrite(settings).catch(() => {}); sessRerender(); toast('Session ended — your scores are kept');
}

// ─── Rating (silent add for tracks not in the library — no dialog on stream) ─
// Rate any Spotify track: if it isn't in the library, its release is added first
// (silently — no dialog). Shared by Sessions and Scrobbles. Returns the library track.
async function rateSpotifyTrack(track, v, onNewArtist) {
  let m = npMatch(track);
  if (!m.track && v != null && track.album?.id) {
    if (m.state === 'album-incomplete') await fillAlbumTracks(m.album);
    else {
      const who = NpCore.primaryArtist(track, m.credited);
      const out = await libraryAddSpotifyAlbum({ spotifyAlbumId: track.album.id, spotifyArtistId: who.spotifyArtistId, artistName: who.artistName, artistId: who.artistId, artistImage: '' });
      if (out.newArtist && out.artist) {
        onNewArtist?.(out.artist);
        if (out.artist.spotifyId) window.api.spotifyGetArtist(out.artist.spotifyId).then(r => { if (r.ok && !out.artist.image) { out.artist.image = r.data.image || ''; out.artist.tags = [...new Set((r.data.genres || []).slice(0, 3).map(g => snapTag(g.toLowerCase())))]; saveDb(); } }).catch(() => {});
      }
    }
    m = npMatch(track);
  }
  if (!m.track) return null;
  m.track.score = v; if (v != null) m.track.heard = true;
  await saveDb();
  return m.track;
}
async function sessRate(i, raw) {
  const s = sess(); const it = s?.items[i]; if (!it) return;
  const v = String(raw).trim() === '' ? null : parseFloat(parseFloat(raw).toFixed(2));
  if (v !== null && (isNaN(v) || v < 1 || v > 10)) { toast('Scores go from 1 to 10'); return; }
  let t;
  try { t = await rateSpotifyTrack(it.track, v, a => { s.newArtists = [...new Set([...(s.newArtists || []), a.id])]; }); }
  catch (e) { toast(e.message, 5000); return; }
  if (!t) { if (v != null) toast("Couldn't find this track on its release"); return; }
  sessSave(); npRefreshUI(); sessRerender();
}

// ─── Send to Spotify ─────────────────────────────────────────────────────────
async function sessToSpotify() {
  const s = sess(); if (!s?.items.length) return;
  _ss.msg = 'Sending the lineup to Spotify…'; sessRerender();
  const r = await window.api.spotifySyncPlaylist({ playlistId: s.playlistId || null, name: `RUNOUT session — ${s.title || 'untitled'}`, description: 'Lineup from a RUNOUT listening session, in order.', uris: s.items.map(it => it.track.uri).filter(Boolean) });
  if (!r.ok) { _ss.msg = r.code === 'NO_LOGIN' ? 'Log in to Spotify (Settings) to send the lineup.' : r.error; sessRerender(); return; }
  s.playlistId = r.data.playlistId; sessSave();
  _ss.msg = `${r.data.created ? 'Created' : 'Updated'} the playlist with ${s.items.length} tracks — play it in Spotify and the session follows along.`; sessRerender();
}

// ─── Rendering ───────────────────────────────────────────────────────────────
function sessRowHtml(it, i, cur, big) {
  const t = it.track, sc = sessScoreOf(it), m = npMatch(t);
  const art = t.album?.image ? `<img src="${npEsc(t.album.image)}" alt="" loading="lazy">` : '';
  const state = i === cur ? 'cur' : (cur >= 0 && i < cur ? 'past' : '');
  return `<div class="ss-row ${state}" data-i="${i}" ${big ? '' : `draggable="true" ondragstart="sessDragStart(${i})" ondragover="event.preventDefault()" ondrop="sessDrop(${i})"`}>
    <div class="ss-n">${i === cur ? '<i class="ti ti-player-play-filled"></i>' : i + 1}</div>
    <div class="ss-art">${art}</div>
    <div class="ss-meta"><div class="ss-title">${npEsc(t.title)}</div><div class="ss-sub">${npEsc((t.artists || []).map(a => a.name).join(', '))}${big ? '' : ` · ${npEsc(t.album?.name || '')}`}</div></div>
    ${big ? (sc == null ? `<div class="ss-score empty">${i === cur ? 'now' : '—'}</div>` : `<div class="ss-score">${fmtScore(sc)}</div>`) : `<input type="number" class="ss-input" min="1" max="10" step="0.01" value="${sc != null ? sc : ''}" placeholder="—" title="${m.track ? 'Score' : 'Score — adds the release to your library'}" onchange="sessRate(${i},this.value)" onkeydown="if(event.key==='Enter')this.blur()">`}
    ${big ? '' : `<button class="icon-btn" onclick="sessRemove(${i})" title="Remove from lineup"><i class="ti ti-x"></i></button>`}
  </div>`;
}
function sessProgress(s, cur) {
  const sum = SC.summary(s.items, sessScoreOf);
  return `${cur >= 0 ? `Track ${cur + 1} of ${s.items.length}` : `${s.items.length} track${s.items.length === 1 ? '' : 's'}`}${sum.nRated ? ` · ${sum.nRated} rated · avg ${fmtScore(sum.avg)}` : ''}`;
}
function renderSessionTab(root) {
  const s = sess(), cur = sessCur(), now = _np?.now?.track;
  const off = s && now && cur < 0 && s.items.length ? `<div class="ss-off">Off-lineup: ${npEsc(now.title)} — ${npEsc((now.artists || []).map(a => a.name).join(', '))}</div>` : '';
  let h = `<div class="ss-add">
      <input type="search" id="ss-q" placeholder="Paste a Spotify track, album or playlist link — or search for a song" onkeydown="if(event.key==='Enter')sessAddFromInput()" ${_ss.busy ? 'disabled' : ''}>
      <button class="btn btn-accent" onclick="sessAddFromInput()" ${_ss.busy ? 'disabled' : ''}><i class="ti ti-plus"></i> Add</button>
    </div>
    ${_ss.msg ? `<div class="form-hint" style="margin:6px 0 0">${npEsc(_ss.msg)}</div>` : ''}
    ${_ss.results ? `<div class="spotify-results" style="margin-top:8px">${_ss.results.map((t, i) => `<div class="spotify-result" onclick="sessAddResult(${i})"><div class="sr-thumb">${t.album?.image ? `<img src="${npEsc(t.album.image)}" alt="">` : ''}</div><div class="sr-info"><div class="sr-title">${npEsc(t.title)}</div><div class="sr-meta">${npEsc((t.artists || []).map(a => a.name).join(', '))} · ${npEsc(t.album?.name || '')}</div></div><i class="ti ti-plus sr-add"></i></div>`).join('') || '<div class="search-loading">No results.</div>'}</div>` : ''}`;
  if (!s || !s.items.length) {
    h += `<div class="empty-state" style="margin-top:24px"><i class="ti ti-playlist"></i><p>Plan what you're about to react to: paste a link to a song, an album or a playlist, search for songs, or use <b>React</b> on a release in Releases or on an album page.</p></div>`;
    root.insertAdjacentHTML('beforeend', h); return;
  }
  h += `<div class="ss-head">
      <input type="text" class="ss-title-input" value="${npEsc(s.title)}" placeholder="Session title" oninput="sessTitle(this.value)">
      <div class="ss-actions">
        <button class="btn btn-sm" onclick="sessToSpotify()" title="Create or update a Spotify playlist in lineup order"><i class="ti ti-brand-spotify"></i> Send to Spotify</button>
        <button class="btn btn-sm btn-accent" onclick="sessEnterStream()"><i class="ti ti-broadcast"></i> Stream view</button>
        <button class="btn btn-sm" onclick="sessOpenWrap()"><i class="ti ti-flag"></i> Finish</button>
        <button class="btn btn-sm btn-ghost" onclick="if(confirm('End this session? Scores you gave are kept.'))sessEnd()">End session</button>
      </div>
    </div>
    <div class="ss-progress">${sessProgress(s, cur)}</div>${off}
    <div class="ss-list">${s.items.map((it, i) => sessRowHtml(it, i, cur, false)).join('')}</div>
    <div class="form-hint" style="margin-top:8px">Drag to reorder. Rating a track that isn't in your library adds its release (unlistened) — no dialog, so nothing pops up on stream.</div>`;
  root.insertAdjacentHTML('beforeend', h);
}
function sessRerender() {
  if (_ss.stream) renderStreamView();
  if (_ss.wrap) renderWrap();
  if (sessOnPage()) { const y = window.scrollY; renderNowPlayingView(); window.scrollTo(0, y); }
}
// Called after each Now Playing poll: follow the playing track
function sessSync() {
  const s = sess(); if (!s) return;
  const sig = JSON.stringify([sessCur(), _np?.now?.track?.spotifyId]);
  if (sig === _ss.sig) return; _ss.sig = sig;
  if (document.activeElement?.classList?.contains('ss-input') || document.activeElement?.classList?.contains('ss-title-input')) return;
  sessRerender();
  setTimeout(() => document.querySelector(_ss.stream ? '#stream-view .ss-row.cur' : '.ss-list .ss-row.cur')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
}

// ─── Stream view ─────────────────────────────────────────────────────────────
function sessEnterStream() { _ss.stream = true; document.body.classList.add('stream-on'); renderStreamView(); }
function sessExitStream() { _ss.stream = false; document.body.classList.remove('stream-on'); document.getElementById('stream-view')?.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _ss.stream) { e.stopPropagation(); sessExitStream(); } }, true);
function renderStreamView() {
  const s = sess(); if (!s) { sessExitStream(); return; }
  let el = document.getElementById('stream-view');
  if (!el) { el = document.createElement('div'); el.id = 'stream-view'; document.body.appendChild(el); }
  if (el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const cur = sessCur(), it = cur >= 0 ? s.items[cur] : null, t = it?.track;
  const curSc = it ? sessScoreOf(it) : null;
  el.innerHTML = `<button class="sv-exit" onclick="sessExitStream()" title="Leave stream view (Esc)"><i class="ti ti-x"></i></button>
    <div class="sv-top"><div class="np-eyebrow">Listening session</div><div class="sv-title">${npEsc(s.title || 'Untitled session')}</div><div class="sv-progress">${sessProgress(s, cur)}</div></div>
    <div class="sv-main">
      <div class="sv-now">${t ? `
        <div class="sv-art">${t.album?.imageLarge || t.album?.image ? `<img src="${npEsc(t.album.imageLarge || t.album.image)}" alt="">` : ''}</div>
        <div class="np-eyebrow" style="margin-top:22px">Now · track ${cur + 1}</div>
        <div class="sv-now-title">${npEsc(t.title)}</div>
        <div class="sv-now-sub">${npEsc((t.artists || []).map(a => a.name).join(', '))} · ${npEsc(t.album?.name || '')}</div>
        <div class="sv-rate"><input type="number" class="ss-input sv-input" min="1" max="10" step="0.01" value="${curSc != null ? curSc : ''}" placeholder="—" onchange="sessRate(${cur},this.value)" onkeydown="if(event.key==='Enter')this.blur()"><span>/10</span></div>`
        : `<div class="sv-wait"><div class="np-eyebrow">Up next</div><div class="sv-now-title">${npEsc(s.items.find(x => sessScoreOf(x) == null)?.track.title || s.items[0].track.title)}</div><div class="sv-now-sub">Start the lineup in Spotify</div></div>`}
      </div>
      <div class="sv-list">${s.items.map((x, i) => sessRowHtml(x, i, cur, true)).join('')}</div>
    </div>`;
  el.querySelector('.ss-row.cur')?.scrollIntoView({ block: 'nearest' });
}

// ─── Wrap-up ─────────────────────────────────────────────────────────────────
function sessOpenWrap() { _ss.wrap = true; renderWrap(); }
function sessCloseWrap() { _ss.wrap = false; closeModal(); }
function renderWrap() {
  const s = sess(); if (!s) return;
  const sum = SC.summary(s.items, sessScoreOf);
  const newA = (s.newArtists || []).map(id => getArtist(id)).filter(Boolean);
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)sessCloseWrap()"><div class="modal modal-wide">
    <div class="np-eyebrow">Session wrap-up</div><div class="modal-title" style="margin-top:4px">${npEsc(s.title || 'Untitled session')}</div>
    <div class="stat-grid" style="margin:12px 0 16px">
      <div class="stat-card"><div class="stat-label">Rated</div><div class="stat-value">${sum.nRated}/${sum.n}</div></div>
      <div class="stat-card"><div class="stat-label">Average</div><div class="stat-value">${sum.avg != null ? fmtScore(sum.avg) : '—'}</div></div>
      <div class="stat-card"><div class="stat-label">Best</div><div class="stat-value" style="font-size:18px">${sum.best ? npEsc(sum.best.it.track.title) : '—'}</div></div>
      <div class="stat-card"><div class="stat-label">Lowest</div><div class="stat-value" style="font-size:18px">${sum.worst ? npEsc(sum.worst.it.track.title) : '—'}</div></div>
    </div>
    <div class="bl-list" style="max-height:44vh">${sum.ranked.map((x, i) => `<div class="top-row"><div class="top-rank">${i + 1}</div><div class="top-info"><div class="top-title">${npEsc(x.it.track.title)}</div><div class="top-sub">${npEsc((x.it.track.artists || []).map(a => a.name).join(', '))}</div></div><div class="top-score">${fmtScore(x.s)}</div></div>`).join('') || '<div class="form-hint" style="padding:12px 4px">Nothing rated yet.</div>'}</div>
    ${newA.length ? `<div class="form-hint" style="margin-top:12px">New artists added during the session (check their kind and details): ${newA.map(a => `<span class="np-link" onclick="sessCloseWrap();goArtist('${a.id}')">${npEsc(a.name)}</span>`).join(', ')}</div>` : ''}
    <div class="form-actions"><button class="btn" onclick="sessCloseWrap()">Back to session</button>
      <button class="btn" ${sum.nRated ? '' : 'disabled'} onclick="sessShare()"><i class="ti ti-photo"></i> Save image</button>
      <button class="btn btn-accent" onclick="sessCloseWrap();sessEnd()">End session</button></div>
  </div></div>`;
}
async function sessShare() {
  const s = sess(); const sum = SC.summary(s.items, sessScoreOf); if (!sum.nRated) return;
  const W = 1080, rows = sum.ranked.slice(0, 12), H = 360 + rows.length * 74 + 80;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  await document.fonts.ready;
  x.fillStyle = '#111315'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#B6F24A'; x.font = '500 22px "JetBrains Mono"'; x.fillText('LISTENING SESSION', 64, 92);
  x.fillStyle = '#E9EBE6'; x.font = '700 56px "Schibsted Grotesk"'; wrapText(x, s.title || 'Untitled session', 64, 160, W - 128, 62, 2);
  x.fillStyle = '#A6ABA6'; x.font = '500 26px "Instrument Sans"'; x.fillText(`${sum.nRated} rated · average ${fmtScore(sum.avg)}`, 64, 270);
  x.strokeStyle = '#2E3236'; x.lineWidth = 2; x.beginPath(); x.moveTo(64, 310); x.lineTo(W - 64, 310); x.stroke();
  for (let i = 0; i < rows.length; i++) {
    const y = 360 + i * 74, r = rows[i];
    x.fillStyle = '#8E9490'; x.font = '500 24px "JetBrains Mono"'; x.fillText(String(i + 1).padStart(2, '0'), 64, y + 8);
    x.fillStyle = '#E9EBE6'; x.font = '600 30px "Instrument Sans"'; x.fillText(clip(x, r.it.track.title, 700), 140, y);
    x.fillStyle = '#8E9490'; x.font = '500 22px "Instrument Sans"'; x.fillText(clip(x, (r.it.track.artists || []).map(a => a.name).join(', '), 700), 140, y + 30);
    x.fillStyle = i === 0 ? '#FFC75A' : '#C2C6C1'; x.font = '700 34px "JetBrains Mono"'; x.textAlign = 'right'; x.fillText(fmtScore(r.s), W - 64, y + 10); x.textAlign = 'left';
  }
  function clip(ctx, t, w) { if (ctx.measureText(t).width <= w) return t; while (t.length && ctx.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
  function wrapText(ctx, t, x0, y0, w, lh, max) { const words = t.split(' '); let line = '', n = 0; for (const wd of words) { const tst = line ? line + ' ' + wd : wd; if (ctx.measureText(tst).width > w && line) { ctx.fillText(line, x0, y0 + n * lh); n++; line = wd; if (n >= max) return; } else line = tst; } if (line && n < max) ctx.fillText(line, x0, y0 + n * lh); }
  const r = await window.api.saveImage(c.toDataURL('image/png'), `session-${(s.title || 'untitled').replace(/[^\w-]+/g, '-').slice(0, 40)}.png`);
  if (r?.ok !== false) toast('Image saved');
}
