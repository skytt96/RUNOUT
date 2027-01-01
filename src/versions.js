/* RUNOUT — other versions and shared songs in the app: the fold-out on the artist page,
   the notes on the release page, and the library-wide helpers other pages use.
   The rules live in version-core.js. Loaded before the app files: no page globals at load time. */

// Worked out once per change; saving or loading the library clears it
let _vx = null, _filled = 0;   // _filled: scores filled in since the start
function vxClear() { _vx = null; }
function vx() { return _vx || (_vx = { ...VersionCore.versions(db), songs: VersionCore.sameSongs(db), albums: new Map(db.albums.map(a => [a.id, a])) }); }
const isAlt = al => vx().isAlt(al.id);
const mainReleases = list => list.filter(al => !isAlt(al));
// What counts in lists and totals: main releases, and another version only if you scored it
const countedReleases = list => list.filter(al => !isAlt(al) || al.score != null);
const uniqueSongs = tracks => VersionCore.unique(tracks, vx().songs, vx().albums, vx().isAlt);

// Called on every save, before score history looks at what changed (safety.js).
// was: the scores at the last save, by 't' + id
function shareScores(was) {
  const r = VersionCore.share(db, t => was.has('t' + t.id) ? was.get('t' + t.id) : undefined);
  for (const t of r.filled) was.set('t' + t.id, ScoreCore.num(t.score));        // not a new rating: keeps the date it was given
  const touched = new Set([...r.filled, ...r.set].map(t => t.albumId));
  for (const al of db.albums) if (touched.has(al.id) && !al.listened && db.tracks.every(t => t.albumId !== al.id || NP.isHeard(t))) al.listened = true;
  _filled += r.filled.length;
  return r.filled.length;
}
// Once per library: songs you already rated on another release
async function shareSeed() {
  if (!_dbOk || db.songsShared) return;
  db.songsShared = rdToday(); await saveDb();
  const n = _filled;
  if (n > 0) toast(`${n} song${n === 1 ? '' : 's'} you'd already rated on another release now ${n === 1 ? 'has' : 'have'} that score everywhere`, 7000);
}

// ─── Artist page ─────────────────────────────────────────────────────────────
const _ver = { open: new Set() };
const verCount = (n, w = 'version') => `${n} ${w}${n === 1 ? '' : 's'}`;
function verButton(al) {
  const n = (vx().kids.get(al.id) || []).length; if (!n) return '';
  const on = _ver.open.has(al.id);
  return `<button class="ver-btn ${on ? 'on' : ''}" aria-expanded="${on}" onclick="event.stopPropagation();verToggle('${al.id}','${al.artistId}')">+${verCount(n)}<i class="ti ti-chevron-down"></i></button>`;
}
function verToggle(key, artistId) { _ver.open[_ver.open.has(key) ? 'delete' : 'add'](key); renderDiscResults(artistId); }
const verRow = al => `<div class="ver-row" onclick="goAlbum('${al.id}')">
    <div class="ver-thumb">${al.cover ? `<img src="${esc(al.cover)}" alt="" loading="lazy" onerror="this.remove()">` : '<i class="ti ti-vinyl"></i>'}</div>
    <div class="ver-title">${esc(al.title)}${al.listened ? ' <span class="listened-dot" title="Listened"></span>' : ''}</div>
    <span class="ver-sub">${esc(typeLabel(al.type))} · ${yearHtml(al)}</span>
    <span class="ver-score standout-score">${al.score != null ? fmtScore(al.score) : ''}</span>
    <button class="icon-btn" title="Make this a main release" aria-label="Make ${esc(al.title)} a main release" onclick="event.stopPropagation();verSet('${al.id}','main')"><i class="ti ti-arrow-bar-to-up"></i></button>
  </div>`;
const verPanel = al => _ver.open.has(al.id) && vx().kids.has(al.id) ? `<div class="ver-panel">${vx().kids.get(al.id).map(verRow).join('')}</div>` : '';
// Remixes of songs that aren't in the library
function verOrphans(artistId) {
  const list = db.albums.filter(al => al.artistId === artistId && vx().parent.get(al.id) === null).sort((x, y) => byDate(y, x)); if (!list.length) return '';
  const key = 'none:' + artistId, on = _ver.open.has(key);
  return `<div class="ver-rest"><button class="ver-btn ${on ? 'on' : ''}" aria-expanded="${on}" onclick="verToggle('${key}','${artistId}')">${verCount(list.length, 'remix or version').replace('remix or versions', 'remixes and versions')} without the original<i class="ti ti-chevron-down"></i></button>${on ? `<div class="ver-panel">${list.map(verRow).join('')}</div>` : ''}</div>`;
}
async function verSet(id, to) {
  const al = db.albums.find(x => x.id === id); if (!al) return;
  if (to) al.versionOf = to; else delete al.versionOf;
  await saveDb(); render(); toast(to === 'main' ? `${al.title} is a main release now` : 'Saved');
}

// ─── Release page ────────────────────────────────────────────────────────────
function verNote(al) {
  const V = vx(), out = [];
  if (V.isAlt(al.id)) {
    const p = V.albums.get(V.parent.get(al.id));
    out.push(`<span>${p ? `Another version of <a onclick="goAlbum('${p.id}')">${esc(p.title)}</a>` : 'A remix or version'}</span><button class="btn btn-sm btn-ghost" onclick="verSet('${al.id}','main')">Make it a main release</button>`);
  } else {
    const ts = db.tracks.filter(t => t.albumId === al.id), gs = ts.map(t => V.songs.get(t.id));
    const on = ts.length && gs.every(Boolean) ? gs[0].map(t => V.albums.get(t.albumId)).find(o => o.id !== al.id && !V.isAlt(o.id) && db.tracks.filter(t => t.albumId === o.id).length > ts.length && gs.every(g => g.some(t => t.albumId === o.id))) : null;
    if (on) out.push(`<span>${ts.length === 1 ? 'This song is' : `All ${ts.length} songs are`} also on <a onclick="goAlbum('${on.id}')">${esc(on.title)}</a>, with the same scores</span>`);
  }
  return out.length ? `<div class="ver-note">${out.join('')}</div>` : '';
}
// In the Edit release dialog
function verField(al) {
  if (!al) return '';
  const auto = vx().isAlt(al.id) && !al.versionOf ? 'other version' : 'main release', v = al.versionOf || '';
  return `<div class="form-row"><label class="form-label">In the discography</label><select id="f-version">
    <option value="">Automatic${al.versionOf ? '' : ` (${auto})`}</option><option value="main" ${v === 'main' ? 'selected' : ''}>Main release</option><option value="other" ${v === 'other' ? 'selected' : ''}>Other version</option></select></div>`;
}
