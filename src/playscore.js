/* RUNOUT — Stats → Plays vs score: every rated track (or release) placed by
   its all-time Last.fm plays against your score, to find music you love but
   rarely play, and music you play a lot but scored low.
   Loaded before the inline script: no page globals at load time. */

const _ps = { kind: 'tracks' };

function psItems(scope) {
  const idx = _lf.idx, artistName = id => (db.artists.find(a => a.id === id) || {}).name || '';
  const albById = new Map(db.albums.map(a => [a.id, a]));
  if (_ps.kind === 'releases') {
    return scope.albums.filter(a => a.score != null && !isNaN(parseFloat(a.score))).map(a => ({
      id: a.id, albumId: a.id, title: a.title, sub: artistName(a.artistId), score: parseFloat(a.score),
      plays: LF.albumCount(idx.albumsMap, artistName(a.artistId), a.title) || 0 }));
  }
  return scope.tracks.filter(t => t.score != null && !isNaN(parseFloat(t.score))).map(t => {
    const al = albById.get(t.albumId), ar = al ? artistName(al.artistId) : '';
    return { id: t.id, albumId: t.albumId, title: t.title, sub: [ar, al?.title].filter(Boolean).join(' · '), score: parseFloat(t.score),
      plays: LF.trackCount(idx.tracksMap, ar, t.title) || 0 };
  });
}
const psQuantile = (sorted, q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;

function renderStatsPlays(el) {
  if (!lfReady()) { el.innerHTML = `<p class="todo-empty">Add your Last.fm username and API key in Settings to compare plays with scores.</p>`; return; }
  if (!_lf.idx) { lfEnsureIndex().then(() => { if (statsFilter.tab === 'plays') renderStatsResults(); }); el.innerHTML = `<p class="todo-empty">${_lf.idxError ? esc(_lf.idxError) : 'Loading your scrobble history…'}</p>`; return; }
  const items = psItems(statsScope());
  const seg = `<div class="seg" style="margin-bottom:14px;"><button class="seg-btn ${_ps.kind === 'tracks' ? 'on' : ''}" onclick="_ps.kind='tracks';renderStatsResults()">Tracks</button><button class="seg-btn ${_ps.kind === 'releases' ? 'on' : ''}" onclick="_ps.kind='releases';renderStatsResults()">Releases</button></div>`;
  if (items.length < 3) { el.innerHTML = seg + `<p class="todo-empty">Rate a few more ${_ps.kind} to see the picture.</p>`; return; }

  const plays = items.map(i => i.plays).sort((a, b) => a - b);
  const median = psQuantile(plays, 0.5), high = Math.max(1, psQuantile(plays, 0.75));
  const loved = items.filter(i => i.score >= 8 && i.plays < Math.max(1, median)).sort((a, b) => b.score - a.score || a.plays - b.plays).slice(0, 10);
  const lowHeavy = items.filter(i => i.score <= 5.5 && i.plays >= high).sort((a, b) => b.plays - a.plays).slice(0, 10);

  // Chart geometry: log scale for plays, 0–10 for score
  const W = 1000, H = 460, L = 56, R = 18, T = 18, B = 46;
  const maxP = Math.max(10, plays[plays.length - 1]);
  const lx = p => Math.log10(p + 1), xMax = lx(Math.pow(10, Math.ceil(Math.log10(maxP))));  // end on a round power of ten
  const X = p => L + (lx(p) / xMax) * (W - L - R), Y = s => T + (1 - s / 10) * (H - T - B);
  const ticks = [0]; for (let v = 1; lx(v) <= xMax + 1e-9; v *= 10) ticks.push(v);
  const band = s => `var(--score-${s >= 8 ? 'top' : s > 5.5 ? 'mid' : s > 2 ? 'low' : 'bad'})`;
  const xm = X(Math.max(1, median)), xh = X(high);
  let svg = `<svg class="ps-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plays against score">
    <rect class="ps-zone loved" x="${L}" y="${Y(10)}" width="${xm - L}" height="${Y(8) - Y(10)}"/>
    <rect class="ps-zone heavy" x="${xh}" y="${Y(5.5)}" width="${W - R - xh}" height="${Y(0) - Y(5.5)}"/>
    <text class="ps-zone-l" x="${L + 8}" y="${Y(10) + 16}">Loved, rarely played</text>
    <text class="ps-zone-l" x="${W - R - 8}" y="${Y(0) - 10}" text-anchor="end">Played a lot, scored low</text>`;
  for (let s = 0; s <= 10; s += 2) svg += `<line class="ps-grid" x1="${L}" x2="${W - R}" y1="${Y(s)}" y2="${Y(s)}"/><text class="ps-tick" x="${L - 10}" y="${Y(s) + 4}" text-anchor="end">${s}</text>`;
  for (const v of ticks) svg += `<line class="ps-grid" x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}"/><text class="ps-tick" x="${X(v)}" y="${H - B + 20}" text-anchor="middle">${v >= 1000 ? `${v / 1000}k` : v}</text>`;
  svg += `<text class="ps-axis" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">Last.fm plays (all time, log scale)</text>
    <text class="ps-axis" x="14" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 14 ${(T + H - B) / 2})">Your score</text>`;
  for (const i of items) svg += `<circle class="ps-dot" cx="${X(i.plays).toFixed(1)}" cy="${Y(i.score).toFixed(1)}" r="5" fill="${band(i.score)}" onclick="statsOpenAlbum('${i.albumId}')"><title>${esc(i.title)} — ${esc(i.sub)}\n${fmtScore(i.score)} · ${lfN(i.plays)} plays</title></circle>`;
  svg += `</svg>`;

  const list = (rows, empty) => rows.length ? `<div class="ps-list">${rows.map(i => `<div class="ps-row" onclick="statsOpenAlbum('${i.albumId}')">
      <div class="ps-info"><div class="ps-title">${esc(i.title)}</div><div class="ps-sub">${esc(i.sub)}</div></div>
      <span class="ps-plays">${lfN(i.plays)}×</span><span class="top-score">${fmtScore(i.score)}</span></div>`).join('')}</div>` : `<p class="todo-empty">${empty}</p>`;
  el.innerHTML = seg + `<div class="ps-wrap"><div class="ps-chart-box">${svg}
      <div class="ps-foot">${items.length} rated ${_ps.kind} · median ${lfN(median)} plays · click a dot to open it</div></div>
    <div class="ps-side">
      <div class="section-label">Loved, rarely played</div><div class="ps-hint">Scored 8+, played less than your median (${lfN(Math.max(1, median))})</div>${list(loved, 'Nothing here — you play what you love.')}
      <div class="section-label" style="margin-top:18px;">Played a lot, scored low</div><div class="ps-hint">Scored 5.5 or less, played ${lfN(high)}+ times</div>${list(lowHeavy, 'Nothing here — no guilty pleasures.')}
    </div></div>`;
}
