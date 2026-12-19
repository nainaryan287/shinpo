import * as store from '../store.js';
import * as A from '../actions.js';
import { $, $$, esc, fmtDur, fmtClock, fmtNum, fmtDate, fmtShort, fmtDateTime, fmtTime, todayKey, dayKey, addDays, diffDays, ts, plural, toLocalInput, fromLocalInput, parseKey, parseNumber, weekStartKey } from '../util.js';
import { KINDS, BUCKETS, describe, bucket, specOf, fmtVal, fmtPair, fmtDelta, parseAmount, inputHint, valueStats, entryDay, num, checklistTree, streaks, challengeDays, legal, RULES } from '../engine.js';
import { ic, menu, confirmBox, toast, dialog } from '../ui.js';
import { lines, bars } from '../charts.js';
import { keysBetween, valueAt, progressAt } from '../stats.js';
import { openTrackerForm } from './form.js';
import { bar, pct, cardMenu } from './dashboard.js';

const UI = { focus: null, hist: 25, open: {} };
let CL = null;

/* ───────────── shared log forms ───────────── */
function defMode(t, f) { const sp = specOf(t, f); if (f) return sp.fmt === 'percent' ? 'set' : 'add'; if (t.kind === 'percent' && t.config?.mode !== 'ratio') return 'set'; if (t.kind === 'number' && t.config?.input_mode === 'set') return 'set'; return 'add'; }
function logForm(t, f, { compact = false, id = f?.id || '' } = {}) {
  const sp = specOf(t, f), dm = defMode(t, f), n = 'm' + id;
  return `<form class="lf" data-lf="${id}" novalidate>
    <div class="lfr"><input name="amt" class="amt" inputmode="${sp.fmt === 'duration' ? 'text' : 'decimal'}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(inputHint(sp))}" aria-label="Amount${f ? ' for ' + esc(f.label) : ''}">
      <div class="seg sm"><label><input type="radio" name="${n}" value="add" ${dm === 'add' ? 'checked' : ''}><span>Add</span></label><label><input type="radio" name="${n}" value="set" ${dm === 'set' ? 'checked' : ''}><span>Set to</span></label></div>
      <button class="pri" type="submit">${sp.fmt === 'duration' ? 'Log session' : 'Save'}</button></div>
    ${compact ? '' : `<div class="lfr sub"><input name="note" maxlength="500" placeholder="Note (optional)" aria-label="Note"><label class="when"><span class="muted small">When</span><input type="datetime-local" name="when" value="${toLocalInput(Date.now())}" aria-label="Date and time"></label></div>`}
    <p class="err" role="alert"></p></form>`;
}
function submitLog(form, t) {
  const fid = form.dataset.lf || null, f = fid ? store.get('tracker_fields', fid) : null, sp = specOf(t, f);
  const mode = form.querySelector('input[type=radio]:checked')?.value || 'add', p = parseAmount(sp, form.elements.amt.value, mode), er = $('.err', form);
  if (p.error) { er.textContent = p.error; form.elements.amt.focus(); return false; }
  const at = form.elements.when ? (fromLocalInput(form.elements.when.value) ?? Date.now()) : Date.now();
  if (at > Date.now() + 60000) { er.textContent = 'That time is in the future.'; return false; }
  const r = A.logValue(t, f, p, { note: form.elements.note?.value.trim() || '', at });
  if (r.error) { er.textContent = r.error; return false; }
  er.textContent = ''; toast(`${r.delta < 0 ? 'Removed' : 'Added'} ${fmtVal(sp, Math.abs(r.delta))}`); return true;
}
export function logDialog(t) {
  const d = dialog(`<div class="dh"><h2>Log progress</h2><button class="ghost sm" data-close aria-label="Close">${ic('x')}</button></div><div class="dbody"><p class="muted small">${esc(t.name)} · now ${esc(describe(t, store.ctxOf(t.id)).main)}</p>${logForm(t, null)}</div>`, { cls: 'small' });
  d.addEventListener('submit', e => { e.preventDefault(); if (submitLog(e.target, store.get('trackers', t.id))) d.close(); });
  setTimeout(() => $('.amt', d).focus(), 50);
}
export function editEntryDialog(e) {
  const t = store.get('trackers', e.tracker_id); if (!t) return;
  const f = e.field_id ? store.get('tracker_fields', e.field_id) : null, sp = specOf(t, f), chk = e.entry_kind === 'check';
  const d = dialog(`<form id="ef" novalidate><div class="dh"><h2>Edit entry</h2><button type="button" class="ghost sm" data-close aria-label="Close">${ic('x')}</button></div><div class="dbody">
    <p class="muted small">${esc(t.name)}${f ? ' · ' + esc(f.label) : ''} · was ${esc(fmtVal(sp, e.prev_value))} → ${esc(fmtVal(sp, e.new_value))}</p>
    ${chk ? '' : `<div class="fld"><label>Amount ${e.delta < 0 ? 'removed' : 'added'} <span class="muted">(use − to remove)</span></label><input name="amt" value="${esc(sp.fmt === 'duration' ? (e.delta < 0 ? '-' : '') + fmtDur(Math.abs(e.delta)) : fmtNum(e.delta, 6).replace(/\.?0+$/, ''))}" autocomplete="off"></div>`}
    <div class="fld"><label>Date &amp; time</label><input type="datetime-local" name="when" value="${toLocalInput(ts(e.occurred_at))}"></div>
    <div class="fld"><label>Note</label><textarea name="note" rows="2" maxlength="500">${esc(e.note || '')}</textarea></div>
    <p class="err" id="eerr" role="alert"></p></div>
    <div class="dfoot"><button type="button" class="danger ghost" id="edel">${ic('trash', 15)} Delete</button><span class="grow"></span><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Save</button></div></form>`, { cls: 'small' });
  const f2 = $('#ef', d);
  f2.onsubmit = ev => {
    ev.preventDefault(); const patch = { note: f2.elements.note.value.trim() }, at = fromLocalInput(f2.elements.when.value);
    if (at == null) return $('#eerr', d).textContent = 'Enter a valid date and time.';
    patch.occurred_at = new Date(at).toISOString();
    if (!chk) {
      const p = parseAmount(sp, f2.elements.amt.value, 'add'); if (p.error) return $('#eerr', d).textContent = p.error;
      if (Math.abs(p.value) < 1e-9) return $('#eerr', d).textContent = 'Amount can’t be zero — delete the entry instead.';
      const others = (store.ctxOf(t.id).entries).filter(x => x.id !== e.id && (x.field_id || null) === (e.field_id || null) && x.entry_kind !== 'check');
      const sum = others.reduce((a, x) => a + x.delta, 0) + p.value + (num((f || t).start_value) ?? 0);
      const bad = legal(sp, sum); if (bad) return $('#eerr', d).textContent = 'This edit would make the total go below zero.';
      patch.delta = p.value; if (e.entry_kind === 'session' || sp.fmt === 'duration') { patch.session_seconds = p.value > 0 && e.entry_kind === 'session' ? p.value : null; }
    }
    store.updateEntry(e.id, patch); if (chk) A.syncChecklist(t.id); d.close(); toast('Entry updated');
  };
  $('#edel', d).onclick = async () => { if (await confirmBox({ title: 'Delete this entry?', text: 'Totals will be recalculated without it.', ok: 'Delete', danger: true })) { store.remove('progress_entries', e.id); if (chk) A.syncChecklist(t.id); d.close(); toast('Entry deleted'); } };
}

/* ───────────── history list ───────────── */
export function historyList(entries, { showTracker = false, limit = 25, empty = 'No activity yet.' } = {}) {
  if (!entries.length) return `<p class="muted small pad">${empty}</p>`;
  const rows = entries.slice(0, limit); let day = '';
  return `<ul class="hist">${rows.map(e => {
    const t = store.get('trackers', e.tracker_id), f = e.field_id ? store.get('tracker_fields', e.field_id) : null; if (!t) return '';
    const sp = specOf(t, f), k = entryDay(e), head = k !== day ? `<li class="dayh">${fmtDate(k, { weekday: 'long', day: 'numeric', month: 'short' })}${k === todayKey() ? ' · Today' : ''}</li>` : ''; day = k;
    const chk = e.entry_kind === 'check', chal = t.kind === 'date' && t.config?.mode === 'challenge';
    const amt = chk ? (e.delta > 0 ? 'Completed' : 'Reopened') : chal ? 'Check-in' : fmtDelta(sp, e.delta);
    const tot = chk || chal ? esc(e.note && !chal ? e.note : '') : `${e.entry_kind === 'set' ? 'set · ' : ''}total ${esc(fmtVal(sp, e.new_value))}`;
    return head + `<li class="hr" style="--c:${t.color}" data-id="${e.id}"><i></i><div class="hm2"><b class="${e.delta < 0 ? 'neg' : 'pos'}">${amt}</b>${e.entry_kind === 'session' ? '<span class="tag">session</span>' : ''}<span class="muted"> ${showTracker ? `· <a href="#/t/${t.id}">${esc(t.name)}</a>${f ? ' · ' + esc(f.label) : ''}` : f ? '· ' + esc(f.label) : ''}</span>
      <div class="muted small">${fmtTime(ts(e.occurred_at))} · ${tot}${e.note && !chk && !chal ? ' · “' + esc(e.note) + '”' : ''}</div></div>
      <button class="ghost sm" data-a="eedit" data-eid="${e.id}" aria-label="Edit entry">${ic('edit', 15)}</button><button class="ghost sm" data-a="edel" data-eid="${e.id}" aria-label="Delete entry">${ic('trash', 15)}</button></li>`;
  }).join('')}</ul>${entries.length > limit ? `<button class="ghost wide" data-a="more">Show ${Math.min(50, entries.length - limit)} more of ${entries.length - limit}</button>` : ''}`;
}
export async function histAction(a, eid) {
  const e = store.get('progress_entries', eid); if (!e) return;
  if (a === 'eedit') editEntryDialog(e);
  if (a === 'edel' && await confirmBox({ title: 'Delete this entry?', text: 'Totals will be recalculated without it.', ok: 'Delete', danger: true })) { store.remove('progress_entries', eid); if (e.entry_kind === 'check') A.syncChecklist(e.tracker_id); toast('Entry deleted'); }
}

/* ───────────── pieces ───────────── */
const stat = (l, v, s = '') => `<div class="stat"><small class="muted">${l}</small><b>${v}</b>${s ? `<span class="muted small">${s}</span>` : ''}</div>`;
function valueStatsHTML(t, ctx, f = null) {
  const s = valueStats(t, ctx, todayKey(), f), sp = s.sp, dur = sp.fmt === 'duration';
  const out = [stat('Completed', fmtVal(sp, s.cur)), s.target != null ? stat('Target', fmtVal(sp, s.target)) : '', s.left != null ? stat(s.left >= 0 ? 'Remaining' : 'Over target', fmtVal(sp, Math.abs(s.left))) : ''];
  if (!f) out.push(stat('Started', fmtDate(t.start_date), diffDays(t.start_date, todayKey()) >= 0 ? plural(diffDays(t.start_date, todayKey()), 'day') + ' ago' : 'upcoming'), stat('Deadline', t.deadline ? fmtDate(t.deadline) : '—', t.deadline ? (diffDays(todayKey(), t.deadline) >= 0 ? plural(diffDays(todayKey(), t.deadline), 'day') + ' left' : 'passed') : ''));
  out.push(stat(dur ? 'Sessions' : 'Updates', s.sessions), stat(dur ? 'Avg. session' : 'Avg. update', s.sessions ? fmtVal(sp, Math.round(s.avg * 100) / 100) : '—'), stat('Active days', s.activeDays, s.streak.current ? `${s.streak.current}-day streak` : ''));
  if (s.activeDays) out.push(stat('Per active day', fmtVal(sp, Math.round(s.perActiveDay * 100) / 100)));
  if (s.needPerDay) out.push(stat('Needed per day', fmtVal(sp, Math.ceil(s.needPerDay * 100) / 100), `to finish by ${fmtShort(t.deadline)}`));
  if (s.projected) out.push(stat('Projected finish', fmtShort(s.projected), 'at your 14-day pace'));
  return out.join('');
}
function timerPanel(t) {
  const tm = A.timerGet(t.id);
  return `<div class="panel timer" id="tmr"><div class="ph"><b>Timer</b><div class="seg sm"><label><input type="radio" name="tmode" value="stopwatch" ${(tm?.mode || 'stopwatch') === 'stopwatch' ? 'checked' : ''} ${tm ? 'disabled' : ''}><span>Stopwatch</span></label><label><input type="radio" name="tmode" value="countdown" ${tm?.mode === 'countdown' ? 'checked' : ''} ${tm ? 'disabled' : ''}><span>Countdown</span></label></div></div>
    <div class="tdisp" id="tdisp" aria-live="off">00:00:00</div>
    <div class="lfr" id="tlimit" ${(tm?.mode || 'stopwatch') === 'countdown' ? '' : 'hidden'}><label class="muted small">Minutes</label><input id="tmin" inputmode="numeric" value="${tm?.limit ? tm.limit / 60 : 25}" ${tm ? 'disabled' : ''} aria-label="Countdown minutes" style="width:80px"></div>
    <div class="lfr tbtn">${!tm ? `<button class="pri" data-a="tstart">${ic('play', 15)} Start</button>` : `${tm.running ? `<button data-a="tpause">${ic('pause', 15)} Pause</button>` : `<button class="pri" data-a="tresume">${ic('play', 15)} Resume</button>`}<button class="pri" data-a="tsave">${ic('check', 15)} Save session</button><button class="ghost" data-a="tdiscard">Discard</button>`}</div>
    <p class="muted small">Saves the elapsed time as a session. Keeps running if you leave this page.</p></div>`;
}
function checklistHTML(t, ctx) {
  const c = ctx.items.length ? checklistTree(ctx.items) : { roots: [] };
  const row = (n, depth) => { const i = n.item, kids = n.kids, dl = i.deadline ? diffDays(todayKey(), i.deadline) : null, open = true;
    return `<li class="ci ${n.p >= 1 - 1e-9 ? 'done' : ''}" data-id="${i.id}" style="--dp:${depth}"><div class="cir"><button class="cbx" data-a="tog" role="checkbox" aria-checked="${n.p >= 1 - 1e-9}" aria-label="${esc(i.title)}">${ic('check', 14)}</button>
      <span class="cti">${esc(i.title)}</span>${kids.length ? `<span class="muted small">${kids.filter(k => k.p >= 1 - 1e-9).length}/${kids.length}</span>` : ''}${+i.weight !== 1 ? `<span class="tag" title="Weight">×${fmtNum(+i.weight, 2).replace(/\.?0+$/, '')}</span>` : ''}${i.deadline ? `<span class="due ${dl < 0 && n.p < 1 ? 'over' : dl <= 3 && n.p < 1 ? 'soon' : ''}">${fmtShort(i.deadline)}</span>` : ''}
      <button class="ghost sm" data-a="imenu" aria-label="Actions for ${esc(i.title)}">${ic('more', 16)}</button></div>${kids.length ? `<ul>${kids.map(k => row(k, depth + 1)).join('')}</ul>` : ''}</li>`; };
  return `<div class="panel"><div class="ph"><b>Milestones</b><span class="muted small">${c.done || 0}/${c.total || 0} done${c.leafTotal > c.total ? ` · ${c.leafDone}/${c.leafTotal} subtasks` : ''}</span></div>
    <ul class="cl">${c.roots.map(r => row(r, 0)).join('') || '<li class="muted small pad">No milestones yet — add the first one below.</li>'}</ul>
    <form class="lfr" data-f="additem"><input id="newitem" name="title" maxlength="200" placeholder="Add a milestone…" autocomplete="off" aria-label="New milestone"><button class="pri" type="submit">${ic('plus', 15)} Add</button></form></div>`;
}
function itemDialog(id) {
  const i = store.get('checklist_items', id); if (!i) return;
  const d = dialog(`<form id="if" novalidate><div class="dh"><h2>Milestone</h2><button type="button" class="ghost sm" data-close aria-label="Close">${ic('x')}</button></div><div class="dbody">
    <div class="fld"><label>Title</label><input name="title" maxlength="200" value="${esc(i.title)}"></div>
    <div class="grid2"><div class="fld"><label>Weight</label><input name="w" inputmode="decimal" value="${+i.weight}"><small class="muted">Bigger = counts more toward overall progress.</small></div><div class="fld"><label>Deadline</label><input type="date" name="dl" value="${i.deadline || ''}"></div></div><p class="err" id="ierr" role="alert"></p></div>
    <div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Save</button></div></form>`, { cls: 'small' });
  $('#if', d).onsubmit = e => { e.preventDefault(); const f = e.target.elements, w = parseNumber(f.w.value);
    if (!f.title.value.trim()) return $('#ierr', d).textContent = 'Title is required.'; if (!w || w.value <= 0) return $('#ierr', d).textContent = 'Weight must be a number above 0.';
    store.put('checklist_items', { ...i, title: f.title.value.trim(), weight: w.value, deadline: f.dl.value || null }); d.close(); };
}
function calendar(t, ctx, wkStart) {
  const today = todayKey(), done = challengeDays(ctx.entries), first = weekStartKey(addDays(today, -35), wkStart);
  const cells = keysBetween(first, addDays(weekStartKey(today, wkStart), 6));
  const head = Array.from({ length: 7 }, (_, i) => `<span>${fmtDate(addDays(weekStartKey(today, wkStart), i), { weekday: 'narrow' })}</span>`).join('');
  return `<div class="cal" role="grid" aria-label="Check-in calendar"><div class="calh">${head}</div><div class="calg">${cells.map(k => `<button data-a="day" data-day="${k}" class="${done.has(k) ? 'on' : ''} ${k === today ? 'today' : ''}" ${k > today || k < t.start_date ? 'disabled' : ''} aria-pressed="${done.has(k)}" aria-label="${fmtDate(k)}${done.has(k) ? ', done' : ''}">${parseKey(k).getDate()}</button>`).join('')}</div></div>`;
}
const elapsedYMD = (a, b) => { const x = parseKey(a), y = parseKey(b); let yy = y.getFullYear() - x.getFullYear(), mm = y.getMonth() - x.getMonth(), dd = y.getDate() - x.getDate(); if (dd < 0) { mm--; dd += new Date(y.getFullYear(), y.getMonth(), 0).getDate(); } if (mm < 0) { yy--; mm += 12; } return [yy && plural(yy, 'year'), mm && plural(mm, 'month'), plural(dd, 'day')].filter(Boolean).join(', '); };

function chartData(t, ctx) {
  const today = todayKey(), firstE = ctx.entries[0] ? entryDay(ctx.entries[0]) : t.start_date;
  let from = [t.start_date, firstE].sort()[0]; if (from > today) from = today; if (diffDays(from, today) > 119) from = addDays(today, -119);
  const keys = keysBetween(from, today), sp = KINDS[t.kind].valued ? specOf(t) : null;
  const useVal = sp && !(t.kind === 'percent' && t.config?.mode !== 'ratio' ? false : false);
  const vals = sp ? keys.map(k => valueAt(t, ctx, k)) : keys.map(k => { const p = progressAt(t, ctx, k); return p == null ? null : Math.min(p, 1) * 100; });
  return { keys, vals, sp };
}

/* ───────────── main render ───────────── */
export function render(root, id) {
  CL?.(); CL = null;
  const t = store.get('trackers', id);
  if (!t) { root.innerHTML = `<div class="empty wide big"><h3>Tracker not found</h3><p class="muted">It may have been deleted on another device.</p><a href="#/"><button class="pri">Back to dashboard</button></a></div>`; root.onclick = null; return; }
  const ctx = store.ctxOf(id), d = describe(t, ctx), b = bucket(t, ctx, d), set = store.settings(), cat = store.get('categories', t.category_id), k = t.kind;
  const sp = KINDS[k].valued ? specOf(t) : null, [bl, bc] = BUCKETS[b], hist = ctx.entries.slice().reverse();
  const dl = t.deadline ? diffDays(todayKey(), t.deadline) : null;
  let updatePanel = '', extra = '';
  if (t.status === 'archived') updatePanel = `<div class="panel muted small">This tracker is archived. <button class="ghost" data-a="unarch">Restore</button></div>`;
  else if (sp) {
    updatePanel = `<div class="panel"><div class="ph"><b>${k === 'duration' ? 'Log a session' : k === 'counter' ? 'Count' : 'Update progress'}</b>${k === 'duration' ? '<span class="muted small">added to the completed time</span>' : ''}</div>
      ${k === 'counter' ? `<div class="cnt"><button class="big" data-a="cdec" aria-label="Subtract ${t.config?.step || 1}">${ic('minus', 22)}</button><b class="cn">${fmtNum(d.cur, sp.precision)}</b><button class="big pri" data-a="cinc" aria-label="Add ${t.config?.step || 1}">${ic('plus', 22)}</button></div><p class="muted small ctr">Step ${fmtNum(t.config?.step || 1, sp.precision)}${t.unit ? ' ' + esc(t.unit) : ''}</p>` : ''}
      ${k === 'percent' && t.config?.mode !== 'ratio' ? `<input type="range" id="prange" min="0" max="100" step="1" value="${Math.round(d.cur)}" aria-label="Percentage"><div class="rngv muted small"><span>0%</span><b id="pval">${Math.round(d.cur)}%</b><span>100%</span></div>` : ''}
      ${logForm(t, null)}</div>${k === 'duration' ? timerPanel(t) : ''}`;
  } else if (k === 'checklist') updatePanel = '';
  if (k === 'checklist') extra = checklistHTML(t, ctx);
  if (k === 'date') {
    const m = t.config?.mode || 'countdown';
    extra = m === 'challenge' ? `<div class="panel"><div class="ph"><b>Daily check-ins</b><button class="${d.streak?.today ? '' : 'pri'}" data-a="checkin" ${t.status === 'archived' ? 'disabled' : ''}>${d.streak?.today ? ic('check', 14) + ' Done today — undo' : 'Check in today'}</button></div>${calendar(t, ctx, set.week_start)}<p class="muted small">Tap any past day to add or remove a check-in. Current streak <b>${d.streak.current}</b> · best <b>${d.streak.longest}</b>.</p></div>`
      : m === 'since' ? `<div class="panel"><div class="ph"><b>Time elapsed</b></div><p class="bigtxt">${esc(elapsedYMD(t.start_date, todayKey()))}</p><p class="muted small">Since ${fmtDate(t.start_date)}. Change the start date with Edit.</p></div>`
      : `<div class="panel"><div class="ph"><b>Countdown</b></div><p class="bigtxt">${esc(d.main)}</p><p class="muted small">${fmtDate(t.start_date)} → ${fmtDate(t.deadline)} · ${Math.max(diffDays(t.start_date, t.deadline), 0)} days in total</p></div>`;
  }
  if (k === 'custom') {
    extra = `<div class="panel"><div class="ph"><b>Measures</b><span class="muted small">${esc(RULES[t.config?.rule || 'avg'])}</span></div>${ctx.fields.map(f => { const fs = specOf(t, f), p = f.target_value == null ? null : (num(f.current_value) - num(f.start_value)) / (num(f.target_value) - num(f.start_value));
      return `<div class="fl" style="--c:${t.color}"><div class="flh"><b>${esc(f.label)}</b><span>${esc(fmtPair(fs, num(f.current_value), num(f.target_value)))}</span><span class="tpct">${pct(p)}</span></div>${bar(p, t.color, 'sm')}
      <details ${UI.open[f.id] ? 'open' : ''} data-fid="${f.id}"><summary class="muted small">Update · ${p != null && p < 1 ? esc(fmtVal(fs, num(f.target_value) - num(f.current_value))) + ' left' : 'details'}</summary>${logForm(t, f, { compact: true })}</details></div>`; }).join('') || '<p class="muted small pad">No measures. Use Edit to add some.</p>'}</div>`;
  }
  const ch = chartData(t, ctx);

  root.innerHTML = `
  <div class="crumb"><a href="#/" class="back">${ic('back', 16)} Trackers</a></div>
  <section class="panel hero" style="--c:${t.color}">
    <div class="hh"><span class="ti2 lg">${ic(t.icon || KINDS[k].icon, 22)}</span><div class="tt"><h1>${esc(t.name)}</h1>${t.description ? `<p class="muted">${esc(t.description)}</p>` : ''}
      <div class="chips"><span class="chip" style="color:${bc};border-color:${bc}55">${bl}</span><span class="chip">${KINDS[k].label}</span>${cat ? `<span class="chip">${esc(cat.name)}</span>` : ''}${t.pinned ? `<span class="chip">${ic('pin', 11)} Pinned</span>` : ''}</div></div>
      <div class="hact"><button data-a="edit">${ic('edit', 15)} Edit</button><button class="ghost" data-a="menu" aria-label="More actions">${ic('more', 18)}</button></div></div>
    <div class="big-row"><div><div class="bigtxt">${esc(d.main)}</div><div class="muted">${esc([d.rem, d.sub].filter(Boolean).join(' · '))}</div></div><div class="bigpct">${pct(d.p) || '—'}</div></div>
    ${bar(d.p, t.color, 'lg')}
    ${d.p > 1 ? `<p class="muted small">Over target — progress above 100% is kept, not capped.</p>` : ''}
    ${t.deadline && b !== 'completed' ? `<p class="small ${dl < 0 ? 'warnt' : 'muted'}">${dl < 0 ? `Deadline passed ${plural(-dl, 'day')} ago` : dl === 0 ? 'Due today' : `${plural(dl, 'day')} until ${fmtDate(t.deadline)}`}</p>` : ''}
    ${b === 'completed' && t.status !== 'completed' ? `<p class="small" style="color:var(--blue)">Target reached. <button class="ghost sm" data-a="done">Mark as completed</button></p>` : ''}
  </section>
  ${sp ? `<section class="stats">${valueStatsHTML(t, ctx)}</section>` : k === 'checklist' ? `<section class="stats">${stat('Milestones', `${d.check.done} / ${d.check.total}`)}${stat('Subtasks', `${d.check.leafDone} / ${d.check.leafTotal}`)}${stat('Weighted progress', pct(d.p) || '—')}${stat('Started', fmtDate(t.start_date))}${stat('Deadline', t.deadline ? fmtDate(t.deadline) : '—')}</section>` : k === 'custom' ? `<section class="stats">${stat('Overall', pct(d.p) || '—')}${stat('Measures', ctx.fields.length)}${stat('Started', fmtDate(t.start_date))}${stat('Deadline', t.deadline ? fmtDate(t.deadline) : '—')}${stat('Updates', ctx.entries.length)}</section>` : ''}
  <div class="${updatePanel && extra ? 'two' : ''}">${updatePanel}${extra}</div>
  <section class="panel"><div class="ph"><b>${sp ? 'Progress over time' : 'Progress over time (%)'}</b><span class="muted small">${ch.keys.length} days</span></div><div id="ch" class="chart"></div></section>
  <section class="panel"><div class="ph"><b>${k === 'duration' ? 'Sessions & history' : 'History'}</b><span class="muted small">${hist.length} entries</span></div><div id="hl">${historyList(hist, { limit: UI.hist, empty: k === 'checklist' ? 'Tick a milestone to start the log.' : 'Nothing logged yet.' })}</div></section>`;

  const fresh = () => store.get('trackers', id);
  const draw = () => { const el = $('#ch', root); if (!el) return; const dispF = ch.sp ? (v => fmtVal(ch.sp, v)) : (v => fmtNum(v, 1) + '%');
    lines(el, { labels: ch.keys.map(x => fmtShort(x)), series: [{ name: ch.sp ? 'Total' : 'Progress', color: t.color, values: ch.vals }], kind: ch.sp ? (ch.sp.fmt === 'duration' ? 'sec' : ch.sp.fmt === 'percent' ? 'pct' : 'num') : 'pct', fmt: dispF, yMax: ch.sp?.fmt === 'percent' || !ch.sp ? 100 : undefined }); };
  draw(); const rs = () => draw(); addEventListener('resize', rs);

  // timer ticking
  let iv = 0;
  const tick = () => { const tm = A.timerGet(id), el = $('#tdisp', root); if (!el) return; let s = A.timerElapsed(tm);
    if (tm?.mode === 'countdown') { const left = Math.max(tm.limit - s, 0); el.textContent = fmtClock(left); if (left === 0 && tm.running) { A.timerSet(id, { ...tm, running: false, pausedAt: tm.startedAt + tm.paused + tm.limit * 1000 }); toast('Time’s up — save your session', 'ok'); navigator.vibrate?.(200); render(root, id); } }
    else el.textContent = fmtClock(s); el.classList.toggle('run', !!tm?.running); };
  if ($('#tdisp', root)) { tick(); iv = setInterval(tick, 250); }
  if (UI.focus) { $(UI.focus, root)?.focus(); UI.focus = null; }

  root.onsubmit = e => {
    e.preventDefault(); const f = e.target, T = fresh();
    if (f.dataset.lf !== undefined) { const fid = f.dataset.lf; if (submitLog(f, T)) { f.reset(); if (fid) UI.open[fid] = true; UI.focus = fid ? null : '.amt'; } }
    else if (f.dataset.f === 'additem') { const v = f.elements.title.value.trim(); if (!v) return; A.addItem(id, v); UI.focus = '#newitem'; }
  };
  root.onchange = e => {
    if (e.target.name === 'tmode') $('#tlimit', root).hidden = e.target.value !== 'countdown';
    if (e.target.id === 'prange') { const r = A.logValue(fresh(), null, { mode: 'set', value: +e.target.value }, { source: 'Slider' }); if (r.error && r.error !== 'That is already the current value.') toast(r.error, 'err'); }
  };
  root.oninput = e => {
    if (e.target.id === 'prange') $('#pval', root).textContent = e.target.value + '%';
  };
  root.onclick = async e => {
    const sm = e.target.closest('summary'); if (sm) { const dt = sm.parentElement; setTimeout(() => { UI.open[dt.dataset.fid] = dt.open; }); return; }
    const bt = e.target.closest('[data-a]'); if (!bt) return; const a = bt.dataset.a, T = fresh(); if (!T) return;
    if (a === 'edit') return openTrackerForm({ tracker: T });
    if (a === 'menu') return cardMenu(bt, T, () => location.hash = '#/');
    if (a === 'done') { A.setStatus(T, 'completed'); return toast('Marked complete'); }
    if (a === 'unarch') { A.setStatus(T, 'active'); return toast('Restored'); }
    if (a === 'eedit' || a === 'edel') return histAction(a, bt.dataset.eid);
    if (a === 'more') { UI.hist += 50; return render(root, id); }
    if (a === 'cinc' || a === 'cdec') { const s = T.config?.step || 1, r = A.logValue(T, null, { mode: 'add', value: a === 'cinc' ? s : -s }, { source: 'Counter' }); return r.error && toast(r.error, 'err'); }
    if (a === 'checkin') return toast(A.toggleCheckin(T) ? 'Checked in for today' : 'Check-in removed');
    if (a === 'day') { A.toggleCheckin(T, bt.dataset.day); return; }
    if (a === 'tog') return A.toggleItem(bt.closest('.ci').dataset.id);
    if (a === 'imenu') { const iid = bt.closest('.ci').dataset.id; return menu(bt, [{ label: 'Edit…', icon: 'edit', act: 'edit' }, { label: 'Add subtask', icon: 'plus', act: 'sub' }, { label: 'Move up', icon: 'up', act: 'up' }, { label: 'Move down', icon: 'down', act: 'down' }, { label: 'Make subtask of above', icon: 'indent', act: 'in' }, { label: 'Move out a level', icon: 'outdent', act: 'out' }, { sep: 1 }, { label: 'Delete', icon: 'trash', act: 'del', danger: true }], async x => {
      if (x === 'edit') itemDialog(iid); else if (x === 'up') A.moveItem(iid, -1); else if (x === 'down') A.moveItem(iid, 1); else if (x === 'in') A.indentItem(iid, 1); else if (x === 'out') A.indentItem(iid, -1);
      else if (x === 'sub') { const d = dialog(`<form id="sf"><div class="dh"><h2>Add subtask</h2></div><div class="dbody"><input name="t" maxlength="200" placeholder="Subtask title" aria-label="Subtask title"></div><div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Add</button></div></form>`, { cls: 'small' }); $('input', d).focus(); $('#sf', d).onsubmit = ev => { ev.preventDefault(); const v = ev.target.t.value.trim(); if (v) A.addItem(id, v, iid); d.close(); }; }
      else if (x === 'del' && await confirmBox({ title: 'Delete milestone?', text: 'Its subtasks are deleted too.', ok: 'Delete', danger: true })) A.deleteItem(iid); }); }
    // timer
    const tm = A.timerGet(id), now = Date.now();
    if (a === 'tstart') { const mode = root.querySelector('input[name=tmode]:checked').value; let lim = 0; if (mode === 'countdown') { lim = Math.round(parseFloat($('#tmin', root).value) * 60); if (!(lim > 0)) return toast('Enter the countdown minutes', 'err'); } A.timerSet(id, { mode, limit: lim, startedAt: now, paused: 0, pausedAt: null, running: true }); return render(root, id); }
    if (a === 'tpause') { A.timerSet(id, { ...tm, running: false, pausedAt: now }); return render(root, id); }
    if (a === 'tresume') { A.timerSet(id, { ...tm, running: true, paused: tm.paused + (now - tm.pausedAt), pausedAt: null }); return render(root, id); }
    if (a === 'tdiscard') { A.timerSet(id, null); return render(root, id); }
    if (a === 'tsave') { const s = A.timerElapsed(tm, now); if (s < 1) return toast('Nothing to save yet', 'err'); const r = A.logValue(T, null, { mode: 'add', value: s }, { source: tm.mode === 'countdown' ? 'Countdown timer' : 'Stopwatch', at: now }); A.timerSet(id, null); toast(r.error || `Saved ${fmtDur(s)}`, r.error ? 'err' : ''); return render(root, id); }
  };
  CL = () => { clearInterval(iv); removeEventListener('resize', rs); };
  return () => { CL?.(); CL = null; };
}
