// Roster text → shifts. Pure functions: no DOM, so they run in the browser and in Node tests.
//
// The text comes from Apple's "Extract Text from Image" (via the Scan Roster Shortcut) or from
// Tesseract. Both are handled by the same parser, which works in one of two modes:
//   - "lines":   each day's row comes out on one line (Day On Off Hrs FAID Shift Status).
//   - "columns": the table comes out column by column (all days, then all On times, ...).
// Whichever mode is used, the Hrs column is used to check, and where possible correct, the times.

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_MS = 86400000;

const WEEKDAY_RE = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?$/i;
const MONTH_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?$/i;
// A time such as 07:30, 7.30 or a misread 0I:3O.
const TIME_RE = /(?<![\w:.])([0-2OoIl]?[0-9OoIl|])\s?[:.]\s?([0-5OoIl][0-9OoIl])(?![\d:.])/g;
const RANGE_RE = /(?<![\d:.])([0-2]?\d[:.][0-5]\d)\s*(?:-|to)\s*([0-2]?\d[:.][0-5]\d)(?![\d:.])/gi;

// ---------- small helpers ----------

const pad = (n) => String(n).padStart(2, '0');
export const fmtTime = (mins) => `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
export const fmtDuration = (mins) => `${Math.floor(mins / 60)}:${pad(mins % 60)}`;
export const isoDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utcDate = (y, m, d) => new Date(Date.UTC(y, m, d));
const addDays = (d, n) => new Date(d.getTime() + n * DAY_MS);

function fixDigits(s) {
  return s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
}

export function normalizeText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2010-\u2015\u2212]/g, '-') // all dashes → hyphen
    .replace(/\u00a0/g, ' ');
}

// "07:30" → 450. Returns null when it isn't a valid clock time.
export function parseTime(raw) {
  const m = /^([0-2]?\d)[:.]([0-5]\d)$/.exec(fixDigits(String(raw).trim()));
  if (!m) return null;
  const h = +m[1], min = +m[2];
  if (h > 24 || (h === 24 && min > 0)) return null;
  return (h % 24) * 60 + min;
}

// Hrs can be written 8:20 or 8.33 (decimal) – return every reading of it, in minutes.
function hrsCandidates(raw) {
  const s = fixDigits(raw);
  const m = /^(\d{1,2})([:.])(\d{2})$/.exec(s);
  if (!m) return [];
  const h = +m[1], frac = +m[3];
  const out = [];
  if (frac < 60) out.push(h * 60 + frac);
  if (m[2] === '.') out.push(Math.round((h + frac / 100) * 60));
  return out.filter((v) => v > 0 && v <= 16 * 60);
}

export function duration(on, off) {
  let d = off - on;
  if (d <= 0) d += 1440;
  return d;
}

function findTimes(line) {
  const out = [];
  for (const m of line.matchAll(TIME_RE)) {
    const raw = `${m[1]}:${m[2]}`;
    const fixed = fixDigits(raw);
    const h = +fixed.split(':')[0];
    if (h > 24) continue;
    out.push({ raw: m[0].trim(), text: fixed, index: m.index });
  }
  return out;
}

function tokens(line) {
  return line.split(/[\s|]+/).filter(Boolean);
}

const isRdo = (t) => /^RD[O0]$/i.test(t);
const isExtra = (t) => /^EXTRA$/i.test(t);

// Shift codes look like 1304-1305, CAR-TH54-1355, 321-SHT-CAR, FCAR-200-CAR.
export function isShiftCode(t) {
  const s = t.toUpperCase().replace(/[.,;]$/, '');
  if (isExtra(s)) return true;
  if (!/^[A-Z0-9]{2,}(?:-[A-Z0-9]{2,})+$/.test(s)) return false;
  const parts = s.split('-');
  if (parts.some((p) => MONTH_RE.test(p))) return false; // 06-DEC
  if (parts.every((p) => /^\d{1,2}$/.test(p))) return false; // 06-12 (a date)
  return true;
}

// ---------- dates ----------

function findStamp(lines) {
  for (const line of lines) {
    const m = /stamp\W*(\d{1,2})\s*([a-z]{3,9})\.?\s*(\d{4})/i.exec(line);
    if (m && MONTH_RE.test(m[2])) {
      return utcDate(+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1]);
    }
  }
  return null;
}

// Parse the date at the start of a line: "Sun 06 Dec", "Sun 6/12", "Sunday", "06 Dec", "06/12/26".
// Returns { weekday, day, month, rest } or null.
function parseDateLine(line) {
  const t = tokens(line);
  if (!t.length) return null;
  let i = 0;
  let weekday = null, day = null, month = null;
  if (WEEKDAY_RE.test(t[0])) {
    weekday = WEEKDAYS.indexOf(t[0].slice(0, 3).toLowerCase());
    i = 1;
  } else if (/^[a-z]{2,4}\.?$/i.test(t[0]) && t[1] && /^\d{1,2}([/.-]\d{1,2})?$/.test(t[1]) && t[2] && (MONTH_RE.test(t[2]) || /\d[:.]\d/.test(t[2]) || isRdo(t[2]))) {
    i = 1; // a misread weekday ("Wcd 16 Dec") – the date is worked out from the rows around it
  }
  const tok = t[i] || '';
  let m;
  if ((m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?$/.exec(tok))) {
    day = +m[1]; month = +m[2] - 1; i += 1;
  } else if ((m = /^(\d{1,2})-?([a-z]{3,9})\.?,?$/i.exec(tok)) && MONTH_RE.test(m[2])) {
    day = +m[1]; month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); i += 1;
  } else if (/^\d{1,2},?$/.test(tok) && !/[:.]/.test(tok)) {
    day = parseInt(tok, 10); i += 1;
    if (t[i] && MONTH_RE.test(t[i])) { month = MONTHS.indexOf(t[i].slice(0, 3).toLowerCase()); i += 1; }
  }
  if (weekday === null && (day === null || month === null)) return null;
  if (day !== null && (day < 1 || day > 31)) day = null;
  if (month !== null && (month < 0 || month > 11)) month = null;
  if (weekday === null && day === null) return null;
  return { weekday, day, month, rest: t.slice(i).join(' ') };
}

// Choose the year for a day+month with no year, using the roster's date stamp (or today).
function resolveYear(day, month, weekday, ref) {
  const candidates = [ref.getUTCFullYear() - 1, ref.getUTCFullYear(), ref.getUTCFullYear() + 1]
    .map((y) => utcDate(y, month, day))
    .filter((d) => d.getUTCDate() === day);
  // A roster covers dates from shortly before its stamp to a few months after it.
  const score = (d) => {
    const diff = (d - ref) / DAY_MS;
    let s = diff < -45 ? 1000 - diff : Math.abs(diff);
    if (weekday !== null && d.getUTCDay() !== weekday) s += 5000;
    return s;
  };
  candidates.sort((a, b) => score(a) - score(b));
  return candidates[0];
}

// Turn the parsed date lines into real dates. Rows run on consecutive days, so a row whose
// date is unreadable is filled in from its neighbours, and the weekday is used as a check.
function assignDates(parsed, ref) {
  const dates = new Array(parsed.length).fill(null);
  const notes = parsed.map(() => []);
  // Anchor: the first line with a full day + month.
  let anchor = parsed.findIndex((p) => p.day !== null && p.month !== null);
  if (anchor === -1) {
    // Only weekdays (or day numbers without months): assume the next such weekday from the reference.
    anchor = 0;
    const p = parsed[0];
    let d = ref;
    if (p.weekday !== null) while (d.getUTCDay() !== p.weekday) d = addDays(d, 1);
    dates[0] = d;
    notes[0].push('Date guessed – check it');
  } else {
    const p = parsed[anchor];
    dates[anchor] = resolveYear(p.day, p.month, p.weekday, ref);
  }
  const fit = (i, guess) => {
    const p = parsed[i];
    let d = guess;
    if (p.day !== null) {
      // Trust the printed day number if it is close to where we expect it.
      for (const off of [0, -1, 1, -2, 2, 3, 4, 5, 6, 7]) {
        const c = addDays(guess, off);
        if (c.getUTCDate() === p.day && (p.month === null || c.getUTCMonth() === p.month)) { d = c; break; }
      }
    } else if (p.weekday !== null) {
      for (let off = 0; off < 7; off++) {
        const c = addDays(guess, off);
        if (c.getUTCDay() === p.weekday) { d = c; break; }
      }
    }
    if (p.weekday !== null && d.getUTCDay() !== p.weekday) notes[i].push('Weekday and date don’t match on the roster – check the date');
    if (p.day === null) notes[i].push('Date filled in from the rows around it');
    return d;
  };
  for (let i = anchor + 1; i < parsed.length; i++) dates[i] = fit(i, addDays(dates[i - 1], 1));
  for (let i = anchor - 1; i >= 0; i--) {
    const p = parsed[i];
    const guess = addDays(dates[i + 1], -1);
    let d = guess;
    if (p.day !== null) {
      for (const off of [0, -1, 1, -2, 2]) {
        const c = addDays(guess, off);
        if (c.getUTCDate() === p.day) { d = c; break; }
      }
    }
    if (p.day === null) notes[i].push('Date filled in from the rows around it');
    dates[i] = d;
  }
  return { dates, notes };
}

// ---------- times and the Hrs check ----------

// Correct one misread digit in On or Off so that Off − On equals Hrs.
function checkTimes(row) {
  if (row.on == null || row.off == null) return;
  const actual = duration(row.on, row.off);
  row.overnight = row.off < row.on;
  if (!row.hrsRaw) {
    if (row.kind === 'shift' && !row.handwritten) row.notes.push('No Hrs to check the times against');
    return;
  }
  const hrs = hrsCandidates(row.hrsRaw);
  if (!hrs.length) { row.notes.push(`Couldn’t read Hrs (“${row.hrsRaw}”)`); return; }
  if (hrs.includes(actual)) { row.hrs = actual; return; }
  const digits = (mins) => fmtTime(mins).replace(':', '');
  const oneOff = (a, b) => [...a].filter((c, i) => c !== b[i]).length === 1;
  for (const h of hrs) {
    const off2 = (row.on + h) % 1440;
    if (oneOff(digits(off2), digits(row.off))) {
      row.notes.push(`Off read as ${fmtTime(row.off)}, changed to ${fmtTime(off2)} to match Hrs ${fmtDuration(h)}`);
      row.off = off2; row.hrs = h; row.overnight = row.off < row.on; return;
    }
    const on2 = (row.off - h + 1440) % 1440;
    if (oneOff(digits(on2), digits(row.on))) {
      row.notes.push(`On read as ${fmtTime(row.on)}, changed to ${fmtTime(on2)} to match Hrs ${fmtDuration(h)}`);
      row.on = on2; row.hrs = h; row.overnight = row.off < row.on; return;
    }
  }
  row.hrs = hrs[0];
  row.notes.push(`Hrs says ${fmtDuration(hrs[0])} but ${fmtTime(row.on)}–${fmtTime(row.off)} is ${fmtDuration(actual)} – check the times`);
}

// ---------- line mode ----------

function fillRowFromText(row, text) {
  const ranges = [...text.matchAll(RANGE_RE)];
  const words = tokens(text.replace(RANGE_RE, ' '));
  const hasRdo = words.some(isRdo);
  const extra = words.some(isExtra);
  const codes = words.map((w) => w.replace(/[.,;]$/, '')).filter((w) => isShiftCode(w) && !isExtra(w));
  if (/cancel/i.test(text)) row.cancelled = true;

  if (ranges.length) {
    // A time range written with a dash is almost always a handwritten change.
    const r = ranges[ranges.length - 1];
    row.on = parseTime(r[1]); row.off = parseTime(r[2]);
    row.handwritten = true;
  }
  const times = findTimes(text.replace(RANGE_RE, ' '));
  if (!ranges.length && times.length >= 2) {
    row.on = parseTime(times[0].text); row.off = parseTime(times[1].text);
    if (times[2]) row.hrsRaw = times[2].raw;
  } else if (!ranges.length && times.length === 1) {
    row.notes.push(`Only one time found (${times[0].text}) – fill in the other`);
    row.on = parseTime(times[0].text);
  } else if (ranges.length && times.length === 1) {
    row.hrsRaw = times[0].raw;
  }
  if (!ranges.length && /\d[:.]\d/.test(text) && times.length === 0) row.notes.push('Couldn’t read the times');

  row.code = extra ? 'EXTRA' : (codes[0] || '');
  if (extra) row.handwritten = true;
  if (row.on != null || row.off != null || codes.length || extra) row.kind = 'shift';
  else if (hasRdo) row.kind = 'off';
  if (hasRdo && row.kind === 'shift') {
    row.handwritten = true;
    row.notes.push('RDO with a shift written in – check the handwritten change');
  }
}

function parseLines(dateLines) {
  return dateLines.map(({ text }) => {
    const row = blankRow();
    fillRowFromText(row, text);
    return row;
  });
}

// ---------- column mode ----------

function parseColumns(bodyLines, n) {
  const rows = Array.from({ length: n }, blankRow);
  const extras = [];
  let kinds = [];
  const timeToks = [];
  for (const line of bodyLines) {
    let text = line;
    // Handwritten ranges (09:15-17:05) don't belong to a printed column.
    for (const r of line.matchAll(RANGE_RE)) extras.push(r[0]);
    text = text.replace(RANGE_RE, ' ');
    for (const w of tokens(text)) {
      if (isRdo(w)) kinds.push('RDO');
      else if (isShiftCode(w)) kinds.push(w.toUpperCase().replace(/[.,;]$/, ''));
    }
    for (const t of findTimes(text)) timeToks.push(t);
  }
  // EXTRA written in by hand: not part of the printed Shift column.
  if (kinds.length > n) {
    const k2 = kinds.filter((k) => k !== 'EXTRA');
    if (k2.length < kinds.length) extras.unshift('EXTRA');
    kinds = k2;
  }
  const lined = kinds.length === n;
  if (!lined) {
    rows.forEach((r) => r.notes.push('Couldn’t line this row up with the roster – check it'));
  }
  const worked = [];
  kinds.slice(0, n).forEach((k, i) => {
    if (k === 'RDO') rows[i].kind = 'off';
    else { rows[i].kind = 'shift'; rows[i].code = k; worked.push(i); }
  });
  const m = worked.length;
  const T = timeToks;
  // Try the orders the On/Off/Hrs columns could come out in; keep the one that best fits Hrs.
  const layouts = [
    { name: 'triples', need: 3 * m, get: (j) => [T[3 * j], T[3 * j + 1], T[3 * j + 2]] },
    { name: 'pairs+hrs', need: 3 * m, get: (j) => [T[2 * j], T[2 * j + 1], T[2 * m + j]] },
    { name: 'columns', need: 3 * m, get: (j) => [T[j], T[m + j], T[2 * m + j]] },
    { name: 'pairs', need: 2 * m, get: (j) => [T[2 * j], T[2 * j + 1], null] },
    { name: 'columns-nohrs', need: 2 * m, get: (j) => [T[j], T[m + j], null] },
  ];
  let best = null;
  for (const L of layouts) {
    if (T.length < L.need || m === 0) continue;
    let score = 0;
    for (let j = 0; j < m; j++) {
      const [a, b, h] = L.get(j);
      const on = parseTime(a.text), off = parseTime(b.text);
      if (on == null || off == null) continue;
      if (h && hrsCandidates(h.raw).includes(duration(on, off))) score += 2;
      else if (!h) score += 0.5;
    }
    if (!best || score > best.score) best = { ...L, score };
  }
  if (best) {
    for (let j = 0; j < m; j++) {
      const [a, b, h] = best.get(j);
      const r = rows[worked[j]];
      r.on = parseTime(a.text); r.off = parseTime(b.text);
      if (h) r.hrsRaw = h.raw;
    }
    for (const t of T.slice(best.need)) extras.push(t.text);
  } else if (m) {
    worked.forEach((i) => rows[i].notes.push('Couldn’t find the times for this shift'));
  }
  return { rows, extras };
}

// ---------- main entry ----------

function blankRow() {
  return { kind: 'unknown', on: null, off: null, hrs: null, hrsRaw: null, code: '', overnight: false, handwritten: false, cancelled: false, notes: [] };
}

/**
 * Parse OCR text of a mini roster.
 * @param {string} text
 * @param {{ today?: Date }} [opts]
 * @returns {{ mode: string, stamp: string|null, rows: Array, extras: string[] }}
 */
export function parseRoster(text, opts = {}) {
  const lines = normalizeText(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const stampDate = findStamp(lines);
  const today = opts.today || new Date();
  const ref = stampDate || utcDate(today.getFullYear(), today.getMonth(), today.getDate());

  // Find the rows' date lines; stop at the totals/footer.
  const dateLines = [];
  const bodyLines = [];
  let started = false;
  let current = null;
  for (const line of lines) {
    if (/stamp/i.test(line)) continue;
    if (started && /^(total|tot\b|grand)/i.test(line)) break;
    const p = parseDateLine(line);
    if (p) {
      started = true;
      current = { parsed: p, text: p.rest };
      dateLines.push(current);
      continue;
    }
    if (!started) continue;
    // A line of times below a row that already has its times is probably a row whose date
    // couldn't be read: give it a date line of its own (the date is filled in from its neighbours).
    if (current && findTimes(current.text).length >= 2 && findTimes(line).length >= 3 && !new RegExp(RANGE_RE.source, "i").test(line)) {
      current = { parsed: { weekday: null, day: null, month: null, rest: line }, text: line };
      dateLines.push(current);
      continue;
    }
    bodyLines.push(line);
    // Text on the lines below a day's row (e.g. a handwritten change) belongs with it in line mode.
    if (current) current.text += ' ' + line;
  }
  // In column mode several date lines can appear before any times; drop the "following text"
  // that line mode attached, and use the body lines instead.
  if (!dateLines.length) return { mode: 'none', stamp: stampDate && isoDate(stampDate), rows: [], extras: [] };

  const rich = dateLines.filter((d) => {
    const t = tokens(d.parsed.rest);
    return findTimes(d.parsed.rest).length || t.some(isRdo) || t.some(isShiftCode);
  }).length;
  const mode = rich >= dateLines.length / 2 ? 'lines' : 'columns';

  const { dates, notes } = assignDates(dateLines.map((d) => d.parsed), ref);
  let rows, extras = [];
  if (mode === 'lines') {
    rows = parseLines(dateLines);
  } else {
    ({ rows, extras } = parseColumns(bodyLines, dateLines.length));
  }

  rows.forEach((r, i) => {
    r.date = isoDate(dates[i]);
    r.weekday = WEEKDAYS[dates[i].getUTCDay()];
    r.notes.unshift(...notes[i]);
    checkTimes(r);
    if (r.overnight) r.notes.push('Finishes the next day');
    if (r.handwritten && !r.notes.some((n) => /handwritten/i.test(n))) r.notes.push('Handwritten change – check the times');
    if (r.cancelled) r.notes.push('Marked cancelled');
    if (r.kind === 'unknown') r.notes.push('Couldn’t read this row');
    r.include = r.kind === 'shift' && !r.cancelled && r.on != null && r.off != null;
  });

  // Extras only matter if they look like a handwritten shift.
  const interesting = extras.filter((e) => /EXTRA|-/.test(e));
  return { mode, stamp: stampDate && isoDate(stampDate), rows, extras: interesting.length ? [interesting.join(' ')] : [] };
}

// ---------- output ----------

// Start/end as local Date objects.
export function shiftTimes(shift) {
  const [y, mo, d] = shift.date.split('-').map(Number);
  const start = new Date(y, mo - 1, d, Math.floor(shift.on / 60), shift.on % 60);
  const end = new Date(y, mo - 1, d, Math.floor(shift.off / 60), shift.off % 60);
  if (shift.off <= shift.on) end.setDate(end.getDate() + 1);
  return { start, end };
}

// A stable key per shift: the date, plus -2, -3 … for a second or third shift on the same day.
export function shiftKeys(shifts) {
  const seen = {};
  return shifts.map((s) => {
    const d = s.date.replace(/-/g, '');
    seen[d] = (seen[d] || 0) + 1;
    return seen[d] === 1 ? d : `${d}-${seen[d]}`;
  });
}
export const shiftUid = (shift, key) => `shift-${key || shift.date.replace(/-/g, '')}@roster-to-calendar`;

// The span of days the roster covers (plus any shift moved outside it), as local Dates.
export function rosterRange(rows) {
  const dates = rows.map((r) => r.date).sort();
  const [y1, m1, d1] = dates[0].split('-').map(Number);
  const [y2, m2, d2] = dates[dates.length - 1].split('-').map(Number);
  // to midday after the last day, so an overnight shift on the last day is covered too
  return { from: new Date(y1, m1 - 1, d1, 0, 0), to: new Date(y2, m2 - 1, d2 + 1, 12, 0) };
}

export function eventTitle(shift, settings = {}) {
  const prefix = (settings.prefix ?? 'Work').trim();
  return [prefix, shift.code].filter(Boolean).join(' ');
}

function icsEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}
function icsUtc(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}
function fold(line) {
  const out = [];
  while (line.length > 74) { out.push(line.slice(0, 74)); line = ' ' + line.slice(74); }
  out.push(line);
  return out.join('\r\n');
}

/** Build an .ics calendar file for the given shifts. Times are written in UTC from the phone's local time. */
export function buildICS(shifts, settings = {}, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//roster-to-calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const keys = shiftKeys(shifts);
  for (const [i, s] of shifts.entries()) {
    const { start, end } = shiftTimes(s);
    lines.push('BEGIN:VEVENT', `UID:${shiftUid(s, keys[i])}`, `DTSTAMP:${icsUtc(now)}`, `SEQUENCE:${Math.floor(now.getTime() / 1000)}`,
      `DTSTART:${icsUtc(start)}`, `DTEND:${icsUtc(end)}`, `SUMMARY:${icsEscape(eventTitle(s, settings))}`);
    if (settings.location) lines.push(`LOCATION:${icsEscape(settings.location)}`);
    lines.push(`DESCRIPTION:${icsEscape(`Shift ${s.code || ''} ${fmtTime(s.on)}–${fmtTime(s.off)}`.replace(/\s+/g, ' '))}`);
    const mins = Number(settings.reminder);
    if (mins > 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', `TRIGGER:-PT${mins}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "11 Dec 2026 12:30" – a form iOS Shortcuts reliably turns into a date, whatever the region.
function shortcutDate(d) {
  return `${d.getDate()} ${MON_SHORT[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The JSON handed back to the "Scan Roster" Shortcut, which then adds the events.
 * from/to cover every day on the roster, so the Shortcut can first remove this app's earlier
 * events in that range (an updated roster replaces the old events instead of duplicating them).
 */
export function buildShortcutPayload(rows, settings = {}) {
  const picked = rows.filter((r) => r.include).sort((a, b) => a.date.localeCompare(b.date) || a.on - b.on);
  const keys = shiftKeys(picked);
  // One tag per roster (its first day). The Shortcut removes events carrying this tag before adding,
  // so re-scanning the same roster replaces its events instead of duplicating them.
  const tag = `roster-${rows.map((r) => r.date).sort()[0].replace(/-/g, '')}@roster-to-calendar`;
  const shifts = picked.map((s, i) => {
    const { start, end } = shiftTimes(s);
    return {
      title: eventTitle(s, settings),
      start: shortcutDate(start),
      end: shortcutDate(end),
      location: settings.location || '',
      notes: `Added by Roster to Calendar\n${tag}\n${shiftUid(s, keys[i])}`,
    };
  });
  const { from, to } = rosterRange(rows);
  return {
    tag,
    calendar: settings.appleCalendar || '',
    from: shortcutDate(from),
    to: shortcutDate(to),
    count: shifts.length,
    shifts,
  };
}
