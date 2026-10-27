/* RUNOUT — Lyrics panel: plain lyrics of the playing song in a side panel,
   available on every page via the Now Playing bar. Korean can be romanized.
   Loaded before the inline script: no page globals at load time. */

const _ly = { key: null, sp: null, state: 'idle', data: null, error: null, seq: 0, lastScroll: 0, pendingKey: null };

function lyrOpen() { return !!(settings && settings.lyricsOpen); }
function lyrRoman() { return !!(settings && settings.lyricsRoman); }
async function lyrSaveSetting(k, v) { settings[k] = v; try { await window.api.settingsWrite(settings); } catch {} }

function lyrToggle() {
  lyrSaveSetting('lyricsOpen', !lyrOpen());
  lyrSync(true);
}
function lyrSetRoman(on) { lyrSaveSetting('lyricsRoman', !!on); lyrRender(); }

// Called after every Now Playing poll and whenever the panel opens.
function lyrSync(force) {
  const sp = _np?.now?.track || null;
  const show = lyrOpen() && !!sp && document.body.classList.contains('np-on');
  document.body.classList.toggle('lyr-on', show);
  let panel = document.getElementById('lyr-panel');
  if (!panel) {
    panel = document.createElement('aside'); panel.id = 'lyr-panel';
    panel.addEventListener('scroll', () => { _ly.lastScroll = Date.now(); }, true);
    document.body.appendChild(panel);
  }
  document.querySelector('#np-bar .np-lyr-btn')?.classList.toggle('on', lyrOpen());
  if (!show) return;
  const key = sp.type === 'episode' ? 'episode' : (sp.spotifyId || `${sp.artists?.[0]?.name}|${sp.title}`);
  if (key === _ly.key && !force) return;
  if (key !== _ly.key && _ly.key && Date.now() - _ly.lastScroll < 2000) { // you're reading — switch when you stop scrolling
    clearTimeout(_ly.waitT); _ly.waitT = setTimeout(() => lyrSync(), 2100); return;
  }
  if (key !== _ly.key) { _ly.key = key; _ly.sp = sp; lyrLoad(false); }
  else lyrRender();
}

async function lyrLoad(refresh) {
  const sp = _ly.sp; if (!sp) return;
  if (sp.type === 'episode' || sp.isLocal) { _ly.state = 'nomusic'; lyrRender(); return; }
  const seq = ++_ly.seq;
  _ly.state = 'loading'; _ly.data = null; _ly.error = null; lyrRender(true);
  let r;
  try {
    r = await window.api.lyricsGet({ spotifyId: sp.spotifyId, title: sp.title, artist: sp.artists?.[0]?.name || '', albumArtist: sp.albumArtists?.[0]?.name || '', album: sp.album?.name || '', durationMs: sp.durationMs || null, refresh });
  } catch (e) { r = { ok: false, error: e.message }; }
  if (seq !== _ly.seq) return; // a newer song is loading
  if (!r.ok) { _ly.state = 'error'; _ly.error = r.error; }
  else { _ly.state = r.data.status; _ly.data = r.data; }
  lyrRender(true);
}

function lyrRender(toTop) {
  const panel = document.getElementById('lyr-panel'); if (!panel) return;
  const sp = _ly.sp;
  const hangul = _ly.state === 'ok' && LyrCore.hasHangul(_ly.data.lyrics);
  const roman = hangul && lyrRoman();
  const head = `<div class="lyr-head">
      <div style="min-width:0;flex:1"><div class="np-eyebrow">Lyrics</div>
        <div class="lyr-title">${esc(sp?.title || '')}</div><div class="np-sub">${esc((sp?.artists || []).map(a => a.name).join(', '))}</div></div>
      <button class="icon-btn" onclick="lyrToggle()" title="Close lyrics"><i class="ti ti-x"></i></button>
    </div>
    <div class="lyr-tools">
      ${hangul ? `<div class="seg"><button class="seg-btn ${roman ? '' : 'on'}" onclick="lyrSetRoman(false)">Original</button><button class="seg-btn ${roman ? 'on' : ''}" onclick="lyrSetRoman(true)">Romanized</button></div>` : '<span></span>'}
      <button class="btn btn-sm btn-ghost" onclick="lyrLoad(true)" title="Look up again on LRCLIB" ${_ly.state === 'loading' ? 'disabled' : ''}><i class="ti ti-refresh"></i> Refresh</button>
    </div>`;
  let body;
  if (_ly.state === 'loading') body = `<div class="lyr-msg">Looking up lyrics…</div>`;
  else if (_ly.state === 'ok') {
    const text = roman ? LyrCore.romanize(_ly.data.lyrics) : _ly.data.lyrics;
    body = `<div class="lyr-text ${roman ? 'roman' : ''}">${text.split('\n').map(l => l.trim() ? `<p>${esc(l)}</p>` : '<p class="gap"></p>').join('')}</div>
      <div class="lyr-src">Lyrics from LRCLIB (lrclib.net)${roman ? ' · romanized by RUNOUT (approximate)' : ''}</div>`;
  }
  else if (_ly.state === 'instrumental') body = `<div class="lyr-msg"><i class="ti ti-music"></i> Instrumental</div>`;
  else if (_ly.state === 'nomusic') body = `<div class="lyr-msg">Not a music track</div>`;
  else if (_ly.state === 'error') body = `<div class="lyr-msg">${esc(_ly.error || "LRCLIB didn't answer — try Refresh")}</div>`;
  else body = `<div class="lyr-msg">No lyrics on LRCLIB for this song.</div>`;
  const scroller = panel.querySelector('.lyr-body'); const keep = scroller?.scrollTop || 0;
  panel.innerHTML = head + `<div class="lyr-body">${body}</div>`;
  const nb = panel.querySelector('.lyr-body'); if (nb) nb.scrollTop = toTop ? 0 : keep;
}
