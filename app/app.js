import { parseRoster, fmtTime, parseTime, duration, fmtDuration, buildICS, buildShortcutPayload } from './roster.js';
import { syncToGoogle, listCalendars, SCOPES } from './google.js';
import { GOOGLE_CLIENT_ID } from './config.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['startScreen', 'readingScreen', 'checkScreen', 'doneScreen'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const GIS_URL = 'https://accounts.google.com/gsi/client';
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Pacific/Auckland';

// ---------- settings ----------

const DEFAULTS = {
  target: 'apple', appleCalendar: '', appleIcs: false, shortcutName: 'Scan Roster',
  googleClientId: '', googleCalendarId: '', googleCalendarName: '',
  prefix: 'Work', location: '', reminder: '0',
};
function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('r2c-settings') || '{}'); } catch { /* ignore */ }
  // Settings saved by the first version of the app.
  if (s.method === 'ics') s.appleIcs = true;
  if (s.shortcutName === 'Add Roster Shifts') s.shortcutName = 'Scan Roster';
  delete s.method;
  return { ...DEFAULTS, ...s };
}
let settings = loadSettings();
const saveSettings = () => localStorage.setItem('r2c-settings', JSON.stringify(settings));
const clientId = () => settings.googleClientId || GOOGLE_CLIENT_ID;

// ---------- state ----------

let state = null; // { rows, extras, raw }
let openRow = null; // the expanded row object
const save = () => sessionStorage.setItem('r2c-state', JSON.stringify(state));

function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  $('actionBar').hidden = id !== 'checkScreen';
  $('barTitle').textContent = id === 'checkScreen' ? 'Your shifts' : 'Roster to Calendar';
  window.scrollTo(0, 0);
}

const parseIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const toIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const dateLabel = (iso) => { const dt = parseIso(iso); return `${WD[dt.getDay()]} ${dt.getDate()} ${MON[dt.getMonth()]}`; };

function loadText(raw) {
  const res = parseRoster(raw);
  state = { rows: res.rows, extras: res.extras, raw };
  openRow = null;
  save();
  if (!res.rows.length) {
    alert('No roster days were found. Try another photo, with the whole sheet flat and in good light.');
    show('startScreen');
    return;
  }
  renderCheck();
}

// ---------- shift list ----------

const shifts = () => state.rows.filter((r) => r.kind === 'shift').sort((a, b) => a.date.localeCompare(b.date) || (a.on ?? 0) - (b.on ?? 0));

function renderCheck() {
  const all = state.rows;
  const dates = all.map((r) => r.date).sort();
  const n = all.filter((r) => r.include).length;
  $('checkSummary').textContent = dates.length
    ? `Roster ${dateLabel(dates[0])} – ${dateLabel(dates[dates.length - 1])}. Tap a shift to change it.`
    : '';
  renderExtras();
  $('rows').replaceChildren(...shifts().map(rowEl));
  updateActionBar();
  show('checkScreen');
  if (n === 0 && !shifts().length) $('checkSummary').textContent += ' No shifts found.';
}

function timeText(r) {
  if (r.on == null || r.off == null) return 'Set times';
  return `${fmtTime(r.on)} – ${fmtTime(r.off)}`;
}

function rowEl(r) {
  const li = document.createElement('li');
  li.className = 'entry';
  const open = r === openRow;
  li.classList.toggle('open', open);
  li.classList.toggle('removed', !r.include);

  const head = document.createElement('button');
  head.className = 'entry-head';
  head.type = 'button';
  head.setAttribute('aria-expanded', open);
  const date = document.createElement('span'); date.className = 'entry-date';
  const time = document.createElement('span'); time.className = 'entry-time';
  const fill = () => {
    date.textContent = dateLabel(r.date);
    time.textContent = r.include ? timeText(r) : 'Not adding';
    if (r.include && r.on != null && r.off != null && r.off <= r.on) {
      const s = document.createElement('small'); s.textContent = '+1'; time.append(s);
    }
  };
  fill();
  head.append(date);
  if (r.notes?.length && r.include) { const d = document.createElement('span'); d.className = 'dot'; d.title = 'Check this one'; head.append(d); }
  head.append(time);
  const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '›';
  head.append(chev);
  head.onclick = () => {
    openRow = open ? null : r;
    renderCheck();
    if (!open) setTimeout(() => document.querySelector('.entry.open')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  };
  li.append(head);

  if (open) li.append(bodyEl(r, fill));
  return li;
}

function bodyEl(r, refreshHead) {
  const body = document.createElement('div');
  body.className = 'entry-body';

  if (!r.include) {
    const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'This shift won’t be added.';
    const add = button('Add it back', 'btn', () => { r.include = true; save(); renderCheck(); });
    body.append(p, add);
    if (r.manual) body.append(button('Delete', 'btn link quiet', () => { state.rows.splice(state.rows.indexOf(r), 1); openRow = null; save(); renderCheck(); }));
    return body;
  }

  for (const n of r.notes || []) { const p = document.createElement('p'); p.className = 'note'; p.textContent = n; body.append(p); }

  if (r.on == null) r.on = 9 * 60;
  if (r.off == null) r.off = 17 * 60;
  const dur = document.createElement('p'); dur.className = 'duration';
  const changed = () => {
    dur.textContent = `${fmtDuration(duration(r.on, r.off))} hours` + (r.off <= r.on ? ' · finishes the next day' : '');
    refreshHead(); save();
  };

  // Date wheel: the roster's days, plus a week either side.
  const ds = state.rows.map((x) => x.date).concat(r.date).sort();
  const first = parseIso(ds[0]); first.setDate(first.getDate() - 7);
  const last = parseIso(ds[ds.length - 1]); last.setDate(last.getDate() + 7);
  const days = [];
  for (const d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) days.push({ value: toIso(d), label: dateLabel(toIso(d)) });
  body.append(label('Date'), wrap('wheels', wheel(days, r.date, (v) => { r.date = v; changed(); }, 'date')));

  // Start and end time wheels.
  const pair = document.createElement('div'); pair.className = 'time-pair';
  pair.append(timeWheels('Start', () => r.on, (v) => { r.on = v; changed(); }), timeWheels('Finish', () => r.off, (v) => { r.off = v; changed(); }));
  body.append(pair, dur);

  const code = document.createElement('label');
  code.className = 'code-field';
  code.innerHTML = 'Shift code <input type="text" autocomplete="off" spellcheck="false" autocapitalize="characters">';
  const ci = code.querySelector('input');
  ci.value = r.code || '';
  ci.oninput = () => { r.code = ci.value.trim().toUpperCase(); save(); };
  body.append(code);

  const actions = document.createElement('div'); actions.className = 'entry-actions';
  actions.append(
    button(r.manual ? 'Delete' : 'Don’t add', 'btn danger', () => {
      if (r.manual) state.rows.splice(state.rows.indexOf(r), 1); else r.include = false;
      openRow = null; save(); renderCheck();
    }),
    button('Done', 'btn', () => { r.notes = []; openRow = null; save(); renderCheck(); }),
  );
  body.append(actions);
  changed();
  return body;
}

function timeWheels(title, get, set) {
  const box = document.createElement('div');
  const hours = Array.from({ length: 24 }, (_, h) => ({ value: h, label: String(h).padStart(2, '0') }));
  const v = get();
  // 5-minute steps, plus the shift's own minute if it isn't on one (e.g. 17:03).
  const mset = new Set(Array.from({ length: 12 }, (_, i) => i * 5)); mset.add(v % 60);
  const mins = [...mset].sort((a, b) => a - b).map((m) => ({ value: m, label: String(m).padStart(2, '0') }));
  box.append(label(title), wrap('wheels',
    wheel(hours, Math.floor(v / 60), (h) => set(h * 60 + (get() % 60))),
    wheel(mins, v % 60, (m) => set(Math.floor(get() / 60) * 60 + m)),
  ));
  return box;
}

// An iOS-style scroll wheel built on CSS scroll snapping.
function wheel(items, value, onChange, kind = '') {
  const el = document.createElement('div');
  el.className = `wheel ${kind}`;
  const list = document.createElement('div');
  list.className = 'wheel-list';
  list.setAttribute('role', 'listbox');
  items.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'wheel-item'; d.textContent = it.label; d.setAttribute('role', 'option');
    d.onclick = () => list.scrollTo({ top: i * itemH(), behavior: 'smooth' });
    list.append(d);
  });
  el.append(list);
  const itemH = () => list.firstChild?.offsetHeight || 40;
  let current = value;
  let timer;
  list.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const i = Math.max(0, Math.min(items.length - 1, Math.round(list.scrollTop / itemH())));
      if (items[i].value !== current) { current = items[i].value; onChange(current); }
    }, 90);
  }, { passive: true });
  requestAnimationFrame(() => {
    const i = Math.max(0, items.findIndex((it) => it.value === value));
    list.scrollTop = i * itemH();
  });
  return el;
}

function label(text) { const d = document.createElement('div'); d.className = 'wheel-label'; d.textContent = text; return d; }
function wrap(cls, ...kids) { const d = document.createElement('div'); d.className = cls; d.append(...kids); return d; }
function button(text, cls, onclick) { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.onclick = onclick; return b; }

// Handwritten text that couldn't be matched to a row (only when the text came out column by column).
function renderExtras() {
  const box = $('extras');
  box.replaceChildren();
  state.extras.forEach((text, k) => {
    const card = document.createElement('div');
    card.className = 'extra';
    card.innerHTML = '<p><b>Handwritten change:</b> “<span></span>”. Which day?</p><div class="extra-row"><select aria-label="Day"><option value="">Choose a day</option></select></div>';
    card.querySelector('span').textContent = text;
    const sel = card.querySelector('select');
    state.rows.forEach((r) => sel.add(new Option(dateLabel(r.date) + (r.kind === 'off' ? ' (RDO)' : ''), r.date)));
    card.querySelector('.extra-row').append(button('Add', 'btn', () => {
      const row = state.rows.find((r) => r.date === sel.value);
      if (!row) { sel.focus(); return; }
      const m = /(\d{1,2}[:.]\d{2})\s*-\s*(\d{1,2}[:.]\d{2})/.exec(text);
      Object.assign(row, { kind: 'shift', include: true, code: /EXTRA/i.test(text) ? 'EXTRA' : row.code, notes: ['Added from the handwritten change – check the times'] });
      if (m) { row.on = parseTime(m[1]); row.off = parseTime(m[2]); }
      state.extras.splice(k, 1);
      save(); renderCheck();
    }));
    card.append(button('Ignore', 'btn link', () => { state.extras.splice(k, 1); save(); renderCheck(); }));
    box.append(card);
  });
}

$('addShift').onclick = () => {
  const taken = new Set(shifts().filter((r) => r.include).map((r) => r.date));
  const free = state.rows.map((r) => r.date).sort().find((d) => !taken.has(d)) || state.rows[0]?.date || toIso(new Date());
  const row = { date: free, kind: 'shift', on: 9 * 60, off: 17 * 60, code: '', include: true, manual: true, notes: [] };
  state.rows.push(row);
  openRow = row;
  save(); renderCheck();
  document.querySelector('.entry.open')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
};

$('startOver').onclick = () => {
  if (!confirm('Clear these shifts?')) return;
  sessionStorage.removeItem('r2c-state'); state = null; openRow = null; show('startScreen');
};

// ---------- the Add button ----------

function targetName() {
  if (settings.target === 'google') return settings.googleCalendarName ? `Google Calendar: ${settings.googleCalendarName}` : 'Google Calendar (choose a calendar in settings)';
  if (settings.appleIcs) return 'iPhone Calendar (default calendar)';
  return settings.appleCalendar ? `iPhone Calendar: ${settings.appleCalendar}` : 'iPhone Calendar (choose a calendar in settings)';
}

function updateActionBar() {
  const n = state.rows.filter((r) => r.include).length;
  const btn = $('addToCalendar');
  btn.textContent = n === 0 ? 'No shifts to add' : `Add ${n} shift${n === 1 ? '' : 's'} to Calendar`;
  btn.disabled = n === 0;
  $('targetLine').textContent = targetName();
}

function done(icon, title, text) {
  $('doneIcon').className = `done-icon ${icon}`;
  $('doneIcon').textContent = { '': '✓', wait: '…', error: '!' }[icon];
  $('doneTitle').textContent = title;
  $('doneText').textContent = text;
  $('doneLink').hidden = true;
  $('doneShare').hidden = true;
  show('doneScreen');
}

$('addToCalendar').onclick = () => {
  const picked = state.rows.filter((r) => r.include);
  const missing = picked.filter((r) => r.on == null || r.off == null);
  if (missing.length) { alert(`Set the times for ${missing.map((r) => dateLabel(r.date)).join(', ')}.`); return; }
  if (settings.target === 'google') return addToGoogle(picked);
  if (settings.appleIcs) return addWithIcs(picked);
  if (!settings.appleCalendar) { alert('First choose which calendar to use.'); openSettings(); return; }
  const payload = buildShortcutPayload(state.rows, settings);
  const url = `shortcuts://run-shortcut?name=${encodeURIComponent(settings.shortcutName)}&input=text&text=${encodeURIComponent(JSON.stringify(payload))}`;
  done('wait', 'Opening Shortcuts…', `“${settings.shortcutName}” will add ${picked.length} shift${picked.length === 1 ? '' : 's'} to ${settings.appleCalendar}, replacing any it added before for these dates.`);
  location.href = url;
};

let icsFile = null;
function addWithIcs(picked) {
  icsFile = new File([buildICS(picked, settings)], 'roster.ics', { type: 'text/calendar' });
  done('', 'Calendar file ready', 'Tap “Add All” to add the shifts. If nothing appeared, use Share and choose Calendar.');
  $('doneShare').hidden = false;
  location.href = URL.createObjectURL(icsFile);
}
$('doneShare').onclick = async () => {
  if (icsFile && navigator.canShare?.({ files: [icsFile] })) {
    try { await navigator.share({ files: [icsFile] }); } catch { /* cancelled */ }
  } else if (icsFile) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(icsFile); a.download = 'roster.ics'; a.click();
  }
};
$('backToCheck').onclick = () => renderCheck();

// ---------- Google ----------

let tokenClient = null;
let tokenWaiters = null;
function loadScript(src) {
  return new Promise((ok, fail) => {
    if ([...document.scripts].some((s) => s.src === src)) { ok(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Couldn’t load from the internet. Check you’re online.'));
    document.head.append(s);
  });
}
async function prepareGoogle() {
  if (!clientId()) return false;
  await loadScript(GIS_URL);
  if (!tokenClient || tokenClient._id !== clientId()) {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId(), scope: SCOPES,
      callback: (resp) => {
        const w = tokenWaiters; tokenWaiters = null;
        if (resp.error) { w?.fail(new Error('Google sign-in was cancelled.')); return; }
        sessionStorage.setItem('r2c-gtoken', JSON.stringify({ token: resp.access_token, exp: Date.now() + (resp.expires_in - 60) * 1000 }));
        w?.ok(resp.access_token);
      },
      error_callback: () => { const w = tokenWaiters; tokenWaiters = null; w?.fail(new Error('Google sign-in was cancelled.')); },
    });
    tokenClient._id = clientId();
  }
  return true;
}
// Must be called straight from a tap (no await before it), or Safari blocks the sign-in window.
function getToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem('r2c-gtoken') || 'null');
    if (t && t.exp > Date.now()) return Promise.resolve(t.token);
  } catch { /* ignore */ }
  if (!tokenClient) return Promise.reject(new Error('Google isn’t ready yet. Try again in a moment.'));
  return new Promise((ok, fail) => { tokenWaiters = { ok, fail }; tokenClient.requestAccessToken({ prompt: '' }); });
}
const forgetToken = () => sessionStorage.removeItem('r2c-gtoken');

async function addToGoogle(picked) {
  if (!settings.googleCalendarId) { alert('First sign in to Google and choose a calendar.'); openSettings(); return; }
  const tokenP = getToken();
  done('wait', 'Adding to Google Calendar…', '');
  try {
    const token = await tokenP;
    const res = await syncToGoogle({ rows: state.rows, settings, calendarId: settings.googleCalendarId, token, fetch: window.fetch.bind(window), timeZone: TIME_ZONE });
    const parts = [];
    if (res.added) parts.push(`${res.added} added`);
    if (res.updated) parts.push(`${res.updated} updated`);
    if (res.removed) parts.push(`${res.removed} old shift${res.removed === 1 ? '' : 's'} removed`);
    done('', `Done – ${picked.length} shift${picked.length === 1 ? '' : 's'} in ${settings.googleCalendarName}`, parts.join(', ') + '.');
    $('doneLink').href = 'https://calendar.google.com/calendar/r/week/' + picked[0].date.replace(/-/g, '/');
    $('doneLink').hidden = false;
  } catch (err) {
    if (err.code === 401) forgetToken();
    done('error', 'Couldn’t add the shifts', err.message || String(err));
  }
}

// ---------- settings ----------

const form = $('settingsForm');
function syncSettingsVisibility() {
  const t = form.elements.target.value;
  $('appleSettings').hidden = t !== 'apple';
  $('googleSettings').hidden = t !== 'google';
  $('reminderHint').hidden = t !== 'apple' || form.elements.appleIcs.checked;
}
function fillGoogleCalendars(list) {
  const sel = form.elements.googleCalendarId;
  sel.replaceChildren(...list.map((c) => new Option(c.name + (c.primary ? ' (main)' : ''), c.id)));
  sel.value = settings.googleCalendarId || list.find((c) => c.primary)?.id || '';
  $('googleCalendarLabel').hidden = false;
  $('googleStatus').textContent = 'Signed in. Choose the calendar for your shifts:';
  $('googleConnect').textContent = 'Refresh calendar list';
  sessionStorage.setItem('r2c-gcals', JSON.stringify(list));
}
function openSettings() {
  form.elements.target.value = settings.target;
  for (const k of ['appleCalendar', 'shortcutName', 'googleClientId', 'prefix', 'location', 'reminder']) form.elements[k].value = settings[k];
  form.elements.appleIcs.checked = !!settings.appleIcs;
  $('googleClientBox').open = !clientId();
  let cals = null;
  try { cals = JSON.parse(sessionStorage.getItem('r2c-gcals') || 'null'); } catch { /* ignore */ }
  if (cals?.length) fillGoogleCalendars(cals);
  else if (settings.googleCalendarId) {
    form.elements.googleCalendarId.replaceChildren(new Option(settings.googleCalendarName, settings.googleCalendarId));
    $('googleCalendarLabel').hidden = false;
    $('googleStatus').textContent = 'Shifts go to this calendar:';
    $('googleConnect').textContent = 'Change calendar';
  } else {
    $('googleCalendarLabel').hidden = true;
    $('googleStatus').textContent = clientId() ? 'Sign in to choose a calendar.' : 'Google Calendar needs setting up first (see “Google set-up” below).';
    $('googleConnect').textContent = 'Sign in to Google';
  }
  syncSettingsVisibility();
  if (clientId()) prepareGoogle().catch(() => {});
  $('settingsDialog').showModal();
}
$('settingsBtn').onclick = openSettings;
form.addEventListener('change', syncSettingsVisibility);
form.elements.googleClientId.addEventListener('change', () => {
  settings.googleClientId = form.elements.googleClientId.value.trim();
  prepareGoogle().then(() => { $('googleStatus').textContent = 'Sign in to choose a calendar.'; }).catch((e) => alert(e.message));
});
$('googleConnect').onclick = () => {
  if (!clientId()) { $('googleClientBox').open = true; form.elements.googleClientId.focus(); return; }
  forgetToken();
  const tokenP = getToken();
  $('googleStatus').textContent = 'Signing in…';
  tokenP
    .then((token) => listCalendars({ token, fetch: window.fetch.bind(window) }))
    .then(fillGoogleCalendars)
    .catch((e) => { $('googleStatus').textContent = e.message; });
};
$('settingsDialog').addEventListener('close', () => {
  if ($('settingsDialog').returnValue !== 'save') { settings = loadSettings(); return; }
  const f = form.elements;
  Object.assign(settings, {
    target: f.target.value,
    appleCalendar: f.appleCalendar.value.trim(),
    appleIcs: f.appleIcs.checked,
    shortcutName: f.shortcutName.value.trim() || DEFAULTS.shortcutName,
    googleClientId: f.googleClientId.value.trim(),
    prefix: f.prefix.value.trim(),
    location: f.location.value.trim(),
    reminder: f.reminder.value,
  });
  const sel = f.googleCalendarId;
  if (!$('googleCalendarLabel').hidden && sel.value) {
    settings.googleCalendarId = sel.value;
    settings.googleCalendarName = sel.selectedOptions[0].textContent.replace(/ \(main\)$/, '');
  }
  saveSettings();
  if (state) updateActionBar();
});

// ---------- built-in reader (Tesseract), for use without the Shortcut ----------

async function prepareImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d');
  ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
$('photoInput').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  show('readingScreen');
  const status = (t, p) => { $('readStatus').textContent = t; if (p != null) $('readProgress').value = p; };
  try {
    status('Loading the text reader (first time takes a while)…', 0);
    await loadScript(TESSERACT_URL);
    const canvas = await prepareImage(file);
    const worker = await window.Tesseract.createWorker('eng', 1, {
      logger: (m) => { if (m.status === 'recognizing text') status('Reading the roster…', m.progress); },
    });
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    await worker.terminate();
    loadText(data.text);
  } catch (err) {
    alert(err.message || String(err));
    show('startScreen');
  }
};
$('pasteGo').onclick = () => { const t = $('pasteText').value; if (t.trim()) loadText(t); };

// ---------- start ----------

function start() {
  const h = location.hash;
  if (h.startsWith('#ocr=')) {
    let text = h.slice(5);
    try { text = decodeURIComponent(text); } catch { text = unescape(text); }
    history.replaceState(null, '', location.pathname + location.search); // clear the roster text from the address bar
    loadText(text);
    return;
  }
  try { state = JSON.parse(sessionStorage.getItem('r2c-state') || 'null'); } catch { state = null; }
  if (state?.rows?.length) renderCheck();
  else show('startScreen');
}
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#ocr=')) start(); });
start();
if (settings.target === 'google' && clientId()) prepareGoogle().catch(() => {});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
