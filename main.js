/* RUNOUT — Electron main process: window, tray, start-up and shutdown.
   The rest lives in main/: store (library + settings), ipc (what the window can
   ask for), spotify, lastfm, lyrics, members, presence (Discord), quickrate,
   overlay (games), now (what Spotify plays, shared by those four). */
const { app, BrowserWindow, ipcMain, clipboard, nativeImage, Tray, Menu, globalShortcut, Notification } = require('electron');
const path = require('path');
const Store = require('./main/store.js');
const Ipc = require('./main/ipc.js');
const Presence = require('./main/presence.js');
const QuickRate = require('./main/quickrate.js');
const Overlay = require('./main/overlay.js');
const { readSettings, flushWrite, finalBackup } = Store;

// ─── Tray ───────────────────────────────────────────────────────────────────
// Closing the window hides it to the tray (if enabled in Settings). Quitting
// happens from the sidebar's Quit button or the tray menu.

let mainWin = null, tray = null, isQuitting = false;

// Started by Windows at login → open quietly in the tray (if close-to-tray is on).
const startedAtLogin = process.argv.includes('--hidden');

// Start with Windows: Windows itself is the source of truth (registry Run key),
// so the toggle can never drift from what actually happens at login.
function getStartup() {
  try { return app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).openAtLogin; }
  catch { return false; }
}
function setStartup(on) {
  app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath, args: ['--hidden'] });
  return getStartup();
}

function showWindow() {
  if (!mainWin || mainWin.isDestroyed()) { createWindow(); return; }
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show(); mainWin.focus();
}

function quitApp() {
  isQuitting = true;
  flushWrite();
  finalBackup();
  if (tray) { tray.destroy(); tray = null; }
  app.quit();
}

// Full restart (Ctrl+R): same as quitting and starting RUNOUT again.
let restarting = false;
let shotBusy = false;
function restartApp(opts = {}) {
  if (restarting) return; restarting = true;
  isQuitting = true;
  flushWrite();
  if (!opts.skipBackup) finalBackup();
  if (tray) { tray.destroy(); tray = null; }
  app.relaunch({ args: process.argv.slice(1).filter(a => a !== '--hidden') });
  app.exit(0);
}

function createTray() {
  if (tray) return;
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.ico'));
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }));
    tray.setToolTip('RUNOUT');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open RUNOUT', click: showWindow },
      { type: 'separator' },
      { label: 'Quit RUNOUT', click: quitApp }
    ]));
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
    tray.on('balloon-click', showWindow);
  } catch (e) { console.error('Tray unavailable:', e.message); tray = null; }
}

// From the tray when there is one: that also works for a copy that wasn't installed
function notice({ title, body } = {}) {
  title = String(title || 'RUNOUT').slice(0, 60); body = String(body || '').slice(0, 200);
  if (process.platform === 'win32' && tray) { tray.displayBalloon({ title, content: body, iconType: 'none', respectQuietTime: true }); return; }
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true }); n.on('click', showWindow); n.show();
}

// Custom title bar: Windows draws min/max/close, tinted to the Studio theme.
// 31, not 32: the bar is 32px with a 1px hairline as its last row, so the native
// buttons stop just above it and the line runs the full width.
const TITLEBAR_H = 31;
function overlayFor(theme) {
  return theme === 'light'
    ? { color: '#F4F3EF', symbolColor: '#4C5055', height: TITLEBAR_H }
    : { color: '#1A1C1E', symbolColor: '#A6ABA6', height: TITLEBAR_H };
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 880,
    minHeight: 600,
    backgroundColor: '#111315',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayFor(readSettings().theme),
    show: !(startedAtLogin && tray && readSettings().closeToTray),
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  // The window only ever shows RUNOUT itself; links open in your browser (shell:openExternal).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  mainWin = win;
  // Ctrl+R → ask the page to save, then restart. Fallback restarts anyway after 3 s.
  win.webContents.on('before-input-event', (e, input) => {
    // Ctrl+Shift+S: copy the window as an image (before any toast appears)
    if (input.type === 'keyDown' && input.control && input.shift && !input.alt && input.key.toLowerCase() === 's') {
      e.preventDefault();
      if (input.isAutoRepeat || shotBusy) return;
      shotBusy = true;
      win.webContents.capturePage().then(img => {
        if (img.isEmpty()) throw new Error('empty capture');
        clipboard.writeImage(img);
        const { width, height } = img.getSize();
        win.webContents.send('app:screenshot', { ok: true, width, height });
      }).catch(err => { try { win.webContents.send('app:screenshot', { ok: false, error: err.message }); } catch {} })
        .finally(() => { shotBusy = false; });
      return;
    }
    if (input.type !== 'keyDown' || !input.control || input.alt || input.key.toLowerCase() !== 'r') return;
    e.preventDefault();
    if (restarting) return;
    try { win.webContents.send('app:restart-request'); } catch { restartApp(); return; }
    setTimeout(restartApp, 3000);
  });
  win.on('close', e => {
    if (isQuitting || !readSettings().closeToTray || !tray) return; // real close
    e.preventDefault();
    flushWrite();   // nothing is lost while it sits in the tray
    win.hide();
  });
  win.on('closed', () => { if (mainWin === win) mainWin = null; QuickRate.destroy(); Overlay.destroy(); });
  win.on('app-command', (e, cmd) => {
    if (cmd === 'browser-backward' || cmd === 'browser-forward') { e.preventDefault(); try { win.webContents.send('app:nav', cmd === 'browser-backward' ? -1 : 1); } catch {} }
  });
}

app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch {} });

// One RUNOUT at a time: opening it again brings the hidden window back.
if (!app.requestSingleInstanceLock()) { app.quit(); }
else app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  Store.runStartupMigration();
  Ipc.register({
    restartApp,
    onSettingsChanged(cur, next) {
      if ((cur.quickRate !== false) !== (next.quickRate !== false)) setTimeout(QuickRate.applyHotkey, 0);
      if (JSON.stringify(cur.discord || null) !== JSON.stringify(next.discord || null)) setTimeout(Presence.refresh, 0);
      if (JSON.stringify(cur.overlay || null) !== JSON.stringify(next.overlay || null)) setTimeout(() => Overlay.refresh({ preview: true }), 0);
    }
  });
  QuickRate.init({ getMainWindow: () => mainWin, showWindow });
  Presence.init({ askRenderer: QuickRate.askRenderer });
  Overlay.init({ getMainWindow: () => mainWin });
  ipcMain.handle('app:quit', () => { quitApp(); return { ok: true }; });
  ipcMain.handle('app:restart', () => { restartApp(); return { ok: true }; });
  ipcMain.handle('app:getStartup', () => getStartup());
  ipcMain.handle('app:setStartup', (_e, on) => setStartup(on));
  ipcMain.on('win:notice', (_e, n) => notice(n));
  ipcMain.handle('win:setOverlay', (e, theme) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    try { if (w) w.setTitleBarOverlay(overlayFor(theme)); } catch {}
    return { ok: true };
  });
  createTray();
  createWindow();
  QuickRate.applyHotkey();
  setTimeout(Presence.refresh, 4000);
  setTimeout(Overlay.refresh, 2500);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  flushWrite();
  finalBackup();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => { isQuitting = true; flushWrite(); finalBackup(); Presence.stop(); });
