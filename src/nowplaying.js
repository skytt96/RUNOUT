/* RUNOUT — Now Playing: a bottom bar showing what Spotify is playing, with your
   RUNOUT score and Heard flag beside it, plus a page with Recently played.
   Read-only towards Spotify. Loaded before the inline script: no page globals at load time. */

const NP = window.NpCore;
const _np = {
  started: false, timer: null, now: null, needs: null, err: null,
  recent: null, recentLoading: false, recentErr: null, recentFilter: 'all',
  barSig: '', lockId: null, adding: false
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
function npLib() { return { tracks: db.tracks, albums: db.albums, artists: db.artists }; }
function npMatch(sp) {
  const m = NP.match(sp, npLib());
  if ((m.state === 'missing' || m.state === 'new-artist') && sp?.album?.id) {
    const al = db.albums.find(a => a.spotifyId === sp.album.id);
    if (al) return { ...m, state: 'album-incomplete', album: al, artist: getArtist(al.artistId) || null };
  }
  return m;
}
// The album is in the library but this track isn't (e.g. a synced release
// without tracks): fetch the album's tracks once, automatically.
const _npPulled = new Map(); // albumId → 'pulling' | 'done' | 'failed'
async function npAutoPull(al) {
  if (!al || _npPulled.has(al.id)) return;
  _npPulled.set(al.id, 'pulling'); _np.barSig = ''; npRenderBar(); npRefreshNowCard();
  try { await fillAlbumTracks(al); await saveDb(); _npPulled.set(al.id, 'done'); }
  catch (e) { _npPulled.set(al.id, 'failed'); }
  _np.barSig = ''; npRenderBar(); npRefreshNowCard();
  if (state.tab === 'nowplaying' && !state.artistId && !state.festivalId && !state.albumId) { if (!document.activeElement?.closest?.('.np-now,.np-recent')) npRerenderPage(); }
  else if (!document.activeElement?.closest?.('.track-row')) refreshView();
}
function npRetryPull(albumId) { _npPulled.delete(albumId); npAutoPull(db.albums.find(a => a.id === albumId)); }
function npVisible() { return document.visibilityState === 'visible'; }
function npReady() { return !!(settings && settings.spotifyLoggedIn && settings.spotifyPlaybackOk); }
function npArtistLine(sp) { return (sp.artists || []).map(a => a.name).join(', '); }
function npEsc(s) { return esc(s == null ? '' : String(s)); }

function npChip(m) {
  const t = m.track;
  if (m.state === 'rated') return ''; // the score box already shows it
  if (m.state === 'unrated') return `<span class="np-chip unrated">Unrated${t.heard ? ' · heard' : ''}</span>`;
  if (m.state === 'missing') return `<span class="np-chip missing">Not in library</span>`;
  if (m.state === 'new-artist') return `<span class="np-chip missing">New artist</span>`;
  if (m.state === 'album-incomplete') return `<span class="np-chip missing">${_npPulled.get(m.album.id) === 'done' ? 'Not on this release' : 'Album in library'}</span>`;
  return `<span class="np-chip plain">Not a music track</span>`;
}

// Score stepper + Heard toggle for a library track, or "Add album" for one that isn't in it.
function npControls(m, ctx) {
  if (m.state === 'not-music') return '';
  if (m.state === 'album-incomplete') {
    const st = _npPulled.get(m.album.id);
    if (st === 'pulling' || (!st && ctx === 'now')) return `<button class="btn btn-sm" disabled><i class="ti ti-loader-2"></i> Getting tracks…</button>`;
    if (!st || st === 'failed') return `<button class="btn btn-sm" onclick="npRetryPull('${m.album.id}')"><i class="ti ti-download"></i> Pull tracks to rate</button>`;
    return ''; // pulled, but Spotify's list doesn't include this track
  }
  if (m.state === 'missing' || m.state === 'new-artist') {
    return `<button class="btn btn-sm" ${_np.adding ? 'disabled' : ''} onclick="npAddAlbum('${ctx}')" title="Adds the whole album to your library (unlistened, unscored), then you can rate this track"><i class="ti ti-plus"></i> Add album to rate</button>`;
  }
  const t = m.track, heard = NP.isHeard(t);
  return `<button class="icon-btn np-heard ${heard ? 'on' : ''}" onclick="npToggleHeard('${t.id}')" title="${t.score != null ? 'Rated tracks count as heard' : heard ? 'Heard — click to undo' : 'Mark as heard without rating'}"><i class="ti ti-ear"></i></button>
    <div class="score-stepper" data-np-track="${t.id}">
      <input type="number" class="track-score-input" min="1" max="10" step="0.01" value="${t.score != null ? t.score : ''}" placeholder="—" title="Score 1–10"
        onfocus="npLock('${t.id}')" onblur="npUnlock()" onchange="npRate('${t.id}',this.value)">
      <div class="score-stepper-arrows">
        <button type="button" tabindex="-1" onmousedown="event.preventDefault()" onclick="npStep(this,0.1)" title="+0.1"><i class="ti ti-chevron-up"></i></button>
        <button type="button" tabindex="-1" onmousedown="event.preventDefault()" onclick="npStep(this,-0.1)" title="-0.1"><i class="ti ti-chevron-down"></i></button>
      </div>
    </div>`;
}
function npTitleLink(m, sp) {
  return m.album ? `<span class="np-link" onclick="npOpenAlbum('${m.album.id}')" title="Open in your library">${npEsc(sp.title)}</span>` : npEsc(sp.title);
}

// ─── Polling ─────────────────────────────────────────────────────────────────
function npStart() {
  if (_np.started) return; _np.started = true;
  document.addEventListener('visibilitychange', () => { if (npVisible()) npPoll(); else npSchedule(); });
  npPoll();
}
function npSchedule() {
  clearTimeout(_np.timer); _np.timer = null;
  if (!npReady()) return;
  const d = NP.pollDelay({ visible: npVisible(), playing: !!_np.now?.playing });
  if (d != null) _np.timer = setTimeout(npPoll, d);
}
async function npPoll() {
  clearTimeout(_np.timer); _np.timer = null;
  if (!npReady()) { _np.now = null; _np.needs = settings?.spotifyLoggedIn ? 'scope' : 'login'; npRenderBar(); npRerenderPage(); return; }
  if (!npVisible()) return;
  let res;
  try { res = await window.api.spotifyNowPlaying(); } catch (e) { res = { ok: false, error: e.message }; }
  if (res.ok) { _np.now = res.data; _np.needs = null; _np.err = null; }
  else if (res.needsLogin || res.needsScope) {
    _np.now = null; _np.needs = res.needsLogin ? 'login' : 'scope';
    if (res.needsScope) settings.spotifyPlaybackOk = false;
    if (res.needsLogin) settings.spotifyLoggedIn = false;
  } else _np.err = res.error; // network hiccup: keep the last state, try again next tick
  npRenderBar();
  lyrSync();
  sessSync();
  try { prAfterPoll(); } catch (e) { console.error('Discord status', e); }
  try { runTick(); } catch (e) { console.error("Album Run", e); }
  if (state.tab === 'nowplaying' && !state.artistId && !state.festivalId) npRefreshNowCard();
  npSchedule();
}
function npLock(id) { _np.lockId = id; }
function npUnlock() { setTimeout(() => { if (!document.activeElement?.closest?.('#np-bar,.np-now,.np-recent')) { _np.lockId = null; npRenderBar(); } }, 0); }

// ─── Bottom bar ──────────────────────────────────────────────────────────────
function npRenderBar() {
  let bar = document.getElementById('np-bar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'np-bar'; document.body.appendChild(bar); }
  const sp = _np.now?.track;
  const show = !!sp && npReady();
  document.body.classList.toggle('np-on', show);
  if (!show) { bar.innerHTML = ''; _np.barSig = ''; return; }
  if (_np.lockId && bar.contains(document.activeElement)) return; // don't yank the track you're rating
  const m = npMatch(sp);
  if (m.state === 'album-incomplete') setTimeout(() => npAutoPull(m.album), 0);
  const t = m.track;
  const sig = JSON.stringify([lyrOpen(), sp.spotifyId, sp.title, _np.now.playing, m.state, t?.id, t?.score, t?.heard, _np.adding, state.tab === 'nowplaying']);
  if (sig === _np.barSig) return;
  _np.barSig = sig;
  const art = sp.album?.image ? `<img class="np-art" src="${npEsc(sp.album.image)}" alt="">` : `<div class="np-art np-art-empty"><i class="ti ti-music"></i></div>`;
  bar.innerHTML = `<button type="button" class="np-open np-open-art" onclick="switchTab('nowplaying')" title="Open Now Playing" aria-label="Open Now Playing">${art}</button>
    <div class="np-meta">
      <button type="button" class="np-open np-eyebrow" onclick="switchTab('nowplaying')" title="Open Now Playing">${_np.now.playing ? 'Now playing' : 'Paused'}<i class="ti ti-chevron-right" aria-hidden="true"></i></button>
      <div class="np-title">${npTitleLink(m, sp)}</div>
      <div class="np-sub">${npEsc(npArtistLine(sp))}${sp.album?.name ? ` · ${npEsc(sp.album.name)}` : ''}</div>
    </div>
    <div class="np-right">
      ${npChip(m)}
      ${npControls(m, 'now')}
      <button class="icon-btn np-lyr-btn ${lyrOpen() ? 'on' : ''}" onclick="lyrToggle()" title="Lyrics"><i class="ti ti-quote"></i></button>
      <button class="icon-btn np-expand" onclick="switchTab('nowplaying')" title="Open Now Playing and Recently played"><i class="ti ti-arrows-maximize"></i></button>
    </div>`;
}

// ─── Actions ─────────────────────────────────────────────────────────────────
async function npRate(trackId, raw) {
  const t = db.tracks.find(x => x.id === trackId); if (!t) return;
  const v = String(raw).trim() === '' ? null : parseFloat(parseFloat(raw).toFixed(2));
  if (v !== null && (isNaN(v) || v < 1 || v > 10)) { toast('Scores go from 1 to 10'); return; }
  t.score = v; if (v != null) t.heard = true;
  await saveDb();
  npAfterChange(t);
}
function npStep(btn, delta) {
  const wrap = btn.closest('.score-stepper'); const input = wrap.querySelector('.track-score-input');
  let v = parseFloat(input.value); if (isNaN(v)) v = delta > 0 ? 1 : 10;
  v = Math.max(1, Math.min(10, parseFloat((v + delta).toFixed(2))));
  input.value = v; if (typeof paintScore === 'function') paintScore(input); input.focus();
  npRate(wrap.dataset.npTrack, String(v));
}
async function toggleTrackHeard(trackId) {
  const t = db.tracks.find(x => x.id === trackId); if (!t) return;
  if (t.score != null) { toast('Rated tracks always count as heard'); return; }
  t.heard = !t.heard; await saveDb();
  npAfterChange(t);
}
const npToggleHeard = toggleTrackHeard;
function npAfterChange(t) {
  _np.barSig = '';
  maybeNudgeListened(t.albumId);
  if (!_np.lockId || !document.getElementById('np-bar')?.contains(document.activeElement)) npRenderBar();
  if (state.albumId && state.albumId === t.albumId) { if (document.activeElement?.tagName === 'INPUT' && document.activeElement.closest('.track-row')) updateListenNudge(t.albumId); else render(); }
  if (state.tab === 'nowplaying' && !state.artistId && !state.festivalId && !document.activeElement?.closest?.('.np-now,.np-recent')) npRerenderPage();
}
// Called by the album page after an inline score change.
function npRefreshUI() { _np.barSig = ''; npRenderBar(); }

// "Add album to rate" opens an overlay first: album type/year, and — for an
// artist you don't have yet — kind, image (fetched from Spotify) and details.
// Shared by Now Playing and the Releases page.
let _npAdd = null;
async function openLibraryAdd({ spotifyAlbumId, who, typeHint, subtitle, confirmLabel, onAdded }) {
  who = { ...who };
  if (!who.artistId) { // already in the library under the same Spotify ID or name?
    const hit = (who.spotifyArtistId && db.artists.find(x => x.spotifyId === who.spotifyArtistId)) || db.artists.find(x => NP.normName(x.name) === NP.normName(who.artistName));
    if (hit) who.artistId = hit.id;
  }
  const token = {};
  _npAdd = { token, spotifyAlbumId, who, typeHint, subtitle, confirmLabel: confirmLabel || 'Add to library', onAdded, album: null, artist: null, loading: true, error: null };
  _pickedTags = [];
  npRenderAddModal();
  const newArtist = !who.artistId && who.spotifyArtistId;
  const [alRes, arRes, discRes] = await Promise.all([
    window.api.spotifyGetAlbum(spotifyAlbumId),
    newArtist ? window.api.spotifyGetArtist(who.spotifyArtistId) : Promise.resolve(null),
    newArtist ? window.api.spotifyArtistAlbums(who.spotifyArtistId).catch(() => null) : Promise.resolve(null)
  ]);
  if (!_npAdd || _npAdd.token !== token) return; // closed meanwhile
  _npAdd.loading = false;
  if (!alRes?.ok) _npAdd.error = alRes?.error || 'Could not load the album from Spotify';
  else _npAdd.album = alRes.data;
  // Suggestions for a new artist: debut = year of their earliest release; label from this release
  if (discRes?.ok) { const ys = (discRes.data.main || []).map(r => parseInt(r.year)).filter(Boolean); if (ys.length) _npAdd.debutGuess = Math.min(...ys); }
  if (_npAdd.album?.label) _npAdd.labelGuess = _npAdd.album.label;
  if (arRes?.ok) { _npAdd.artist = arRes.data; _pickedTags = [...new Map((arRes.data.genres || []).slice(0, 3).map(g => snapTag(g.toLowerCase())).map(g => [NpCore.normName(g), g])).values()]; }
  npRenderAddModal();
}
// Now Playing: add the album of a playing / recently played track, then rate it.
function npAddAlbum(ctx) {
  const sp = ctx === 'now' ? _np.now?.track : _np.recent?.[parseInt(ctx, 10)]?.track;
  if (!sp?.album?.id || _np.adding) return;
  const m = npMatch(sp);
  openLibraryAdd({
    spotifyAlbumId: sp.album.id, who: NP.primaryArtist(sp, m.credited),
    subtitle: `you'll rate “${sp.title}”`, confirmLabel: 'Add &amp; rate',
    onAdded: () => {
      const m2 = npMatch(sp);
      if (m2.track) setTimeout(() => {
        const sel = ctx === 'now' ? `#np-bar [data-np-track="${m2.track.id}"] input, .np-now [data-np-track="${m2.track.id}"] input` : `.np-recent [data-np-track="${m2.track.id}"] input`;
        document.querySelector(sel)?.focus();
      }, 50);
    }
  });
}
function npRenderAddModal() {
  const a = _npAdd; if (!a) return;
  const mr = document.getElementById('modal-root');
  const isNewArtist = !a.who.artistId;
  const libArtist = a.who.artistId ? getArtist(a.who.artistId) : null;
  let body;
  if (a.loading) body = `<div class="search-loading">Loading from Spotify…</div>`;
  else if (a.error) body = `<div class="search-loading">${npEsc(a.error)}</div>`;
  else {
    const al = a.album, ar = a.artist;
    const img = ar?.imageMd || ar?.image || '';
    body = `
      <div class="np-add-album">
        ${al.cover ? `<img src="${npEsc(al.coverMd || al.cover)}" alt="">` : '<div class="np-art-empty" style="width:64px;height:64px"><i class="ti ti-disc"></i></div>'}
        <div style="min-width:0"><div class="np-title" style="white-space:normal">${npEsc(al.title)}</div>
        <div class="np-sub">${al.tracks.length} track${al.tracks.length === 1 ? '' : 's'}${a.subtitle ? ` · ${npEsc(a.subtitle)}` : ''}</div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-row"><label class="form-label">Release type</label><select id="npa-type">${(() => { const pre = ALBUM_TYPES.includes(a.typeHint) ? a.typeHint : al.type; return ALBUM_TYPES.map(t => `<option value="${t}" ${pre === t ? 'selected' : ''}>${t}</option>`).join(''); })()}</select></div>
        <div class="form-row"><label class="form-label">Year</label><input type="number" id="npa-year" value="${npEsc(al.year || '')}"></div>
      </div>
      <hr class="form-divider">
      ${isNewArtist ? `
        <div class="section-label" style="margin-bottom:10px">New artist</div>
        <div class="np-add-artist">
          <div class="np-add-artist-img">${img ? `<img id="npa-img-preview" src="${npEsc(img)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
          <div style="flex:1;min-width:0">
            <div class="form-row"><label class="form-label">Name *</label><input type="text" id="npa-name" value="${npEsc(ar?.name || a.who.artistName)}"></div>
            <div class="form-row"><label class="form-label">Kind *</label><select id="npa-kind"><option value="">Choose…</option>${ARTIST_KINDS.map(k => `<option value="${k}">${k}</option>`).join('')}</select></div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
          <div class="form-row"><label class="form-label">Debut / formed</label><input type="number" id="npa-debut" value="${npEsc(a.debutGuess || '')}" ${a.debutGuess ? 'title="Year of their earliest release on Spotify"' : ''}></div>
          <div class="form-row"><label class="form-label">Label / agency</label><input type="text" id="npa-label" value="${npEsc(a.labelGuess || '')}" ${a.labelGuess ? 'title="From this release on Spotify — often the distributor, so check it"' : ''}></div>
          <div class="form-row"><label class="form-label">Country</label><input type="text" id="npa-country" placeholder="KR, US, SE..."></div>
        </div>
        <div class="form-row"><label class="form-label">Tags</label>
          <input type="text" id="f-tag-input" placeholder="Type a tag and press Enter" onkeydown="if(event.key==='Enter'){event.preventDefault();addTagFromInput()}">
          <div class="pick-grid" id="tag-picks" style="margin-top:8px;"></div>
        </div>
        <div class="form-row"><label class="form-label">Image URL</label><input type="url" id="npa-image" value="${npEsc(ar?.image || '')}" oninput="const p=document.getElementById('npa-img-preview'); if(p) p.src=this.value"></div>
        ${a.debutGuess || a.labelGuess ? `<div class="form-hint">Debut${a.labelGuess ? ' and label are' : ' is'} suggested from Spotify${a.labelGuess ? ' — the label is often the distributor (e.g. YG PLUS), so check it' : ''}.</div>` : ''}
        ${ar ? '<div class="form-hint">Image and Spotify link come from Spotify — the artist is linked, so you can sync their discography later.</div>' : '<div class="form-hint">Couldn\'t load this artist from Spotify — add an image URL yourself, or link the artist later.</div>'}`
      : `<div class="form-hint">Artist: <b>${npEsc(libArtist?.name || a.who.artistName)}</b> — already in your library.</div>`}
    `;
  }
  mr.innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)npCloseAdd()"><div class="modal">
    <div class="modal-title">Add to library</div>
    ${body}
    <div class="form-actions"><button class="btn" onclick="npCloseAdd()">Cancel</button>
    <button class="btn btn-accent" id="npa-save" ${a.loading || a.error ? 'disabled' : ''} onclick="npConfirmAdd()"><i class="ti ti-plus"></i> ${a.confirmLabel}</button></div>
  </div></div>`;
  if (!a.loading && !a.error && isNewArtist) { renderTagPicks(); document.getElementById('npa-kind')?.focus(); }
}
function npCloseAdd() { _npAdd = null; closeModal(); }
async function npConfirmAdd() {
  const a = _npAdd; if (!a || !a.album || _np.adding) return;
  const val = id => document.getElementById(id)?.value?.trim() || '';
  let artistId = a.who.artistId;
  if (!artistId) {
    const name = val('npa-name'), kind = val('npa-kind');
    if (!name) { toast('Give the artist a name'); return; }
    if (!kind) { toast('Choose what kind of artist this is'); document.getElementById('npa-kind')?.focus(); return; }
    const existing = (a.artist?.spotifyId && db.artists.find(x => x.spotifyId === a.artist.spotifyId)) || db.artists.find(x => NP.normName(x.name) === NP.normName(name));
    if (existing) artistId = existing.id;
    else {
      artistId = uid();
      a.artistCreated = true;
      db.artists.push({ id: artistId, name, kind, image: val('npa-image'), debut: parseInt(val('npa-debut')) || null, label: val('npa-label'), country: val('npa-country'),
        tags: [..._pickedTags], members: [], spotifyId: a.artist?.spotifyId || a.who.spotifyArtistId || null, spotifyUri: a.artist?.spotifyUri || null });
    }
  }
  const type = val('npa-type') || a.album.type, year = parseInt(val('npa-year')) || null;
  _np.adding = true; npCloseAdd(); _np.barSig = ''; npRenderBar(); npRerenderPage();
  let out = null;
  try {
    out = await libraryAddSpotifyAlbum({ spotifyAlbumId: a.spotifyAlbumId, spotifyArtistId: a.who.spotifyArtistId, artistName: a.who.artistName, artistId, artistImage: '' });
    if (out.created) { out.album.type = type; if (year) out.album.year = year; }
    await saveDb();
  } catch (e) { toast(e.message, 5000); }
  _np.adding = false; _np.barSig = '';
  npRenderBar();
  if (state.tab === 'nowplaying' && !state.artistId && !state.festivalId && !state.albumId) npRerenderPage(); else refreshView();
  if (out) {
    toast(out.created ? `Added ${out.album.title}${out.newArtist || a.artistCreated ? ` and ${getArtist(out.album.artistId)?.name || ''}` : ''} to your library` : 'Already in your library');
    try { await a.onAdded?.(out); } catch (e) { toast(e.message, 5000); }
  }
}
function npOpenAlbum(albumId) {
  const al = db.albums.find(a => a.id === albumId); if (!al) return;
  goArtist(al.artistId); goAlbum(al.id);
}
async function npLogin() {
  const r = await window.api.spotifyLogin();
  settings = await window.api.settingsRead();
  if (r.ok) toast(`Logged in as ${r.name}`); else toast(r.error || 'Login failed', 5000);
  _np.needs = null; npPoll(); npRerenderPage();
  if (npReady()) npLoadRecent();
}

// ─── Now Playing page ────────────────────────────────────────────────────────
function npRerenderPage() { if (state.tab === 'nowplaying' && !state.artistId && !state.festivalId && !state.albumId) renderNowPlayingView(); }
function npNowCardHtml() {
  const sp = _np.now?.track;
  if (!sp) return `<div class="np-now np-now-empty"><i class="ti ti-player-pause"></i><div><div class="np-title">Nothing playing</div><div class="np-sub">Start something in Spotify, on any device — it shows up here within a few seconds.</div></div></div>`;
  const m = npMatch(sp);
  if (m.state === 'album-incomplete') setTimeout(() => npAutoPull(m.album), 0);
  const art = sp.album?.imageLarge ? `<img class="np-art-lg" src="${npEsc(sp.album.imageLarge)}" alt="">` : `<div class="np-art-lg np-art-empty"><i class="ti ti-music"></i></div>`;
  const where = m.album ? `<div class="np-where">In your library: <span class="np-link" onclick="npOpenAlbum('${m.album.id}')">${npEsc(m.artist?.name || '')} · ${npEsc(m.album.title)}</span>${m.via === 'title' ? ' <span class="np-hint">(matched by title)</span>' : ''}</div>` : '';
  return `<div class="np-now">${art}
    <div class="np-now-body">
      <div class="np-eyebrow">${_np.now.playing ? 'Now playing' : 'Paused'}</div>
      <div class="np-now-title">${npTitleLink(m, sp)}</div>
      <div class="np-sub">${npEsc(npArtistLine(sp))}${sp.album?.name ? ` · ${npEsc(sp.album.name)}` : ''}</div>
      ${where}
      <div class="np-now-controls">${npChip(m)}${npControls(m, 'now')}</div>
    </div></div>`;
}
function npRefreshNowCard() {
  const el = document.getElementById('np-now-slot');
  if (el && !el.contains(document.activeElement)) el.innerHTML = npNowCardHtml();
}
function npWhen(iso) {
  const d = new Date(iso), now = new Date();
  const hm = d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
  const day = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  return day === 0 ? hm : day === 1 ? `Yesterday ${hm}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm}`;
}
function npRecentHtml() {
  if (_np.recentLoading && !_np.recent) return `<div class="np-hint" style="padding:12px 0">Loading…</div>`;
  if (_np.recentErr) return `<div class="np-hint" style="padding:12px 0">${npEsc(_np.recentErr)}</div>`;
  const rows = (_np.recent || []).map((r, i) => ({ r, i, m: npMatch(r.track) }));
  const shown = _np.recentFilter === 'unrated' ? rows.filter(x => x.m.state !== 'rated' && x.m.state !== 'not-music') : rows;
  if (!shown.length) return `<div class="np-hint" style="padding:12px 0">${_np.recentFilter === 'unrated' ? 'Everything you played recently is rated.' : 'Nothing played recently.'}</div>`;
  return shown.map(({ r, i, m }) => {
    const sp = r.track;
    const art = sp.album?.image ? `<img class="np-art-sm" src="${npEsc(sp.album.image)}" alt="" loading="lazy">` : `<div class="np-art-sm np-art-empty"><i class="ti ti-music"></i></div>`;
    return `<div class="np-row" data-np-row="${i}">${art}
      <div class="np-meta"><div class="np-row-title">${npTitleLink(m, sp)}</div><div class="np-sub">${npEsc(npArtistLine(sp))}${sp.album?.name ? ` · ${npEsc(sp.album.name)}` : ''}</div></div>
      <div class="np-when">${npWhen(r.playedAt)}</div>
      <div class="np-right">${npChip(m)}${npControls(m, String(i))}</div>
    </div>`;
  }).join('');
}
async function npLoadRecent() {
  if (!npReady() || _np.recentLoading) return;
  _np.recentLoading = true; _np.recentErr = null; npRerenderPage();
  const res = await window.api.spotifyRecentlyPlayed();
  _np.recentLoading = false;
  if (res.ok) _np.recent = res.data;
  else if (res.needsScope || res.needsLogin) { _np.needs = res.needsLogin ? 'login' : 'scope'; settings.spotifyPlaybackOk = false; }
  else _np.recentErr = res.error;
  npRerenderPage();
}
function npSetFilter(f) { _np.recentFilter = f; npRerenderPage(); }
function renderNowPlayingView() {
  const root = document.getElementById('view-root');
  const ses = window.SessCore && sess();
  let h = `<div class="page-header"><div class="page-title">Now Playing</div></div>
    <div class="seg np-tabs"><button class="seg-btn ${state.npTab !== 'session' ? 'on' : ''}" onclick="state.npTab='live';renderNowPlayingView()">Live</button><button class="seg-btn ${state.npTab === 'session' ? 'on' : ''}" onclick="state.npTab='session';renderNowPlayingView()">Session${ses?.items?.length ? ` <span class="seg-n">${ses.items.length}</span>` : ''}</button></div>`;
  if (state.npTab === 'session') { root.innerHTML = h; renderSessionTab(root); return; }
  if (!npReady()) {
    const scope = settings?.spotifyLoggedIn;
    h += `<div class="np-login"><i class="ti ti-brand-spotify"></i><div>
      <div class="np-title">${scope ? 'One more Spotify permission needed' : "Log in to Spotify to see what's playing"}</div>
      <div class="np-sub">${scope ? 'RUNOUT now reads what you play (read-only — it never controls playback). Log in again once to allow it.' : 'Uses your own Spotify account. Read-only — RUNOUT never controls playback.'}</div>
      ${settings?.spotifyClientId ? `<button class="btn btn-sm" style="margin-top:10px" onclick="npLogin()"><i class="ti ti-brand-spotify"></i> Log in to Spotify</button>` : `<div class="np-sub" style="margin-top:8px">Add your Spotify Client ID in Settings first.</div>`}
    </div></div>`;
    root.innerHTML = h; return;
  }
  if (_np.recent == null && !_np.recentLoading && !_np.recentErr) setTimeout(npLoadRecent, 0);
  const unrated = (_np.recent || []).filter(r => { const s = npMatch(r.track).state; return s !== 'rated' && s !== 'not-music'; }).length;
  h += `<div id="np-now-slot">${npNowCardHtml()}</div>
    ${runSuggestHtml()}
    <div class="np-recent-hd">
      <div class="section-label" style="margin:0">Recently played${_np.recent ? ` · ${_np.recent.length}` : ''}</div>
      <div class="np-recent-tools">
        <div class="theme-switch-group">
          <button class="theme-switch-btn ${_np.recentFilter === 'all' ? 'on' : ''}" onclick="npSetFilter('all')">All</button>
          <button class="theme-switch-btn ${_np.recentFilter === 'unrated' ? 'on' : ''}" onclick="npSetFilter('unrated')">Not rated${_np.recent ? ` · ${unrated}` : ''}</button>
        </div>
        <button class="btn btn-sm btn-ghost" onclick="npLoadRecent()" ${_np.recentLoading ? 'disabled' : ''}><i class="ti ti-refresh"></i> Refresh</button>
      </div>
    </div>
    <div class="np-recent">${npRecentHtml()}</div>`;
  root.innerHTML = h;
}
