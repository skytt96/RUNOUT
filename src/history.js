/* RUNOUT — score history: the "was 7" mark on the release page and the list behind it.
   The rules live in score-core.js. Loaded before the app files: no page globals at load time. */

const histItem = key => (key[0] === 'a' ? db.albums : db.tracks).find(x => x.id === key.slice(1));
const histDate = d => d ? RC.releaseDate({ releaseDate: d, year: d.slice(0, 4) }, relToday()).short : '';
// key: 'a' or 't' + id, as in rdKeyMap
function histMark(key) {
  const x = histItem(key), past = x?.scoreLog?.[x.scoreLog.length - 1]; if (!past) return '';
  const now = ScoreCore.num(x.score), up = now != null && now > past.score, dir = now == null ? '' : `<i class="ti ti-arrow-${up ? 'up' : 'down'}"></i>`;
  return `<button class="hist-mark" onclick="openModal('scoreLog','${key}')" title="Changed on ${esc(histDate(past.until))}. Click for all your scores">${dir}was ${fmtScore(past.score)}</button>`;
}
const histSlot = key => `<span class="hist-slot" data-hist="${key}">${histMark(key)}</span>`;
// Scores are saved without redrawing the page, so the marks update in place
function histRefresh() { document.querySelectorAll('[data-hist]').forEach(el => { el.innerHTML = histMark(el.dataset.hist); }); }

function histModal(key) {
  const x = histItem(key), rows = ScoreCore.history(x);
  const when = r => r.current ? (r.at ? `since ${histDate(r.at)}` : 'now') : `${r.at ? histDate(r.at) : 'earlier'} to ${histDate(r.until)}`;
  return `<div class="modal-title">${esc(x.title)}</div>
    <div class="hist-list">${rows.map(r => `<div class="hist-row ${r.current ? 'now' : ''}">
      <div class="hist-score standout-score">${fmtScore(r.score)}</div>
      <div class="hist-info">${meterHTML(r.score)}<div class="hist-when">${esc(when(r))}</div></div>
      <div class="hist-delta">${r.delta == null ? '' : `${r.delta > 0 ? '+' : '−'}${fmtScore(Math.abs(r.delta))}`}</div>
      ${r.current ? '<span class="hist-x"></span>' : `<button class="icon-btn hist-x" title="Remove this score from the history" aria-label="Remove ${fmtScore(r.score)} from the history" onclick="histRemove('${key}',${r.i})"><i class="ti ti-x"></i></button>`}
    </div>`).join('')}</div>
    <div class="form-hint">Changes on the same day count as one.</div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Close</button></div>`;
}
async function histRemove(key, i) {
  const x = histItem(key); x.scoreLog.splice(i, 1); if (!x.scoreLog.length) delete x.scoreLog;
  await saveDb(); histRefresh();
  if (x.scoreLog) openModal('scoreLog', key); else closeModal();
}

// Once per library: recover what the automatic backups still know
async function histSeed() {
  if (!_dbOk || db.scoreLogSeeded) return;
  let snaps; try { snaps = await window.api.backupScores(); } catch { return; }
  const today = rdToday(); let n = 0;
  for (const [list, k] of [[db.albums, 'a'], [db.tracks, 't']]) for (const x of list) {
    if (x.scoreLog) continue;
    const log = ScoreCore.fromSnapshots(x, k + x.id, snaps, today);
    if (log.length) { x.scoreLog = log; n += log.length; }
  }
  db.scoreLogSeeded = today; await saveDb();
  if (n) { histRefresh(); toast(`Score history is on. Found ${n} older score${n === 1 ? '' : 's'} in your backups`, 6000); }
}
