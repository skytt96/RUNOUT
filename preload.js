const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Database
  dbRead: () => ipcRenderer.invoke('db:read'),
  dbWrite: (data) => ipcRenderer.invoke('db:write', data),
  dbFlush: () => ipcRenderer.invoke('db:flush'),

  // Settings
  settingsRead: () => ipcRenderer.invoke('settings:read'),
  settingsWrite: (data) => ipcRenderer.invoke('settings:write', data),

  // Spotify
  spotifyHealth: () => ipcRenderer.invoke('spotify:health'),
  spotifySearchAlbum: (q) => ipcRenderer.invoke('spotify:searchAlbum', q),
  spotifyGetAlbum: (id) => ipcRenderer.invoke('spotify:getAlbum', id),
  spotifyGetArtist: (id) => ipcRenderer.invoke('spotify:getArtist', id),
  spotifyResolveLink: (input) => ipcRenderer.invoke('spotify:resolveLink', input),
  spotifySearchArtist: (q) => ipcRenderer.invoke('spotify:searchArtist', q),
  spotifyArtistAlbums: (artistId) => ipcRenderer.invoke('spotify:artistAlbums', artistId),
  spotifyArtistTracks: (artistId) => ipcRenderer.invoke('spotify:artistTracks', artistId),
  onPoolProgress: (cb) => {
    const h = (e, p) => cb(p);
    ipcRenderer.on('pool:progress', h);
    return () => ipcRenderer.removeListener('pool:progress', h);
  },

  // Spotify account (festival playlists)
  spotifyLogin: () => ipcRenderer.invoke('spotify:login'),
  spotifyLogout: () => ipcRenderer.invoke('spotify:logout'),
  spotifySyncPlaylist: (args) => ipcRenderer.invoke('spotify:syncPlaylist', args),
  spotifyNewestTracks: (artistId, n) => ipcRenderer.invoke('spotify:newestTracks', { artistId, n }),
  spotifyArtistLatest: (artistId) => ipcRenderer.invoke('spotify:artistLatest', artistId),

  // Files
  saveText: (text, suggestedName, filterName, ext) => ipcRenderer.invoke('file:saveText', { text, suggestedName, filterName, ext }),
  copyText: (text) => ipcRenderer.invoke('clipboard:writeText', text),

  // App
  quitApp: () => ipcRenderer.invoke('app:quit'),
  restartApp: () => ipcRenderer.invoke('app:restart'),
  onRestartRequest: (fn) => ipcRenderer.on('app:restart-request', () => fn()),
  onScreenshot: (fn) => ipcRenderer.on('app:screenshot', (e, r) => fn(r)),
  onNav: (fn) => ipcRenderer.on('app:nav', (e, dir) => fn(dir)),
  spotifyNowPlaying: () => ipcRenderer.invoke('spotify:nowPlaying'),
  lyricsGet: (args) => ipcRenderer.invoke('lyrics:get', args),
  sessionResolve: (input) => ipcRenderer.invoke('session:resolve', input),
  lastfmTest: (over) => ipcRenderer.invoke('lastfm:test', over),
  lastfmInfo: () => ipcRenderer.invoke('lastfm:info'),
  lastfmRecent: () => ipcRenderer.invoke('lastfm:recent'),
  lastfmTop: (args) => ipcRenderer.invoke('lastfm:top', args),
  lastfmIndex: (kind) => ipcRenderer.invoke('lastfm:index', kind),
  lastfmYear: (year) => ipcRenderer.invoke('lastfm:year', year),
  onLastfmYearProgress: (cb) => { const h = (e, p) => cb(p); ipcRenderer.on('lastfm:yearProgress', h); return () => ipcRenderer.removeListener('lastfm:yearProgress', h); },
  sessionSearchTracks: (q) => ipcRenderer.invoke('session:searchTracks', q),
  spotifyRecentlyPlayed: () => ipcRenderer.invoke('spotify:recentlyPlayed'),
  getStartup: () => ipcRenderer.invoke('app:getStartup'),
  setStartup: (on) => ipcRenderer.invoke('app:setStartup', on),
  setTitleBarTheme: (theme) => ipcRenderer.invoke('win:setOverlay', theme),

  // Quick rate (Ctrl+Alt+R): the panel asks this page to match and save
  onRendererAsk: (channel, fn) => ['qr:resolve', 'qr:apply', 'presence:build'].includes(channel) && ipcRenderer.on(channel, async (e, req) => {
    let data = null; try { data = await fn(req); } catch (err) { data = { ok: false, error: err.message }; }
    ipcRenderer.send('renderer:reply', { id: req.id, data });
  }),
  onQuickRateOpenNowPlaying: (fn) => ipcRenderer.on('qr:openNowPlaying', () => fn()),
  quickRateStatus: () => ipcRenderer.invoke('qr:status'),

  // K-pop members (Wikidata)
  membersLookup: (q) => ipcRenderer.invoke('members:lookup', q),
  membersSaveImage: (memberId, dataUrl) => ipcRenderer.invoke('members:saveImage', { memberId, dataUrl }),
  membersImageDir: () => ipcRenderer.invoke('members:imageDir'),

  // Discord Rich Presence
  presenceStatus: () => ipcRenderer.invoke('presence:status'),
  presenceNp: (np) => ipcRenderer.send('presence:np', np),
  presencePoke: () => ipcRenderer.send('presence:poke'),

  // Game overlay
  overlayStatus: () => ipcRenderer.invoke('overlay:status'),
  overlayPlace: (on) => ipcRenderer.invoke('overlay:place', on),
  overlayPreview: (patch) => ipcRenderer.send('overlay:preview', patch),
  onOverlayPlaced: (fn) => ipcRenderer.on('overlay:placed', (e, pos) => fn(pos)),
  onOverlayChanged: (fn) => ipcRenderer.on('overlay:changed', () => fn()),

  // A Windows notification that opens RUNOUT when clicked
  notice: (n) => ipcRenderer.send('win:notice', n),

  // Backups
  backupStatus: () => ipcRenderer.invoke('backup:status'),
  backupList: () => ipcRenderer.invoke('backup:list'),
  backupScores: () => ipcRenderer.invoke('backup:scores'),
  backupNow: () => ipcRenderer.invoke('backup:now'),
  backupRestore: (file) => ipcRenderer.invoke('backup:restore', file),
  backupOpenFolder: () => ipcRenderer.invoke('backup:openFolder'),

  // Misc
  updateCheck: (force) => ipcRenderer.invoke('update:check', force),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  ytInfo: (url) => ipcRenderer.invoke('yt:info', url),
  exportTo: (jsonString) => ipcRenderer.invoke('data:exportTo', jsonString),
  importFrom: () => ipcRenderer.invoke('data:importFrom'),
  openDataFolder: () => ipcRenderer.invoke('data:openFolder'),

  // Share card
  fetchImageAsDataUrl: (url) => ipcRenderer.invoke('image:fetchAsDataUrl', url),
  copyImageToClipboard: (dataUrl) => ipcRenderer.invoke('clipboard:writeImage', dataUrl),
  saveImage: (dataUrl, suggestedName) => ipcRenderer.invoke('image:saveTo', { dataUrl, suggestedName })
});
