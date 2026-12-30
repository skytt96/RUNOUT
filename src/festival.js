/* RUNOUT — Festival planner UI. Classic script sharing the page's globals
   (db, settings, state, esc, uid, toast, saveDb, render, …). Logic lives in
   fest-core.js (window.FestCore). Loaded before the main inline script, so
   nothing here runs at load time except constant definitions. */

const FC = window.FestCore;
function fdebounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const FEST_PRI = ['must', 'want', 'maybe', 'skip'];
const PPM = 1.25; // planner grid pixels per minute (75 px per hour)

// ─── Data helpers ─────────────────────────────────────────────────────────────
function getFest(id) { return (db.festivals || []).find(f => f.id === id); }
function festActs(fid) { return (db.festivalActs || []).filter(a => a.festivalId === fid); }
function festSlots(fid) { return (db.festivalSlots || []).filter(s => s.festivalId === fid); }
function festBlocks(fid) { return (db.festivalBlocks || []).filter(b => b.festivalId === fid); }
function getAct(id) { return (db.festivalActs || []).find(a => a.id === id); }
function getSlot(id) { return (db.festivalSlots || []).find(s => s.id === id); }
function reviewFor(slotId) { return (db.setReviews || []).find(r => r.slotId === slotId); }
function stageName(f, id) { return (f.stages || []).find(s => s.id === id)?.name || 'Stage TBA'; }
// Gig acts (they have a role) also find their artist by Spotify/Deezer link or exact
// name, so a gig picks up an artist you add to the library later.
function actArtist(act) {
  if (!act) return null;
  if (act.artistId) return getArtist(act.artistId);
  if (!act.role) return null;
  return db.artists.find(a => act.spotifyId && a.spotifyId === act.spotifyId) || db.artists.find(a => FC.normName(a.name) === FC.normName(act.name)) || null;
}
// A review belongs to a festival set or to an act at a gig
function reviewAct(id) { const s = getSlot(id); return s ? getAct(s.actId) : gigActById(id); }
function actImage(act) { return act?.image || actArtist(act)?.image || ''; }
function actSpotifyId(act) { return act?.spotifyId || actArtist(act)?.spotifyId || ''; }
function actScore(act) { const a = actArtist(act); return a ? artistAvg(a.id) : null; }
function festDateRange(f) {
  if (!f.startDate) return 'No dates yet';
  const a = FC.dayLabel(f.startDate), b = FC.dayLabel(f.endDate || f.startDate);
  return `${a} – ${b} ${(f.endDate || f.startDate).slice(0, 4)}`;
}
function slotTimeLabel(sl) { return sl.start ? `${sl.start}${sl.end ? '–' + sl.end : ''}` : 'Time TBA'; }
function actSlotSummary(f, act) {
  const sl = festSlots(f.id).filter(s => s.actId === act.id && !s.cancelled)
    .sort((x, y) => (x.day || '').localeCompare(y.day || '') || (FC.dayMin(x.start, f) - FC.dayMin(y.start, f)));
  if (!sl.length) return 'No time yet';
  return sl.map(s => `${FC.dayLabel(s.day).split(' ')[0]} ${s.start || 'time TBA'} · ${stageName(f, s.stageId)}`).join('  /  ');
}
function priTag(p) { return p && p !== 'unset' ? `<span class="pri-tag pri-${p}">${FC.PRI_LABEL[p]}</span>` : ''; }

// ─── Navigation ──────────────────────────────────────────────────────────────
function goFestival(id, tab) {
  state.festivalId = id; state.gigId = null; state.tab = 'festivals'; state.artistId = null; state.albumId = null; state.memberId = null;
  state.festTab = tab || state.festTab || 'lineup';
  const f = getFest(id);
  const days = f ? FC.musicDays(f) : [];
  if (!days.includes(state.festDay)) state.festDay = days[0] || null;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.tab === 'festivals'));
  render();
}
function setFestTab(t) { state.festTab = t; render(); }
function setFestDay(d) { const y = window.scrollY; state.festDay = d; renderFestivalView(); window.scrollTo(0, y); }

// ─── Festival settings modal (create / edit) ─────────────────────────────────
let _fm = null; // working copy

function openFestivalModal(id) {
  const f = id ? getFest(id) : null;
  _fm = f ? JSON.parse(JSON.stringify(f)) : {
    id: null, name: '', startDate: '', endDate: '', musicDays: [], dayStartsAt: '06:00',
    walkDefaultMin: 10, breakMinGapMin: 45, stages: [{ id: uid(), name: '' }], walkOverrides: []
  };
  renderFestivalModal();
}

function fmField(k, v) { _fm[k] = v; }
function fmDatesChanged() {
  _fm.startDate = document.getElementById('fm-start').value;
  _fm.endDate = document.getElementById('fm-end').value || _fm.startDate;
  if (_fm.endDate && _fm.startDate && _fm.endDate < _fm.startDate) _fm.endDate = _fm.startDate;
  const all = FC.festDates(_fm);
  _fm.musicDays = (_fm.musicDays || []).filter(d => all.includes(d));
  renderFestivalModal();
}
function fmToggleDay(d) {
  const all = FC.festDates(_fm);
  let md = (_fm.musicDays || []).length ? [..._fm.musicDays] : [...all];
  md = md.includes(d) ? md.filter(x => x !== d) : [...md, d];
  _fm.musicDays = md.length === all.length ? [] : md.sort();
  renderFestivalModal();
}
function fmStage(i, v) { _fm.stages[i].name = v; }
function fmAddStage() { if (_fm.stages.length >= 10) return toast('Up to 10 stages'); _fm.stages.push({ id: uid(), name: '' }); renderFestivalModal(); setTimeout(() => document.getElementById('fm-stage-' + (_fm.stages.length - 1))?.focus(), 0); }
function fmMoveStage(i, d) { const j = i + d; if (j < 0 || j >= _fm.stages.length) return; const s = _fm.stages; [s[i], s[j]] = [s[j], s[i]]; renderFestivalModal(); }
function fmRemoveStage(i) {
  const st = _fm.stages[i];
  const used = _fm.id && festSlots(_fm.id).some(s => s.stageId === st.id);
  if (used && !confirm(`Sets are scheduled on ${st.name || 'this stage'}. Remove it? Those sets keep their times but lose their stage.`)) return;
  _fm.stages.splice(i, 1);
  _fm.walkOverrides = (_fm.walkOverrides || []).filter(w => w.stageA !== st.id && w.stageB !== st.id);
  renderFestivalModal();
}
function fmAddWalk() {
  const st = _fm.stages.filter(s => s.name.trim());
  if (st.length < 2) return toast('Add at least two named stages first');
  _fm.walkOverrides = _fm.walkOverrides || [];
  _fm.walkOverrides.push({ stageA: st[0].id, stageB: st[1].id, min: 20 });
  renderFestivalModal();
}
function fmWalk(i, k, v) { _fm.walkOverrides[i][k] = k === 'min' ? Math.max(0, parseInt(v, 10) || 0) : v; }
function fmRemoveWalk(i) { _fm.walkOverrides.splice(i, 1); renderFestivalModal(); }

function renderFestivalModal() {
  const f = _fm, all = FC.festDates(f), md = FC.musicDays(f);
  const named = f.stages.filter(s => s.name.trim());
  const stageOpts = sel => named.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:620px;">
      <div class="modal-title">${f.id ? 'Festival settings' : 'New festival'}</div>
      <div class="form-row"><label class="form-label">Name</label><input type="text" id="fm-name" value="${esc(f.name)}" placeholder="e.g. Roskilde Festival 2027" oninput="fmField('name',this.value)"></div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">First day</label><input type="date" id="fm-start" value="${esc(f.startDate)}" onchange="fmDatesChanged()"></div>
        <div class="form-row"><label class="form-label">Last day</label><input type="date" id="fm-end" value="${esc(f.endDate)}" onchange="fmDatesChanged()"></div>
      </div>
      ${all.length ? `<div class="form-row"><label class="form-label">Days with music</label>
        <div class="fm-days">${all.map(d => `<button type="button" class="pick-chip ${md.includes(d) ? 'on' : ''}" onclick="fmToggleDay('${d}')">${FC.dayLabel(d)}</button>`).join('')}</div>
        <div class="form-hint">Only these days show in the planner, review and exports.</div></div>` : ''}
      <div class="form-row"><label class="form-label">Stages · ${f.stages.length} of 10, in the order you want them as columns</label>
        <div class="fm-stages">${f.stages.map((s, i) => `<div class="fm-stage-row">
          <input type="text" id="fm-stage-${i}" value="${esc(s.name)}" placeholder="Stage name" oninput="fmStage(${i},this.value)">
          <button class="icon-btn" title="Move up" onclick="fmMoveStage(${i},-1)" ${i === 0 ? 'disabled' : ''}><i class="ti ti-arrow-up"></i></button>
          <button class="icon-btn" title="Move down" onclick="fmMoveStage(${i},1)" ${i === f.stages.length - 1 ? 'disabled' : ''}><i class="ti ti-arrow-down"></i></button>
          <button class="icon-btn" title="Remove" onclick="fmRemoveStage(${i})"><i class="ti ti-x"></i></button></div>`).join('')}</div>
        ${f.stages.length < 10 ? `<button class="btn btn-sm btn-ghost" style="margin-top:6px;" onclick="fmAddStage()"><i class="ti ti-plus"></i> Stage</button>` : ''}
      </div>
      <div class="fm-grid3">
        <div class="form-row"><label class="form-label">Walk between stages</label><div class="fm-unit"><input type="number" min="0" max="60" value="${f.walkDefaultMin}" oninput="fmField('walkDefaultMin',Math.max(0,parseInt(this.value,10)||0))"><span>min</span></div></div>
        <div class="form-row"><label class="form-label">Show breaks from</label><div class="fm-unit"><input type="number" min="15" max="240" step="5" value="${f.breakMinGapMin}" oninput="fmField('breakMinGapMin',Math.max(15,parseInt(this.value,10)||45))"><span>min</span></div></div>
        <div class="form-row"><label class="form-label">Day starts at</label><input type="time" value="${esc(f.dayStartsAt)}" onchange="fmField('dayStartsAt',this.value||'06:00')"></div>
      </div>
      <div class="form-hint" style="margin-top:-6px;margin-bottom:12px;">Sets before "day starts at" belong to the night before, so a 01:30 set stays on Friday.</div>
      <div class="form-row"><label class="form-label">Longer walks</label>
        ${(f.walkOverrides || []).map((w, i) => `<div class="fm-walk-row">
          <select onchange="fmWalk(${i},'stageA',this.value)">${stageOpts(w.stageA)}</select><span>↔</span>
          <select onchange="fmWalk(${i},'stageB',this.value)">${stageOpts(w.stageB)}</select>
          <div class="fm-unit"><input type="number" min="0" max="90" value="${w.min}" oninput="fmWalk(${i},'min',this.value)"><span>min</span></div>
          <button class="icon-btn" onclick="fmRemoveWalk(${i})"><i class="ti ti-x"></i></button></div>`).join('') || '<div class="form-hint">None. Add one for stages far apart.</div>'}
        <button class="btn btn-sm btn-ghost" style="margin-top:6px;" onclick="fmAddWalk()"><i class="ti ti-plus"></i> Walk time</button>
      </div>
      <div class="form-actions" style="justify-content:space-between;">
        <div>${f.id ? `<button class="btn btn-sm btn-danger" onclick="deleteFestival('${f.id}')"><i class="ti ti-trash"></i> Delete festival</button>` : ''}</div>
        <div style="display:flex;gap:8px;"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveFestival()">${f.id ? 'Save' : 'Create'}</button></div>
      </div>
    </div></div>`;
}

async function saveFestival() {
  const f = _fm;
  f.name = (document.getElementById('fm-name').value || '').trim();
  if (!f.name) return toast('Give the festival a name');
  if (!f.startDate) return toast('Set the first day');
  if (!f.endDate) f.endDate = f.startDate;
  f.stages = f.stages.map(s => ({ ...s, name: s.name.trim() })).filter(s => s.name);
  const names = f.stages.map(s => s.name.toLowerCase());
  if (new Set(names).size !== names.length) return toast('Two stages have the same name');
  f.walkOverrides = (f.walkOverrides || []).filter(w => w.stageA !== w.stageB && f.stages.some(s => s.id === w.stageA) && f.stages.some(s => s.id === w.stageB));
  db.festivals = db.festivals || [];
  if (f.id) {
    const i = db.festivals.findIndex(x => x.id === f.id);
    db.festivals[i] = { ...db.festivals[i], ...f };
    // slots on removed stages lose their stage; slots on non-music days stay but are hidden
    const ids = new Set(f.stages.map(s => s.id));
    festSlots(f.id).forEach(s => { if (s.stageId && !ids.has(s.stageId)) s.stageId = null; });
  } else {
    f.id = uid(); f.createdAt = new Date().toISOString();
    db.festivals.push(f);
  }
  await saveDb(); closeModal();
  goFestival(f.id, getFest(f.id) && festActs(f.id).length ? state.festTab : 'lineup');
  toast('Saved');
}

async function deleteFestival(id) {
  const f = getFest(id); if (!f) return;
  const slotIds = new Set(festSlots(id).map(s => s.id));
  const nRev = (db.setReviews || []).filter(r => slotIds.has(r.slotId)).length;
  if (!confirm(`Delete ${f.name}? This removes ${festActs(id).length} acts, ${slotIds.size} sets${nRev ? ` and ${nRev} set reviews` : ''}. Your library artists are not touched.`)) return;
  db.festivals = db.festivals.filter(x => x.id !== id);
  db.festivalActs = db.festivalActs.filter(x => x.festivalId !== id);
  db.festivalSlots = db.festivalSlots.filter(x => x.festivalId !== id);
  db.festivalBlocks = db.festivalBlocks.filter(x => x.festivalId !== id);
  db.setReviews = db.setReviews.filter(r => !slotIds.has(r.slotId));
  await saveDb(); closeModal();
  state.festivalId = null; switchTab('festivals');
}

// ─── Festival page ───────────────────────────────────────────────────────────
function renderFestivalView() {
  const root = document.getElementById('view-root');
  const f = getFest(state.festivalId);
  if (!f) { state.festivalId = null; return renderLiveView(); }
  const tab = state.festTab || 'lineup';
  const nActs = festActs(f.id).length, nSlots = festSlots(f.id).filter(s => !s.cancelled).length;
  const nPlanned = festSlots(f.id).filter(s => s.planned && !s.cancelled).length;
  const days = FC.musicDays(f);
  if (!days.includes(state.festDay)) state.festDay = days[0] || null;
  root.innerHTML = `<div class="page-header">
      <div>
        <div class="fest-eyebrow">${esc(festDateRange(f))} · ${f.stages.length} stage${f.stages.length !== 1 ? 's' : ''} · ${days.length} music day${days.length !== 1 ? 's' : ''}</div>
        <div class="page-title">${esc(f.name)}</div>
      </div>
      <div class="page-actions">
        <button class="btn btn-sm btn-ghost" onclick="openRecapShare('${f.id}')"><i class="ti ti-share"></i> Recap</button>
        <button class="btn btn-sm btn-ghost" onclick="openFestivalModal('${f.id}')"><i class="ti ti-settings"></i> Settings</button>
        <button class="btn btn-sm btn-accent" onclick="openExportModal('${f.id}')"><i class="ti ti-download"></i> Export</button>
      </div>
    </div>
    <div class="sub-tabs">
      <div class="sub-tab ${tab === 'lineup' ? 'active' : ''}" onclick="setFestTab('lineup')">Lineup <span class="sub-tab-n">${nActs}</span></div>
      <div class="sub-tab ${tab === 'timetable' ? 'active' : ''}" onclick="setFestTab('timetable')">Timetable <span class="sub-tab-n">${nSlots}</span></div>
      <div class="sub-tab ${tab === 'planner' ? 'active' : ''}" onclick="setFestTab('planner')">Planner <span class="sub-tab-n">${nPlanned}</span></div>
      <div class="sub-tab ${tab === 'review' ? 'active' : ''}" onclick="setFestTab('review')">Review</div>
    </div>
    <div id="fest-tab-content"></div>`;
  const c = document.getElementById('fest-tab-content');
  if (tab === 'lineup') c.innerHTML = renderLineup(f);
  else if (tab === 'timetable') c.innerHTML = renderTimetable(f);
  else if (tab === 'planner') { c.innerHTML = renderPlanner(f); afterPlannerRender(); }
  else c.innerHTML = renderReview(f);
}
function rerenderFest() { if (state.gigId) return rerenderGig(); const y = window.scrollY; renderFestivalView(); window.scrollTo(0, y); }

function daySeg(f, onPick, cur, extra) {
  return `<div class="seg fest-days">${FC.musicDays(f).map(d =>
    `<button class="seg-btn ${d === cur ? 'on' : ''}" onclick="${onPick}('${d}')">${FC.dayLabel(d)}${extra ? extra(d) : ''}</button>`).join('')}</div>`;
}

// ─── Lineup ──────────────────────────────────────────────────────────────────
let lineupFilter = { pri: 'all', sort: 'priority', q: '' };

function renderLineup(f) {
  const acts = festActs(f.id);
  const counts = { all: acts.length, unset: 0 }; FEST_PRI.forEach(p => counts[p] = 0);
  acts.forEach(a => counts[a.priority || 'unset']++);
  let list = acts.filter(a => lineupFilter.pri === 'all' || (a.priority || 'unset') === lineupFilter.pri);
  if (lineupFilter.q) { const q = lineupFilter.q.toLowerCase(); list = list.filter(a => a.name.toLowerCase().includes(q)); }
  const sc = a => actScore(a);
  list.sort((x, y) => lineupFilter.sort === 'name' ? x.name.localeCompare(y.name)
    : lineupFilter.sort === 'score' ? ((sc(y) ?? -1) - (sc(x) ?? -1)) || x.name.localeCompare(y.name)
    : (FC.PRI_RANK[x.priority || 'unset'] - FC.PRI_RANK[y.priority || 'unset']) || ((sc(y) ?? -1) - (sc(x) ?? -1)) || x.name.localeCompare(y.name));
  const chip = (k, l) => `<button class="seg-btn ${lineupFilter.pri === k ? 'on' : ''}" onclick="lineupFilter.pri='${k}';rerenderFest()">${l} <span class="seg-n">${counts[k] || 0}</span></button>`;
  let h = `<div class="lineup-add">
      <input type="search" id="la-q" placeholder="Add an act — search ${catName()} or your library" onkeydown="if(event.key==='Enter')lineupSearch()" oninput="lineupLocalHints()">
      <button class="btn btn-accent" onclick="lineupSearch()"><i class="ti ti-search"></i> Search</button>
      <button class="btn" onclick="openLineupPaste('${f.id}')" title="Paste a whole lineup announcement"><i class="ti ti-clipboard-text"></i> Paste lineup</button>
    </div>
    <div id="la-results"></div>
    <div class="filter-bar" style="margin-top:16px;">
      <div class="seg">${chip('all', 'All')}${chip('must', 'Must')}${chip('want', 'Want')}${chip('maybe', 'Maybe')}${chip('skip', 'Skip')}${chip('unset', 'Unsorted')}</div>
      <input type="search" placeholder="Filter…" value="${esc(lineupFilter.q)}" oninput="lineupFilter.q=this.value;debouncedLineup()" style="max-width:180px;">
      <select onchange="lineupFilter.sort=this.value;rerenderFest()">
        <option value="priority" ${lineupFilter.sort === 'priority' ? 'selected' : ''}>Sort: priority</option>
        <option value="score" ${lineupFilter.sort === 'score' ? 'selected' : ''}>Sort: your score</option>
        <option value="name" ${lineupFilter.sort === 'name' ? 'selected' : ''}>Sort: name</option>
      </select>
    </div>`;
  if (!acts.length) return h + `<div class="empty-state"><i class="ti ti-users"></i><p>No acts yet. Search above as the festival announces names.</p></div>`;
  h += `<div class="lineup-list" id="lineup-list">${list.map(a => lineupRow(f, a)).join('') || '<div class="empty-state"><p>No acts match.</p></div>'}</div>`;
  return h;
}
const debouncedLineup = fdebounce(() => { const el = document.getElementById('lineup-list'); const f = getFest(state.festivalId); if (el && f) { const y = window.scrollY; renderFestivalView(); window.scrollTo(0, y); const i = document.querySelector('.filter-bar input[type=search]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } }, 200);

function lineupRow(f, a) {
  const img = actImage(a), art = actArtist(a), score = actScore(a), sp = actSpotifyId(a);
  const pri = a.priority || 'unset';
  return `<div class="lineup-row">
    <div class="lineup-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i class="ti ti-microphone-2"></i></div>
    <div class="lineup-main">
      <div class="lineup-name">${esc(a.name)}${art ? ` <span class="lineup-lib" title="Open ${esc(art.name)} in your library" onclick="goArtist('${art.id}')"><i class="ti ti-vinyl"></i> ${FC.normName(art.name) === FC.normName(a.name) ? 'in library' : esc(art.name)}</span>` : ''}</div>
      <div class="lineup-meta">${esc(actSlotSummary(f, a))}${a.notes ? ' · ' + esc(a.notes) : ''}</div>
    </div>
    <div class="lineup-score" title="Your album average">${score != null ? fmtScore(score) : ''}</div>
    <div class="seg pri-seg">${FEST_PRI.map(p => `<button class="seg-btn pri-btn-${p} ${pri === p ? 'on' : ''}" onclick="setActPriority('${a.id}','${p}')">${FC.PRI_LABEL[p]}</button>`).join('')}</div>
    <div class="lineup-actions">
      ${sp ? srcOpenBtn('artist', sp) : ''}
      <button class="icon-btn" title="Edit" onclick="openActModal('${a.id}')"><i class="ti ti-edit"></i></button>
    </div>
  </div>`;
}

async function setActPriority(id, p) {
  const a = getAct(id); if (!a) return;
  a.priority = a.priority === p ? 'unset' : p;
  await saveDb(); rerenderFest();
}

function lineupLocalHints() {
  const q = document.getElementById('la-q').value.trim().toLowerCase();
  const el = document.getElementById('la-results');
  if (!q) { el.innerHTML = ''; return; }
  const f = getFest(state.festivalId);
  const lib = db.artists.filter(a => a.name.toLowerCase().includes(q)).slice(0, 5);
  el.innerHTML = lineupResultsHtml(f, lib, null, document.getElementById('la-q').value.trim());
}
async function lineupSearch() {
  const raw = document.getElementById('la-q').value.trim(); if (!raw) return;
  const q = raw.toLowerCase(), f = getFest(state.festivalId);
  const el = document.getElementById('la-results');
  const lib = db.artists.filter(a => a.name.toLowerCase().includes(q)).slice(0, 5);
  el.innerHTML = lineupResultsHtml(f, lib, 'loading', raw);
  const r = await window.api.spotifySearchArtist(raw);
  const sp = r.ok ? r.data : [];
  if (!r.ok) toast(r.error || catName()+' search failed');
  window._laSpotify = sp;
  el.innerHTML = lineupResultsHtml(f, lib, sp, raw);
}
function lineupResultsHtml(f, lib, sp, raw) {
  const have = festActs(f.id);
  const libRows = lib.map(a => {
    const dup = have.some(x => x.artistId === a.id);
    return `<div class="spotify-result ${dup ? 'is-dup' : ''}" onclick="${dup ? '' : `addActFromLibrary('${a.id}')`}">
      <div class="sr-thumb round">${a.image ? `<img src="${esc(a.image)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
      <div class="sr-info"><div class="sr-title">${esc(a.name)}</div><div class="sr-meta">In your library${artistAvg(a.id) != null ? ' · ' + fmtScore(artistAvg(a.id)) + ' avg' : ''}${dup ? ' · already in lineup' : ''}</div></div>
      ${dup ? '' : '<i class="ti ti-plus sr-add"></i>'}</div>`;
  }).join('');
  const spRows = sp === 'loading' ? `<div class="search-loading">Searching ${catName()}…</div>` : (sp || []).map((x, i) => {
    const dup = have.some(a => actSpotifyId(a) === x.spotifyId);
    return `<div class="spotify-result ${dup ? 'is-dup' : ''}" onclick="${dup ? '' : `addActFromSpotify(${i})`}">
      <div class="sr-thumb round">${x.imageMd ? `<img src="${esc(x.imageMd)}" alt="">` : '<i class="ti ti-user"></i>'}</div>
      <div class="sr-info"><div class="sr-title">${esc(x.name)}</div><div class="sr-meta">${catName()}${(x.genres || []).length ? ' · ' + esc(x.genres.slice(0, 2).join(', ')) : ''}${dup ? ' · already in lineup' : ''}</div></div>
      ${dup ? '' : '<i class="ti ti-plus sr-add"></i>'}</div>`;
  }).join('');
  const plain = `<div class="spotify-result" onclick="addActPlain()"><div class="sr-thumb"><i class="ti ti-letter-case"></i></div>
    <div class="sr-info"><div class="sr-title">Add "${esc(raw)}" as a plain name</div><div class="sr-meta">No ${catName()} link — you can link it later</div></div><i class="ti ti-plus sr-add"></i></div>`;
  return `<div class="spotify-results la-results">${libRows}${spRows}${plain}</div>`;
}
function newAct(f, fields) {
  return { id: uid(), festivalId: f.id, name: '', artistId: null, spotifyId: null, image: '', priority: 'unset', notes: '', createdAt: new Date().toISOString(), ...fields };
}
async function addActFromLibrary(artistId) {
  const f = getFest(state.festivalId), a = getArtist(artistId);
  db.festivalActs.push(newAct(f, { name: a.name, artistId: a.id, spotifyId: a.spotifyId || null, image: '' }));
  await saveDb(); toast(`Added ${a.name}`); rerenderFest(); document.getElementById('la-q')?.focus();
}
async function addActFromSpotify(i) {
  const f = getFest(state.festivalId), x = (window._laSpotify || [])[i]; if (!x) return;
  const lib = db.artists.find(a => a.spotifyId === x.spotifyId)
    || db.artists.find(a => !a.spotifyId && FC.normName(a.name) === FC.normName(x.name));
  db.festivalActs.push(newAct(f, { name: x.name, spotifyId: x.spotifyId, image: x.imageMd || x.image || '', artistId: lib ? lib.id : null }));
  await saveDb(); toast(`Added ${x.name}${lib ? ' (linked to your library)' : ''}`); rerenderFest(); document.getElementById('la-q')?.focus();
}
async function addActPlain() {
  const f = getFest(state.festivalId), name = document.getElementById('la-q').value.trim(); if (!name) return;
  if (festActs(f.id).some(a => FC.normName(a.name) === FC.normName(name)) && !confirm(`${name} is already in the lineup. Add another?`)) return;
  db.festivalActs.push(newAct(f, { name }));
  await saveDb(); toast(`Added ${name}`); rerenderFest(); document.getElementById('la-q')?.focus();
}

// Act edit modal: rename, notes, link to library artist, delete
function openActModal(id) {
  const a = getAct(id); if (!a) return;
  const f = getFest(a.festivalId);
  const n = festSlots(f.id).filter(s => s.actId === id).length;
  const libOpts = [...db.artists].sort((x, y) => x.name.localeCompare(y.name))
    .map(x => `<option value="${x.id}" ${x.id === a.artistId ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">Edit act</div>
      <div class="form-row"><label class="form-label">Name</label><input type="text" id="am-name" value="${esc(a.name)}"></div>
      <div class="form-row"><label class="form-label">Library artist</label>
        <select id="am-artist"><option value="">Not linked</option>${libOpts}</select>
        <div class="form-hint">Linked acts show your score, and their reviews appear on the artist's Live tab.</div></div>
      <div class="form-row"><label class="form-label">Notes</label><input type="text" id="am-notes" value="${esc(a.notes || '')}" placeholder="e.g. new album out in May"></div>
      <div class="form-actions" style="justify-content:space-between;">
        <button class="btn btn-sm btn-danger" onclick="deleteAct('${a.id}')"><i class="ti ti-trash"></i> Remove${n ? ` (and ${n} set${n !== 1 ? 's' : ''})` : ''}</button>
        <div style="display:flex;gap:8px;"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveAct('${a.id}')">Save</button></div>
      </div>
    </div></div>`;
}
async function saveAct(id) {
  const a = getAct(id); if (!a) return;
  a.name = document.getElementById('am-name').value.trim() || a.name;
  a.artistId = document.getElementById('am-artist').value || null;
  a.notes = document.getElementById('am-notes').value.trim();
  const art = actArtist(a); if (art && !a.spotifyId && art.spotifyId) a.spotifyId = art.spotifyId;
  await saveDb(); closeModal(); rerenderFest();
}
async function deleteAct(id) {
  const a = getAct(id); if (!a) return;
  const slots = db.festivalSlots.filter(s => s.actId === id), ids = new Set(slots.map(s => s.id));
  const nRev = db.setReviews.filter(r => ids.has(r.slotId)).length;
  if (nRev && !confirm(`${a.name} has ${nRev} set review${nRev !== 1 ? 's' : ''}. Remove the act and its reviews?`)) return;
  db.festivalActs = db.festivalActs.filter(x => x.id !== id);
  db.festivalSlots = db.festivalSlots.filter(s => s.actId !== id);
  db.setReviews = db.setReviews.filter(r => !ids.has(r.slotId));
  await saveDb(); closeModal(); rerenderFest();
}

// ─── Timetable ───────────────────────────────────────────────────────────────
function sortSlots(f, list) {
  return list.sort((x, y) => (x.day || '').localeCompare(y.day || '') || ((FC.dayMin(x.start, f) ?? 9999) - (FC.dayMin(y.start, f) ?? 9999)) || stageOrder(f, x.stageId) - stageOrder(f, y.stageId));
}
function stageOrder(f, id) { const i = f.stages.findIndex(s => s.id === id); return i < 0 ? 99 : i; }

function renderTimetable(f) {
  const acts = festActs(f.id).sort((a, b) => a.name.localeCompare(b.name));
  const days = FC.musicDays(f);
  if (!acts.length) return `<div class="empty-state"><i class="ti ti-users"></i><p>Add acts on the Lineup tab first, or paste a whole timetable and create the acts from it.</p><button class="btn btn-accent" style="margin-top:12px;" onclick="openPasteModal()"><i class="ti ti-clipboard-text"></i> Paste timetable</button></div>`;
  const opt = (arr, sel, v, l) => arr.map(x => `<option value="${esc(v(x))}" ${v(x) === sel ? 'selected' : ''}>${esc(l(x))}</option>`).join('');
  const last = window._ttLast || {};
  let h = `<div class="tt-add">
      <select id="tt-day">${opt(days, last.day || state.festDay, d => d, d => FC.dayLabel(d))}</select>
      <select id="tt-stage"><option value="">Stage TBA</option>${opt(f.stages, last.stageId, s => s.id, s => s.name)}</select>
      <select id="tt-act"><option value="">Act…</option>${opt(acts, '', a => a.id, a => a.name)}</select>
      <input type="text" id="tt-start" placeholder="Start" maxlength="5" title="Leave empty if the time isn't out yet">
      <span class="tt-dash">–</span>
      <input type="text" id="tt-end" placeholder="End" maxlength="5" onkeydown="if(event.key==='Enter')addSlotFromForm()">
      <button class="btn btn-accent btn-sm" onclick="addSlotFromForm()"><i class="ti ti-plus"></i> Add</button>
      <button class="btn btn-sm btn-ghost" onclick="openPasteModal()"><i class="ti ti-clipboard-text"></i> Paste timetable</button>
    </div>`;
  const all = festSlots(f.id);
  const byDay = d => sortSlots(f, all.filter(s => s.day === d));
  for (const d of days) {
    const list = byDay(d);
    h += `<div class="tt-day"><div class="section-label">${FC.dayLabel(d)} · ${list.length} set${list.length !== 1 ? 's' : ''}</div>`;
    h += list.length ? `<table class="tt-table">${list.map(s => ttRow(f, s)).join('')}</table>` : `<div class="tt-empty">No sets yet.</div>`;
    h += `</div>`;
  }
  const orphans = sortSlots(f, all.filter(s => !days.includes(s.day)));
  if (orphans.length) h += `<div class="tt-day"><div class="section-label">Not on a music day · ${orphans.length}</div><div class="tt-empty" style="margin-bottom:6px;">These sets fall on days you've marked without music. Edit their day or add the day in Settings.</div><table class="tt-table">${orphans.map(s => ttRow(f, s)).join('')}</table></div>`;
  return h;
}
function ttRow(f, s) {
  const a = getAct(s.actId), r = FC.slotRange(s, f);
  return `<tr class="${s.cancelled ? 'is-cancelled' : ''}">
    <td class="tt-time ${s.start ? '' : 'is-tba'}">${esc(slotTimeLabel(s))}${r?.unknownEnd ? ' <span class="tt-flag">end time unknown</span>' : ''}</td>
    <td class="tt-stage ${s.stageId ? '' : 'is-tba'}">${esc(stageName(f, s.stageId))}</td>
    <td class="tt-act">${esc(a?.name || '?')} ${priTag(a?.priority)}${s.cancelled ? ' <span class="tt-flag">Cancelled</span>' : ''}${s.planned && !s.cancelled ? ' <span class="tt-planned">Planned</span>' : ''}</td>
    <td class="tt-actions"><button class="icon-btn" title="Edit" onclick="openSlotModal('${s.id}')"><i class="ti ti-edit"></i></button></td>
  </tr>`;
}

function readTime(id) { const v = document.getElementById(id).value.trim(); return v ? FC.normTime(v) : null; }
async function addSlotFromForm() {
  const f = getFest(state.festivalId);
  const day = document.getElementById('tt-day').value, stageId = document.getElementById('tt-stage').value, actId = document.getElementById('tt-act').value;
  const rawS = document.getElementById('tt-start').value.trim(), rawE = document.getElementById('tt-end').value.trim();
  const start = rawS ? FC.normTime(rawS) : null, end = rawE ? FC.normTime(rawE) : null;
  if (!actId) return toast('Pick an act');
  if (rawS && !start) return toast('Start time looks wrong — use 21:30, or leave it empty for TBA');
  if (!start && rawE) return toast('Add a start time too, or leave both empty');
  if (rawE && !end) return toast('End time looks wrong — use 23:00');
  db.festivalSlots.push({ id: uid(), festivalId: f.id, actId, stageId: stageId || null, day, start, end, planned: false, cancelled: false });
  window._ttLast = { day, stageId };
  await saveDb(); rerenderFest();
  setTimeout(() => document.getElementById('tt-act')?.focus(), 0);
}

function openSlotModal(id) {
  const s = getSlot(id); if (!s) return;
  const f = getFest(s.festivalId), days = FC.festDates(f), md = FC.musicDays(f);
  const acts = festActs(f.id).sort((a, b) => a.name.localeCompare(b.name));
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">Edit set</div>
      <div class="form-row"><label class="form-label">Act</label><select id="sm-act">${acts.map(a => `<option value="${a.id}" ${a.id === s.actId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">Day</label><select id="sm-day">${days.map(d => `<option value="${d}" ${d === s.day ? 'selected' : ''}>${FC.dayLabel(d)}${md.includes(d) ? '' : ' (no music)'}</option>`).join('')}</select></div>
        <div class="form-row"><label class="form-label">Stage</label><select id="sm-stage"><option value="">—</option>${f.stages.map(x => `<option value="${x.id}" ${x.id === s.stageId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      </div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">Start</label><input type="text" id="sm-start" value="${esc(s.start || '')}" maxlength="5" placeholder="TBA"></div>
        <div class="form-row"><label class="form-label">End</label><input type="text" id="sm-end" value="${esc(s.end || '')}" maxlength="5" placeholder="unknown"></div>
      </div>
      <label class="check-row" style="margin:4px 0 8px;"><input type="checkbox" id="sm-cancel" ${s.cancelled ? 'checked' : ''}> Cancelled — greyed out and left out of exports</label>
      <div class="form-actions" style="justify-content:space-between;">
        <button class="btn btn-sm btn-danger" onclick="deleteSlot('${s.id}')"><i class="ti ti-trash"></i> Delete set</button>
        <div style="display:flex;gap:8px;"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveSlot('${s.id}')">Save</button></div>
      </div>
    </div></div>`;
}
async function saveSlot(id) {
  const s = getSlot(id); if (!s) return;
  const rawS = document.getElementById('sm-start').value.trim(), start = rawS ? FC.normTime(rawS) : null;
  const rawE = document.getElementById('sm-end').value.trim(), end = rawE ? FC.normTime(rawE) : null;
  if (rawS && !start) return toast('Start time looks wrong — use 21:30, or leave it empty for TBA');
  if (!start && rawE) return toast('Add a start time too, or leave both empty');
  if (rawE && !end) return toast('End time looks wrong');
  const moved = (s.start || null) !== start || (s.end || null) !== end || s.day !== document.getElementById('sm-day').value;
  s.actId = document.getElementById('sm-act').value; s.day = document.getElementById('sm-day').value;
  s.stageId = document.getElementById('sm-stage').value || null; s.start = start; s.end = end;
  s.cancelled = document.getElementById('sm-cancel').checked;
  if (moved) { s.planFrom = null; s.planTo = null; }
  await saveDb(); closeModal(); rerenderFest();
}
async function deleteSlot(id) {
  const r = reviewFor(id);
  if (r && !confirm('This set has a review. Delete the set and its review?')) return;
  db.festivalSlots = db.festivalSlots.filter(s => s.id !== id);
  db.setReviews = db.setReviews.filter(x => x.slotId !== id);
  await saveDb(); closeModal(); rerenderFest();
}

// Paste-import with preview. Nothing is saved until "Import".
let _paste = null;
function openPasteModal() {
  _paste = { text: '', rows: [], createActs: true, createStages: true };
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:820px;">
      <div class="modal-title">Paste timetable</div>
      <div class="form-hint" style="margin-bottom:8px;line-height:1.6;">One set per line, e.g. <b>Fri 21:30-23:00 Orange LE SSERAFIM</b>. Time and stage are optional — <b>Fri LE SSERAFIM</b> works when only the day is out. A line with just a day name (Friday) applies to the lines under it. CSV also works: day, stage, start, end, artist. Day names in English or Danish, dates as 2027-07-02.</div>
      <textarea id="pm-text" rows="8" placeholder="Friday&#10;21:30-23:00 Orange LE SSERAFIM&#10;23:30-00:45 Arena Some Band" oninput="pastePreview()" style="font-family:var(--mono);font-size:12px;"></textarea>
      <div id="pm-preview" style="margin-top:12px;"></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" id="pm-go" onclick="pasteImport()" disabled>Import</button></div>
    </div></div>`;
  setTimeout(() => document.getElementById('pm-text')?.focus(), 0);
}
const pastePreview = fdebounce(() => {
  const f = getFest(state.festivalId), txt = document.getElementById('pm-text')?.value || '';
  const acts = festActs(f.id);
  const rows = FC.parseTimetable(txt, f, acts);
  const existing = festSlots(f.id);
  const md = FC.musicDays(f);
  rows.forEach(r => {
    if (r.error) return;
    r.dup = r.actId && existing.some(s => s.actId === r.actId && s.day === r.day && s.start === r.start);
    r.noMusic = r.day && !md.includes(r.day);
  });
  _paste.rows = rows;
  const ok = rows.filter(r => !r.error);
  const newActs = [...new Set(ok.filter(r => !r.actId).map(r => r.actName.trim()))];
  const newStages = [...new Set(ok.filter(r => !r.stageId && r.stageName).map(r => r.stageName.trim()))];
  const room = 10 - f.stages.length;
  const el = document.getElementById('pm-preview');
  if (!rows.length) { el.innerHTML = ''; document.getElementById('pm-go').disabled = true; return; }
  const status = r => r.error ? `<span class="pm-bad">${esc(r.error)}</span>`
    : r.dup ? `<span class="pm-muted">Already in timetable — skipped</span>`
    : [!r.actId ? '<span class="pm-new">New act</span>' : '', !r.stageId && r.stageName ? '<span class="pm-new">New stage</span>' : '', !r.start ? '<span class="pm-muted">Time TBA</span>' : '', !r.stageName ? '<span class="pm-muted">Stage TBA</span>' : '', r.noMusic ? '<span class="pm-warn">Not a music day</span>' : ''].filter(Boolean).join(' ') || '<span class="pm-ok">OK</span>';
  el.innerHTML = `<div class="pm-summary">${ok.filter(r => !r.dup).length} of ${rows.length} lines ready${rows.filter(r => r.error).length ? ` · ${rows.filter(r => r.error).length} with problems (skipped)` : ''}</div>
    ${newActs.length ? `<label class="check-row"><input type="checkbox" ${_paste.createActs ? 'checked' : ''} onchange="_paste.createActs=this.checked;pastePreview()"> Create ${newActs.length} new act${newActs.length !== 1 ? 's' : ''}: ${esc(newActs.slice(0, 6).join(', '))}${newActs.length > 6 ? '…' : ''}</label>` : ''}
    ${newStages.length ? (newStages.length <= room
      ? `<label class="check-row" style="margin-top:4px;"><input type="checkbox" ${_paste.createStages ? 'checked' : ''} onchange="_paste.createStages=this.checked;pastePreview()"> Create ${newStages.length} new stage${newStages.length !== 1 ? 's' : ''}: ${esc(newStages.join(', '))}</label>`
      : `<div class="pm-bad" style="margin-top:4px;">${newStages.length} unknown stages (${esc(newStages.join(', '))}) but room for ${room}. Fix stage names or add them in Settings.</div>`) : ''}
    <div class="pm-table-wrap"><table class="tt-table pm-table">
      <tr><th>#</th><th>Day</th><th>Time</th><th>Stage</th><th>Act</th><th>Status</th></tr>
      ${rows.map(r => `<tr class="${r.error ? 'pm-row-bad' : ''}"><td>${r.line}</td><td>${r.day ? FC.dayLabel(r.day) : '—'}</td><td>${r.start || 'TBA'}${r.end ? '–' + r.end : ''}</td><td>${esc(r.stageName || 'TBA')}</td><td>${esc(r.actName || r.raw)}</td><td>${status(r)}</td></tr>`).join('')}
    </table></div>`;
  const importable = ok.filter(r => !r.dup && (r.actId || _paste.createActs) && (r.stageId || !r.stageName || (_paste.createStages && newStages.length <= room)));
  _paste.importable = importable; _paste.newStages = newStages;
  const go = document.getElementById('pm-go'); go.disabled = !importable.length; go.textContent = importable.length ? `Import ${importable.length} set${importable.length !== 1 ? 's' : ''}` : 'Import';
}, 200);

async function pasteImport() {
  const f = getFest(state.festivalId); if (!_paste?.importable?.length) return;
  const stageIds = new Map(f.stages.map(s => [s.name.toLowerCase(), s.id]));
  if (_paste.createStages) for (const n of _paste.newStages) if (!stageIds.has(n.toLowerCase()) && f.stages.length < 10) { const s = { id: uid(), name: n }; f.stages.push(s); stageIds.set(n.toLowerCase(), s.id); }
  const actIds = new Map(festActs(f.id).map(a => [FC.normName(a.name), a.id]));
  let nActs = 0, nSlots = 0;
  for (const r of _paste.importable) {
    let actId = r.actId;
    if (!actId) {
      const key = FC.normName(r.actName);
      actId = actIds.get(key);
      if (!actId) {
        const lib = db.artists.find(a => FC.normName(a.name) === key);
        const a = newAct(f, { name: r.actName.trim(), artistId: lib ? lib.id : null, spotifyId: lib?.spotifyId || null });
        db.festivalActs.push(a); actIds.set(key, a.id); actId = a.id; nActs++;
      }
    }
    const stageId = r.stageId || stageIds.get((r.stageName || '').toLowerCase()) || null;
    db.festivalSlots.push({ id: uid(), festivalId: f.id, actId, stageId, day: r.day, start: r.start, end: r.end, planned: false, cancelled: false });
    nSlots++;
  }
  await saveDb(); closeModal(); rerenderFest();
  toast(`Imported ${nSlots} set${nSlots !== 1 ? 's' : ''}${nActs ? `, ${nActs} new act${nActs !== 1 ? 's' : ''}` : ''}`);
}

// ─── Planner ─────────────────────────────────────────────────────────────────
let _lastSuggest = null; // { festId, ids }

function slotSig(s) { return `${s.day} ${s.start}-${s.end || ''} ${s.stageId || ''}`; }
function movedSinceExport(f) {
  return festSlots(f.id).filter(s => s.planned && !s.cancelled && s.exp && s.exp !== slotSig(s));
}

function renderPlanner(f) {
  const day = state.festDay;
  if (!day) return `<div class="empty-state"><p>Set the festival dates in Settings first.</p></div>`;
  const slots = festSlots(f.id), blocks = festBlocks(f.id);
  const plannedOn = d => slots.filter(s => s.day === d && s.planned && !s.cancelled).length;
  const an = FC.analyzeDay(f, slots, blocks, day);
  const dayAll = slots.filter(s => s.day === day);
  const daySlots = dayAll.filter(s => s.start);
  const dayTba = dayAll.filter(s => !s.start);
  const dayBlocks = blocks.filter(b => b.day === day);
  const nClash = [...an.clashWith.keys()].filter(id => getSlot(id)).length;
  const nPlanned = plannedOn(day);
  const canUndo = _lastSuggest && _lastSuggest.festId === f.id && _lastSuggest.ids.some(id => getSlot(id)?.planned);
  const moved = movedSinceExport(f);
  let h = `<div class="pl-bar">
      ${daySeg(f, 'setFestDay', day, d => plannedOn(d) ? ` <span class="seg-n">${plannedOn(d)}</span>` : '')}
      <div class="pl-actions">
        ${canUndo ? `<button class="btn btn-sm btn-ghost" onclick="undoSuggest()"><i class="ti ti-arrow-back-up"></i> Undo suggestion</button>` : ''}
        <button class="btn btn-sm btn-ghost" onclick="openBlockModal(null)"><i class="ti ti-tools-kitchen-2"></i> Add break</button>
        <button class="btn btn-sm" onclick="runSuggest()"><i class="ti ti-wand"></i> Suggest plan</button>
      </div>
    </div>`;
  if (moved.length) h += `<div class="pl-banner"><b>${moved.length} planned set${moved.length !== 1 ? 's' : ''} changed since your last export:</b> ${moved.map(s => `${esc(getAct(s.actId)?.name || '?')} (${FC.dayLabel(s.day).split(' ')[0]} ${esc(slotTimeLabel(s))})`).join(', ')}. Export again to update your phone.</div>`;
  h += `<div class="pl-summary"><span><b>${nPlanned}</b> set${nPlanned !== 1 ? 's' : ''} planned</span>
      <span class="${nClash ? 'pl-sum-bad' : ''}"><b>${nClash}</b> clashing</span>
      <span class="${an.tight.length ? 'pl-sum-warn' : ''}"><b>${an.tight.length}</b> tight change${an.tight.length !== 1 ? 's' : ''}</span>
      <span><b>${an.breaks.length}</b> break window${an.breaks.length !== 1 ? 's' : ''}</span>
      <span class="pl-hint">Click a set to plan or unplan it.</span></div>`;
  if (dayTba.length) h += `<div class="pl-tba"><span class="pl-tba-label">Playing ${FC.dayLabel(day).split(' ')[0]}, time TBA</span>${sortSlots(f, dayTba).map(s => { const a = getAct(s.actId); return `<button class="pl-tba-chip ${s.planned && !s.cancelled ? 'is-planned' : ''} ${s.cancelled ? 'is-cancelled' : ''}" onclick="togglePlan('${s.id}')" title="Click to plan or unplan">${esc(a?.name || '?')}${s.stageId ? ` <span class="pl-tba-stage">${esc(stageName(f, s.stageId))}</span>` : ''}${s.planned ? '' : ' ' + priTag(a?.priority)}</button>`; }).join('')}</div>`;
  if (!daySlots.length && !dayBlocks.length) return h + `<div class="empty-state"><i class="ti ti-calendar-time"></i><p>${dayTba.length ? `No times out for ${FC.dayLabel(day)} yet. The grid fills in as you add times on the Timetable tab.` : `No sets on ${FC.dayLabel(day)} yet. Add them on the Timetable tab.`}</p></div>`;

  const ranges = [...daySlots.map(s => FC.slotRange(s, f)), ...an.items.filter(i => i.kind === 'block')].filter(Boolean);
  const lo = Math.floor(Math.min(...ranges.map(r => r.s)) / 60) * 60, hi = Math.ceil(Math.max(...ranges.map(r => r.e)) / 60) * 60;
  const H = (hi - lo) * PPM, y = m => (m - lo) * PPM;
  const stages = f.stages.length ? f.stages : [];
  const stagesUsed = [...stages, ...(daySlots.some(s => !s.stageId || !stages.some(x => x.id === s.stageId)) ? [{ id: '__none', name: 'No stage' }] : [])];
  const colOf = s => stagesUsed.some(x => x.id === s.stageId) ? s.stageId : '__none';
  const hours = []; for (let m = lo; m <= hi; m += 60) hours.push(m);
  const nameOf = id => { const s = getSlot(id); if (s) return getAct(s.actId)?.name || '?'; const b = blocks.find(x => x.id === id); return b ? (b.label || 'Break') : '?'; };

  const slotEl = s => {
    const a = getAct(s.actId), r = FC.slotRange(s, f); if (!r) return '';
    const pr = s.planned && !s.cancelled ? FC.planRange(s, f) : null;
    const clash = an.clashWith.get(s.id), tightTo = an.tight.find(t => t.toId === s.id);
    const cls = ['pl-set', s.cancelled ? 'is-cancelled' : s.planned ? 'is-planned' : '', clash ? 'is-clash' : '', !clash && tightTo ? 'is-tight' : '', `pri-b-${a?.priority || 'unset'}`].join(' ');
    const notes = [];
    if (s.cancelled) notes.push(`<div class="pl-note">Cancelled</div>`);
    if (clash) notes.push(`<div class="pl-note pl-bad">Clash with ${esc(clash.map(nameOf).join(', '))}</div>`);
    if (!clash && tightTo) notes.push(`<div class="pl-note pl-warn" title="${tightTo.gap} min between sets, ${tightTo.walk} min walk">Tight · gap ${tightTo.gap}, walk ${tightTo.walk}</div>`);
    if (pr?.partial) notes.push(`<div class="pl-note">Seeing ${FC.fmtMin(pr.s)}–${FC.fmtMin(pr.e)}</div>`);
    if (r.unknownEnd) notes.push(`<div class="pl-note">End time unknown</div>`);
    const part = pr?.partial ? `<div class="pl-part" style="top:${(pr.s - r.s) * PPM}px;height:${(pr.e - pr.s) * PPM}px;"></div>` : '';
    return `<div class="${cls}" style="top:${y(r.s)}px;height:${Math.max(22, (r.e - r.s) * PPM - 3)}px;" onclick="togglePlan('${s.id}')" title="${esc((a?.name || '') + ' · ' + slotTimeLabel(s))}">
      ${part}
      <div class="pl-set-in">
        <div class="pl-name">${esc(a?.name || '?')}</div>
        <div class="pl-meta">${esc(slotTimeLabel(s))} ${s.planned && !s.cancelled ? '' : priTag(a?.priority)}</div>
        ${notes.join('')}
      </div>
      ${s.planned && !s.cancelled ? `<button class="pl-split" title="See only part of this set" onclick="event.stopPropagation();openSplitModal('${s.id}')"><i class="ti ti-scissors"></i></button>` : ''}
    </div>`;
  };
  const blockEl = b => {
    const it = an.items.find(i => i.id === b.id); if (!it) return '';
    const clash = an.clashWith.get(b.id);
    return `<div class="pl-block ${clash ? 'is-clash' : ''}" style="top:${y(it.s)}px;height:${Math.max(22, (it.e - it.s) * PPM - 3)}px;" onclick="openBlockModal('${b.id}')">
      <div class="pl-name">${esc(b.label || 'Break')}</div><div class="pl-meta">${FC.fmtMin(it.s)}–${FC.fmtMin(it.e)}</div>
      ${clash ? `<div class="pl-note pl-bad">Clash</div>` : ''}</div>`;
  };
  const breakEl = w => `<div class="pl-break" style="top:${y(w.s)}px;height:${(w.e - w.s) * PPM}px;">
      <button class="pl-break-btn" onclick="openBlockModal(null,${w.s})" title="Add a break here"><i class="ti ti-plus"></i> ${FC.fmtLen(w.len)} free</button></div>`;

  h += `<div class="pl-wrap"><div class="pl-grid" style="--cols:${stagesUsed.length};">
      <div class="pl-head"><div class="pl-hcell pl-tcol"></div><div class="pl-hcell pl-bcol">You</div>${stagesUsed.map(s => `<div class="pl-hcell">${esc(s.name)}</div>`).join('')}</div>
      <div class="pl-body" style="height:${H + 22}px;">
        <div class="pl-lines">${hours.map(m => `<div class="pl-hour" style="top:${y(m)}px;"><span>${FC.fmtMin(m)}</span></div>`).join('')}</div>
        <div class="pl-breaks">${an.breaks.map(breakEl).join('')}</div>
        <div class="pl-cols">
          <div class="pl-col pl-tcol"></div>
          <div class="pl-col pl-bcol">${dayBlocks.map(blockEl).join('')}</div>
          ${stagesUsed.map(st => `<div class="pl-col">${daySlots.filter(s => colOf(s) === st.id).map(slotEl).join('')}</div>`).join('')}
        </div>
      </div>
    </div></div>
    <div class="pl-legend"><span><i class="lg lg-planned"></i>Planned</span><span><i class="lg lg-open"></i>Not planned</span><span><i class="lg lg-break"></i>Free time of ${f.breakMinGapMin ?? 45} min or more</span><span><i class="lg lg-block"></i>Your break</span></div>`;
  return h;
}
function afterPlannerRender() {}

async function togglePlan(id) {
  const s = getSlot(id); if (!s || s.cancelled) return;
  s.planned = !s.planned;
  if (!s.planned) { s.planFrom = null; s.planTo = null; }
  await saveDb(); rerenderFest();
}

async function runSuggest() {
  const f = getFest(state.festivalId);
  const acts = festActs(f.id);
  if (!acts.some(a => ['must', 'want', 'maybe'].includes(a.priority))) return toast('Set Must / Want / Maybe on the Lineup tab first');
  const ids = FC.suggestPlan(f, festSlots(f.id), festBlocks(f.id), acts, state.festDay, a => actScore(a));
  if (!ids.length) return toast('Nothing more fits without clashes');
  ids.forEach(id => { const s = getSlot(id); if (s) s.planned = true; });
  _lastSuggest = { festId: f.id, ids };
  await saveDb(); rerenderFest();
  toast(`Planned ${ids.length} set${ids.length !== 1 ? 's' : ''}: ${ids.map(id => getAct(getSlot(id)?.actId)?.name).filter(Boolean).slice(0, 4).join(', ')}${ids.length > 4 ? '…' : ''}`, 4000);
}
async function undoSuggest() {
  if (!_lastSuggest) return;
  _lastSuggest.ids.forEach(id => { const s = getSlot(id); if (s) { s.planned = false; s.planFrom = null; s.planTo = null; } });
  _lastSuggest = null; await saveDb(); rerenderFest(); toast('Suggestion undone');
}

// Split: see part of a set
function openSplitModal(id) {
  const s = getSlot(id); if (!s) return;
  const f = getFest(s.festivalId), a = getAct(s.actId), r = FC.slotRange(s, f), pr = FC.planRange(s, f);
  const an = FC.analyzeDay(f, festSlots(f.id), festBlocks(f.id), s.day);
  const others = (an.clashWith.get(id) || []).map(oid => an.items.find(i => i.id === oid)).filter(Boolean);
  const mid = Math.round((r.s + r.e) / 2 / 5) * 5;
  const opts = [
    ['Whole set', null, null],
    [`First half (until ${FC.fmtMin(mid)})`, null, mid],
    [`Second half (from ${FC.fmtMin(mid)})`, mid, null]
  ];
  for (const o of others) {
    const w = o.kind === 'slot' ? FC.walkMin(f, s.stageId, o.stageId) : 0;
    const nm = o.kind === 'slot' ? (getAct(getSlot(o.id)?.actId)?.name || '?') : (festBlocks(f.id).find(b => b.id === o.id)?.label || 'your break');
    if (o.s - w > r.s) opts.push([`Leave in time for ${nm} (until ${FC.fmtMin(o.s - w)}${w ? `, ${w} min walk` : ''})`, null, o.s - w]);
    if (o.e + w < r.e) opts.push([`Arrive after ${nm} (from ${FC.fmtMin(o.e + w)})`, o.e + w, null]);
  }
  window._splitOpts = opts;
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">${esc(a?.name || '')} · ${esc(slotTimeLabel(s))}</div>
      <div class="split-opts">${opts.map((o, i) => `<button class="btn split-opt" onclick="applySplit('${id}',${i})">${esc(o[0])}</button>`).join('')}</div>
      <div class="fm-grid2" style="margin-top:14px;">
        <div class="form-row"><label class="form-label">See from</label><input type="text" id="sp-from" value="${FC.fmtMin(pr.s)}" maxlength="5"></div>
        <div class="form-row"><label class="form-label">See until</label><input type="text" id="sp-to" value="${FC.fmtMin(pr.e)}" maxlength="5"></div>
      </div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="applySplit('${id}',-1)">Save times</button></div>
    </div></div>`;
}
async function applySplit(id, i) {
  const s = getSlot(id); if (!s) return;
  const f = getFest(s.festivalId), r = FC.slotRange(s, f);
  let from, to;
  if (i >= 0) { const o = window._splitOpts[i]; from = o[1]; to = o[2]; }
  else {
    from = FC.dayMin(document.getElementById('sp-from').value, f); to = FC.dayMin(document.getElementById('sp-to').value, f);
    if (from == null || to == null || to <= from) return toast('Check the times');
  }
  s.planFrom = from != null && from > r.s && from < r.e ? FC.fmtMin(from) : null;
  s.planTo = to != null && to < r.e && to > r.s ? FC.fmtMin(to) : null;
  await saveDb(); closeModal(); rerenderFest();
}

// Break blocks
function openBlockModal(id, atMin) {
  const f = getFest(state.festivalId);
  const b = id ? festBlocks(f.id).find(x => x.id === id) : null;
  const an = FC.analyzeDay(f, festSlots(f.id), festBlocks(f.id), state.festDay);
  const s0 = atMin != null ? atMin : (an.breaks[0]?.s ?? FC.dayMin('18:00', f));
  const start = b ? b.start : FC.fmtMin(Math.ceil(s0 / 5) * 5), end = b ? b.end : FC.fmtMin(Math.ceil(s0 / 5) * 5 + 30);
  const label = b ? b.label : 'Food';
  const presets = ['Food', 'Drinks', 'Rest', 'Meet friends', 'Merch'];
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal">
      <div class="modal-title">${b ? 'Edit break' : 'Add break'} · ${FC.dayLabel(b ? b.day : state.festDay)}</div>
      <div class="fm-days" style="margin-bottom:10px;">${presets.map(p => `<button type="button" class="pick-chip ${p === label ? 'on' : ''}" onclick="document.getElementById('bm-label').value='${p}';this.parentNode.querySelectorAll('.pick-chip').forEach(x=>x.classList.toggle('on',x===this))">${p}</button>`).join('')}</div>
      <div class="form-row"><label class="form-label">Label</label><input type="text" id="bm-label" value="${esc(label)}"></div>
      <div class="fm-grid2">
        <div class="form-row"><label class="form-label">From</label><input type="text" id="bm-start" value="${esc(start)}" maxlength="5"></div>
        <div class="form-row"><label class="form-label">Until</label><input type="text" id="bm-end" value="${esc(end)}" maxlength="5"></div>
      </div>
      <div class="form-actions" style="justify-content:space-between;">
        <div>${b ? `<button class="btn btn-sm btn-danger" onclick="deleteBlock('${b.id}')"><i class="ti ti-trash"></i> Delete</button>` : ''}</div>
        <div style="display:flex;gap:8px;"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-accent" onclick="saveBlock(${b ? `'${b.id}'` : 'null'})">Save</button></div>
      </div>
    </div></div>`;
}
async function saveBlock(id) {
  const f = getFest(state.festivalId);
  const start = readTime('bm-start'), end = readTime('bm-end');
  if (!start || !end || FC.dayMin(end, f) <= FC.dayMin(start, f)) return toast('Check the times');
  const label = document.getElementById('bm-label').value.trim() || 'Break';
  if (id) { const b = db.festivalBlocks.find(x => x.id === id); Object.assign(b, { start, end, label }); }
  else db.festivalBlocks.push({ id: uid(), festivalId: f.id, day: state.festDay, start, end, label });
  await saveDb(); closeModal(); rerenderFest();
}
async function deleteBlock(id) { db.festivalBlocks = db.festivalBlocks.filter(x => x.id !== id); await saveDb(); closeModal(); rerenderFest(); }

// ─── Evening review ──────────────────────────────────────────────────────────
const REVIEW_STATUS = [['attended', 'Attended'], ['partial', 'Partial'], ['skipped', 'Skipped'], ['missed', 'Missed']];

function defaultReviewDay(f) {
  const days = FC.musicDays(f), slots = festSlots(f.id), today = todayIso();
  const pending = d => slots.some(s => s.day === d && s.planned && !s.cancelled && !reviewFor(s.id)?.status);
  const past = days.filter(d => d <= today && pending(d));
  return past.at(-1) || days.find(pending) || state.festDay || days[0];
}
const _setFestTabBase = setFestTab;
setFestTab = function (t) {
  if (t === 'review' && state.festTab !== 'review') { const f = getFest(state.festivalId); if (f) state.festDay = defaultReviewDay(f); }
  _setFestTabBase(t);
};

function reviewSlotsFor(f, day) {
  return sortSlots(f, festSlots(f.id).filter(s => s.day === day && !s.cancelled && (s.planned || reviewFor(s.id))));
}

function renderReview(f) {
  const day = state.festDay;
  if (!day) return `<div class="empty-state"><p>Set the festival dates in Settings first.</p></div>`;
  const days = FC.musicDays(f), next = days[days.indexOf(day) + 1];
  const list = reviewSlotsFor(f, day);
  const done = d => reviewSlotsFor(f, d).filter(s => reviewFor(s.id)?.status).length;
  const total = d => reviewSlotsFor(f, d).length;
  const caught = festSlots(f.id).filter(s => s.day === day && !s.cancelled && !s.planned && !reviewFor(s.id));
  let h = `<div class="pl-bar">
      ${daySeg(f, 'setFestDay', day, d => total(d) ? ` <span class="seg-n">${done(d)}/${total(d)}</span>` : '')}
      <div class="pl-actions">${next ? `<button class="btn btn-sm" onclick="state.festDay='${next}';setFestTab('planner')"><i class="ti ti-arrow-right"></i> Plan ${FC.dayLabel(next).split(' ')[0]}</button>` : ''}</div>
    </div>`;
  if (!list.length) h += `<div class="empty-state"><i class="ti ti-checklist"></i><p>Nothing planned on ${FC.dayLabel(day)}. Plan sets in the Planner, or add one you caught below.</p></div>`;
  h += `<div class="rv-list">${list.map(s => reviewCard(f, s)).join('')}</div>`;
  if (caught.length) h += `<div class="rv-caught"><select id="rv-caught"><option value="">Caught something you didn't plan?</option>${caught.map(s => `<option value="${s.id}">${esc(slotTimeLabel(s))} · ${esc(stageName(f, s.stageId))} · ${esc(getAct(s.actId)?.name || '?')}</option>`).join('')}</select>
      <button class="btn btn-sm" onclick="addCaughtSet()"><i class="ti ti-plus"></i> Add to review</button></div>`;
  return h;
}

function reviewCard(f, s) {
  const a = getAct(s.actId), r = reviewFor(s.id) || {}, img = actImage(a);
  return `<div class="rv-card ${r.status ? 'rv-' + r.status : ''}" id="rv-${s.id}">
    <div class="rv-head">
      <div class="lineup-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}<i class="ti ti-microphone-2"></i></div>
      <div class="lineup-main">
        <div class="lineup-name">${esc(a?.name || '?')}${!s.planned ? ' <span class="tt-flag">not planned</span>' : ''}</div>
        <div class="lineup-meta">${esc(slotTimeLabel(s))} · ${esc(stageName(f, s.stageId))}</div>
      </div>
      <div class="seg">${REVIEW_STATUS.map(([k, l]) => `<button class="seg-btn ${r.status === k ? 'on' : ''}" onclick="setReviewStatus('${s.id}','${k}')">${l}</button>`).join('')}</div>
    </div>
    ${reviewBody(s.id, a, r)}
  </div>`;
}
// Score, review, moments and setlist: used by festival sets and gigs. id = set or gig act
function reviewBody(id, a, r) {
  if (r.status !== 'attended' && r.status !== 'partial') return '';
  const sugg = setlistSuggestions(a);
  return `<div class="rv-body">
      <div class="rv-score-row">
        <label class="form-label">Set score</label>
        <input type="number" class="track-score-input rv-score" min="1" max="10" step="0.01" value="${r.score != null ? r.score : ''}" placeholder="—" oninput="reviewField('${id}','score',this.value)">
        <span class="rv-of">/10</span>
      </div>
      <div class="form-row"><label class="form-label">Review</label><textarea rows="3" placeholder="How was it?" oninput="reviewField('${id}','review',this.value)">${esc(r.review || '')}</textarea></div>
      <div class="form-row"><label class="form-label">Moments</label><input type="text" placeholder="Standout songs, details, who you were with" value="${esc(r.moments || '')}" oninput="reviewField('${id}','moments',this.value)"></div>
      <div class="form-row"><label class="form-label">Setlist · ${(r.setlist || []).length} song${(r.setlist || []).length !== 1 ? 's' : ''}</label>
        <ol class="rv-setlist">${(r.setlist || []).map((x, i) => {
          const t = x.trackId ? db.tracks.find(tt => tt.id === x.trackId) : null;
          return `<li><span class="rv-sl-title">${esc(x.title)}</span>${t?.score != null ? `<span class="rv-sl-score">${fmtScore(t.score)}</span>` : ''}
            <button class="icon-btn" title="Move up" onclick="setlistMove('${id}',${i},-1)" ${i === 0 ? 'disabled' : ''}><i class="ti ti-arrow-up"></i></button>
            <button class="icon-btn" title="Remove" onclick="setlistRemove('${id}',${i})"><i class="ti ti-x"></i></button></li>`;
        }).join('')}</ol>
        <div class="rv-sl-add"><input type="text" id="sl-in-${id}" list="sl-dl-${id}" placeholder="${sugg.length ? 'Type a song — your library suggests titles' : 'Type a song title'}" onkeydown="if(event.key==='Enter'){event.preventDefault();setlistAdd('${id}')}">
          <datalist id="sl-dl-${id}">${sugg.map(t => `<option value="${esc(t.title)}"></option>`).join('')}</datalist>
          <button class="btn btn-sm" onclick="setlistAdd('${id}')"><i class="ti ti-plus"></i> Add</button></div>
      </div>
    </div>`;
}

function setlistSuggestions(act) {
  const art = actArtist(act); if (!art) return [];
  const albums = new Set(db.albums.filter(al => al.artistId === art.id).map(al => al.id));
  const seen = new Set(), out = [];
  for (const t of db.tracks.filter(t => albums.has(t.albumId)).sort((x, y) => (parseFloat(y.score) || 0) - (parseFloat(x.score) || 0))) {
    const k = FC.normName(t.title); if (seen.has(k)) continue; seen.add(k); out.push({ title: t.title, id: t.id });
  }
  for (const s of (getPool(art.id)?.songs || [])) {
    const k = FC.normName(s.title); if (seen.has(k)) continue; seen.add(k); out.push({ title: s.title, id: null });
  }
  return out;
}

function ensureReview(slotId) {
  let r = reviewFor(slotId);
  if (!r) { r = { id: uid(), slotId, status: null, score: null, review: '', moments: '', setlist: [], reviewedAt: null }; db.setReviews.push(r); }
  return r;
}
async function setReviewStatus(slotId, st) {
  const r = ensureReview(slotId);
  r.status = r.status === st ? null : st; r.reviewedAt = new Date().toISOString();
  if (!r.status && r.score == null && !r.review && !r.moments && !(r.setlist || []).length) db.setReviews = db.setReviews.filter(x => x !== r);
  await saveDb(); rerenderFest();
}
const _saveReviewSoon = fdebounce(() => saveDb(), 400);
function reviewField(slotId, k, v) {
  const r = ensureReview(slotId);
  if (k === 'score') {
    if (v === '') r.score = null;
    else { const n = parseFloat(v); if (isNaN(n) || n < 1 || n > 10) return; r.score = Math.round(n * 100) / 100; }
    const g = gigOfAct(slotId), el = g && document.getElementById('gig-score'); if (el) { const v = LV.gigScore(g, LV.reviewMap(db)); el.textContent = v == null ? '' : fmtScore(v); }
  } else r[k] = v;
  r.reviewedAt = new Date().toISOString();
  _saveReviewSoon();
}
async function setlistAdd(slotId) {
  const inp = document.getElementById('sl-in-' + slotId), title = inp.value.trim(); if (!title) return;
  const a = reviewAct(slotId);
  const hit = setlistSuggestions(a).find(t => FC.normName(t.title) === FC.normName(title));
  const r = ensureReview(slotId); r.setlist = r.setlist || [];
  r.setlist.push({ title: hit ? hit.title : title, trackId: hit?.id || null });
  await saveDb(); rerenderFest();
  setTimeout(() => document.getElementById('sl-in-' + slotId)?.focus(), 0);
}
async function setlistRemove(slotId, i) { const r = reviewFor(slotId); r.setlist.splice(i, 1); await saveDb(); rerenderFest(); }
async function setlistMove(slotId, i, d) { const r = reviewFor(slotId), j = i + d; if (j < 0 || j >= r.setlist.length) return; [r.setlist[i], r.setlist[j]] = [r.setlist[j], r.setlist[i]]; await saveDb(); rerenderFest(); }
async function addCaughtSet() {
  const id = document.getElementById('rv-caught').value; if (!id) return;
  const r = ensureReview(id); r.status = 'attended'; r.reviewedAt = new Date().toISOString();
  await saveDb(); rerenderFest();
}

// ─── Artist page: Live tab ───────────────────────────────────────────────────
// Reviewed sets, from festivals and gigs, newest first
function liveSetsForArtist(artistId) {
  const acts = (db.festivalActs || []).filter(a => a.artistId === artistId), ids = new Set(acts.map(a => a.id));
  const fest = (db.festivalSlots || []).filter(s => ids.has(s.actId)).map(s => { const f = getFest(s.festivalId); return f && { r: reviewFor(s.id), date: s.day || '', name: f.name, where: [slotTimeLabel(s), stageName(f, s.stageId)], go: `state.festDay='${s.day}';goFestival('${f.id}','review')` }; });
  const gigs = gigsWith(artistId).filter(g => g.status === 'went').flatMap(g => g.acts.filter(a => actArtist(a)?.id === artistId).map(a => ({ r: reviewFor(a.id), date: g.date || '', name: g.venue || LV.gigName(g), where: [g.city, LV.supports(g).includes(a) ? 'support for ' + LV.gigName(g) : ''], go: `goGig('${g.id}')` })));
  return [...fest, ...gigs].filter(x => x && x.r?.status).sort((x, y) => y.date.localeCompare(x.date));
}
function renderLiveTab(a) {
  const list = liveSetsForArtist(a.id), next = gigsUpcomingFor(a.id), today = todayIso();
  const soon = next.map(g => `<div class="live-row" onclick="goGig('${g.id}')"><div class="live-score"><i class="ti ti-ticket"></i></div><div class="live-main"><div class="lineup-name">${esc(LV.when(g.date, today))} · ${esc(gigPlace(g) || LV.gigName(g))}</div><div class="lineup-meta">${esc(gigDate(g.date, true))}${g.status === 'interested' ? ' · interested' : ''}</div></div></div>`).join('');
  const add = `<button class="btn btn-sm" onclick="gigForm(null,getArtist('${a.id}'))"><i class="ti ti-plus"></i> Gig</button>`;
  if (!list.length && !next.length) return `<div class="filter-bar">${add}</div><div class="empty-state"><i class="ti ti-ticket"></i><p>You haven't logged ${esc(a.name)} live yet.</p></div>`;
  const scored = list.filter(x => x.r.score != null);
  const avg = scored.length ? scored.reduce((t, x) => t + parseFloat(x.r.score), 0) / scored.length : null;
  return `<div class="filter-bar">${add}</div>${soon ? `<div class="section-label">Coming up</div><div class="live-list" style="margin-bottom:24px;">${soon}</div>` : ''}
    ${list.length ? `<div class="section-label">Seen ${list.length} time${list.length !== 1 ? 's' : ''}${avg != null ? ` · live average ${fmtScore(avg)}` : ''} · not counted in album averages</div>
    <div class="live-list">${list.map(x => { const r = x.r, st = r.status === 'attended' ? '' : REVIEW_STATUS.find(k => k[0] === r.status)?.[1] || ''; return `<div class="live-row" onclick="${x.go}">
      <div class="live-score">${r.score != null ? fmtScore(r.score) : '—'}</div>
      <div class="live-main">
        <div class="lineup-name">${esc(x.name)}</div>
        <div class="lineup-meta">${esc([x.date ? `${FC.dayLabel(x.date)} ${x.date.slice(0, 4)}` : '', ...x.where, st, (r.setlist || []).length ? `${r.setlist.length} song${r.setlist.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))}</div>
        ${r.review ? `<div class="live-review">${esc(r.review)}</div>` : ''}
        ${r.moments ? `<div class="live-moments">${esc(r.moments)}</div>` : ''}
      </div></div>`; }).join('')}</div>` : ''}`;
}

// ─── Festival recap share card ───────────────────────────────────────────────
async function openRecapShare(fid) {
  const f = getFest(fid);
  const rows = recapRows(f);
  if (!rows.length) return toast('Score some sets on the Review tab first');
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal" style="max-width:760px;">
      <div class="share-preview-wrap" id="share-preview-wrap"><div class="search-loading">Building card…</div></div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Close</button>
        <button class="btn btn-sm btn-ghost" id="share-save-btn" onclick="saveRecap()" disabled><i class="ti ti-device-floppy"></i> Save</button>
        <button class="btn btn-accent btn-sm" id="share-copy-btn" onclick="copyShareCard()" disabled><i class="ti ti-copy"></i> Copy</button></div>
    </div></div>`;
  window._recapFest = fid;
  try {
    _shareCardDataUrl = await buildRecapCard(f, rows);
    document.getElementById('share-preview-wrap').innerHTML = `<img src="${_shareCardDataUrl}" class="share-preview-img" alt="Recap preview">`;
    ['share-save-btn', 'share-copy-btn'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = false; });
  } catch (e) { document.getElementById('share-preview-wrap').innerHTML = `<div class="search-loading">Could not build card: ${esc(e.message)}</div>`; }
}
function recapRows(f) {
  return festSlots(f.id).map(s => ({ s, r: reviewFor(s.id), a: getAct(s.actId) }))
    .filter(x => x.r?.score != null && (x.r.status === 'attended' || x.r.status === 'partial'))
    .sort((x, y) => y.r.score - x.r.score || (x.s.day || '').localeCompare(y.s.day || ''));
}
async function saveRecap() {
  const f = getFest(window._recapFest); if (!_shareCardDataUrl || !f) return;
  const safe = s => String(s || '').replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-');
  const r = await window.api.saveImage(_shareCardDataUrl, `${safe(f.name)}-recap.png`.toLowerCase());
  if (r.ok) toast('Saved');
}
async function buildRecapCard(f, rows) {
  const W = 1600, PAD = 72, C = SHARE_C, rowH = 104, img = 72;
  await loadShareFonts();
  const imgs = await Promise.all(rows.map(x => shareImg(actImage(x.a))));
  const headH = 280, H = headH + rows.length * rowH + PAD;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const avg = rows.reduce((t, x) => t + x.r.score, 0) / rows.length;
  ctx.fillStyle = C.text3; ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText(`FESTIVAL RECAP · ${festDateRange(f).toUpperCase()}`, PAD, PAD + 22);
  ctx.fillStyle = C.text; ctx.font = '700 72px "Schibsted Grotesk", sans-serif';
  ctx.fillText(truncateText(ctx, f.name, W - PAD * 2), PAD, PAD + 104);
  ctx.fillStyle = C.text2; ctx.font = '400 26px "Instrument Sans", sans-serif';
  ctx.fillText(`${rows.length} set${rows.length !== 1 ? 's' : ''} scored · average ${fmtScore1(avg)}`, PAD, PAD + 148);
  ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PAD, headH - 20); ctx.lineTo(W - PAD, headH - 20); ctx.stroke();
  rows.forEach((x, i) => {
    const y0 = headH + i * rowH, mid = y0 + rowH / 2 - 10;
    const top1 = i === 0;
    ctx.textAlign = 'left';
    ctx.fillStyle = top1 ? '#B6F24A' : C.text3; ctx.font = '500 30px "JetBrains Mono", monospace';
    ctx.fillText(String(i + 1).padStart(2, '0'), PAD, mid + 10);
    const ix = PAD + 76;
    ctx.save(); roundedRectPath(ctx, ix, mid - img / 2, img, img, 2); ctx.clip();
    const im = imgs[i];
    if (im) { const m = Math.min(im.width, im.height); ctx.drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, ix, mid - img / 2, img, img); }
    else { ctx.fillStyle = C.bg3; ctx.fillRect(ix, mid - img / 2, img, img); }
    ctx.restore();
    const tx = ix + img + 28, tw = W - PAD - 160 - tx;
    ctx.fillStyle = C.text; ctx.font = `${top1 ? 600 : 500} 34px "Instrument Sans", sans-serif`;
    ctx.fillText(truncateText(ctx, x.a?.name || '?', tw), tx, mid - 2);
    ctx.fillStyle = C.text3; ctx.font = '400 21px "JetBrains Mono", monospace';
    ctx.fillText(truncateText(ctx, `${FC.dayLabel(x.s.day)} · ${stageName(f, x.s.stageId)}${x.r.status === 'partial' ? ' · partial' : ''}`, tw), tx, mid + 32);
    ctx.textAlign = 'right'; ctx.fillStyle = shareScoreColor(x.r.score, C.text3); ctx.font = '600 48px "Schibsted Grotesk", sans-serif';
    ctx.fillText(fmtScore1(x.r.score), W - PAD, mid + 18); ctx.textAlign = 'left';
    if (i < rows.length - 1) { ctx.strokeStyle = C.border; ctx.beginPath(); ctx.moveTo(PAD, y0 + rowH); ctx.lineTo(W - PAD, y0 + rowH); ctx.stroke(); }
  });
  return cv.toDataURL('image/png');
}

// ─── Exports ─────────────────────────────────────────────────────────────────
const WALL_SIZES = [['1170x2532', 'iPhone 1170×2532'], ['1179x2556', 'iPhone Pro 1179×2556'], ['1290x2796', 'Pro Max 1290×2796'], ['1080x2400', 'Android 1080×2400'], ['1440x3120', 'Android 1440×3120']];
let _exp = null;

function openExportModal(fid) {
  const f = getFest(fid);
  _exp = { fid, scope: 'all', reminder: 15, wallDay: state.festDay || FC.musicDays(f)[0], wallSize: settings.wallSize || '1170x2532', perAct: 5, wallUrl: null };
  renderExportModal();
  refreshWallpaper();
}
function renderExportModal() {
  const f = getFest(_exp.fid), days = FC.musicDays(f);
  const plannedIn = d => festSlots(f.id).filter(s => s.day === d && s.planned && !s.cancelled).length;
  const scopeDays = _exp.scope === 'all' ? days : [_exp.scope];
  const nPlanned = scopeDays.reduce((t, d) => t + plannedIn(d), 0);
  const nTba = festSlots(f.id).filter(s => scopeDays.includes(s.day) && s.planned && !s.cancelled && !s.start).length;
  const nBlocks = festBlocks(f.id).filter(b => scopeDays.includes(b.day)).length;
  const pl = playlistActs(f);
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">
    <div class="modal exp-modal" style="max-width:860px;">
      <div class="modal-title">Export ${esc(f.name)}</div>
      <div class="exp-grid">
        <div class="exp-col">
          <div class="exp-sec">
            <div class="section-label">01 / Calendar</div>
            <div class="form-row"><label class="form-label">Days</label><select onchange="_exp.scope=this.value;renderExportModal();">
              <option value="all" ${_exp.scope === 'all' ? 'selected' : ''}>All music days</option>
              ${days.map(d => `<option value="${d}" ${_exp.scope === d ? 'selected' : ''}>${FC.dayLabel(d)} · ${plannedIn(d)} planned</option>`).join('')}</select></div>
            <div class="form-row"><label class="form-label">Reminder</label><div class="fm-unit"><input type="number" min="0" max="120" value="${_exp.reminder}" oninput="_exp.reminder=Math.max(0,parseInt(this.value,10)||0)"><span>min before, plus walking time</span></div></div>
            <div class="exp-hint">${nPlanned} set${nPlanned !== 1 ? 's' : ''}${nBlocks ? ` and ${nBlocks} break${nBlocks !== 1 ? 's' : ''}` : ''}${nTba ? ` (${nTba} without a time yet are left out until they get one)` : ''}. Open the file on your phone to add them to your calendar. Exporting again updates the same events.</div>
            <button class="btn btn-accent btn-sm" onclick="exportIcs()" ${nPlanned + nBlocks ? '' : 'disabled'}><i class="ti ti-calendar-down"></i> Save .ics</button>
          </div>
          <div class="exp-sec">
            <div class="section-label">03 / Spotify prep playlist</div>
            <div class="exp-hint">${pl.length} Must and Want act${pl.length !== 1 ? 's' : ''}, in running order. Per act: your Power Ranking top, else your best-scored tracks, else their newest release.</div>
            <div class="form-row"><label class="form-label">Tracks per act</label><div class="fm-unit"><input type="number" min="1" max="15" value="${_exp.perAct}" oninput="_exp.perAct=Math.min(15,Math.max(1,parseInt(this.value,10)||5))"><span>tracks</span></div></div>
            ${settings.spotifyLoggedIn
              ? `<div class="exp-hint">Logged in as <b>${esc(settings.spotifyUserName || 'you')}</b>${f.playlistId ? ' · updates your existing playlist' : ''}.</div>
                 <div class="exp-btns"><button class="btn btn-accent btn-sm" onclick="exportPlaylist(false)" ${pl.length ? '' : 'disabled'}><i class="ti ti-brand-spotify"></i> ${f.playlistId ? 'Update' : 'Create'} playlist</button>
                 <button class="btn btn-sm btn-ghost" onclick="exportPlaylist(true)" ${pl.length ? '' : 'disabled'}><i class="ti ti-link"></i> Copy track links</button></div>`
              : `<div class="exp-hint">Log in to Spotify once to create the playlist in your account. Without it, copy the track links and paste them into a playlist in Spotify desktop.</div>
                 <div class="exp-btns"><button class="btn btn-accent btn-sm" onclick="spotifyLoginFromExport()"><i class="ti ti-brand-spotify"></i> Log in to Spotify</button>
                 <button class="btn btn-sm btn-ghost" onclick="exportPlaylist(true)" ${pl.length ? '' : 'disabled'}><i class="ti ti-link"></i> Copy track links</button></div>`}
            <div id="exp-pl-status" class="exp-status"></div>
          </div>
        </div>
        <div class="exp-col">
          <div class="exp-sec">
            <div class="section-label">02 / Phone wallpaper</div>
            <div class="fm-grid2">
              <div class="form-row"><label class="form-label">Day</label><select onchange="_exp.wallDay=this.value;refreshWallpaper()">${days.map(d => `<option value="${d}" ${_exp.wallDay === d ? 'selected' : ''}>${FC.dayLabel(d)}</option>`).join('')}</select></div>
              <div class="form-row"><label class="form-label">Size</label><select onchange="_exp.wallSize=this.value;settings.wallSize=this.value;window.api.settingsWrite(settings);refreshWallpaper()">${WALL_SIZES.map(([k, l]) => `<option value="${k}" ${_exp.wallSize === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            </div>
            <div class="wall-preview" id="wall-preview"><div class="search-loading">Rendering…</div></div>
            <div class="exp-btns"><button class="btn btn-accent btn-sm" id="wall-save" onclick="saveWallpaper()" disabled><i class="ti ti-device-floppy"></i> Save PNG</button>
              <button class="btn btn-sm btn-ghost" id="wall-copy" onclick="copyWallpaper()" disabled><i class="ti ti-copy"></i> Copy</button></div>
          </div>
        </div>
      </div>
      <div class="form-actions"><button class="btn" onclick="closeModal()">Done</button></div>
    </div></div>`;
  if (_exp.wallUrl) showWallPreview();
}

function markExported(f, days) {
  festSlots(f.id).forEach(s => { if (days.includes(s.day) && s.planned && !s.cancelled) s.exp = slotSig(s); });
  f.lastExportAt = new Date().toISOString();
}

function exportItemsForDay(f, day, reminder) {
  const an = FC.analyzeDay(f, festSlots(f.id), festBlocks(f.id), day);
  let prevSlot = null;
  return an.items.map(it => {
    if (it.kind === 'slot') {
      const s = getSlot(it.id), a = getAct(s.actId), r = FC.slotRange(s, f);
      const walk = prevSlot ? FC.walkMin(f, prevSlot.stageId, s.stageId) : +(f.walkDefaultMin ?? 10);
      prevSlot = it;
      const partial = it.s !== r.s || it.e !== r.e;
      const desc = [a?.priority && a.priority !== 'unset' ? FC.PRI_LABEL[a.priority] : '', partial ? `Seeing ${FC.fmtMin(it.s)}–${FC.fmtMin(it.e)} of ${slotTimeLabel(s)}` : '', a?.notes || ''].filter(Boolean).join(' · ');
      return { uid: `${s.id}@runout-festival`, day, s: it.s, e: it.e, title: `${a?.name || '?'} · ${stageName(f, s.stageId)}`, location: stageName(f, s.stageId), desc, alarmMin: reminder + walk };
    }
    const b = festBlocks(f.id).find(x => x.id === it.id);
    return { uid: `${b.id}@runout-festival`, day, s: it.s, e: it.e, title: b.label || 'Break', desc: '', alarmMin: Math.min(reminder, 10) };
  });
}
async function exportIcs() {
  const f = getFest(_exp.fid), days = _exp.scope === 'all' ? FC.musicDays(f) : [_exp.scope];
  const items = days.flatMap(d => exportItemsForDay(f, d, _exp.reminder));
  if (!items.length) return toast('Nothing planned to export');
  const ics = FC.buildIcs(f.name, items);
  const safe = String(f.name).replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-').toLowerCase();
  const r = await window.api.saveText(ics, `${safe}${_exp.scope === 'all' ? '' : '-' + _exp.scope}.ics`, 'Calendar', 'ics');
  if (r.ok) { markExported(f, days); await saveDb(); toast(`Saved ${items.length} events`); }
}

// Wallpaper
async function refreshWallpaper() {
  const f = getFest(_exp.fid); if (!f) return;
  const [W, H] = _exp.wallSize.split('x').map(Number);
  _exp.wallUrl = await buildWallpaper(f, _exp.wallDay, W, H);
  showWallPreview();
}
function showWallPreview() {
  const el = document.getElementById('wall-preview'); if (!el) return;
  el.innerHTML = `<img src="${_exp.wallUrl}" alt="Wallpaper preview">`;
  ['wall-save', 'wall-copy'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = false; });
}
async function saveWallpaper() {
  const f = getFest(_exp.fid);
  const safe = String(f.name).replace(/[^\w\- ]/g, '').trim().replace(/\s+/g, '-').toLowerCase();
  const r = await window.api.saveImage(_exp.wallUrl, `${safe}-${_exp.wallDay}-wallpaper.png`);
  if (r.ok) { markExported(f, [_exp.wallDay]); await saveDb(); toast('Saved'); }
}
async function copyWallpaper() {
  const r = await window.api.copyImageToClipboard(_exp.wallUrl);
  if (r?.ok !== false) { const f = getFest(_exp.fid); markExported(f, [_exp.wallDay]); await saveDb(); toast('Copied'); } else toast('Copy failed');
}

async function buildWallpaper(f, day, W, H) {
  await loadShareFonts();
  const C = SHARE_C, k = W / 1170, PADX = Math.round(84 * k);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // keep the lock-screen clock area clear
  let y = Math.round(H * 0.31);
  ctx.fillStyle = C.text3; ctx.font = `500 ${Math.round(30 * k)}px "JetBrains Mono", monospace`;
  ctx.fillText(truncateText(ctx, f.name.toUpperCase(), W - PADX * 2), PADX, y);
  y += Math.round(84 * k);
  ctx.fillStyle = C.text; ctx.font = `700 ${Math.round(76 * k)}px "Schibsted Grotesk", sans-serif`;
  ctx.fillText(FC.dayLabel(day), PADX, y);
  y += Math.round(36 * k);
  ctx.strokeStyle = C.border; ctx.lineWidth = Math.max(1, k * 1.5); ctx.beginPath(); ctx.moveTo(PADX, y); ctx.lineTo(W - PADX, y); ctx.stroke();
  y += Math.round(24 * k);

  const an = FC.analyzeDay(f, festSlots(f.id), festBlocks(f.id), day);
  const items = an.items;
  const tba = sortSlots(f, festSlots(f.id).filter(s => s.day === day && !s.start && s.planned && !s.cancelled));
  const drawTba = () => {
    if (!tba.length) return;
    y += 36 * k;
    ctx.fillStyle = C.text3; ctx.font = `500 ${Math.max(32, Math.round(30 * k))}px "JetBrains Mono", monospace`;
    ctx.fillText('TIME TBA', PADX, y); y += 56 * k;
    ctx.fillStyle = C.text; ctx.font = `600 ${Math.max(32, Math.round(44 * k))}px "Schibsted Grotesk", sans-serif`;
    for (const s of tba) { if (y > H * 0.96) break; ctx.fillText(truncateText(ctx, `${getAct(s.actId)?.name || '?'}${s.stageId ? ' · ' + stageName(f, s.stageId) : ''}`, W - PADX * 2), PADX, y); y += 62 * k; }
  };
  if (!items.length) {
    if (tba.length) { drawTba(); return cv.toDataURL('image/png'); }
    ctx.fillStyle = C.text2; ctx.font = `400 ${Math.round(40 * k)}px "Instrument Sans", sans-serif`;
    ctx.fillText('Nothing planned yet', PADX, y + 80 * k);
    return cv.toDataURL('image/png');
  }
  // leave-by notes: next planned set on another stage starts before you could walk there in time
  const sets = items.filter(i => i.kind === 'slot');
  const leave = new Map();
  for (let i = 0; i < sets.length - 1; i++) {
    const a = sets[i], b = sets.slice(i + 1).find(x => x.s >= a.s && x.id !== a.id && x.stageId !== a.stageId);
    if (!b) continue;
    const w = FC.walkMin(f, a.stageId, b.stageId), at = b.s - w;
    if (w && at < a.e) leave.set(a.id, `Leave ${FC.fmtMin(at)} for ${stageName(f, getSlot(b.id)?.stageId)} · ${w} min walk`);
  }
  const avail = H * 0.95 - y - (tba.length ? (92 + tba.length * 62) * k : 0);
  const want = items.reduce((t, it) => t + (it.kind === 'slot' ? 164 : 96) * k + (leave.has(it.id) ? 52 * k : 0), 0);
  const sc = Math.min(1, avail / want);
  const fs = (px, min) => Math.max(min || 32, Math.round(px * k * sc));
  for (const it of items) {
    if (it.kind === 'slot') {
      const s = getSlot(it.id), a = getAct(s.actId);
      const rowH = 164 * k * sc;
      const timeY = y + fs(44);
      ctx.fillStyle = C.accent; ctx.font = `500 ${fs(42)}px "JetBrains Mono", monospace`;
      ctx.fillText(FC.fmtMin(it.s), PADX, timeY);
      const tx = PADX + Math.round(190 * k);
      ctx.fillStyle = C.text; ctx.font = `600 ${fs(54)}px "Schibsted Grotesk", sans-serif`;
      ctx.fillText(truncateText(ctx, a?.name || '?', W - PADX - tx), tx, timeY);
      ctx.fillStyle = C.text2; ctx.font = `400 ${fs(34)}px "Instrument Sans", sans-serif`;
      ctx.fillText(truncateText(ctx, `${stageName(f, s.stageId)} · until ${FC.fmtMin(it.e)}`, W - PADX - tx), tx, timeY + fs(50));
      y += rowH;
      if (leave.has(it.id)) {
        ctx.fillStyle = '#FFB020'; ctx.font = `500 ${fs(32)}px "Instrument Sans", sans-serif`;
        ctx.fillText(truncateText(ctx, leave.get(it.id), W - PADX - tx), tx, y - fs(14));
        y += 52 * k * sc;
      }
    } else {
      const b = festBlocks(f.id).find(x => x.id === it.id);
      const rowH = 96 * k * sc;
      ctx.fillStyle = C.text3; ctx.font = `400 ${fs(34)}px "JetBrains Mono", monospace`;
      ctx.fillText(FC.fmtMin(it.s), PADX, y + fs(40));
      ctx.fillStyle = C.text2; ctx.font = `400 ${fs(38)}px "Instrument Sans", sans-serif`;
      ctx.fillText(truncateText(ctx, `${b?.label || 'Break'} · until ${FC.fmtMin(it.e)}`, W - PADX - (PADX + 190 * k)), PADX + Math.round(190 * k), y + fs(40));
      y += rowH;
    }
  }
  drawTba();
  return cv.toDataURL('image/png');
}

// Spotify playlist
function playlistActs(f) {
  const slots = festSlots(f.id).filter(s => !s.cancelled);
  const firstKey = a => {
    const mine = slots.filter(s => s.actId === a.id);
    const pl = mine.filter(s => s.planned), use = pl.length ? pl : mine;
    if (!use.length) return 'z';
    const s = sortSlots(f, [...use])[0];
    return `${pl.length ? 'a' : 'b'}${s.day}${String(FC.dayMin(s.start, f) ?? 9999).padStart(5, '0')}`;
  };
  return festActs(f.id).filter(a => a.priority === 'must' || a.priority === 'want')
    .sort((x, y) => firstKey(x).localeCompare(firstKey(y)) || x.name.localeCompare(y.name));
}
async function tracksForAct(a, n) {
  const art = actArtist(a);
  const uriOf = t => t.spotifyUri || (t.spotifyId && !isDz(t.spotifyId) ? `spotify:track:${t.spotifyId}` : null);
  if (art) {
    const pool = getPool(art.id);
    if (pool && (pool.history || []).length) {
      const top = DC.ranked(pool).slice(0, n).map(s => ({ uri: uriOf(s), title: s.title })).filter(x => x.uri);
      if (top.length) return { source: 'Power Ranking', tracks: top };
    }
    const albums = new Set(db.albums.filter(al => al.artistId === art.id).map(al => al.id));
    const scored = db.tracks.filter(t => albums.has(t.albumId) && t.score != null && uriOf(t))
      .sort((x, y) => parseFloat(y.score) - parseFloat(x.score));
    const seen = new Set(), out = [];
    for (const t of scored) { const k = FC.normName(t.title); if (seen.has(k)) continue; seen.add(k); out.push({ uri: uriOf(t), title: t.title }); if (out.length >= n) break; }
    if (out.length) return { source: 'your scores', tracks: out };
  }
  const sp = actSpotifyId(a);
  if (sp) {
    const r = await window.api.spotifyNewestTracks(sp, n);
    if (r.ok && r.data.length) return { source: 'newest release', tracks: r.data };
  }
  return { source: null, tracks: [] };
}
async function exportPlaylist(linksOnly) {
  const f = getFest(_exp.fid), acts = playlistActs(f);
  const st = document.getElementById('exp-pl-status');
  st.innerHTML = `<span class="search-loading">Picking tracks… 0 of ${acts.length}</span>`;
  const uris = [], skipped = [], used = { 'Power Ranking': 0, 'your scores': 0, 'newest release': 0 };
  for (let i = 0; i < acts.length; i++) {
    const r = await tracksForAct(acts[i], _exp.perAct);
    if (!r.tracks.length) skipped.push(acts[i].name); else used[r.source]++;
    r.tracks.forEach(t => { if (!uris.includes(t.uri)) uris.push(t.uri); });
    st.innerHTML = `<span class="search-loading">Picking tracks… ${i + 1} of ${acts.length}</span>`;
  }
  const srcLine = Object.entries(used).filter(([, v]) => v).map(([k, v]) => `${v} from ${k}`).join(', ');
  const skipLine = skipped.length ? `<div class="pm-warn">Skipped (no tracks found): ${esc(skipped.join(', '))}</div>` : '';
  if (!uris.length) { st.innerHTML = `<div class="pm-bad">No tracks found. Link acts to Spotify or your library first.</div>`; return; }
  if (linksOnly) {
    await window.api.copyText(uris.map(u => 'https://open.spotify.com/track/' + u.split(':').pop()).join('\n'));
    st.innerHTML = `<div class="pm-ok">Copied ${uris.length} track links (${srcLine}). In Spotify desktop, open a playlist and press Ctrl+V.</div>${skipLine}`;
    return;
  }
  st.innerHTML = `<span class="search-loading">Sending ${uris.length} tracks to Spotify…</span>`;
  const r = await window.api.spotifySyncPlaylist({ playlistId: f.playlistId || null, name: `${f.name} prep`, description: 'Must and Want acts, in running order.', uris });
  if (!r.ok) {
    if (r.code === 'NO_LOGIN') { settings.spotifyLoggedIn = false; }
    st.innerHTML = `<div class="pm-bad">${esc(r.error)}</div><div class="exp-hint" style="margin-top:6px;">You can still use Copy track links.</div>`;
    return;
  }
  f.playlistId = r.data.playlistId; await saveDb();
  st.innerHTML = `<div class="pm-ok">${r.data.created ? 'Created' : 'Updated'} "${esc(f.name)} prep" with ${uris.length} tracks (${srcLine}). <a href="#" onclick="window.api.openExternal('spotify:playlist:${esc(r.data.playlistId)}');return false;">Open in Spotify</a></div>${skipLine}`;
}
async function spotifyLoginFromExport() {
  const st = document.getElementById('exp-pl-status');
  st.innerHTML = `<span class="search-loading">Waiting for you to log in in the browser…</span>`;
  const r = await window.api.spotifyLogin();
  if (r.ok) { settings = await window.api.settingsRead(); renderExportModal(); toast(`Logged in as ${r.name}`); }
  else st.innerHTML = `<div class="pm-bad">${esc(r.error)}</div><div class="exp-hint" style="margin-top:6px;">Check that <b>http://127.0.0.1:43117/callback</b> is added as a Redirect URI in your Spotify app.</div>`;
}
