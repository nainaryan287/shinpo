// The universal tracking engine. Everything kind-specific lives in this file's registries,
// so a new measurement type = one entry in KINDS (+ UI), never a schema change.
import { fmtDur, fmtNum, parseDuration, parseNumber, r6, todayKey, diffDays, dayKey, fmtDate, fmtShort, ts, plural, clamp } from './util.js';

export const KINDS = {
  duration:  { label: 'Duration',  hint: 'Time to the second — lectures, workouts, sleep', valued: true, icon: 'clock' },
  number:    { label: 'Number',    hint: 'Pages, km, words, money — any unit & precision', valued: true, icon: 'target' },
  percent:   { label: 'Percentage', hint: 'Direct % or computed from two values',           valued: true, icon: 'bolt' },
  counter:   { label: 'Counter',   hint: 'Reps, books, sessions — tap to add',            valued: true, icon: 'dumbbell' },
  checklist: { label: 'Checklist', hint: 'Milestones & nested subtasks with weights',     valued: false, icon: 'flag' },
  date:      { label: 'Date & streak', hint: 'Countdown, daily challenge, time since',    valued: false, icon: 'moon' },
  custom:    { label: 'Custom',    hint: 'Several measures with your own rules',          valued: false, icon: 'flask' },
};
export const FIELD_FORMATS = { number: 'Number', duration: 'Duration', percent: 'Percent', count: 'Count' };
export const num = v => v == null || v === '' ? null : Number(v);
const KIND_FMT = { duration: 'duration', number: 'number', percent: 'percent', counter: 'count', date: 'count' };

/** Measurement spec of a tracker (or of one custom field): how to parse/format its values. */
export function specOf(t, f) {
  if (f) return { fmt: f.format || 'number', unit: f.unit || '', precision: f.precision ?? (f.format === 'number' ? 2 : 0), neg: !!f.config?.allow_negative };
  const fmt = KIND_FMT[t.kind] || 'number';
  return { fmt, unit: t.unit || '', precision: t.precision ?? (fmt === 'number' ? 2 : 0), neg: !!t.config?.allow_negative };
}
export function fmtVal(sp, v, unit = true) {
  if (v == null || Number.isNaN(+v)) return '—';
  if (sp.fmt === 'duration') return fmtDur(v);
  if (sp.fmt === 'percent') return fmtNum(v, sp.precision) + '%';
  return fmtNum(v, sp.precision) + (unit && sp.unit ? ' ' + sp.unit : '');
}
export function fmtPair(sp, cur, target) {
  if (target == null) return fmtVal(sp, cur);
  if (sp.fmt === 'duration') return `${fmtDur(cur)} / ${fmtDur(target)}`;
  if (sp.fmt === 'percent') return `${fmtNum(cur, sp.precision)}% / ${fmtNum(target, sp.precision)}%`;
  return `${fmtNum(cur, sp.precision)} / ${fmtNum(target, sp.precision)}${sp.unit ? ' ' + sp.unit : ''}`;
}
export const fmtDelta = (sp, d) => (d < 0 ? '−' : '+') + fmtVal(sp, Math.abs(d));
export const inputHint = sp => sp.fmt === 'duration' ? '18m 42s · 00:18:42 · 1h 5m · 90 (seconds)' : sp.fmt === 'percent' ? '65 or +5' : `25 or +25${sp.unit ? ' ' + sp.unit : ''}`;

/**
 * Parse a typed amount. Explicit +/− always means "add/remove"; a bare value uses defMode ('add' | 'set').
 * Returns {mode, value} or {error}.
 */
export function parseAmount(sp, str, defMode = 'add') {
  const raw = String(str ?? '').trim();
  if (!raw) return { error: 'Enter an amount.' };
  let value, signed;
  if (sp.fmt === 'duration') {
    value = parseDuration(raw); signed = /^[+\-−]/.test(raw);
    if (value == null) return { error: "Couldn't read that duration. Try 1h 05m 36s, 01:05:36 or 90 (seconds)." };
  } else {
    const n = parseNumber(raw);
    if (!n) return { error: "Couldn't read that number." };
    value = n.value; signed = n.signed;
  }
  const mode = signed ? 'add' : defMode;
  if (mode === 'set' && value < 0 && !sp.neg) return { error: 'Negative values are not allowed here.' };
  if (mode === 'set' && sp.fmt === 'percent' && (value < 0 || value > 100)) return { error: 'Percent must be between 0 and 100.' };
  return { mode, value: sp.fmt === 'duration' ? Math.round(value) : r6(value) };
}
/** Would `next` be a legal stored value? (no negative durations/counts unless allowed) */
export const legal = (sp, next) => (sp.neg || next >= -1e-9) ? null : 'That would go below zero.';

export const valueProgress = (start, cur, target) => {
  start = +start; cur = +cur;
  if (target == null || +target === start) return null;
  return (cur - start) / (+target - start);
};

/* ───────────── checklist tree ───────────── */
export function checklistTree(items) {
  const ids = new Set(items.map(i => i.id)), by = {};
  items.forEach(i => (by[i.parent_id && ids.has(i.parent_id) ? i.parent_id : ''] ??= []).push(i));
  Object.values(by).forEach(a => a.sort((x, y) => x.position - y.position));
  let leafDone = 0, leafTotal = 0;
  const build = i => {
    const kids = (by[i.id] || []).map(build), w = Math.max(+i.weight || 1, 1e-6);
    let p;
    if (kids.length) { const tw = kids.reduce((a, k) => a + k.w, 0); p = kids.reduce((a, k) => a + k.w * k.p, 0) / tw; }
    else { p = i.done ? 1 : 0; leafTotal++; if (i.done) leafDone++; }
    return { item: i, kids, p, w };
  };
  const roots = (by[''] || []).map(build);
  const tw = roots.reduce((a, r) => a + r.w, 0);
  const p = tw ? roots.reduce((a, r) => a + r.w * r.p, 0) / tw : 0;
  return { roots, p, done: roots.filter(r => r.p >= 1 - 1e-9).length, total: roots.length, leafDone, leafTotal };
}

/* ───────────── days / streaks ───────────── */
export const entryDay = e => dayKey(ts(e.occurred_at));
export function streaks(daySet, today = todayKey()) {
  const days = [...daySet].sort();
  let longest = 0, run = 0, prev = null;
  for (const d of days) { run = prev && diffDays(prev, d) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  let cur = 0, k = daySet.has(today) ? today : prevKey(today);
  while (daySet.has(k)) { cur++; k = prevKey(k); }
  return { current: cur, longest, today: daySet.has(today) };
}
const prevKey = k => dayKey(new Date(new Date(k + 'T12:00:00').getTime() - 864e5));
export const activeDays = entries => new Set(entries.map(entryDay));
export const challengeDays = entries => new Set(entries.filter(e => e.entry_kind !== 'check' && e.delta > 0).map(entryDay));

/* ───────────── per-tracker progress & description ───────────── */
export function customProgress(t, fields) {
  const ps = fields.map(f => ({ f, p: valueProgress(f.start_value, f.current_value, f.target_value), w: Math.max(+f.weight || 1, 1e-6) })).filter(x => x.p != null);
  if (!ps.length) return null;
  const rule = t.config?.rule || 'avg';
  if (rule === 'min') return Math.min(...ps.map(x => clamp(x.p, 0, 1)));
  if (rule === 'primary') { const x = ps.find(x => x.f.id === t.config?.primary); if (x) return x.p; }
  const tw = ps.reduce((a, x) => a + x.w, 0);
  return ps.reduce((a, x) => a + x.w * clamp(x.p, 0, 1), 0) / tw;
}
export const RULES = { avg: 'Weighted average of all measures', min: 'Lowest measure (bottleneck)', primary: 'One primary measure decides' };

/** ctx = {entries, items, fields} for this tracker. Returns everything a card needs. */
export function describe(t, ctx, today = todayKey()) {
  const k = t.kind, sp = KINDS[k]?.valued ? specOf(t) : null, cur = num(t.current_value), tg = num(t.target_value);
  const d = { p: null, main: '', sub: '', rem: '', sp, cur, target: tg };
  if (sp) {
    d.p = valueProgress(t.start_value, cur, tg);
    if (k === 'percent' && t.config?.mode !== 'ratio') { d.main = fmtNum(cur, sp.precision) + '%'; d.p = cur / 100; }
    else d.main = fmtPair(sp, cur, tg);
    if (tg != null && d.p != null) {
      const left = tg - cur;
      d.rem = Math.abs(left) < 1e-9 ? 'Target reached' : (left > 0 ? fmtVal(sp, left) + ' left' : fmtVal(sp, -left) + ' over target');
      if (k === 'percent' && t.config?.mode !== 'ratio') d.rem = left > 0 ? fmtNum(left, sp.precision) + '% to go' : 'Complete';
    }
    if (k === 'counter' && t.config?.daily_goal) {
      const n = ctx.entries.filter(e => entryDay(e) === today && e.delta > 0 && (e.entry_kind === 'add' || e.entry_kind === 'session')).reduce((a, e) => a + e.delta, 0);
      d.sub = `Today ${fmtNum(n, sp.precision)} / ${fmtNum(t.config.daily_goal, sp.precision)}`; d.daily = n;
    }
  } else if (k === 'checklist') {
    const c = checklistTree(ctx.items); d.p = c.total ? c.p : null; d.check = c;
    d.main = `${c.done} / ${c.total} milestones`;
    d.rem = c.total - c.done > 0 ? `${c.total - c.done} left` : (c.total ? 'All done' : '');
    const next = c.roots.find(r => r.p < 1); if (next) d.sub = 'Next: ' + next.item.title;
    if (c.leafTotal > c.total) d.sub = `${c.leafDone}/${c.leafTotal} subtasks` + (next ? ' · ' + d.sub : '');
  } else if (k === 'date') {
    const m = t.config?.mode || 'countdown';
    if (m === 'countdown' && t.deadline) {
      const total = Math.max(diffDays(t.start_date, t.deadline), 1), left = diffDays(today, t.deadline);
      d.p = diffDays(t.start_date, today) / total; d.daysLeft = left;
      d.main = left > 1 ? `${left} days left` : left === 1 ? '1 day left' : left === 0 ? 'Today' : `${plural(-left, 'day')} ago`;
      d.sub = 'Until ' + fmtDate(t.deadline); d.rem = left >= 0 ? `${plural(diffDays(t.start_date, today), 'day')} elapsed` : 'Passed';
    } else if (m === 'challenge') {
      const days = challengeDays(ctx.entries), st = streaks(days, today);
      d.p = valueProgress(0, days.size, tg); d.streak = st;
      d.main = tg ? `${days.size} / ${plural(tg, 'day')}` : plural(days.size, 'day');
      d.sub = `Streak ${st.current} · best ${st.longest}`; d.rem = tg && tg > days.size ? `${tg - days.size} to go` : (tg ? 'Challenge complete' : '');
    } else {
      const n = Math.max(diffDays(t.start_date, today), 0);
      d.main = plural(n, 'day'); d.sub = 'Since ' + fmtDate(t.start_date); d.rem = '';
    }
  } else if (k === 'custom') {
    d.p = customProgress(t, ctx.fields);
    d.main = ctx.fields.slice(0, 2).map(f => `${f.label}: ${fmtPair(specOf(t, f), num(f.current_value), num(f.target_value))}`).join(' · ') || 'No measures yet';
    d.sub = plural(ctx.fields.length, 'measure') + ' · ' + (RULES[t.config?.rule || 'avg'].split(' (')[0]);
  }
  return d;
}
const isDone = (t, d) => t.status === 'completed' || (d.p != null && d.p >= 1 - 1e-9);
/** archived | completed | overdue | notstarted | active */
export function bucket(t, ctx, d = describe(t, ctx), today = todayKey()) {
  if (t.status === 'archived') return 'archived';
  if (isDone(t, d)) return 'completed';
  if (t.deadline && today > t.deadline) return 'overdue';
  if (t.kind !== 'date' && d.p != null && d.p <= 0 && ctx.entries.length === 0) return 'notstarted';
  return 'active';
}
export const BUCKETS = { active: ['In progress', '#3ecf8e'], notstarted: ['Not started', '#6b6b6b'], completed: ['Completed', '#5aa9ff'], overdue: ['Overdue', '#ff8a3d'], archived: ['Archived', '#444'] };

/* ───────────── statistics for the detail page ───────────── */
export function valueStats(t, ctx, today = todayKey(), f = null) {
  const sp = specOf(t, f), es = ctx.entries.filter(e => (f ? e.field_id === f.id : !e.field_id) && e.entry_kind !== 'check');
  const logs = es.filter(e => e.entry_kind === 'add' || e.entry_kind === 'session');
  const gain = logs.filter(e => e.delta > 0), total = gain.reduce((a, e) => a + e.delta, 0);
  const days = activeDays(logs.filter(e => e.delta > 0));
  const win = new Set(); for (let i = 0; i < 14; i++) win.add(dayKey(new Date(Date.now() - i * 864e5)));
  const recent = gain.filter(e => win.has(entryDay(e))).reduce((a, e) => a + e.delta, 0) / 14;
  const cur = num(f ? f.current_value : t.current_value), tg = num(f ? f.target_value : t.target_value), st = num(f ? f.start_value : t.start_value);
  const left = tg != null ? tg - cur : null;
  const o = { sp, total, entries: es.length, sessions: gain.length, activeDays: days.size, perActiveDay: days.size ? total / days.size : 0, streak: streaks(days, today), avg: gain.length ? total / gain.length : 0, perDay14: recent };
  if (left > 0 && recent > 0) o.projected = dayKey(Date.now() + Math.ceil(left / recent) * 864e5);
  if (left > 0 && t.deadline) { const dl = diffDays(today, t.deadline); if (dl >= 0) o.needPerDay = left / Math.max(dl, 1); o.daysLeft = dl; }
  o.cur = cur; o.target = tg; o.start = st; o.left = left;
  return o;
}
