/* RUNOUT — game overlay, window side: the Settings section. The overlay itself is
   overlay.html, run by main/overlay.js so it works while this window is hidden.
   Loaded before the app files: no page globals at load time. */
const OVC = window.OverlayCore;
let _ov = { placing: false, hidden: false, error: null };
const ovOpts = () => OVC.opts(settings && settings.overlay);

const ovSeg = (key, list) => `<div class="theme-switch-group">${list.map(([v, l]) => `<button class="theme-switch-btn ${ovOpts()[key] === v ? 'on' : ''}" onclick='ovSet({${key}:${JSON.stringify(v)}})'>${l}</button>`).join('')}</div>`;
const ovRow = (label, hint, control) => `<div class="settings-row"><div><div class="settings-row-label">${label}</div>${hint ? `<div class="settings-row-hint">${hint}</div>` : ''}</div>${control}</div>`;
const ovKey = '<b style="font-family:var(--mono);">Ctrl+Alt+O</b>';
function ovGrid() {
  const o = ovOpts(), names = ['Top left', 'Top', 'Top right', 'Left', 'Centre', 'Right', 'Bottom left', 'Bottom', 'Bottom right'];
  return `<div class="ov-grid" role="group" aria-label="Position">${names.map((n, i) => { const x = (i % 3) / 2, y = Math.floor(i / 3) / 2;
    return `<button class="${o.x === x && o.y === y ? 'on' : ''}" title="${n}" aria-label="${n}" onclick="ovSet({x:${x},y:${y}})"></button>`; }).join('')}</div>`;
}
function overlaySettingsHtml() {
  const o = ovOpts();
  return `<div class="settings-section" id="ov-settings">
    <div class="settings-section-title">Game overlay</div>
    ${ovRow('Show what\'s playing over games', `The song, on top of everything on your screen. Mouse clicks go straight through it. The game has to run in <b>borderless</b> or windowed mode, because nothing can be drawn over some games in exclusive fullscreen.`, ovSeg('on', [[true, 'On'], [false, 'Off']]))}
    ${!o.on ? '' : `
    ${npReady() ? '' : `<div class="settings-row-hint ov-warn">Log in to Spotify above first. The overlay shows what you play there.</div>`}
    ${ovRow('Layout', 'The first two are only text.', ovSeg('layout', [['one', 'One line'], ['two', 'Two lines'], ['cover', 'With cover']]))}
    ${ovRow('Opacity', '', `<label class="ov-slide"><input type="range" min="${OVC.MIN_OPACITY}" max="100" step="5" value="${o.opacity}" aria-label="Opacity" oninput="ovSlide(this.value)" onchange="ovSet({opacity:+this.value})"><b id="ov-op">${o.opacity}%</b></label>`)}
    ${ovRow('Size', '', ovSeg('size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]))}
    ${ovRow('Dark background', 'Off shows the text with a thin shadow.', ovSeg('back', [[true, 'On'], [false, 'Off']]))}
    ${ovRow('When', o.when === 'change' ? `${OVC.PEEK_MS / 1000} seconds when a new song starts. ${ovKey} shows it again.` : `As long as music plays. ${ovKey} hides it and brings it back.`, ovSeg('when', [['always', 'Always'], ['change', 'New songs']]))}
    ${ovRow('Position', 'Pick a spot, or drag it anywhere, also to another screen.', `<div class="ov-pos">${ovGrid()}<button class="btn btn-sm ${_ov.placing ? 'btn-accent' : ''}" onclick="ovPlace(${!_ov.placing})">${_ov.placing ? 'Done' : 'Drag it'}</button></div>`)}
    ${_ov.hidden ? `<div class="settings-row-hint ov-warn">Hidden right now. Press ${ovKey} to bring it back.</div>` : ''}
    ${_ov.error ? `<div class="settings-row-hint ov-warn">${esc(_ov.error)}</div>` : ''}`}
  </div>`;
}
function ovRender() {
  const el = document.getElementById('ov-settings'); if (!el) return;
  const y = window.scrollY; el.outerHTML = overlaySettingsHtml(); window.scrollTo(0, y);
}
async function ovStatus() { try { _ov = await window.api.overlayStatus(); } catch {} ovRender(); }
async function ovSet(patch) {
  settings.overlay = { ...ovOpts(), ...patch };
  try { await window.api.settingsWrite(settings); } catch { toast('Could not save the overlay settings'); }
  setTimeout(ovStatus, 60);
}
function ovSlide(v) { const b = document.getElementById('ov-op'); if (b) b.textContent = v + '%'; window.api.overlayPreview({ opacity: +v }); }
async function ovPlace(on) { await window.api.overlayPlace(on); ovStatus(); }
window.api.onOverlayPlaced?.(pos => ovSet(pos));
window.api.onOverlayChanged?.(() => ovStatus());
