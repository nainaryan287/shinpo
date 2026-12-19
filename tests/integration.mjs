// Integration test: real modules + real DOM (jsdom) + in-memory fake Supabase (can go offline).
import { JSDOM } from 'jsdom';
import fs from 'node:fs'; import assert from 'node:assert/strict';
const root = new URL('..', import.meta.url).pathname;
const dom = new JSDOM(fs.readFileSync(root + 'index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'https://example.github.io/shinpo/', pretendToBeVisual: true });
const w = dom.window;
for (const k of ['window', 'document', 'localStorage', 'location', 'history', 'HTMLElement', 'HTMLDialogElement', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'Event', 'CustomEvent', 'KeyboardEvent']) globalThis[k] = w[k];
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
globalThis.addEventListener = (...a) => w.addEventListener(...a); globalThis.removeEventListener = (...a) => w.removeEventListener(...a);
globalThis.matchMedia = w.matchMedia = () => ({ matches: false, addEventListener() { } });
globalThis.scrollTo = () => { }; Object.defineProperty(globalThis, 'scrollY', { get: () => 0 });
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.innerWidth = 1000; globalThis.innerHeight = 800;
w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
w.Element.prototype.scrollIntoView = () => { };

/* fake supabase */
const DB = {}; let offline = false, rejectTable = null, calls = 0;
const tbl = t => DB[t] ??= new Map(); const net = { message: 'Failed to fetch' };
const PK = { profiles: 'user_id' };
w.supabase = globalThis.supabase = { createClient: () => ({
  auth: { onAuthStateChange() { }, getSession: async () => ({ data: { session: null } }) },
  from: t => ({
    upsert: async (rows, { onConflict }) => { calls++; if (offline) return { error: net }; if (rejectTable === t) return { error: { message: 'rls violation', status: 403 } }; for (const r of [].concat(rows)) tbl(t).set(r[onConflict], JSON.parse(JSON.stringify(r))); return { error: null }; },
    delete: () => ({ eq: async (c, v) => { calls++; if (offline) return { error: net }; tbl(t).delete(v); return { error: null }; } }),
    select: () => ({ order: () => ({ range: async (a, b) => { if (offline) return { error: net }; const f = globalThis.__midPull; globalThis.__midPull = null; f?.(); return { data: [...tbl(t).values()].slice(a, b + 1), error: null }; } }) }),
  }) }) };
Object.defineProperty(navigator, 'onLine', { get: () => !offline, configurable: true });

const store = await import(root + 'js/store.js'), A = await import(root + 'js/actions.js'), E = await import(root + 'js/engine.js');
const { openTrackerForm } = await import(root + 'js/views/form.js'); const dash = await import(root + 'js/views/dashboard.js'), det = await import(root + 'js/views/detail.js');
const ana = await import(root + 'js/views/analytics.js'), his = await import(root + 'js/views/history.js'), set = await import(root + 'js/views/settings.js');
const ui = await import(root + 'js/ui.js'); const U = await import(root + 'js/util.js');
let pass = 0; const ok = (n, f) => Promise.resolve().then(f).then(() => { pass++; console.log('  ✓', n); }, e => { process.exitCode = 1; console.error('  ✗', n, '\n    ', e.stack.split('\n').slice(0, 3).join('\n     ')); });
const view = () => document.getElementById('view'); const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const fill = (f, name, v) => { const e = f.elements[name]; assert.ok(e, 'field ' + name); e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); e.dispatchEvent(new w.Event('change', { bubbles: true })); };
const submit = f => f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const dlg = () => [...document.querySelectorAll('dialog[open]')].at(-1);
async function create(kind, vals, after) {
  openTrackerForm(); const d = dlg(), f = d.querySelector('#tf');
  d.querySelector(`[data-kind=${kind}]`).click(); for (const [k, v] of Object.entries(vals)) fill(f, k, v);
  after?.(d, f); submit(f); await tick(); return store.all('trackers').find(t => t.name === vals.name);
}
store.load('u1');
console.log('Forms create every kind');
let lec, book, ex, proj, chal, pct, cd, w8;
await ok('duration: typed 3 ways + h/m/s inputs', async () => {
  lec = await create('duration', { name: 'Lecture 01', target: '02:25:45', current: '1h 05m 36s' });
  assert.equal(lec.target_value, 8745); assert.equal(lec.current_value, 3936); assert.equal(store.ctxOf(lec.id).entries[0].entry_kind, 'set');
  assert.equal(E.describe(lec, store.ctxOf(lec.id)).main, '1h 05m 36s / 2h 25m 45s');
});
await ok('duration form: h/m/s boxes fill the text field', async () => {
  openTrackerForm(); const d = dlg(), f = d.querySelector('#tf'); const w2 = d.querySelectorAll('.dur')[0];
  w2.querySelector('[data-u=h]').value = 30; w2.querySelector('[data-u=m]').value = 15; w2.querySelector('[data-u=s]').value = 5; w2.querySelector('[data-u=s]').dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(f.elements.target.value, '30h 15m 05s'); fill(f, 'target', 'nonsense'); fill(f, 'name', 'x'); submit(f); await tick();
  assert.match(d.querySelector('#ferr').textContent, /couldn't read/i); d.close();
});
await ok('validation: empty name / negative / bad deadline', async () => {
  openTrackerForm(); const d = dlg(), f = d.querySelector('#tf'); d.querySelector('[data-kind=number]').click(); fill(f, 'current', '-5'); fill(f, 'start_date', '2026-12-10'); fill(f, 'deadline', '2026-12-01'); submit(f);
  const t = d.querySelector('#ferr').textContent; assert.match(t, /enter a name/i); assert.match(t, /deadline/i); assert.match(t, /negative/i); d.close();
});
await ok('number with decimals + unit', async () => { book = await create('number', { name: 'Atomic Habits', unit: 'pages', precision: '0', current: '145', target: '320' }); assert.equal(E.describe(book, store.ctxOf(book.id)).main, '145 / 320 pages'); });
await ok('counter + step + daily goal', async () => { ex = await create('counter', { name: 'Exercise', unit: 'sessions', current: '45', target: '100', step: '5', daily: '10' }); assert.equal(ex.config.step, 5); assert.equal(ex.config.daily_goal, 10); });
await ok('percent direct and ratio', async () => {
  pct = await create('percent', { name: 'App dev', pcur: '65' }); assert.equal(E.describe(pct, store.ctxOf(pct.id)).main, '65%'); assert.equal(E.describe(pct, store.ctxOf(pct.id)).p, .65);
  const r = await create('percent', { name: 'Ratio', rtarget: '50', rcur: '21', runit: 'tasks' }, (d, f) => { f.querySelector('input[name=pmode][value=ratio]').checked = true; f.querySelector('input[name=pmode][value=ratio]').dispatchEvent(new w.Event('change', { bubbles: true })); });
  assert.equal(r.config.mode, 'ratio'); assert.ok(Math.abs(E.describe(r, store.ctxOf(r.id)).p - .42) < 1e-9);
});
await ok('checklist from text with nesting', async () => {
  const t = await create('checklist', { name: 'Website Launch', items: 'Design\nBuild\n  Header\n  Footer\nLaunch' });
  const c = E.checklistTree(store.ctxOf(t.id).items); assert.equal(c.total, 3); assert.equal(c.leafTotal, 4); assert.equal(store.get('trackers', t.id).target_value, 3);
});
await ok('date: countdown + challenge', async () => {
  cd = await create('date', { name: 'Exam', dmode: 'countdown', deadline: U.addDays(U.todayKey(), 30) }); assert.match(E.describe(cd, store.ctxOf(cd.id)).main, /30 days left/);
  chal = await create('date', { name: '30 day challenge', dmode: 'challenge', days: '30' }); assert.equal(chal.target_value, 30);
});
await ok('custom with fields, units and rule', async () => {
  openTrackerForm(); const d = dlg(), f = d.querySelector('#tf'); d.querySelector('[data-kind=custom]').click(); fill(f, 'name', 'Thesis');
  const row = d.querySelector('.frow'); const set = (k, v) => { const i = row.querySelector(`[data-k=${k}]`); i.value = v; }; set('label', 'Pages'); set('unit', 'pages'); set('start', '0'); set('current', '120'); set('target', '300'); set('weight', '1');
  d.querySelector('#addrow').click(); const row2 = d.querySelectorAll('.frow')[1]; const s2 = (k, v) => row2.querySelector(`[data-k=${k}]`).value = v; s2('label', 'Reading'); s2('format', 'duration'); s2('target', '10h'); s2('weight', '3');
  submit(f); await tick(); proj = store.all('trackers').find(t => t.name === 'Thesis'); const fs = store.ctxOf(proj.id).fields;
  assert.equal(fs.length, 2); assert.equal(fs[0].current_value, 120); assert.equal(fs[1].target_value, 36000); assert.ok(Math.abs(E.describe(proj, store.ctxOf(proj.id)).p - (0.4 * 1 + 0 * 3) / 4) < 1e-9);
});
await ok('weight tracker: start 80, readings, target 70', async () => {
  w8 = await create('number', { name: 'Weight', unit: 'kg', precision: '1', start: '80', current: '80', target: '70', input_mode: 'set' }); assert.equal(w8.config.input_mode, 'set');
  const r = A.logValue(w8, null, E.parseAmount(E.specOf(w8), '77.5', 'set')); assert.equal(r.delta, -2.5); assert.equal(E.describe(store.get('trackers', w8.id), store.ctxOf(w8.id)).p, 0.25);
});

console.log('Logging, sessions, corrections');
await ok('duration sessions add exactly; 18m42s example', async () => {
  const sp = E.specOf(lec);
  for (const [s, mins] of [['25m 30s', 1], ['18m 42s', 2], ['00:35:10', 3]]) { const r = A.logValue(store.get('trackers', lec.id), null, E.parseAmount(sp, s), { at: Date.now() - mins * 3600e3 }); assert.ok(!r.error); }
  const t = store.get('trackers', lec.id); assert.equal(t.current_value, 3936 + 1530 + 1122 + 2110);
  const es = store.ctxOf(lec.id).entries; assert.equal(es.length, 4); assert.equal(es.at(-1).new_value, t.current_value); assert.equal(es.filter(e => e.entry_kind === 'session').length, 3);
});
await ok('hours > 24 and below-zero guard', async () => {
  const t = await create('duration', { name: 'Total study', target: '100h', current: '30h 15m' }); assert.equal(E.describe(t, store.ctxOf(t.id)).main, '30h 15m / 100h');
  const r = A.logValue(t, null, E.parseAmount(E.specOf(t), '-31h')); assert.match(r.error, /below zero/);
});
await ok('edit & delete history recompute totals', async () => {
  const t = store.get('trackers', lec.id), es = store.ctxOf(lec.id).entries, e = es.find(x => x.note === '' && x.entry_kind === 'session');
  const before = t.current_value; store.updateEntry(e.id, { delta: e.delta + 60 }); assert.equal(store.get('trackers', lec.id).current_value, before + 60);
  store.remove('progress_entries', e.id); assert.equal(store.get('trackers', lec.id).current_value, before + 60 - (e.delta + 60));
});
await ok('counter quick-add + daily goal', async () => { const t = store.get('trackers', ex.id); A.logValue(t, null, { mode: 'add', value: 5 }); A.logValue(store.get('trackers', ex.id), null, { mode: 'add', value: 5 }); const d = E.describe(store.get('trackers', ex.id), store.ctxOf(ex.id)); assert.equal(d.cur, 55); assert.equal(d.daily, 10); assert.match(d.sub, /Today 10 \/ 10/); });
await ok('checklist toggle: parent/children consistent + log', async () => {
  const t = store.all('trackers').find(x => x.name === 'Website Launch'), it = n => store.ctxOf(t.id).items.find(i => i.title === n);
  A.toggleItem(it('Build').id); let c = E.checklistTree(store.ctxOf(t.id).items); assert.equal(c.leafDone, 2); assert.equal(c.done, 1); A.toggleItem(it('Header').id); c = E.checklistTree(store.ctxOf(t.id).items); assert.equal(it('Build').done, false); assert.equal(c.done, 0);
  A.toggleItem(it('Design').id); A.toggleItem(it('Launch').id); A.toggleItem(it('Build').id); const tt = store.get('trackers', t.id); assert.equal(tt.current_value, 3); assert.equal(E.bucket(tt, store.ctxOf(t.id)), 'completed');
  assert.ok(store.ctxOf(t.id).entries.filter(e => e.entry_kind === 'check').length >= 5);
});
await ok('challenge check-in toggles once per day', async () => { assert.equal(A.toggleCheckin(chal), true); assert.equal(store.ctxOf(chal.id).entries.length, 1); assert.equal(A.toggleCheckin(chal), false); assert.equal(store.ctxOf(chal.id).entries.length, 0); A.toggleCheckin(chal); A.toggleCheckin(chal, U.addDays(U.todayKey(), -1)); assert.equal(E.describe(store.get('trackers', chal.id), store.ctxOf(chal.id)).streak.current, 2); });
await ok('timer elapsed math (pause/resume)', () => { const tm = { mode: 'stopwatch', startedAt: 1000, paused: 4000, pausedAt: null, running: true }; assert.equal(A.timerElapsed(tm, 21000), 16); assert.equal(A.timerElapsed({ ...tm, running: false, pausedAt: 11000 }, 99999), 6); });
await ok('duplicate resets progress, keeps structure', () => { const c = A.duplicateTracker(store.get('trackers', proj.id)); assert.equal(store.ctxOf(c.id).fields.length, 2); assert.equal(store.ctxOf(c.id).fields[0].current_value, 0); assert.equal(store.ctxOf(c.id).entries.length, 0); });

console.log('Views render without error');
await ok('dashboard: cards, filters, search, list view', async () => {
  const v = view(); dash.render(v); assert.ok(v.querySelectorAll('.tc').length >= 10); assert.match(v.textContent, /Lecture 01/); assert.match(v.textContent, /1h 05m 36s|h \d\dm/);
  const q = v.querySelector('#q'); q.value = 'atomic'; q.dispatchEvent(new w.Event('input', { bubbles: true })); assert.equal(v.querySelectorAll('.tc').length, 1); q.value = 'pages'; q.dispatchEvent(new w.Event('input', { bubbles: true })); assert.ok(v.querySelectorAll('.tc').length >= 1);
  v.querySelector('#q').value = ''; v.querySelector('#q').dispatchEvent(new w.Event('input', { bubbles: true })); v.querySelector('[data-v=list]').click(); assert.ok(v.querySelector('.tgrid.list'));
});
await ok('detail renders for every kind', () => { for (const t of store.all('trackers')) { det.render(view(), t.id)?.(); assert.ok(view().querySelector('.hero'), t.name); assert.ok(view().querySelector('#ch svg, #ch .empty'), 'chart ' + t.name); } });
await ok('detail: log via form updates totals and history', async () => {
  det.render(view(), lec.id); const f = view().querySelector('form[data-lf]'); f.elements.amt.value = '18m 42s'; const before = store.get('trackers', lec.id).current_value; f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); assert.equal(store.get('trackers', lec.id).current_value, before + 1122);
  det.render(view(), lec.id); assert.match(view().querySelector('#hl').textContent, /\+18m 42s/);
  const f2 = view().querySelector('form[data-lf]'); f2.elements.amt.value = 'garbage'; f2.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); assert.match(f2.querySelector('.err').textContent, /couldn't read/i);
});
await ok('analytics renders with filters', () => { const v = view(); ana.render(v)?.(); assert.ok(v.querySelectorAll('[data-c] svg, [data-c] .hb, [data-c] .empty, [data-c] .donut').length >= 5); assert.match(v.textContent, /Time logged/);
  v.querySelector('#a-kind').value = 'duration'; v.querySelector('#a-kind').dispatchEvent(new w.Event('change', { bubbles: true })); assert.ok(v.querySelector('.tbl')); assert.doesNotMatch(v.querySelector('.tbl').textContent, /pages/);
  v.querySelector('#a-days').value = '0'; v.querySelector('#a-days').dispatchEvent(new w.Event('change', { bubbles: true })); });
await ok('history + settings render', () => { his.render(view()); assert.ok(view().querySelectorAll('.hr').length > 3); set.render(view(), { user: { id: 'u1', email: 'a@b.c' }, signOut() { } }); assert.match(view().textContent, /Export JSON backup/); });
await ok('CSV export is well-formed', () => { const c = store.entriesCsv(); const lines = c.split('\n'); assert.match(lines[0], /^date,time,tracker/); assert.ok(lines.length > 10); assert.ok(store.trackersCsv().includes('Lecture 01')); });
await ok('JSON backup → restore into fresh account preserves data', () => {
  const j = JSON.parse(JSON.stringify(store.exportAll())), n = store.all('trackers').length, e = store.all('progress_entries').length, cur = store.get('trackers', lec.id).current_value;
  store.load('u2'); assert.equal(store.all('trackers').length, 0); store.importAll(j); assert.equal(store.all('trackers').length, n); assert.equal(store.all('progress_entries').length, e); assert.equal(store.get('trackers', lec.id).current_value, cur);
  assert.throws(() => store.importAll({ nope: 1 }), /not a Shinpo backup/); store.load('u1');
});
await ok('persistence: reload from localStorage', async () => { await tick(300); const n = store.all('trackers').length, cur = store.get('trackers', lec.id).current_value; store.load('u1'); assert.equal(store.all('trackers').length, n); assert.equal(store.get('trackers', lec.id).current_value, cur); });

console.log('Sync: offline → online recovery, conflicts, rejections');
await ok('flush uploads everything online; DB mirrors local', async () => { await store.flush(); assert.equal(store.status.pending, 0); assert.equal(tbl('trackers').size, store.all('trackers').length); assert.equal(tbl('progress_entries').size, store.all('progress_entries').length); });
await ok('offline edits queue, survive reload, upload after reconnect', async () => {
  offline = true; const t = store.get('trackers', book.id); A.logValue(t, null, { mode: 'add', value: 25 }); store.put('trackers', { ...store.get('trackers', book.id), name: 'Atomic Habits (offline)' }); await store.flush();
  assert.equal(store.status.state, 'offline'); assert.ok(store.status.pending >= 2); assert.notEqual(tbl('trackers').get(book.id).name, 'Atomic Habits (offline)');
  await tick(300); store.load('u1'); assert.ok(store.status.pending >= 2, 'outbox persisted'); assert.equal(store.get('trackers', book.id).current_value, 170);
  offline = false; await store.flush(); assert.equal(store.status.pending, 0); assert.equal(tbl('trackers').get(book.id).name, 'Atomic Habits (offline)'); assert.equal(tbl('progress_entries').size, store.all('progress_entries').length);
});
await ok('offline delete of tracker reaches server, children dropped locally', async () => {
  const t = await create('counter', { name: 'Temp', current: '3' }); await store.flush(); assert.ok(tbl('trackers').has(t.id)); offline = true; store.remove('trackers', t.id); await store.flush(); assert.ok(tbl('trackers').has(t.id)); offline = false; await store.flush(); assert.ok(!tbl('trackers').has(t.id));
});
await ok('sync merges another device’s changes (LWW); local pending edit uploads first', async () => {
  tbl('trackers').set(book.id, { ...tbl('trackers').get(book.id), name: 'Renamed elsewhere' });
  offline = true; store.put('trackers', { ...store.get('trackers', lec.id), name: 'Local lecture' }); offline = false;
  await store.sync(); assert.equal(store.get('trackers', book.id).name, 'Renamed elsewhere'); assert.equal(tbl('trackers').get(lec.id).name, 'Local lecture'); assert.equal(store.get('trackers', lec.id).name, 'Local lecture');
});
await ok('an edit made WHILE a pull is in flight is not clobbered', async () => {
  tbl('trackers').set(lec.id, { ...tbl('trackers').get(lec.id), name: 'Server says A' }); globalThis.__midPull = () => store.put('trackers', { ...store.get('trackers', lec.id), name: 'Typed during pull' });
  await store.pull(); delete globalThis.__midPull; assert.equal(store.get('trackers', lec.id).name, 'Typed during pull'); await store.flush(); assert.equal(tbl('trackers').get(lec.id).name, 'Typed during pull');
});
await ok('row deleted on another device disappears after pull', async () => { const t = store.all('trackers').find(x => x.name === 'Exercise'); tbl('trackers').delete(t.id); await store.pull(); assert.equal(store.get('trackers', t.id), undefined); });
await ok('server rejection does not block the queue', async () => {
  rejectTable = 'categories'; A.ensureCategory('Bad', '#ffffff'); store.put('trackers', { ...store.get('trackers', book.id), name: 'After bad cat' }); await store.flush(); rejectTable = null;
  assert.equal(store.status.pending, 0); assert.ok(store.status.failed >= 1); assert.equal(tbl('trackers').get(book.id).name, 'After bad cat');
});

console.log('Utilities');
await ok('menu & tooltip & confirm exist and work', async () => {
  ui.initTips(); const b = document.createElement('button'); document.body.append(b); let got; ui.menu(b, [{ label: 'X', act: 'x' }], a => got = a); document.querySelector('.menu [data-a=x]').click(); assert.equal(got, 'x');
  const p = ui.confirmBox({ title: 't' }); dlg().querySelector('#cok').click(); assert.equal(await p, true); const p2 = ui.confirmBox({ title: 't' }); dlg().querySelector('[data-close]').click(); assert.equal(await p2, false);
});
console.log(`\n${pass} checks passed${process.exitCode ? ' — WITH FAILURES' : ''}`); process.exit(process.exitCode || 0);
