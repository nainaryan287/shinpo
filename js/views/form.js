// "New tracker" / "Edit tracker" sheet. The kind-specific section adapts to the chosen measurement type.
import * as store from '../store.js';
import { $, $$, esc, uid, fmtDur, parseDuration, parseNumber, splitHMS, todayKey, fmtNum, r6 } from '../util.js';
import { KINDS, FIELD_FORMATS, RULES, num, specOf } from '../engine.js';
import { dialog, ic, ICON_KEYS, COLORS, toast, confirmBox } from '../ui.js';
import { ensureCategory, syncChecklist, addItem } from '../actions.js';

const durIn = (name, v, ph = 'e.g. 2h 25m 45s · 02:25:45 · 8745') => {
  const h = v == null ? '' : splitHMS(v);
  return `<div class="dur"><input class="dtxt" name="${name}" placeholder="${ph}" value="${v == null ? '' : fmtDur(v)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${name} duration">
  <span class="hms">${['h', 'm', 's'].map(u => `<label><input type="number" min="0" inputmode="numeric" data-u="${u}" value="${h === '' ? '' : h[u]}" aria-label="${u === 'h' ? 'hours' : u === 'm' ? 'minutes' : 'seconds'}"><em>${u}</em></label>`).join('')}</span></div>`;
};
const field = (label, inner, hint = '') => `<div class="fld"><label>${label}</label>${inner}${hint ? `<small class="muted">${hint}</small>` : ''}</div>`;
const numIn = (name, v, ph = '', extra = '') => `<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${v == null ? '' : v}" ${extra}>`;
const precSel = (name, p) => `<select name="${name}">${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === p ? 'selected' : ''}>${n} decimals</option>`).join('')}</select>`;

function kindSection(kind, t, rows, isNew) {
  const c = t?.config || {}, cur = t ? num(t.current_value) : 0, tg = t ? num(t.target_value) : null;
  switch (kind) {
    case 'duration': return `${field('Total duration', durIn('target', tg), 'Hours may exceed 24. Leave empty for open-ended.')}${isNew ? field('Completed so far', durIn('current', 0)) : ''}`;
    case 'number': return `<div class="grid3">${field('Unit', `<input name="unit" maxlength="20" placeholder="pages, km, words, ₹…" value="${esc(t?.unit || '')}">`)}${field('Precision', precSel('precision', t?.precision ?? 0))}${field('Update style', `<select name="input_mode"><option value="add" ${c.input_mode !== 'set' ? 'selected' : ''}>Add increments</option><option value="set" ${c.input_mode === 'set' ? 'selected' : ''}>Record readings</option></select>`)}</div>
      <div class="grid3">${field('Start value', numIn('start', t ? num(t.start_value) : 0, '0'))}${isNew ? field('Current value', numIn('current', 0, '0')) : '<div></div>'}${field('Target', numIn('target', tg, 'optional'))}</div>
      <label class="chk"><input type="checkbox" name="neg" ${c.allow_negative ? 'checked' : ''}> Allow negative values</label>`;
    case 'percent': return `<div class="seg" role="radiogroup" aria-label="Percentage mode"><label><input type="radio" name="pmode" value="direct" ${c.mode !== 'ratio' ? 'checked' : ''}><span>Enter % directly</span></label><label><input type="radio" name="pmode" value="ratio" ${c.mode === 'ratio' ? 'checked' : ''}><span>Calculate from values</span></label></div>
      <div data-if="pmode:direct">${isNew ? field('Current percentage', numIn('pcur', 0, '0–100')) : '<p class="muted small">Update the percentage from the tracker page.</p>'}</div>
      <div data-if="pmode:ratio"><div class="grid3">${field('Unit', `<input name="runit" maxlength="20" placeholder="tasks, items…" value="${esc(t?.unit || '')}">`)}${isNew ? field('Done', numIn('rcur', 0)) : '<div></div>'}${field('Total', numIn('rtarget', tg, 'required'))}</div></div>`;
    case 'counter': return `<div class="grid3">${field('What are you counting?', `<input name="unit" maxlength="20" placeholder="push-ups, books…" value="${esc(t?.unit || '')}">`)}${isNew ? field('Current count', numIn('current', 0)) : '<div></div>'}${field('Target', numIn('target', tg, 'optional'))}</div>
      <div class="grid2">${field('Tap step', numIn('step', c.step ?? 1, '1'), 'Amount added by the + button')}${field('Daily goal', numIn('daily', c.daily_goal ?? '', 'optional'), 'Shows today vs. goal')}</div>`;
    case 'checklist': return isNew ? field('Milestones', `<textarea name="items" rows="6" placeholder="Design mockups\nBuild landing page\n  Write copy\n  Add images\nLaunch">${''}</textarea>`, 'One per line. Indent with two spaces for subtasks. Weights, deadlines and reordering are on the tracker page.')
      : '<p class="muted small">Add, reorder, weight and schedule milestones on the tracker page.</p>';
    case 'date': return `${field('Mode', `<select name="dmode"><option value="countdown" ${c.mode !== 'challenge' && c.mode !== 'since' ? 'selected' : ''}>Countdown to a deadline</option><option value="challenge" ${c.mode === 'challenge' ? 'selected' : ''}>Daily challenge (check in each day)</option><option value="since" ${c.mode === 'since' ? 'selected' : ''}>Time elapsed since start</option></select>`)}
      <div data-if="dmode:countdown"><p class="muted small">Set the date you are counting down to in <b>Deadline</b> below.</p></div>
      <div data-if="dmode:challenge">${field('Challenge length (days)', numIn('days', tg ?? 30, '30'))}</div>
      <div data-if="dmode:since"><p class="muted small">Shows how long it has been since the start date.</p></div>`;
    case 'custom': return `<div id="rows"></div><button type="button" class="ghost" id="addrow">${ic('plus', 15)} Add measure</button>
      <div class="grid2">${field('Overall progress rule', `<select name="rule">${Object.entries(RULES).map(([k, v]) => `<option value="${k}" ${(c.rule || 'avg') === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`)}<div data-if="rule:primary">${field('Primary measure', '<select name="primary"></select>')}</div></div>`;
  }
}
const rowHTML = (r, i, isNew) => `<div class="frow" data-i="${i}">
  <input data-k="label" placeholder="Name (e.g. Pages)" maxlength="60" value="${esc(r.label)}" aria-label="Measure name">
  <select data-k="format" ${isNew ? '' : 'disabled'} aria-label="Format">${Object.entries(FIELD_FORMATS).map(([k, v]) => `<option value="${k}" ${r.format === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
  <input data-k="unit" placeholder="Unit" maxlength="20" value="${esc(r.unit)}" aria-label="Unit">
  <input data-k="start" inputmode="decimal" placeholder="Start" value="${esc(r.start)}" aria-label="Start value">
  ${isNew ? `<input data-k="current" inputmode="decimal" placeholder="Current" value="${esc(r.current)}" aria-label="Current value">` : '<span></span>'}
  <input data-k="target" inputmode="decimal" placeholder="Target" value="${esc(r.target)}" aria-label="Target">
  <input data-k="weight" inputmode="decimal" placeholder="Weight" value="${esc(r.weight)}" aria-label="Weight" title="Weight in the overall calculation">
  <button type="button" class="ghost sm" data-del="${i}" aria-label="Remove measure">${ic('x', 15)}</button></div>`;

export function openTrackerForm({ tracker = null } = {}) {
  const isNew = !tracker, edit = tracker, ctx = edit ? store.ctxOf(edit.id) : null;
  let kind = edit?.kind || 'duration';
  let rows = edit ? ctx.fields.map(f => ({ id: f.id, label: f.label, format: f.format, unit: f.unit || '', start: num(f.start_value), current: num(f.current_value), target: num(f.target_value) ?? '', weight: num(f.weight) ?? 1, precision: f.precision })) : [{ label: '', format: 'number', unit: '', start: 0, current: 0, target: '', weight: 1, isNew: true }];
  rows.forEach(r => { if (!('isNew' in r)) r.isNew = false; });
  const cats = store.all('categories').sort((a, b) => a.position - b.position);
  const color0 = edit?.color || COLORS[store.all('trackers').length % COLORS.length], icon0 = edit?.icon || KINDS[kind].icon;

  const d = dialog(`<form id="tf" novalidate autocomplete="off">
    <div class="dh"><h2>${isNew ? 'New tracker' : 'Edit tracker'}</h2><button type="button" class="ghost sm" data-close aria-label="Close">${ic('x')}</button></div>
    <div class="dbody">
    ${isNew ? `<div class="fld"><label>Measurement type</label><div class="kinds" role="radiogroup">${Object.entries(KINDS).map(([k, v]) => `<button type="button" role="radio" aria-checked="${k === kind}" class="kb ${k === kind ? 'on' : ''}" data-kind="${k}">${ic(v.icon, 18)}<b>${v.label}</b><small>${v.hint}</small></button>`).join('')}</div></div>`
      : `<p class="muted small">${ic(KINDS[kind].icon, 14)} ${KINDS[kind].label} tracker — the measurement type can't be changed after creation.</p>`}
    ${field('Name', `<input name="name" maxlength="120" required placeholder="e.g. Lecture 01 — Thermodynamics" value="${esc(edit?.name || '')}">`)}
    ${field('Description', `<textarea name="description" rows="2" maxlength="1000" placeholder="Optional">${esc(edit?.description || '')}</textarea>`)}
    <div id="ks" class="ks"></div>
    <div class="grid2">${field('Category', `<select name="cat"><option value="">No category</option>${cats.map(c => `<option value="${c.id}" ${edit?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="__new">＋ New category…</option></select><input name="newcat" maxlength="40" placeholder="Category name" hidden>`)}
    ${field('Start date', `<input type="date" name="start_date" value="${edit?.start_date || todayKey()}">`)}</div>
    ${field('Deadline <span class="muted">(optional)</span>', `<input type="date" name="deadline" value="${edit?.deadline || ''}">`)}
    <div class="fld"><label>Colour</label><div class="swatches" role="radiogroup">${COLORS.map(c => `<label class="sw"><input type="radio" name="color" value="${c}" ${c === color0 ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}<label class="sw custom" title="Custom colour"><input type="color" name="ccolor" value="${color0}" aria-label="Custom colour"></label></div></div>
    <div class="fld"><label>Icon</label><div class="icons" role="radiogroup">${ICON_KEYS.map(k => `<label class="ib"><input type="radio" name="icon" value="${k}" ${k === icon0 ? 'checked' : ''}><span>${ic(k, 18)}</span></label>`).join('')}</div></div>
    <p id="ferr" class="err" role="alert" aria-live="assertive"></p></div>
    <div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri" type="submit">${isNew ? 'Create tracker' : 'Save changes'}</button></div></form>`, { cls: 'sheet' });
  const f = $('#tf', d), el = n => f.elements[n], ks = $('#ks', d);

  /* ---- dynamic section ---- */
  const readRows = () => { $$('.frow', d).forEach(r => { const o = rows[+r.dataset.i]; if (o) $$('[data-k]', r).forEach(i => o[i.dataset.k] = i.value); }); };
  function drawRows() {
    const box = $('#rows', d); if (!box) return;
    box.innerHTML = rows.length ? rows.map((r, i) => rowHTML(r, i, r.isNew)).join('') : '<p class="muted small">Add at least one measure.</p>';
    const ps = el('primary'); if (ps) ps.innerHTML = rows.map(r => `<option value="${r.id || ''}" data-i>${esc(r.label || 'Untitled')}</option>`).join('');
  }
  const vis = () => $$('[data-if]', d).forEach(x => { const [n, v] = x.dataset.if.split(':'), cur = f.elements[n]; const val = cur?.length ? [...cur].find(i => i.checked)?.value : cur?.value; x.hidden = val !== v; });
  function drawKind() {
    ks.innerHTML = kindSection(kind, edit, rows, isNew); if (kind === 'custom') { rows.forEach(r => r.id ||= uid()); drawRows(); if (edit?.config?.primary && el('primary')) el('primary').value = edit.config.primary; }
    vis();
  }
  drawKind();

  /* ---- events ---- */
  d.addEventListener('click', e => {
    const kb = e.target.closest('[data-kind]');
    if (kb) { kind = kb.dataset.kind; $$('.kb', d).forEach(b => { b.classList.toggle('on', b === kb); b.setAttribute('aria-checked', b === kb); }); drawKind(); const ir = f.querySelector(`input[name=icon][value=${KINDS[kind].icon}]`); if (ir && !f.dataset.iconTouched) ir.checked = true; }
    if (e.target.closest('#addrow')) { readRows(); rows.push({ id: uid(), label: '', format: 'number', unit: '', start: 0, current: 0, target: '', weight: 1, isNew: true }); drawRows(); $$('.frow [data-k=label]', d).at(-1)?.focus(); }
    const del = e.target.closest('[data-del]'); if (del) { readRows(); rows.splice(+del.dataset.del, 1); drawRows(); }
  });
  d.addEventListener('change', e => {
    const n = e.target.name; if (n === 'icon') f.dataset.iconTouched = 1;
    if (n === 'cat') el('newcat').hidden = e.target.value !== '__new';
    if (n === 'ccolor') { const r = f.querySelector('input[name=color]:checked'); if (r) r.checked = false; }
    if (n === 'color') el('ccolor').value = e.target.value;
    vis();
    if (e.target.classList.contains('dtxt')) { // typed duration → fill h/m/s
      const s = parseDuration(e.target.value), w = e.target.closest('.dur');
      w.classList.toggle('bad', e.target.value.trim() !== '' && (s == null || s < 0));
      if (s != null && s >= 0) { const p = splitHMS(s); $$('[data-u]', w).forEach(i => i.value = p[i.dataset.u]); e.target.value = fmtDur(s); }
    }
  });
  d.addEventListener('input', e => {
    const w = e.target.closest('.hms'); if (!w) return;
    const g = u => Math.max(0, parseInt($(`[data-u=${u}]`, w).value) || 0), s = g('h') * 3600 + g('m') * 60 + g('s'), box = w.closest('.dur');
    $('.dtxt', box).value = $$('input', w).every(i => i.value === '') ? '' : fmtDur(s); box.classList.remove('bad');
  });

  /* ---- read & validate ---- */
  const err = [];
  const rNum = (name, label, { req = false, min = null, max = null } = {}) => {
    const raw = (el(name)?.value ?? '').trim();
    if (!raw) { if (req) err.push(`${label} is required.`); return null; }
    const n = parseNumber(raw); if (!n || /[a-z]/i.test(raw.replace(/^[+-]?[\d.,]+/, '').trim())) { err.push(`${label} must be a number.`); return null; }
    if (min != null && n.value < min) err.push(`${label} must be at least ${min}.`); if (max != null && n.value > max) err.push(`${label} must be at most ${max}.`);
    return r6(n.value);
  };
  const rDur = (name, label, req) => {
    const raw = (el(name)?.value ?? '').trim(); if (!raw) { if (req) err.push(`${label} is required.`); return null; }
    const s = parseDuration(raw); if (s == null || s < 0) { err.push(`${label}: couldn't read “${raw}”. Try 1h 05m 36s, 01:05:36 or 8745.`); return null; } return s;
  };
  f.addEventListener('submit', async ev => {
    ev.preventDefault(); err.length = 0;
    const name = el('name').value.trim(); if (!name) err.push('Please enter a name.');
    const start_date = el('start_date').value || todayKey(), deadline = el('deadline').value || null;
    if (deadline && deadline < start_date) err.push('The deadline can’t be before the start date.');
    if (el('cat').value === '__new' && !el('newcat').value.trim()) err.push('Enter a name for the new category.');
    const T = { kind, unit: '', precision: 0, start_value: 0, current0: 0, target_value: null, config: { ...(edit?.config || {}) } };
    let items = null, fields = null;
    switch (kind) {
      case 'duration': T.target_value = rDur('target', 'Total duration'); if (T.target_value === 0) err.push('Total duration must be greater than zero.'); if (isNew) T.current0 = rDur('current', 'Completed so far') ?? 0; break;
      case 'number': {
        T.unit = el('unit').value.trim(); T.precision = +el('precision').value; T.start_value = rNum('start', 'Start value') ?? 0; T.config.allow_negative = el('neg').checked; T.config.input_mode = el('input_mode').value;
        T.target_value = rNum('target', 'Target'); if (isNew) T.current0 = rNum('current', 'Current value') ?? T.start_value;
        if (!T.config.allow_negative && [T.start_value, T.current0, T.target_value ?? 0].some(v => v < 0)) err.push('Negative values need “Allow negative values”.');
        if (T.target_value != null && T.target_value === T.start_value) err.push('Target must differ from the start value.'); break; }
      case 'percent': {
        T.config.mode = f.querySelector('input[name=pmode]:checked').value;
        if (T.config.mode === 'direct') { T.unit = ''; T.target_value = 100; if (isNew) T.current0 = rNum('pcur', 'Current percentage', { min: 0, max: 100 }) ?? 0; }
        else { T.unit = el('runit').value.trim(); T.target_value = rNum('rtarget', 'Total', { req: true, min: 0.000001 }); if (isNew) T.current0 = rNum('rcur', 'Done', { min: 0 }) ?? 0; }
        break; }
      case 'counter': T.unit = el('unit').value.trim(); T.target_value = rNum('target', 'Target', { min: 0.000001 }); if (isNew) T.current0 = rNum('current', 'Current count', { min: 0 }) ?? 0;
        T.config.step = rNum('step', 'Tap step', { min: 0.000001 }) ?? 1; T.config.daily_goal = rNum('daily', 'Daily goal', { min: 0.000001 }); if (T.config.daily_goal == null) delete T.config.daily_goal; break;
      case 'checklist': if (isNew) { items = el('items').value.split('\n').filter(l => l.trim()); if (!items.length) err.push('Add at least one milestone (you can add more later).'); } break;
      case 'date': T.config.mode = el('dmode').value; T.unit = 'days';
        if (T.config.mode === 'countdown' && !deadline) err.push('A countdown needs a deadline.');
        if (T.config.mode === 'challenge') T.target_value = rNum('days', 'Challenge length', { req: true, min: 1 }); break;
      case 'custom': {
        readRows(); if (!rows.length) err.push('Add at least one measure.'); T.config.rule = el('rule').value; if (T.config.rule === 'primary') T.config.primary = el('primary').value;
        fields = rows.map((r, i) => {
          const lab = (r.label || '').trim(), fmt = r.format, p = s => { const v = String(s ?? '').trim(); if (!v) return null; if (fmt === 'duration') { const x = parseDuration(v); if (x == null) err.push(`Measure ${i + 1}: can't read “${v}” as a duration.`); return x; } const n = parseNumber(v); if (!n) err.push(`Measure ${i + 1}: “${v}” isn't a number.`); return n && r6(n.value); };
          if (!lab) err.push(`Measure ${i + 1} needs a name.`);
          const w = r.weight === '' ? 1 : p(r.weight); if (w != null && w <= 0) err.push(`Measure ${i + 1}: weight must be above 0.`);
          const o = { id: r.id, label: lab, format: fmt, unit: fmt === 'duration' || fmt === 'percent' ? '' : (r.unit || '').trim(), start: p(r.start) ?? 0, current: p(r.current), target: p(r.target), weight: w ?? 1, isNew: r.isNew };
          o.current ??= o.start; if (o.target != null && o.target === o.start) err.push(`Measure ${i + 1}: target must differ from start.`);
          return o; });
        break; }
    }
    $('#ferr', d).innerHTML = err.map(esc).join('<br>');
    if (err.length) { $('#ferr', d).scrollIntoView({ block: 'nearest' }); return; }

    /* ---- save ---- */
    let category_id = el('cat').value || null;
    const color = f.querySelector('input[name=color]:checked')?.value || el('ccolor').value, icon = f.querySelector('input[name=icon]:checked')?.value || 'target';
    if (category_id === '__new') category_id = ensureCategory(el('newcat').value, color).id;
    const id = edit?.id || uid();
    const row = store.put('trackers', { ...(edit || { id, status: 'active', pinned: false, position: store.nextPos('trackers'), description: '' }), name, description: el('description').value.trim(), kind, category_id, unit: T.unit, precision: T.precision, start_value: T.start_value, current_value: edit ? edit.current_value : T.start_value, target_value: T.target_value, color, icon, start_date, deadline, config: T.config });
    if (isNew) {
      if (KINDS[kind].valued && Math.abs(T.current0 - T.start_value) > 1e-9) store.addEntry(id, { kind: 'set', delta: T.current0 - T.start_value, note: 'Initial value' });
      if (kind === 'checklist') { const stack = []; items.forEach(l => { const lvl = Math.min(Math.floor(l.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length / 2), stack.length); stack.length = lvl; const it = addItem(id, l.trim().replace(/^([-*•]|\[[ xX]?\])\s+/, '') || l.trim(), stack[lvl - 1] || null); stack[lvl] = it.id; }); }
    }
    if (kind === 'custom') {
      const keep = new Set(fields.map(x => x.id)); ctx?.fields.forEach(x => { if (!keep.has(x.id)) store.remove('tracker_fields', x.id); });
      fields.forEach((x, i) => {
        const ex = store.get('tracker_fields', x.id);
        store.put('tracker_fields', { ...(ex || { id: x.id }), tracker_id: id, label: x.label, format: x.format, unit: x.unit, precision: x.format === 'number' ? (ex?.precision ?? 2) : 0, start_value: x.start, current_value: ex ? ex.current_value : x.start, target_value: x.target, weight: x.weight, position: i, config: ex?.config || {} });
        if (!ex && Math.abs(x.current - x.start) > 1e-9) store.addEntry(id, { fieldId: x.id, kind: 'set', delta: x.current - x.start, note: 'Initial value' });
      });
      if (T.config.rule === 'primary' && !T.config.primary) store.put('trackers', { ...row, config: { ...row.config, primary: fields[0]?.id } });
    }
    if (kind === 'checklist') syncChecklist(id);
    d.close(); toast(isNew ? 'Tracker created' : 'Changes saved');
    if (isNew) location.hash = '#/t/' + id;
  });
  setTimeout(() => el('name').focus(), 50);
}
