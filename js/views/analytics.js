import * as store from '../store.js';
import { $, $$, esc, fmtDur, fmtNum, todayKey, addDays, diffDays, ts, parseKey, plural, dayKey, fmtShort } from '../util.js';
import { KINDS, BUCKETS, specOf, fmtVal, entryDay, num } from '../engine.js';
import { ic } from '../ui.js';
import { bars, lines, donut, hbars } from '../charts.js';
import { keysBetween, progressAt, valueAt, timeSeconds, bucketKey, bucketLabel, bucketsBetween, entrySpec } from '../stats.js';

let CL = null;
const UI = { days: 30, cat: '', tracker: '', kind: '', gran: null };
const RANGES = { 7: '7 days', 30: '30 days', 90: '90 days', 365: '1 year', 0: 'All time' };
const endOf = k => parseKey(k).getTime() + 864e5 - 1;
const hm = s => fmtDur(s, { secs: false }).replace('<1m', s ? '<1m' : '0m');

export function render(root) {
  CL?.(); CL = null;
  const set = store.settings(), today = todayKey(), cats = Object.fromEntries(store.all('categories').map(c => [c.id, c]));
  const tv = store.trackersView();
  const inScope = tv.filter(x => (!UI.cat || (x.t.category_id || '_') === UI.cat) && (!UI.tracker || x.t.id === UI.tracker) && (!UI.kind || x.t.kind === UI.kind));
  const scopeIds = new Set(inScope.map(x => x.t.id));
  const allE = inScope.flatMap(x => x.ctx.entries);
  let from = UI.days ? addDays(today, -(UI.days - 1)) : ([...allE.map(entryDay), ...inScope.map(x => x.t.start_date)].sort()[0] || today);
  if (from > today) from = today;
  const span = diffDays(from, today) + 1, gran = UI.gran || (span <= 31 ? 'day' : span <= 140 ? 'week' : 'month');
  const f0 = parseKey(from).getTime(), f1 = endOf(today);
  const E = allE.filter(e => { const x = ts(e.occurred_at); return x >= f0 && x <= f1; });
  const prevFrom = UI.days ? addDays(from, -UI.days) : null, prevTo = addDays(from, -1);
  const P = prevFrom ? allE.filter(e => { const x = ts(e.occurred_at); return x >= parseKey(prevFrom).getTime() && x <= endOf(prevTo); }) : null;
  const time = es => es.reduce((a, e) => a + timeSeconds(e), 0), days = es => new Set(es.map(entryDay)).size, touched = es => new Set(es.map(e => e.tracker_id)).size;
  const catOf = e => store.get('trackers', e.tracker_id)?.category_id || '_';
  const catName = c => c === '_' ? 'Uncategorised' : cats[c]?.name || 'Other', catColor = c => c === '_' ? '#6b6b6b' : cats[c]?.color || '#a3a3a3';
  const usedCats = [...new Set(E.map(catOf))];
  const delta = (a, b, f = v => fmtNum(v)) => b == null ? '' : (a === b ? '<span class="muted small">same as before</span>' : `<span class="small ${a > b ? 'up' : 'dn2'}">${a > b ? '▲' : '▼'} ${f(Math.abs(a - b))} vs previous</span>`);

  const bucketsList = bucketsBetween(from, today, gran, set.week_start), bi = Object.fromEntries(bucketsList.map((k, i) => [k, i]));
  const labels = bucketsList.map(k => bucketLabel(k, gran));
  const series = (valFn, keysArr) => keysArr.map(c => { const v = bucketsList.map(() => 0); E.forEach(e => { if (catOf(e) === c) { const i = bi[bucketKey(entryDay(e), gran, set.week_start)]; if (i != null) v[i] += valFn(e); } }); return { name: catName(c), color: catColor(c), values: v }; });
  const actSeries = series(() => 1, usedCats), timeCats = [...new Set(E.filter(e => timeSeconds(e)).map(catOf))], timeSeries = series(timeSeconds, timeCats);

  // progress over time
  const step = span > 120 ? 7 : 1; let keys = keysBetween(from, today).filter((_, i, a) => i % step === 0 || i === a.length - 1);
  const single = inScope.length === 1 ? inScope[0] : null, singleSp = single && KINDS[single.t.kind].valued && !(single.t.kind === 'percent' && single.t.config?.mode !== 'ratio') ? specOf(single.t) : null;
  const withP = inScope.filter(x => x.d.p != null && x.t.status !== 'archived' || (single && x.d.p != null));
  const progVals = singleSp ? keys.map(k => valueAt(single.t, single.ctx, k)) : keys.map(k => { const a = withP.map(x => Math.min(Math.max(progressAt(x.t, x.ctx, k) ?? 0, 0), 1)); return a.length ? a.reduce((p, q) => p + q, 0) / a.length * 100 : null; });

  // totals per unit (net of corrections: only logged adds/sessions)
  const totals = {}; E.forEach(e => { if (e.entry_kind !== 'add' && e.entry_kind !== 'session') return; const sp = entrySpec(e); if (!sp) return; const t = store.get('trackers', e.tracker_id); if (t.kind === 'date') return;
    const key = sp.fmt + '|' + sp.unit; (totals[key] ??= { sp, sum: 0, n: 0, ids: new Set() }); totals[key].sum += e.delta; totals[key].n++; totals[key].ids.add(e.tracker_id); });
  const tot = Object.values(totals).sort((a, b) => b.n - a.n);
  const unitName = sp => sp.fmt === 'duration' ? 'Time' : sp.fmt === 'percent' ? 'Percent points' : sp.unit || (sp.fmt === 'count' ? 'Count' : 'Units');

  // distribution & category progress
  const dist = Object.keys(BUCKETS).map(b => ({ label: BUCKETS[b][0], color: BUCKETS[b][1], value: inScope.filter(x => x.b === b).length }));
  const catRows = [...new Set(inScope.map(x => x.t.category_id || '_'))].map(c => { const xs = inScope.filter(x => (x.t.category_id || '_') === c), ps = xs.filter(x => x.d.p != null).map(x => Math.min(Math.max(x.d.p, 0), 1));
    return { label: catName(c), parts: ['completed', 'active', 'notstarted', 'overdue', 'archived'].map(b => ({ name: BUCKETS[b][0], color: BUCKETS[b][1], value: xs.filter(x => x.b === b).length })), right: ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length * 100) + '% avg' : `${xs.length}` }; });
  const remRows = inScope.filter(x => x.d.p != null && x.t.status !== 'archived').sort((a, b) => b.d.p - a.d.p).slice(0, 14).map(x => { const p = Math.min(Math.max(x.d.p, 0), 1) * 100; return { label: x.t.name, parts: [{ name: 'Done', color: x.t.color, value: p }, { name: 'Remaining', color: 'var(--track)', value: 100 - p }], right: Math.round(x.d.p * 100) + '%' }; });
  const chkRows = inScope.filter(x => x.t.kind === 'checklist' && x.d.check).map(x => ({ label: x.t.name, parts: [{ name: 'Completed', color: 'var(--g)', value: x.d.check.done }, { name: 'Remaining', color: 'var(--track)', value: x.d.check.total - x.d.check.done }], right: `${x.d.check.done}/${x.d.check.total}` }));
  const hasData = tv.length > 0;

  const sel = (id, label, opts, val) => `<select id="${id}" aria-label="${label}">${opts}</select>`;
  root.innerHTML = `<h1 class="ptitle">Analytics</h1>
  <section class="toolbar fl2" aria-label="Filters">
    <select id="a-days" aria-label="Date range">${Object.entries(RANGES).map(([k, v]) => `<option value="${k}" ${+k === UI.days ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <select id="a-cat" aria-label="Category"><option value="">All categories</option>${Object.values(cats).sort((a, b) => a.position - b.position).map(c => `<option value="${c.id}" ${UI.cat === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="_" ${UI.cat === '_' ? 'selected' : ''}>Uncategorised</option></select>
    <select id="a-kind" aria-label="Measurement type"><option value="">All types</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${UI.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="a-tr" aria-label="Tracker"><option value="">All trackers</option>${tv.filter(x => (!UI.cat || (x.t.category_id || '_') === UI.cat) && (!UI.kind || x.t.kind === UI.kind)).sort((a, b) => a.t.name.localeCompare(b.t.name)).map(x => `<option value="${x.t.id}" ${UI.tracker === x.t.id ? 'selected' : ''}>${esc(x.t.name)}</option>`).join('')}</select>
    <div class="seg sm" role="group" aria-label="Group by">${['day', 'week', 'month'].map(g => `<button data-g="${g}" class="${gran === g ? 'on' : ''}" aria-pressed="${gran === g}">${g[0].toUpperCase() + g.slice(1)}</button>`).join('')}</div>
  </section>
  ${!hasData ? `<div class="empty wide big">${ic('chart', 34)}<h3>Nothing to analyse yet</h3><p class="muted">Create a tracker and log some progress — charts appear here.</p><a href="#/"><button class="pri">Go to dashboard</button></a></div>` : `
  <section class="cards">
    <div class="card"><small>Updates</small><b>${E.length}</b>${delta(E.length, P?.length)}</div>
    <div class="card"><small>Active days</small><b>${days(E)}</b>${delta(days(E), P && days(P))}</div>
    <div class="card"><small>Time logged</small><b>${hm(time(E))}</b>${delta(time(E), P && time(P), hm)}</div>
    <div class="card"><small>Trackers touched</small><b>${touched(E)}</b>${delta(touched(E), P && touched(P))}</div></section>
  <section class="grid2c">
    <div class="panel"><div class="ph"><b>Progress distribution</b><span class="muted small">${inScope.length} trackers</span></div><div class="chart" data-c="dist"></div></div>
    <div class="panel"><div class="ph"><b>${singleSp ? 'Total over time' : 'Average completion over time'}</b><span class="muted small">${singleSp ? esc(single.t.name) : 'normalised %'}</span></div><div class="chart" data-c="prog"></div></div>
    <div class="panel wide2"><div class="ph"><b>Activity</b><span class="muted small">updates per ${gran}, by category</span></div><div class="chart" data-c="act"></div><ul class="legend inline">${usedCats.map(c => `<li><i style="background:${catColor(c)}"></i>${esc(catName(c))}</li>`).join('')}</ul></div>
    <div class="panel wide2"><div class="ph"><b>Time spent</b><span class="muted small">logged duration per ${gran}</span></div><div class="chart" data-c="time"></div>${timeCats.length ? `<ul class="legend inline">${timeCats.map(c => `<li><i style="background:${catColor(c)}"></i>${esc(catName(c))}</li>`).join('')}</ul>` : ''}</div>
    <div class="panel"><div class="ph"><b>Category-wise status</b><span class="muted small">trackers</span></div><div class="chart" data-c="cat"></div><ul class="legend inline">${['completed', 'active', 'notstarted', 'overdue'].map(b => `<li><i style="background:${BUCKETS[b][1]}"></i>${BUCKETS[b][0]}</li>`).join('')}</ul></div>
    <div class="panel"><div class="ph"><b>Completed vs remaining</b><span class="muted small">per tracker</span></div><div class="chart" data-c="rem"></div></div>
    ${chkRows.length ? `<div class="panel"><div class="ph"><b>Checklist milestones</b><span class="muted small">done vs remaining</span></div><div class="chart" data-c="chk"></div></div>` : ''}
    <div class="panel"><div class="ph"><b>Logged in this period, by unit</b><span class="muted small">units are never mixed</span></div>${tot.length ? `<table class="tbl"><thead><tr><th>Unit</th><th>Total</th><th>Updates</th><th>Trackers</th></tr></thead><tbody>${tot.map(r => `<tr><td>${esc(unitName(r.sp))}</td><td><b>${esc(r.sp.fmt === 'duration' ? fmtDur(r.sum) : fmtVal(r.sp, Math.round(r.sum * 1e6) / 1e6, false))}</b></td><td>${r.n}</td><td>${r.ids.size}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small pad">No additions logged in this range.</p>'}</div>
  </section>`}`;

  const draws = {
    dist: el => donut(el, { parts: dist, center: inScope.length, sub: 'trackers' }),
    prog: el => lines(el, { labels: keys.map(fmtShort), series: [{ name: singleSp ? 'Total' : 'Avg. completion', color: single?.t.color || '#3ecf8e', values: progVals }], kind: singleSp ? (singleSp.fmt === 'duration' ? 'sec' : 'num') : 'pct', fmt: singleSp ? (v => fmtVal(singleSp, v)) : (v => fmtNum(v, 1) + '%'), yMax: singleSp ? undefined : 100 }),
    act: el => bars(el, { labels, series: actSeries, kind: 'num', fmt: v => plural(v, 'update') }),
    time: el => bars(el, { labels, series: timeSeries, kind: 'sec', fmt: v => fmtDur(v) }),
    cat: el => hbars(el, { rows: catRows, fmt: v => plural(v, 'tracker') }),
    rem: el => hbars(el, { rows: remRows, fmt: v => Math.round(v) + '%' }),
    chk: el => hbars(el, { rows: chkRows, fmt: v => plural(v, 'milestone') }),
  };
  const drawAll = () => $$('[data-c]', root).forEach(el => draws[el.dataset.c]?.(el));
  drawAll(); const rs = () => drawAll(); addEventListener('resize', rs);
  root.onchange = e => { const m = { 'a-days': 'days', 'a-cat': 'cat', 'a-kind': 'kind', 'a-tr': 'tracker' }[e.target.id]; if (!m) return; UI[m] = m === 'days' ? +e.target.value : e.target.value; if (m !== 'tracker') UI.tracker = m === 'days' ? UI.tracker : ''; render(root); };
  root.onclick = e => { const g = e.target.closest('[data-g]'); if (g) { UI.gran = g.dataset.g; render(root); } };
  CL = () => removeEventListener('resize', rs);
  return () => { CL?.(); CL = null; };
}
