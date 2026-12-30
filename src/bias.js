/* RUNOUT — K-pop members from Wikidata (fill + review) and the Bias Duel:
   one Elo ranking of current members across the groups you opt in.
   Loaded before the inline script: no page globals at load time. */

const MC = window.MembersCore;
const _bias = { view: 'list', group: 'all', fill: null, queue: [], imgDir: null };

function biasData() {
  if (!db.biasDuel) db.biasDuel = { groups: [], pool: { songs: [], history: [] }, snapshots: [] };
  const b = db.biasDuel; b.groups = b.groups || []; b.snapshots = b.snapshots || [];
  return b;
}
function biasPool() { const b = biasData(); return MC.syncPool(b, db.artists, DC.resetStats); }
function kpopArtists() { return db.artists.filter(a => MC.isKpop(a)).sort((x, y) => x.name.localeCompare(y.name)); }
const biasCurrent = a => (a.members || []).filter(m => m.active !== false);

// Local member photos live in the data folder; keep their URLs right if the
// folder moved (restored on another PC).
window.api.membersImageDir?.().then(dir => {
  _bias.imgDir = dir;
  const fix = () => { if (typeof db === 'undefined' || !db.artists) return setTimeout(fix, 500);
    for (const a of db.artists) for (const m of a.members || []) if (m.imageFile && !String(m.image || '').startsWith(dir)) m.image = `${dir}/${m.imageFile}`; };
  setTimeout(fix, 1500);
}).catch(() => {});

// ─── Fill from Wikidata ──────────────────────────────────────────────────────
async function wdFill(artistId, fresh) {
  const a = getArtist(artistId); if (!a) return;
  const mr = document.getElementById('modal-root');
  mr.innerHTML = `<div class="modal-backdrop"><div class="modal"><div class="modal-title">Members of ${esc(a.name)}</div>
    <div class="search-loading">Looking up ${esc(a.name)} on Wikidata…</div></div></div>`;
  const r = await window.api.membersLookup({ spotifyId: a.spotifyId || null, name: a.name, fresh: !!fresh });
  if (!document.querySelector('#modal-root .modal')) return;   // closed meanwhile
  if (!r.ok || !r.data.groupId) {
    mr.innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)wdFillDone()"><div class="modal"><div class="modal-title">Members of ${esc(a.name)}</div>
      <p style="font-size:13px;color:var(--text2);">${r.ok ? `${esc(a.name)} isn't on Wikidata yet, or isn't linked to its artist page there.` : esc(r.error)}</p>
      <p style="font-size:12px;color:var(--text3);">You can still add members by hand.</p>
      <div class="form-actions"><button class="btn" onclick="wdFillDone()">Close</button>${r.ok ? '' : `<button class="btn" onclick="wdFill('${a.id}',true)">Try again</button>`}
        <button class="btn btn-accent" onclick="closeModal();openModal('member','','${a.id}')"><i class="ti ti-plus"></i> Add member</button></div></div></div>`;
    return;
  }
  const rows = MC.reviewRows(r.data.members, a.members || []).map(x => ({ ...x, name: x.match ? x.match.name : x.found.name, realName: x.found.realName, image: x.found.image, pick: null, nameEdited: false }));
  _bias.fill = { artistId: a.id, rows, groupLabel: r.data.groupLabel, cached: r.data.cached };
  wdRenderReview();
}
function wdRenderReview() {
  const F = _bias.fill; if (!F) return;
  const a = getArtist(F.artistId);
  const n = F.rows.filter(r => r.include && r.status === 'new').length;
  const statusChip = r => r.status === 'new' ? '<span class="wd-chip new">New</span>'
    : r.status === 'match' ? `<span class="wd-chip">Matches ${esc(r.match.name)}</span>`
    : `<span class="wd-chip former">Former${r.found.leftYear ? ` · left ${r.found.leftYear}` : ''}</span>`;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal modal-wide wd-review">
    <div class="modal-title">Members of ${esc(a.name)}</div>
    <div class="rc-dim" style="font-size:12px;margin:-8px 0 12px;">Found on Wikidata${F.groupLabel && F.groupLabel.toLowerCase() !== a.name.toLowerCase() ? ` as "${esc(F.groupLabel)}"` : ''}. Check names and photos, then add. Existing members only get empty fields filled; bias, roles and notes stay as they are.</div>
    <div class="wd-rows">${F.rows.map((r, i) => {
      const img = r.pick || r.image;
      const former = r.status === 'former';
      return `<div class="wd-row${former ? ' former' : ''}${r.include ? '' : ' off'}">
        <label class="wd-inc" title="${former ? 'Former members are left out by default' : 'Include'}"><input type="checkbox" ${r.include ? 'checked' : ''} onchange="wdSet(${i},'include',this.checked)"></label>
        <div class="wd-photo" title="Click or drop an image to change" onclick="wdPickPhoto(${i})" ondragover="event.preventDefault()" ondrop="wdDropPhoto(event,${i})">${img ? `<img src="${esc(img)}" alt="" onerror="this.remove()">` : '<i class="ti ti-user"></i>'}</div>
        <input type="text" class="wd-name" value="${esc(r.name)}" oninput="wdSet(${i},'name',this.value)" placeholder="Stage name">
        <input type="text" class="wd-real" value="${esc(r.realName || '')}" oninput="wdSet(${i},'realName',this.value)" placeholder="Real name">
        <div class="wd-status">${statusChip(r)}${former && r.match && r.match.active !== false ? `<label class="check-row wd-inactive"><input type="checkbox" ${r.markInactive ? 'checked' : ''} onchange="wdSet(${i},'markInactive',this.checked)"> Mark inactive</label>` : ''}</div>
      </div>`; }).join('')}</div>
    <div class="wd-credit">Member data: Wikidata · photos: Wikimedia Commons${F.rows.some(r => r.found.imageFrom === 'spotify') ? ' and Spotify' : F.rows.some(r => r.found.imageFrom === 'deezer') ? ' and Deezer' : ''}${F.cached ? ` · <a href="#" onclick="event.preventDefault();wdFill('${a.id}',true)">look up again</a>` : ''}</div>
    <div class="form-actions"><button class="btn" onclick="wdFillDone()">Cancel</button>
      <button class="btn btn-accent" onclick="wdApply()">${n ? `Add ${n} member${n === 1 ? '' : 's'}` : 'Save'}</button></div>
  </div></div>`;
}
function wdSet(i, k, v) {
  const r = _bias.fill.rows[i]; r[k] = v;
  if (k === 'name') r.nameEdited = true;
  if (k === 'include' || k === 'markInactive') wdRenderReview();
}
function wdPickPhoto(i) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && wdReadPhoto(inp.files[0], url => { _bias.fill.rows[i].pick = url; wdRenderReview(); });
  inp.click();
}
function wdDropPhoto(e, i) {
  e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f || !/^image\//.test(f.type)) return;
  wdReadPhoto(f, url => { _bias.fill.rows[i].pick = url; wdRenderReview(); });
}
// Any image file → 400 px square JPEG data URL, cropped from the top (faces)
function wdReadPhoto(file, cb) {
  const fr = new FileReader();
  fr.onload = () => { const img = new Image(); img.onload = () => {
    const S = 400, c = document.createElement('canvas'); c.width = c.height = S;
    const s = Math.min(img.width, img.height), sx = (img.width - s) / 2, sy = img.height > img.width ? Math.min((img.height - s) * 0.15, img.height - s) : 0;
    c.getContext('2d').drawImage(img, sx, sy, s, s, 0, 0, S, S);
    cb(c.toDataURL('image/jpeg', 0.88));
  }; img.src = fr.result; };
  fr.readAsDataURL(file);
}
async function wdSavePick(dataUrl) {
  const fileId = uid();
  const r = await window.api.membersSaveImage(fileId, dataUrl);
  return r.ok ? { image: r.url, imageFile: r.file } : null;
}
async function wdApply() {
  const F = _bias.fill; if (!F) return;
  const a = getArtist(F.artistId);
  for (const r of F.rows) if (r.pick && (r.include || r.match)) { const s = await wdSavePick(r.pick); if (s) { r.image = s.image; r.imageFile = s.imageFile; } }
  const before = new Set((a.members || []).map(m => m.id));
  a.members = MC.apply(a.members || [], F.rows.map(r => ({ ...r, found: { ...r.found, image: r.image } })), uid);
  // photos you picked always win over Wikidata's, for matches too
  for (const r of F.rows) if (r.imageFile) {
    const m = r.match ? a.members.find(x => x.id === r.match.id) : a.members.find(x => !before.has(x.id) && x.wikidataId === r.found.wikidataId);
    if (m) { m.image = r.image; m.imageFile = r.imageFile; }
  }
  await saveDb();
  const added = a.members.length - before.size;
  toast(added ? `Added ${added} member${added === 1 ? '' : 's'} to ${a.name}` : `${a.name} updated`);
  wdFillDone();
}
function wdFillDone() {
  _bias.fill = null; closeModal();
  if (_bias.queue.length) { const next = _bias.queue.shift(); setTimeout(() => wdFill(next), 200); return; }
  render();
}
function wdFillAll() {
  const ids = biasData().groups.map(getArtist).filter(a => a && !biasCurrent(a).length).map(a => a.id);
  if (!ids.length) { toast('Every group in the duel already has members'); return; }
  _bias.queue = ids.slice(1); wdFill(ids[0]);
}

// Member editor: pick or drop a photo file
function memberPickPhoto() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && memberSetPhotoFile(inp.files[0]);
  inp.click();
}
function memberDropPhoto(e) { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && /^image\//.test(f.type)) memberSetPhotoFile(f); }
function memberSetPhotoFile(file) {
  wdReadPhoto(file, async url => {
    const s = await wdSavePick(url); if (!s) { toast('Couldn\'t save the photo'); return; }
    const inp = document.getElementById('f-mimage'); if (!inp) return;
    inp.value = s.image; inp.dataset.file = s.imageFile; inp.dataset.url = s.image;
    const pv = document.getElementById('f-mphoto-pv'); if (pv) pv.innerHTML = `<img src="${esc(s.image)}" alt="">`;
  });
}
// saveMember helper: the local file stays linked only while the URL field is untouched
function memberImageFile(m) {
  const inp = document.getElementById('f-mimage'); if (!inp) return m?.imageFile || '';
  if (inp.dataset.file && inp.value.trim() === inp.dataset.url) return inp.dataset.file;
  return m && m.imageFile && inp.value.trim() === m.image ? m.imageFile : '';
}

// ─── Bias Duel view ──────────────────────────────────────────────────────────
function renderBiasView() {
  const root = document.getElementById('view-root');
  const b = biasData(), pool = biasPool();
  const groups = b.groups.map(getArtist).filter(Boolean);
  const pr = DC.progress(pool), tiers = DC.computeTiers(pool);
  let list = DC.ranked(pool);
  const rankOf = new Map(list.map((s, i) => [s.id, i + 1]));
  if (_bias.group !== 'all') list = list.filter(s => s.artistId === _bias.group);
  const showTiers = tiers.state !== 'hidden', view = showTiers ? _bias.view : 'list';
  const pct = pr.total ? Math.round(pr.settled / pr.total * 100) : 0;

  let h = `<div class="page-header"><div><div class="page-title">Bias Duel</div>
      <div class="rc-dim" style="font-size:12px;margin-top:2px;">Current members of ${groups.length ? groups.map(a => esc(a.name)).join(', ') : 'the groups you add'}, two at a time</div></div>
    <div class="page-actions">
      <button class="btn btn-sm btn-ghost" onclick="biasGroups()"><i class="ti ti-users-group"></i> Groups · ${groups.length}</button>
      ${b.snapshots.length ? `<button class="btn btn-sm btn-ghost" onclick="biasHistory()"><i class="ti ti-history"></i> History</button>` : ''}
      ${pr.duels ? `<button class="btn btn-sm btn-ghost" onclick="biasShare()"><i class="ti ti-share"></i> Share</button><button class="btn btn-sm btn-ghost" onclick="biasReset()"><i class="ti ti-refresh"></i> Start over</button>` : ''}
      <button class="btn btn-sm btn-accent" onclick="biasStart()" ${pr.total < 2 ? 'disabled' : ''}><i class="ti ti-swords"></i> ${pr.duels ? 'Continue' : 'Start'} duel</button>
    </div></div>`;

  if (!groups.length) {
    const k = kpopArtists();
    return root.innerHTML = h + `<div class="empty-state"><i class="ti ti-swords"></i><p>Pick the K-pop groups to rank members from.<br>
      <span style="font-size:12px;">${k.length ? `${k.length} artist${k.length === 1 ? ' is' : 's are'} tagged K-pop in your library.` : 'Tag artists as K-pop to use them here.'}</span></p>
      ${k.length ? `<button class="btn btn-accent btn-sm" style="margin-top:14px;" onclick="biasGroups()"><i class="ti ti-users-group"></i> Choose groups</button>` : ''}</div>`;
  }
  const empty = groups.filter(a => !biasCurrent(a).length);
  if (empty.length) h += `<div class="bias-note"><i class="ti ti-info-circle"></i> ${empty.map(a => esc(a.name)).join(', ')} ${empty.length === 1 ? 'has' : 'have'} no members yet.
    <button class="btn btn-sm" onclick="wdFillAll()"><i class="ti ti-database-import"></i> Fill from Wikidata</button></div>`;

  h += `<div class="rank-head"><div class="rank-progress">
      <div class="rank-progress-text"><b>${pr.settled}</b> of ${pr.total} settled · ${plural(pr.duels, 'duel')}</div>
      <div class="rank-bar"><div class="rank-bar-fill" style="width:${pct}%"></div></div>
      <div class="rank-tier-status tier-state-${tiers.state}">${tierStatusLine(tiers).replace(/songs/g, 'members')}</div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      <select class="bias-filter" onchange="_bias.group=this.value;renderBiasView()"><option value="all">All groups</option>${groups.map(a => `<option value="${a.id}" ${_bias.group === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      ${showTiers ? `<div class="seg"><button class="seg-btn ${view === 'list' ? 'on' : ''}" onclick="_bias.view='list';renderBiasView()">List</button><button class="seg-btn ${view === 'tiers' ? 'on' : ''}" onclick="_bias.view='tiers';renderBiasView()">Tiers</button></div>` : ''}
    </div></div>`;

  if (!pr.duels) h += `<div class="empty-state" style="padding:30px 0;"><p>${pr.total} members ready. Start the duel and pick your favourite of each pair.<br><span style="font-size:12px;">← / → to pick · ↓ can't decide · Space skip · Ctrl+Z undo</span></p></div>`;
  if (view === 'tiers') {
    const t = { ...tiers, rows: Object.fromEntries(Object.entries(tiers.rows).map(([k, v]) => [k, v.filter(s => _bias.group === 'all' || s.artistId === _bias.group)])) };
    h += renderTierBoard(t).replace(/tier-chip-cover/g, 'tier-chip-cover bias-face').replace(/songs have/g, 'members have');
  } else if (pr.duels) {
    h += `<div class="bias-list">${list.map(s => {
      const m = getMember(s.artistId, s.memberId), tier = tiers.byId.get(s.id);
      return `<div class="bias-row${s.duels < DC.TIER_FINAL_AT ? ' unsettled' : ''}" onclick="goArtist('${s.artistId}')">
        <span class="bias-rank">${rankOf.get(s.id)}</span>
        <span class="bias-photo">${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy" onerror="this.remove()">` : '<i class="ti ti-user"></i>'}</span>
        <div class="bias-info"><div class="bias-name">${m?.favorite ? '<span class="bias-star">★</span> ' : ''}${esc(s.title)}</div><div class="bias-group">${esc(s.releaseTitle)}</div></div>
        <span class="bias-wl" title="Wins · draws · losses">${s.wins}–${s.draws}–${s.losses}</span>
        ${tier && showTiers ? tierBadge(tier, tiers.state === 'provisional') : ''}
      </div>`; }).join('')}</div>`;
    const top = DC.ranked(pool)[0];
    if (top) { const tm = getMember(top.artistId, top.memberId);
      if (tm && !tm.favorite) h += `<div class="rc-note"><i class="ti ti-star"></i> Your #1 is ${esc(top.title)}. <button class="btn btn-sm btn-ghost" onclick="biasMarkBias('${top.artistId}','${top.memberId}')">Mark as ${esc(top.releaseTitle)} bias</button></div>`; }
  }
  root.innerHTML = h;
}
async function biasMarkBias(artistId, memberId) {
  const a = getArtist(artistId); if (!a) return;
  (a.members || []).forEach(m => { m.favorite = m.id === memberId; });
  await saveDb(); renderBiasView(); toast('Bias set');
}

function biasGroups() {
  const b = biasData(), on = new Set(b.groups), k = kpopArtists();
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="modal-title">Groups in the Bias Duel</div>
    <div class="rc-dim" style="font-size:12px;margin:-8px 0 12px;">Artists tagged K-pop. Switching a group off hides its members; their duels are kept for when you switch it back on.</div>
    <div class="bias-groups">${k.length ? k.map(a => { const n = biasCurrent(a).length; return `<label class="rc-cat">
      <input type="checkbox" value="${a.id}" ${on.has(a.id) ? 'checked' : ''}><span><b>${esc(a.name)}</b><em>${n ? `${n} current member${n === 1 ? '' : 's'}` : 'No members yet'}</em></span>
      <button class="btn btn-sm btn-ghost" onclick="event.preventDefault();closeModal();wdFill('${a.id}')"><i class="ti ti-database-import"></i> ${n ? 'Update' : 'Fill'}</button></label>`; }).join('')
      : '<div class="rc-dim">No artists are tagged K-pop yet.</div>'}</div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="biasSaveGroups()">Save</button></div></div></div>`;
}
async function biasSaveGroups() {
  biasData().groups = [...document.querySelectorAll('.bias-groups input:checked')].map(i => i.value);
  biasPool(); await saveDb(); closeModal(); renderBiasView();
}

function biasStart() {
  const pool = biasPool();
  _duel = { bias: true, pair: null, skipped: new Set(), busy: false };
  _duel.pair = DC.pickPair(pool, Math.random, _duel.skipped);
  if (!_duel.pair) { toast('Need at least 2 members'); _duel = null; return; }
  document.addEventListener('keydown', duelKeys, true);
  document.documentElement.classList.add('duel-open');
  renderDuel();
}

function biasSnapshotNow() {
  const pool = biasPool(), tiers = DC.computeTiers(pool);
  return { at: new Date().toISOString(), duels: (pool.history || []).length,
    ranking: DC.ranked(pool).map(s => ({ artistId: s.artistId, memberId: s.memberId, name: s.title, group: s.releaseTitle, image: s.cover, rating: Math.round(s.rating), tier: tiers.state !== 'hidden' ? tiers.byId.get(s.id) || null : null })) };
}
async function biasReset() {
  if (!confirm('Start the Bias Duel over? Your current ranking is saved to History first.')) return;
  const b = biasData();
  b.snapshots.unshift(biasSnapshotNow());
  b.pool.history = []; DC.recompute(b.pool);
  await saveDb(); renderBiasView(); toast('Ranking saved to History · fresh start');
}
function biasHistory(i) {
  const b = biasData(), fmt = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const body = i == null
    ? `<div class="bias-hist">${b.snapshots.map((s, k) => `<div class="bias-hist-row" onclick="biasHistory(${k})"><b>Bias ranking · ${fmt(s.at)}</b><span>${s.ranking.length} members · ${s.duels} duels · #1 ${esc(s.ranking[0]?.name || '—')}</span></div>`).join('')}</div>`
    : `<div class="rc-dim" style="font-size:12px;margin:-8px 0 12px;">${fmt(b.snapshots[i].at)} · ${b.snapshots[i].duels} duels · read-only</div><div class="bias-list">${b.snapshots[i].ranking.map((s, n) => `<div class="bias-row">
        <span class="bias-rank">${n + 1}</span><span class="bias-photo">${s.image ? `<img src="${esc(s.image)}" alt="" onerror="this.remove()">` : '<i class="ti ti-user"></i>'}</span>
        <div class="bias-info"><div class="bias-name">${esc(s.name)}</div><div class="bias-group">${esc(s.group)}</div></div>${s.tier ? tierBadge(s.tier) : ''}</div>`).join('')}</div>`;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal" style="max-width:560px;">
    <div class="modal-title">${i == null ? 'History' : `Bias ranking · ${fmt(b.snapshots[i].at)}`}</div>${body}
    <div class="form-actions">${i == null ? '' : '<button class="btn" onclick="biasHistory()">Back</button>'}<button class="btn" onclick="closeModal()">Close</button></div></div></div>`;
}

// ─── Share: top 10 as a 1080 px PNG, no app branding ─────────────────────────
async function biasShare() {
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal" style="max-width:640px;">
    <div class="share-preview-wrap" id="bias-share-wrap"><div class="search-loading">Building card…</div></div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Close</button>
      <button class="btn btn-sm btn-ghost" onclick="biasShareSave()"><i class="ti ti-device-floppy"></i> Save</button>
      <button class="btn btn-accent btn-sm" onclick="copyShareCard()"><i class="ti ti-copy"></i> Copy</button></div></div></div>`;
  await loadShareFonts();
  const top = DC.ranked(biasPool()).slice(0, 10), C = SHARE_C, W = 1080, PAD = 72, ROW = 104;
  const H = PAD + 150 + top.length * ROW + PAD - 20;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.text2; ctx.font = '400 22px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
  ctx.fillText('MY BIAS RANKING', PAD, PAD + 30);
  ctx.fillStyle = C.text; ctx.font = '700 56px "Schibsted Grotesk", sans-serif'; ctx.fillText('Top ' + top.length, PAD, PAD + 96);
  let y = PAD + 140;
  ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
  const imgs = await Promise.all(top.map(s => shareImg(s.cover)));   // via main: no tainted canvas
  top.forEach((s, i) => {
    const ry = y + 14 + i * ROW, S = 80;
    ctx.fillStyle = i === 0 ? C.accent : C.text2; ctx.font = '500 30px "JetBrains Mono", monospace'; ctx.textAlign = 'right';
    ctx.fillText(String(i + 1), PAD + 44, ry + 52);
    const ix = PAD + 68;
    ctx.save(); roundedRectPath(ctx, ix, ry, S, S, 6); ctx.clip();
    const im = imgs[i];
    if (im) { const sz = Math.min(im.width, im.height), sy = im.height > im.width ? Math.min((im.height - sz) * 0.15, im.height - sz) : 0; ctx.drawImage(im, (im.width - sz) / 2, sy, sz, sz, ix, ry, S, S); }
    else { ctx.fillStyle = C.bg3; ctx.fillRect(ix, ry, S, S); }
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = C.text; ctx.font = '600 36px "Schibsted Grotesk", sans-serif'; ctx.fillText(wrapText(ctx, s.title, W - PAD - ix - 110, 1)[0] || s.title, ix + S + 28, ry + 38);
    ctx.fillStyle = C.text2; ctx.font = '400 24px "Instrument Sans", sans-serif'; ctx.fillText(s.releaseTitle, ix + S + 28, ry + 72);
  });
  _shareCardDataUrl = cv.toDataURL('image/png');
  const w = document.getElementById('bias-share-wrap'); if (w) w.innerHTML = `<img src="${_shareCardDataUrl}" alt="" style="width:100%;display:block;">`;
}
async function biasShareSave() { if (!_shareCardDataUrl) return; const r = await window.api.saveImage(_shareCardDataUrl, 'bias-ranking-top10.png'); if (r.ok) toast('Saved'); }
