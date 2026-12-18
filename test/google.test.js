import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRoster } from '../app/roster.js';
import { syncToGoogle, buildGoogleEvent, googleEventId } from '../app/google.js';

const rows = () => {
  const r = parseRoster(readFileSync(new URL('../fixtures/sample-lines.txt', import.meta.url), 'utf8')).rows;
  r.find((x) => x.date === '2026-12-10').include = false; // crossed out
  return r;
};

// A pretend Google Calendar that keeps events in a Map.
function fakeGoogle(initial = []) {
  const store = new Map(initial.map((e) => [e.id, e]));
  const calls = [];
  const fetch = async (url, opts) => {
    const u = new URL(url);
    const method = opts.method;
    calls.push(`${method} ${u.pathname.split('/events')[1] || ''}`);
    const json = (status, body) => ({ status, ok: status < 300, json: async () => body });
    const id = decodeURIComponent(u.pathname.split('/events/')[1] || '');
    if (method === 'GET') {
      assert.equal(u.searchParams.get('privateExtendedProperty'), 'app=roster-to-calendar');
      return json(200, { items: [...store.values()].filter((e) => e.status !== 'cancelled') });
    }
    if (method === 'PUT') {
      if (!store.has(id)) return json(404, { error: { message: 'Not Found' } });
      store.set(id, JSON.parse(opts.body)); return json(200, {});
    }
    if (method === 'POST') { const e = JSON.parse(opts.body); store.set(e.id, e); return json(200, e); }
    if (method === 'DELETE') { store.delete(id); return json(204, {}); }
    throw new Error(method);
  };
  return { fetch, store, calls };
}

test('event IDs only use characters Google allows', () => {
  for (const key of ['20261211', '20261211-2']) assert.match(googleEventId(key), /^[0-9a-v]{5,1024}$/);
});

test('Google event uses local time with the time zone, a reminder and the app tag', () => {
  const shift = rows().find((r) => r.date === '2026-12-11');
  const ev = buildGoogleEvent(shift, '20261211', { prefix: 'Work', location: 'Te Rapa', reminder: '60' });
  assert.equal(ev.summary, 'Work 1304-1305');
  assert.deepEqual(ev.start, { dateTime: '2026-12-11T12:30:00', timeZone: 'Pacific/Auckland' });
  assert.deepEqual(ev.end, { dateTime: '2026-12-11T21:00:00', timeZone: 'Pacific/Auckland' });
  assert.deepEqual(ev.reminders.overrides, [{ method: 'popup', minutes: 60 }]);
  assert.equal(ev.location, 'Te Rapa');
  assert.equal(ev.extendedProperties.private.app, 'roster-to-calendar');
});

test('first sync adds every ticked shift', async () => {
  const g = fakeGoogle();
  const res = await syncToGoogle({ rows: rows(), settings: {}, calendarId: 'work@group', token: 't', fetch: g.fetch });
  assert.deepEqual(res, { added: 9, updated: 0, removed: 0 });
  assert.equal(g.store.size, 9);
});

test('re-syncing an updated roster updates, adds and removes instead of duplicating', async () => {
  const g = fakeGoogle();
  await syncToGoogle({ rows: rows(), settings: {}, calendarId: 'c', token: 't', fetch: g.fetch });
  const updated = rows();
  updated.find((r) => r.date === '2026-12-19').include = false; // Sat 19 now off
  updated.find((r) => r.date === '2026-12-18').off = 18 * 60; // Fri 18 finishes later
  const res = await syncToGoogle({ rows: updated, settings: {}, calendarId: 'c', token: 't', fetch: g.fetch });
  assert.deepEqual(res, { added: 0, updated: 8, removed: 1 });
  assert.equal(g.store.size, 8);
  assert.equal(g.store.get('r2c20261218').end.dateTime, '2026-12-18T18:00:00');
  assert.ok(!g.store.has('r2c20261219'));
});

test('a deleted Google event with the same ID is brought back by updating it', async () => {
  const g = fakeGoogle([{ id: 'r2c20261211', status: 'cancelled' }]);
  await syncToGoogle({ rows: rows(), settings: {}, calendarId: 'c', token: 't', fetch: g.fetch });
  assert.equal(g.store.get('r2c20261211').status, 'confirmed');
});

test('an expired sign-in gives a clear message', async () => {
  const fetch = async () => ({ status: 401, ok: false, json: async () => ({}) });
  await assert.rejects(syncToGoogle({ rows: rows(), settings: {}, calendarId: 'c', token: 't', fetch }), /sign-in has expired/);
});
