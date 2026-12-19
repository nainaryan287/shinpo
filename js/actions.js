// Mutations that span several rows. Views call these; they call the store.
import * as store from './store.js';
import { uid, iso, dayKey, todayKey, noonOf } from './util.js';
import { specOf, legal, num, checklistTree, KINDS } from './engine.js';

/** Log an amount for a tracker (or one custom field). parsed = {mode:'add'|'set', value} from parseAmount. */
export function logValue(t, f, parsed, { note = '', at = Date.now(), source = '' } = {}) {
  const sp = specOf(t, f), cur = num((f || t).current_value) ?? 0;
  const delta = parsed.mode === 'set' ? parsed.value - cur : parsed.value;
  const err = legal(sp, cur + delta);
  if (err) return { error: err };
  if (Math.abs(delta) < 1e-9) return { error: 'That is already the current value.' };
  const kind = parsed.mode === 'set' ? 'set' : (sp.fmt === 'duration' && delta > 0 ? 'session' : 'add');
  const entry = store.addEntry(t.id, { fieldId: f?.id || null, kind, delta, note: note || source, at, sessionSeconds: kind === 'session' ? Math.round(delta) : null, payload: source ? { source } : {} });
  return { entry, delta };
}

export function syncChecklist(tid) {
  const t = store.get('trackers', tid); if (!t || t.kind !== 'checklist') return;
  const c = checklistTree(store.ctxOf(tid).items);
  if (num(t.current_value) !== c.done || num(t.target_value) !== c.total) store.put('trackers', { ...t, current_value: c.done, target_value: c.total });
}
const descendants = (items, id) => { const out = []; const walk = p => items.filter(i => i.parent_id === p).forEach(i => (out.push(i), walk(i.id))); walk(id); return out; };
export function toggleItem(itemId) {
  const it = store.get('checklist_items', itemId); if (!it) return;
  const items = store.ctxOf(it.tracker_id).items, kids = descendants(items, itemId), done = !it.done, now = iso();
  const setDone = (x, v) => store.put('checklist_items', { ...x, done: v, done_at: v ? now : null });
  setDone(it, done); kids.forEach(k => k.done !== done && setDone(k, done));
  // keep ancestors consistent: a parent is done exactly when all its children are
  let p = it.parent_id;
  while (p) {
    const par = store.get('checklist_items', p), sib = store.all('checklist_items').filter(i => i.parent_id === p);
    const all = sib.every(s => s.done); if (par.done !== all) setDone(par, all); p = par.parent_id;
  }
  store.addEntry(it.tracker_id, { kind: 'check', delta: done ? 1 : -1, note: it.title, payload: { item_id: itemId, done } });
  syncChecklist(it.tracker_id);
}
export function addItem(tid, title, parentId = null, extra = {}) {
  const pos = store.nextPos('checklist_items', i => i.tracker_id === tid && (i.parent_id || null) === (parentId || null));
  const row = store.put('checklist_items', { id: uid(), tracker_id: tid, parent_id: parentId, title: title.trim().slice(0, 200), weight: 1, done: false, done_at: null, deadline: null, position: pos, ...extra });
  if (parentId) { const par = store.get('checklist_items', parentId); if (par?.done) store.put('checklist_items', { ...par, done: false, done_at: null }); }
  syncChecklist(tid); return row;
}
export function deleteItem(id) { const it = store.get('checklist_items', id); if (!it) return; store.remove('checklist_items', id); syncChecklist(it.tracker_id); }
export function moveItem(id, dir) {
  const it = store.get('checklist_items', id), sib = store.ctxOf(it.tracker_id).items.filter(i => (i.parent_id || null) === (it.parent_id || null)).sort((a, b) => a.position - b.position);
  const i = sib.findIndex(s => s.id === id), j = i + dir; if (j < 0 || j >= sib.length) return;
  [sib[i], sib[j]] = [sib[j], sib[i]]; sib.forEach((s, n) => s.position !== n && store.put('checklist_items', { ...s, position: n }));
}
export function indentItem(id, dir) {
  const it = store.get('checklist_items', id), items = store.ctxOf(it.tracker_id).items;
  const sib = items.filter(i => (i.parent_id || null) === (it.parent_id || null)).sort((a, b) => a.position - b.position);
  let np;
  if (dir > 0) { const prev = sib[sib.findIndex(s => s.id === id) - 1]; if (!prev) return; np = prev.id; }
  else { if (!it.parent_id) return; np = store.get('checklist_items', it.parent_id).parent_id || null; }
  const pos = store.nextPos('checklist_items', i => i.tracker_id === it.tracker_id && (i.parent_id || null) === (np || null));
  store.put('checklist_items', { ...it, parent_id: np, position: pos }); syncChecklist(it.tracker_id);
}

export function ensureCategory(name, color) {
  name = name.trim(); if (!name) return null;
  const ex = store.all('categories').find(c => c.name.toLowerCase() === name.toLowerCase()); if (ex) return ex;
  return store.put('categories', { id: uid(), name: name.slice(0, 40), color: color || '#3ecf8e', position: store.nextPos('categories') });
}
export const setStatus = (t, status) => store.put('trackers', { ...t, status, completed_at: status === 'completed' ? iso() : null });
export const togglePin = t => store.put('trackers', { ...t, pinned: !t.pinned });
export function duplicateTracker(t) {
  const id = uid(), ctx = store.ctxOf(t.id);
  const copy = store.put('trackers', { ...t, id, name: (t.name + ' (copy)').slice(0, 120), current_value: t.kind === 'checklist' ? 0 : t.start_value, status: 'active', completed_at: null, pinned: false, created_at: undefined, position: store.nextPos('trackers') });
  const map = {};
  ctx.fields.forEach(f => { const nid = uid(); map[f.id] = nid; store.put('tracker_fields', { ...f, id: nid, tracker_id: id, current_value: f.start_value, created_at: undefined }); });
  const imap = {}; ctx.items.forEach(i => imap[i.id] = uid());
  ctx.items.forEach(i => store.put('checklist_items', { ...i, id: imap[i.id], tracker_id: id, parent_id: i.parent_id ? imap[i.parent_id] : null, done: false, done_at: null, created_at: undefined }));
  syncChecklist(id); return copy;
}
export const deleteTracker = id => store.remove('trackers', id);

/* challenge check-ins: one per local day */
export function toggleCheckin(t, key = todayKey()) {
  const ex = store.ctxOf(t.id).entries.filter(e => e.entry_kind === 'add' && dayKey(Date.parse(e.occurred_at)) === key);
  if (ex.length) { ex.forEach(e => store.remove('progress_entries', e.id)); return false; }
  store.addEntry(t.id, { kind: 'add', delta: 1, at: key === todayKey() ? Date.now() : noonOf(key), note: 'Check-in' }); return true;
}

/* timers persisted in localStorage so they survive reloads and tab switches */
const TK = id => 'shinpo:timer:' + id;
export const timerGet = id => { try { return JSON.parse(localStorage.getItem(TK(id)) || 'null'); } catch { return null; } };
export const timerSet = (id, v) => v ? localStorage.setItem(TK(id), JSON.stringify(v)) : localStorage.removeItem(TK(id));
export function timerElapsed(tm, now = Date.now()) { return tm ? Math.max(0, Math.round(((tm.running ? now : tm.pausedAt) - tm.startedAt - tm.paused) / 1000)) : 0; }
