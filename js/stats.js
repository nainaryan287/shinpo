// Time-series helpers shared by the detail page and analytics. All use local-time day keys.
import * as store from './store.js';
import { addDays, parseKey, dayKey, ts, diffDays, todayKey, clamp, weekStartKey } from './util.js';
import { specOf, valueProgress, customProgress, num, checklistTree, KINDS, challengeDays } from './engine.js';

export const keysBetween = (a, b) => { const o = []; for (let k = a; k <= b; k = addDays(k, 1)) o.push(k); return o; };
const endOfDay = k => parseKey(k).getTime() + 864e5 - 1;

/** Value of the tracker (or custom field) at the end of local day k, rebuilt from the entry log. */
export function valueAt(t, ctx, k, f = null) {
  const end = endOfDay(k); let v = num((f || t).start_value) ?? 0;
  for (const e of ctx.entries) if (e.entry_kind !== 'check' && (e.field_id || null) === (f?.id || null) && ts(e.occurred_at) <= end) v += Number(e.delta);
  return v;
}
/** Progress fraction (0..1+) at end of day k, or null if the tracker has no notion of progress. */
export function progressAt(t, ctx, k) {
  if (k < t.start_date) return 0;
  switch (t.kind) {
    case 'duration': case 'number': case 'counter': case 'percent': {
      if (t.kind === 'percent' && t.config?.mode !== 'ratio') return valueAt(t, ctx, k) / 100;
      return valueProgress(t.start_value, valueAt(t, ctx, k), t.target_value); }
    case 'custom': return customProgress(t, ctx.fields.map(f => ({ ...f, current_value: valueAt(t, ctx, k, f) })));
    case 'checklist': { const tot = num(t.target_value) || checklistTree(ctx.items).total; if (!tot) return null; const end = endOfDay(k);
      return clamp(ctx.entries.filter(e => e.entry_kind === 'check' && ts(e.occurred_at) <= end).reduce((a, e) => a + e.delta, 0) / tot, 0, 1); }
    case 'date': { const m = t.config?.mode || 'countdown';
      if (m === 'countdown' && t.deadline) return diffDays(t.start_date, k) / Math.max(diffDays(t.start_date, t.deadline), 1);
      if (m === 'challenge') return valueProgress(0, challengeDays(ctx.entries.filter(e => ts(e.occurred_at) <= endOfDay(k))).size, t.target_value);
      return null; }
  }
  return null;
}
export const entrySpec = e => { const t = store.get('trackers', e.tracker_id); return t ? specOf(t, e.field_id ? store.get('tracker_fields', e.field_id) : null) : null; };
/** Seconds of "time spent" an entry represents (logged sessions/additions on duration measures only). */
export function timeSeconds(e) {
  if (e.entry_kind !== 'session' && e.entry_kind !== 'add') return 0; if (!(e.delta > 0)) return 0;
  return entrySpec(e)?.fmt === 'duration' ? e.delta : 0;
}
export function bucketKey(k, mode, weekStart = 1) { return mode === 'week' ? weekStartKey(k, weekStart) : mode === 'month' ? k.slice(0, 7) + '-01' : k; }
export function bucketLabel(k, mode) {
  const d = parseKey(k);
  return mode === 'month' ? d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
export function bucketsBetween(a, b, mode, weekStart = 1) {
  const out = []; for (let k = bucketKey(a, mode, weekStart); k <= b; k = mode === 'month' ? dayKey(new Date(parseKey(k).getFullYear(), parseKey(k).getMonth() + 1, 1)) : addDays(k, mode === 'week' ? 7 : 1)) out.push(k); return out;
}
export const rangeStart = (days, today = todayKey()) => days === 0 ? null : addDays(today, -(days - 1));
