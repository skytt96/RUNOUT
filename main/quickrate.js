/* RUNOUT — quick rate (main process): Ctrl+Alt+R from anywhere.
   A small always-on-top panel. Scores go through the main window, so the page
   keeps the only in-memory copy of the library (no competing writes). */
const { BrowserWindow, ipcMain, globalShortcut, screen } = require('electron');
const path = require('path');
const { readSettings } = require('./store.js');
const Spotify = require('./spotify.js');
const Now = require('./now.js');

let getMainWindow = () => null, showWindow = () => {};
const QR_ACCEL = 'CommandOrControl+Alt+R';
const qrStatus = { on: true, registered: false, error: null };
let qrWin = null, qrReady = null, qrSeq = 0;
const _rendererWaits = new Map();
function askRenderer(channel, payload, ms = 8000) {
  return new Promise(resolve => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return resolve(null);
    const id = ++qrSeq;
    const t = setTimeout(() => { _rendererWaits.delete(id); resolve(null); }, ms);
    _rendererWaits.set(id, d => { clearTimeout(t); resolve(d); });
    try { win.webContents.send(channel, { id, ...payload }); } catch { clearTimeout(t); _rendererWaits.delete(id); resolve(null); }
  });
}
function qrEnsureWin() {
  if (qrWin && !qrWin.isDestroyed()) return qrWin;
  qrWin = new BrowserWindow({
    width: 400, height: 132, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: readSettings().theme === 'light' ? '#F4F3EF' : '#1A1C1E',
    webPreferences: { preload: path.join(__dirname, '..', 'quickrate-preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  qrWin.setAlwaysOnTop(true, 'screen-saver');
  qrReady = new Promise(r => qrWin.webContents.once('did-finish-load', r));
  qrWin.loadFile(path.join(__dirname, '..', 'src', 'quickrate.html'));
  qrWin.on('blur', () => { if (qrWin && !qrWin.isDestroyed() && qrWin.isVisible()) qrWin.hide(); });
  qrWin.on('closed', () => { qrWin = null; });
  return qrWin;
}
async function qrSend(d) { await qrReady; if (qrWin && !qrWin.isDestroyed()) qrWin.webContents.send('qr:show', { theme: readSettings().theme, ...d }); }
async function openQuickRate() {
  const w = qrEnsureWin();
  if (w.isVisible()) { w.focus(); return; }
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [ww, wh] = w.getSize();
  w.setPosition(Math.round(wa.x + wa.width - ww - 24), Math.round(wa.y + wa.height - wh - 24));
  await qrSend({ state: 'loading' });
  w.show(); w.focus();
  let np;
  try { np = await Now.get(); }
  catch (err) {
    const e = Spotify.npError(err);
    return qrSend({ state: 'info', message: e.needsLogin || e.needsScope ? 'Log in to Spotify in RUNOUT → Settings to rate what you play.' : 'Couldn\'t reach Spotify. Try again in a moment.' });
  }
  const sp = np && np.track;
  if (!sp) return qrSend({ state: 'info', message: 'Nothing is playing on Spotify right now.' });
  if (sp.type !== 'track' || sp.isLocal) return qrSend({ state: 'info', message: '<b>' + String(sp.title || '').replace(/[<&]/g, '') + '</b> isn\'t a music track you can rate.' });
  const r = await askRenderer('qr:resolve', { track: sp });
  if (!r) return qrSend({ state: 'info', message: 'RUNOUT is still starting. Try again in a moment.' });
  qrSend(r);
}
function applyQuickRateHotkey() {
  const want = readSettings().quickRate !== false;
  try { globalShortcut.unregister(QR_ACCEL); } catch {}
  qrStatus.on = want; qrStatus.registered = false; qrStatus.error = null;
  if (!want) return qrStatus;
  try {
    qrStatus.registered = globalShortcut.register(QR_ACCEL, () => { openQuickRate().catch(e => console.error('Quick rate:', e.message)); });
    if (!qrStatus.registered) qrStatus.error = 'Ctrl+Alt+R is already used by another app.';
  } catch (e) { qrStatus.error = e.message; }
  return qrStatus;
}
function destroy() { try { if (qrWin && !qrWin.isDestroyed()) qrWin.destroy(); } catch {} }

function init(deps) {
  ({ getMainWindow, showWindow } = deps);
  ipcMain.on('renderer:reply', (e, { id, data }) => { const w = _rendererWaits.get(id); if (w) { _rendererWaits.delete(id); w(data); } });
  ipcMain.handle('qr:save', async (e, { trackId, score }) => {
    const r = await askRenderer('qr:apply', { trackId, score });
    return r || { ok: false, error: 'RUNOUT didn\'t answer. Try again.' };
  });
  ipcMain.handle('qr:openRunout', () => { if (qrWin && !qrWin.isDestroyed()) qrWin.hide(); showWindow(); try { getMainWindow().webContents.send('qr:openNowPlaying'); } catch {} return { ok: true }; });
  ipcMain.handle('qr:close', () => { if (qrWin && !qrWin.isDestroyed()) qrWin.hide(); return { ok: true }; });
  ipcMain.handle('qr:status', () => qrStatus);
}

module.exports = { init, applyHotkey: applyQuickRateHotkey, askRenderer, destroy };
