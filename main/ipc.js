/* RUNOUT — everything the window can ask the main process for (see preload.js).
   Lookups answer { ok: true, data } or { ok: false, error }. */
const { ipcMain, shell, dialog, clipboard, nativeImage, BrowserWindow } = require('electron');
const fs = require('fs');
const https = require('https');
const Store = require('./store.js');
const Spotify = require('./spotify.js');
const Now = require('./now.js');
const Catalog = require('./catalog.js');
const Lastfm = require('./lastfm.js');
const Lyrics = require('./lyrics.js');
const Members = require('./members.js');
const Update = require('./update.js');
const { httpsJson, userAgent } = require('./util.js');

const fail = err => ({ ok: false, error: err.message, code: err.code || null, status: err.status || null });
const lookup = (channel, fn, onError = fail) => ipcMain.handle(channel, async (e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (err) { return onError(err); }
});
// Same, but the lookup also reports progress to the window on `progressChannel`.
const lookupWithProgress = (channel, progressChannel, fn) => ipcMain.handle(channel, async (e, arg) => {
  const send = p => { try { e.sender.send(progressChannel, p); } catch {} };
  try { return { ok: true, data: await fn(arg, send) }; } catch (err) { return fail(err); }
});

// Save dialog + write. `content` is a string or a Buffer.
async function saveWithDialog({ title, defaultPath, filters, content }) {
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow(), { title, defaultPath, filters });
  if (canceled || !filePath) return { ok: false };
  try { fs.writeFileSync(filePath, content); return { ok: true, filePath }; } catch (err) { return fail(err); }
}

// Cover art is fetched here rather than with an <img> in the window: the canvas
// that draws share images would otherwise be blocked from exporting it. Follows
// up to 4 redirects (Wikimedia Commons) and sends a User-Agent, which it requires.
function fetchImage(url, hops = 0) {
  return new Promise(resolve => {
    if (!/^https:\/\//.test(url || '')) return resolve({ ok: false, error: 'No image URL' });
    https.get(url, { headers: { 'User-Agent': userAgent() } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 4) {
        res.resume(); return resolve(fetchImage(new URL(res.headers.location, url).toString(), hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return resolve({ ok: false, error: `HTTP ${res.statusCode}` }); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ ok: true, dataUrl: `data:${res.headers['content-type'] || 'image/jpeg'};base64,${Buffer.concat(chunks).toString('base64')}` }));
    }).on('error', err => resolve(fail(err)));
  });
}

// YouTube title + thumbnail for a link, via oEmbed (no API key needed)
async function youtubeInfo(url) {
  const u = new URL(String(url || '').trim());
  if (!/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)$/i.test(u.hostname)) throw new Error('Not a YouTube link');
  const r = await httpsJson('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u.href), { method: 'GET' });
  if (!r.ok || !r.body) throw new Error('YouTube didn\'t recognise that video');
  return { title: r.body.title || '', author: r.body.author_name || '', thumb: r.body.thumbnail_url || '' };
}

function register({ restartApp, onSettingsChanged }) {
  // ─── Library, settings, backups ───────────────────────────────────────────
  ipcMain.handle('db:read', () => Store.readDb());
  ipcMain.handle('db:write', (e, data) => Store.saveFromWindow(data));
  ipcMain.handle('db:flush', () => { Store.flushWrite(); return { ok: true }; });
  ipcMain.handle('backup:status', () => ({ ...Store.libState, dir: Store.BK.dir }));
  ipcMain.handle('backup:list', () => { try { return Store.BK.list(); } catch { return []; } });
  ipcMain.handle('backup:scores', () => {
    const old = fs.readdirSync(Store.DATA_DIR).filter(f => /^runout\.pre-v\d+\.json$/.test(f)).map(f => Store.dataFile(f));
    return Store.BK.scores(old);
  });
  ipcMain.handle('backup:now', () => Store.backupNow());
  ipcMain.handle('backup:openFolder', () => { fs.mkdirSync(Store.BK.dir, { recursive: true }); return shell.openPath(Store.BK.dir); });
  ipcMain.handle('backup:restore', (e, file) => {
    try {
      const r = Store.restoreBackup(file);
      if (r.ok) setTimeout(() => restartApp({ skipBackup: true }), 300);
      return r;
    } catch (err) { return fail(err); }
  });

  // Login keys are owned by the main process: never sent to, or overwritten by, the page.
  const USER_KEYS = ['spotifyUserRefresh', 'spotifyUserName', 'spotifyUserId', 'spotifyUserScope'];
  ipcMain.handle('settings:read', () => {
    const st = Store.readSettings();
    const out = { ...st, appVersion: require('../package.json').version, spotifyLoggedIn: !!st.spotifyUserRefresh, spotifyPlaybackOk: !!st.spotifyUserRefresh && Spotify.playbackScopesOk(st) };
    delete out.spotifyUserRefresh;
    return out;
  });
  ipcMain.handle('settings:write', (e, data) => {
    const cur = Store.readSettings(), next = { ...data };
    delete next.spotifyLoggedIn; delete next.spotifyPlaybackOk; delete next.appVersion;
    USER_KEYS.forEach(k => { next[k] = cur[k]; });
    Store.writeSettings(next);
    onSettingsChanged(cur, next);
    return { ok: true };
  });

  // ─── Music catalogue: Spotify with a key, Deezer without (see catalog.js) ──
  lookup('spotify:health', Catalog.health);
  lookup('spotify:searchAlbum', Catalog.searchAlbum);
  lookup('spotify:getAlbum', Catalog.getAlbum);
  lookup('spotify:searchArtist', Catalog.searchArtist);
  lookup('spotify:getArtist', Catalog.getArtist);
  lookup('spotify:resolveLink', Catalog.resolveLink);
  lookup('spotify:artistAlbums', Catalog.artistAlbums);
  lookup('spotify:artistLatest', Catalog.artistLatest);
  lookup('spotify:newestTracks', ({ artistId, n }) => Catalog.newestTracks(artistId, n || 5));
  lookupWithProgress('spotify:artistTracks', 'pool:progress', Catalog.artistTracks);

  // ─── Spotify account ──────────────────────────────────────────────────────
  lookup('spotify:syncPlaylist', Spotify.syncPlaylist);
  lookup('spotify:nowPlaying', () => Now.get(1500), Spotify.npError);
  lookup('spotify:recentlyPlayed', Spotify.recentlyPlayed, Spotify.npError);
  ipcMain.handle('spotify:login', () => Spotify.login());
  ipcMain.handle('spotify:logout', () => { Spotify.logout(); return { ok: true }; });
  lookup('session:searchTracks', Catalog.searchTracks);
  lookup('session:resolve', Catalog.sessionResolve, err => ({ ok: false, error: err.code === 'NO_LOGIN' ? 'Log in to Spotify (Settings) to add playlists.' : err.message }));

  // ─── Last.fm, lyrics, members, YouTube ────────────────────────────────────
  lookup('lastfm:test', Lastfm.info);
  lookup('lastfm:info', () => Lastfm.cached('info', 3600e3, Lastfm.info));
  lookup('lastfm:recent', Lastfm.recent);
  lookup('lastfm:top', ({ kind, period, page }) => Lastfm.top(kind, period || 'overall', page || 1));
  lookup('lastfm:index', Lastfm.index);
  lookupWithProgress('lastfm:year', 'lastfm:yearProgress', Lastfm.year);
  lookup('lyrics:get', args => Lyrics.lyricsGet(args || {}),
    err => ({ ok: false, error: /timeout|ECONN|ENOTFOUND|EAI_AGAIN|LRCLIB 5/.test(err.message) ? "LRCLIB didn't answer — try Refresh" : err.message }));
  lookup('members:lookup', q => Members.lookup(q || {}));
  ipcMain.handle('members:saveImage', (e, args) => Members.saveImage(args));
  ipcMain.handle('members:imageDir', () => Members.imageDirUrl());
  lookup('yt:info', youtubeInfo);
  lookup('update:check', Update.check);

  // ─── Files, clipboard, links ──────────────────────────────────────────────
  ipcMain.handle('file:saveText', (e, { text, suggestedName, filterName, ext }) => saveWithDialog({
    title: 'Save file', defaultPath: suggestedName || 'runout.txt', filters: [{ name: filterName || 'File', extensions: [ext || 'txt'] }], content: text
  }));
  ipcMain.handle('image:saveTo', (e, { dataUrl, suggestedName }) => saveWithDialog({
    title: 'Save share image', defaultPath: suggestedName || 'runout-share.png', filters: [{ name: 'PNG Image', extensions: ['png'] }],
    content: Buffer.from(dataUrl.replace(/^data:image\/\w+;base64,/, ''), 'base64')
  }));
  ipcMain.handle('data:exportTo', (e, json) => saveWithDialog({
    title: 'Export RUNOUT library', defaultPath: `runout-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }], content: json
  }));
  ipcMain.handle('data:importFrom', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), {
      title: 'Import RUNOUT library', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile']
    });
    if (canceled || !filePaths.length) return { ok: false };
    try { return { ok: true, data: JSON.parse(fs.readFileSync(filePaths[0], 'utf8')) }; } catch (err) { return fail(err); }
  });
  ipcMain.handle('data:openFolder', () => shell.openPath(Store.DATA_DIR));

  ipcMain.handle('clipboard:writeText', (e, text) => { clipboard.writeText(String(text || '')); return { ok: true }; });
  ipcMain.handle('clipboard:writeImage', (e, dataUrl) => {
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (img.isEmpty()) return { ok: false, error: 'Could not decode the generated image.' };
      clipboard.writeImage(img);
      return { ok: true };
    } catch (err) { return fail(err); }
  });
  ipcMain.handle('image:fetchAsDataUrl', (e, url) => {
    if (!/^file:/.test(url || '')) return fetchImage(url);
    try { return { ok: true, dataUrl: Members.imageAsDataUrl(url) }; } catch (err) { return fail(err); }
  });

  // Only web and Spotify links: nothing else from the page may start a program.
  ipcMain.handle('shell:openExternal', (e, url) => {
    if (!/^(https?:|spotify:)/i.test(String(url || ''))) return { ok: false, error: 'Not a web or Spotify link' };
    return shell.openExternal(url);
  });
}

module.exports = { register };
