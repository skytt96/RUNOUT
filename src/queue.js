/* RUNOUT — rating queue: everything unrated, one song at a time, by keyboard.
   The page with the piles and the full-screen rater. What goes in which pile lives in
   queue-core.js. Loaded before the app files: no page globals at load time. */

const QC = window.QueueCore;
const Q_SKIP = 'runout.queueSkips';
const Q_PILES = [
  ['played', 'Most played', 'Songs you know by heart, from your Last.fm plays', 'ti-headphones'],
  ['almost', 'Almost done', 'Releases where you\'ve rated some of the songs', 'ti-progress-check'],
  ['heard', 'Listened', 'Releases you\'ve heard, with no song rated yet', 'ti-ear'],
  ['releases', 'Release scores', 'Every song is rated, the release isn\'t', 'ti-disc']
];
const _q = { artist: 'all', run: null };

function qSkips() { try { const j = JSON.parse(localStorage.getItem(Q_SKIP) || '{}'), now = Date.now(); return Object.fromEntries(Object.entries(j).filter(([, at]) => QC.stillResting(at, now))); } catch { return {}; } }
function qSkipSave(s) { try { localStorage.setItem(Q_SKIP, JSON.stringify(s)); } catch {} }
function qPiles() {
  const V = vx(), skips = qSkips(), name = new Map(db.artists.map(a => [a.id, a.name])), map = lfReady() && _lf.idx?.tracksMap;
  const albums = db.albums.filter(al => !V.isAlt(al.id) && (_q.artist === 'all' || al.artistId === _q.artist)), ids = new Set(albums.map(a => a.id));
  const tracks = db.tracks.filter(t => ids.has(t.albumId));
  return QC.piles({ albums, tracks, songs: uniqueSongs(tracks), resting: id => !!skips[id],
    plays: t => map ? LF.trackCount(map, name.get(V.albums.get(t.albumId).artistId) || '', t.title) || 0 : 0 });
}

// ─── Page ────────────────────────────────────────────────────────────────────
function renderQueueView() {
  const root = document.getElementById('view-root');
  if (lfReady() && !_lf.idx && !_lf.idxError) lfEnsureIndex().then(() => { if (state.tab === 'queue' && !state.artistId && !_q.run) renderQueueView(); });
  const P = qPiles(), skipped = Object.keys(qSkips()).length, since = EC.addDays(rdToday(), -6);
  const week = uniqueSongs(db.tracks.filter(t => t.score != null && t.ratedAt >= since)).length;
  const sub = { played: n => !lfReady() ? 'Add Last.fm in Settings to use this one' : !_lf.idx ? _lf.idxError ? 'Last.fm didn\'t answer' : 'Loading your plays…' : null,
    almost: n => `on ${plural(new Set(P.almost.map(x => x.albumId)).size, 'release')}`, heard: n => `on ${plural(new Set(P.heard.map(x => x.albumId)).size, 'release')}` };
  const first = Q_PILES.find(([k]) => P[k].length)?.[0];
  root.innerHTML = `<div class="page-header"><div><div class="page-title">Rating queue</div><div class="rc-dim" style="font-size:12px;margin-top:2px;">One song at a time. Type a score, press Enter, next.</div></div>
      <div class="page-actions"><select class="bias-filter" aria-label="Artist" onchange="_q.artist=this.value;renderQueueView()"><option value="all">All artists</option>${[...db.artists].sort((a, b) => a.name.localeCompare(b.name)).map(a => `<option value="${a.id}" ${_q.artist === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div></div>
    <div class="q-piles">${Q_PILES.map(([k, label, hint, icon]) => { const n = P[k].length, extra = sub[k]?.(n); return `<button class="q-pile ${k === first ? 'first' : ''}" ${n ? '' : 'disabled'} onclick="qStart('${k}')">
      <span class="q-pile-hd"><i class="ti ${icon}"></i> ${label}</span><span class="q-n">${n}</span><span class="q-unit">${k === 'releases' ? (n === 1 ? 'release' : 'releases') : n === 1 ? 'song' : 'songs'}${extra && n ? ' ' + extra : ''}</span>
      <span class="q-hint">${!n && extra && k === 'played' ? extra : hint}</span></button>`; }).join('')}</div>
    <div class="q-foot">${week ? `<span><b>${week}</b> ${week === 1 ? 'song' : 'songs'} rated in the last 7 days</span>` : ''}
      ${skipped ? `<span>${skipped} skipped, back within ${QC.SKIP_DAYS} days <button class="btn btn-sm btn-ghost" onclick="qSkipSave({});renderQueueView()">Bring them back now</button></span>` : ''}</div>
    ${first ? '' : `<div class="empty-state"><i class="ti ti-list-check"></i><p>${db.tracks.length ? 'Nothing left to rate here.<br><span style="font-size:12px;">Mark a release as listened and its songs show up.</span>' : 'Add an artist first.'}</p></div>`}`;
}

// ─── The rater ───────────────────────────────────────────────────────────────
// run: { pile, items, i, rated, undo: [{ item, i, … what to put back }] }
function qStart(pile) {
  const items = qPiles()[pile]; if (!items.length) return;
  _q.run = { pile, items, i: 0, rated: 0, undo: [] };
  document.addEventListener('keydown', qKeys, true);
  document.documentElement.classList.add('duel-open');
  qRender();
}
function qClose() {
  if (!_q.run) return;
  if (EC.clean(document.getElementById('q-etch')?.value) && !confirm('Close without saving this etching?')) return;
  const n = _q.run.rated; _q.run = null;
  document.removeEventListener('keydown', qKeys, true);
  document.documentElement.classList.remove('duel-open');
  document.getElementById('queue-root').innerHTML = '';
  if (state.tab === 'queue' && !state.artistId) renderQueueView(); else refreshView();
  if (n) toast(`${n} rated`);
}
const qAlbum = x => db.albums.find(a => a.id === x.albumId);
const qItem = () => _q.run?.items[_q.run.i];
function qRender() {
  const R = _q.run, root = document.getElementById('queue-root'); if (!R) return;
  // skip what was rated or deleted meanwhile, for example as the same song on another release
  while (qItem() && (qItem().kind === 'track' ? (t => !t || t.score != null)(db.tracks.find(t => t.id === qItem().id)) : !qAlbum(qItem()) || qAlbum(qItem()).score != null)) R.items.splice(R.i, 1);
  const x = qItem(), label = Q_PILES.find(p => p[0] === R.pile)[1], left = R.items.length - R.i, pct = R.items.length ? Math.round(R.i / R.items.length * 100) : 100;
  const shell = body => `<div class="duel-overlay q-over"><div class="duel-top"><div><div class="duel-artist">${label}</div><div class="duel-counter">${R.rated} rated · ${left} left</div></div>
      <button class="btn btn-sm" onclick="qClose()">Done <span class="duel-kbd">Esc</span></button></div>
    <div class="duel-bar"><div class="rank-bar-fill" style="width:${pct}%"></div></div>${body}</div>`;
  if (!x) { root.innerHTML = shell(`<div class="q-end"><div class="q-end-n">${R.rated}</div><p>${R.rated ? 'rated, and that was all of them.' : 'That was all of them.'}</p><button class="btn btn-accent" onclick="qClose()">Done</button>${R.undo.length ? '<button class="btn btn-sm btn-ghost" onclick="qUndo()"><i class="ti ti-arrow-back-up"></i> Undo <span class="duel-kbd">Ctrl+Z</span></button>' : ''}</div>`); root.querySelector('.q-end .btn').focus(); return; }
  const al = qAlbum(x), ar = getArtist(al.artistId), t = x.kind === 'track' ? db.tracks.find(y => y.id === x.id) : null;
  const avg = trackAvg(al.id), pre = t || avg == null ? '' : String(Math.round(avg * 100) / 100), next = R.items[R.i + 1], uri = t ? t.spotifyUri : al.spotifyUri;
  const nextName = next && (next.kind === 'track' ? db.tracks.find(y => y.id === next.id)?.title : qAlbum(next)?.title);
  root.innerHTML = shell(`<div class="q-stage"><div class="q-cover">${al.cover ? `<img src="${esc(al.cover)}" alt="" onerror="this.remove()">` : '<i class="ti ti-music"></i>'}</div>
      <div class="q-main">
        <div class="q-title">${esc(t ? t.title : al.title)}${t ? ` ${starBtn(t)}` : ''}</div>
        <div class="q-sub">${esc([ar?.name, t ? al.title : null, al.year].filter(Boolean).join(' · '))}</div>
        <div class="q-fact">${t ? (x.plays ? `${lfN(x.plays)} plays` : `Song ${t.num} of ${db.tracks.filter(y => y.albumId === al.id).length}`) : `Every song is rated. They average ${fmtScore(avg)}`}</div>
        <div class="q-score"><input id="q-in" class="track-score-input" type="text" inputmode="decimal" autocomplete="off" placeholder="—" aria-label="Score, 1 to 10" value="${pre}" oninput="qLive()"><span id="q-meter">${meterHTML(pre, 'lg')}</span></div>
        ${t ? '' : etchField('q-etch')}
      </div></div>
    <div class="q-next">${nextName ? `Next: ${esc(nextName)}` : 'Last one'}</div>
    <div class="duel-controls">
      <button class="btn btn-sm btn-ghost" onclick="qUndo()" ${R.undo.length ? '' : 'disabled'}><i class="ti ti-arrow-back-up"></i> Undo <span class="duel-kbd">Ctrl+Z</span></button>
      <button class="btn btn-sm btn-accent" onclick="qSave()"><i class="ti ti-check"></i> Save <span class="duel-kbd">Enter</span></button>
      <button class="btn btn-sm btn-ghost" onclick="qSkip()"><i class="ti ti-player-skip-forward"></i> Skip <span class="duel-kbd">Space</span></button>
      ${t ? `<button class="btn btn-sm btn-ghost" onclick="toggleStandout('${t.id}');document.getElementById('q-in').focus()"><i class="ti ti-star"></i> Standout <span class="duel-kbd">S</span></button>` : ''}
      ${uri ? `<button class="btn btn-sm btn-ghost" onclick="qPlay()"><i class="ti ti-brand-spotify"></i> Open <span class="duel-kbd">P</span></button>` : ''}</div>`);
  const inp = document.getElementById('q-in'); inp.focus(); inp.select(); paintScore(inp);
}
function qLive() { const v = QC.parseScore(document.getElementById('q-in').value); document.getElementById('q-meter').innerHTML = meterHTML(v ?? null, 'lg'); }
async function qSave() {
  const R = _q.run, x = qItem(), inp = document.getElementById('q-in'); if (!R || !x || !inp || R.busy) return;
  const v = QC.parseScore(inp.value);
  if (v == null) { inp.focus(); inp.select(); inp.classList.remove('q-no'); void inp.offsetWidth; inp.classList.add('q-no'); if (v === undefined) toast('Scores go from 1 to 10'); return; }
  R.busy = true;
  const al = qAlbum(x);
  if (x.kind === 'track') {
    const t = db.tracks.find(y => y.id === x.id);
    R.undo.push({ i: R.i, x, heard: !!t.heard, asked: false });
    t.score = v; t.heard = true;
  } else {
    const text = document.getElementById('q-etch').value, n = (etchHome(al).etchings || []).length;
    const u = { i: R.i, x, text, listened: !!al.listened, etched: null }; R.undo.push(u);
    al.score = v; al.listened = true;
    if (etchSave(al, text)) u.etched = etchHome(al).etchings[n].id;
  }
  R.rated++; R.i++;
  // That was the last song: ask for the release while it's fresh
  if (x.kind === 'track' && QC.asksRelease(al, db.tracks.filter(t => t.albumId === al.id)) && !R.items.slice(R.i).some(y => y.kind === 'release' && y.id === al.id)) {
    R.items.splice(R.i, 0, { kind: 'release', id: al.id, albumId: al.id, plays: 0 }); R.undo[R.undo.length - 1].asked = true;
  }
  try { await saveDb(); } finally { R.busy = false; }
  if (_q.run === R) qRender();
}
function qSkip() {
  const R = _q.run, x = qItem(); if (!x || R.busy) return;
  const s = qSkips(); s[x.id] = Date.now(); qSkipSave(s);
  R.undo.push({ i: R.i, x, skip: true }); R.i++; qRender();
}
async function qUndo() {
  const R = _q.run, u = R?.undo.pop(); if (!u || R.busy) return;
  if (u.skip) { const s = qSkips(); delete s[u.x.id]; qSkipSave(s); }
  else if (u.x.kind === 'track') { const t = db.tracks.find(y => y.id === u.x.id); if (t) { t.score = null; if (!u.heard) delete t.heard; } if (u.asked) R.items.splice(u.i + 1, 1); R.rated--; }
  else { const al = qAlbum(u.x), home = etchHome(al); al.score = null; al.listened = u.listened; if (u.etched) { home.etchings = home.etchings.filter(e => e.id !== u.etched); if (!home.etchings.length) delete home.etchings; } R.rated--; }
  if (!u.skip) await saveDb();
  if (R.items[u.i] !== u.x) R.items.splice(u.i, 0, u.x);   // dropped from the list while it had a score
  R.i = u.i; qRender();
  const f = document.getElementById('q-etch'); if (f && u.text) f.value = u.text;
}
function qPlay() { const x = qItem(), uri = x && (x.kind === 'track' ? db.tracks.find(t => t.id === x.id) : qAlbum(x))?.spotifyUri; if (uri) window.api.openExternal(uri); document.getElementById('q-in')?.focus(); }
function qKeys(e) {
  if (!_q.run || document.getElementById('modal-root').innerHTML.trim()) return;
  const k = e.key, low = k.toLowerCase(), etch = e.target.id === 'q-etch', inp = document.getElementById('q-in'), stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (k === 'Escape') { stop(); qClose(); return; }
  if ((e.ctrlKey || e.metaKey) && low === 'z' && !etch) { stop(); qUndo(); return; }
  if (!inp) return;
  if (k === 'Enter' && (etch || e.target.tagName !== 'BUTTON')) { stop(); qSave(); return; }
  if (etch) return;   // typing a line: every other key is text
  if (k === ' ') { if (e.target.tagName !== 'BUTTON') { stop(); qSkip(); } }
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (low === 's') { stop(); const x = qItem(); if (x.kind === 'track') toggleStandout(x.id); }
  else if (low === 'p') { stop(); qPlay(); }
  else if (k === 'ArrowUp' || k === 'ArrowDown') { stop(); const v = QC.parseScore(inp.value) ?? 7, n = Math.max(1, Math.min(10, v + (k === 'ArrowUp' ? 0.1 : -0.1))); inp.value = String(Math.round(n * 100) / 100); qLive(); paintScore(inp); }
  else if (k.length === 1 && !/[\d.,]/.test(k)) stop();
}
