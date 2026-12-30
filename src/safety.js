/* RUNOUT — library safety (renderer): rating dates, recovery banner, Settings → Backups.
   Loaded before the inline script: no page globals at load time. */

// ─── Rating dates ────────────────────────────────────────────────────────────
// Every score change stamps ratedAt (YYYY-MM-DD); removing a score clears it.
let _rdSnap = null;
function rdKeyMap(d) {
  const m = new Map();
  for (const x of d.albums || []) m.set('a' + x.id, x.score == null || x.score === '' ? null : String(x.score));
  for (const x of d.tracks || []) m.set('t' + x.id, x.score == null || x.score === '' ? null : String(x.score));
  return m;
}
function rdSnapshot() { _rdSnap = rdKeyMap(db); }
function rdToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function rdStamp() {
  if (!_rdSnap) { rdSnapshot(); return; }
  const today = rdToday();
  const one = (x, key) => {
    const now = x.score == null || x.score === '' ? null : String(x.score);
    const was = _rdSnap.has(key) ? _rdSnap.get(key) : null;
    if (now === was) return;
    if (now == null) delete x.ratedAt; else x.ratedAt = today;
  };
  for (const x of db.albums || []) one(x, 'a' + x.id);
  for (const x of db.tracks || []) one(x, 't' + x.id);
  rdSnapshot();
}

// ─── Recovery banner ─────────────────────────────────────────────────────────
let _bkStatus = null;
async function safetyCheck() {
  try { _bkStatus = await window.api.backupStatus(); } catch { return; }
  const s = _bkStatus; if (!s || (!s.recoveredFrom && !s.locked)) return;
  let el = document.getElementById('safety-banner');
  if (!el) { el = document.createElement('div'); el.id = 'safety-banner'; document.getElementById('content')?.prepend(el); }
  if (s.locked) {
    el.className = 'safety-banner danger';
    el.innerHTML = `<i class="ti ti-alert-triangle"></i><div><b>RUNOUT couldn't read your library and found no backup to restore.</b> Saving is paused so nothing gets overwritten.${s.corruptFile ? ` The unreadable file was kept as <span class="mono">${esc(s.corruptFile)}</span>.` : ''}</div><button class="btn btn-sm" onclick="switchTab('settings')">Backups</button>`;
  } else {
    const when = s.recoveredAt ? new Date(s.recoveredAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    el.className = 'safety-banner';
    el.innerHTML = `<i class="ti ti-lifebuoy"></i><div><b>Your library file was damaged, so RUNOUT restored it from a backup</b> (<span class="mono">${esc(s.recoveredFrom)}</span>${when ? `, ${esc(when)}` : ''}). Anything you changed after that backup is missing.${s.corruptFile ? ` The damaged file was kept as <span class="mono">${esc(s.corruptFile)}</span>.` : ''}</div><button class="icon-btn" onclick="this.parentElement.remove()" title="Dismiss"><i class="ti ti-x"></i></button>`;
  }
}

// ─── Settings → Backups ──────────────────────────────────────────────────────
function bkSettingsHtml() {
  setTimeout(bkLoadList, 0);
  return `<div class="settings-section">
    <div class="settings-section-title">Backups</div>
    <div class="settings-row">
      <div>
        <div class="settings-row-label">Automatic backups</div>
        <div class="settings-row-hint">A copy of your library is saved every day you use RUNOUT, and again when you quit. RUNOUT keeps the last 7 days plus one per week for 4 weeks.</div>
      </div>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="bkNow()"><i class="ti ti-device-floppy"></i> Back up now</button>
        <button class="btn btn-sm btn-ghost" onclick="window.api.backupOpenFolder()"><i class="ti ti-folder"></i> Open folder</button>
      </div>
    </div>
    <div id="bk-list" class="bk-list"><div class="settings-row-hint">Loading backups…</div></div>
  </div>`;
}
async function bkLoadList() {
  const el = document.getElementById('bk-list'); if (!el) return;
  let list = [];
  try { list = await window.api.backupList(); } catch {}
  if (!list.length) { el.innerHTML = `<div class="settings-row-hint">No backups yet. The first one is made the next time RUNOUT starts, or press Back up now.</div>`; return; }
  const fmtDate = b => {
    const d = new Date(b.mtime);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  };
  el.innerHTML = list.map(b => `<div class="bk-row">
      <div class="bk-when">${esc(fmtDate(b))}${b.kind === 'pre-restore' ? ' <span class="bk-tag">before restore</span>' : ''}</div>
      <div class="bk-counts">${b.valid ? `${b.artists} artists · ${b.releases} releases · ${b.rated} rated` : '<span style="color:var(--danger)">damaged</span>'}</div>
      <div class="bk-size">${(b.size / 1048576).toFixed(1)} MB</div>
      ${b.valid ? `<button class="btn btn-sm btn-ghost" onclick="bkRestore('${esc(b.file)}','${esc(fmtDate(b))}')"><i class="ti ti-history"></i> Restore</button>` : '<span></span>'}
    </div>`).join('');
}
async function bkNow() {
  try { await saveDb(); await window.api.dbFlush(); } catch {}
  const r = await window.api.backupNow();
  toast(r.ok ? 'Backup saved' : 'Backup failed');
  bkLoadList();
}
async function bkRestore(file, label) {
  if (!confirm(`Restore your library from ${label}?\n\nYour current library is saved as a "before restore" backup first, then RUNOUT restarts.`)) return;
  const r = await window.api.backupRestore(file);
  if (r.ok) toast('Restoring… RUNOUT restarts in a moment', 5000);
  else toast('Restore failed: ' + (r.error || 'unknown error'), 5000);
}
