/* RUNOUT — K-pop member lookup on Wikidata (main process).
   Finds the group by its Spotify (P1902) or Deezer (P2722) artist ID, or by
   exact name among South Korean groups, then reads its members. Uses the
   public Wikidata API: no key, at most one request per second. */
'use strict';
const https = require('https');
const MembersCore = require('../src/members-core.js');

const API = 'https://www.wikidata.org/w/api.php';
let last = 0, UA = 'RUNOUT/1.0 (personal music app; https://github.com/skytt96/RUNOUT)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function setUserAgent(v) { if (v) UA = v; }

function getJson(params) {
  const q = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  return new Promise((resolve, reject) => {
    const req = https.get(`${API}?${q}`, { headers: { 'User-Agent': UA, 'Accept': 'application/json' }, timeout: 15000 }, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => {
        if (res.statusCode === 429 || res.statusCode >= 500) return reject(Object.assign(new Error(`Wikidata is busy (HTTP ${res.statusCode}) — try again in a minute.`), { retry: true }));
        try { const b = JSON.parse(d); if (b.error) return reject(new Error(b.error.info || 'Wikidata error')); resolve(b); }
        catch { reject(new Error(`Wikidata answered HTTP ${res.statusCode}`)); }
      });
    });
    req.on('timeout', () => req.destroy(new Error("Wikidata didn't answer")));
    req.on('error', e => reject(new Error(`Couldn't reach Wikidata: ${e.message}`)));
  });
}
async function wd(params) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = last + 1000 - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
    try { return await getJson(params); }
    catch (e) { if (!e.retry || attempt === 2) throw e; await sleep(2000 * (attempt + 1)); }
  }
}
async function search(query, limit = 10) {
  const b = await wd({ action: 'query', list: 'search', srsearch: query, srnamespace: '0', srlimit: String(limit) });
  return (b.query?.search || []).map(r => r.title).filter(t => /^Q\d+$/.test(t));
}
// formatversion=2 returns entities as an object keyed by id
async function entities(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const b = await wd({ action: 'wbgetentities', ids: ids.slice(i, i + 50).join('|'), props: 'labels|claims|aliases', languages: 'en|mul|ko' });
    Object.assign(out, b.entities || {});
  }
  for (const k of Object.keys(out)) if (out[k].missing !== undefined) delete out[k];
  return out;
}

const GROUP_TYPES = new Set(['Q215380', 'Q641066', 'Q216337', 'Q5741069', 'Q2088357', 'Q9212979', 'Q105543609']); // musical group, girl group, boy band, rock band, musical ensemble, K-pop group variants
const norm = s => String(s || '').toLowerCase().replace(/[\s\-_.()'’]/g, '');
function namesOf(e) {
  const n = [];
  for (const l of Object.values(e.labels || {})) n.push(l.value);
  for (const list of Object.values(e.aliases || {})) for (const a of list) n.push(a.value);
  return n;
}

async function findGroup({ spotifyId, deezerId, name }) {
  const claim = spotifyId ? `P1902=${spotifyId}` : deezerId ? `P2722=${deezerId}` : null;
  if (claim) {
    const hits = await search(`haswbstatement:${claim}`, 3);
    if (hits.length) return hits[0];
  }
  if (name) {
    // Exact name (label or alias) among South Korean groups
    const hits = await search(`${name} haswbstatement:P495=Q884`, 10);
    if (!hits.length) return null;
    const ents = await entities(hits);
    const want = norm(name);
    for (const id of hits) {
      const e = ents[id]; if (!e) continue;
      const types = (e.claims?.P31 || []).map(st => st.mainsnak?.datavalue?.value?.id);
      if (!types.some(t => GROUP_TYPES.has(t))) continue;
      if (namesOf(e).some(n => norm(n) === want)) return id;
    }
  }
  return null;
}

// → { groupId, groupLabel, members: [...] } or { groupId: null }
async function lookupMembers({ spotifyId, deezerId, name }) {
  const groupId = await findGroup({ spotifyId, deezerId, name });
  if (!groupId) return { groupId: null, members: [] };
  const g = (await entities([groupId]))[groupId];
  const ids = new Set();
  for (const st of g?.claims?.P527 || []) { const id = st.mainsnak?.datavalue?.value?.id; if (id) ids.add(id); }
  for (const id of await search(`haswbstatement:P463=${groupId}`, 50)) ids.add(id);
  ids.delete(groupId);
  const ents = ids.size ? await entities([...ids]) : {};
  const members = MembersCore.fromWikidata(groupId, g, ents);
  return { groupId, groupLabel: g?.labels?.en?.value || name || '', members };
}

module.exports = { lookupMembers, findGroup, setUserAgent };
