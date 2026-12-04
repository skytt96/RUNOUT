/* RUNOUT — Discord Rich Presence, window side: builds the status from Now
   Playing, your scores, Album Run and Listening Sessions when the main process
   asks, nudges main when something changes, and the Settings section.
   Loaded before the inline script: no page globals at load time. */

const PRC = window.PresenceCore;
const _pr = { plays: { id: null, n: undefined, prog: 0, busy: false }, lastNp: null, lastSig: '', watch: null, streamSince: 0, statusT: null, status: null };

function prOpts() { return PRC.opts(settings && settings.discord); }
function prNow() { return (typeof npVisible === 'function' && npVisible() && _np.now) ? _np.now : (_pr.lastNp || _np.now || null); }

function prInput(np, now) {
  const o = prOpts(), year = new Date().getFullYear();
  let score = null, release = null;
  if (np && np.track && np.track.type === 'track') {
    const sp = np.track.album || {};
    release = { name: sp.name || '', type: PRC.typeLabel(null, sp.type, sp.tracks), score: null, avg: null };
    try {
      const m = npMatch(np.track);
      if (m.track && m.track.score != null) score = parseFloat(m.track.score);
      const al = m.album || (m.track && db.albums.find(a => a.id === m.track.albumId));
      if (al) {
        const sc = db.tracks.filter(x => x.albumId === al.id && x.score != null).map(x => parseFloat(x.score)).filter(v => !isNaN(v));
        release = { name: al.title || release.name, type: PRC.typeLabel(al.type, sp.type, sp.tracks),
          score: al.score != null && !isNaN(parseFloat(al.score)) ? parseFloat(al.score) : null,
          avg: sc.length ? sc.reduce((x, y) => x + y, 0) / sc.length : null };
      }
    } catch {}
  }
  // Album Run
  let run = null;
  if (o.showRun && typeof _run !== 'undefined' && _run.s) {
    const al = runAlbum();
    if (al) {
      const order = _run.s.order || [];
      const playing = np && np.playing ? runMapSp(np.track) : null;
      const scored = order.filter(id => runScoreOf(id) != null).length;
      const n = playing ? order.indexOf(playing) + 1 : Math.min(scored + 1, order.length);
      run = { title: al.title, cover: al.cover || '', url: al.spotifyId ? `https://open.spotify.com/album/${al.spotifyId}` : null,
        n, total: order.length, avg: RUNC.suggest(order.map(runScoreOf)), startedAt: _run.s.started || null };
    }
  }
  // Listening Session: only while the stream view is open
  let session = null;
  const streaming = typeof _ss !== 'undefined' && _ss.stream && sess();
  if (streaming) {
    if (!_pr.streamSince) _pr.streamSince = Date.now();
    const s = sess(), cur = SC.findCurrent(s.items, np && np.playing ? np.track : null, it => sessScoreOf(it) != null);
    const it = cur >= 0 ? s.items[cur] : null;
    session = { title: s.title || '', n: cur >= 0 ? cur + 1 : 0, total: s.items.length, curTitle: it?.track?.title || '',
      cover: it?.track?.album?.imageLarge || it?.track?.album?.image || '', startedAt: _pr.streamSince };
  } else _pr.streamSince = 0;
  // Idle line
  let rated = 0, releaseOfYear = null;
  try {
    rated = RecapCore.ratings(year, db).rated;
    const pick = (db.awards || []).find(a => +a.year === year)?.picks?.release;
    if (pick) releaseOfYear = RecapCore.describe('album', pick.id, db)?.title || pick.label?.title || null;
  } catch {}
  const plays = np && np.playing && np.track?.type === 'track' && o.level === 'scores' ? prPlays(np) : undefined;
  return { np, score, release, plays, run, session, idle: { year, rated, releaseOfYear }, now: now || Date.now() };
}
// Last.fm plays of the playing song, fetched once when it starts and locked
// for that listen (Last.fm counts a play only halfway through). A restart of
// the same song (progress jumps back) counts as a new listen.
function prPlays(np) {
  if (typeof lfReady !== 'function' || !lfReady()) return undefined;
  const t = np.track, id = t.spotifyId || `${t.artists?.[0]?.name}|${t.title}`, prog = np.progressMs || 0, P = _pr.plays;
  const fresh = P.id !== id || prog < P.prog - 15000 || (P.err && Date.now() - (P.at || 0) > 30000); // retry a failed lookup after 30 s
  P.prog = prog;
  if (fresh) {
    P.id = id; P.n = undefined; P.prog = prog; P.err = null; P.title = t.title; P.at = Date.now();
    const artist = t.artists?.[0]?.name || '';
    window.api.lastfmTrackPlays(artist, t.title).then(r => {
      if (_pr.plays.id !== id) return;
      _pr.plays.n = r && r.ok ? r.data : undefined;
      _pr.plays.err = r && r.ok ? null : (r?.error || 'no answer');
      _pr.plays.title = t.title;
      prCheck();
    }).catch(e => { if (_pr.plays.id === id) _pr.plays.err = e.message; });
  }
  return P.n;
}
function prBuild(np, now) { return PRC.build(prInput(np, now), prOpts()); }

// Main asks for the finished status on each tick
window.api.onRendererAsk?.('presence:build', req => {
  if (req.np) _pr.lastNp = req.np;
  return { ok: true, activity: prBuild(req.np || null, req.now).activity };
});

// Called after each Now Playing check: share it with main, and nudge main when
// what we'd show changed (a new score, the next run track, a session starting).
function prAfterPoll() {
  if (prOpts().level === 'off') return;
  if (_np.now) { _pr.lastNp = _np.now; try { window.api.presenceNp(_np.now); } catch {} }
  prCheck();
}
function prCheck() {
  if (prOpts().level === 'off') return;
  const a = prBuild(prNow()).activity;
  const sig = PRC.signature(a, null).split('|')[0];
  if (sig !== _pr.lastSig) { _pr.lastSig = sig; try { window.api.presencePoke(); } catch {} }
}
function prStartWatch() { if (!_pr.watch) _pr.watch = setInterval(prCheck, 4000); }
prStartWatch();

// ─── Settings ────────────────────────────────────────────────────────────────
function prSeg(key, val, opts) {
  const cur = prOpts()[key];
  return `<div class="theme-switch-group">${opts.map(([v, l]) => `<button class="theme-switch-btn ${String(cur) === String(v) ? 'on' : ''}" onclick='prSet(${JSON.stringify(key)},${JSON.stringify(v)})'>${l}</button>`).join('')}</div>`;
}
function prRow(label, hint, control, dim) {
  return `<div class="settings-row${dim ? ' pr-dim' : ''}"><div><div class="settings-row-label">${label}</div>${hint ? `<div class="settings-row-hint">${hint}</div>` : ''}</div>${control}</div>`;
}
function presenceSettingsHtml() {
  const o = prOpts(), off = o.level === 'off', listen = o.level === 'listening' || o.level === 'scores', scores = o.level === 'scores';
  return `<div class="settings-section" id="pr-settings">
    <div class="settings-section-title">Discord</div>
    <div class="settings-row-hint" style="margin-bottom:12px;">Shows what you're doing in RUNOUT on your Discord profile, straight from this PC while RUNOUT and Discord are both open. Nothing is sent anywhere else.</div>
    ${prRow('Discord status', 'App only shows "Playing RUNOUT". Listening adds songs, Album Run and sessions. Scores adds your ratings.', prSeg('level', o.level, [['off', 'Off'], ['app', 'App only'], ['listening', 'Listening'], ['scores', 'Scores']]))}
    <div id="pr-conn" class="pr-conn">${prConnHtml()}</div>
    ${off ? '' : `
    ${prRow('Show Album Run', 'Release, track number' + (scores ? ' and running average' : '') + ' while a run is going.', prSeg('showRun', o.showRun, [[true, 'On'], [false, 'Off']]), !listen)}
    ${prRow('Show Listening Sessions', 'Only while the stream view is open.', prSeg('showSession', o.showSession, [[true, 'On'], [false, 'Off']]), !listen)}
    ${prRow('Idle line', 'When nothing is playing: "34 2026 releases rated", your Release of the year, or just "In the library".', prSeg('idle', o.idle, [['rated', 'Rated count'], ['roty', 'Release of year'], ['library', 'Plain']]), !scores)}
    ${prRow('Score style', 'Discord text has no colour.', prSeg('scoreStyle', o.scoreStyle, [['meter', '▰▰▰▱ 9.60'], ['number', '9.60']]), !scores)}
    ${prRow('Profile status line', 'The member list says "Listening to RUNOUT" or "Listening to {song}".', prSeg('statusLine', o.statusLine, [['name', 'RUNOUT'], ['details', 'Song']]), !listen)}
    <div class="settings-row pr-btnrow"><div><div class="settings-row-label">Second button</div><div class="settings-row-hint">Optional link next to "Open on Spotify" — for example your reviews on X. Others see it, you don't.</div></div></div>
    <div class="pr-btn-fields"><input type="text" id="pr-btn-label" maxlength="32" placeholder="Label, e.g. My reviews" value="${esc(o.buttonLabel || '')}"><input type="text" id="pr-btn-url" placeholder="https://x.com/…" value="${esc(o.buttonUrl || '')}"><button class="btn btn-sm" onclick="prSaveButton()">Save</button></div>
    <div class="settings-row-label" style="margin:16px 0 8px;">Preview</div>
    <div id="pr-preview">${prPreviewHtml()}</div>
    <div class="settings-row-hint" style="margin-top:10px;">Spotify's own status shows too. To show only RUNOUT's, turn off <b>Display Spotify as your status</b> in Discord → Settings → Connections → Spotify.</div>`}
  </div>`;
}
function prConnHtml() {
  const o = prOpts(), st = _pr.status;
  if (o.level === 'off') return '';
  if (!st) return `<span class="pr-dot"></span> Checking Discord…`;
  const P = _pr.plays;
  const plays = o.level !== 'scores' ? '' : !lfReady() ? ' · Last.fm not set up, so no play counts'
    : P.err ? ` · <span class="pr-err">Play count for ${esc(P.title || 'this song')}: ${esc(P.err)}</span>`
    : typeof P.n === 'number' ? ` · ${esc(P.title || '')}: ${P.n} plays on Last.fm` : '';
  if (st.connected) return `<span class="pr-dot on"></span> Connected to Discord${st.user ? ` as ${esc(st.user)}` : ''}${st.lastError ? ` · <span class="pr-err">${esc(st.lastError)}</span>` : ''}${plays}`;
  return `<span class="pr-dot"></span> Discord isn't running — RUNOUT connects as soon as it is.`;
}
function prPreviewHtml() {
  const a = prBuild(prNow()).activity;
  if (!a) return '';
  const img = a.assets?.large_image, cover = img && /^https:/.test(img) ? `<img src="${esc(img)}" alt="">` : `<img src="runout-logo.png" alt="">`;
  const verb = a.type === 2 ? 'Listening to' : 'Playing';
  const head = a.status_display_type === 2 && a.details ? `${verb} ${esc(a.details)}` : `${verb} RUNOUT`;
  let bar = '';
  if (a.timestamps?.end) { const p = Math.max(0, Math.min(1, (Date.now() - a.timestamps.start) / (a.timestamps.end - a.timestamps.start))); bar = `<div class="pr-bar"><i style="width:${(p * 100).toFixed(1)}%"></i></div>`; }
  else if (a.timestamps?.start) { const m = Math.floor((Date.now() - a.timestamps.start) / 60000); bar = `<div class="pr-time">${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} elapsed</div>`; }
  return `<div class="pr-card"><div class="pr-head">${head}</div><div class="pr-body">
    <div class="pr-art">${cover}${a.assets?.small_image ? '<span class="pr-badge"><img src="runout-logo.png" alt=""></span>' : ''}</div>
    <div class="pr-lines"><div class="pr-name">RUNOUT</div>${a.details ? `<div>${esc(a.details)}</div>` : ''}${a.state ? `<div class="pr-st">${esc(a.state)}</div>` : ''}${a.type === 2 && a.assets?.large_text ? `<div class="pr-st">${esc(a.assets.large_text)}</div>` : ''}${bar}</div></div>
    ${(a.buttons || []).map(b => `<div class="pr-b">${esc(b.label)}</div>`).join('')}</div>`;
}
async function prSet(key, val) {
  settings.discord = { ...PRC.DEFAULTS, ...(settings.discord || {}), [key]: val };
  _pr.lastSig = '';
  try { await window.api.settingsWrite(settings); } catch {}
  prRerenderSettings();
  setTimeout(prPollStatus, 1500);
}
async function prSaveButton() {
  const label = document.getElementById('pr-btn-label').value.trim(), url = document.getElementById('pr-btn-url').value.trim();
  if (url && !/^https:\/\/\S+$/i.test(url)) { toast('The link must start with https://'); return; }
  settings.discord = { ...PRC.DEFAULTS, ...(settings.discord || {}), buttonLabel: label, buttonUrl: url };
  try { await window.api.settingsWrite(settings); } catch {}
  toast(label && url ? 'Button saved' : 'Button removed'); prRerenderSettings();
}
function prRerenderSettings() {
  const el = document.getElementById('pr-settings'); if (!el) return;
  const y = window.scrollY; el.outerHTML = presenceSettingsHtml(); window.scrollTo(0, y);
}
async function prPollStatus() {
  clearTimeout(_pr.statusT);
  if (!document.getElementById('pr-settings')) return;
  try { _pr.status = await window.api.presenceStatus(); } catch { _pr.status = null; }
  const c = document.getElementById('pr-conn'); if (c) c.innerHTML = prConnHtml();
  const p = document.getElementById('pr-preview'); if (p) p.innerHTML = prPreviewHtml();
  _pr.statusT = setTimeout(prPollStatus, 3000);
}
