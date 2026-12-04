/* RUNOUT — Discord Rich Presence: turns what you're doing into a Discord
   activity. Pure; window.PresenceCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PresenceCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_ID = '1578372365190963331';
  const LOGO = 'runout';
  const TYPE = { PLAYING: 0, LISTENING: 2 };
  const DEFAULTS = { level: 'off', showRun: true, showSession: true, idle: 'rated', scoreStyle: 'meter', statusLine: 'name', buttonLabel: '', buttonUrl: '' };
  const LEVELS = ['off', 'app', 'listening', 'scores'];

  function opts(s) { const o = { ...DEFAULTS, ...(s || {}) }; if (!LEVELS.includes(o.level)) o.level = 'off'; return o; }
  // Discord wants 2–128 characters per text field.
  function txt(s, max = 128) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (!s) return undefined;
    if ([...s].length > max) s = [...s].slice(0, max - 1).join('') + '…';
    if (s.length < 2) s += '​';
    return s;
  }
  const fmt = v => { const f = Math.round(v * 100) / 100; return Number.isInteger(f) ? f.toFixed(1) : f.toFixed(2); }; // same as the app's fmtScore
  function scoreText(v, style) {
    if (v == null || isNaN(v)) return null;
    const n = Math.max(0, Math.min(10, Math.round(v)));
    return style === 'number' ? fmt(v) : `${'▰'.repeat(n)}${'▱'.repeat(10 - n)} ${fmt(v)}`;
  }
  const thousands = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // 1.234, like the rest of RUNOUT
  const isUrl = u => /^https:\/\/\S+$/i.test(String(u || ''));
  function buttons(o, spotifyUrl) {
    const b = [];
    if (isUrl(spotifyUrl)) b.push({ label: 'Open on Spotify', url: spotifyUrl });
    if (o.buttonLabel && isUrl(o.buttonUrl)) b.push({ label: txt(o.buttonLabel, 32), url: o.buttonUrl.slice(0, 512) });
    return b.length ? b : undefined;
  }
  function clean(a) { // drop undefined so equal activities compare equal
    return JSON.parse(JSON.stringify(a));
  }
  const artistLine = t => (t?.artists || []).map(a => a.name).filter(Boolean).join(', ');

  // input: {
  //   np:      { playing, kind, track: { type, title, artists, album:{name,imageLarge,image}, url, durationMs }, progressMs } | null
  //   score:   number | null   — your score for the playing track (null = unrated / not in library)
  //   release: { name, type (label), score, avg } — the playing track's release
  //   plays:   number | undefined — Last.fm plays of this song before this listen
  //   run:     { title, cover, url, n, total, avg, startedAt } | null
  //   session: { title, n, total, curTitle, cover, startedAt } | null — only while the stream view is open
  //   idle:    { year, rated, releaseOfYear }
  //   now:     ms timestamp
  // }
  // → { activity } (null activity = clear Discord's status)
  function build(input, settings) {
    const o = opts(settings), I = input || {}, now = I.now || Date.now();
    if (o.level === 'off') return { activity: null };
    const base = { instance: false };
    if (o.level === 'app') return { activity: clean({ ...base, type: TYPE.PLAYING, assets: { large_image: LOGO, large_text: 'RUNOUT' } }) };
    const scores = o.level === 'scores';
    const np = I.np && I.np.playing && I.np.track && I.np.track.type === 'track' ? I.np : null;
    const t = np?.track;
    const cover = t?.album?.imageLarge || t?.album?.image || '';
    const disp = o.statusLine === 'details' ? 2 : 0;

    const S = o.showSession && I.session && I.session.total ? I.session : null;
    const R = !S && o.showRun && I.run && I.run.total ? I.run : null;

    // A song is playing: three lines —
    //   1  Song · plays so far (Last.fm, locked when the song started)
    //   2  Artist · your score for the song (or "unrated")
    //   3  Release · type · release score / track average (or "unrated"),
    //      with Album Run / Live reaction progress in front when one is on
    if (t) {
      const sc = scores ? (scoreText(I.score, o.scoreStyle) || 'unrated') : null;
      const rel = I.release || {};
      const relName = rel.name || t.album?.name || '';
      let relScore = null;
      if (scores) relScore = rel.score != null ? fmt(rel.score) : rel.avg != null ? `avg ${fmt(rel.avg)}` : 'unrated';
      let ctx = null, small = 'RUNOUT';
      if (S) { ctx = `Live reaction${S.n ? ` ${S.n}/${S.total}` : ''}`; small = `Listening Session${S.title ? `: ${S.title}` : ''}`; }
      else if (R) { ctx = `Album Run ${R.n || 1}/${R.total}`; small = `Album Run: ${R.title}`; }
      const plays = scores && typeof I.plays === 'number' ? (I.plays === 0 ? 'first listen' : `${thousands(I.plays)} play${I.plays === 1 ? '' : 's'}`) : null;
      const line3 = [ctx, relName, rel.type || null, relScore].filter(Boolean).join(' · ') || t.title;
      let timestamps;
      if (t.durationMs && np.progressMs != null) { const start = now - np.progressMs; timestamps = { start, end: start + t.durationMs }; }
      // Line 1 keeps the plays even when a long title has to be cut
      const tail = plays ? ` · ${plays}` : '';
      const head = txt(t.title, 128 - [...tail].length);
      return { activity: clean({ ...base, type: TYPE.LISTENING, status_display_type: disp,
        details: txt(head + tail), state: txt([artistLine(t), sc].filter(Boolean).join(' · ')), timestamps,
        assets: { large_image: isUrl(cover) ? cover : LOGO, large_text: txt(line3), small_image: LOGO, small_text: txt(small) },
        buttons: buttons(o, t.url) }) };
    }
    // Nothing playing, but a session or run is on: show that instead
    if (S) {
      return { activity: clean({ ...base, type: TYPE.LISTENING, status_display_type: disp,
        details: txt(`Live reaction: ${S.title || 'Listening Session'}`),
        state: txt(`${S.total} song${S.total === 1 ? '' : 's'} lined up`),
        timestamps: S.startedAt ? { start: S.startedAt } : undefined,
        assets: { large_image: isUrl(S.cover) ? S.cover : LOGO, large_text: 'Listening Session', small_image: LOGO, small_text: 'Listening Session' } }) };
    }
    if (R) {
      const avg = scores && R.avg != null ? ` · avg ${fmt(R.avg)} so far` : '';
      return { activity: clean({ ...base, type: TYPE.LISTENING, status_display_type: disp,
        details: txt(`Album Run: ${R.title}`),
        state: txt(`Track ${R.n || 1} of ${R.total}${avg}`),
        timestamps: R.startedAt ? { start: R.startedAt } : undefined,
        assets: { large_image: isUrl(R.cover) ? R.cover : LOGO, large_text: txt(R.title), small_image: LOGO, small_text: 'Album Run' },
        buttons: buttons(o, R.url) }) };
    }
    // 5. Idle
    const D = I.idle || {};
    let line = 'In the library';
    if (scores && o.idle === 'roty' && D.releaseOfYear) line = `Release of ${D.year}: ${D.releaseOfYear}`;
    else if (scores && o.idle !== 'library' && D.rated) line = `${D.rated} ${D.year} release${D.rated === 1 ? '' : 's'} rated`;
    return { activity: clean({ ...base, type: TYPE.PLAYING, details: txt(line), assets: { large_image: LOGO, large_text: 'RUNOUT' } }) };
  }

  // Signature for "did anything change?" — the song timer moves every poll, so
  // timestamps only count when they jump (a seek or a new song), not by drift.
  function signature(activity, prevActivity) {
    if (!activity) return 'clear';
    const a = { ...activity }; delete a.timestamps;
    let ts = '';
    const s = activity.timestamps?.start, p = prevActivity?.timestamps?.start;
    if (s != null) ts = (p != null && Math.abs(s - p) < 5000) ? String(p) : String(s);
    return JSON.stringify(a) + '|' + ts;
  }

  // Release type label: RUNOUT's own type when the release is in the library,
  // else Spotify's (which has no EP: a "single" with 4+ tracks is an EP, as in the Spotify app).
  const TYPE_LABEL = { album: 'Album', mini: 'Mini album', ep: 'EP', single: 'Single', repackage: 'Repackage', compilation: 'Compilation', live: 'Live album', mixtape: 'Mixtape', soundtrack: 'Soundtrack' };
  function typeLabel(libType, spType, spTracks) {
    if (libType && TYPE_LABEL[libType]) return TYPE_LABEL[libType];
    if (spType === 'single') return spTracks >= 4 ? 'EP' : 'Single';
    return TYPE_LABEL[spType] || null;
  }

  return { typeLabel, APP_ID, LOGO, DEFAULTS, LEVELS, opts, txt, scoreText, build, signature };
});
