/* RUNOUT — Stats Viz: Discography Map, Release Fingerprints, Duel Check.
   Loaded before the inline script: no page globals at load time. */

const VZ = window.VizCore;
const _vz = { mapSort: 'heard', fpSort: 'spread' };

// ─── Hover tooltip (shared) ──────────────────────────────────────────────────
function vzTipInit() {
  if (document.getElementById('vz-tip')) return;
  const tip = document.createElement('div'); tip.id = 'vz-tip'; document.body.appendChild(tip);
  document.addEventListener('mouseover', e => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) { tip.classList.remove('show'); return; }
    tip.innerHTML = el.dataset.tip; tip.classList.add('show');
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2, y = r.top - th - 8;
    if (y < 6) y = r.bottom + 8;
    x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
  document.addEventListener('scroll', () => tip.classList.remove('show'), true);
}
const vzEsc = s => esc(s).replace(/"/g, '&quot;');
function vzDotStyle(score) {
  const st = VZ.dotState({ score });
  return { cls: st.kind, lv: st.level.toFixed(2) };
}

// ─── Rating dates ────────────────────────────────────────────────────────────
// Every score change gets ratedAt (YYYY-MM-DD) — groundwork for the Year Card.
let _scoreSnap = null;
function vzSnapshot() { _scoreSnap = VZ.scoreSnapshot(db); }
function vzStamp() {
  if (!_scoreSnap) { vzSnapshot(); return; }
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  VZ.stampRatings(db, _scoreSnap, today);
  vzSnapshot();
}

// ─── Discography Map ─────────────────────────────────────────────────────────
function renderStatsMap(el) {
  vzTipInit();
  const { artists, albums } = statsScope();
  const M = VZ.mapData(artists, albums, _vz.mapSort);
  const sorts = [['heard', 'Most heard'], ['count', 'Most releases'], ['score', 'Highest average'], ['name', 'Name']];
  let h = `<div class="stats-sec-hd">
    <div class="vz-legend">
      <span><i class="vd vd-md vd-unheard"></i>not listened</span>
      <span><i class="vd vd-md vd-listened"></i>listened, no score</span>
      <span class="vz-ramp"><i class="vd vd-md vd-rated" style="--lv:0"></i><i class="vd vd-md vd-rated" style="--lv:.5"></i><i class="vd vd-md vd-rated" style="--lv:1"></i>scored 5 → 9</span>
      <span><i class="vd vd-md vd-top"></i>9+</span>
      <span class="vz-sizes"><i class="vd vd-sm vd-listened"></i><i class="vd vd-md vd-listened"></i><i class="vd vd-lg vd-listened"></i>single · EP · album</span>
    </div>
    <select onchange="_vz.mapSort=this.value;renderStatsResults()">${sorts.map(([k, l]) => `<option value="${k}" ${_vz.mapSort === k ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
  </div>`;
  if (!M.rows.length) { el.innerHTML = h + '<div class="empty-state"><p>No releases match.</p></div>'; return; }
  const thisYear = new Date().getFullYear();
  h += `<div class="vmap" style="--cols:${M.years.length}">
    <div class="vm-head"><div class="vm-name"></div>${M.years.map(y => `<div class="vm-y ${y === thisYear ? 'now' : ''}">${y}</div>`).join('')}</div>`;
  for (const r of M.rows) {
    const a = r.artist;
    h += `<div class="vm-row">
      <div class="vm-name clickable" onclick="goArtist('${a.id}')" data-tip="${vzEsc(`<b>${esc(a.name)}</b><br>${r.n} releases · ${r.nListened} listened · ${r.nRated} scored${r.avg != null ? `<br>average ${fmtScore(r.avg)}` : ''}`)}">
        <div class="sr-thumb round">${a.image ? `<img src="${esc(a.image)}" loading="lazy" alt="">` : '<i class="ti ti-user"></i>'}</div>
        <div style="min-width:0"><div class="vm-an">${esc(a.name)}</div><div class="vm-as">${r.n} · ${Math.round(r.nListened / r.n * 100)}% heard${r.avg != null ? ` · ${fmtScore(r.avg)}` : ''}</div></div>
      </div>`;
    for (const y of M.years) {
      const als = r.cells[y] || [];
      h += `<div class="vm-c ${y === thisYear ? 'now' : ''}">` + als.map(al => {
        const st = VZ.dotState(al), sz = VZ.typeSize(al.type);
        const tip = `<b>${esc(al.title)}</b><br>${esc(al.type || '')} · ${esc(al.year)}<br>${al.score != null ? `score ${fmtScore(al.score)}` : al.listened ? 'listened, no score' : 'not listened'}`;
        return `<i class="vd vd-${sz} vd-${st.kind}" style="--lv:${st.level.toFixed(2)}" data-tip="${vzEsc(tip)}" onclick="statsOpenAlbum('${al.id}')"></i>`;
      }).join('') + `</div>`;
    }
    h += `</div>`;
  }
  h += `</div>`;
  el.innerHTML = h;
}

// ─── Release Fingerprints ────────────────────────────────────────────────────
// One release: every rated track on a 1–10 line, release score as a tick, track avg as a ring.
function fpLine(p, compact) {
  const pos = v => `${((v - 1) / 9 * 100).toFixed(2)}%`;
  const lanes = VZ.lanes(p.scores.map(s => s.score));
  const nl = Math.max(...lanes) + 1, step = compact ? 9 : 8;
  const hgt = Math.max(compact ? 18 : 26, nl * step + (compact ? 8 : 12));
  let h = `<div class="fp-line ${compact ? 'compact' : ''}" style="height:${hgt}px">`;
  if (!compact) for (let i = 1; i <= 10; i++) h += `<span class="fp-tick" style="left:${pos(i)}"></span>`;
  h += `<span class="fp-avg" style="left:${pos(p.avg)}" data-tip="${vzEsc(`track average ${fmtScore(p.avg)}`)}"></span>`;
  if (p.releaseScore != null) h += `<span class="fp-rel" style="left:${pos(p.releaseScore)}" data-tip="${vzEsc(`release score ${fmtScore(p.releaseScore)}`)}"></span>`;
  const mid = hgt / 2;
  p.scores.forEach((s, i) => {
    const off = (lanes[i] - (nl - 1) / 2) * step;
    const st = VZ.dotState({ score: s.score });
    h += `<i class="vd vd-md vd-${st.kind} fp-dot" style="left:${pos(s.score)};top:${(mid + off).toFixed(1)}px;--lv:${st.level.toFixed(2)}" data-tip="${vzEsc(`<b>${esc(s.title)}</b><br>${fmtScore(s.score)}`)}"></i>`;
  });
  return h + `</div>`;
}
function fpGapLabel(p) {
  if (p.gap == null) return '<span class="fp-k">no release score</span>';
  const g = Math.round(p.gap * 100) / 100;
  return Math.abs(g) < 0.05 ? '<span class="fp-k">= track avg</span>' : `<span class="fp-k ${Math.abs(g) >= 1 ? 'hot' : ''}">${g > 0 ? '+' : '−'}${fmtScore(Math.abs(g))} vs avg</span>`;
}
function renderStatsPrints(el) {
  vzTipInit();
  const { albums, tracks } = statsScope();
  const P = VZ.prints(albums, tracks, { sort: _vz.fpSort, minRated: 3 });
  const sorts = [['spread', 'Biggest spread'], ['even', 'Most even'], ['gap', 'Release vs track avg'], ['score', 'Highest score'], ['newest', 'Newest']];
  let h = `<div class="stats-sec-hd">
    <div class="vz-legend">
      <span><i class="vd vd-md vd-rated" style="--lv:.7"></i>track</span>
      <span><i class="fp-avg-key"></i>track average</span>
      <span><i class="fp-rel-key"></i>release score</span>
      <span class="fp-k">${P.length} release${P.length === 1 ? '' : 's'} with 3+ rated tracks</span>
    </div>
    <select onchange="_vz.fpSort=this.value;renderStatsResults()">${sorts.map(([k, l]) => `<option value="${k}" ${_vz.fpSort === k ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
  </div>`;
  if (!P.length) { el.innerHTML = h + '<div class="empty-state"><p>Rate at least 3 tracks on a release to see its fingerprint.</p></div>'; return; }
  h += `<div class="fp-list"><div class="fp-row fp-axis"><span></span><span></span><div class="fp-scale">${Array.from({ length: 10 }, (_, i) => `<span style="left:${(i / 9 * 100).toFixed(2)}%">${i + 1}</span>`).join('')}</div><span></span></div>`;
  h += P.map(p => {
    const al = p.album, ar = getArtist(al.artistId);
    return `<div class="fp-row clickable" onclick="statsOpenAlbum('${al.id}')">
      <div class="rel-cover sm">${al.cover ? `<img src="${esc(al.cover)}" loading="lazy" alt="">` : ''}</div>
      <div class="top-info"><div class="top-title">${esc(al.title)}</div><div class="top-sub">${esc(ar?.name || '')} · ${esc(al.year)} · ${p.scores.length} rated</div></div>
      ${fpLine(p, false)}
      <div class="fp-stats"><span class="fp-k">spread ${fmtScore(p.spread)}</span>${fpGapLabel(p)}</div>
    </div>`;
  }).join('') + `</div>`;
  el.innerHTML = h;
}
// Small strip in the album header
function fpStrip(al) {
  const p = VZ.prints([al], db.tracks.filter(t => t.albumId === al.id), { minRated: 3 })[0];
  if (!p) return '';
  vzTipInit();
  return `<div class="fp-strip"><span class="fp-k">fingerprint</span>${fpLine(p, true)}<span class="fp-k">spread ${fmtScore(p.spread)}</span></div>`;
}

// ─── Duel Check (Power Ranking) ──────────────────────────────────────────────
function duelCheckHtml(a, list) {
  vzTipInit();
  const R = VZ.duelCheck(list, s => libTrackFor(s)?.score, { settledAt: DC.SETTLED_AT });
  if (R.n < 3) return `<div class="rank-hint">Duel Check compares your duel order with your track scores. Score at least 3 songs in this pool to see it${R.n ? ` (${R.n} scored so far)` : ''}.</div>`;
  const W = 520, H = 520, pad = 40, inner = W - pad * 2;
  const x = r => pad + (r - 1) / Math.max(1, R.n - 1) * inner;
  const y = r => pad + (r - 1) / Math.max(1, R.n - 1) * inner;
  const band = R.threshold / Math.max(1, R.n - 1) * inner;
  let svg = `<svg class="dc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Duel rank against score rank">
    <polygon class="dc-band" points="${pad},${pad} ${pad + band},${pad} ${W - pad},${H - pad - band} ${W - pad},${H - pad} ${W - pad - band},${H - pad} ${pad},${pad + band}"/>
    <rect class="dc-frame" x="${pad}" y="${pad}" width="${inner}" height="${inner}"/>
    <line class="dc-diag" x1="${pad}" y1="${pad}" x2="${W - pad}" y2="${H - pad}"/>
    <text class="dc-ax" x="${W / 2}" y="${H - 10}" text-anchor="middle">duel rank →</text>
    <text class="dc-ax" x="14" y="${H / 2}" text-anchor="middle" transform="rotate(-90 14 ${H / 2})">score rank →</text>
    <text class="dc-ax dim" x="${pad}" y="${pad - 10}">#1</text><text class="dc-ax dim" x="${W - pad}" y="${H - pad + 18}" text-anchor="end">#${R.n}</text>`;
  for (const p of R.points) {
    const t = `<b>${esc(p.song.title)}</b><br>duel #${p.duelRank} · score #${Math.round(p.scoreRank)} (${fmtScore(p.score)})${p.settled ? '' : '<br><span style=\'opacity:.7\'>not settled yet</span>'}`;
    svg += `<circle class="dc-pt ${p.off ? 'off' : ''} ${p.settled ? '' : 'unsettled'}" cx="${x(p.duelRank).toFixed(1)}" cy="${y(p.scoreRank).toFixed(1)}" r="${p.off ? 6 : 4.5}" data-tip="${vzEsc(t)}"/>`;
  }
  svg += `</svg>`;
  const agr = R.agreement == null ? '' : R.agreement >= 0.8 ? 'Duels and scores mostly agree' : R.agreement >= 0.5 ? 'Duels and scores roughly agree' : 'Duels and scores often disagree';
  const list2 = R.disagreements.length ? R.disagreements.map(p => {
    const t = libTrackFor(p.song);
    const dir = p.delta > 0 ? 'duels rank it higher' : 'your score ranks it higher';
    const sr = Math.round(p.scoreRank);
    return `<div class="dc-item ${t ? 'clickable' : ''}" ${t ? `onclick="lfOpenTrack('${t.id}')"` : ''}>
      <div class="top-info"><div class="top-title">${esc(p.song.title)}</div><div class="top-sub">${dir}${p.settled ? '' : ' · not settled'}</div></div>
      <div class="dc-ranks"><span>duel #${p.duelRank}</span><span>score #${sr}</span><b>${fmtScore(p.score)}</b></div></div>`;
  }).join('') : `<p class="todo-empty">No songs are ${R.threshold}+ places apart. Your duels back up your scores.</p>`;
  return `<div class="dc-wrap">
    <div class="dc-chart">${svg}<div class="rank-legend">Each dot is a song you've scored. On the diagonal = duels and score agree; the shaded band is within ${R.threshold} places. Faded dots have fewer than ${DC.SETTLED_AT} duels.</div></div>
    <div class="dc-side">
      <div class="stat-grid dc-stats"><div class="stat-card"><div class="stat-label">Scored songs</div><div class="stat-value">${R.n}</div></div>
        <div class="stat-card"><div class="stat-label">Agreement</div><div class="stat-value">${Math.round(R.agreement * 100)}%</div></div></div>
      <div class="form-hint" style="margin:6px 0 14px">${agr}.</div>
      <div class="section-label" style="margin-bottom:8px">Disagreements · ${R.disagreements.length}</div>
      <div class="dc-list">${list2}</div>
    </div></div>`;
}
