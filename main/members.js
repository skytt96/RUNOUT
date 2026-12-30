/* RUNOUT — K-pop members (main process): Wikidata lookups cached for 7 days per
   group, and the member photos you pick yourself. Members without a Wikidata
   photo get their own artist photo from Spotify or Deezer when Wikidata knows their ID there. */
const fs = require('fs');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { dataFile } = require('./store.js');
const { jsonCache } = require('./util.js');
const Wikidata = require('./wikidata.js');
const Spotify = require('./spotify.js');
const Catalog = require('./catalog.js');

const cache = jsonCache(dataFile('wikidata-cache.json'));
const MEMBER_IMG_DIR = dataFile('member-images');
async function membersLookup({ spotifyId, name, fresh }) {
  const deezerId = /^dz:(\d+)$/.exec(spotifyId || '')?.[1] || null;
  const key = spotifyId ? `sp:${spotifyId}` : `name:${String(name || '').toLowerCase()}`;
  const c = cache.get(), hit = c[key];
  if (!fresh && hit && Date.now() - hit.at < 7 * 864e5) return { ...hit.data, cached: true };
  const data = await Wikidata.lookupMembers({ spotifyId: deezerId ? null : spotifyId, deezerId, name });
  const viaSpotify = Spotify.hasKey();
  for (const m of data.members) {
    const id = viaSpotify ? m.spotifyId : m.deezerId && `dz:${m.deezerId}`;
    if (m.image || !id) continue;
    try { const a = await Catalog.getArtist(id); if (a.imageMd || a.image) { m.image = a.imageMd || a.image; m.imageFrom = viaSpotify ? 'spotify' : 'deezer'; } } catch {}
  }
  c[key] = { at: Date.now(), data };
  cache.save();
  return data;
}
// A member photo you picked: the window sends the square JPEG shown in the app and
// the original it was cut from. Both are kept in <data>/member-images, next to the library.
function saveImage({ memberId, dataUrl }) {
  try {
    const m = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/.exec(dataUrl || '');
    if (!m || !/^[\w-]+$/.test(memberId || '')) return { ok: false, error: 'Not an image' };
    fs.mkdirSync(MEMBER_IMG_DIR, { recursive: true });
    const file = `${memberId}.jpg`;
    fs.writeFileSync(path.join(MEMBER_IMG_DIR, file), Buffer.from(m[1], 'base64'));
    return { ok: true, file, url: pathToFileURL(path.join(MEMBER_IMG_DIR, file)).href + `?v=${Date.now()}` };
  } catch (err) { return { ok: false, error: err.message }; }
}
const imageDirUrl = () => pathToFileURL(MEMBER_IMG_DIR).href;

// file: URL of one of those photos → data URL (for share images)
function imageAsDataUrl(url) {
  const p = path.resolve(fileURLToPath(String(url).split('?')[0]));
  if (!p.startsWith(path.resolve(MEMBER_IMG_DIR) + path.sep)) throw new Error('Not allowed');
  return `data:image/jpeg;base64,${fs.readFileSync(p).toString('base64')}`;
}

module.exports = { lookup: membersLookup, saveImage, imageDirUrl, imageAsDataUrl };
