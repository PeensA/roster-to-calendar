import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRoster, fmtTime, buildICS, buildShortcutPayload, isShiftCode, parseTime } from '../app/roster.js';

const fixture = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

// The expected result for the sample roster, from the brief.
// Thu 10 Dec is struck through on paper. OCR can't see the strike line, so the parser reads it as
// a normal shift and the person unticks it on the check screen. Sun 13 Dec is the handwritten EXTRA.
const EXPECTED = [
  ['2026-12-06', 'off'], ['2026-12-07', 'off'], ['2026-12-08', 'off'], ['2026-12-09', 'off'],
  ['2026-12-10', 'shift', '06:00', '14:20', '1201-1202'],
  ['2026-12-11', 'shift', '12:30', '21:00', '1304-1305'],
  ['2026-12-12', 'shift', '10:30', '19:00', 'CAR-TH54-1355'],
  ['2026-12-13', 'shift', '09:15', '17:05', 'EXTRA'],
  ['2026-12-14', 'shift', '07:30', '15:50', '321-SHT-CAR'],
  ['2026-12-15', 'shift', '07:30', '15:50', '321-SHT-334'],
  ['2026-12-16', 'shift', '07:30', '15:50', '321-SHT-334'],
  ['2026-12-17', 'shift', '11:00', '19:30', 'CAR-TH20-1321'],
  ['2026-12-18', 'shift', '09:15', '17:00', 'FCAR-200-CAR'],
  ['2026-12-19', 'shift', '09:00', '17:00', 'CAR-201-FCAR'],
];

function simplify(rows) {
  return rows.map((r) => (r.kind === 'shift'
    ? [r.date, r.kind, fmtTime(r.on), fmtTime(r.off), r.code]
    : [r.date, r.kind]));
}

test('line-by-line text (Tesseract style) gives the expected table', () => {
  const res = parseRoster(fixture('sample-lines.txt'));
  assert.equal(res.mode, 'lines');
  assert.equal(res.stamp, '2026-11-26');
  assert.deepEqual(simplify(res.rows), EXPECTED);
  const sun13 = res.rows.find((r) => r.date === '2026-12-13');
  assert.ok(sun13.include);
  assert.ok(sun13.notes.some((n) => /handwritten/i.test(n)), 'handwritten change is flagged');
  assert.ok(res.rows.filter((r) => r.kind === 'off').every((r) => !r.include), 'RDOs are not ticked');
});

test('column-by-column text gives the expected printed shifts and offers the handwritten EXTRA', () => {
  const res = parseRoster(fixture('sample-columns.txt'));
  assert.equal(res.mode, 'columns');
  const expectedPrinted = EXPECTED.map((r) => (r[0] === '2026-12-13' ? [r[0], 'off'] : r));
  assert.deepEqual(simplify(res.rows), expectedPrinted);
  assert.deepEqual(res.extras, ['EXTRA 09:15-17:05']);
});

test('dates in one block, time pairs in another, then Hrs and codes', () => {
  const res = parseRoster(fixture('sample-blocks.txt'));
  assert.equal(res.mode, 'columns');
  const expectedPrinted = EXPECTED.map((r) => (r[0] === '2026-12-13' ? [r[0], 'off'] : r));
  assert.deepEqual(simplify(res.rows), expectedPrinted);
  assert.deepEqual(res.extras, ['EXTRA 09:15-17:05']);
});

test('a misread digit is corrected with the Hrs column and flagged', () => {
  const text = fixture('sample-lines.txt').replace('Mon 14 Dec 07:30 15:50', 'Mon 14 Dec 07:30 15:58');
  const row = parseRoster(text).rows.find((r) => r.date === '2026-12-14');
  assert.equal(fmtTime(row.off), '15:50');
  assert.ok(row.notes.some((n) => /changed to 15:50/.test(n)));
});

test('letters misread as digits (O for 0, l for 1) are fixed', () => {
  const text = fixture('sample-lines.txt').replace('Thu 17 Dec 11:00 19:30', 'Thu 17 Dec ll:OO 19:3O');
  const row = parseRoster(text).rows.find((r) => r.date === '2026-12-17');
  assert.equal(fmtTime(row.on), '11:00');
  assert.equal(fmtTime(row.off), '19:30');
});

test('a time that does not match Hrs and cannot be fixed is flagged, not guessed', () => {
  const text = fixture('sample-lines.txt').replace('Fri 18 Dec 09:15 17:00', 'Fri 18 Dec 09:15 13:45');
  const row = parseRoster(text).rows.find((r) => r.date === '2026-12-18');
  assert.equal(fmtTime(row.off), '13:45');
  assert.ok(row.notes.some((n) => /check the times/.test(n)));
});

test('a row with an unreadable date is filled in from its neighbours', () => {
  const text = fixture('sample-lines.txt').replace('Wed 16 Dec', 'Wcd l6 Dee');
  const res = parseRoster(text);
  assert.deepEqual(simplify(res.rows), EXPECTED);
});

test('dates roll over into the next year', () => {
  const text = `Date/Time stamp: 20 Dec 2026\nSun 27 Dec RDO\nMon 28 Dec 07:30 15:50 8:20 321-SHT-CAR\n` +
    `Tue 29 Dec RDO\nWed 30 Dec RDO\nThu 31 Dec RDO\nFri 01 Jan 07:30 15:50 8:20 321-SHT-334\nSat 02 Jan RDO\n`;
  const res = parseRoster(text);
  assert.deepEqual(res.rows.map((r) => r.date), ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});

test('a shift that ends before it starts runs overnight', () => {
  const text = 'Date/Time stamp: 26 Nov 2026\nFri 11 Dec 22:00 06:20 8:20 900-901\nSat 12 Dec RDO\n';
  const row = parseRoster(text).rows[0];
  assert.equal(row.overnight, true);
  assert.equal(row.hrs, 500);
  const ics = buildICS([row], {}, new Date('2026-12-01T00:00:00Z'));
  // Tests run in NZ time (UTC+13 in December): 22:00 Fri → 09:00Z, 06:20 Sat → 17:20Z Fri.
  assert.match(ics, /DTSTART:20261211T090000Z/);
  assert.match(ics, /DTEND:20261211T172000Z/);
});

test('cancelled status unticks a row', () => {
  const text = 'Date/Time stamp: 26 Nov 2026\nThu 10 Dec 06:00 14:20 8:20 1201-1202 Cancelled\n';
  const row = parseRoster(text).rows[0];
  assert.equal(row.include, false);
});

test('shift codes', () => {
  for (const c of ['1304-1305', 'CAR-TH54-1355', '321-SHT-CAR', 'FCAR-200-CAR', 'EXTRA']) assert.ok(isShiftCode(c), c);
  for (const c of ['06-Dec', '06-12', 'RDO', 'Rostered', '12:30']) assert.ok(!isShiftCode(c), c);
  assert.equal(parseTime('7.30'), 450);
  assert.equal(parseTime('25:00'), null);
});

test('ICS: one event per ticked shift, stable UIDs, location and reminder', () => {
  const res = parseRoster(fixture('sample-lines.txt'));
  const shifts = res.rows.filter((r) => r.include);
  const ics = buildICS(shifts, { prefix: 'Work', location: 'Te Rapa', reminder: 60 }, new Date('2026-12-01T00:00:00Z'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, shifts.length);
  assert.match(ics, /UID:shift-20261211@roster-to-calendar/);
  assert.match(ics, /SUMMARY:Work 1304-1305/);
  assert.match(ics, /LOCATION:Te Rapa/);
  assert.match(ics, /TRIGGER:-PT60M/);
});

test('Shortcut payload covers the whole roster and lists the ticked shifts', () => {
  const res = parseRoster(fixture('sample-lines.txt'));
  res.rows.find((r) => r.date === '2026-12-10').include = false; // crossed out on paper
  const p = buildShortcutPayload(res.rows, { prefix: 'Work', location: 'Te Rapa' });
  assert.equal(p.from, '6 Dec 2026 00:00');
  assert.equal(p.to, '20 Dec 2026 12:00');
  assert.equal(p.count, 9);
  assert.deepEqual(p.shifts[0], {
    title: 'Work 1304-1305', start: '11 Dec 2026 12:30', end: '11 Dec 2026 21:00',
    location: 'Te Rapa', notes: 'Added by Roster to Calendar\nroster-20261206@roster-to-calendar\nshift-20261211@roster-to-calendar',
  });
  assert.equal(p.tag, 'roster-20261206@roster-to-calendar');
  const url = 'shortcuts://run-shortcut?name=Add%20Roster%20Shifts&input=text&text=' + encodeURIComponent(JSON.stringify(p));
  assert.ok(url.length < 4000, `URL is ${url.length} characters`);
});
