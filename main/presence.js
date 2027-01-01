/* RUNOUT — Discord Rich Presence (main process). */
const { ipcMain } = require('electron');
const PresenceCore = require('../src/presence-core.js');
const { readSettings } = require('./store.js');
const { DiscordIPC } = require('./discord-ipc.js');
const Spotify = require('./spotify.js');
const Now = require('./now.js');

let askWindow = async () => null;   // set by init(): (channel, payload, ms) → the window's answer

// Main owns the Discord connection and the Spotify checks (so it keeps working
// while the window is hidden); the window builds the activity text.
// Discord accepts about one update per 15 s: newer statuses replace a waiting one.
const PRES_TICK = 15000, PRES_MIN_GAP = 15000, PRES_RETRY = 30000;
const _pres = { client: null, connecting: false, lastTry: 0, tick: null, sendT: null, lastSent: 0, sentSig: '', sentAct: undefined, pending: undefined, np: null, npAt: 0, busy: false };
const presOpts = () => PresenceCore.opts(readSettings().discord);
function presAppId() { const id = String(readSettings().discord?.appId || '').trim(); return /^\d{15,25}$/.test(id) ? id : PresenceCore.APP_ID; }
async function presConnect() {
  if (_pres.client?.ready || _pres.connecting) return !!_pres.client?.ready;
  if (Date.now() - _pres.lastTry < PRES_RETRY && _pres.lastTry) return false;
  _pres.connecting = true; _pres.lastTry = Date.now();
  const c = new DiscordIPC(presAppId());
  const ok = await c.connect().catch(() => false);
  _pres.connecting = false;
  if (!ok) { _pres.client = null; _pres.lastError = c.lastError; return false; }
  c.onClose = () => { _pres.client = null; _pres.sentSig = ''; _pres.sentAct = undefined; _pres.lastTry = 0; };
  _pres.client = c; _pres.sentSig = ''; _pres.sentAct = undefined; _pres.lastTry = 0;
  return true;
}
function presStop() {
  clearInterval(_pres.tick); _pres.tick = null; clearTimeout(_pres.sendT); _pres.sendT = null; _pres.pending = undefined;
  const c = _pres.client; _pres.client = null; _pres.sentSig = ''; _pres.sentAct = undefined;
  if (c) { c.setActivity(null).finally(() => c.close()); }
}
function presRefresh() {
  const o = presOpts();
  if (o.level === 'off') { presStop(); return; }
  if (_pres.client && _pres.client.clientId !== presAppId()) { const c = _pres.client; _pres.client = null; c.close(); }
  if (!_pres.tick) _pres.tick = setInterval(() => presUpdate().catch(() => {}), PRES_TICK);
  _pres.lastTry = 0; _pres.sentSig = '';
  presUpdate().catch(() => {});
}
async function presUpdate() {
  if (_pres.busy) { _pres.again = true; return; } _pres.busy = true; _pres.again = false;
  try {
    const o = presOpts(); if (o.level === 'off') return;
    if (!await presConnect()) return;
    let np = null;
    if (o.level !== 'app') {
      if (_pres.np && Date.now() - _pres.npAt < 12000) np = _pres.np;  // fresh from the window's own Now Playing check
      else {
        const st = readSettings();
        if (st.spotifyUserRefresh && Spotify.playbackScopesOk(st)) { try { np = await Now.get(5000); _pres.np = np; _pres.npAt = Date.now(); } catch { np = null; } }
      }
    }
    const r = await askWindow('presence:build', { np, now: Date.now() }, 5000);
    if (!r || !r.ok) return;           // window still loading: try next tick
    presQueue(r.activity || null);
  } finally { _pres.busy = false; if (_pres.again) { _pres.again = false; setTimeout(() => presUpdate().catch(() => {}), 0); } }
}
function presQueue(act) {
  const sig = PresenceCore.signature(act, _pres.sentAct);
  if (sig === _pres.sentSig && _pres.pending === undefined) return;
  _pres.pending = act;
  if (_pres.sendT) return;
  const wait = Math.max(0, _pres.lastSent + PRES_MIN_GAP - Date.now());
  _pres.sendT = setTimeout(presFlush, wait);
}
async function presFlush() {
  _pres.sendT = null;
  const act = _pres.pending; _pres.pending = undefined;
  if (act === undefined || !_pres.client?.ready) return;
  const sig = PresenceCore.signature(act, _pres.sentAct);
  if (sig === _pres.sentSig) return;
  _pres.lastSent = Date.now();
  const ok = await _pres.client.setActivity(act);
  if (ok) { _pres.sentSig = sig; _pres.sentAct = act; }
  else _pres.lastError = _pres.client?.lastError || 'Discord rejected the update';
}
function init({ askRenderer }) {
  askWindow = askRenderer;
  ipcMain.handle('presence:status', () => {
    const o = presOpts(), c = _pres.client;
    return { level: o.level, connected: !!c?.ready, user: c?.user ? (c.user.global_name || c.user.username) : null, lastError: c?.ready ? (c.lastError || null) : (_pres.lastError || null), activity: _pres.sentAct ?? null };
  });
  ipcMain.on('presence:np', (e, np) => { _pres.np = np; _pres.npAt = Date.now(); });
  ipcMain.on('presence:poke', () => { if (presOpts().level !== 'off') presUpdate().catch(() => {}); });
}

module.exports = { init, refresh: presRefresh, stop: presStop };
