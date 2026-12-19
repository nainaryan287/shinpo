// Local-first data store + Supabase sync.
//  • Every change is applied locally at once (instant UI, works offline) and queued in an outbox.
//  • The outbox is pushed in order when online; afterwards the server state is pulled and merged.
//  • Derived values (running totals, current value) are recomputed identically here and by DB triggers.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { uid, iso, ts, r6, dayKey, todayKey } from './util.js';
import { KINDS, num, describe, bucket } from './engine.js';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

const PK = { profiles: 'user_id', categories: 'id', trackers: 'id', tracker_fields: 'id', checklist_items: 'id', progress_entries: 'id' };
export const TABLES = Object.keys(PK);           // also the FK-safe push order
const blank = () => ({ ...Object.fromEntries(TABLES.map(t => [t, {}])), outbox: [], failed: 0 });
let S = blank(), uidv = null, ver = 0, idx = null, flushing = false, pulling = false, timer = 0;
const subs = new Set(), statusSubs = new Set();
export let status = { state: 'idle', pending: 0, failed: 0, last: 0, error: '' };
export const on = f => (subs.add(f), () => subs.delete(f));
export const onStatus = f => (statusSubs.add(f), () => statusSubs.delete(f));
const emit = (src = 'local') => { ver++; idx = null; subs.forEach(f => f(src)); };
const setStatus = p => { status = { ...status, ...p, pending: S.outbox.length, failed: S.failed }; statusSubs.forEach(f => f(status)); };
const key = () => 'shinpo:v1:' + uidv;
let pt = 0;
const persist = () => { clearTimeout(pt); pt = setTimeout(persistNow, 150); };
function persistNow() { try { localStorage.setItem(key(), JSON.stringify(S)); } catch (e) { console.warn('local save failed', e); } }
addEventListener('pagehide', () => uidv && persistNow());

export function load(userId) {
  if (uidv && uidv !== userId) persistNow();   // never lose the previous user's pending state
  uidv = userId; S = blank();
  try { const j = JSON.parse(localStorage.getItem(key()) || 'null'); if (j) S = { ...blank(), ...j }; } catch { /* corrupt cache: start empty, pull restores */ }
  S.outbox.forEach(o => delete o.f); // a crash mid-flight must not strand ops
  recomputeAll(); emit(); setStatus({});
}
export function unload() { persistNow(); clearInterval(timer); uidv = null; S = blank(); emit(); }
export const userId = () => uidv;
export const all = t => Object.values(S[t]);
export const get = (t, id) => S[t][id];

/* ───────────── outbox ───────────── */
function queue(t, k, op) {
  const o = S.outbox;
  if (op === 'del') {
    S.outbox = o.filter(x => !(x.t === t && x.k === k && !x.f)); // pending, not-yet-sent writes are moot
  } else if (o.some(x => x.t === t && x.k === k && x.op === 'up' && !x.f)) return; // already queued: it sends the latest row
  S.outbox.push({ t, k, op });
}
export function put(table, row) {
  const k = PK[table];
  row.updated_at = iso(); row.user_id = uidv;
  if (!row.created_at) row.created_at = row.updated_at;
  S[table][row[k]] = row; queue(table, row[k], 'up');
  if (table === 'progress_entries') recompute(row.tracker_id);
  else if (table === 'tracker_fields') recompute(row.tracker_id);
  commit(); return row;
}
function dropLocal(table, id) { delete S[table][id]; S.outbox = S.outbox.filter(o => !(o.t === table && o.k === id && !o.f)); }
export function remove(table, id) {
  const row = S[table][id]; if (!row) return;
  if (table === 'trackers') {
    for (const c of ['progress_entries', 'checklist_items', 'tracker_fields']) for (const r of all(c)) if (r.tracker_id === id) dropLocal(c, r.id);
  } else if (table === 'categories') {
    for (const t of all('trackers')) if (t.category_id === id) put('trackers', { ...t, category_id: null });
  } else if (table === 'checklist_items') {
    for (const r of all('checklist_items')) if (r.parent_id === id) remove('checklist_items', r.id);
  } else if (table === 'tracker_fields') {
    for (const r of all('progress_entries')) if (r.field_id === id) dropLocal('progress_entries', r.id);
  }
  dropLocal(table, id); queue(table, id, 'del');
  if (table === 'progress_entries' || table === 'tracker_fields') recompute(row.tracker_id);
  commit();
}
const commit = () => { persist(); emit(); setStatus({}); scheduleFlush(); };

/* ───────────── derived values ───────────── */
const byTime = (a, b) => ts(a.occurred_at) - ts(b.occurred_at) || ts(a.created_at) - ts(b.created_at) || (a.id < b.id ? -1 : 1);
/** Rebuild prev/new running totals and current values from the entry log (mirrors the DB trigger). */
export function recompute(tid) {
  const t = S.trackers[tid]; if (!t) return;
  const run = {}, fields = Object.values(S.tracker_fields).filter(f => f.tracker_id === tid);
  const es = Object.values(S.progress_entries).filter(e => e.tracker_id === tid && e.entry_kind !== 'check').sort(byTime);
  for (const e of es) {
    const f = e.field_id ? S.tracker_fields[e.field_id] : null, k = e.field_id || '';
    run[k] ??= num((f || t).start_value) ?? 0;
    e.prev_value = r6(run[k]); run[k] = r6(run[k] + Number(e.delta)); e.new_value = run[k];
  }
  if (KINDS[t.kind]?.valued) t.current_value = r6(run[''] ?? num(t.start_value) ?? 0);
  for (const f of fields) f.current_value = r6(run[f.id] ?? num(f.start_value) ?? 0);
}
const recomputeAll = () => Object.keys(S.trackers).forEach(recompute);

/** Per-tracker context {entries (oldest→newest), items, fields}, cached per data version. */
export function ctxOf(id) {
  if (!idx) {
    idx = { e: {}, i: {}, f: {} };
    for (const e of all('progress_entries')) (idx.e[e.tracker_id] ??= []).push(e);
    for (const e of Object.values(idx.e)) e.sort(byTime);
    for (const i of all('checklist_items')) (idx.i[i.tracker_id] ??= []).push(i);
    for (const f of all('tracker_fields')) (idx.f[f.tracker_id] ??= []).push(f);
    for (const f of Object.values(idx.f)) f.sort((a, b) => a.position - b.position);
  }
  return { entries: idx.e[id] || [], items: idx.i[id] || [], fields: idx.f[id] || [] };
}
export const trackersView = () => all('trackers').map(t => { const ctx = ctxOf(t.id), d = describe(t, ctx); return { t, ctx, d, b: bucket(t, ctx, d) }; });
export const settings = () => ({ theme: 'dark', week_start: 1, view: 'grid', ...(S.profiles[uidv]?.settings || {}) });
export const profile = () => S.profiles[uidv] || null;
export function saveProfile(patch, settingsPatch) {
  const p = S.profiles[uidv] || { user_id: uidv, display_name: '', settings: {} };
  return put('profiles', { ...p, ...patch, settings: { ...p.settings, ...(settingsPatch || {}) } });
}

/* ───────────── domain mutations ───────────── */
export function addEntry(tid, { fieldId = null, kind = 'add', delta, note = '', at = Date.now(), sessionSeconds = null, payload = {} }) {
  return put('progress_entries', { id: uid(), tracker_id: tid, field_id: fieldId, entry_kind: kind, delta: r6(delta), prev_value: null, new_value: null, session_seconds: sessionSeconds, note, occurred_at: iso(at), payload });
}
export function updateEntry(id, patch) { const e = S.progress_entries[id]; return e && put('progress_entries', { ...e, ...patch, ...(patch.delta != null ? { delta: r6(patch.delta) } : {}) }); }
export function setTrackerPosition() { /* reserved for manual ordering */ }

export function nextPos(table, filter = () => true) { return Math.max(-1, ...all(table).filter(filter).map(r => r.position ?? 0)) + 1; }

/* ───────────── sync ───────────── */
const isNet = e => !e || /fetch|network|load failed|timeout|offline|jwt|token/i.test(e.message || '') || e.status === 0 || e.status === 401 || e.status >= 500;
function scheduleFlush() { clearTimeout(scheduleFlush.t); scheduleFlush.t = setTimeout(sync, 600); }
export async function flush() {
  if (flushing || !uidv) return;
  if (!navigator.onLine) return setStatus({ state: 'offline' });
  flushing = true; setStatus({ state: 'syncing' });
  try {
    while (S.outbox.length) {
      const head = S.outbox[0];
      if (head.op === 'up') {
        const batch = []; for (const o of S.outbox) { if (o.op !== 'up' || o.t !== head.t || batch.length >= 100) break; batch.push(o); }
        const rows = batch.map(o => S[o.t][o.k]).filter(Boolean);
        batch.forEach(o => o.f = 1);
        let err = null;
        if (rows.length) ({ error: err } = await sb.from(head.t).upsert(rows, { onConflict: PK[head.t] }));
        if (err && isNet(err)) { batch.forEach(o => delete o.f); throw err; }
        if (err && rows.length > 1) { // find the offending row; keep the rest
          for (const r of rows) { const { error } = await sb.from(head.t).upsert(r, { onConflict: PK[head.t] }); if (error) { if (isNet(error)) { batch.forEach(o => delete o.f); throw error; } S.failed++; console.warn('rejected', head.t, error.message); } }
        } else if (err) { S.failed++; console.warn('rejected', head.t, err.message); }
        S.outbox = S.outbox.filter(o => !batch.includes(o));
      } else {
        head.f = 1;
        const { error } = await sb.from(head.t).delete().eq(PK[head.t], head.k);
        if (error && isNet(error)) { delete head.f; throw error; }
        if (error) { S.failed++; console.warn('delete rejected', error.message); }
        S.outbox = S.outbox.filter(o => o !== head);
      }
      persist();
    }
    setStatus({ state: 'ok', error: '', last: Date.now() });
  } catch (e) { setStatus({ state: navigator.onLine ? 'error' : 'offline', error: e.message || String(e) }); }
  finally { flushing = false; }
}
async function fetchAll(table) {
  const out = []; for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select('*').order(PK[table]).range(from, from + 999);
    if (error) throw error; out.push(...data); if (data.length < 1000) break;
  } return out;
}
export async function pull() {
  if (pulling || !uidv || !navigator.onLine || S.outbox.length) return;
  pulling = true; const mine = uidv;
  try {
    const got = {}; for (const t of TABLES) got[t] = await fetchAll(t);
    if (mine !== uidv) return;
    for (const t of TABLES) {
      const pending = new Set(S.outbox.filter(o => o.t === t).map(o => o.k)), next = {};
      for (const r of got[t]) next[r[PK[t]]] = pending.has(r[PK[t]]) && S[t][r[PK[t]]] ? S[t][r[PK[t]]] : r;
      for (const k of pending) if (S[t][k]) next[k] = S[t][k];
      S[t] = next;
    }
    recomputeAll(); persist(); emit('remote'); setStatus({ state: 'ok', error: '', last: Date.now() });
  } catch (e) { setStatus({ state: navigator.onLine ? 'error' : 'offline', error: e.message || String(e) }); }
  finally { pulling = false; }
}
export async function sync() { await flush(); await pull(); }
export function startSync() {
  clearInterval(timer); timer = setInterval(() => document.visibilityState === 'visible' && sync(), 60000);
  sync();
}
addEventListener('online', () => uidv && sync());
addEventListener('offline', () => uidv && setStatus({ state: 'offline' }));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && uidv && sync());

/* ───────────── backup / restore / CSV ───────────── */
export function exportAll() {
  return { app: 'shinpo', version: 1, exported_at: iso(), tables: Object.fromEntries(TABLES.map(t => [t, all(t)])) };
}
export function importAll(json, { replace = false } = {}) {
  if (!json || json.app !== 'shinpo' || !json.tables) throw new Error('This is not a Shinpo backup file.');
  const T = json.tables;
  for (const t of TABLES) if (T[t] != null && !Array.isArray(T[t])) throw new Error('Backup is malformed (' + t + ').');
  if (replace) { all('trackers').forEach(t => remove('trackers', t.id)); all('categories').forEach(c => remove('categories', c.id)); }
  let n = 0;
  for (const t of TABLES) for (const r of T[t] || []) {
    if (t === 'profiles') { if (r.settings) saveProfile({ display_name: r.display_name || '' }, r.settings); continue; }
    if (!r[PK[t]]) continue;
    const row = { ...r }; delete row.user_id; put(t, row); n++;
  }
  recomputeAll(); commit(); return n;
}
const q = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export function entriesCsv() {
  const head = ['date', 'time', 'tracker', 'category', 'measure', 'entry_type', 'amount', 'amount_raw', 'unit', 'previous_raw', 'new_raw', 'session_seconds', 'note'];
  const rows = all('progress_entries').sort(byTime).map(e => {
    const t = S.trackers[e.tracker_id]; if (!t) return null; const f = e.field_id ? S.tracker_fields[e.field_id] : null, c = S.categories[t.category_id];
    const d = new Date(ts(e.occurred_at));
    return [dayKey(d), d.toTimeString().slice(0, 5), t.name, c?.name || '', f?.label || '', e.entry_kind, e.delta, e.delta, f?.unit || t.unit || (t.kind === 'duration' ? 'seconds' : ''), e.prev_value, e.new_value, e.session_seconds, e.note];
  }).filter(Boolean);
  return [head, ...rows].map(r => r.map(q).join(',')).join('\n');
}
export function trackersCsv() {
  const head = ['name', 'kind', 'category', 'status', 'current_raw', 'target_raw', 'unit', 'progress_pct', 'start_date', 'deadline', 'description'];
  const rows = all('trackers').map(t => { const ctx = ctxOf(t.id), d = describe(t, ctx), c = S.categories[t.category_id];
    return [t.name, t.kind, c?.name || '', t.status, t.current_value, t.target_value, t.unit || (t.kind === 'duration' ? 'seconds' : ''), d.p == null ? '' : Math.round(d.p * 1000) / 10, t.start_date, t.deadline, t.description]; });
  return [head, ...rows].map(r => r.map(q).join(',')).join('\n');
}
export async function wipeAll() { all('trackers').forEach(t => remove('trackers', t.id)); all('categories').forEach(c => remove('categories', c.id)); await flush(); }
export const __test = { get S() { return S; }, set S(v) { S = v; }, setUid: v => (uidv = v) };
