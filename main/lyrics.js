/* RUNOUT — lyrics from LRCLIB (main process). Free, open, no key. Results (and
   misses) are cached in lyrics-cache.json next to the library, never inside
   runout.json. Misses are retried after 7 days. */
const Lyr = require('../src/lyr-core.js');
const { dataFile } = require('./store.js');
const { userAgent, httpsJson, jsonCache } = require('./util.js');

const cache = jsonCache(dataFile('lyrics-cache.json'), 500);
const lrclib = pathAndQuery => httpsJson(`https://lrclib.net${pathAndQuery}`, { headers: { 'User-Agent': userAgent(), Accept: 'application/json' }, timeout: 8000 });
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
  const c = cache.get(), hit = c[key];
  const fresh = hit && (hit.status !== 'none' || Date.now() - hit.at < 7 * 864e5);
  if (hit && fresh && !args.refresh) return { ...hit, cached: true };
  const out = await lyricsLookup(args);
  c[key] = { ...out, at: Date.now() }; cache.save();
  return out;
}

module.exports = { lyricsGet };
