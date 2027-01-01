/* RUNOUT — rolling library backups (main process).
   backups/runout-YYYY-MM-DD.json : one per day, refreshed on quit
   backups/runout-pre-restore-<stamp>.json : snapshot taken before a restore (last 5 kept)
   Retention: newest 7 daily files + newest file of each of the 4 ISO weeks before those. */
const fs = require('fs');
const path = require('path');

const DAILY_RE = /^runout-(\d{4}-\d{2}-\d{2})\.json$/;
const PRE_RE = /^runout-pre-restore-[\d-]+\.json$/;

function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function stamp(d = new Date()) {
  return today(d) + '-' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
}
// ISO week key, e.g. "2026-W42"
function isoWeek(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const wk = 1 + Math.round(((d - firstThu) / 864e5 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`;
}

// Pure: which daily dates to keep (dates sorted any order).
function keepDates(dates, { daily = 7, weekly = 4 } = {}) {
  const sorted = [...new Set(dates)].sort().reverse();
  const keep = new Set(sorted.slice(0, daily));
  const seenWeeks = new Set(sorted.slice(0, daily).map(isoWeek));
  let weeks = 0;
  for (const d of sorted.slice(daily)) {
    if (weeks >= weekly) break;
    const w = isoWeek(d);
    if (seenWeeks.has(w)) continue;
    seenWeeks.add(w); keep.add(d); weeks++;
  }
  return keep;
}

// A library file is "valid" when it parses and has the core arrays.
function readValid(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!j || typeof j !== 'object' || !(Array.isArray(j.albums) || Array.isArray(j.groups))) return null;
    return j;
  } catch { return null; }
}
function counts(j) {
  const al = j.albums || [], tr = j.tracks || [];
  return {
    artists: (j.artists || j.groups || []).length,
    releases: al.length,
    rated: al.filter(a => a.score != null).length + tr.filter(t => t.score != null).length
  };
}

function makeBackups(dataDir) {
  const dir = path.join(dataDir, 'backups');
  const ensure = () => { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); };

  function files() {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => DAILY_RE.test(f) || PRE_RE.test(f));
  }
  function prune() {
    const all = files();
    const dates = all.map(f => (f.match(DAILY_RE) || [])[1]).filter(Boolean);
    const keep = keepDates(dates);
    for (const f of all) {
      const m = f.match(DAILY_RE);
      if (m && !keep.has(m[1])) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
    }
    const pre = all.filter(f => PRE_RE.test(f)).sort().reverse();
    for (const f of pre.slice(5)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  }
  // Copy dbPath into today's file. overwrite=false → only if today has none yet.
  function daily(dbPath, { overwrite = false } = {}) {
    try {
      if (!fs.existsSync(dbPath) || !readValid(dbPath)) return null;
      ensure();
      const out = path.join(dir, `runout-${today()}.json`);
      if (!overwrite && fs.existsSync(out)) return out;
      fs.copyFileSync(dbPath, out);
      prune();
      return out;
    } catch (e) { console.error('Backup failed:', e.message); return null; }
  }
  function preRestore(dbPath) {
    try {
      if (!fs.existsSync(dbPath)) return null;
      ensure();
      const out = path.join(dir, `runout-pre-restore-${stamp()}.json`);
      fs.copyFileSync(dbPath, out); prune(); return out;
    } catch (e) { console.error('Pre-restore snapshot failed:', e.message); return null; }
  }
  function list() {
    return files().map(f => {
      const full = path.join(dir, f), st = fs.statSync(full), j = readValid(full);
      const m = f.match(DAILY_RE);
      return { file: f, kind: m ? 'daily' : 'pre-restore', date: m ? m[1] : f.slice(19, 29),
        mtime: st.mtimeMs, size: st.size, valid: !!j, ...(j ? counts(j) : {}) };
    }).sort((a, b) => b.mtime - a.mtime);
  }
  // Newest valid candidate among backups + extra files (e.g. runout.backup.json)
  function newestValid(extra = []) {
    const c = [...files().map(f => path.join(dir, f)), ...extra.filter(f => fs.existsSync(f))]
      .map(f => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { f, t } of c) if (readValid(f)) return { file: f, mtime: t };
    return null;
  }
  // Every score in the daily copies (and in extra files, dated by when they were made),
  // for recovering score history. → [{ date, scores: { 'a<id>' | 't<id>': [score, ratedAt] } }]
  function scores(extra = []) {
    const src = files().map(f => [path.join(dir, f), (f.match(DAILY_RE) || [])[1]]).filter(x => x[1]);
    for (const f of extra) if (fs.existsSync(f)) src.push([f, today(fs.statSync(f).mtime)]);
    return src.map(([f, date]) => {
      const j = readValid(f); if (!j) return null;
      const out = {};
      for (const [list, k] of [[j.albums, 'a'], [j.tracks, 't']]) for (const x of list || []) if (x.score != null && x.score !== '') out[k + x.id] = [x.score, x.ratedAt || null];
      return { date, scores: out };
    }).filter(Boolean);
  }
  function pathOf(file) {
    if (!(DAILY_RE.test(file) || PRE_RE.test(file))) throw new Error('Not a backup file');
    return path.join(dir, file);
  }
  return { dir, daily, preRestore, list, newestValid, scores, pathOf, prune };
}

module.exports = { makeBackups, keepDates, isoWeek, readValid, counts, today, stamp };
