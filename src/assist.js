/* RUNOUT — Spotify assists: small helpers that remove manual steps.
   1) Link artists to Spotify in bulk (review screen).
   Loaded before the inline script: no page globals at load time. */

// ─── 1. Bulk link artists ────────────────────────────────────────────────────
let _link = null; // { rows:[{artistId, cands:[], pick, on, status}], loading, done, total }

function unlinkedArtists() { return db.artists.filter(a => !a.spotifyId).sort((a, b) => a.name.localeCompare(b.name)); }

async function openBulkLink() {
  const list = unlinkedArtists();
  if (!list.length) { toast('All your artists are linked to Spotify'); return; }
  if (!settings.spotifyClientId) { toast('Add your Spotify Client ID in Settings first'); return; }
  const token = {};
  _link = { token, rows: list.map(a => ({ artistId: a.id, cands: [], pick: '', on: false, status: 'pending' })), done: 0, total: list.length };
  renderBulkLink();
  const taken = new Set(db.artists.filter(a => a.spotifyId).map(a => a.spotifyId));
  for (const row of _link.rows) {
    if (!_link || _link.token !== token) return; // closed
    const a = getArtist(row.artistId);
    let res;
    try { res = await window.api.spotifySearchArtist(a.name); } catch (e) { res = { ok: false, error: e.message }; }
    if (!_link || _link.token !== token) return;
    if (!res.ok) { row.status = 'error'; row.error = res.error; }
    else {
      const rk = NpCore.rankArtistCandidates(a.name, res.data);
      row.cands = rk.ordered.slice(0, 6);
      const best = rk.ordered[0];
      if (!best) row.status = 'none';
      else {
        row.pick = best.spotifyId;
        row.status = rk.exact ? (rk.ambiguous ? 'ambiguous' : 'exact') : 'loose';
        row.on = rk.exact && !rk.ambiguous && !taken.has(best.spotifyId);
        if (taken.has(best.spotifyId)) row.status = 'taken';
      }
    }
    _link.done++;
    renderBulkLink();
  }
}

function bulkLinkRowHtml(row, i) {
  const a = getArtist(row.artistId);
  const cand = row.cands.find(c => c.spotifyId === row.pick);
  const libImg = a.image ? `<img src="${esc(a.image)}" alt="">` : '<i class="ti ti-user"></i>';
  const spImg = cand?.imageMd || cand?.image ? `<img src="${esc(cand.imageMd || cand.image)}" alt="">` : '<i class="ti ti-brand-spotify"></i>';
  const STATUS = {
    pending: '<span class="bl-st">Searching…</span>',
    exact: '<span class="bl-st ok">Exact name match</span>',
    ambiguous: '<span class="bl-st warn">Several artists share this name — check</span>',
    loose: '<span class="bl-st warn">Not an exact name match — check</span>',
    taken: '<span class="bl-st warn">Already linked to another artist</span>',
    none: '<span class="bl-st">No results on Spotify</span>',
    error: `<span class="bl-st warn">${esc(row.error || 'Search failed')}</span>`
  };
  const select = row.cands.length ? `<select onchange="bulkLinkPick(${i},this.value)">
      ${row.cands.map(c => `<option value="${c.spotifyId}" ${c.spotifyId === row.pick ? 'selected' : ''}>${esc(c.name)}${c.followers ? ` · ${Number(c.followers).toLocaleString('da-DK')} followers` : ''}${(c.genres || []).length ? ` · ${esc(c.genres.slice(0, 2).join(', '))}` : ''}</option>`).join('')}
      <option value="" ${!row.pick ? 'selected' : ''}>— don't link —</option>
    </select>` : '';
  return `<div class="bl-row ${row.on ? 'on' : ''}">
    <input type="checkbox" ${row.on ? 'checked' : ''} ${row.pick ? '' : 'disabled'} onchange="bulkLinkToggle(${i},this.checked)" title="Link this artist">
    <div class="sr-thumb round">${libImg}</div>
    <div class="bl-name"><div class="sr-title">${esc(a.name)}</div>${STATUS[row.status] || ''}</div>
    <i class="ti ti-arrow-right bl-arrow"></i>
    <div class="sr-thumb round">${spImg}</div>
    <div class="bl-pick">${select}</div>
  </div>`;
}

function renderBulkLink() {
  const L = _link; if (!L) return;
  const mr = document.getElementById('modal-root');
  const keep = mr.querySelector('.bl-list')?.scrollTop || 0;
  const nOn = L.rows.filter(r => r.on && r.pick).length;
  mr.innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeBulkLink()"><div class="modal modal-wide">
    <div class="modal-title">Link artists to Spotify</div>
    <div class="form-hint" style="margin-bottom:12px">Linking lets RUNOUT watch for new releases, sync discographies and match Now Playing exactly. Exact name matches are ticked for you; check the rest. Your names, images and scores are not changed${L.rows.some(r => !getArtist(r.artistId)?.image) ? ' (artists without an image get Spotify\'s)' : ''}.</div>
    <div class="bl-progress">${L.done < L.total ? `Searching Spotify… ${L.done} / ${L.total}` : `${L.total} unlinked artist${L.total === 1 ? '' : 's'} checked`}</div>
    <div class="bl-list">${L.rows.map(bulkLinkRowHtml).join('')}</div>
    <div class="form-actions"><button class="btn" onclick="closeBulkLink()">Cancel</button>
      <button class="btn btn-accent" ${nOn ? '' : 'disabled'} onclick="applyBulkLink()"><i class="ti ti-link"></i> Link ${nOn} artist${nOn === 1 ? '' : 's'}</button></div>
  </div></div>`;
  const list = mr.querySelector('.bl-list'); if (list) list.scrollTop = keep;
}
function bulkLinkPick(i, id) {
  const row = _link.rows[i]; row.pick = id;
  const taken = db.artists.some(a => a.spotifyId === id) || _link.rows.some((r, j) => j !== i && r.on && r.pick === id);
  row.on = !!id && !taken;
  if (taken) toast('That Spotify artist is already linked to another artist');
  renderBulkLink();
}
function bulkLinkToggle(i, on) {
  const row = _link.rows[i];
  if (on && _link.rows.some((r, j) => j !== i && r.on && r.pick === row.pick)) { toast('Another row already links to that Spotify artist'); renderBulkLink(); return; }
  row.on = on && !!row.pick; renderBulkLink();
}
function closeBulkLink() { _link = null; closeModal(); }
async function applyBulkLink() {
  const L = _link; if (!L) return;
  let n = 0;
  for (const row of L.rows) {
    if (!row.on || !row.pick) continue;
    const a = getArtist(row.artistId), c = row.cands.find(x => x.spotifyId === row.pick);
    if (!a || !c || db.artists.some(x => x !== a && x.spotifyId === c.spotifyId)) continue;
    a.spotifyId = c.spotifyId; a.spotifyUri = c.spotifyUri || null;
    if (!a.image && (c.image || c.imageMd)) a.image = c.image || c.imageMd;
    n++;
  }
  await saveDb(); closeBulkLink();
  render();
  toast(n ? `Linked ${n} artist${n === 1 ? '' : 's'} to Spotify` : 'Nothing linked');
}

// ─── 3. Paste a festival lineup ──────────────────────────────────────────────
let _lp = null; // { festId, rows:[{name, lib, cands, pick, on, status}], done, total, stage }

// "A, B, C" or one per line; strips bullets, numbering and "DAY 1:" style labels.
function parseLineupText(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  let parts = lines.length >= 3 ? lines : lines.flatMap(l => l.split(/\s*[,•·|]\s*|\s+[–—-]\s+/));
  parts = parts.map(p => p.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').replace(/^(?:day\s*\d+|fri(?:day)?|sat(?:urday)?|sun(?:day)?|thu(?:rsday)?|wed(?:nesday)?|mon(?:day)?|tue(?:sday)?)\s*[:–—-]\s*/i, '').trim())
    .filter(p => p && p.length <= 80 && !/^(?:day\s*\d+|lineup|line-up|and more|\+ ?more|tba)$/i.test(p));
  const seen = new Set(), out = [];
  for (const p of parts) { const k = NpCore.normName(p); if (k && !seen.has(k)) { seen.add(k); out.push(p); } }
  return out;
}

function openLineupPaste(festId) {
  _lp = { festId, stage: 'paste' };
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeLineupPaste()"><div class="modal modal-wide">
    <div class="modal-title">Paste lineup</div>
    <div class="form-hint" style="margin-bottom:10px">One act per line, or a comma-separated list straight from the announcement. Each name is matched to your library and Spotify, and you review the matches before anything is added.</div>
    <div class="form-row"><textarea id="lp-text" rows="10" placeholder="LE SSERAFIM&#10;aespa&#10;Fred again..&#10;…"></textarea></div>
    <div class="form-actions"><button class="btn" onclick="closeLineupPaste()">Cancel</button>
      <button class="btn btn-accent" onclick="lineupPasteMatch()"><i class="ti ti-search"></i> Match acts</button></div>
  </div></div>`;
  setTimeout(() => document.getElementById('lp-text')?.focus(), 0);
}
function closeLineupPaste() { _lp = null; closeModal(); }

async function lineupPasteMatch() {
  const L = _lp; if (!L) return;
  const f = getFest(L.festId);
  const have = festActs(f.id);
  const names = parseLineupText(document.getElementById('lp-text').value);
  if (!names.length) { toast('No act names found'); return; }
  const token = {}; L.token = token; L.stage = 'review';
  L.rows = names.map(name => {
    const dup = have.find(a => NpCore.normName(a.name) === NpCore.normName(name));
    const lib = db.artists.find(a => NpCore.normName(a.name) === NpCore.normName(name));
    return { name, lib: lib || null, dup: !!dup, cands: [], pick: lib ? 'lib' : '', on: !dup, status: dup ? 'dup' : lib ? 'lib' : 'pending' };
  });
  L.total = L.rows.filter(r => r.status === 'pending').length; L.done = 0;
  renderLineupPaste();
  const canSearch = !!settings.spotifyClientId;
  for (const row of L.rows) {
    if (row.status !== 'pending') continue;
    if (!_lp || _lp.token !== token) return;
    if (!canSearch) { row.status = 'plain'; row.pick = 'plain'; L.done++; continue; }
    let res; try { res = await window.api.spotifySearchArtist(row.name); } catch (e) { res = { ok: false }; }
    if (!_lp || _lp.token !== token) return;
    const rk = res.ok ? NpCore.rankArtistCandidates(row.name, res.data) : { ordered: [], exact: false };
    row.cands = rk.ordered.slice(0, 6);
    if (rk.exact) { row.pick = rk.ordered[0].spotifyId; row.status = rk.ambiguous ? 'ambiguous' : 'exact'; }
    else { row.pick = 'plain'; row.status = row.cands.length ? 'loose' : (res.ok ? 'none' : 'error'); }
    L.done++; renderLineupPaste();
  }
  renderLineupPaste();
}

function lineupRowHtml(row, i) {
  const ST = {
    pending: '<span class="bl-st">Searching…</span>',
    lib: '<span class="bl-st ok">In your library</span>',
    exact: '<span class="bl-st ok">Found on Spotify</span>',
    ambiguous: '<span class="bl-st warn">Several Spotify artists share this name — check</span>',
    loose: '<span class="bl-st warn">No exact match — added as a plain name unless you pick one</span>',
    none: '<span class="bl-st">Not found on Spotify — added as a plain name</span>',
    plain: '<span class="bl-st">Added as a plain name</span>',
    error: '<span class="bl-st warn">Spotify search failed — added as a plain name</span>',
    dup: '<span class="bl-st">Already in the lineup</span>'
  };
  const c = row.cands.find(x => x.spotifyId === row.pick);
  const img = row.pick === 'lib' && row.lib?.image ? row.lib.image : (c?.imageMd || c?.image || '');
  const opts = [
    row.lib ? `<option value="lib" ${row.pick === 'lib' ? 'selected' : ''}>${esc(row.lib.name)} · your library</option>` : '',
    ...row.cands.map(x => `<option value="${x.spotifyId}" ${x.spotifyId === row.pick ? 'selected' : ''}>${esc(x.name)} · Spotify${x.followers ? ` · ${Number(x.followers).toLocaleString('da-DK')} followers` : ''}${(x.genres || []).length ? ` · ${esc(x.genres.slice(0, 2).join(', '))}` : ''}</option>`),
    `<option value="plain" ${row.pick === 'plain' ? 'selected' : ''}>“${esc(row.name)}” as a plain name</option>`
  ].join('');
  return `<div class="bl-row ${row.on ? 'on' : ''}">
    <input type="checkbox" ${row.on ? 'checked' : ''} ${row.status === 'pending' ? 'disabled' : ''} onchange="_lp.rows[${i}].on=this.checked;renderLineupPaste()">
    <div class="bl-name"><div class="sr-title">${esc(row.name)}</div>${ST[row.status] || ''}</div>
    <i class="ti ti-arrow-right bl-arrow"></i>
    <div class="sr-thumb round">${img ? `<img src="${esc(img)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
    <div class="bl-pick">${row.status === 'pending' ? '' : `<select onchange="_lp.rows[${i}].pick=this.value;renderLineupPaste()">${opts}</select>`}</div>
  </div>`;
}
function renderLineupPaste() {
  const L = _lp; if (!L || L.stage !== 'review') return;
  const mr = document.getElementById('modal-root');
  const keep = mr.querySelector('.bl-list')?.scrollTop || 0;
  const n = L.rows.filter(r => r.on && r.status !== 'pending').length;
  const busy = L.done < L.total;
  mr.innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeLineupPaste()"><div class="modal modal-wide">
    <div class="modal-title">Paste lineup — review</div>
    <div class="bl-progress">${busy ? `Searching Spotify… ${L.done} / ${L.total}` : `${L.rows.length} act${L.rows.length === 1 ? '' : 's'} found in your text`}</div>
    <div class="bl-list">${L.rows.map(lineupRowHtml).join('')}</div>
    <div class="form-actions"><button class="btn" onclick="openLineupPaste('${L.festId}')">Back</button><button class="btn" onclick="closeLineupPaste()">Cancel</button>
      <button class="btn btn-accent" ${n && !busy ? '' : 'disabled'} onclick="applyLineupPaste()"><i class="ti ti-plus"></i> Add ${n} act${n === 1 ? '' : 's'}</button></div>
  </div></div>`;
  const list = mr.querySelector('.bl-list'); if (list) list.scrollTop = keep;
}
async function applyLineupPaste() {
  const L = _lp; if (!L) return;
  const f = getFest(L.festId); let n = 0;
  for (const row of L.rows) {
    if (!row.on || row.status === 'pending') continue;
    if (row.pick === 'lib' && row.lib) db.festivalActs.push(newAct(f, { name: row.lib.name, artistId: row.lib.id, spotifyId: row.lib.spotifyId || null, image: '' }));
    else if (row.pick && row.pick !== 'plain') {
      const c = row.cands.find(x => x.spotifyId === row.pick);
      const lib = db.artists.find(a => a.spotifyId === c.spotifyId) || db.artists.find(a => !a.spotifyId && NpCore.normName(a.name) === NpCore.normName(c.name));
      db.festivalActs.push(newAct(f, { name: c.name, spotifyId: c.spotifyId, image: c.imageMd || c.image || '', artistId: lib ? lib.id : null }));
    } else db.festivalActs.push(newAct(f, { name: row.name }));
    n++;
  }
  await saveDb(); closeLineupPaste(); rerenderFest();
  toast(`Added ${n} act${n === 1 ? '' : 's'} to the lineup`);
}

// ─── 7. Genre tags from Spotify for existing artists ─────────────────────────
// Adds Spotify's genres as tags. Never removes or renames a tag; "k-pop" counts
// as the same tag as an existing "kpop".
let _tg = null; // { rows:[{artistId, genres:[], picked:Set, on, status}], done, total, scope }
const tagKey = t => NpCore.normName(t);

function newGenresFor(a, genres) {
  const have = new Set((a.tags || []).map(tagKey));
  const out = [], seen = new Set();
  for (const g of genres || []) { const k = tagKey(g); if (k && !have.has(k) && !seen.has(k)) { seen.add(k); out.push(String(g).toLowerCase()); } }
  return out;
}

async function openTagSync(scope) {
  const linked = db.artists.filter(a => a.spotifyId);
  const untagged = linked.filter(a => !(a.tags || []).length);
  scope = scope || (untagged.length ? 'untagged' : 'all');
  const list = (scope === 'untagged' ? untagged : linked).sort((a, b) => a.name.localeCompare(b.name));
  const token = {};
  _tg = { token, scope, rows: list.map(a => ({ artistId: a.id, genres: [], picked: new Set(), on: false, status: 'pending' })), done: 0, total: list.length,
    unlinked: db.artists.filter(a => !a.spotifyId).length, nUntagged: untagged.length, nLinked: linked.length };
  renderTagSync();
  for (const row of _tg.rows) {
    if (!_tg || _tg.token !== token) return;
    let res; try { res = await window.api.spotifyGetArtist(getArtist(row.artistId).spotifyId); } catch (e) { res = { ok: false, error: e.message }; }
    if (!_tg || _tg.token !== token) return;
    const a = getArtist(row.artistId);
    if (!res.ok) { row.status = 'error'; row.error = res.error; }
    else {
      row.genres = newGenresFor(a, res.data.genres);
      row.picked = new Set(row.genres);
      row.status = row.genres.length ? 'new' : (res.data.genres || []).length ? 'have' : 'none';
      row.on = row.genres.length > 0;
    }
    _tg.done++; renderTagSync();
  }
}

function renderTagSync() {
  const T = _tg; if (!T) return;
  const mr = document.getElementById('modal-root');
  const keep = mr.querySelector('.bl-list')?.scrollTop || 0;
  const busy = T.done < T.total;
  const nOn = T.rows.filter(r => r.on && r.picked.size).length;
  const ST = { pending: 'Checking Spotify…', have: 'Already has all of Spotify\'s genres', none: 'Spotify lists no genres for this artist', error: 'Spotify didn\'t answer' };
  const rows = T.rows.map((r, i) => {
    const a = getArtist(r.artistId);
    const cur = (a.tags || []).map(t => `<span class="tag-chip plain">${esc(t)}</span>`).join('') || '<span class="bl-st" style="display:inline">no tags</span>';
    const chips = r.genres.map(g => `<span class="pick-chip ${r.picked.has(g) ? 'on' : ''}" onclick="tagSyncToggle(${i},'${esc(g).replace(/'/g, "\\'")}')">${esc(g)}</span>`).join('');
    return `<div class="bl-row ${r.on && r.picked.size ? 'on' : ''}">
      <input type="checkbox" ${r.on ? 'checked' : ''} ${r.genres.length ? '' : 'disabled'} onchange="_tg.rows[${i}].on=this.checked;renderTagSync()">
      <div class="sr-thumb round">${a.image ? `<img src="${esc(a.image)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
      <div class="bl-name"><div class="sr-title">${esc(a.name)}</div><div style="margin-top:3px">${cur}</div></div>
      <i class="ti ti-arrow-right bl-arrow"></i>
      <div class="bl-pick tg-chips">${r.genres.length ? chips : `<span class="bl-st">${r.status === 'error' ? esc(r.error || ST.error) : ST[r.status]}</span>`}</div>
    </div>`;
  }).join('');
  mr.innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeTagSync()"><div class="modal modal-wide">
    <div class="modal-title">Genre tags from Spotify</div>
    ${tagVariantGroups().length ? `<div class="listen-nudge" style="margin:0 0 12px"><i class="ti ti-wand"></i><span>${tagVariantGroups().length} of your tags exist in several spellings (e.g. ${esc(tagVariantGroups()[0].variants.map(v => v.tag).join(' / '))}).</span><button class="btn btn-sm btn-accent" onclick="closeTagSync();openTagCleanup()">Clean up</button></div>` : ''}
    <div class="form-hint" style="margin-bottom:10px">Adds Spotify's genres as tags. Nothing is removed or renamed, and a genre you already have in another spelling (k-pop / kpop) is skipped. Click a genre to leave it out.</div>
    <div class="np-recent-hd" style="margin-bottom:8px">
      <div class="bl-progress" style="margin:0">${busy ? `Checking Spotify… ${T.done} / ${T.total}` : `${T.total} artist${T.total === 1 ? '' : 's'} checked`}${T.unlinked ? ` · ${T.unlinked} not linked to Spotify — <span class="np-link" onclick="closeTagSync();openBulkLink()">link them first</span>` : ''}</div>
      <div class="theme-switch-group">
        <button class="theme-switch-btn ${T.scope === 'untagged' ? 'on' : ''}" onclick="openTagSync('untagged')">Untagged · ${T.nUntagged}</button>
        <button class="theme-switch-btn ${T.scope === 'all' ? 'on' : ''}" onclick="openTagSync('all')">All linked · ${T.nLinked}</button>
      </div>
    </div>
    <div class="bl-list">${rows || '<div class="bl-st" style="padding:16px 4px">No artists in this view.</div>'}</div>
    <div class="form-actions"><button class="btn" onclick="closeTagSync()">Cancel</button>
      <button class="btn btn-accent" ${nOn ? '' : 'disabled'} onclick="applyTagSync()"><i class="ti ti-tags"></i> Add tags to ${nOn} artist${nOn === 1 ? '' : 's'}</button></div>
  </div></div>`;
  const list = mr.querySelector('.bl-list'); if (list) list.scrollTop = keep;
}
function tagSyncToggle(i, g) {
  const r = _tg.rows[i]; if (r.picked.has(g)) r.picked.delete(g); else r.picked.add(g);
  r.on = r.picked.size > 0; renderTagSync();
}
function closeTagSync() { _tg = null; closeModal(); }
async function applyTagSync() {
  const T = _tg; if (!T) return;
  let nA = 0, nT = 0;
  for (const r of T.rows) {
    if (!r.on || !r.picked.size) continue;
    const a = getArtist(r.artistId); if (!a) continue;
    const add = newGenresFor(a, [...r.picked]); if (!add.length) continue;
    a.tags = [...(a.tags || []), ...add]; nA++; nT += add.length;
  }
  await saveDb(); closeTagSync(); refreshView();
  toast(nA ? `Added ${nT} tag${nT === 1 ? '' : 's'} to ${nA} artist${nA === 1 ? '' : 's'}` : 'No tags added');
}

// ─── 8. Clean up tag spelling variants (kpop / k-pop / K-Pop) ────────────────
// Groups tags that differ only in case, spaces or punctuation. The suggested
// spelling is Spotify's (from your linked artists' genres); otherwise the
// Spotify-style form (lowercase, keeps the dash/space), then the most used.
let _tc = null;
function tagVariantGroups() {
  const byKey = new Map();
  for (const a of db.artists) for (const t of a.tags || []) {
    const k = tagKey(t); if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, new Map());
    const m = byKey.get(k); m.set(t, (m.get(t) || 0) + 1);
  }
  return [...byKey.entries()].filter(([, m]) => m.size > 1).map(([key, m]) => ({ key, variants: [...m.entries()].sort((x, y) => y[1] - x[1]).map(([tag, n]) => ({ tag, n })) }));
}
function pickCanonical(g, spotifySet) {
  const vs = g.variants.map(v => v.tag);
  const sp = vs.find(t => spotifySet.has(t)); if (sp) return { tag: sp, why: 'Spotify' };
  const spLower = [...spotifySet].find(t => tagKey(t) === g.key); if (spLower) return { tag: spLower, why: 'Spotify' };
  const styled = vs.filter(t => t === t.toLowerCase() && /[-\s]/.test(t)); if (styled.length) return { tag: styled[0], why: 'Spotify style' };
  return { tag: g.variants[0].tag, why: 'most used' };
}
async function openTagCleanup() {
  const groups = tagVariantGroups();
  if (!groups.length) { toast('No tag spelling variants found — your tags are consistent'); return; }
  const token = {};
  _tc = { token, groups, picks: groups.map(g => g.variants[0].tag), why: groups.map(() => ''), loading: true, done: 0 };
  renderTagCleanup();
  // Learn Spotify's spellings from linked artists that carry one of the variant tags
  const keys = new Set(groups.map(g => g.key));
  const probe = db.artists.filter(a => a.spotifyId && (a.tags || []).some(t => keys.has(tagKey(t))));
  _tc.total = probe.length;
  const spotifySet = new Set();
  for (const a of probe) {
    if (!_tc || _tc.token !== token) return;
    try { const r = await window.api.spotifyGetArtist(a.spotifyId); if (r.ok) (r.data.genres || []).forEach(g => { if (keys.has(tagKey(g))) spotifySet.add(g); }); } catch {}
    _tc.done++; if (_tc.done % 3 === 0) renderTagCleanup();
    if ([...keys].every(k => [...spotifySet].some(g => tagKey(g) === k))) break; // every group already has Spotify's spelling
  }
  if (!_tc || _tc.token !== token) return;
  groups.forEach((g, i) => { const c = pickCanonical(g, spotifySet); _tc.picks[i] = c.tag; _tc.why[i] = c.why; if (!g.variants.some(v => v.tag === c.tag)) g.variants.push({ tag: c.tag, n: 0 }); });
  _tc.loading = false; renderTagCleanup();
}
function renderTagCleanup() {
  const T = _tc; if (!T) return;
  const rows = T.groups.map((g, i) => {
    const affected = db.artists.filter(a => (a.tags || []).some(t => tagKey(t) === g.key && t !== T.picks[i])).length;
    return `<div class="bl-row on">
      <div class="bl-name" style="width:auto;flex:1">${g.variants.filter(v => v.n).map(v => `<span class="tag-chip plain">${esc(v.tag)} <span class="seg-n">${v.n}</span></span>`).join(' ')}</div>
      <i class="ti ti-arrow-right bl-arrow"></i>
      <div class="bl-pick" style="flex:0 0 240px"><select ${T.loading ? 'disabled' : ''} onchange="_tc.picks[${i}]=this.value;_tc.why[${i}]='your pick';renderTagCleanup()">${g.variants.map(v => `<option value="${esc(v.tag)}" ${v.tag === T.picks[i] ? 'selected' : ''}>${esc(v.tag)}${v.n ? '' : ' (Spotify)'}</option>`).join('')}</select>
        <span class="bl-st">${T.loading ? 'Checking Spotify…' : `${esc(T.why[i])} · ${affected} artist${affected === 1 ? '' : 's'} change`}</span></div>
    </div>`;
  }).join('');
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeTagCleanup()"><div class="modal modal-wide">
    <div class="modal-title">Clean up tags</div>
    <div class="form-hint" style="margin-bottom:10px">These tags are the same apart from spelling. Each group is merged into one tag, using Spotify's spelling where Spotify has one. Artists that had several variants end up with the tag once.</div>
    <div class="bl-progress">${T.loading ? `Looking up Spotify's spelling… ${T.done || 0} / ${T.total || '…'} artists` : `${T.groups.length} tag${T.groups.length === 1 ? '' : 's'} with spelling variants`}</div>
    <div class="bl-list">${rows}</div>
    <div class="form-actions"><button class="btn" onclick="closeTagCleanup()">Cancel</button>
      <button class="btn btn-accent" ${T.loading ? 'disabled' : ''} onclick="applyTagCleanup()"><i class="ti ti-wand"></i> Merge ${T.groups.length} tag${T.groups.length === 1 ? '' : 's'}</button></div>
  </div></div>`;
}
function closeTagCleanup() { _tc = null; closeModal(); }
async function applyTagCleanup() {
  const T = _tc; if (!T) return;
  const canon = new Map(T.groups.map((g, i) => [g.key, T.picks[i]]));
  let n = 0;
  for (const a of db.artists) {
    if (!(a.tags || []).length) continue;
    const out = [], seen = new Set();
    for (const t of a.tags) { const k = tagKey(t), c = canon.get(k) || t; const kk = canon.has(k) ? 'g:' + k : 't:' + t; if (!seen.has(kk)) { seen.add(kk); out.push(c); } }
    if (JSON.stringify(out) !== JSON.stringify(a.tags)) { a.tags = out; n++; }
  }
  // Filters pointing at a tag that no longer exists fall back to "all"
  const all = new Set(db.artists.flatMap(a => a.tags || []));
  if (typeof aFilter !== 'undefined' && aFilter.tag !== 'all' && !all.has(aFilter.tag)) aFilter.tag = canon.get(tagKey(aFilter.tag)) || 'all';
  if (typeof statsFilter !== 'undefined' && statsFilter.tag !== 'all' && !all.has(statsFilter.tag)) statsFilter.tag = canon.get(tagKey(statsFilter.tag)) || 'all';
  await saveDb(); closeTagCleanup();
  if (state.tab === 'stats') document.getElementById('view-root').innerHTML = '';
  refreshView();
  toast(`Merged ${T.groups.length} tag${T.groups.length === 1 ? '' : 's'} · ${n} artist${n === 1 ? '' : 's'} updated`);
}
