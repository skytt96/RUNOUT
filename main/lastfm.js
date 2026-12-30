/* RUNOUT — Last.fm (main process). Read-only: username + API key, no login,
   never scrobbles. Requests are spaced to at most 4 per second. Results are
   cached in lastfm-cache.json next to the library, never in runout.json. */
const { dataFile, readSettings } = require('./store.js');
const { sleep, userAgent, httpsJson, jsonCache } = require('./util.js');

const cache = jsonCache(dataFile('lastfm-cache.json'), 800);
const lfLoad = cache.get, lfSave = cache.save;
let lfLast = 0;
function lfCreds(over) { const s = readSettings(); return { user: (over?.user ?? s.lastfmUser ?? '').trim(), key: (over?.key ?? s.lastfmKey ?? '').trim() }; }
async function lastfm(method, params, over) {
  const { user, key } = lfCreds(over);
  if (!user || !key) { const e = new Error('Add your Last.fm username and API key in Settings.'); e.code = 'NO_LASTFM'; throw e; }
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lfLast + 260 - Date.now(); if (wait > 0) await sleep(wait); lfLast = Date.now();
    const q = new URLSearchParams({ method, api_key: key, user, format: 'json', ...params });
    const res = await httpsJson(`https://ws.audioscrobbler.com/2.0/?${q}`, { headers: { 'User-Agent': userAgent() }, timeout: 8000 });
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

module.exports = { info: lastfmInfo, cached: lfCached, recent: lastfmRecent, top: lastfmTop, index: lastfmIndex, year: lastfmYear };
