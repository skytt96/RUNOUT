/* RUNOUT — is there a newer version? (main process). Asks GitHub for the latest
   published release at most once a day. It only tells you: nothing is downloaded
   or installed by itself. */
const { version } = require('../package.json');
const { dataFile } = require('./store.js');
const { httpsJson, userAgent, jsonCache } = require('./util.js');

const REPO = 'skytt96/RUNOUT', DAY = 864e5;
const cache = jsonCache(dataFile('update-cache.json'), 200);

const parts = v => { const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || '')); return m ? m.slice(1).map(Number) : null; };
function isNewer(a, b) {
  const x = parts(a), y = parts(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
async function check(force) {
  const c = cache.get();
  if (force || !c.at || Date.now() - c.at > DAY) {
    const r = await httpsJson(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'User-Agent': userAgent(), Accept: 'application/vnd.github+json' }, timeout: 8000 });
    if (r.status !== 404 && !r.ok) throw new Error(`GitHub answered HTTP ${r.status}`);   // 404: nothing published yet
    c.at = Date.now(); c.latest = r.ok ? String(r.body.tag_name || '').replace(/^v/, '') : null;
    cache.save();
  }
  return { version, latest: c.latest || null, newer: isNewer(c.latest, version), url: `https://github.com/${REPO}/releases/latest`, repo: `https://github.com/${REPO}` };
}
module.exports = { check, isNewer };
