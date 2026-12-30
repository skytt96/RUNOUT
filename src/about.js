/* RUNOUT — update notice, the About section in Settings, and the welcome screen
   for an empty library. Loaded before the app files: no page globals at load time. */

const _up = { info: null };
async function updateCheck(manual) {
  if (!manual && settings.updateCheck === false) return;
  const r = await window.api.updateCheck(!!manual).catch(() => null);
  if (r?.ok) _up.info = r.data;
  const el = document.getElementById('nav-update');
  if (el) { el.style.display = _up.info?.newer ? '' : 'none'; if (_up.info?.newer) el.querySelector('span').textContent = `Get version ${_up.info.latest}`; }
  if (!manual) return;
  toast(!r?.ok ? 'Couldn\'t reach GitHub. Try again later.' : _up.info.newer ? `Version ${_up.info.latest} is out` : 'You have the latest version');
  if (state.tab === 'settings') renderSettingsView();
}
function updateOpen() { if (_up.info) window.api.openExternal(_up.info.url); }
async function setUpdateCheck(on) { settings.updateCheck = on; await window.api.settingsWrite(settings); renderSettingsView(); if (on) updateCheck(false); }

function aboutSettingsHtml() {
  const v = settings.appVersion, on = settings.updateCheck !== false, repo = 'https://github.com/skytt96/RUNOUT';
  return `<div class="settings-section">
      <div class="settings-section-title">About</div>
      <div class="settings-row"><div>
          <div class="settings-row-label">RUNOUT ${esc(v || '')}</div>
          <div class="settings-row-hint">${_up.info?.newer ? `Version ${esc(_up.info.latest)} is out. Download it and install it over this one; your library stays.` : 'Asks GitHub once a day if there is a newer version. Nothing is installed by itself.'}</div></div>
        <div style="display:flex;gap:8px;align-items:center;">${_up.info?.newer ? '<button class="btn btn-sm btn-accent" onclick="updateOpen()"><i class="ti ti-download"></i> Download</button>' : '<button class="btn btn-sm btn-ghost" onclick="updateCheck(true)">Check now</button>'}
          <div class="theme-switch-group"><button class="theme-switch-btn ${on ? 'on' : ''}" onclick="setUpdateCheck(true)">On</button><button class="theme-switch-btn ${on ? '' : 'on'}" onclick="setUpdateCheck(false)">Off</button></div></div></div>
      <div class="settings-row"><div>
          <div class="settings-row-label">Source and problems</div>
          <div class="settings-row-hint">RUNOUT is free and open source (GPL-3.0). Music data: Deezer, Spotify and Last.fm. Members: Wikidata and Wikimedia Commons. Lyrics: LRCLIB. Icons: Tabler. RUNOUT isn't affiliated with any of them.</div></div>
        <div style="display:flex;gap:8px;"><button class="btn btn-sm btn-ghost" onclick="window.api.openExternal('${repo}')"><i class="ti ti-brand-github"></i> GitHub</button><button class="btn btn-sm btn-ghost" onclick="window.api.openExternal('${repo}/issues')"><i class="ti ti-bug"></i> Report</button></div></div>
    </div>`;
}

function welcomeHtml() {
  const step = (n, t, d) => `<div class="wl-step"><b>${n}</b><div><strong>${t}</strong><span>${d}</span></div></div>`;
  return `<div class="wl"><div class="wl-peak" aria-hidden="true"><i></i><i></i><i></i></div>
    <h2>Whose music do you know best?</h2><p>Start with one artist. RUNOUT finds their releases, and you score them from 1 to 10.</p>
    <button class="btn btn-accent" onclick="openModal('artist')"><i class="ti ti-plus"></i> Add your first artist</button>
    <div class="wl-steps">${step(1, 'Pick releases', 'Choose which ones to bring into your library.')}${step(2, 'Score what you hear', 'Rate tracks as you go, then the release as a whole.')}${step(3, 'See your taste', 'Rankings, a recap of every year, and cards to share.')}</div>
    <div class="wl-foot">No account needed. Your library is a file on this PC. Adding Spotify or Last.fm in <a href="#" onclick="event.preventDefault();switchTab('settings')">Settings</a> is optional and lets you rate what's playing and see your play counts.
      ${kpopOn() ? 'K-pop features are on.' : `Into K-pop? <a href="#" onclick="event.preventDefault();setKpop(true)">Turn on K-pop features</a> for members, comebacks and bias duels.`}</div></div>`;
}
