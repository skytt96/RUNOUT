/* RUNOUT — the library and settings on disk (main process).
   Data lives in Documents\RUNOUT so it survives app reinstalls and updates. */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { makeBackups, readValid } = require('./backup-core.js');
const RecapCore = require('../src/recap-core.js');

const DATA_DIR = path.join(app.getPath('documents'), 'RUNOUT');
const dataFile = name => path.join(DATA_DIR, name);
const DB_PATH = dataFile('runout.json');
const BACKUP_PATH = dataFile('runout.backup.json');
const SETTINGS_PATH = dataFile('settings.json');
const LEGACY_DB_PATH = dataFile('mychart.json');

// ─── Library safety: rolling backups, corrupt-file recovery, write guard ─────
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
  kpop: null,         // K-pop features; null = decided on the next start (on if the library has K-pop in it)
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

// ─── Schema ─────────────────────────────────────────────────────────────────

// v3 adds duelPools (Song Duels). v4 adds the festival planner lists.
// v5 adds the release tracker. v6 turns awards into Year Recap picks
// ({ year, picks, finalizedAt }; old { aoty, soty } converted in normalize).
// v7 adds comebacks and their part weights (null = default). v8 adds gigs.
const SCHEMA_VERSION = 8;
const EMPTY_DB = { schemaVersion: SCHEMA_VERSION, artists: [], albums: [], tracks: [], awards: [], artistNotes: {}, duelPools: [],
  festivals: [], festivalActs: [], festivalSlots: [], festivalBlocks: [], setReviews: [],
  trackedReleases: [], watchedArtists: [], spottedReleases: [], comebacks: [], comebackWeights: null, gigs: [] };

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
  for (const [k, v] of Object.entries(EMPTY_DB)) if (db[k] == null) db[k] = Array.isArray(v) ? [] : (v && typeof v === 'object' ? {} : v);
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
      // One-time copy of the library as it was before this version's schema
      const prev = dataFile(`runout.pre-v${SCHEMA_VERSION}.json`);
      if ((raw.schemaVersion || 0) < SCHEMA_VERSION && !fs.existsSync(prev)) fs.copyFileSync(DB_PATH, prev);
      const { db, migrated } = migrate(raw);
      if (migrated) {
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

// A save from the window. Refuses anything that could wipe the library.
let restoring = false;
function saveFromWindow(data) {
  if (restoring) return { ok: true };   // restart pending: don't overwrite the restored file
  if (libState.locked) return { ok: false, error: 'Your library file could not be read, so saving is paused to protect it. See Settings → Backups.' };
  const n = Array.isArray(data?.albums) ? data.albums.length : 0;
  if (knownReleases != null && knownReleases > 10 && n === 0) return { ok: false, error: 'Blocked a save that would have emptied your library.' };
  knownReleases = n;
  queueWrite(data); return { ok: true };
}

// Put a backup in place of the library. The app has to restart afterwards.
function restoreBackup(file) {
  const src = BK.pathOf(file);
  if (!readValid(src)) return { ok: false, error: 'That backup is damaged.' };
  flushWrite();
  restoring = true;
  BK.preRestore(DB_PATH);
  fs.copyFileSync(src, DB_PATH);
  libState.locked = false;
  return { ok: true };
}
function backupNow() { flushWrite(); return { ok: !!BK.daily(DB_PATH, { overwrite: true }) }; }

module.exports = { DATA_DIR, dataFile, BK, libState, ensureDataDir, readSettings, writeSettings, readDb, saveFromWindow, flushWrite, finalBackup, runStartupMigration, restoreBackup, backupNow, SCHEMA_VERSION };
