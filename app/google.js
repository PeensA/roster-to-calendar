// Google Calendar: write the shifts straight from the phone with the Calendar API.
// No server: the page gets a short-lived access token from Google Identity Services.
// `fetch` is passed in so this can be tested in Node.

import { shiftTimes, shiftKeys, eventTitle, fmtTime, rosterRange } from './roster.js';

export const API = 'https://www.googleapis.com/calendar/v3';
export const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const TAG = { key: 'app', value: 'roster-to-calendar' };

// Google event IDs may use 0-9 and a-v only. "r2c" + date (+ "n2" for a second shift that day).
export const googleEventId = (key) => 'r2c' + key.replace('-', 'n');

const pad = (n) => String(n).padStart(2, '0');
const localDateTime = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

export function buildGoogleEvent(shift, key, settings = {}, timeZone = 'Pacific/Auckland') {
  const { start, end } = shiftTimes(shift);
  const mins = Number(settings.reminder) || 0;
  const ev = {
    id: googleEventId(key),
    status: 'confirmed',
    summary: eventTitle(shift, settings),
    description: `Shift ${shift.code || ''} ${fmtTime(shift.on)}–${fmtTime(shift.off)}`.replace(/\s+/g, ' ').trim() + '\nAdded by Roster to Calendar',
    start: { dateTime: localDateTime(start), timeZone },
    end: { dateTime: localDateTime(end), timeZone },
    reminders: mins > 0 ? { useDefault: false, overrides: [{ method: 'popup', minutes: mins }] } : { useDefault: false, overrides: [] },
    extendedProperties: { private: { [TAG.key]: TAG.value } },
  };
  if (settings.location) ev.location = settings.location;
  return ev;
}

async function call(fetch, token, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw Object.assign(new Error('Google sign-in has expired. Tap the button again.'), { code: 401 });
  return res;
}

async function failed(res, what) {
  let msg = '';
  try { msg = (await res.json()).error?.message || ''; } catch { /* no body */ }
  return new Error(`Couldn’t ${what} (Google said ${res.status}${msg ? ': ' + msg : ''}).`);
}

export async function listCalendars({ token, fetch }) {
  const res = await call(fetch, token, 'GET', `${API}/users/me/calendarList?minAccessRole=writer&maxResults=250`);
  if (!res.ok) throw await failed(res, 'list your calendars');
  const data = await res.json();
  return (data.items || []).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, primary: !!c.primary }));
}

/**
 * Make the calendar match the checked roster: add or update each ticked shift, and remove events
 * this app added earlier in the roster's date range that are no longer on it.
 */
export async function syncToGoogle({ rows, settings, calendarId, token, fetch, timeZone }) {
  const cal = `${API}/calendars/${encodeURIComponent(calendarId)}/events`;
  const picked = rows.filter((r) => r.include).sort((a, b) => a.date.localeCompare(b.date) || a.on - b.on);
  const keys = shiftKeys(picked);
  const events = picked.map((s, i) => buildGoogleEvent(s, keys[i], settings, timeZone));
  const wanted = new Set(events.map((e) => e.id));

  // Earlier events from this app in the same span of days.
  const { from, to } = rosterRange(rows);
  const q = new URLSearchParams({
    timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', maxResults: '250',
    privateExtendedProperty: `${TAG.key}=${TAG.value}`,
  });
  const listRes = await call(fetch, token, 'GET', `${cal}?${q}`);
  if (!listRes.ok) throw await failed(listRes, 'read the calendar');
  const existing = new Set(((await listRes.json()).items || []).map((e) => e.id));

  let added = 0, updated = 0, removed = 0;
  for (const ev of events) {
    // Update in place if the event exists (even if it was deleted before), otherwise create it.
    let res = await call(fetch, token, 'PUT', `${cal}/${ev.id}`, ev);
    if (res.status === 404) {
      res = await call(fetch, token, 'POST', cal, ev);
      if (!res.ok) throw await failed(res, `add the shift on ${ev.start.dateTime.slice(0, 10)}`);
      added++;
    } else if (!res.ok) {
      throw await failed(res, `update the shift on ${ev.start.dateTime.slice(0, 10)}`);
    } else if (existing.has(ev.id)) updated++;
    else added++;
  }
  for (const id of existing) {
    if (wanted.has(id)) continue;
    const res = await call(fetch, token, 'DELETE', `${cal}/${id}`);
    if (res.ok || res.status === 404 || res.status === 410) removed++;
    else throw await failed(res, 'remove an old shift');
  }
  return { added, updated, removed };
}
