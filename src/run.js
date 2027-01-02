/* RUNOUT — Album Run: pick a release, play it on Spotify, score each track as it
   finishes, then wrap up with a release score. Follows Now Playing (while RUNOUT is
   visible) and Spotify's recently-played list (catches what you heard while it wasn't).
   Loaded before the inline script: no page globals at load time. */

const RUNC = window.RunCore;
const RUN_KEY = 'runout.albumRun';
const _run = { s: null, lastRecent: 0, recentBusy: false, sig: '', suggestId: null, skipSuggest: [] };

function runLoad() { try { const j = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); _run.s = j && j.v === 1 ? j : null; } catch { _run.s = null; } }
function runPersist() { try { if (_run.s) localStorage.setItem(RUN_KEY, JSON.stringify(_run.s)); else localStorage.removeItem(RUN_KEY); } catch {} }
function runAlbum() { return _run.s ? db.albums.find(a => a.id === _run.s.albumId) : null; }
function runTrack(id) { return db.tracks.find(t => t.id === id); }
const runScoreOf = id => { const t = runTrack(id); return t && t.score != null ? t.score : null; };
function runActive(albumId) { return !!_run.s && (!albumId || _run.s.albumId === albumId); }

// ─── Start / stop ────────────────────────────────────────────────────────────
async function runStart(albumId) {
  if (!npReady()) { toast('Log in to Spotify in Settings first — Album Run follows what you play', 4500); return; }
  if (_run.s && _run.s.albumId !== albumId) {
    const cur = runAlbum();
    if (!confirm(`Abandon your Album Run of ${cur ? cur.title : 'the current release'}? Scores you gave are kept.`)) return;
  }
  const al = db.albums.find(a => a.id === albumId); if (!al) return;
  let tracks = db.tracks.filter(t => t.albumId === al.id);
  if (!tracks.length && al.spotifyId) {
    toast('Getting tracks from Spotify…');
    try { await fillAlbumTracks(al); await saveDb(); } catch (e) { toast('Could not get tracks: ' + e.message, 4000); return; }
    tracks = db.tracks.filter(t => t.albumId === al.id);
  }
  if (!tracks.length) { toast('This release has no tracks to rate yet'); return; }
  tracks.sort((x, y) => x.num - y.num);
  _run.s = RUNC.newRun(al.id, tracks.map(t => t.id), Date.now());
  RUNC.syncScores(_run.s, runScoreOf);
  _run.lastRecent = 0; runPersist();
  if (al.spotifyUri) { try { window.api.openExternal(al.spotifyUri); } catch {} }
  npOpenAlbum(al.id);
  runRender(true);
  toast(al.spotifyUri ? 'Album Run started — press play in Spotify' : 'Album Run started — play it on Spotify', 3500);
}
function runAbandon() {
  if (!_run.s) return;
  if (!confirm('Abandon this Album Run? Scores you gave are kept.')) return;
  runEnd();
}
function runEnd() { const id = _run.s?.albumId; _run.s = null; runPersist(); runRender(true); if (id && state.albumId === id) refreshView(); }
function runFinish() { if (!_run.s) return; _run.s.phase = 'wrap'; runPersist(); runRender(true); }
function runBackToTracks() { if (!_run.s) return; _run.s.phase = 'run'; runPersist(); runRender(true); }

// ─── Tracking ────────────────────────────────────────────────────────────────
function runMapSp(sp) {
  if (!sp || sp.type !== 'track') return null;
  const ids = _run.s.order;
  if (sp.spotifyId) { const t = db.tracks.find(x => ids.includes(x.id) && x.spotifyId === sp.spotifyId); if (t) return t.id; }
  try { const m = npMatch(sp); if (m.track && ids.includes(m.track.id)) return m.track.id; } catch {}
  return null;
}
// Called from every Now Playing poll (RUNOUT visible) — see nowplaying.js.
function runTick() {
  if (!_run.s) return;
  if (!runAlbum()) { runEnd(); return; }
  const now = Date.now();
  let changed = RUNC.observeNow(_run.s, runMapSp(_np.now?.track), now);
  if (now - _run.lastRecent > 20000) runPullRecent();
  RUNC.syncScores(_run.s, runScoreOf);
  if (_run.s.phase === 'run' && RUNC.complete(_run.s)) { _run.s.phase = 'wrap'; changed = true; }
  if (changed) runPersist();
  runRender();
  runDecorate();
}
async function runPullRecent() {
  if (_run.recentBusy || !_run.s) return;
  _run.recentBusy = true; _run.lastRecent = Date.now();
  try {
    const r = await window.api.spotifyRecentlyPlayed();
    if (r && r.ok && _run.s) {
      const items = (r.data || []).map(x => ({ trackId: runMapSp(x.track), playedAt: Date.parse(x.playedAt) || 0 }));
      if (RUNC.observeRecent(_run.s, items)) {
        RUNC.syncScores(_run.s, runScoreOf);
        if (_run.s.phase === 'run' && RUNC.complete(_run.s)) _run.s.phase = 'wrap';
        runPersist(); runRender(); runDecorate();
      }
    }
  } catch {}
  _run.recentBusy = false;
}

// ─── Scoring from the card ───────────────────────────────────────────────────
async function runScoreDue(trackId) {
  const inp = document.getElementById('run-score'); if (!inp) return;
  const raw = inp.value.trim().replace(',', '.');
  if (raw === '') { inp.focus(); return; }
  const f = parseFloat(raw);
  if (isNaN(f) || f < 1 || f > 10) { toast('Scores go from 1 to 10'); inp.focus(); return; }
  await npRate(trackId, String(f));
  if (_run.s) { _run.s.done[trackId] = 'scored'; if (RUNC.complete(_run.s)) _run.s.phase = 'wrap'; runPersist(); }
  runRender(true, true); runDecorate();
}
function runSkip(trackId) {
  if (!_run.s) return;
  _run.s.done[trackId] = 'skipped';
  if (RUNC.complete(_run.s)) _run.s.phase = 'wrap';
  runPersist(); runRender(true, true); runDecorate();
}
async function runSaveWrap(share) {
  const al = runAlbum(); if (!al) { runEnd(); return; }
  const raw = (document.getElementById('run-rel-score')?.value || '').trim().replace(',', '.');
  const listened = !!document.getElementById('run-listened')?.checked;
  if (raw !== '') {
    const f = parseFloat(raw);
    if (isNaN(f) || f < 1 || f > 10) { toast('Scores go from 1 to 10'); return; }
    al.score = parseFloat(f.toFixed(2));
  }
  if (listened) al.listened = true;
  etchSave(al, document.getElementById('run-etch')?.value);
  await saveDb();
  const title = al.title, id = al.id, sc = al.score;
  _run.s = null; runPersist(); runRender(true);
  if (state.albumId === id) refreshView();
  toast(sc != null ? `${title} · ${parseFloat(sc).toFixed(2)} — run complete` : `${title} — run complete`, 3000);
  if (share) openShareModal(id);
}

// ─── Card ────────────────────────────────────────────────────────────────────
function runCardHtml() {
  const r = _run.s, al = runAlbum(); if (!r || !al) return '';
  const ar = getArtist(al.artistId);
  const p = RUNC.progress(r, runScoreOf);
  const head = `<div class="run-hd"><span class="run-eyebrow"><i class="ti ti-player-play-filled"></i> Album Run · ${p.scored}/${p.total} scored</span>
      <button class="icon-btn" onclick="npOpenAlbum('${al.id}')" title="Open the release"><i class="ti ti-disc"></i></button>
      <button class="icon-btn" onclick="runAbandon()" title="Abandon run"><i class="ti ti-x"></i></button></div>
    <div class="run-rel">${al.cover ? `<img src="${esc(al.cover)}" alt="">` : '<div class="run-cover-empty"></div>'}<div><div class="run-rel-title">${esc(al.title)}</div><div class="run-rel-sub">${esc(ar?.name || '')}</div></div></div>`;
  if (r.phase === 'wrap') {
    const avg = RUNC.suggest(r.order.map(runScoreOf));
    const pre = al.score != null ? al.score : (avg != null ? avg.toFixed(2) : '');
    return head + `<div class="run-body">
      <div class="run-label">Wrap-up</div>
      <div class="run-hint">${avg != null ? `Track average <b data-band="${scoreBand(avg)}">${avg.toFixed(2)}</b> · ${p.scored} of ${p.total} tracks scored` : 'No tracks scored — the release score is up to you.'}${al.score != null ? ` · current release score ${parseFloat(al.score).toFixed(2)}` : ''}</div>
      <div class="run-score-row"><input id="run-rel-score" class="album-score-input run-input" type="text" inputmode="decimal" placeholder="1–10" value="${pre}" oninput="paintScore(this);runLiveMeter(this)" onkeydown="if(event.key==='Enter')runSaveWrap(false)">${meterHTML(pre)}</div>
      <label class="run-check"><input type="checkbox" id="run-listened" ${al.listened ? 'checked disabled' : 'checked'}> Mark as listened</label>
      ${etchField('run-etch')}
      <div class="run-actions"><button class="btn btn-sm btn-ghost" onclick="runBackToTracks()">Back</button><button class="btn btn-sm" onclick="runSaveWrap(true)"><i class="ti ti-share-2"></i> Save &amp; share</button><button class="btn btn-sm btn-accent" onclick="runSaveWrap(false)">Save</button></div>
    </div>`;
  }
  const dueIds = RUNC.due(r);
  if (dueIds.length) {
    const t = runTrack(dueIds[0]);
    return head + `<div class="run-body">
      <div class="run-label">Score it${dueIds.length > 1 ? ` · ${dueIds.length} waiting` : ''}</div>
      <div class="run-track"><span class="run-num">${t.num}</span>${esc(t.title)}</div>
      <div class="run-score-row"><input id="run-score" class="track-score-input run-input" type="text" inputmode="decimal" placeholder="1–10" autocomplete="off"
        oninput="paintScore(this);runLiveMeter(this)" onkeydown="if(event.key==='Enter'){event.preventDefault();runScoreDue('${t.id}')}else if(event.key==='Escape'){event.preventDefault();runSkip('${t.id}')}">${meterHTML(null)}</div>
      <div class="run-actions"><span class="run-keys">Enter save · Esc skip</span><button class="btn btn-sm btn-ghost" onclick="runSkip('${t.id}')">Skip</button><button class="btn btn-sm btn-accent" onclick="runScoreDue('${t.id}')">Save</button></div>
    </div>`;
  }
  const nowT = r.nowId ? runTrack(r.nowId) : null;
  const next = r.order.map(runTrack).find(t => t && !r.done[t.id] && !r.played[t.id]);
  return head + `<div class="run-body">
    ${nowT ? `<div class="run-label">Now playing</div><div class="run-track"><span class="run-num">${nowT.num}</span>${esc(nowT.title)}</div><div class="run-hint">You'll score it when it ends.</div>`
      : `<div class="run-label">Waiting for Spotify</div><div class="run-hint">${next ? `Play <b>${esc(next.title)}</b> — RUNOUT follows along and asks for a score as each track ends.` : 'Every track is played. Finish to wrap up.'}</div>`}
    <div class="run-actions">${al.spotifyUri ? `<button class="btn btn-sm btn-ghost" onclick="window.api.openExternal('${esc(al.spotifyUri)}')"><i class="ti ti-brand-spotify"></i> Spotify</button>` : ''}<button class="btn btn-sm" onclick="runFinish()">Finish</button></div>
  </div>`;
}
function runLiveMeter(inp) { const m = inp.parentElement.querySelector('.meter'); if (m) m.outerHTML = meterHTML(inp.value === '' ? null : inp.value.replace(',', '.')); }
// force: rebuild even when unchanged. focusNext: focus the new score field after a save/skip.
function runRender(force, focusNext) {
  let el = document.getElementById('run-card');
  if (!_run.s) { if (el) el.remove(); _run.sig = ''; document.body.classList.remove('run-on'); return; }
  if (!el) { el = document.createElement('div'); el.id = 'run-card'; document.body.appendChild(el); }
  document.body.classList.add('run-on');
  const r = _run.s, dueIds = RUNC.due(r);
  const sig = JSON.stringify([r.phase, dueIds[0] || null, dueIds.length, r.nowId, RUNC.progress(r, runScoreOf), runAlbum()?.score]);
  if (!force && sig === _run.sig) return;
  // Never yank a field you're typing in.
  if (!force && el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const hadNoDue = !_run.sig || JSON.parse(_run.sig)[1] == null;
  _run.sig = sig;
  el.innerHTML = runCardHtml();
  const inp = document.getElementById('run-score') || (r.phase === 'wrap' ? document.getElementById('run-rel-score') : null);
  if (inp && typeof paintScore === 'function') paintScore(inp);
  const idle = !document.activeElement || document.activeElement === document.body;
  if (inp && document.hasFocus() && (focusNext || (idle && (hadNoDue || r.phase === 'wrap')))) inp.focus();
}
// Highlight the playing / waiting / skipped rows on the release page.
function runDecorate() {
  if (!_run.s || state.albumId !== _run.s.albumId) return;
  const r = _run.s, dueIds = new Set(RUNC.due(r));
  document.querySelectorAll('.track-row[data-track-id]').forEach(row => {
    const id = row.dataset.trackId;
    row.classList.toggle('run-now', r.nowId === id);
    row.classList.toggle('run-due', dueIds.has(id));
    row.classList.toggle('run-skip', r.done[id] === 'skipped');
  });
}

// ─── Entry points ────────────────────────────────────────────────────────────
function runButtonHtml(al) {
  if (_run.s && _run.s.albumId === al.id) return `<button class="btn btn-sm run-btn on" onclick="runRender(true)" title="This release is in an Album Run"><i class="ti ti-player-play-filled"></i> In run</button>`;
  if (!al.spotifyId && !db.tracks.some(t => t.albumId === al.id)) return '';
  return `<button class="btn btn-sm run-btn" onclick="runStart('${al.id}')" title="Listen through on Spotify and score each track as it ends"><i class="ti ti-player-play"></i> Album Run</button>`;
}
function runSuggestHtml() {
  if (_run.s) {
    const al = runAlbum();
    return al ? `<div class="run-suggest"><div class="run-suggest-hd">Album Run in progress</div><div class="run-suggest-row"><div class="rel-cover sm">${al.cover ? `<img src="${esc(al.cover)}" alt="">` : ''}</div><div class="run-suggest-meta"><div class="backlog-title">${esc(al.title)}</div><div class="backlog-sub">${esc(getArtist(al.artistId)?.name || '')}</div></div><button class="btn btn-sm" onclick="npOpenAlbum('${al.id}')">Open</button></div></div>` : '';
  }
  let al = _run.suggestId ? db.albums.find(a => a.id === _run.suggestId && !a.listened && a.score == null) : null;
  if (!al) {
    al = RUNC.pickSuggestion(db, { exclude: _run.skipSuggest });
    if (!al && _run.skipSuggest.length) { _run.skipSuggest = []; al = RUNC.pickSuggestion(db); }
    _run.suggestId = al ? al.id : null;
  }
  if (!al) return '';
  const ar = getArtist(al.artistId);
  return `<div class="run-suggest"><div class="run-suggest-hd">Next up from your backlog</div>
    <div class="run-suggest-row"><div class="rel-cover sm">${al.cover ? `<img src="${esc(al.cover)}" alt="">` : ''}</div>
      <div class="run-suggest-meta"><div class="backlog-title">${esc(al.title)}</div><div class="backlog-sub">${esc(ar?.name || '')} · ${esc(typeLabel(al.type) || '')} · ${esc(al.year || '')}</div></div>
      <button class="btn btn-sm btn-ghost" onclick="runAnotherSuggestion()" title="Suggest another"><i class="ti ti-arrows-shuffle"></i></button>
      <button class="btn btn-sm btn-accent" onclick="runStart('${al.id}')"><i class="ti ti-player-play"></i> Start Album Run</button>
    </div></div>`;
}
function runAnotherSuggestion() { if (_run.suggestId) _run.skipSuggest.push(_run.suggestId); _run.suggestId = null; npRerenderPage(); }

runLoad();
