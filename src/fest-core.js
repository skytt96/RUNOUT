/* RUNOUT — Festival planner core. Pure functions, no DOM, no storage.
   Loaded in the renderer as window.FestCore and in Node tests via require(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FestCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRIORITIES = ['must', 'want', 'maybe', 'skip'];
  const PRI_LABEL = { must: 'Must', want: 'Want', maybe: 'Maybe', skip: 'Skip', unset: '—' };
  const PRI_RANK = { must: 0, want: 1, maybe: 2, unset: 3, skip: 4 };
  const DEFAULT_SET_MIN = 60;      // assumed length when a slot has no end time
  const DAY = 1440;

  // ── Time helpers ───────────────────────────────────────────────────────────
  // "21:30", "21.30", "2130", "9:05", "24:30" → minutes since 00:00 (24:30 → 30)
  function hm(str) {
    if (str == null) return null;
    const m = String(str).trim().match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/);
    if (!m) return null;
    let h = +m[1], mi = m[2] != null ? +m[2] : 0;
    if (mi > 59 || h > 30) return null;
    if (h >= 24) h -= 24;
    return h * 60 + mi;
  }
  function normTime(str) { const m = hm(str); return m == null ? null : fmtMin(m); }
  function fmtMin(m) { m = ((m % DAY) + DAY) % DAY; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function fmtLen(min) { const h = Math.floor(min / 60), m = min % 60; return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`; }

  // Minutes on the festival-day clock: times before dayStartsAt belong to the
  // night after, so 01:30 on a day starting 06:00 becomes 1530.
  function dayMin(t, fest) {
    const m = hm(t); if (m == null) return null;
    const s = hm(fest && fest.dayStartsAt) ?? 360;
    return m < s ? m + DAY : m;
  }

  function slotRange(slot, fest) {
    const s = dayMin(slot.start, fest);
    if (s == null) return null;
    let e = dayMin(slot.end, fest), unknownEnd = false;
    if (e == null) { e = s + DEFAULT_SET_MIN; unknownEnd = true; }
    if (e <= s) e += DAY; // defensive: end typed past a dayStartsAt boundary
    return { s, e, unknownEnd };
  }

  // The part of a slot you plan to see (split clashes via planFrom / planTo).
  function planRange(slot, fest) {
    const r = slotRange(slot, fest); if (!r) return null;
    let s = r.s, e = r.e;
    const pf = dayMin(slot.planFrom, fest), pt = dayMin(slot.planTo, fest);
    if (pf != null && pf > s && pf < e) s = pf;
    if (pt != null && pt < e && pt > s) e = pt;
    return { s, e, unknownEnd: r.unknownEnd, partial: s !== r.s || e !== r.e };
  }

  function walkMin(fest, a, b) {
    if (!a || !b || a === b) return 0;
    const o = (fest.walkOverrides || []).find(w => (w.stageA === a && w.stageB === b) || (w.stageA === b && w.stageB === a));
    return o ? +o.min : +(fest.walkDefaultMin ?? 10);
  }

  // All dates from startDate to endDate (ISO, inclusive)
  function festDates(fest) {
    const out = []; if (!fest.startDate || !fest.endDate) return out;
    let d = Date.parse(fest.startDate + 'T12:00:00Z'); const end = Date.parse(fest.endDate + 'T12:00:00Z');
    while (d <= end && out.length < 40) { out.push(new Date(d).toISOString().slice(0, 10)); d += 864e5; }
    return out;
  }
  function musicDays(fest) {
    const all = festDates(fest);
    const md = (fest.musicDays || []).filter(d => all.includes(d));
    return md.length ? md.sort() : all;
  }
  function addDays(iso, n) { return new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function weekday(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
  function dayLabel(iso) {
    const d = new Date(iso + 'T12:00:00Z');
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
    return `${WD_EN[d.getUTCDay()]} ${d.getUTCDate()} ${mon}`;
  }

  // ── Day analysis ───────────────────────────────────────────────────────────
  function plannedItems(fest, slots, blocks, day) {
    const items = [];
    for (const sl of slots) {
      if (sl.day !== day || !sl.planned || sl.cancelled) continue;
      const r = planRange(sl, fest); if (!r) continue;
      items.push({ kind: 'slot', id: sl.id, stageId: sl.stageId, s: r.s, e: r.e });
    }
    for (const b of blocks || []) {
      if (b.day !== day) continue;
      const s = dayMin(b.start, fest); let e = dayMin(b.end, fest);
      if (s == null) continue; if (e == null || e <= s) e = s + 30;
      items.push({ kind: 'block', id: b.id, stageId: null, s, e });
    }
    return items.sort((a, b) => a.s - b.s || a.e - b.e);
  }

  function analyzeDay(fest, slots, blocks, day) {
    const items = plannedItems(fest, slots, blocks, day);
    const clashWith = new Map();
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (b.s >= a.e) continue;
      const ov = Math.min(a.e, b.e) - Math.max(a.s, b.s);
      if (ov >= 1) {
        if (!clashWith.has(a.id)) clashWith.set(a.id, []);
        if (!clashWith.has(b.id)) clashWith.set(b.id, []);
        clashWith.get(a.id).push(b.id); clashWith.get(b.id).push(a.id);
      }
    }
    // Tight: consecutive planned sets on different stages without time to walk
    const sets = items.filter(x => x.kind === 'slot');
    const tight = [];
    for (let i = 0; i < sets.length - 1; i++) {
      const a = sets[i];
      // next set that starts at/after a ends (skip clashing ones, already flagged)
      const b = sets.slice(i + 1).find(x => x.s >= a.e);
      if (!b) continue;
      const between = sets.slice(i + 1).some(x => x !== b && x.s >= a.e && x.s < b.s);
      if (between) continue;
      const walk = walkMin(fest, a.stageId, b.stageId), gap = b.s - a.e;
      if (walk > 0 && gap < walk) tight.push({ fromId: a.id, toId: b.id, gap, walk });
    }
    // Break windows: gaps in planned coverage inside the day's music hours
    const daySlots = slots.filter(s => s.day === day && !s.cancelled).map(s => slotRange(s, fest)).filter(Boolean);
    const breaks = [];
    if (daySlots.length) {
      const lo = Math.min(...daySlots.map(r => r.s)), hi = Math.max(...daySlots.map(r => r.e));
      const minGap = +(fest.breakMinGapMin ?? 45);
      let cur = lo;
      for (const it of items) {
        if (it.s > cur && it.s - cur >= minGap) breaks.push({ s: cur, e: Math.min(it.s, hi), len: Math.min(it.s, hi) - cur });
        cur = Math.max(cur, it.e);
      }
      if (hi > cur && hi - cur >= minGap) breaks.push({ s: cur, e: hi, len: hi - cur });
    }
    const tightIds = new Set(tight.flatMap(t => [t.fromId, t.toId]));
    return { items, clashWith, tight, tightIds, breaks };
  }

  // ── Suggest plan ───────────────────────────────────────────────────────────
  // Adds non-clashing sets by priority (must > want > maybe), ties by score
  // (higher first), then by start. Never touches existing plans. Returns ids.
  function suggestPlan(fest, slots, blocks, acts, day, scoreFor) {
    const actById = new Map(acts.map(a => [a.id, a]));
    const days = day ? [day] : musicDays(fest);
    const added = [];
    // An act already planned anywhere in the festival isn't suggested again
    const seen = new Set(slots.filter(s => s.planned && !s.cancelled).map(s => s.actId));
    for (const d of days) {
      const taken = plannedItems(fest, slots, blocks, d).map(x => ({ ...x }));
      const cands = slots.filter(s => s.day === d && !s.planned && !s.cancelled)
        .map(s => ({ s, a: actById.get(s.actId), r: slotRange(s, fest) }))
        .filter(c => c.a && c.r && ['must', 'want', 'maybe'].includes(c.a.priority))
        .sort((x, y) => (PRI_RANK[x.a.priority] - PRI_RANK[y.a.priority]) ||
          ((scoreFor ? (scoreFor(y.a) ?? -1) : 0) - (scoreFor ? (scoreFor(x.a) ?? -1) : 0)) || (x.r.s - y.r.s));
      for (const c of cands) {
        if (seen.has(c.s.actId)) continue;
        const ok = taken.every(t => {
          if (c.r.s < t.e && t.s < c.r.e) return false; // overlap
          if (t.kind !== 'slot') return true;
          const w = walkMin(fest, t.stageId, c.s.stageId);
          if (t.e <= c.r.s) return c.r.s - t.e >= w;
          if (c.r.e <= t.s) return t.s - c.r.e >= w;
          return true;
        });
        if (ok) { taken.push({ kind: 'slot', id: c.s.id, stageId: c.s.stageId, s: c.r.s, e: c.r.e }); added.push(c.s.id); seen.add(c.s.actId); }
      }
    }
    return added;
  }

  // ── Timetable paste parser ─────────────────────────────────────────────────
  const WD = {
    sun: 0, sunday: 0, son: 0, 'søn': 0, 'søndag': 0, sondag: 0,
    mon: 1, monday: 1, man: 1, mandag: 1,
    tue: 2, tues: 2, tuesday: 2, tir: 2, tirsdag: 2,
    wed: 3, wednesday: 3, ons: 3, onsdag: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4, tor: 4, torsdag: 4,
    fri: 5, friday: 5, fre: 5, fredag: 5,
    sat: 6, saturday: 6, 'lør': 6, 'lørdag': 6, lor: 6, lordag: 6
  };
  function normName(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, ''); }

  function resolveDay(tok, fest) {
    if (!tok) return null;
    const t = tok.trim().toLowerCase().replace(/[.,:]$/, '');
    const dates = festDates(fest);
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return dates.includes(t) ? t : null;
    const dm = t.match(/^(\d{1,2})[./](\d{1,2})$/);
    if (dm) { const hit = dates.find(d => +d.slice(8) === +dm[1] && +d.slice(5, 7) === +dm[2]); return hit || null; }
    if (t in WD) {
      const md = musicDays(fest).filter(d => weekday(d) === WD[t]);
      if (md.length) return md[0];
      const any = dates.filter(d => weekday(d) === WD[t]);
      return any[0] || null;
    }
    return null;
  }

  function matchStage(text, fest) {
    // longest stage name that starts the text (case/space-insensitive)
    const stages = [...(fest.stages || [])].sort((a, b) => b.name.length - a.name.length);
    const low = text.toLowerCase();
    for (const st of stages) {
      const n = st.name.toLowerCase();
      if (low.startsWith(n) && (low.length === n.length || /[\s\-–—|·:,]/.test(low[n.length])))
        return { stage: st, rest: text.slice(st.name.length).replace(/^[\s\-–—|·:,]+/, '') };
    }
    return null;
  }

  function matchAct(name, acts) {
    const n = normName(name); if (!n) return null;
    return acts.find(a => normName(a.name) === n) || null;
  }

  function splitCsv(line) {
    const sep = line.includes('\t') ? '\t' : (line.split(';').length > line.split(',').length ? ';' : ',');
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === sep) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim()); return out;
  }

  const TIME_RANGE = /^(\d{1,2}[:.]\d{2}|\d{4}(?=\s*(?:[-–—]|to)))\s*(?:(?:[-–—]|to)\s*(\d{1,2}[:.]?\d{2})?)?\s+(.*)$/i;

  function parseTimetable(text, fest, acts) {
    const rows = []; let curDay = null;
    const lines = String(text || '').split(/\r?\n/);
    const csv = lines.some(l => (l.match(/[,;\t]/g) || []).length >= 4);
    lines.forEach((raw, i) => {
      const line = raw.trim(); if (!line) return;
      let day = null, stageName = null, start = null, end = null, actName = null, error = null;
      if (csv) {
        const parts = splitCsv(line);
        if (i === 0 && /day/i.test(parts[0]) && /stage/i.test(parts[1] || '')) return; // header
        if (parts.length < 5) { rows.push({ line: i + 1, raw: line, error: 'Expected day, stage, start, end, artist' }); return; }
        [day, stageName, start, end] = parts; actName = parts.slice(4).join(', ');
        day = resolveDay(day, fest);
        if (!day) error = `Unknown day "${parts[0]}"`;
      } else {
        // A line that is only a day sets the day for the lines after it
        const bare = line.replace(/[:\-–—]+$/, '').trim();
        const parts = bare.split(/\s+/), restOf = parts.slice(1).join(' ');
        const dateTail = !restOf || /^\d{1,2}\.?\s*[a-zæøå]+\.?$/i.test(restOf) || /^\d{1,2}[./]\d{1,2}\.?$/.test(restOf) || /^[a-zæøå]+\.?\s+\d{1,2}$/i.test(restOf);
        const onlyDay = dateTail ? resolveDay(parts[0], fest) : null;
        if (onlyDay) { curDay = onlyDay; return; }
        let rest = line;
        const first = rest.split(/\s+/)[0];
        const d = resolveDay(first, fest);
        if (d) { day = d; curDay = d; rest = rest.slice(first.length).trim(); }
        else day = curDay;
        // Time and stage are both optional: early on you may only know the day
        const m = rest.match(TIME_RANGE);
        if (m) { start = m[1]; end = m[2] || null; rest = m[3].trim(); }
        const st = matchStage(rest, fest);
        if (st) { stageName = st.stage.name; actName = st.rest; }
        else {
          const sp = rest.split(/\s+[-–—|·]\s+|\t/);
          if (sp.length >= 2) { stageName = sp[0].trim(); actName = sp.slice(1).join(' - ').trim(); }
          else actName = rest; // no stage yet
        }
        if (!day) error = error || 'No day — start with a day name or put a day line above';
      }
      if (!String(actName || '').trim()) error = error || 'No artist name';
      const s = start ? normTime(start) : null, e = end ? normTime(end) : null;
      if (start && s == null) error = error || `Bad start time "${start}"`;
      if (end && e == null) error = error || `Bad end time "${end}"`;
      const stage = stageName ? (fest.stages || []).find(x => x.name.toLowerCase() === stageName.toLowerCase()) : null;
      const act = matchAct(actName, acts);
      rows.push({ line: i + 1, raw: line, day, stageName, stageId: stage ? stage.id : null, start: s, end: e, actName: (actName || '').trim(), actId: act ? act.id : null, error });
    });
    return rows;
  }

  // ── Calendar (.ics) ────────────────────────────────────────────────────────
  function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function icsFold(line) { const out = []; let l = line; while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); } out.push(l); return out.join('\r\n'); }
  function icsStamp(day, min) {
    const d = addDays(day, Math.floor(min / DAY)); const m = ((min % DAY) + DAY) % DAY;
    return d.replace(/-/g, '') + 'T' + String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0') + '00';
  }
  // items: [{uid, day, s, e, title, location, desc, alarmMin}]
  function buildIcs(calName, items, nowMs) {
    const stamp = new Date(nowMs || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const seq = Math.floor((nowMs || Date.now()) / 60000) % 2000000000;
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RUNOUT//Festival planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsEscape(calName)];
    for (const it of items) {
      L.push('BEGIN:VEVENT', 'UID:' + it.uid, 'SEQUENCE:' + seq, 'DTSTAMP:' + stamp,
        'DTSTART:' + icsStamp(it.day, it.s), 'DTEND:' + icsStamp(it.day, it.e),
        'SUMMARY:' + icsEscape(it.title));
      if (it.location) L.push('LOCATION:' + icsEscape(it.location));
      if (it.desc) L.push('DESCRIPTION:' + icsEscape(it.desc));
      if (it.alarmMin != null) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(it.title), 'TRIGGER:-PT' + Math.max(0, Math.round(it.alarmMin)) + 'M', 'END:VALARM');
      L.push('END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return L.map(icsFold).join('\r\n') + '\r\n';
  }

  return {
    PRIORITIES, PRI_LABEL, PRI_RANK, DEFAULT_SET_MIN,
    hm, normTime, fmtMin, fmtLen, dayMin, slotRange, planRange, walkMin,
    festDates, musicDays, addDays, weekday, dayLabel,
    plannedItems, analyzeDay, suggestPlan,
    normName, resolveDay, matchStage, matchAct, parseTimetable,
    buildIcs, icsStamp
  };
});
