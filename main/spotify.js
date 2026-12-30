/* RUNOUT — Spotify (main process): catalogue lookups with your app's key, and
   account login for Now Playing and playlists. */
const { shell } = require('electron');
const http = require('http');
const crypto = require('crypto');
const { readSettings, writeSettings } = require('./store.js');
const { sleep, httpsJson } = require('./util.js');

// ─── Spotify (Client Credentials flow, called directly from main process) ─────

let spotifyToken = null, tokenExpiry = 0, tokenFor = '';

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
  tokenFor = creds;
  return spotifyToken;
}

// Client ID + secret, or just a Client ID with an account logged in.
async function getSpotifyToken() {
  const s = readSettings();   // a changed key needs a new token
  if (s.spotifyClientId && !s.spotifyClientSecret && s.spotifyUserRefresh) return getUserToken();
  const same = tokenFor === Buffer.from(`${s.spotifyClientId}:${s.spotifyClientSecret}`).toString('base64');
  if (spotifyToken && same && Date.now() < tokenExpiry) return spotifyToken;
  return fetchNewToken();
}

// Handles an expired token (401, refresh once) and rate limiting (429, waits
// for Spotify's Retry-After, up to 4 times) before surfacing an error.
async function spotifyGet(endpoint) {
  let token = await getSpotifyToken();
  let refreshed = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await httpsJson(`https://api.spotify.com/v1${endpoint}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 && !refreshed) {
      spotifyToken = null; userToken = null; token = await getSpotifyToken(); refreshed = true; continue;
    }
    if (res.status === 429 && attempt < 5) {
      await sleep(retryAfter(res)); continue;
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

const retryAfter = res => Math.min(30, parseInt(res.headers?.['retry-after'], 10) || 2) * 1000 + 250;
function needArtistId(id) {
  if (!/^[A-Za-z0-9]{15,30}$/.test(String(id || ''))) throw new Error(`Invalid Spotify artist id: "${id}". Re-link the artist.`);
}
const nextPage = page => page.next ? page.next.replace(/^https:\/\/api\.spotify\.com\/v1/, '') : null;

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
  let next = nextPage(album.tracks);   // the album itself carries the first 50 tracks
  for (let i = 0; next && i < 10; i++) { const pg = await spotifyGet(next); album.tracks.items.push(...(pg.items || [])); next = nextPage(pg); }
  return {
    spotifyId: album.id, title: album.name, artist: album.artists.map(x => x.name).join(', '),
    year: album.release_date ? album.release_date.slice(0, 4) : null, releaseDate: album.release_date || null,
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
  needArtistId(artistId);
  const s = readSettings();

  async function fetchGroup(groups) {
    const items = [];
    let endpoint = `/artists/${artistId}/albums?include_groups=${groups}&limit=50&market=${s.spotifyMarket}`;
    let guard = 0;
    while (endpoint && guard++ < 12) {
      const page = await spotifyGet(endpoint);
      items.push(...(page.items || []));
      endpoint = nextPage(page);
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
  needArtistId(artistId);
  const s = readSettings();
  const market = s.spotifyMarket;

  const albums = [];
  let endpoint = `/artists/${artistId}/albums?include_groups=album,single,compilation&limit=50&market=${market}`;
  let guard = 0;
  while (endpoint && guard++ < 20) {
    const page = await spotifyGet(endpoint);
    albums.push(...(page.items || []));
    endpoint = nextPage(page);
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
      await sleep(retryAfter(res)); continue;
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
  needArtistId(artistId);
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
  needArtistId(artistId);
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

function logout() {
  userToken = null; userTokenExpiry = 0;
  writeSettings({ ...readSettings(), spotifyUserRefresh: '', spotifyUserName: '', spotifyUserId: '', spotifyUserScope: '' });
}
const hasKey = () => { const s = readSettings(); return !!(s.spotifyClientId && (s.spotifyClientSecret || s.spotifyUserRefresh)); };

module.exports = {
  hasKey, health: getSpotifyToken,
  searchAlbum: spotifySearchAlbum, getAlbum: spotifyGetAlbum, searchArtist: spotifySearchArtist, getArtist: spotifyGetArtist,
  artistAlbums: spotifyArtistAlbums, artistTracks: spotifyArtistTracks, artistLatest: spotifyArtistLatest, newestTracks: spotifyNewestTracks,
  resolveLink: spotifyResolveLink, sessionResolve, searchTracks: sessionSearchTracks,
  login: spotifyLogin, logout, syncPlaylist, playbackScopesOk, nowPlaying: spotifyNowPlaying, recentlyPlayed: spotifyRecentlyPlayed, npError
};
