/* RUNOUT — game overlay (main process): what's playing, on top of everything.
   A see-through window that never takes focus or mouse clicks. It's an ordinary
   window: nothing is added to the game. Settings live in settings.overlay. */
const { BrowserWindow, ipcMain, globalShortcut, screen } = require('electron');
const path = require('path');
const OC = require('../src/overlay-core.js');
const { readSettings } = require('./store.js');
const Spotify = require('./spotify.js');
const Now = require('./now.js');

const ACCEL = 'CommandOrControl+Alt+O', PLACING_MS = 120000;
let getMainWindow = () => null;
let win = null, ready = null, o = OC.opts(), live = null;   // live: what a slider shows before it's saved
let np = null, key = '', since = 0, hidden = false, placing = false, previewUntil = 0;
let checkT = null, showT = null, hideT = null, placeT = null, drag = null, hotkeyError = null, closed = false;
const now = () => Date.now(), cur = () => live ? OC.opts({ ...o, ...live }) : o;
const tell = (channel, data) => { const w = getMainWindow(); try { if (w && !w.isDestroyed()) w.webContents.send(channel, data); } catch {} };

function ensureWin() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    ...OC.windowSize(cur()), frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false, resizable: false,
    maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, title: 'RUNOUT overlay',
    webPreferences: { preload: path.join(__dirname, '..', 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  ready = new Promise(r => win.webContents.once('did-finish-load', r));
  win.loadFile(path.join(__dirname, '..', 'src', 'overlay.html'));
  win.on('closed', () => { win = null; });
  return win;
}
const display = () => screen.getAllDisplays().find(d => d.id === cur().display) || screen.getPrimaryDisplay();

async function paint() {
  clearTimeout(showT); if (closed) return;
  const t = now(), c = cur(), show = OC.visible({ o: c, np, hidden, placing, previewUntil, since, now: t });
  // Look again when the preview or the few seconds after a new song are over
  const ends = [previewUntil, c.when === 'change' ? since + OC.PEEK_MS : 0].filter(x => x > t);
  if (ends.length) showT = setTimeout(paint, Math.min(...ends) - t + 20);
  if (!show) {
    if (!win || win.isDestroyed() || !win.isVisible() || hideT) return;
    win.webContents.send('overlay:state', { show: false });
    hideT = setTimeout(() => { hideT = null; if (win && !win.isDestroyed()) win.hide(); }, 300);
    return;
  }
  clearTimeout(hideT); hideT = null;
  const w = ensureWin(); await ready;
  if (w.isDestroyed()) return;
  if (!drag) w.setBounds(OC.place(c, display().bounds));
  const tr = OC.songKey(np) ? np.track : null;
  w.webContents.send('overlay:state', { show: true, placing, layout: c.layout, size: c.size, back: c.back, opacity: c.opacity, align: OC.align(c),
    title: tr ? tr.title : 'Song title', artist: tr ? (tr.artists || []).map(a => a.name).join(', ') : 'Artist', image: tr?.album?.image || '' });
  if (!w.isVisible()) w.showInactive();
  w.moveTop();
}

// Every answer from Spotify comes by here, whoever asked
function onNow(next) {
  np = next;
  const k = OC.songKey(np);
  if (k && k !== key) since = now();
  key = k;
  if (o.on) paint();
}
async function check() {
  clearTimeout(checkT); if (!o.on) return;
  const st = readSettings();
  if (st.spotifyUserRefresh && Spotify.playbackScopesOk(st)) { try { await Now.get(1500); } catch {} }   // a hiccup keeps the last song
  clearTimeout(checkT); if (o.on && !closed) checkT = setTimeout(check, OC.nextCheck(np));
}

function hotkey() {
  if (o.when === 'change') since = now(); else hidden = !hidden;
  previewUntil = 0; paint(); check(); tell('overlay:changed');
}
function applyHotkey() {
  try { globalShortcut.unregister(ACCEL); } catch {}
  hotkeyError = null; if (!o.on) return;
  try { if (!globalShortcut.register(ACCEL, hotkey)) hotkeyError = 'Ctrl+Alt+O is already used by another app.'; } catch (e) { hotkeyError = e.message; }
}
// Read the settings again. preview: show it for a moment, even when nothing plays
function refresh({ preview } = {}) {
  closed = false; const was = o; o = OC.opts(readSettings().overlay); live = null;
  if (o.on !== was.on) { hidden = false; applyHotkey(); }
  if (!o.on) { clearTimeout(checkT); previewUntil = 0; setPlacing(false); return; }
  if (preview) { hidden = false; previewUntil = now() + 5000; }
  paint(); check();
}
function setPlacing(on) {
  clearTimeout(placeT); drag = null;
  if (on && !o.on) return;
  if (on) { ensureWin(); placeT = setTimeout(() => setPlacing(false), PLACING_MS); }   // never left catching clicks
  if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(!on);
  if (placing !== !!on) { placing = !!on; if (!on && o.on) previewUntil = now() + 2000; tell('overlay:changed'); }
  paint();
}
// Once RUNOUT's window is gone: a late answer from Spotify must not open the overlay again
function destroy() { closed = true; for (const t of [checkT, showT, hideT, placeT]) clearTimeout(t); try { if (win && !win.isDestroyed()) win.destroy(); } catch {} }

function init(deps) {
  ({ getMainWindow } = deps);
  Now.onUpdate(onNow);
  ipcMain.handle('overlay:status', () => ({ on: o.on, hidden, placing, error: hotkeyError }));
  ipcMain.handle('overlay:place', (e, on) => { setPlacing(!!on); return { ok: true }; });
  ipcMain.on('overlay:preview', (e, patch) => { if (!o.on) return; live = { ...live, ...patch }; previewUntil = now() + 5000; paint(); });
  // Dragging: the overlay can't take focus, so the window follows the cursor by hand
  const fromOverlay = e => win && !win.isDestroyed() && e.sender === win.webContents && placing;
  ipcMain.on('overlay:drag', (e, phase) => {
    if (!fromOverlay(e)) return;
    const p = screen.getCursorScreenPoint();
    if (phase === 'start') { const b = win.getBounds(); drag = { dx: p.x - b.x, dy: p.y - b.y }; return; }
    if (!drag) return;
    const r = { ...OC.windowSize(cur()), x: p.x - drag.dx, y: p.y - drag.dy };
    if (phase === 'move') { win.setBounds(r); return; }
    drag = null; clearTimeout(placeT); placeT = setTimeout(() => setPlacing(false), PLACING_MS);
    const d = screen.getDisplayNearestPoint(p);
    live = { ...live, ...OC.toFraction(r, d.bounds), display: d.id };
    paint(); tell('overlay:placed', { x: live.x, y: live.y, display: d.id });   // the page saves it with the other settings
  });
  ipcMain.on('overlay:done', e => { if (fromOverlay(e)) setPlacing(false); });
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => { if (win && !win.isDestroyed() && win.isVisible()) paint(); });
}
module.exports = { init, refresh, destroy };
