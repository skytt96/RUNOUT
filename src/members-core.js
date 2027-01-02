/* RUNOUT — K-pop members: turning Wikidata entities into members, matching
   them with members you already have, and the Bias Duel's contender list.
   Pure; window.MembersCore in the renderer, require() in main and Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MembersCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KPOP = /^k[\s-]?pop$/i;
  const isKpop = artist => (artist?.tags || []).some(t => KPOP.test(String(t).trim()));

  // ── Wikidata entity helpers (wbgetentities JSON) ───────────────────────────
  const live = st => st && st.rank !== 'deprecated' && st.mainsnak && st.mainsnak.snaktype === 'value';
  const claims = (e, p) => ((e && e.claims && e.claims[p]) || []).filter(live);
  const val = st => st.mainsnak.datavalue.value;
  const itemId = st => { const v = val(st); return v && v.id; };
  const qualTime = (st, p) => { const q = st.qualifiers && st.qualifiers[p]; const s = q && q.find(x => x.snaktype === 'value'); return s ? s.datavalue.value.time : null; };
  const year = t => { const m = /^[+-]?(\d{4})/.exec(t || ''); return m ? +m[1] : null; };
  const date = t => { const m = /^[+-]?(\d{4})-(\d{2})-(\d{2})/.exec(t || ''); return m && m[2] !== '00' ? `${m[1]}-${m[2]}-${m[3] === '00' ? '01' : m[3]}` : null; };
  const label = (e, langs = ['en', 'mul']) => { for (const l of langs) { const v = e?.labels?.[l]?.value; if (v) return v; } const any = e?.labels && Object.values(e.labels)[0]; return any ? any.value : ''; };
  const firstString = (e, p) => { const st = claims(e, p)[0]; if (!st) return ''; const v = val(st); return typeof v === 'string' ? v : (v && v.text) || ''; };
  const monolingual = (e, p, lang) => { const all = claims(e, p).map(val).filter(v => v && v.text); return (all.find(v => v.language === lang) || all[0] || {}).text || ''; };

  // Stage name: pseudonym if Wikidata has one; else drop a leading Korean /
  // Chinese family name ("Huh Yun-jin" → "Yunjin"); Japanese names are
  // given-name first ("Sakura Miyawaki" → "Sakura"). Always editable later.
  const FAMILY = new Set(('kim lee yi park pak choi choe jung jeong chung kang cho jo yoon yun jang chang lim im han oh seo shin sin kwon gwon hwang ahn an song yoo yu ryu hong jeon jun ko go moon mun yang son bae baek paek heo huh nam shim sim noh no roh ha kwak gwak sung seong cha joo ju woo u min na jin ji um eom chae won chun cheon bang gong hyun hyeon ham byun byeon yeo choo chu do so seok sun seol ma gil yeon pyo myung myeong ki ban wang geum ok yook yuk in maeng je mo tak kook guk eun' +
    ' yeh zhou chou liu huang lai wong chen zhang wu xu lin zhao he guo luo song tang').split(/\s+/));
  function stageName(entity) {
    const pseud = firstString(entity, 'P742');
    if (pseud && !/[가-힣]/.test(pseud)) return pseud;
    const name = label(entity).trim();
    const parts = name.split(/\s+/);
    if (parts.length < 2) return name;
    const japanese = claims(entity, 'P27').some(st => itemId(st) === 'Q17');
    if (japanese) return parts[0];
    if (FAMILY.has(parts[0].toLowerCase())) {
      const given = parts.slice(1).join('').replace(/-/g, '');
      return given.charAt(0).toUpperCase() + given.slice(1).toLowerCase();
    }
    return name;
  }
  const filePathUrl = file => file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=500` : '';

  // group: the group's entity; entities: { Qid: entity } for candidate members.
  // → [{ wikidataId, name, realName, nameNative, birthDate, image, spotifyId, current, leftYear }]
  function fromWikidata(groupId, group, entities) {
    const ends = new Map(); // memberId → [end times or null]
    const note = (id, end) => { if (!ends.has(id)) ends.set(id, []); ends.get(id).push(end); };
    for (const st of claims(group, 'P527')) { const id = itemId(st); if (id) note(id, qualTime(st, 'P582')); }
    for (const [id, e] of Object.entries(entities || {})) {
      for (const st of claims(e, 'P463')) if (itemId(st) === groupId) note(id, qualTime(st, 'P582'));
    }
    // A disbanded group (P576 "dissolved") has no current members
    const dissolved = claims(group, 'P576')[0] ? val(claims(group, 'P576')[0]).time : null;
    if (dissolved) for (const list of ends.values()) list.push(dissolved);
    const out = [];
    for (const [id, endList] of ends) {
      const e = entities && entities[id]; if (!e) continue;
      if (!claims(e, 'P31').some(st => itemId(st) === 'Q5')) continue;   // humans only (not sub-units)
      const endTimes = endList.filter(Boolean);
      const name = stageName(e);
      const full = label(e);
      out.push({
        wikidataId: id,
        name,
        realName: full && full !== name ? full : (monolingual(e, 'P1477', 'en') || ''),
        nameNative: monolingual(e, 'P1559', 'ko') || '',
        birthDate: date((claims(e, 'P569')[0] && val(claims(e, 'P569')[0]).time) || ''),
        image: filePathUrl(firstString(e, 'P18')),
        spotifyId: firstString(e, 'P1902'), deezerId: firstString(e, 'P2722'),
        current: endTimes.length === 0,
        leftYear: endTimes.length ? Math.max(...endTimes.map(year).filter(Boolean)) || null : null
      });
    }
    // current first, then by birth date (oldest first, the usual member order)
    return out.sort((a, b) => (b.current - a.current) || String(a.birthDate || '9').localeCompare(String(b.birthDate || '9')) || a.name.localeCompare(b.name));
  }

  // ── Matching with members you already have ─────────────────────────────────
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[\s\-_.'’]/g, '');
  function matchExisting(found, members) {
    const ms = members || [];
    return ms.find(m => m.wikidataId && m.wikidataId === found.wikidataId)
      || ms.find(m => !m.wikidataId && [m.name, m.realName].some(n => n && [found.name, found.realName].some(f => f && norm(f) === norm(n))))
      || null;
  }
  // Review rows: { found, match, include, markInactive, status }
  function reviewRows(foundList, members) {
    return foundList.map(found => {
      const match = matchExisting(found, members);
      let status = found.current ? (match ? 'match' : 'new') : 'former';
      return { found, match, status, include: found.current, markInactive: !found.current && !!match && match.active !== false };
    });
  }
  // Apply reviewed rows: fill only empty fields of matches, add new members,
  // mark matched former members inactive. Bias, roles and notes untouched.
  function apply(members, rows, newId) {
    const list = (members || []).map(m => ({ ...m }));
    for (const r of rows) {
      const f = r.found, ex = r.match && list.find(m => m.id === r.match.id);
      if (ex) {
        if (r.include || r.markInactive) {
          ex.wikidataId = ex.wikidataId || f.wikidataId;
          if (!ex.realName && f.realName) ex.realName = f.realName;
          if (!ex.image && f.image) ex.image = f.image;
          if (!ex.birthDate && f.birthDate) ex.birthDate = f.birthDate;
          if (!ex.nameNative && f.nameNative) ex.nameNative = f.nameNative;
          if (r.include && r.nameEdited && r.name) ex.name = r.name;
        }
        if (r.markInactive) ex.active = false;
      } else if (r.include) {
        list.push({ id: newId(), name: (r.name || f.name).trim(), realName: (r.realName ?? f.realName) || '', roles: [], image: r.image ?? f.image ?? '', note: '',
          favorite: false, active: f.current !== false, wikidataId: f.wikidataId, birthDate: f.birthDate || '', nameNative: f.nameNative || '' });
      }
    }
    return list;
  }

  // ── Photo crops ────────────────────────────────────────────────────────────
  // A crop is { x, y, z }: the middle of a square as fractions of the photo, and the
  // zoom (1 = the largest square that fits). Boxes are in photo pixels.
  const MAX_ZOOM = 6, clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function cropBox(w, h, crop) {
    const s = Math.min(w, h) / clamp(crop.z || 1, 1, MAX_ZOOM);
    return { s, sx: clamp(crop.x * w - s / 2, 0, w - s), sy: clamp(crop.y * h - s / 2, 0, h - s) };
  }
  function cropAt(w, h, sx, sy, s, z) {
    return { x: (clamp(sx, 0, w - s) + s / 2) / w, y: (clamp(sy, 0, h - s) + s / 2) / h, z };
  }
  // Faces are near the top of a portrait
  const defaultCrop = (w, h) => { const s = Math.min(w, h); return cropAt(w, h, (w - s) / 2, (h - s) * 0.15, s, 1); };

  // ── Bias Duel contenders ───────────────────────────────────────────────────
  const contenderId = (artistId, memberId) => `${artistId}:${memberId}`;
  // Sync the pool's contenders with the library: every current member of an
  // opted-in group is active; members of groups switched off, or now former,
  // stay in the pool (history kept) but inactive.
  function syncPool(bias, artists, resetStats) {
    const pool = bias.pool || (bias.pool = { songs: [], history: [] });
    const on = new Set(bias.groups || []);
    const byId = new Map(pool.songs.map(s => [s.id, s]));
    const seen = new Set();
    for (const a of artists || []) {
      for (const m of a.members || []) {
        const id = contenderId(a.id, m.id);
        const want = on.has(a.id) && m.active !== false;
        let s = byId.get(id);
        if (!s && want) { s = { id, artistId: a.id, memberId: m.id, active: true }; resetStats(s); pool.songs.push(s); byId.set(id, s); }
        if (!s) continue;
        seen.add(id);
        s.title = m.name; s.releaseTitle = a.name; s.cover = m.image || ''; s.coverLg = m.image || '';
        s.active = want;
      }
    }
    for (const s of pool.songs) if (!seen.has(s.id)) s.active = false;   // member or group deleted
    return pool;
  }

  // What to type into YouTube to find a member's fancams
  const fancamQuery = (group, name) => [...new Set([group, name].map(x => String(x || '').trim()).filter(Boolean))].concat('fancam').join(' ');

  return { fancamQuery, isKpop, stageName, filePathUrl, fromWikidata, matchExisting, reviewRows, apply, contenderId, syncPool, norm, MAX_ZOOM, cropBox, cropAt, defaultCrop };
});
