import * as store from '../store.js';
import * as A from '../actions.js';
import { $, $$, esc, fmtDur, fmtNum, todayKey, dayKey, addDays, diffDays, fmtDate, fmtShort, ago, ts, plural, weekStartKey } from '../util.js';
import { KINDS, BUCKETS, describe, specOf, fmtDelta, fmtVal, parseAmount, inputHint, entryDay, num } from '../engine.js';
import { ic, menu, confirmBox, toast, dialog } from '../ui.js';
import { spark } from '../charts.js';
import { openTrackerForm } from './form.js';
import { logDialog } from './detail.js';

const UI = { q: '', cat: '', sort: 'manual', status: 'active', view: null, kind: '' };
const SORTS = { manual: 'Pinned, then recent', name: 'Name', progress: 'Progress ↓', remaining: 'Least remaining', deadline: 'Deadline', updated: 'Last activity', created: 'Newest' };
const STATUS = { active: 'Active', completed: 'Completed', archived: 'Archived', all: 'All' };

export const pct = p => p == null ? '' : Math.round(Math.min(p, 9.99) * 100) + '%';
export function bar(p, color, cls = '') {
  const w = p == null ? 0 : Math.max(0, Math.min(p, 1)) * 100;
  return `<div class="pb ${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(w)}" style="--c:${color}"><i style="width:${w}%"></i>${p != null && p > 1 ? '<u title="Over target"></u>' : ''}</div>`;
}
const lastTs = (t, ctx) => Math.max(ts(t.updated_at), ...ctx.entries.map(e => ts(e.occurred_at)), 0);

function card({ t, ctx, d, b }, cats, list) {
  const cat = cats[t.category_id], dl = t.deadline ? diffDays(todayKey(), t.deadline) : null;
  const dueTxt = t.deadline && b !== 'completed' && b !== 'archived' ? (dl < 0 ? `<span class="due over">${plural(-dl, 'day')} overdue</span>` : dl <= 7 ? `<span class="due soon">${dl === 0 ? 'Due today' : dl + 'd left'}</span>` : `<span class="due">${fmtShort(t.deadline)}</span>`) : '';
  const quick = quickBtn(t, d);
  return `<article class="tc ${b} ${list ? 'lv' : ''}" style="--c:${t.color}" data-id="${t.id}">
  <a class="tl" href="#/t/${t.id}" aria-label="Open ${esc(t.name)}"></a>
  <div class="th"><span class="ti2">${ic(t.icon || KINDS[t.kind].icon, 17)}</span><div class="tt"><b>${esc(t.name)}</b><small class="muted">${esc(cat?.name || KINDS[t.kind].label)}${b === 'completed' ? ' · Completed' : b === 'archived' ? ' · Archived' : ''}</small></div>
    ${t.pinned ? `<span class="pinned" title="Pinned">${ic('pin', 14)}</span>` : ''}<button class="ghost sm mb" data-a="menu" aria-label="More actions for ${esc(t.name)}">${ic('more', 18)}</button></div>
  <div class="tm"><span class="tmain">${esc(d.main)}</span><span class="tpct">${pct(d.p)}</span></div>
  ${bar(d.p, t.color)}
  <div class="tf"><span class="muted">${esc([d.rem, d.sub].filter(Boolean).join(' · '))}</span>${dueTxt}${quick}</div></article>`;
}
function quickBtn(t, d) {
  if (t.status === 'archived') return '';
  const k = t.kind, c = t.config || {};
  if (k === 'counter') return `<button class="qb" data-a="inc" aria-label="Add ${c.step || 1}">+${fmtNum(c.step || 1, specOf(t).precision)}</button>`;
  if (['duration', 'number', 'percent'].includes(k)) return `<button class="qb" data-a="log">${ic('plus', 14)} Log</button>`;
  if (k === 'date' && c.mode === 'challenge') return `<button class="qb" data-a="checkin">${d.streak?.today ? ic('check', 14) + ' Done' : 'Check in'}</button>`;
  return '';
}
export function recentRows(limit = 8) {
  const cats = store.all('trackers');
  return store.all('progress_entries').sort((a, b) => ts(b.occurred_at) - ts(a.occurred_at)).slice(0, limit * 3).map(e => entryLine(e)).filter(Boolean).slice(0, limit);
}
export function entryLine(e, withDate = true) {
  const t = store.get('trackers', e.tracker_id); if (!t) return null;
  const f = e.field_id ? store.get('tracker_fields', e.field_id) : null, sp = specOf(t, f);
  let what;
  if (e.entry_kind === 'check') what = (e.delta > 0 ? 'Completed ' : 'Reopened ') + esc(e.note || 'item');
  else if (t.kind === 'date' && t.config?.mode === 'challenge') what = e.delta > 0 ? 'Checked in' : 'Removed check-in';
  else what = e.entry_kind === 'set' ? `Set to ${fmtVal(sp, e.new_value)}` : fmtDelta(sp, e.delta);
  return `<li class="ev" style="--c:${t.color}"><i></i><a href="#/t/${t.id}"><b>${esc(t.name)}</b>${f ? ` <span class="muted">· ${esc(f.label)}</span>` : ''}<span class="evw">${what}${e.entry_kind === 'session' ? ' <span class="muted">session</span>' : ''}</span></a>${withDate ? `<time class="muted">${ago(e.occurred_at)}</time>` : ''}</li>`;
}

export function render(root) {
  const set = store.settings(); UI.view ??= set.view || 'grid';
  const cats = Object.fromEntries(store.all('categories').map(c => [c.id, c]));
  const tv = store.trackersView(), today = todayKey();
  const live = tv.filter(x => x.b !== 'archived');
  const n = b => live.filter(x => x.b === b).length;
  const withP = live.filter(x => x.b !== 'completed' && x.d.p != null);
  const overall = [...live.filter(x => x.b === 'completed').map(() => 1), ...withP.map(x => Math.min(Math.max(x.d.p, 0), 1))];
  const avg = overall.length ? overall.reduce((a, b) => a + b, 0) / overall.length : null;
  const soon = live.filter(x => x.t.deadline && x.b !== 'completed' && diffDays(today, x.t.deadline) >= 0 && diffDays(today, x.t.deadline) <= 7);
  const ents = store.all('progress_entries').filter(e => store.get('trackers', e.tracker_id));
  const wk0 = weekStartKey(today, set.week_start);
  const byDay = {}; ents.forEach(e => { const k = entryDay(e); (byDay[k] ??= []).push(e); });
  const secs = es => es.filter(e => (e.entry_kind === 'session' || e.entry_kind === 'add') && e.delta > 0 && specOf(store.get('trackers', e.tracker_id), e.field_id ? store.get('tracker_fields', e.field_id) : null).fmt === 'duration').reduce((a, e) => a + e.delta, 0);
  const wkDays = Array.from({ length: 7 }, (_, i) => addDays(wk0, i)), wkEnts = wkDays.flatMap(k => byDay[k] || []);
  const todayEnts = byDay[today] || [];
  const cards = (arr) => arr.map(x => `<div class="card"><small>${x[0]}</small><b>${x[1]}</b>${x[2] ? `<span class="muted small">${x[2]}</span>` : ''}</div>`).join('');

  // filter + sort
  let list = tv.filter(x => UI.status === 'all' ? true : UI.status === 'archived' ? x.b === 'archived' : UI.status === 'completed' ? x.b === 'completed' : x.b !== 'archived' && x.b !== 'completed');
  if (UI.cat) list = list.filter(x => (x.t.category_id || '_') === UI.cat);
  if (UI.kind) list = list.filter(x => x.t.kind === UI.kind);
  const q = UI.q.trim().toLowerCase();
  if (q) list = list.filter(x => (x.t.name + ' ' + x.t.description + ' ' + (cats[x.t.category_id]?.name || '') + ' ' + (x.t.unit || '') + ' ' + x.ctx.fields.map(f => f.label).join(' ') + ' ' + x.ctx.items.map(i => i.title).join(' ')).toLowerCase().includes(q));
  const cmp = { manual: (a, b) => (b.t.pinned - a.t.pinned) || lastTs(b.t, b.ctx) - lastTs(a.t, a.ctx), name: (a, b) => a.t.name.localeCompare(b.t.name), progress: (a, b) => (b.d.p ?? -1) - (a.d.p ?? -1),
    remaining: (a, b) => (a.d.p == null) - (b.d.p == null) || (1 - a.d.p) - (1 - b.d.p), deadline: (a, b) => (a.t.deadline || '9999').localeCompare(b.t.deadline || '9999'), updated: (a, b) => lastTs(b.t, b.ctx) - lastTs(a.t, a.ctx), created: (a, b) => ts(b.t.created_at) - ts(a.t.created_at) }[UI.sort];
  list.sort(cmp);
  const hasAny = tv.length > 0;

  root.innerHTML = `
  <section class="cards" aria-label="Overview">${cards([['Active', n('active') + n('notstarted') + n('overdue')], ['Overall progress', avg == null ? '—' : Math.round(avg * 100) + '%', 'across all trackers'], ['In progress', n('active')], ['Completed', n('completed')], ['Overdue', n('overdue'), ''], ['Due in 7 days', soon.length]]).replace('<div class="card"><small>Overdue', '<div class="card ' + (n('overdue') ? 'warn' : '') + '"><small>Overdue')}</section>
  <section class="two">
    <div class="panel"><div class="ph"><b>Today &amp; this week</b><span class="muted small">Week of ${fmtShort(wk0)}</span></div>
      <div class="mini"><div><small class="muted">Today</small><b>${todayEnts.length}</b><span class="muted small">${plural(todayEnts.length, 'update')}</span></div><div><small class="muted">Time logged today</small><b>${fmtDur(secs(todayEnts), { secs: false }).replace('<1m', '0m')}</b></div>
      <div><small class="muted">This week</small><b>${wkEnts.length}</b><span class="muted small">${plural(wkEnts.length, 'update')}</span></div><div><small class="muted">Time this week</small><b>${fmtDur(secs(wkEnts), { secs: false }).replace('<1m', '0m')}</b></div></div>
      <div class="wk">${spark(wkDays.map(k => (byDay[k] || []).length), 'var(--g)', 280, 34)}<div class="wkl">${wkDays.map(k => `<span class="${k === today ? 'now' : ''}">${fmtDate(k, { weekday: 'narrow' })}</span>`).join('')}</div></div></div>
    <div class="panel"><div class="ph"><b>Upcoming deadlines</b></div>${soon.length || live.some(x => x.t.deadline && x.b !== 'completed') ? `<ul class="evs">${live.filter(x => x.t.deadline && x.b !== 'completed' && diffDays(today, x.t.deadline) >= 0).sort((a, b) => a.t.deadline.localeCompare(b.t.deadline)).slice(0, 4).map(x => `<li class="ev" style="--c:${x.t.color}"><i></i><a href="#/t/${x.t.id}"><b>${esc(x.t.name)}</b><span class="evw muted">${pct(x.d.p) || x.d.main}</span></a><time class="${diffDays(today, x.t.deadline) <= 3 ? 'warnt' : 'muted'}">${diffDays(today, x.t.deadline) === 0 ? 'today' : diffDays(today, x.t.deadline) + 'd'}</time></li>`).join('')}</ul>` : '<p class="muted small pad">No upcoming deadlines.</p>'}
      ${n('overdue') ? `<div class="ph sub"><b class="warnt">Overdue</b></div><ul class="evs">${live.filter(x => x.b === 'overdue').slice(0, 3).map(x => `<li class="ev" style="--c:var(--o)"><i></i><a href="#/t/${x.t.id}"><b>${esc(x.t.name)}</b></a><time class="warnt">${plural(diffDays(x.t.deadline, today), 'day')}</time></li>`).join('')}</ul>` : ''}</div>
  </section>
  <section class="panel"><div class="ph"><b>Recent activity</b><a href="#/history" class="small">All history →</a></div>${(() => { const r = recentRows(6); return r.length ? `<ul class="evs cols">${r.join('')}</ul>` : '<p class="muted small pad">Updates you log will appear here.</p>'; })()}</section>
  <section class="toolbar" aria-label="Filter trackers">
    <label class="sr"><span class="sr-t">Search</span><div class="search">${ic('search', 16)}<input type="search" id="q" placeholder="Search trackers, units, milestones…" value="${esc(UI.q)}" autocomplete="off"></div></label>
    <select id="fc" aria-label="Category"><option value="">All categories</option>${Object.values(cats).sort((a, b) => a.position - b.position).map(c => `<option value="${c.id}" ${UI.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="_" ${UI.cat === '_' ? 'selected' : ''}>Uncategorised</option></select>
    <select id="fk" aria-label="Measurement type"><option value="">All types</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${UI.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="fs" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${UI.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <div class="seg sm" role="group" aria-label="View"><button data-a="view" data-v="grid" class="${UI.view === 'grid' ? 'on' : ''}" aria-label="Grid view" aria-pressed="${UI.view === 'grid'}">${ic('grid', 16)}</button><button data-a="view" data-v="list" class="${UI.view === 'list' ? 'on' : ''}" aria-label="List view" aria-pressed="${UI.view === 'list'}">${ic('list', 16)}</button></div>
  </section>
  <div class="tabs" role="tablist">${Object.entries(STATUS).map(([k, v]) => `<button role="tab" aria-selected="${UI.status === k}" class="${UI.status === k ? 'on' : ''}" data-a="status" data-v="${k}">${v}<span>${k === 'all' ? tv.length : k === 'archived' ? tv.filter(x => x.b === 'archived').length : k === 'completed' ? n('completed') : live.length - n('completed')}</span></button>`).join('')}</div>
  <section class="tgrid ${UI.view}" id="tg" aria-live="polite">${list.map(x => card(x, cats, UI.view === 'list')).join('') || (hasAny ? `<div class="empty wide">No trackers match these filters.</div>` : `<div class="empty wide big">${ic('target', 34)}<h3>Track anything.</h3><p class="muted">A lecture to the second, a book in pages, a project in milestones, reps, streaks — or your own measures.</p><button class="pri" data-a="new">+ Create your first tracker</button></div>`)}</section>`;

  const find = e => { const c = e.target.closest('.tc'); return c ? store.get('trackers', c.dataset.id) : null; };
  const rerender = () => render(root);
  root.oninput = e => { if (e.target.id === 'q') { UI.q = e.target.value; const pos = e.target.selectionStart; rerender(); const q = $('#q', root); q.focus(); q.setSelectionRange(pos, pos); } };
  root.onchange = e => { const m = { fc: 'cat', fk: 'kind', fs: 'sort' }[e.target.id]; if (m) { UI[m] = e.target.value; rerender(); } };
  root.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, t = find(e);
    if (a === 'new') return openTrackerForm();
    if (a === 'view') { UI.view = b.dataset.v; store.saveProfile({}, { view: UI.view }); return rerender(); }
    if (a === 'status') { UI.status = b.dataset.v; return rerender(); }
    if (!t) return;
    if (a === 'inc') { const r = A.logValue(t, null, { mode: 'add', value: t.config?.step || 1 }, { source: 'Quick add' }); return r.error ? toast(r.error, 'err') : toast(`+${fmtNum(r.delta, specOf(t).precision)} ${t.unit || ''}`.trim()); }
    if (a === 'log') return logDialog(t);
    if (a === 'checkin') return toast(A.toggleCheckin(t) ? 'Checked in for today' : 'Check-in removed');
    if (a === 'menu') cardMenu(b, t);
  };
}
export function cardMenu(anchor, t, afterDelete) {
  const arch = t.status === 'archived', done = t.status === 'completed';
  menu(anchor, [{ label: 'Edit', icon: 'edit', act: 'edit' }, { label: t.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', act: 'pin' }, { label: 'Duplicate', icon: 'copy', act: 'dup' },
    { label: done ? 'Reopen' : 'Mark complete', icon: 'check', act: 'done' }, { label: arch ? 'Unarchive' : 'Archive', icon: 'archive', act: 'arch' }, { sep: 1 }, { label: 'Delete…', icon: 'trash', act: 'del', danger: true }], async a => {
    if (a === 'edit') openTrackerForm({ tracker: t });
    else if (a === 'pin') A.togglePin(t);
    else if (a === 'dup') { const c = A.duplicateTracker(t); toast('Duplicated — progress reset'); }
    else if (a === 'done') { A.setStatus(t, done ? 'active' : 'completed'); toast(done ? 'Reopened' : 'Marked complete'); }
    else if (a === 'arch') { A.setStatus(t, arch ? 'active' : 'archived'); toast(arch ? 'Restored' : 'Archived'); }
    else if (a === 'del' && await confirmBox({ title: `Delete “${t.name}”?`, text: 'This permanently deletes the tracker, its checklist items and its whole activity history. This can’t be undone. Consider archiving instead.', ok: 'Delete', danger: true })) { A.deleteTracker(t.id); toast('Tracker deleted'); afterDelete?.(); }
  });
}
