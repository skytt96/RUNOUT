/* RUNOUT — Quick rate (Ctrl+Alt+R): answers the always-on-top panel.
   The panel never touches the library itself; it asks this page to match and save.
   Loaded before the inline script: no page globals at load time. */

async function qrResolve({ track: sp }) {
  let m = npMatch(sp);
  if (m.state === 'album-incomplete') {
    await npAutoPull(m.album);
    for (let i = 0; i < 30 && _npPulled.get(m.album.id) === 'pulling'; i++) await new Promise(r => setTimeout(r, 200));
    m = npMatch(sp);
  }
  const base = { title: sp.title, artist: npArtistLine(sp), album: sp.album?.name || '', image: sp.album?.image || '' };
  if ((m.state === 'rated' || m.state === 'unrated') && m.track) return { state: 'rateable', track: { ...base, id: m.track.id, score: m.track.score ?? null } };
  if (m.state === 'not-music') return { state: 'info', message: 'This isn\'t a music track you can rate.' };
  return { state: 'missing', track: base };
}
async function qrApply({ trackId, score }) {
  const t = db.tracks.find(x => x.id === trackId);
  if (!t) return { ok: false, error: 'That track is no longer in your library.' };
  if (score !== '' && score != null) { const f = parseFloat(score); if (isNaN(f) || f < 1 || f > 10) return { ok: false, error: 'Scores go from 1 to 10' }; }
  await npRate(trackId, score == null ? '' : score);
  if (score !== '' && score != null) toast(`Rated ${t.title} · ${parseFloat(score).toFixed(2)}`);
  return { ok: true };
}
window.api.onRendererAsk?.('qr:resolve', qrResolve);
window.api.onRendererAsk?.('qr:apply', qrApply);
window.api.onQuickRateOpenNowPlaying?.(() => switchTab('nowplaying'));

// Settings → Window row
let _qrStatus = null;
function qrSettingsRow() {
  setTimeout(qrRefreshStatus, 0);
  const on = settings.quickRate !== false;
  return `<div class="settings-row">
    <div>
      <div class="settings-row-label">Quick rate</div>
      <div class="settings-row-hint" id="qr-hint">Press <b style="font-family:var(--mono);">Ctrl+Alt+R</b> anywhere in Windows to score the track Spotify is playing, without switching to RUNOUT.</div>
    </div>
    <div class="theme-switch-group">
      <button class="theme-switch-btn ${on ? 'on' : ''}" onclick="setQuickRate(true)">On</button>
      <button class="theme-switch-btn ${!on ? 'on' : ''}" onclick="setQuickRate(false)">Off</button>
    </div>
  </div>`;
}
async function qrRefreshStatus() {
  try { _qrStatus = await window.api.quickRateStatus(); } catch { return; }
  const el = document.getElementById('qr-hint');
  if (el && _qrStatus?.on && _qrStatus.error) el.innerHTML += ` <span style="color:var(--danger);">${esc(_qrStatus.error)}</span>`;
}
async function setQuickRate(on) {
  settings.quickRate = on;
  await window.api.settingsWrite(settings);
  setTimeout(() => { renderSettingsView(); }, 150);
  toast(on ? 'Quick rate on · Ctrl+Alt+R' : 'Quick rate off');
}
