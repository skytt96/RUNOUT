/* RUNOUT — Year Card: a 1080 px wide year-in-review share image from Year
   Recap (your Release / Song / Artist of the year, ratings) and Last.fm
   (scrobbles, top artists and tracks of the calendar year). No app branding.
   Loaded before the inline script: no page globals at load time. */

async function ycOpen(y, scope) {
  document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal" style="max-width:620px;">
    <div class="share-preview-wrap" id="yc-wrap"><div class="search-loading">Building your ${y} ${scope === 'kpop' ? 'K-pop ' : ''}card…</div></div>
    <div class="form-actions"><button class="btn" onclick="closeModal()">Close</button>
      <button class="btn btn-sm btn-ghost" id="yc-save" onclick="ycSave(${y},'${scope || 'all'}')" disabled><i class="ti ti-device-floppy"></i> Save</button>
      <button class="btn btn-accent btn-sm" id="yc-copy" onclick="copyShareCard()" disabled><i class="ti ti-copy"></i> Copy</button></div></div></div>`;
  try {
    if (scope !== 'kpop' && rcLfShown(y) && !_rc.lf[y]?.data) await rcEnsureYear(y);
    const url = await ycDraw(y, scope === 'kpop' ? ycKpopData(y) : ycData(y));
    _shareCardDataUrl = url;
    const w = document.getElementById('yc-wrap'); if (!w) return;
    w.innerHTML = `<img src="${url}" alt="" style="width:100%;display:block;">`;
    document.getElementById('yc-save').disabled = false; document.getElementById('yc-copy').disabled = false;
  } catch (e) {
    const w = document.getElementById('yc-wrap'); if (w) w.innerHTML = `<p class="todo-empty">Couldn't build the card: ${esc(e.message)}</p>`;
  }
}
async function ycSave(y, scope) { if (!_shareCardDataUrl) return; const r = await window.api.saveImage(_shareCardDataUrl, `${y}-year-in-${scope === 'kpop' ? 'kpop' : 'music'}.png`); if (r.ok) toast('Saved'); }

function ycData(y) {
  const X = RCP.index(db), R = RCP.ratings(y, X), aw = rcAward(y);
  const pick = (key, kind) => { const p = aw?.picks?.[key]; return p ? RCP.describe(kind, p.id, X) : null; };
  let release = pick('release', 'album'), releaseLabel = 'RELEASE OF THE YEAR';
  if (!release && R.topReleases[0]) { release = R.topReleases[0]; releaseLabel = 'TOP RATED RELEASE'; }
  const song = pick('song', 'track'), artist = pick('artist', 'artist');
  const albumPick = pick('album', 'album'), album = albumPick && albumPick.id !== release?.id ? albumPick : null;
  const L = _rc.lf[y]?.data || null, lib = L ? lfLib() : null;
  let left = null, right = null;
  if (L && L.total) {
    left = { label: 'TOP ARTISTS', rows: L.artists.slice(0, 5).map(r => { const a = LF.artistOf(lib, r.artist); return { title: r.artist, sub: '', meta: `${lfN(r.n)} plays`, img: a?.image || '', round: true }; }) };
    right = { label: 'TOP TRACKS', rows: L.tracks.slice(0, 5).map(r => { const t = LF.trackOf(lib, r.artist, r.title); const al = t && X.albumsById.get(t.albumId); return { title: r.title, sub: r.artist, meta: `${lfN(r.n)} plays`, img: al?.cover || '' }; }) };
  } else {
    left = { label: 'TOP RELEASES', rows: R.topReleases.slice(0, 5).map(d => ({ title: d.title, sub: d.sub, meta: fmtScore1(d.score), img: d.cover })) };
    right = { label: 'TOP TRACKS', rows: R.topTracks.slice(0, 5).map(d => ({ title: d.title, sub: d.sub.split(' · ')[0], meta: fmtScore1(d.score), img: d.cover })) };
  }
  const stats = [];
  if (L && L.total) stats.push(`${lfN(L.total)} scrobbles`);
  if (R.rated) stats.push(`${R.rated} release${R.rated === 1 ? '' : 's'} rated`);
  if (R.avg != null) stats.push(`avg ${fmtScore1(R.avg)}`);
  const minis = [album && { label: 'ALBUM OF THE YEAR', d: album }, song && { label: 'SONG OF THE YEAR', d: song }, artist && { label: 'ARTIST OF THE YEAR', d: artist, round: true }].filter(Boolean);
  return { eyebrow: 'MY YEAR IN MUSIC', release, releaseLabel, minis, left, right, stats };
}
// The K-pop tab's version: comeback of the year, the other K-pop picks, top comebacks and tracks
function ycKpopData(y) {
  const X = RCP.index(db), K = RCP.kpopYear(y, X), aw = rcAward(y), full = K.list.filter(d => !d.partial && d.score != null);
  const pick = key => { const p = aw?.picks?.[key]; return p ? RCP.describe(RCP.CAT[key].kind, p.id, X) : null; };
  const mine = pick('kComeback'), release = mine || full[0] || null;
  const minis = [['kTitle', 'TITLE TRACK'], ['kBside', 'B-SIDE'], ['kMv', 'MUSIC VIDEO'], ['kPerf', 'PERFORMANCE'], ['kRookie', 'ROOKIE GROUP'], ['kBias', 'BIAS']]
    .map(([k, label]) => { const d = pick(k); return d && { label: label + ' OF THE YEAR', d, round: RC_ROUND.has(RCP.CAT[k].kind) }; }).filter(Boolean);
  const tracks = (X.byYear.get(y) || []).filter(al => X.kpop.has(al.artistId)).flatMap(al => X.tracksByAlbum.get(al.id) || []).filter(t => t.score != null)
    .map(t => RCP.describe('track', t.id, X)).sort((a, b) => b.score - a.score);
  const stats = [`${K.list.length} comeback${K.list.length === 1 ? '' : 's'}`, `${K.groups} artist${K.groups === 1 ? '' : 's'}`]; if (K.avg != null) stats.push(`avg ${fmtScore1(K.avg)}`);
  return { eyebrow: 'MY YEAR IN K-POP', release, releaseLabel: mine ? 'COMEBACK OF THE YEAR' : 'TOP RATED COMEBACK', minis, stats,
    left: { label: 'TOP COMEBACKS', rows: full.slice(0, 5).map(d => ({ title: d.title, sub: d.sub, meta: fmtScore1(d.score), img: d.cover })) },
    right: { label: 'TOP TRACKS', rows: tracks.filter((d, i) => tracks.findIndex(x => x.artistId === d.artistId && CB.norm(x.title) === CB.norm(d.title)) === i).slice(0, 5).map(d => ({ title: d.title, sub: d.artistName, meta: fmtScore1(d.score), img: d.cover })) } };
}

async function ycDraw(y, D) {
  await loadShareFonts();
  const C = SHARE_C, W = 1080, PAD = 72;
  const css = getComputedStyle(document.documentElement);
  const bandC = s => { const k = s >= 8 ? '--score-top' : s > 5.5 ? '--score-mid' : s > 2 ? '--score-low' : '--score-bad'; return css.getPropertyValue(k).trim() || C.accent; };
  const img = u => shareImg(u);
  const nm = D.minis.length;
  const [relImg, ...rest] = await Promise.all([img(D.release?.cover), ...D.minis.map(m => img(m.d.cover)),
    ...D.left.rows.map(r => img(r.img)), ...D.right.rows.map(r => img(r.img))]);
  const minis = D.minis.map((m, i) => ({ ...m, im: rest[i] })), listImgs = rest.slice(nm);
  const leftImgs = listImgs.slice(0, D.left.rows.length), rightImgs = listImgs.slice(D.left.rows.length);

  const rows = Math.max(D.left.rows.length, D.right.rows.length);
  const H = PAD + 290 + (D.release ? 360 : 0) + Math.ceil(minis.length / 2) * 150 + (rows ? 70 + rows * 92 : 0) + PAD - 10;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const square = (im, x, yy, s, round, r = 6) => {
    ctx.save(); if (round) { ctx.beginPath(); ctx.arc(x + s / 2, yy + s / 2, s / 2, 0, Math.PI * 2); ctx.clip(); } else { roundedRectPath(ctx, x, yy, s, s, r); ctx.clip(); }
    if (im) { const z = Math.min(im.width, im.height), sy = im.height > im.width ? Math.min((im.height - z) * 0.15, im.height - z) : (im.height - z) / 2; ctx.drawImage(im, (im.width - z) / 2, sy, z, z, x, yy, s, s); }
    else { ctx.fillStyle = C.bg3; ctx.fillRect(x, yy, s, s); }
    ctx.restore();
  };
  const fit = (t, max) => wrapText(ctx, t, max, 1)[0] || t;

  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // Header: eyebrow, the year, a stats line
  ctx.textAlign = 'left'; ctx.fillStyle = C.text2; ctx.font = '400 22px "JetBrains Mono", monospace';
  ctx.fillText(D.eyebrow, PAD, PAD + 26);
  ctx.fillStyle = C.accent; ctx.font = '700 168px "Schibsted Grotesk", sans-serif'; ctx.fillText(String(y), PAD - 6, PAD + 190);
  ctx.fillStyle = C.text2; ctx.font = '400 26px "JetBrains Mono", monospace'; ctx.fillText(D.stats.join('  ·  '), PAD, PAD + 240);
  let yy = PAD + 272;
  ctx.strokeStyle = C.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PAD, yy); ctx.lineTo(W - PAD, yy); ctx.stroke();
  yy += 40;

  // Release of the year
  if (D.release) {
    const S = 300; square(relImg, PAD, yy, S, false, 8);
    const x = PAD + S + 44, w = W - PAD - x;
    ctx.fillStyle = C.accent; ctx.font = '500 22px "JetBrains Mono", monospace'; ctx.fillText(D.releaseLabel, x, yy + 34);
    ctx.fillStyle = C.text; ctx.font = '700 54px "Schibsted Grotesk", sans-serif';
    let ty = yy + 100; wrapText(ctx, D.release.title, w, 2).forEach(l => { ctx.fillText(l, x, ty); ty += 60; });
    ctx.fillStyle = C.text2; ctx.font = '400 30px "Instrument Sans", sans-serif'; ctx.fillText(fit(D.release.sub, w), x, ty + 2);
    if (D.release.score != null) { ctx.fillStyle = bandC(D.release.score); ctx.font = '500 72px "JetBrains Mono", monospace'; ctx.fillText(fmtScore1(D.release.score), x, yy + S - 6); }
    yy += S + 60;
  }
  // Song / Artist of the year
  if (minis.length) {
    const colW = (W - PAD * 2 - 40) / 2;
    minis.forEach((m, i) => {
      const x = PAD + (i % 2) * (colW + 40), S = 96, my = yy + Math.floor(i / 2) * 150;
      square(m.im, x, my, S, m.round);
      ctx.fillStyle = C.text3; ctx.font = '400 18px "JetBrains Mono", monospace'; ctx.fillText(m.label, x + S + 22, my + 26);
      ctx.fillStyle = C.text; ctx.font = '600 32px "Schibsted Grotesk", sans-serif'; ctx.fillText(fit(m.d.title, colW - S - 22), x + S + 22, my + 64);
      const sub = m.d.sub ? m.d.sub.split(' · ')[0] : '';
      if (sub) { ctx.fillStyle = C.text2; ctx.font = '400 22px "Instrument Sans", sans-serif'; ctx.fillText(fit(sub, colW - S - 22), x + S + 22, my + 92); }
    });
    yy += Math.ceil(minis.length / 2) * 150;
  }
  // Two lists: Last.fm top artists / tracks (or top-rated releases / tracks without Last.fm)
  if (rows) {
    ctx.strokeStyle = C.border; ctx.beginPath(); ctx.moveTo(PAD, yy - 20); ctx.lineTo(W - PAD, yy - 20); ctx.stroke();
    const colW = (W - PAD * 2 - 48) / 2;
    [[D.left, leftImgs], [D.right, rightImgs]].forEach(([col, ims], ci) => {
      const x = PAD + ci * (colW + 48);
      ctx.fillStyle = C.text2; ctx.font = '400 20px "JetBrains Mono", monospace'; ctx.fillText(col.label, x, yy + 22);
      col.rows.forEach((r, i) => {
        const ry = yy + 48 + i * 92, S = 68;
        square(ims[i], x, ry, S, r.round, 4);
        const tx = x + S + 18, tw = colW - S - 18;
        ctx.fillStyle = C.text; ctx.font = '600 26px "Schibsted Grotesk", sans-serif'; ctx.fillText(fit(r.title, tw), tx, ry + 30);
        ctx.fillStyle = C.text3; ctx.font = '400 20px "Instrument Sans", sans-serif'; ctx.fillText(fit([r.sub, r.meta].filter(Boolean).join(' · '), tw), tx, ry + 58);
      });
    });
  }
  return cv.toDataURL('image/png');
}
