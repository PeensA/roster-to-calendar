import { parseRoster, fmtTime, parseTime, duration, fmtDuration, buildICS, buildShortcutPayload } from './roster.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['startScreen', 'pasteScreen', 'readingScreen', 'checkScreen', 'doneScreen'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

// ---------- settings ----------

const DEFAULTS = { prefix: 'Work', location: '', reminder: '0', method: 'shortcut', shortcutName: 'Add Roster Shifts' };
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('r2c-settings') || '{}') }; } catch { return { ...DEFAULTS }; }
}
let settings = loadSettings();

// ---------- state (kept for the browser session so a reload doesn't lose edits) ----------

let state = null; // { rows, extras, raw, stamp }
const save = () => sessionStorage.setItem('r2c-state', JSON.stringify(state));

function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  $('actionBar').hidden = id !== 'checkScreen';
  window.scrollTo(0, 0);
}

function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${WD[dt.getDay()]} ${d} ${MON[m - 1]}`;
}

function loadText(raw) {
  const res = parseRoster(raw);
  state = { rows: res.rows, extras: res.extras, raw, stamp: res.stamp, mode: res.mode };
  save();
  if (!res.rows.length) {
    alert('No roster days were found in that text. Try another photo, with the whole sheet flat and in good light.');
    state.rows = [];
  }
  renderCheck();
}

// ---------- check screen ----------

function renderCheck() {
  const rows = state.rows;
  const n = rows.filter((r) => r.include).length;
  const range = rows.length ? `${dateLabel(rows[0].date)} – ${dateLabel(rows[rows.length - 1].date)}` : '';
  $('checkSummary').textContent = range ? `Roster ${range}.` : '';
  $('rawText').textContent = state.raw || '';
  renderExtras();
  const list = $('rows');
  list.replaceChildren(...rows.map((r, i) => rowEl(r, i)));
  updateActionBar();
  show('checkScreen');
}

function renderExtras() {
  const box = $('extras');
  box.replaceChildren();
  state.extras.forEach((text, k) => {
    const card = document.createElement('div');
    card.className = 'card extra';
    card.innerHTML = `<h3>Handwritten change found</h3><p>“<span></span>”. Which day is it for?</p>
      <div class="add-row"><select aria-label="Day"><option value="">Choose a day</option></select><button class="btn">Add</button></div>
      <button class="btn link">Ignore</button>`;
    card.querySelector('span').textContent = text;
    const sel = card.querySelector('select');
    state.rows.forEach((r) => sel.add(new Option(dateLabel(r.date) + (r.kind === 'off' ? ' (RDO)' : ''), r.date)));
    card.querySelector('.add-row .btn').onclick = () => {
      const row = state.rows.find((r) => r.date === sel.value);
      if (!row) { sel.focus(); return; }
      const m = /(\d{1,2}[:.]\d{2})\s*-\s*(\d{1,2}[:.]\d{2})/.exec(text);
      Object.assign(row, { kind: 'shift', include: true, handwritten: true, code: /EXTRA/i.test(text) ? 'EXTRA' : row.code });
      if (m) { row.on = parseTime(m[1]); row.off = parseTime(m[2]); }
      row.notes = ['Added from the handwritten change – check the times'];
      state.extras.splice(k, 1);
      save(); renderCheck();
    };
    card.querySelector('.link').onclick = () => { state.extras.splice(k, 1); save(); renderCheck(); };
    box.append(card);
  });
}

function rowEl(r, i) {
  const li = document.createElement('li');
  li.className = 'shift';
  li.classList.toggle('off', r.kind === 'off' && !r.include);
  li.classList.toggle('excluded', !r.include);
  li.classList.toggle('flagged', r.notes.length > 0 && (r.include || r.kind !== 'off'));

  const head = document.createElement('div');
  head.className = 'shift-head';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = r.include;
  cb.setAttribute('aria-label', `Add ${dateLabel(r.date)}`);
  cb.onchange = () => {
    r.include = cb.checked;
    if (r.include && r.kind === 'off') r.kind = 'shift';
    save(); li.replaceWith(rowEl(r, i)); updateActionBar();
  };
  const label = document.createElement('div');
  label.className = 'shift-date';
  label.textContent = dateLabel(r.date);
  const sub = document.createElement('small');
  sub.textContent = r.kind === 'off' ? 'RDO – day off'
    : r.include ? (r.code ? `Shift ${r.code}` : 'Shift') : 'Not added';
  label.append(sub);
  head.append(cb, label);
  li.append(head);

  if (r.kind === 'off' && !r.include) {
    const btn = document.createElement('button');
    btn.className = 'work-anyway';
    btn.textContent = 'Working this day? Add a shift';
    btn.onclick = () => { r.kind = 'shift'; r.include = true; save(); li.replaceWith(rowEl(r, i)); updateActionBar(); };
    li.append(btn);
  } else {
    const f = document.createElement('div');
    f.className = 'shift-fields';
    f.innerHTML = `<label>On<input type="time" name="on"></label><label>Off<input type="time" name="off"></label>
      <label class="code">Shift code<input type="text" name="code" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>`;
    const on = f.querySelector('[name=on]'), off = f.querySelector('[name=off]'), code = f.querySelector('[name=code]');
    on.value = r.on != null ? fmtTime(r.on) : '';
    off.value = r.off != null ? fmtTime(r.off) : '';
    code.value = r.code || '';
    const dur = document.createElement('div');
    dur.className = 'duration';
    const updateDur = () => {
      if (r.on == null || r.off == null) { dur.textContent = 'Fill in both times'; return; }
      dur.textContent = `${fmtDuration(duration(r.on, r.off))} hours` + (r.off <= r.on ? ' · finishes the next day' : '');
    };
    on.onchange = () => { r.on = on.value ? parseTime(on.value) : null; if (r.on != null && r.off != null) r.include = true; save(); updateDur(); updateActionBar(); };
    off.onchange = () => { r.off = off.value ? parseTime(off.value) : null; if (r.on != null && r.off != null) r.include = true; save(); updateDur(); updateActionBar(); };
    code.oninput = () => { r.code = code.value.trim().toUpperCase(); save(); };
    updateDur();
    li.append(f, dur);
  }

  if (r.notes.length) {
    const ul = document.createElement('ul');
    ul.className = 'notes';
    for (const n of r.notes) { const x = document.createElement('li'); x.textContent = n; ul.append(x); }
    li.append(ul);
  }
  if (r.manual) {
    const rm = document.createElement('button');
    rm.className = 'remove';
    rm.textContent = 'Remove';
    rm.onclick = () => { state.rows.splice(i, 1); save(); renderCheck(); };
    li.append(rm);
  }
  return li;
}

function updateActionBar() {
  const n = state.rows.filter((r) => r.include).length;
  const btn = $('addToCalendar');
  btn.textContent = n === 0 ? 'No shifts ticked' : `Add ${n} shift${n === 1 ? '' : 's'} to Calendar`;
  btn.disabled = n === 0;
}

// ---------- adding to the calendar ----------

$('addToCalendar').onclick = async () => {
  const picked = state.rows.filter((r) => r.include);
  const missing = picked.filter((r) => r.on == null || r.off == null);
  if (missing.length) {
    alert(`Fill in the start and finish times for ${missing.map((r) => dateLabel(r.date)).join(', ')}, or untick ${missing.length === 1 ? 'it' : 'them'}.`);
    return;
  }
  if (settings.method === 'ics') return addWithIcs(picked);
  const payload = buildShortcutPayload(state.rows, settings);
  const url = `shortcuts://run-shortcut?name=${encodeURIComponent(settings.shortcutName)}&input=text&text=${encodeURIComponent(JSON.stringify(payload))}`;
  $('doneTitle').textContent = 'Opening Shortcuts…';
  $('doneText').textContent = `The “${settings.shortcutName}” Shortcut will add ${picked.length} shift${picked.length === 1 ? '' : 's'} to your calendar, replacing any it added earlier for these dates. If Shortcuts didn’t open, check that Shortcut is installed.`;
  $('doneShare').hidden = true;
  show('doneScreen');
  location.href = url;
};

let icsFile = null;
function addWithIcs(picked) {
  const ics = buildICS(picked, settings);
  icsFile = new File([ics], 'roster.ics', { type: 'text/calendar' });
  $('doneTitle').textContent = 'Calendar file ready';
  $('doneText').textContent = 'Tap “Add All” to add the shifts. If nothing appeared, use Share and choose Calendar.';
  $('doneShare').hidden = false;
  show('doneScreen');
  location.href = URL.createObjectURL(icsFile);
}
$('doneShare').onclick = async () => {
  if (icsFile && navigator.canShare?.({ files: [icsFile] })) {
    try { await navigator.share({ files: [icsFile] }); } catch { /* cancelled */ }
  } else if (icsFile) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(icsFile); a.download = 'roster.ics'; a.click();
  }
};
$('backToCheck').onclick = () => renderCheck();

// ---------- other buttons ----------

$('addBtn').onclick = () => {
  const d = $('addDate').value;
  if (!d) { $('addDate').focus(); return; }
  const existing = state.rows.find((r) => r.date === d && !r.manual);
  if (existing && !existing.include) {
    Object.assign(existing, { kind: 'shift', include: true });
  } else {
    state.rows.push({ date: d, kind: 'shift', on: null, off: null, code: '', include: true, manual: true, notes: [] });
    state.rows.sort((a, b) => a.date.localeCompare(b.date));
  }
  $('addDate').value = '';
  save(); renderCheck();
};
$('copyRaw').onclick = async () => {
  try { await navigator.clipboard.writeText(state.raw || ''); $('copyRaw').textContent = 'Copied'; } catch { alert('Couldn’t copy – select the text and copy it instead.'); }
};
$('startOver').onclick = () => {
  if (!confirm('Clear these shifts and start again?')) return;
  sessionStorage.removeItem('r2c-state'); state = null; show('startScreen');
};
$('pasteBtn').onclick = () => show('pasteScreen');
$('pasteCancel').onclick = () => show('startScreen');
$('pasteGo').onclick = () => { const t = $('pasteText').value; if (t.trim()) loadText(t); };

// ---------- settings dialog ----------

const form = $('settingsForm');
$('settingsBtn').onclick = () => {
  for (const [k, v] of Object.entries(settings)) if (form.elements[k]) form.elements[k].value = v;
  $('reminderHint').hidden = settings.method !== 'shortcut';
  $('settingsDialog').showModal();
};
form.elements.method.onchange = () => { $('reminderHint').hidden = form.elements.method.value !== 'shortcut'; };
$('settingsDialog').addEventListener('close', () => {
  if ($('settingsDialog').returnValue !== 'save') return;
  for (const k of Object.keys(DEFAULTS)) settings[k] = form.elements[k].value.trim();
  if (!settings.shortcutName) settings.shortcutName = DEFAULTS.shortcutName;
  localStorage.setItem('r2c-settings', JSON.stringify(settings));
});

// ---------- built-in reader (Tesseract), for when the page is used without the Shortcut ----------

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Couldn’t load the text reader. Check you’re online.'));
    document.head.append(s);
  });
}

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
    if (!window.Tesseract) await loadScript(TESSERACT_URL);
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

// ---------- start ----------

function start() {
  const h = location.hash;
  if (h.startsWith('#ocr=')) {
    let text = h.slice(5);
    try { text = decodeURIComponent(text); } catch { text = unescape(text); }
    // Clear the roster text from the address bar and history.
    history.replaceState(null, '', location.pathname + location.search);
    loadText(text);
    return;
  }
  try { state = JSON.parse(sessionStorage.getItem('r2c-state') || 'null'); } catch { state = null; }
  if (state?.rows?.length) renderCheck();
  else show('startScreen');
}
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#ocr=')) start(); });
start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
