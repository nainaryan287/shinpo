import * as store from '../store.js';
import { $, esc, ts, todayKey, addDays, download, dayKey } from '../util.js';
import { KINDS } from '../engine.js';
import { ic, toast } from '../ui.js';
import { historyList, histAction } from './detail.js';

const UI = { q: '', tracker: '', kind: '', days: 30, limit: 40 };
export function render(root) {
  const tv = store.all('trackers').sort((a, b) => a.name.localeCompare(b.name));
  const from = UI.days ? parseDay(addDays(todayKey(), -(UI.days - 1))) : 0, q = UI.q.trim().toLowerCase();
  const list = store.all('progress_entries').filter(e => { const t = store.get('trackers', e.tracker_id); if (!t) return false;
    if (UI.tracker && t.id !== UI.tracker) return false; if (UI.kind && t.kind !== UI.kind) return false; if (ts(e.occurred_at) < from) return false;
    return !q || (t.name + ' ' + (e.note || '') + ' ' + (store.get('tracker_fields', e.field_id)?.label || '')).toLowerCase().includes(q); }).sort((a, b) => ts(b.occurred_at) - ts(a.occurred_at));
  root.innerHTML = `<div class="ph big"><h1 class="ptitle">Activity history</h1><button data-a="csv">${ic('archive', 15)} Export CSV</button></div>
  <section class="toolbar"><label class="sr"><span class="sr-t">Search</span><div class="search">${ic('search', 16)}<input type="search" id="hq" placeholder="Search notes and tracker names" value="${esc(UI.q)}" autocomplete="off"></div></label>
    <select id="ht" aria-label="Tracker"><option value="">All trackers</option>${tv.map(t => `<option value="${t.id}" ${UI.tracker === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <select id="hk" aria-label="Type"><option value="">All types</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${UI.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <select id="hd" aria-label="Range">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [0, 'All time']].map(([k, v]) => `<option value="${k}" ${UI.days === k ? 'selected' : ''}>${v}</option>`).join('')}</select></section>
  <section class="panel">${historyList(list, { showTracker: true, limit: UI.limit, empty: 'No matching activity.' })}</section>`;
  root.oninput = e => { if (e.target.id === 'hq') { UI.q = e.target.value; const p = e.target.selectionStart; render(root); const i = $('#hq', root); i.focus(); i.setSelectionRange(p, p); } };
  root.onchange = e => { const m = { ht: 'tracker', hk: 'kind', hd: 'days' }[e.target.id]; if (m) { UI[m] = m === 'days' ? +e.target.value : e.target.value; render(root); } };
  root.onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
    if (a === 'more') { UI.limit += 50; render(root); } else if (a === 'csv') { download(`shinpo-activity-${todayKey()}.csv`, store.entriesCsv(), 'text/csv'); toast('CSV exported'); } else histAction(a, b.dataset.eid); };
}
const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
