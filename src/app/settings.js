/* RUNOUT — Settings page. Classic script: shares globals with the other files. */
// ─── Settings ─────────────────────────────────────────────────────────────────
function renderSettingsView(){
  const root=document.getElementById('view-root');
  root.innerHTML=`
    <div class="page-header"><div class="page-title">Settings</div></div>

    <div class="settings-section">
      <div class="settings-section-title">Appearance</div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Theme</div>
          <div class="settings-row-hint">Dark is the default. Switch anytime — it's saved.</div>
        </div>
        <div class="theme-switch-group">
          <button class="theme-switch-btn ${settings.theme==='dark'?'on':''}" onclick="setTheme('dark')"><i class="ti ti-moon"></i> Dark</button>
          <button class="theme-switch-btn ${settings.theme==='light'?'on':''}" onclick="setTheme('light')"><i class="ti ti-sun"></i> Light</button>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="settings-section-title">Spotify</div>
      <div class="settings-row-hint" style="margin-bottom:14px;">
        Optional. Without a key, RUNOUT looks up artists, releases and new music on Deezer, which needs no account.
        With one it uses Spotify instead, and you can log in for Now Playing, Album Run and playlists.
        Create a free app at <a href="https://developer.spotify.com/dashboard" style="color:var(--accent);">developer.spotify.com/dashboard</a>.
        Add <b style="font-family:var(--mono);">http://127.0.0.1:43117/callback</b> as a Redirect URI — it's only used when you log in.
      </div>
      <div class="form-row"><label class="form-label">Client ID</label><input type="text" id="s-client-id" value="${esc(settings.spotifyClientId)}" autocomplete="off"></div>
      <div class="form-row"><label class="form-label">Client Secret <span style="color:var(--text3)">(can stay empty if you log in below)</span></label><input type="password" id="s-client-secret" value="${esc(settings.spotifyClientSecret)}" autocomplete="off"></div>
      <div class="form-row"><label class="form-label">Market</label><input type="text" id="s-market" value="${esc(settings.spotifyMarket)}" placeholder="US, DK, KR..." style="max-width:120px;"></div>
      <div class="form-actions" style="justify-content:flex-start;">
        <button class="btn btn-accent" onclick="saveSpotifySettings()">Save</button>
        <button class="btn btn-ghost" onclick="testSpotifySettings()">Test connection</button>
      </div>
      <div id="settings-spotify-status" style="margin-top:10px;font-size:12px;font-family:var(--mono);"></div>
      <div class="settings-row" style="margin-top:14px;border-top:1px solid var(--border);">
        <div>
          <div class="settings-row-label">Spotify account</div>
          <div class="settings-row-hint" id="sp-account-hint">${settings.spotifyLoggedIn?`Logged in as ${esc(settings.spotifyUserName||'you')}. Used for Now Playing, Album Run and playlists.${settings.spotifyPlaybackOk?'':' <b>Log in again once</b> to allow Now Playing to see what you play.'}`:'Not logged in. Log in to see what you play and create playlists.'}</div>
        </div>
        ${settings.spotifyLoggedIn
          ?`<button class="btn btn-sm btn-ghost" onclick="spotifyLogoutSettings()"><i class="ti ti-logout"></i> Log out</button>`
          :`<button class="btn btn-sm" onclick="spotifyLoginSettings()"><i class="ti ti-brand-spotify"></i> Log in</button>`}
      </div>
    </div>

    <div class="settings-section">
      <div class="settings-section-title">K-pop</div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">K-pop features</div>
          <div class="settings-row-hint">Members and biases, comebacks scored as a whole, the Bias Duel, and a K-pop tab with its own awards in Recap. Switching this off only hides them, and everything you've added is kept.</div>
        </div>
        <div class="theme-switch-group">
          <button class="theme-switch-btn ${kpopOn()?'on':''}" onclick="setKpop(true)">On</button>
          <button class="theme-switch-btn ${kpopOn()?'':'on'}" onclick="setKpop(false)">Off</button>
        </div>
      </div>
    </div>

    ${lfSettingsHtml()}

    ${presenceSettingsHtml()}

    ${overlaySettingsHtml()}

    <div class="settings-section">
      <div class="settings-section-title">Window</div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Close to tray</div>
          <div class="settings-row-hint">The window's X hides RUNOUT to the system tray; click the tray icon to bring it back. Use Quit in the sidebar, or right-click the tray icon, to close it completely.</div>
        </div>
        <div class="theme-switch-group">
          <button class="theme-switch-btn ${settings.closeToTray!==false?'on':''}" onclick="setCloseToTray(true)">On</button>
          <button class="theme-switch-btn ${settings.closeToTray===false?'on':''}" onclick="setCloseToTray(false)">Off</button>
        </div>
      </div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Start with Windows</div>
          <div class="settings-row-hint">Opens RUNOUT when you log in to Windows. With Close to tray on, it starts quietly in the tray; otherwise the window opens.</div>
        </div>
        <div class="theme-switch-group">
          <button class="theme-switch-btn ${_startup?'on':''}" onclick="setStartWithWindows(true)">On</button>
          <button class="theme-switch-btn ${!_startup?'on':''}" onclick="setStartWithWindows(false)">Off</button>
        </div>
      </div>
      ${qrSettingsRow()}
      ${etchSettingsRow()}
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Shortcuts</div>
          <div class="settings-row-hint"><b style="font-family:var(--mono);">Ctrl+Shift+S</b> copies a screenshot of the RUNOUT window to the clipboard. <b style="font-family:var(--mono);">Ctrl+R</b> restarts RUNOUT.</div>
        </div>
      </div>
    </div>

    ${bkSettingsHtml()}

    <div class="settings-section">
      <div class="settings-section-title">Library data</div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Tag spelling</div>
          <div class="settings-row-hint">Merge tags that only differ in spelling (hip hop / hip-hop / Hip-Hop), using Spotify's spelling where it has one.</div>
        </div>
        <button class="btn btn-sm" onclick="openTagCleanup()"><i class="ti ti-wand"></i> Clean up tags</button>
      </div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Data folder</div>
          <div class="settings-row-hint">Your library lives in Documents\\RUNOUT as plain JSON files.</div>
        </div>
        <button class="btn btn-sm btn-ghost" onclick="window.api.openDataFolder()"><i class="ti ti-folder"></i> Open folder</button>
      </div>
      <div class="settings-row">
        <div>
          <div class="settings-row-label">Export / Import</div>
          <div class="settings-row-hint">Save a dated backup, or restore from one.</div>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-sm btn-ghost" onclick="exportData()"><i class="ti ti-download"></i> Export</button>
          <button class="btn btn-sm btn-ghost" onclick="importData()"><i class="ti ti-upload"></i> Import</button>
        </div>
      </div>
    </div>

    ${aboutSettingsHtml()}`;
  prPollStatus(); ovStatus();
}

async function setTheme(t){
  settings.theme=t;
  applyTheme(t);
  await window.api.settingsWrite(settings);
  renderSettingsView();
}

async function saveSpotifySettings(){
  settings.spotifyClientId=document.getElementById('s-client-id').value.trim();
  settings.spotifyClientSecret=document.getElementById('s-client-secret').value.trim();
  settings.spotifyMarket=document.getElementById('s-market').value.trim().toUpperCase()||'US';
  await window.api.settingsWrite(settings);
  toast('Settings saved');
  checkSpotify();
}

async function setCloseToTray(on){ settings.closeToTray=on; await window.api.settingsWrite(settings); renderSettingsView(); toast(on?'X now hides RUNOUT to the tray':'X now closes RUNOUT'); }
let _startup=false;
async function setStartWithWindows(on){ try{ _startup=await window.api.setStartup(on); }catch{ toast('Could not change the Windows startup setting'); } renderSettingsView(); if(_startup===on) toast(on?'RUNOUT will start with Windows':'RUNOUT won\'t start with Windows'); }
async function refreshStartup(){ try{ const v=await window.api.getStartup(); if(v!==_startup){ _startup=v; if(state.tab==='settings') renderSettingsView(); } }catch{} }
async function restartRunout(){ toast('Restarting RUNOUT…'); try{ await saveDb(); await window.api.dbFlush(); }catch{} window.api.restartApp(); }
window.api.onRestartRequest?.(restartRunout);
window.api.onScreenshot?.(r=>toast(r.ok?`Screenshot copied · ${r.width}×${r.height}`:`Screenshot failed: ${r.error||'unknown error'}`, r.ok?2200:5000));
async function quitRunout(){ await saveDb(); try{ await window.api.dbFlush(); }catch{} window.api.quitApp(); }

async function spotifyLoginSettings(){
  await saveSpotifySettings();
  const h=document.getElementById('sp-account-hint'); if(h) h.textContent='Waiting for you to log in in the browser…';
  const r=await window.api.spotifyLogin();
  settings=await window.api.settingsRead();
  if(r.ok) toast(`Logged in as ${r.name}`); else toast(r.error||'Login failed',5000);
  renderSettingsView(); npPoll(); checkSpotify();
}
async function spotifyLogoutSettings(){
  await window.api.spotifyLogout(); settings=await window.api.settingsRead(); renderSettingsView(); npPoll(); toast('Logged out of Spotify');
}

async function testSpotifySettings(){
  await saveSpotifySettings();
  const el=document.getElementById('settings-spotify-status');
  el.textContent='Testing…'; el.style.color='var(--text3)';
  const r=await window.api.spotifyHealth();
  if(r.ok){ el.textContent=r.data?.source==='deezer'?'No key set — using Deezer ✓':'Connected ✓'; el.style.color='var(--green)'; }
  else { el.textContent=r.error||'Connection failed'; el.style.color='var(--accent)'; }
}

async function exportData(){
  const r=await window.api.exportTo(JSON.stringify(db,null,2));
  if(r.ok) toast('Library exported');
}

async function importData(){
  if(!confirm('This replaces your current library. Continue?')) return;
  const r=await window.api.importFrom();
  if(!r.ok){ if(r.error) toast('Invalid backup file'); return; }
  const d=r.data;
  if(!d.artists&&!d.groups){ toast('Invalid backup file'); return; }
  db=d; try{ rdSnapshot(); }catch{} await saveDb(); await loadDb(); render(); toast(!kpopOn()&&kpopInLibrary()?'Imported. It has K-pop data: turn on K-pop features in Settings to see it':'Import successful',!kpopOn()&&kpopInLibrary()?6000:undefined);
}
