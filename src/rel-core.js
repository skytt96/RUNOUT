/* RUNOUT — Release tracker core. Pure functions: dates, matching, paste parsing.
   window.RelCore in the renderer, require() in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RelCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPES = ['single', 'ep', 'mini', 'album', 'repackage', 'other'];
  const TYPE_LABEL = { single: 'Single', ep: 'EP', mini: 'Mini album', album: 'Album', repackage: 'Repackage', other: 'Other', compilation: 'Compilation' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = {
    jan: 1, january: 1, januar: 1, feb: 2, february: 2, februar: 2, mar: 3, march: 3, marts: 3, apr: 4, april: 4,
    may: 5, maj: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11,
    dec: 12, december: 12, dec_: 12
  };
  const DAY = 864e5;

  // ── Titles ─────────────────────────────────────────────────────────────────
  // Lowercase, drop bracketed extras ("(Prod. …)", "[The 3rd Mini Album]") and
  // anything that isn't a letter or digit. Keeps Korean/Japanese/Chinese.
  function normTitle(s) {
    let t = String(s || '').normalize('NFKC').toLowerCase();
    t = t.replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}|<[^>]*>|「[^」]*」|『[^』]*』/g, ' ');
    t = t.replace(/[\s\-–—_'"`’‘“”.,!?:;/\\|·•~*&+#@$%^=]+/g, '');
    return t || String(s || '').toLowerCase().replace(/\s+/g, '');
  }
  function normName(s) { return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9぀-ヿ一-鿿가-힯]+/g, ''); }

  // ── Dates ──────────────────────────────────────────────────────────────────
  const pad = n => String(n).padStart(2, '0');
  function validDay(y, m, d) { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; }

  // Returns 'YYYY-MM-DD', 'YYYY-MM', '' (TBA) or null (couldn't read it)
  function parseDate(str, todayIso) {
    const s = String(str || '').trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
    if (!s || s === 'tba' || s === 'tbd' || s === '?' || s === 'soon') return '';
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return validDay(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
    if ((m = s.match(/^(\d{4})-(\d{1,2})$/))) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${pad(m[2])}` : null;
    if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/))) {
      const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      return validDay(y, +m[2], +m[1]) ? `${y}-${pad(m[2])}-${pad(m[1])}` : null;
    }
    if ((m = s.match(/^(\d{1,2})[./](\d{1,2})$/)) && todayIso) { // 3/11 → next occurrence
      let y = +todayIso.slice(0, 4);
      if (!validDay(y, +m[2], +m[1])) return null;
      if (`${y}-${pad(m[2])}-${pad(m[1])}` < todayIso.slice(0, 10) && Date.parse(todayIso) - Date.UTC(y, +m[2] - 1, +m[1]) > 60 * DAY) y++;
      return `${y}-${pad(m[2])}-${pad(m[1])}`;
    }
    // "3 nov 2026", "nov 3 2026", "november 2026", "nov 2026", "3. november 2026"
    const words = s.replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/\./g, ' ').split(' ').filter(Boolean);
    let mon = null, day = null, year = null;
    for (const w of words) {
      if (MON[w] && !mon) mon = MON[w];
      else if (/^\d{4}$/.test(w)) year = +w;
      else if (/^\d{1,2}$/.test(w) && day == null) day = +w;
      else if (/^(q[1-4])$/.test(w)) return null;
      else return null;
    }
    if (mon && year) {
      if (day == null) return `${year}-${pad(mon)}`;
      return validDay(year, mon, day) ? `${year}-${pad(mon)}-${pad(day)}` : null;
    }
    if (mon && !year && todayIso) {
      const ty = +todayIso.slice(0, 4), tm = +todayIso.slice(5, 7);
      const y = mon < tm - 2 ? ty + 1 : ty;
      if (day == null) return `${y}-${pad(mon)}`;
      return validDay(y, mon, day) ? `${y}-${pad(mon)}-${pad(day)}` : null;
    }
    return null;
  }
  function precision(date) { return !date ? 'tba' : date.length === 7 ? 'month' : 'day'; }
  function addDays(iso, n) { return new Date(Date.parse(iso.slice(0, 10) + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b.slice(0, 10) + 'T12:00:00Z') - Date.parse(a.slice(0, 10) + 'T12:00:00Z')) / DAY); }
  function monthEnd(ym) { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; }
  function dateLabel(date) {
    if (!date) return 'TBA';
    const [y, m, d] = date.split('-');
    if (!d) return `${MONTHS[+m - 1]} ${y}`;
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay()];
    return `${wd} ${+d} ${MONTHS[+m - 1].slice(0, 3)} ${y}`;
  }
  // A release's date with the month as a word, so 5/6 can't be read two ways. Spotify
  // knows the day, or only the month or year for some old releases. A year you changed
  // yourself wins over the catalogue's date. → { iso, short: '22 May 2026', long: 'Friday 22 May 2026 · 7 months ago' }
  function releaseDate(al, today) {
    const iso = String(al.releaseDate || ''), y = String(al.year || iso.slice(0, 4) || '');
    if (!/^\d{4}(-\d{2}){1,2}$/.test(iso) || iso.slice(0, 4) !== y) return { iso: y, short: y, long: '' };
    const [, m, d] = iso.split('-'), month = MONTHS[+m - 1];
    if (!d) return { iso, short: `${month} ${y}`, long: `${month} ${y}` };
    const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(iso + 'T00:00:00Z').getUTCDay()];
    const n = daysBetween(iso, today), abs = Math.abs(n), some = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    const span = abs < 31 ? some(abs, 'day') : abs < 365 ? some(Math.max(1, Math.floor(abs / 30.44)), 'month') : some(Math.floor(abs / 365.25) || 1, 'year');
    const rel = n === 0 ? 'today' : n === 1 ? 'yesterday' : n === -1 ? 'tomorrow' : n > 0 ? `${span} ago` : `in ${span}`;
    return { iso, short: `${+d} ${month} ${y}`, long: `${wd} ${+d} ${month} ${y} · ${rel}` };
  }
  // Sort: exact days in order, month-only after the last day of that month, TBA last
  function sortKey(r) { const p = precision(r.date); return p === 'day' ? r.date + '-0' : p === 'month' ? monthEnd(r.date) + '-1' : '9999-12-31-2'; }

  // Is the release out (by its date) / due for a Spotify check?
  function isOut(r, today) {
    const p = precision(r.date);
    if (p === 'day') return r.date <= today;
    return false;
  }
  function isDue(r, today) {
    if (r.status === 'added' || r.status === 'dismissed' || r.status === 'on-spotify' || r.status === 'on-project') return false;
    // YouTube-only pre-release: keep an eye out for a Spotify version for two months
    if (r.status === 'youtube' && precision(r.date) === 'day' && daysBetween(r.date, today) > 60) return false;
    const p = precision(r.date);
    if (p === 'day') return r.date <= addDays(today, 1); // KST releases land the evening before here
    if (p === 'month') return r.date <= today.slice(0, 7);
    return true; // TBA: always worth a look
  }

  // Which list a release belongs in on the Releases page
  function bucket(r, today) {
    if (r.status === 'dismissed') return 'dismissed';
    if (r.status === 'added' || r.status === 'on-project') return 'added';
    if (r.status === 'on-spotify') return 'ready';
    if (isOut(r, today)) return 'out';
    return 'upcoming';
  }
  // Upcoming group label: This week / Next week / "November 2026" / TBA
  function upcomingGroup(r, today) {
    const p = precision(r.date);
    if (p === 'tba') return 'TBA';
    if (p === 'day') {
      const d = daysBetween(today, r.date);
      if (d <= 6) return 'This week';
      if (d <= 13) return 'Next week';
    }
    const [y, m] = r.date.split('-');
    return `${MONTHS[+m - 1]} ${y}`;
  }
  function daysTo(r, today) { return precision(r.date) === 'day' ? daysBetween(today, r.date) : null; }

  // ── Matching ───────────────────────────────────────────────────────────────
  // candidates: [{ spotifyId, title, type, releaseDate }] (artist's newest releases)
  // → { result: 'match'|'ambiguous'|'none', match?, options? }
  function dateFits(r, c) {
    const cd = (c.releaseDate || '').slice(0, 10);
    if (!cd) return true;
    const full = cd.length === 10 ? cd : cd.length === 7 ? cd + '-15' : cd + '-07-01';
    const p = precision(r.date);
    if (p === 'day') return Math.abs(daysBetween(r.date, full)) <= 14;
    const floor = r.createdAt ? addDays(r.createdAt.slice(0, 10), -30) : null;
    if (floor && full < floor) return false;
    if (p === 'month') return full >= addDays(r.date + '-01', -14) && full <= addDays(monthEnd(r.date), 45);
    return true;
  }
  const TYPE_FAMILY = { single: 'single', ep: 'ep', mini: 'ep', album: 'album', repackage: 'album', compilation: 'album', other: null };
  function typeFits(r, c) { const a = TYPE_FAMILY[r.type], b = TYPE_FAMILY[c.type]; return a && b ? a === b : false; }

  // Spotify has no "EP" type and labels short EPs as singles, so the track count
  // is the reliable way to tell a single (1–3 tracks) from a project (4+).
  function sizeFits(r, c) {
    const fam = TYPE_FAMILY[r.type], n = c.totalTracks;
    if (!n || !fam) return true;
    return fam === 'single' ? n <= 3 : n >= 4;
  }
  // opts.role: 'pre' (pre-release in a rollout) | 'project' (has pre-releases) | undefined.
  // Inside a rollout a size mismatch is a sibling's release, never a suggestion.
  function matchRelease(r, candidates, opts = {}) {
    const inRollout = !!opts.role;
    const want = normTitle(r.title);
    const dated = (candidates || []).filter(c => dateFits(r, c));
    const exact = dated.filter(c => normTitle(c.title) === want);
    const fit = exact.filter(c => sizeFits(r, c));
    if (fit.length === 1) return { result: 'match', match: fit[0] };
    if (fit.length > 1) {
      const t = fit.filter(c => typeFits(r, c));
      if (t.length === 1) return { result: 'match', match: t[0] };
      return { result: 'ambiguous', options: fit };
    }
    if (exact.length && !inRollout) return { result: 'ambiguous', options: exact };
    if (want.length >= 3) {
      const partial = dated.filter(c => { const n = normTitle(c.title); return n.length >= 3 && (n.includes(want) || want.includes(n)) && (!inRollout || sizeFits(r, c)); });
      if (partial.length) return { result: 'ambiguous', options: partial };
    }
    return { result: 'none' };
  }
  // Does a project's tracklist contain this pre-release? → the matching track
  function trackOnProject(title, tracks) {
    const want = normTitle(title);
    return (tracks || []).find(t => normTitle(t.title) === want) || null;
  }

  // ── Promo schedule paste ───────────────────────────────────────────────────
  // K-pop schedulers write month first: "10.20", "10/20", "2026.10.20", "261020".
  // Lines: "<date> [time] label [link]" e.g. "10.20 18:00 Concept Photo 1"
  function promoDate(tok, today) {
    const t = String(tok || '').trim(); let m;
    const ty = +String(today).slice(0, 4);
    const ok = (y, mo, d) => validDay(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
    if ((m = t.match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})\.?$/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = t.match(/^(\d{2})[.\/-](\d{1,2})[.\/-](\d{1,2})\.?$/))) return ok(2000 + +m[1], +m[2], +m[3]);
    if ((m = t.match(/^(\d{2})(\d{2})(\d{2})$/))) return ok(2000 + +m[1], +m[2], +m[3]);
    if ((m = t.match(/^(\d{1,2})[.\/](\d{1,2})\.?$/))) {
      let y = ty; const d = ok(y, +m[1], +m[2]); if (!d) return null;
      if (Date.parse(String(today).slice(0, 10)) - Date.parse(d) > 120 * DAY) y++;   // early-January schedules for next year
      return ok(y, +m[1], +m[2]);
    }
    return null;
  }
  function parsePromo(text, today) {
    const rows = [];
    String(text || '').split(/\r?\n/).forEach((raw, i) => {
      let line = raw.trim().replace(/^[-•*·]\s*/, ''); if (!line) return;
      const row = { line: i + 1, raw: line, date: null, time: '', label: '', url: '', error: null };
      const um = line.match(/https?:\/\/\S+/); if (um) { row.url = um[0]; line = (line.slice(0, um.index) + line.slice(um.index + um[0].length)).trim(); }
      const toks = line.split(/\s+/);
      let used = 0;
      // dates written with spaces ("Oct 20", "20 Oct 2026") or a single token ("10.20")
      for (let n = Math.min(3, toks.length); n >= 1 && row.date == null; n--) {
        const head = toks.slice(0, n).join(' ').replace(/[:–—|-]+$/, '');
        const d = n === 1 ? (promoDate(head, today) || parseDate(head, today)) : parseDate(head, today);
        if (d && d.length === 10) { row.date = d; used = n; }
      }
      if (row.date == null) { row.error = 'No date (10.20, 2026-10-20 or Oct 20)'; row.label = line; rows.push(row); return; }
      let rest = toks.slice(used);
      const tm = rest[0] && rest[0].match(/^(\d{1,2})[:.](\d{2})$/);
      if (tm) { row.time = `${pad(tm[1])}:${tm[2]}`; rest = rest.slice(1); if (/^(kst|cet|cest|utc)$/i.test(rest[0] || '')) { row.time += ' ' + rest[0].toUpperCase(); rest = rest.slice(1); } }
      row.label = rest.join(' ').replace(/^[:–—|-]+\s*/, '').trim();
      if (!row.label) row.error = 'No description';
      rows.push(row);
    });
    return rows;
  }

  // New releases from a watched artist that aren't seen, tracked or in the library
  function spotted(candidates, knownIds, sinceIso) {
    return (candidates || []).filter(c => !knownIds.has(c.spotifyId) && (!sinceIso || (c.releaseDate || '') >= sinceIso.slice(0, 10)));
  }

  // ── Paste parser ───────────────────────────────────────────────────────────
  // "2026-11-03 LE SSERAFIM - Title (EP)" / "Nov 2026: Artist – Title [single]" / "TBA Artist - Title"
  const TYPE_WORDS = [
    [/\b(repackage|repack)\b/i, 'repackage'], [/\bmini\s*album\b/i, 'mini'], [/\b(full|studio|regular)?\s*album\b/i, 'album'],
    [/\bep\b/i, 'ep'], [/\b(single|digital single|pre-release|pre release)\b/i, 'single']
  ];
  function typeFromText(t) { for (const [re, ty] of TYPE_WORDS) if (re.test(t)) return ty; return null; }

  function splitDate(line, today) {
    const toks = line.split(/\s+/);
    for (let n = Math.min(4, toks.length - 1); n >= 1; n--) {
      const head = toks.slice(0, n).join(' ').replace(/[:–—-]+$/, '');
      const d = parseDate(head, today);
      if (d !== null) return { date: d, rest: toks.slice(n).join(' ').replace(/^[:–—\-|]+\s*/, '') };
    }
    return { date: null, rest: line };
  }

  function parsePaste(text, artists, today) {
    const rows = [];
    String(text || '').split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim(); if (!line) return;
      const { date, rest } = splitDate(line, today);
      const row = { line: i + 1, raw: line, date, artistName: '', title: '', type: null, artistId: null, error: null };
      if (date === null) { row.error = 'No date found (2026-11-03, Nov 2026 or TBA)'; rows.push(row); return; }
      const parts = rest.split(/\s+[-–—|]\s+/);
      if (parts.length < 2) { row.error = 'Expected "Artist - Title"'; rows.push(row); return; }
      row.artistName = parts[0].trim();
      let title = parts.slice(1).join(' - ').trim();
      const tm = title.match(/\s*[(\[]([^)\]]*)[)\]]\s*$/);
      if (tm && typeFromText(tm[1])) { row.type = typeFromText(tm[1]); title = title.slice(0, tm.index).trim(); }
      row.title = title;
      if (!row.title) row.error = 'No title';
      const hit = (artists || []).find(a => normName(a.name) === normName(row.artistName));
      if (hit) row.artistId = hit.id;
      rows.push(row);
    });
    return rows;
  }

  return { TYPES, TYPE_LABEL, MONTHS, normTitle, normName, parseDate, precision, addDays, daysBetween, monthEnd, dateLabel, releaseDate, sortKey, isOut, isDue, bucket, upcomingGroup, daysTo, dateFits, sizeFits, matchRelease, trackOnProject, spotted, typeFromText, parsePaste, promoDate, parsePromo };
});
