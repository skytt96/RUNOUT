const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, nativeImage, Tray, Menu, globalShortcut, screen } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');

// ─── Paths ──────────────────────────────────────────────────────────────────
// Data lives in Documents\RUNOUT so it survives app reinstalls/updates.

const DATA_DIR = path.join(app.getPath('documents'), 'RUNOUT');
const DB_PATH = path.join(DATA_DIR, 'runout.json');
const BACKUP_PATH = path.join(DATA_DIR, 'runout.backup.json');
const PREV2_PATH = path.join(DATA_DIR, 'runout.pre-v2.json');
const PREV4_PATH = path.join(DATA_DIR, 'runout.pre-v4.json');
const PREV5_PATH = path.join(DATA_DIR, 'runout.pre-v5.json');
const PREV6_PATH = path.join(DATA_DIR, 'runout.pre-v6.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const LEGACY_DB_PATH = path.join(DATA_DIR, 'mychart.json');

// ─── Library safety: rolling backups, corrupt-file recovery, write guard ─────
const { makeBackups, readValid } = require('./backup-core');
const RecapCore = require('./src/recap-core.js');
const PresenceCore = require('./src/presence-core.js');
const { DiscordIPC } = require('./discord-ipc.js');
const Wikidata = require('./wikidata.js');
const { pathToFileURL } = require('url');
const BK = makeBackups(DATA_DIR);
const libState = { recoveredFrom: null, recoveredAt: null, corruptFile: null, locked: false };
let knownReleases = null;   // release count of the last good load/save
// The library file can't be read: set it aside and load the newest valid backup.
function recoverLibrary() {
  if (libState.recoveredFrom || libState.locked) return !libState.locked;
  try {
    if (fs.existsSync(DB_PATH)) {
      const bad = path.join(DATA_DIR, `runout.corrupt-${Date.now()}.json`);
      fs.renameSync(DB_PATH, bad); libState.corruptFile = path.basename(bad);
    }
    const best = BK.newestValid([BACKUP_PATH]);
    if (!best) { libState.locked = true; console.error('No valid backup to recover from.'); return false; }
    fs.copyFileSync(best.file, DB_PATH);
    libState.recoveredFrom = path.basename(best.file); libState.recoveredAt = best.mtime;
    console.warn('Library recovered from', best.file);
    return true;
  } catch (e) { libState.locked = true; console.error('Recovery failed:', e.message); return false; }
}
function destroyQuickRate() { try { if (qrWin && !qrWin.isDestroyed()) qrWin.destroy(); } catch {} }
function finalBackup() { try { BK.daily(DB_PATH, { overwrite: true }); } catch {} }

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ─── Settings (Spotify credentials + theme) ────────────────────────────────

const DEFAULT_SETTINGS = {
  spotifyClientId: '',
  spotifyClientSecret: '',
  spotifyMarket: 'US',
  theme: 'dark',
  // Spotify account login (for creating playlists). Only the refresh token is stored.
  spotifyUserRefresh: '',
  spotifyUserName: '',
  spotifyUserId: '',
  closeToTray: true,  // the window's X hides RUNOUT to the tray; Quit (sidebar or tray) exits
  quickRate: true     // Ctrl+Alt+R rates the current Spotify track from anywhere
};

function readSettings() {
  try {
    ensureDataDir();
    if (!fs.existsSync(SETTINGS_PATH)) {
      fs.writeFileSync(SETTINGS_PATH, JSON.stringify(DEFAULT_SETTINGS, null, 2));
      return { ...DEFAULT_SETTINGS };
    }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) };
  } catch (e) {
    console.error('Settings read error:', e.message);
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(data) {
  ensureDataDir();
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify({ ...DEFAULT_SETTINGS, ...data }, null, 2));
}

// ─── Schema (ported from server.js, unchanged) ─────────────────────────────

// v3 adds duelPools (Song Duels). v4 adds the festival planner lists.
// v5 adds the release tracker. v6 turns awards into Year Recap picks
// ({ year, picks, finalizedAt }; old { aoty, soty } converted in normalize).
const SCHEMA_VERSION = 6;
const EMPTY_DB = { schemaVersion: SCHEMA_VERSION, artists: [], albums: [], tracks: [], awards: [], artistNotes: {}, duelPools: [],
  festivals: [], festivalActs: [], festivalSlots: [], festivalBlocks: [], setReviews: [],
  trackedReleases: [], watchedArtists: [], spottedReleases: [] };

function migrate(db) {
  if (db.schemaVersion >= SCHEMA_VERSION) return { db, migrated: false };
  if (!db.groups && db.artists) { db.schemaVersion = SCHEMA_VERSION; return { db, migrated: false }; }

  const out = { schemaVersion: SCHEMA_VERSION, artists: [], albums: [], tracks: [], awards: db.awards || [], artistNotes: {} };

  (db.groups || []).forEach(g => out.artists.push({
    id: g.id, name: g.name, kind: 'group', image: g.cover || '', debut: g.debut ?? null,
    label: g.agency || '', country: 'KR', tags: ['kpop'], members: []
  }));

  (db.albums || []).forEach(a => out.albums.push({
    id: a.id, artistId: a.groupId, title: a.title, year: a.year, type: a.type,
    score: a.score ?? null, note: a.note || '', cover: a.cover || '', listened: !!a.listened,
    standoutMembers: [], spotifyUri: a.spotifyUri || null, spotifyUrl: a.spotifyUrl || null, spotifyId: a.spotifyId || null
  }));

  (db.tracks || []).forEach(t => out.tracks.push({
    id: t.id, albumId: t.albumId, title: t.title, num: t.num, score: t.score ?? null,
    standout: !!t.standout, standoutMembers: [], spotifyUri: t.spotifyUri || null,
    spotifyUrl: t.spotifyUrl || null, spotifyId: t.spotifyId || null, durationMs: t.durationMs ?? null
  }));

  Object.entries(db.groupNotes || {}).forEach(([k, v]) => { out.artistNotes[k] = v; });
  return { db: out, migrated: true };
}

function normalize(db) {
  db.artists = (db.artists || []).map(a => ({ kind: 'group', image: '', debut: null, label: '', country: '', tags: [], members: [], ...a }));
  db.albums = (db.albums || []).map(a => ({ standoutMembers: [], ...a }));
  db.tracks = (db.tracks || []).map(t => ({ standoutMembers: [], ...t }));
  db.awards = RecapCore.migrateAwards(db.awards);
  db.artistNotes = db.artistNotes || {};
  db.duelPools = db.duelPools || [];
  db.festivals = db.festivals || [];
  db.festivalActs = db.festivalActs || [];
  db.festivalSlots = db.festivalSlots || [];
  db.festivalBlocks = db.festivalBlocks || [];
  db.setReviews = db.setReviews || [];
  db.trackedReleases = db.trackedReleases || [];
  db.watchedArtists = db.watchedArtists || [];
  db.spottedReleases = db.spottedReleases || [];
  db.schemaVersion = SCHEMA_VERSION;
  return db;
}

function adoptLegacyFile() {
  if (fs.existsSync(DB_PATH)) return false;
  if (!fs.existsSync(LEGACY_DB_PATH)) return false;
  fs.copyFileSync(LEGACY_DB_PATH, DB_PATH);
  return true;
}

function readDb() {
  ensureDataDir();
  try {
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, JSON.stringify(EMPTY_DB, null, 2));
      return JSON.parse(JSON.stringify(EMPTY_DB));
    }
    let raw;
    try { raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
    catch (e) {
      console.error('DB read error:', e.message);
      if (!recoverLibrary()) return JSON.parse(JSON.stringify(EMPTY_DB));
      raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    }
    const { db } = migrate(raw);
    const out = normalize(db);
    knownReleases = out.albums.length;
    return out;
  } catch (e) {
    console.error('DB read error:', e.message);
    libState.locked = true;   // never let an empty fallback overwrite the real file
    return JSON.parse(JSON.stringify(EMPTY_DB));
  }
}

function writeDbSync(data) {
  ensureDataDir();
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

// Debounced writes, same pattern as the old server
let _pending = null, _timer = null;
const WRITE_DELAY_MS = 500;

function queueWrite(data) {
  _pending = data;
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(() => {
    if (_pending) {
      try { writeDbSync(_pending); } catch (e) { console.error('Queued write failed:', e.message); }
      _pending = null; _timer = null;
    }
  }, WRITE_DELAY_MS);
}

function flushWrite() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  if (_pending) {
    try { writeDbSync(_pending); console.log('Flushed pending write on exit.'); }
    catch (e) { console.error('Flush failed:', e.message); }
    _pending = null;
  }
}

function runStartupMigration() {
  ensureDataDir();
  try {
    if (adoptLegacyFile()) {
      console.log('Adopted existing library from mychart.json → runout.json');
    }
  } catch (e) { console.error('Could not adopt mychart.json:', e.message); }

  if (fs.existsSync(DB_PATH) && !readValid(DB_PATH)) recoverLibrary();
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      // One-time copy before the first save in the festival-planner schema
      if ((raw.schemaVersion || 0) < 4 && !fs.existsSync(PREV4_PATH)) fs.copyFileSync(DB_PATH, PREV4_PATH);
      if ((raw.schemaVersion || 0) < 5 && !fs.existsSync(PREV5_PATH)) fs.copyFileSync(DB_PATH, PREV5_PATH);
      if ((raw.schemaVersion || 0) < 6 && !fs.existsSync(PREV6_PATH)) fs.copyFileSync(DB_PATH, PREV6_PATH);
      const { db, migrated } = migrate(raw);
      if (migrated) {
        fs.copyFileSync(DB_PATH, PREV2_PATH);
        writeDbSync(normalize(db));
        console.log(`Migrated to schema v${SCHEMA_VERSION} — ${db.artists.length} artists, ${db.albums.length} albums, ${db.tracks.length} tracks`);
      }
      fs.copyFileSync(DB_PATH, BACKUP_PATH);
      BK.daily(DB_PATH);
    } catch (e) {
      console.warn('Startup migration/backup warning:', e.message);
    }
  } else {
    writeDbSync(EMPTY_DB);
  }
}

// ─── Spotify (Client Credentials flow, called directly from main process) ─────

let spotifyToken = null, tokenExpiry = 0;

function httpsJson(urlStr, options, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(urlStr, options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { /* non-JSON error body */ }
        resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, body: parsed, raw: data, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function fetchNewToken() {
  const s = readSettings();
  if (!s.spotifyClientId || !s.spotifyClientSecret) {
    throw new Error('Spotify credentials not set. Open Settings and add your Client ID and Secret.');
  }
  const creds = Buffer.from(`${s.spotifyClientId}:${s.spotifyClientSecret}`).toString('base64');
  const body = 'grant_type=client_credentials';
  const res = await httpsJson('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${creds}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body)
    }
  }, body);
  if (!res.ok) throw new Error(`Spotify auth failed: ${res.raw}`);
  spotifyToken = res.body.access_token;
  tokenExpiry = Date.now() + (res.body.expires_in - 60) * 1000;
  return spotifyToken;
}

async function getSpotifyToken() {
  if (spotifyToken && Date.now() < tokenExpiry) return spotifyToken;
  return fetchNewToken();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Handles an expired token (401, refresh once) and rate limiting (429, waits
// for Spotify's Retry-After, up to 4 times) before surfacing an error.
async function spotifyGet(endpoint) {
  let token = await getSpotifyToken();
  let refreshed = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await httpsJson(`https://api.spotify.com/v1${endpoint}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 && !refreshed) {
      spotifyToken = null; token = await fetchNewToken(); refreshed = true; continue;
    }
    if (res.status === 429 && attempt < 5) {
      const wait = Math.min(30, parseInt(res.headers?.['retry-after'], 10) || 2);
      await sleep(wait * 1000 + 250);
      continue;
    }
    if (!res.ok) {
      const detail = res.body ? JSON.stringify(res.body) : res.raw;
      const err = new Error(`Spotify ${res.status} on ${endpoint} — ${detail}`);
      err.status = res.status;
      throw err;
    }
    return res.body;
  }
  throw new Error(`Spotify kept rate-limiting ${endpoint} — try again in a minute.`);
}

function mapAlbumType(spotifyType, trackCount) {
  if (spotifyType === 'single') return trackCount <= 3 ? 'single' : 'ep';
  if (spotifyType === 'compilation') return 'compilation';
  if (spotifyType === 'album') return trackCount <= 7 ? 'mini' : 'album';
  return 'album';
}

async function spotifySearchAlbum(q) {
  const s = readSettings();
  const data = await spotifyGet(`/search?q=${encodeURIComponent(q)}&type=album&limit=8&market=${s.spotifyMarket}`);
  return data.albums.items.map(a => ({
    spotifyId: a.id, title: a.name, artist: a.artists.map(x => x.name).join(', '),
    year: a.release_date ? a.release_date.slice(0, 4) : null,
    type: mapAlbumType(a.album_type, a.total_tracks),
    cover: a.images[0]?.url || null, coverMd: a.images[1]?.url || null,
    spotifyUri: a.uri, spotifyUrl: a.external_urls.spotify, totalTracks: a.total_tracks
  }));
}

async function spotifyGetAlbum(id) {
  const s = readSettings();
  const album = await spotifyGet(`/albums/${id}?market=${s.spotifyMarket}`);
  return {
    spotifyId: album.id, title: album.name, artist: album.artists.map(x => x.name).join(', '),
    year: album.release_date ? album.release_date.slice(0, 4) : null,
    type: mapAlbumType(album.album_type, album.total_tracks), label: album.label || '',
    cover: album.images[0]?.url || null, coverMd: album.images[1]?.url || null,
    spotifyUri: album.uri, spotifyUrl: album.external_urls.spotify,
    tracks: album.tracks.items.map(t => ({
      spotifyId: t.id, title: t.name, num: t.track_number, durationMs: t.duration_ms,
      spotifyUri: t.uri, spotifyUrl: t.external_urls.spotify
    }))
  };
}

async function spotifySearchArtist(q) {
  const s = readSettings();
  const data = await spotifyGet(`/search?q=${encodeURIComponent(q)}&type=artist&limit=8&market=${s.spotifyMarket}`);
  return data.artists.items.map(a => ({
    spotifyId: a.id, name: a.name, followers: a.followers?.total || 0, genres: a.genres || [],
    image: a.images[0]?.url || null, imageMd: a.images[1]?.url || null,
    spotifyUri: a.uri, spotifyUrl: a.external_urls.spotify
  }));
}

// Spotify album/track link or URI → the release it belongs to.
function parseSpotifyLink(input) {
  const m = String(input || '').trim().match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(album|track)[/:]([A-Za-z0-9]{22})/);
  return m ? { kind: m[1], id: m[2] } : null;
}
async function spotifyResolveLink(input) {
  const ref = parseSpotifyLink(input);
  if (!ref) throw new Error('Not a Spotify album or track link');
  const s = readSettings();
  let albumId = ref.id, trackTitle = null;
  if (ref.kind === 'track') {
    const t = await spotifyGet(`/tracks/${ref.id}?market=${s.spotifyMarket}`);
    albumId = t.album?.id; trackTitle = t.name;
    if (!albumId) throw new Error('That track has no album on Spotify');
  }
  const al = await spotifyGet(`/albums/${albumId}?market=${s.spotifyMarket}`);
  return {
    albumId: al.id, title: al.name, trackTitle, type: mapAlbumType(al.album_type, al.total_tracks),
    releaseDate: al.release_date || null, precision: al.release_date_precision || 'day', label: al.label || '',
    artists: (al.artists || []).map(a => ({ id: a.id, name: a.name })), cover: al.images?.[1]?.url || al.images?.[0]?.url || null
  };
}

async function spotifyGetArtist(id) {
  const a = await spotifyGet(`/artists/${encodeURIComponent(id)}`);
  return { spotifyId: a.id, name: a.name, genres: a.genres || [], image: a.images?.[0]?.url || null, imageMd: a.images?.[1]?.url || a.images?.[0]?.url || null, spotifyUri: a.uri, spotifyUrl: a.external_urls?.spotify || null };
}

async function spotifyArtistAlbums(artistId) {
  if (!/^[A-Za-z0-9]{15,30}$/.test(String(artistId || ''))) {
    throw new Error(`Invalid Spotify artist id: "${artistId}". Re-link the artist.`);
  }
  const s = readSettings();

  async function fetchGroup(groups) {
    const items = [];
    let endpoint = `/artists/${artistId}/albums?include_groups=${groups}&limit=50&market=${s.spotifyMarket}`;
    let guard = 0;
    while (endpoint && guard++ < 12) {
      const page = await spotifyGet(endpoint);
      items.push(...(page.items || []));
      endpoint = page.next ? page.next.replace(/^https:\/\/api\.spotify\.com\/v1/, '') : null;
    }
    return items;
  }

  function shape(a) {
    return {
      spotifyId: a.id, title: a.name, artist: (a.artists || []).map(x => x.name).join(', '),
      year: a.release_date ? a.release_date.slice(0, 4) : null, releaseDate: a.release_date || null,
      albumGroup: a.album_group, type: mapAlbumType(a.album_type, a.total_tracks),
      cover: a.images?.[0]?.url || null, coverMd: a.images?.[1]?.url || a.images?.[0]?.url || null,
      spotifyUri: a.uri, spotifyUrl: a.external_urls?.spotify || null, totalTracks: a.total_tracks
    };
  }

  const warnings = [];
  let mainRaw = [], appearsRaw = [];
  mainRaw = await fetchGroup('album,single,compilation');
  try { appearsRaw = await fetchGroup('appears_on'); }
  catch (e) { warnings.push('Could not load "appears on" releases.'); }

  const seen = new Set();
  const dedupe = arr => arr.filter(a => (seen.has(a.id) ? false : (seen.add(a.id), true))).map(shape);
  const main = dedupe(mainRaw).sort((x, y) => (y.releaseDate || '').localeCompare(x.releaseDate || ''));
  const appearsOn = dedupe(appearsRaw).sort((x, y) => (y.releaseDate || '').localeCompare(x.releaseDate || ''));
  return { main, appearsOn, warnings };
}

// ─── Song Duels: every track from an artist's main releases ─────────────────
// Releases = album, single, compilation (never "appears on"). Tracks are
// fetched 20 albums per request; if the batch endpoint is unavailable for this
// Spotify app, falls back to one request per album. Progress is pushed to the
// renderer so large catalogues show "Release 47 of 212".
async function spotifyArtistTracks(artistId, onProgress) {
  if (!/^[A-Za-z0-9]{15,30}$/.test(String(artistId || ''))) {
    throw new Error(`Invalid Spotify artist id: "${artistId}". Re-link the artist.`);
  }
  const s = readSettings();
  const market = s.spotifyMarket;

  const albums = [];
  let endpoint = `/artists/${artistId}/albums?include_groups=album,single,compilation&limit=50&market=${market}`;
  let guard = 0;
  while (endpoint && guard++ < 20) {
    const page = await spotifyGet(endpoint);
    albums.push(...(page.items || []));
    endpoint = page.next ? page.next.replace(/^https:\/\/api\.spotify\.com\/v1/, '') : null;
  }
  const seen = new Set();
  const uniq = albums.filter(a => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  const total = uniq.length;
  onProgress({ phase: 'tracks', done: 0, total });

  async function fullTracks(album) {
    const items = [...(album.tracks?.items || [])];
    let next = album.tracks?.next;
    let g = 0;
    while (next && g++ < 20) {
      const page = await spotifyGet(next.replace(/^https:\/\/api\.spotify\.com\/v1/, ''));
      items.push(...(page.items || []));
      next = page.next;
    }
    return items;
  }

  const full = [];
  let batchOk = true;
  for (let i = 0; i < uniq.length; i += 20) {
    const chunk = uniq.slice(i, i + 20);
    let got = null;
    if (batchOk) {
      try {
        const r = await spotifyGet(`/albums?ids=${chunk.map(a => a.id).join(',')}&market=${market}`);
        got = (r.albums || []).filter(Boolean);
      } catch (e) {
        if (e.status === 403 || e.status === 404 || e.status === 400) batchOk = false; else throw e;
      }
    }
    if (!got) {
      got = [];
      for (const a of chunk) {
        got.push(await spotifyGet(`/albums/${a.id}?market=${market}`));
        onProgress({ phase: 'tracks', done: i + got.length, total });
      }
    }
    for (const album of got) full.push({ album, tracks: await fullTracks(album) });
    onProgress({ phase: 'tracks', done: Math.min(i + 20, total), total });
  }

  return full.map(({ album, tracks }) => ({
    spotifyId: album.id,
    title: album.name,
    year: album.release_date ? album.release_date.slice(0, 4) : null,
    releaseDate: album.release_date || null,
    type: mapAlbumType(album.album_type, album.total_tracks),
    cover: album.images?.[0]?.url || null,
    coverMd: album.images?.[1]?.url || album.images?.[0]?.url || null,
    tracks: tracks
      // Keep only tracks the artist is actually on (compilations can mix artists)
      .filter(t => !t.artists || t.artists.some(x => x.id === artistId))
      .map(t => ({
        spotifyId: t.id, title: t.name, num: t.track_number, disc: t.disc_number || 1,
        durationMs: t.duration_ms, uri: t.uri
      }))
  }));
}

// ─── Spotify account login (Authorization Code + PKCE, loopback redirect) ────
// Used only to create/update the festival prep playlist in your own account.
// Add http://127.0.0.1:43117/callback as a Redirect URI in your Spotify app.

const SPOTIFY_REDIRECT_PORT = 43117;
const SPOTIFY_REDIRECT = `http://127.0.0.1:${SPOTIFY_REDIRECT_PORT}/callback`;
const SPOTIFY_SCOPES = 'playlist-modify-private playlist-modify-public user-read-currently-playing user-read-recently-played';
const PLAYBACK_SCOPES = ['user-read-currently-playing', 'user-read-recently-played'];
let userToken = null, userTokenExpiry = 0, loginServer = null;

const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function tokenRequest(params) {
  const s = readSettings();
  const body = new URLSearchParams({ client_id: s.spotifyClientId, ...params }).toString();
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) };
  if (s.spotifyClientSecret) headers.Authorization = 'Basic ' + Buffer.from(`${s.spotifyClientId}:${s.spotifyClientSecret}`).toString('base64');
  return httpsJson('https://accounts.spotify.com/api/token', { method: 'POST', headers }, body);
}

function storeUserTokens(body) {
  userToken = body.access_token;
  userTokenExpiry = Date.now() + ((body.expires_in || 3600) - 60) * 1000;
  const patch = {};
  if (body.refresh_token) patch.spotifyUserRefresh = body.refresh_token;
  if (typeof body.scope === 'string') patch.spotifyUserScope = body.scope;
  if (Object.keys(patch).length) writeSettings({ ...readSettings(), ...patch });
}

async function getUserToken() {
  if (userToken && Date.now() < userTokenExpiry) return userToken;
  const s = readSettings();
  if (!s.spotifyUserRefresh) { const e = new Error('Not logged in to Spotify. Log in from Settings.'); e.code = 'NO_LOGIN'; throw e; }
  const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.spotifyUserRefresh });
  if (!res.ok) {
    if (res.status === 400) writeSettings({ ...readSettings(), spotifyUserRefresh: '' }); // revoked/expired
    const e = new Error(`Spotify login expired — log in again from Settings. (${res.raw})`); e.code = 'NO_LOGIN'; throw e;
  }
  storeUserTokens(res.body);
  return userToken;
}

async function spotifyUser(method, endpoint, body) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const token = await getUserToken();
    const payload = body ? JSON.stringify(body) : null;
    const headers = { Authorization: `Bearer ${token}` };
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(payload); }
    const res = await httpsJson(`https://api.spotify.com/v1${endpoint}`, { method, headers }, payload);
    if (res.status === 401 && attempt === 0) { userToken = null; continue; }
    if (res.status === 429 && attempt < 5) {
      await sleep(Math.min(30, parseInt(res.headers?.['retry-after'], 10) || 2) * 1000 + 250); continue;
    }
    if (!res.ok) {
      const err = new Error(`Spotify ${res.status} on ${method} ${endpoint} — ${res.body ? JSON.stringify(res.body) : res.raw}`);
      err.status = res.status; throw err;
    }
    return res.body;
  }
  throw new Error('Spotify kept rate-limiting — try again in a minute.');
}

function spotifyLogin() {
  const s = readSettings();
  if (!s.spotifyClientId) return Promise.resolve({ ok: false, error: 'Add your Spotify Client ID in Settings first.' });
  if (loginServer) { try { loginServer.close(); } catch {} loginServer = null; }
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return new Promise(resolve => {
    let done = false;
    const finish = (result, res, msg) => {
      if (res) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><meta charset="utf-8"><title>RUNOUT</title><body style="font-family:sans-serif;background:#070B14;color:#EDF1F7;padding:48px"><h2 style="margin:0 0 8px">${msg}</h2><p style="color:#A3B0C6">You can close this tab and go back to RUNOUT.</p></body>`);
      }
      if (done) return; done = true;
      clearTimeout(timer);
      setTimeout(() => { try { loginServer && loginServer.close(); } catch {} loginServer = null; }, 300);
      resolve(result);
    };
    loginServer = http.createServer(async (req, res) => {
      const u = new URL(req.url, SPOTIFY_REDIRECT);
      if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      if (u.searchParams.get('state') !== state) return finish({ ok: false, error: 'Login state mismatch — try again.' }, res, 'Login failed');
      if (u.searchParams.get('error')) return finish({ ok: false, error: `Spotify said: ${u.searchParams.get('error')}` }, res, 'Login cancelled');
      try {
        const tok = await tokenRequest({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: SPOTIFY_REDIRECT, code_verifier: verifier });
        if (!tok.ok) return finish({ ok: false, error: `Token exchange failed: ${tok.raw}` }, res, 'Login failed');
        storeUserTokens(tok.body);
        const me = await spotifyUser('GET', '/me');
        writeSettings({ ...readSettings(), spotifyUserName: me.display_name || me.id, spotifyUserId: me.id });
        finish({ ok: true, name: me.display_name || me.id }, res, 'Logged in to Spotify');
      } catch (e) { finish({ ok: false, error: e.message }, res, 'Login failed'); }
    });
    loginServer.on('error', e => finish({ ok: false, error: e.code === 'EADDRINUSE' ? `Port ${SPOTIFY_REDIRECT_PORT} is busy — close other RUNOUT windows and retry.` : e.message }));
    const timer = setTimeout(() => finish({ ok: false, error: 'Login timed out after 3 minutes.' }), 180000);
    loginServer.listen(SPOTIFY_REDIRECT_PORT, '127.0.0.1', () => {
      const q = new URLSearchParams({ client_id: s.spotifyClientId, response_type: 'code', redirect_uri: SPOTIFY_REDIRECT,
        code_challenge_method: 'S256', code_challenge: challenge, state, scope: SPOTIFY_SCOPES });
      shell.openExternal(`https://accounts.spotify.com/authorize?${q}`);
    });
  });
}

// ─── Lyrics (LRCLIB) ─────────────────────────────────────────────────────────
// Free, open, no key. Results (and misses) are cached in lyrics-cache.json next
// to the library — never inside runout.json. Misses are retried after 7 days.
const Lyr = require('./src/lyr-core.js');
const LYRICS_CACHE = path.join(DATA_DIR, 'lyrics-cache.json');
let lyrCache = null;
function lyrLoad() { if (!lyrCache) { try { lyrCache = JSON.parse(fs.readFileSync(LYRICS_CACHE, 'utf8')); } catch { lyrCache = {}; } } return lyrCache; }
let lyrSaveT = null;
function lyrSave() { clearTimeout(lyrSaveT); lyrSaveT = setTimeout(() => { try { fs.writeFileSync(LYRICS_CACHE, JSON.stringify(lyrCache)); } catch (e) { console.error('lyrics cache', e.message); } }, 500); }
function lrclib(pathAndQuery) {
  return new Promise((resolve, reject) => {
    const req = https.request(`https://lrclib.net${pathAndQuery}`, { headers: { 'User-Agent': `RUNOUT/${app.getVersion()} (personal music app)`, Accept: 'application/json' }, timeout: 8000 }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { let body = null; try { body = JSON.parse(data); } catch {} resolve({ status: res.statusCode, body }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject); req.end();
  });
}
async function lyricsLookup({ title, artist, albumArtist, album, durationMs }) {
  const t = Lyr.cleanTitle(title), dur = durationMs ? Math.round(durationMs / 1000) : null;
  const artists = [...new Set([artist, albumArtist].filter(Boolean))];
  for (const a of artists) {
    const q = new URLSearchParams({ track_name: t, artist_name: a }); if (album) q.set('album_name', album); if (dur) q.set('duration', String(dur));
    const r = await lrclib(`/api/get?${q}`);
    if (r.status === 200 && r.body) { const out = Lyr.toLyrics(r.body); if (out.status !== 'none') return out; }
    else if (r.status >= 500) throw new Error(`LRCLIB ${r.status}`);
  }
  for (const a of artists) {
    const r = await lrclib(`/api/search?${new URLSearchParams({ track_name: t, artist_name: a })}`);
    if (r.status >= 500) throw new Error(`LRCLIB ${r.status}`);
    const hit = Lyr.pickResult(Array.isArray(r.body) ? r.body : [], dur);
    if (hit) return Lyr.toLyrics(hit);
  }
  return { status: 'none' };
}
async function lyricsGet(args) {
  const key = args.spotifyId || `${args.artist}|${args.title}`.toLowerCase();
  const c = lyrLoad(), hit = c[key];
  const fresh = hit && (hit.status !== 'none' || Date.now() - hit.at < 7 * 864e5);
  if (hit && fresh && !args.refresh) return { ...hit, cached: true };
  const out = await lyricsLookup(args);
  c[key] = { ...out, at: Date.now() }; lyrSave();
  return out;
}

// ─── Last.fm (read-only: username + API key, no login, never scrobbles) ─────
// Requests are spaced ≤4/s. Results cached in lastfm-cache.json (6 h) next to
// the library — never in runout.json.
const LASTFM_CACHE = path.join(DATA_DIR, 'lastfm-cache.json');
let lfCache = null, lfSaveT = null, lfLast = 0;
function lfLoad() { if (!lfCache) { try { lfCache = JSON.parse(fs.readFileSync(LASTFM_CACHE, 'utf8')); } catch { lfCache = {}; } } return lfCache; }
function lfSave() { clearTimeout(lfSaveT); lfSaveT = setTimeout(() => { try { fs.writeFileSync(LASTFM_CACHE, JSON.stringify(lfCache)); } catch (e) { console.error('lastfm cache', e.message); } }, 800); }
function lfCreds(over) { const s = readSettings(); return { user: (over?.user ?? s.lastfmUser ?? '').trim(), key: (over?.key ?? s.lastfmKey ?? '').trim() }; }
async function lastfm(method, params, over) {
  const { user, key } = lfCreds(over);
  if (!user || !key) { const e = new Error('Add your Last.fm username and API key in Settings.'); e.code = 'NO_LASTFM'; throw e; }
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lfLast + 260 - Date.now(); if (wait > 0) await sleep(wait); lfLast = Date.now();
    const q = new URLSearchParams({ method, api_key: key, user, format: 'json', ...params });
    const res = await new Promise((resolve, reject) => {
      const req = https.request(`https://ws.audioscrobbler.com/2.0/?${q}`, { headers: { 'User-Agent': `RUNOUT/${app.getVersion()} (personal music app)` }, timeout: 8000 }, r => {
        let d = ''; r.on('data', c => d += c); r.on('end', () => { let b = null; try { b = JSON.parse(d); } catch {} resolve({ status: r.statusCode, body: b }); });
      });
      req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end();
    });
    if (res.status === 429 || res.body?.error === 29) { await sleep(1500 * (attempt + 1)); continue; }
    if (res.body?.error) { const e = new Error(res.body.message || `Last.fm error ${res.body.error}`); e.lfCode = res.body.error; throw e; }
    if (res.status >= 500) { await sleep(1000); continue; }
    return res.body;
  }
  throw new Error("Last.fm didn't answer — try again in a minute.");
}
const lfImg = imgs => { const a = Array.isArray(imgs) ? imgs : []; const u = (a.find(i => i.size === 'large') || a.find(i => i.size === 'extralarge') || a[a.length - 1] || {})['#text'] || ''; return /2a96cbd8b46e442fc41c2b86b821562f/.test(u) ? '' : u; };
const lfName = x => (x && (x['#text'] ?? x.name)) || '';
const lfArr = x => Array.isArray(x) ? x : (x ? [x] : []);
async function lfCached(key, maxAgeMs, fn) {
  const c = lfLoad(), hit = c[key];
  if (hit && Date.now() - hit.at < maxAgeMs) return { ...hit.data, cachedAt: hit.at };
  try { const data = await fn(); c[key] = { at: Date.now(), data }; lfSave(); return { ...data, cachedAt: null }; }
  catch (e) { if (hit) return { ...hit.data, cachedAt: hit.at, stale: true }; throw e; }
}
async function lastfmInfo(over) {
  const b = await lastfm('user.getinfo', {}, over);
  const u = b.user || {};
  return { name: u.name, playcount: +u.playcount || 0, registered: +(u.registered?.unixtime || u.registered?.['#text'] || 0) * 1000, image: lfImg(u.image) };
}
async function lastfmRecent() {
  const b = await lastfm('user.getrecenttracks', { limit: 50 });
  return { items: lfArr(b.recenttracks?.track).map(t => ({ artist: lfName(t.artist), title: t.name, album: lfName(t.album), image: lfImg(t.image), nowPlaying: t['@attr']?.nowplaying === 'true', at: t.date ? +t.date.uts * 1000 : null })) };
}
const TOP = { artists: ['user.gettopartists', 'topartists', 'artist'], albums: ['user.gettopalbums', 'topalbums', 'album'], tracks: ['user.gettoptracks', 'toptracks', 'track'] };
const lfRow = (kind, x) => kind === 'artists' ? { artist: x.name, n: +x.playcount || 0, image: '' }
  : { artist: lfName(x.artist), title: x.name, n: +x.playcount || 0, image: kind === 'albums' ? lfImg(x.image) : '' };
async function lastfmTop(kind, period, page) {
  const [method, root, item] = TOP[kind];
  return lfCached(`top:${kind}:${period}:${page}`, 6 * 3600e3, async () => {
    const b = await lastfm(method, { period, limit: 50, page });
    const r = b[root] || {};
    return { items: lfArr(r[item]).map(x => lfRow(kind, x)), totalPages: +(r['@attr']?.totalPages || 1) };
  });
}
// Full all-time play-count index (1000 per page) for library play counts.
async function lastfmIndex(kind) {
  const [method, root, item] = TOP[kind];
  return lfCached(`index:${kind}`, 6 * 3600e3, async () => {
    let page = 1, pages = 1, items = [];
    do {
      const b = await lastfm(method, { period: 'overall', limit: 1000, page });
      const r = b[root] || {}; pages = Math.min(40, +(r['@attr']?.totalPages || 1));
      items = items.concat(lfArr(r[item]).map(x => { const o = lfRow(kind, x); delete o.image; return o; }).filter(o => o.n > 0));
      page++;
    } while (page <= pages);
    return { items };
  });
}

// Scrobbles in one calendar year (Copenhagen time), counted here from
// user.getRecentTracks (200 per page). Finished years are cached for good;
// the current year keeps its last timestamp and only fetches newer scrobbles.
// 1 January is always CET (UTC+1), so the bounds need no DST handling.
const yearBounds = y => ({ from: Date.UTC(y, 0, 1) - 3600e3, to: Date.UTC(y + 1, 0, 1) - 3600e3 - 1 });
const lfYearBusy = new Map();
function lastfmYear(year, send) {
  year = +year;
  if (!lfYearBusy.has(year)) lfYearBusy.set(year, lastfmYearRun(year, send).finally(() => lfYearBusy.delete(year)));
  return lfYearBusy.get(year);
}
async function lastfmYearRun(year, send) {
  const c = lfLoad(), key = `year:${year}`, hit = c[key]?.data;
  const { from, to } = yearBounds(year), now = Date.now();
  if (from > now) return { year, total: 0, artists: [], albums: [], tracks: [], complete: false, fetchedAt: now };
  if (hit && (hit.complete || now - hit.fetchedAt < 6 * 3600e3)) return { ...hit, cached: true };
  const finished = to < now;
  const maps = { artists: new Map(), albums: new Map(), tracks: new Map() };
  let total = 0, lastTs = 0;
  if (hit && !hit.complete && hit.lastTs) {   // current year: start from what we have
    total = hit.total; lastTs = hit.lastTs;
    hit.artists.forEach(r => maps.artists.set(r.artist, { ...r }));
    hit.albums.forEach(r => maps.albums.set(`${r.artist}␟${r.title}`, { ...r }));
    hit.tracks.forEach(r => maps.tracks.set(`${r.artist}␟${r.title}`, { ...r }));
  }
  const add = (m, k, row) => { const x = m.get(k); if (x) x.n++; else m.set(k, { ...row, n: 1 }); };
  const start = Math.floor((lastTs ? lastTs + 1000 : from) / 1000), end = Math.floor(Math.min(to, now) / 1000);
  let page = 1, pages = 1, newest = lastTs;
  try {
    do {
      const b = await lastfm('user.getrecenttracks', { from: start, to: end, limit: 200, page });
      const r = b.recenttracks || {};
      pages = +(r['@attr']?.totalPages || 1) || 1;
      for (const t of lfArr(r.track)) {
        if (!t.date || t['@attr']?.nowplaying === 'true') continue;
        const ts = +t.date.uts * 1000; if (ts > newest) newest = ts;
        const artist = lfName(t.artist), title = t.name || '', album = lfName(t.album);
        total++;
        add(maps.artists, artist, { artist });
        if (album) add(maps.albums, `${artist}␟${album}`, { artist, title: album });
        add(maps.tracks, `${artist}␟${title}`, { artist, title });
      }
      if (send) send({ year, page, pages });
      page++;
    } while (page <= pages);
  } catch (e) {
    if (hit) return { ...hit, cached: true, stale: true };
    throw e;
  }
  const rows = m => [...m.values()].sort((a, b) => b.n - a.n);
  const data = { year, total, artists: rows(maps.artists), albums: rows(maps.albums), tracks: rows(maps.tracks), lastTs: newest, complete: finished, fetchedAt: Date.now() };
  c[key] = { at: Date.now(), data }; lfSave();
  return data;
}

// ─── Listening Sessions: link → lineup, track search ────────────────────────
async function sessionResolve(input) {
  const m = String(input || '').trim().match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(track|album|playlist)[/:]([A-Za-z0-9]{22})/);
  if (!m) throw new Error('Not a Spotify track, album or playlist link');
  const s = readSettings(), [, kind, id] = m;
  if (kind === 'track') return { kind, title: null, tracks: [npTrack(await spotifyGet(`/tracks/${id}?market=${s.spotifyMarket}`))], skipped: 0 };
  if (kind === 'album') {
    const al = await spotifyGet(`/albums/${id}?market=${s.spotifyMarket}`);
    const albumObj = { id: al.id, name: al.name, album_type: al.album_type, images: al.images, artists: al.artists };
    let items = al.tracks.items || [], next = al.tracks.next, guard = 0;
    while (next && guard++ < 5) { const pg = await spotifyGet(next.replace(/^https:\/\/api\.spotify\.com\/v1/, '')); items = items.concat(pg.items || []); next = pg.next; }
    return { kind, title: `${al.name} — ${(al.artists || []).map(a => a.name).join(', ')}`, tracks: items.map(t => npTrack({ ...t, album: albumObj })), skipped: 0 };
  }
  // playlist: needs your Spotify login; only the first 100 tracks
  let body;
  try { body = await spotifyUser('GET', `/playlists/${id}/items?limit=100&market=${s.spotifyMarket}`); }
  catch (e) { if (e.status !== 404) throw e; body = await spotifyUser('GET', `/playlists/${id}/tracks?limit=100&market=${s.spotifyMarket}`); }
  let meta = null; try { meta = await spotifyUser('GET', `/playlists/${id}?fields=name,tracks.total`); } catch {}
  const raw = (body.items || []).map(x => x.item || x.track).filter(Boolean);
  const tracks = raw.filter(t => t.type !== 'episode' && !t.is_local && t.id).map(npTrack);
  const total = meta?.tracks?.total ?? body.total ?? raw.length;
  return { kind, title: meta?.name || null, tracks, skipped: Math.max(0, total - tracks.length) };
}
async function sessionSearchTracks(q) {
  const s = readSettings();
  const data = await spotifyGet(`/search?q=${encodeURIComponent(q)}&type=track&limit=10&market=${s.spotifyMarket}`);
  return (data.tracks?.items || []).map(npTrack);
}

// ─── Now Playing (read-only) ────────────────────────────────────────────────
function playbackScopesOk(st) {
  const have = new Set(String(st.spotifyUserScope || '').split(/\s+/));
  return PLAYBACK_SCOPES.every(x => have.has(x));
}
function npTrack(it) {
  if (!it) return null;
  if (it.type === 'episode') return { type: 'episode', title: it.name, artists: [{ id: null, name: it.show?.name || 'Podcast' }], album: { id: null, name: it.show?.name || '', image: (it.images || it.show?.images || [])[0]?.url || '' } };
  const imgs = it.album?.images || [];
  const img = (imgs.find(i => i.width && i.width <= 320) || imgs[0] || {}).url || '';
  const big = (imgs[0] || {}).url || img;
  return {
    type: 'track', isLocal: !!it.is_local, spotifyId: it.is_local ? null : it.id, title: it.name, durationMs: it.duration_ms,
    artists: (it.artists || []).map(a => ({ id: a.id, name: a.name })),
    albumArtists: (it.album?.artists || []).map(a => ({ id: a.id, name: a.name })),
    album: { id: it.album?.id || null, name: it.album?.name || '', type: it.album?.album_type || null, tracks: it.album?.total_tracks || null, image: img, imageLarge: big },
    uri: it.uri || null, url: it.external_urls?.spotify || null
  };
}
function npError(e) {
  if (e.code === 'NO_LOGIN') return { ok: false, needsLogin: true, error: e.message };
  if (e.status === 401 || e.status === 403) return { ok: false, needsScope: true, error: 'RUNOUT needs permission to see what you play. Log in to Spotify again from Settings.' };
  return { ok: false, error: e.message };
}
async function spotifyNowPlaying() {
  const b = await spotifyUser('GET', '/me/player/currently-playing?additional_types=episode');
  if (!b || !b.item) return { playing: false, track: null, kind: b?.currently_playing_type || null };
  return { playing: !!b.is_playing, kind: b.currently_playing_type, track: npTrack(b.item), progressMs: b.progress_ms ?? null };
}
async function spotifyRecentlyPlayed() {
  const b = await spotifyUser('GET', '/me/player/recently-played?limit=50');
  return (b?.items || []).map(x => ({ playedAt: x.played_at, track: npTrack(x.track) })).filter(x => x.track);
}

// Create (or reuse) a private playlist and replace its contents with `uris`.
// Uses the Feb 2026 endpoints (/me/playlists, /playlists/{id}/items), falling
// back to the older /users/{id}/playlists and /tracks paths if those 404.
async function syncPlaylist({ playlistId, name, description, uris }) {
  let id = playlistId || null;
  if (id) {
    try { await spotifyUser('GET', `/playlists/${id}?fields=id`); }
    catch (e) { if (e.status === 404 || e.status === 403) id = null; else throw e; }
  }
  let created = false;
  if (!id) {
    const body = { name, description: description || '', public: false };
    let pl;
    try { pl = await spotifyUser('POST', '/me/playlists', body); }
    catch (e) {
      if (e.status !== 404) throw e;
      const me = await spotifyUser('GET', '/me');
      pl = await spotifyUser('POST', `/users/${encodeURIComponent(me.id)}/playlists`, body);
    }
    id = pl.id; created = true;
  } else {
    try { await spotifyUser('PUT', `/playlists/${id}`, { name, description: description || '' }); } catch {}
  }
  const chunks = []; for (let i = 0; i < uris.length; i += 100) chunks.push(uris.slice(i, i + 100));
  if (!chunks.length) chunks.push([]);
  const put = async (path, list) => {
    try { return await spotifyUser('PUT', `/playlists/${id}/${path}`, { uris: list }); }
    catch (e) { if (e.status === 404 && path === 'items') return put('tracks', list); throw e; }
  };
  const post = async (path, list) => {
    try { return await spotifyUser('POST', `/playlists/${id}/${path}`, { uris: list }); }
    catch (e) { if (e.status === 404 && path === 'items') return post('tracks', list); throw e; }
  };
  await put('items', chunks[0]);
  for (const c of chunks.slice(1)) await post('items', c);
  return { playlistId: id, url: `https://open.spotify.com/playlist/${id}`, created, count: uris.length };
}

// An artist's newest own albums and singles (no "appears on"), for the
// release tracker. One request covers every tracked release by that artist.
async function spotifyArtistLatest(artistId) {
  if (!/^[A-Za-z0-9]{15,30}$/.test(String(artistId || ''))) throw new Error('Invalid Spotify artist id');
  const s = readSettings();
  const data = await spotifyGet(`/artists/${artistId}/albums?include_groups=album,single&limit=10&market=${s.spotifyMarket}`);
  return (data.items || []).map(a => ({
    spotifyId: a.id, title: a.name, artist: (a.artists || []).map(x => x.name).join(', '),
    type: mapAlbumType(a.album_type, a.total_tracks), releaseDate: a.release_date || null,
    cover: a.images?.[0]?.url || null, coverMd: a.images?.[1]?.url || a.images?.[0]?.url || null,
    totalTracks: a.total_tracks, spotifyUri: a.uri, spotifyUrl: a.external_urls?.spotify || null
  })).sort((x, y) => String(y.releaseDate || '').localeCompare(String(x.releaseDate || '')));
}

// Tracks from an artist's newest album or single, for artists you haven't rated.
async function spotifyNewestTracks(artistId, n) {
  if (!/^[A-Za-z0-9]{15,30}$/.test(String(artistId || ''))) throw new Error('Invalid Spotify artist id');
  const s = readSettings();
  const data = await spotifyGet(`/artists/${artistId}/albums?include_groups=album,single&limit=10&market=${s.spotifyMarket}`);
  const albums = (data.items || []).sort((a, b) => String(b.release_date || '').localeCompare(String(a.release_date || '')));
  const out = [];
  for (const al of albums.slice(0, 3)) {
    const full = await spotifyGet(`/albums/${al.id}?market=${s.spotifyMarket}`);
    for (const t of (full.tracks?.items || [])) {
      if (t.artists && !t.artists.some(x => x.id === artistId)) continue;
      if (out.some(o => o.uri === t.uri)) continue;
      out.push({ uri: t.uri, title: t.name, album: al.name });
      if (out.length >= n) return out;
    }
  }
  return out;
}

// ─── IPC handlers ───────────────────────────────────────────────────────────

function registerIpc() {
  ipcMain.handle('db:read', () => readDb());
  ipcMain.handle('db:write', (e, data) => {
    if (libState.restoring) return { ok: true };   // restart pending: don't overwrite the restored file
    if (libState.locked) return { ok: false, error: 'Your library file could not be read, so saving is paused to protect it. See Settings → Backups.' };
    const n = Array.isArray(data?.albums) ? data.albums.length : 0;
    if (knownReleases != null && knownReleases > 10 && n === 0) return { ok: false, error: 'Blocked a save that would have emptied your library.' };
    knownReleases = n;
    queueWrite(data); return { ok: true };
  });
  ipcMain.handle('backup:status', () => ({ ...libState, dir: BK.dir }));
  ipcMain.handle('backup:list', () => { try { return BK.list(); } catch (e) { return []; } });
  ipcMain.handle('backup:now', () => { flushWrite(); const f = BK.daily(DB_PATH, { overwrite: true }); return { ok: !!f }; });
  ipcMain.handle('backup:openFolder', () => { if (!fs.existsSync(BK.dir)) fs.mkdirSync(BK.dir, { recursive: true }); return shell.openPath(BK.dir); });
  ipcMain.handle('backup:restore', (e, file) => {
    try {
      const src = BK.pathOf(file);
      if (!readValid(src)) return { ok: false, error: 'That backup is damaged.' };
      flushWrite();
      libState.restoring = true;
      if (_timer) { clearTimeout(_timer); _timer = null; } _pending = null;
      BK.preRestore(DB_PATH);
      fs.copyFileSync(src, DB_PATH);
      libState.locked = false;
      setTimeout(() => restartApp({ skipBackup: true }), 300);
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('db:flush', () => { flushWrite(); return { ok: true }; });

  // Login keys are owned by the main process: never sent to, or overwritten by, the page.
  const USER_KEYS = ['spotifyUserRefresh', 'spotifyUserName', 'spotifyUserId', 'spotifyUserScope'];
  ipcMain.handle('settings:read', () => {
    const st = readSettings();
    const out = { ...st, spotifyLoggedIn: !!st.spotifyUserRefresh, spotifyPlaybackOk: !!st.spotifyUserRefresh && playbackScopesOk(st) };
    delete out.spotifyUserRefresh;
    return out;
  });
  ipcMain.handle('settings:write', (e, data) => {
    const cur = readSettings(), next = { ...data };
    delete next.spotifyLoggedIn;
    USER_KEYS.forEach(k => { next[k] = cur[k]; });
    writeSettings(next);
    if ((cur.quickRate !== false) !== (next.quickRate !== false)) setTimeout(applyQuickRateHotkey, 0);
    if (JSON.stringify(cur.discord || null) !== JSON.stringify(next.discord || null)) setTimeout(presRefresh, 0);
    return { ok: true };
  });

  ipcMain.handle('spotify:health', async () => {
    try { await getSpotifyToken(); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('spotify:searchAlbum', async (e, q) => {
    try { return { ok: true, data: await spotifySearchAlbum(q) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:getAlbum', async (e, id) => {
    try { return { ok: true, data: await spotifyGetAlbum(id) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:searchArtist', async (e, q) => {
    try { return { ok: true, data: await spotifySearchArtist(q) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:resolveLink', async (e, input) => {
    try { return { ok: true, data: await spotifyResolveLink(input) }; } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:getArtist', async (e, id) => {
    try { return { ok: true, data: await spotifyGetArtist(id) }; } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:artistTracks', async (e, artistId) => {
    const send = p => { try { e.sender.send('pool:progress', p); } catch {} };
    try { return { ok: true, data: await spotifyArtistTracks(artistId, send) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:artistAlbums', async (e, artistId) => {
    try { return { ok: true, data: await spotifyArtistAlbums(artistId) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('spotify:login', () => spotifyLogin());
  ipcMain.handle('spotify:logout', () => {
    userToken = null; userTokenExpiry = 0;
    writeSettings({ ...readSettings(), spotifyUserRefresh: '', spotifyUserName: '', spotifyUserId: '', spotifyUserScope: '' });
    return { ok: true };
  });
  ipcMain.handle('spotify:syncPlaylist', async (e, args) => {
    try { return { ok: true, data: await syncPlaylist(args) }; }
    catch (err) { return { ok: false, error: err.message, code: err.code || null }; }
  });
  ipcMain.handle('spotify:artistLatest', async (e, artistId) => {
    try { return { ok: true, data: await spotifyArtistLatest(artistId) }; }
    catch (err) { return { ok: false, error: err.message, status: err.status || null }; }
  });
  ipcMain.handle('lyrics:get', async (e, args) => {
    try { return { ok: true, data: await lyricsGet(args || {}) }; }
    catch (err) { return { ok: false, error: /timeout|ECONN|ENOTFOUND|EAI_AGAIN|LRCLIB 5/.test(err.message) ? "LRCLIB didn't answer — try Refresh" : err.message }; }
  });
  const lfWrap = fn => async (e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (err) { return { ok: false, error: err.message, code: err.code || null }; } };
  ipcMain.handle('lastfm:test', lfWrap(over => lastfmInfo(over)));
  ipcMain.handle('lastfm:info', lfWrap(() => lfCached('info', 3600e3, lastfmInfo)));
  ipcMain.handle('lastfm:recent', lfWrap(() => lastfmRecent()));
  ipcMain.handle('lastfm:top', lfWrap(({ kind, period, page }) => lastfmTop(kind, period || 'overall', page || 1)));
  ipcMain.handle('lastfm:index', lfWrap(kind => lastfmIndex(kind)));
  ipcMain.handle('lastfm:year', (e, year) => lfWrap(() => lastfmYear(year, p => { try { e.sender.send('lastfm:yearProgress', p); } catch {} }))(e));
  ipcMain.handle('session:resolve', async (e, input) => {
    try { return { ok: true, data: await sessionResolve(input) }; } catch (err) { return { ok: false, error: err.code === 'NO_LOGIN' ? 'Log in to Spotify (Settings) to add playlists.' : err.message }; }
  });
  ipcMain.handle('session:searchTracks', async (e, q) => {
    try { return { ok: true, data: await sessionSearchTracks(q) }; } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('spotify:nowPlaying', async () => {
    try { return { ok: true, data: await spotifyNowPlaying() }; } catch (err) { return npError(err); }
  });
  ipcMain.handle('spotify:recentlyPlayed', async () => {
    try { return { ok: true, data: await spotifyRecentlyPlayed() }; } catch (err) { return npError(err); }
  });
  ipcMain.handle('spotify:newestTracks', async (e, { artistId, n }) => {
    try { return { ok: true, data: await spotifyNewestTracks(artistId, n || 5) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('file:saveText', async (e, { text, suggestedName, filterName, ext }) => {
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save file', defaultPath: suggestedName || 'runout.txt',
      filters: [{ name: filterName || 'File', extensions: [ext || 'txt'] }]
    });
    if (canceled || !filePath) return { ok: false };
    try { fs.writeFileSync(filePath, text, 'utf8'); return { ok: true, filePath }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('clipboard:writeText', (e, text) => { clipboard.writeText(String(text || '')); return { ok: true }; });

  ipcMain.handle('shell:openExternal', (e, url) => shell.openExternal(url));
  // YouTube title + thumbnail for a link, via oEmbed (no API key needed)
  ipcMain.handle('yt:info', async (e, url) => {
    try {
      const u = new URL(String(url || '').trim());
      if (!/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)$/i.test(u.hostname)) return { ok: false, error: 'Not a YouTube link' };
      const r = await httpsJson('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u.href), { method: 'GET' });
      if (!r.ok || !r.body) return { ok: false, error: 'YouTube didn\'t recognise that video' };
      return { ok: true, data: { title: r.body.title || '', author: r.body.author_name || '', thumb: r.body.thumbnail_url || '' } };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('data:exportTo', async (e, jsonString) => {
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export RUNOUT library',
      defaultPath: `runout-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, jsonString);
    return { ok: true, filePath };
  });

  ipcMain.handle('data:importFrom', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import RUNOUT library',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths.length) return { ok: false };
    try {
      const content = fs.readFileSync(filePaths[0], 'utf8');
      const parsed = JSON.parse(content);
      return { ok: true, data: parsed };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('data:openFolder', () => shell.openPath(DATA_DIR));

  // ─── Share card support ───────────────────────────────────────────────────
  // Cover art comes from Spotify's CDN. Fetching it here (rather than via an
  // <img> tag in the renderer) sidesteps canvas CORS-tainting entirely, since
  // the browser never touches the remote origin directly — we hand it a data URL.
  ipcMain.handle('image:fetchAsDataUrl', (e, url) => {
    // Follows up to 4 redirects (Wikimedia Commons' Special:FilePath redirects
    // to the actual image) and sends a User-Agent, which Wikimedia requires.
    // Local member photos (file: URLs inside the member-images folder) too
    if (/^file:/.test(url || '')) {
      try {
        const p = require('url').fileURLToPath(String(url).split('?')[0]);
        if (!path.resolve(p).startsWith(path.resolve(path.join(DATA_DIR, 'member-images')))) return { ok: false, error: 'Not allowed' };
        return { ok: true, dataUrl: `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}` };
      } catch (err) { return { ok: false, error: err.message }; }
    }
    const get = (u, hops) => new Promise((resolve) => {
      if (!u || !/^https:\/\//.test(u)) { resolve({ ok: false, error: 'No image URL' }); return; }
      https.get(u, { headers: { 'User-Agent': `RUNOUT/${app.getVersion()} (personal music app)` } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 4) {
          res.resume(); resolve(get(new URL(res.headers.location, u).toString(), hops + 1)); return;
        }
        if (res.statusCode !== 200) { res.resume(); resolve({ ok: false, error: `HTTP ${res.statusCode}` }); return; }
        const type = res.headers['content-type'] || 'image/jpeg';
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ ok: true, dataUrl: `data:${type};base64,${Buffer.concat(chunks).toString('base64')}` }));
      }).on('error', (err) => resolve({ ok: false, error: err.message }));
    });
    return get(url, 0);
  });

  ipcMain.handle('clipboard:writeImage', (e, dataUrl) => {
    try {
      // Re-require here rather than relying on the top-of-file import — avoids
      // any chance of a stale/partial reference, and costs nothing since
      // Electron caches the module.
      const electron = require('electron');
      const cb = electron.clipboard;
      const ni = electron.nativeImage;

      const img = ni.createFromDataURL(dataUrl);
      if (!img || typeof img.isEmpty !== 'function' || img.isEmpty()) {
        return { ok: false, error: 'Could not decode the generated image.' };
      }

      if (typeof cb.writeImage === 'function') {
        cb.writeImage(img);
      } else if (typeof cb.write === 'function') {
        cb.write({ image: img });
      } else {
        return { ok: false, error: 'Clipboard image support is unavailable in this build.' };
      }
      return { ok: true };
    } catch (err) {
      console.error('[clipboard]', err.message);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('image:saveTo', async (e, { dataUrl, suggestedName }) => {
    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save share image',
      defaultPath: suggestedName || 'runout-share.png',
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    });
    if (canceled || !filePath) return { ok: false };
    try {
      const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
      return { ok: true, filePath };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

// ─── Window ───────────────────────────────────────────────────────────────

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
  } catch (e) { console.error('Tray unavailable:', e.message); tray = null; }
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
  win.on('closed', () => { if (mainWin === win) mainWin = null; destroyQuickRate(); });
  win.on('app-command', (e, cmd) => {
    if (cmd === 'browser-backward' || cmd === 'browser-forward') { e.preventDefault(); try { win.webContents.send('app:nav', cmd === 'browser-backward' ? -1 : 1); } catch {} }
  });
}

// ─── Quick rate: Ctrl+Alt+R from anywhere ────────────────────────────────────
// A small always-on-top panel. Scores go through the main window, so the page
// keeps the only in-memory copy of the library (no competing writes).
const QR_ACCEL = 'CommandOrControl+Alt+R';
const qrStatus = { on: true, registered: false, error: null };
let qrWin = null, qrReady = null, qrSeq = 0;
const _rendererWaits = new Map();
ipcMain.on('renderer:reply', (e, { id, data }) => { const w = _rendererWaits.get(id); if (w) { _rendererWaits.delete(id); w(data); } });
function askRenderer(channel, payload, ms = 8000) {
  return new Promise(resolve => {
    if (!mainWin || mainWin.isDestroyed()) return resolve(null);
    const id = ++qrSeq;
    const t = setTimeout(() => { _rendererWaits.delete(id); resolve(null); }, ms);
    _rendererWaits.set(id, d => { clearTimeout(t); resolve(d); });
    try { mainWin.webContents.send(channel, { id, ...payload }); } catch { clearTimeout(t); _rendererWaits.delete(id); resolve(null); }
  });
}
function qrEnsureWin() {
  if (qrWin && !qrWin.isDestroyed()) return qrWin;
  qrWin = new BrowserWindow({
    width: 400, height: 132, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: readSettings().theme === 'light' ? '#F4F3EF' : '#1A1C1E',
    webPreferences: { preload: path.join(__dirname, 'quickrate-preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  qrWin.setAlwaysOnTop(true, 'screen-saver');
  qrReady = new Promise(r => qrWin.webContents.once('did-finish-load', r));
  qrWin.loadFile(path.join(__dirname, 'src', 'quickrate.html'));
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
  try { np = await spotifyNowPlaying(); }
  catch (err) {
    const e = npError(err);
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
ipcMain.handle('qr:save', async (e, { trackId, score }) => {
  const r = await askRenderer('qr:apply', { trackId, score });
  return r || { ok: false, error: 'RUNOUT didn\'t answer. Try again.' };
});
ipcMain.handle('qr:openRunout', () => { if (qrWin && !qrWin.isDestroyed()) qrWin.hide(); showWindow(); try { mainWin.webContents.send('qr:openNowPlaying'); } catch {} return { ok: true }; });
ipcMain.handle('qr:close', () => { if (qrWin && !qrWin.isDestroyed()) qrWin.hide(); return { ok: true }; });
ipcMain.handle('qr:status', () => qrStatus);

// ─── K-pop members from Wikidata ──────────────────────────────────────────────
// Results cached 7 days per group. Members without a Wikidata photo get their
// own Spotify artist photo when Wikidata knows their Spotify ID.
const WD_CACHE = path.join(DATA_DIR, 'wikidata-cache.json');
const MEMBER_IMG_DIR = path.join(DATA_DIR, 'member-images');
let _wdCache = null;
function wdCache() { if (!_wdCache) { try { _wdCache = JSON.parse(fs.readFileSync(WD_CACHE, 'utf8')); } catch { _wdCache = {}; } } return _wdCache; }
async function membersLookup({ spotifyId, name, fresh }) {
  const key = spotifyId ? `sp:${spotifyId}` : `name:${String(name || '').toLowerCase()}`;
  const c = wdCache(), hit = c[key];
  if (!fresh && hit && Date.now() - hit.at < 7 * 864e5) return { ...hit.data, cached: true };
  const data = await Wikidata.lookupMembers({ spotifyId, name });
  const st = readSettings();
  if (st.spotifyClientId && st.spotifyClientSecret) {
    for (const m of data.members) {
      if (m.image || !m.spotifyId) continue;
      try { const a = await spotifyGetArtist(m.spotifyId); if (a.imageMd || a.image) { m.image = a.imageMd || a.image; m.imageFrom = 'spotify'; } } catch {}
    }
  }
  c[key] = { at: Date.now(), data };
  try { fs.writeFileSync(WD_CACHE, JSON.stringify(c)); } catch {}
  return data;
}
ipcMain.handle('members:lookup', async (e, q) => {
  try { return { ok: true, data: await membersLookup(q || {}) }; } catch (err) { return { ok: false, error: err.message }; }
});
// A member photo you picked: the window sends a 400 px square JPEG; it's kept
// in <data>/member-images so backups of the data folder include it.
ipcMain.handle('members:saveImage', (e, { memberId, dataUrl }) => {
  try {
    const m = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/.exec(dataUrl || '');
    if (!m || !/^[\w-]+$/.test(memberId || '')) return { ok: false, error: 'Not an image' };
    fs.mkdirSync(MEMBER_IMG_DIR, { recursive: true });
    const file = `${memberId}.jpg`;
    fs.writeFileSync(path.join(MEMBER_IMG_DIR, file), Buffer.from(m[1], 'base64'));
    return { ok: true, file, url: pathToFileURL(path.join(MEMBER_IMG_DIR, file)).href + `?v=${Date.now()}` };
  } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('members:imageDir', () => pathToFileURL(MEMBER_IMG_DIR).href);

// ─── Discord Rich Presence ────────────────────────────────────────────────────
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
        if (st.spotifyUserRefresh && playbackScopesOk(st)) { try { np = await spotifyNowPlaying(); _pres.np = np; _pres.npAt = Date.now(); } catch { np = null; } }
      }
    }
    const r = await askRenderer('presence:build', { np, now: Date.now() }, 5000);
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
ipcMain.handle('presence:status', () => {
  const o = presOpts(), c = _pres.client;
  return { level: o.level, connected: !!c?.ready, user: c?.user ? (c.user.global_name || c.user.username) : null, lastError: c?.ready ? (c.lastError || null) : (_pres.lastError || null), activity: _pres.sentAct ?? null };
});
ipcMain.on('presence:np', (e, np) => { _pres.np = np; _pres.npAt = Date.now(); });
ipcMain.on('presence:poke', () => { if (presOpts().level !== 'off') presUpdate().catch(() => {}); });
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch {} });

// One RUNOUT at a time: opening it again brings the hidden window back.
if (!app.requestSingleInstanceLock()) { app.quit(); }
else app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  ensureDataDir();
  runStartupMigration();
  registerIpc();
  ipcMain.handle('app:quit', () => { quitApp(); return { ok: true }; });
  ipcMain.handle('app:restart', () => { restartApp(); return { ok: true }; });
  ipcMain.handle('app:getStartup', () => getStartup());
  ipcMain.handle('app:setStartup', (_e, on) => setStartup(on));
  ipcMain.handle('win:setOverlay', (e, theme) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    try { if (w) w.setTitleBarOverlay(overlayFor(theme)); } catch {}
    return { ok: true };
  });
  createTray();
  createWindow();
  applyQuickRateHotkey();
  setTimeout(presRefresh, 4000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  flushWrite();
  finalBackup();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => { isQuitting = true; flushWrite(); finalBackup(); presStop(); });
