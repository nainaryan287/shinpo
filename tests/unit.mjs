import assert from 'node:assert/strict';
import * as U from '../js/util.js';
import * as E from '../js/engine.js';
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n', e.message); process.exitCode = 1; } };
// parsing
t('parse forms', () => {
  for (const s of ['1h 05m 36s', '01:05:36', '3936', '1h5m36s', '1 hour 5 minutes 36 seconds', '1:05:36']) assert.equal(U.parseDuration(s), 3936, s);
  assert.equal(U.parseDuration('18m 42s'), 1122); assert.equal(U.parseDuration('25:30'), 1530);
  assert.equal(U.parseDuration('1.5h'), 5400); assert.equal(U.parseDuration('30:15:00'), 108900);
  assert.equal(U.parseDuration('-18m'), -1080); assert.equal(U.parseDuration('+00:18:42'), 1122);
  for (const s of ['', 'abc', '1h 5x', '12:75', '1:99:00', '5 apples']) assert.equal(U.parseDuration(s), null, s);
});
t('format', () => {
  const f = U.fmtDur;
  assert.equal(f(3936), '1h 05m 36s'); assert.equal(f(1122), '18m 42s'); assert.equal(f(0), '0s'); assert.equal(f(59), '59s');
  assert.equal(f(3600), '1h'); assert.equal(f(3605), '1h 00m 05s'); assert.equal(f(90000), '25h'); assert.equal(f(108900), '30h 15m');
  assert.equal(f(8745), '2h 25m 45s'); assert.equal(f(16535, { secs: false }), '4h 35m'); assert.equal(f(30, { secs: false }), '<1m');
  assert.equal(f(-125), '−2m 05s'); assert.equal(U.fmtClock(3936), '01:05:36'); assert.equal(U.fmtClock(90061), '25:01:01');
});
t('round trip every second 0..200000 step 37', () => { for (let s = 0; s < 200000; s += 37) assert.equal(U.parseDuration(U.fmtDur(s)), s); for (let s = 0; s < 200000; s += 37) assert.equal(U.parseDuration(U.fmtClock(s)), s); });
t('session sum is exact', () => { const a = U.parseDuration('25m 30s') + U.parseDuration('18m 42s') + U.parseDuration('35m 10s'); assert.equal(a, 4762); assert.equal(U.fmtDur(a), '1h 19m 22s'); });
t('numbers', () => {
  assert.deepEqual(U.parseNumber('+25 pages'), { value: 25, signed: true }); assert.deepEqual(U.parseNumber('-3.5'), { value: -3.5, signed: true });
  assert.deepEqual(U.parseNumber('1,250.5'), { value: 1250.5, signed: false }); assert.equal(U.parseNumber('x1'), null);
  assert.equal(U.r6(0.1 + 0.2), 0.3); assert.equal(U.r6(-0.1 - 0.2), -0.3); assert.equal(U.r6(1.0000004), 1);
});
t('dates', () => { assert.equal(U.diffDays('2026-12-19', '2027-01-01'), 13); assert.equal(U.diffDays('2026-03-28', '2026-03-30'), 2); assert.equal(U.addDays('2026-12-31', 1), '2027-01-01'); assert.equal(U.weekStartKey('2026-12-19', 1), '2026-12-14'); });
// engine
const base = { kind: 'duration', start_value: 0, current_value: 3936, target_value: 8745, config: {}, status: 'active', start_date: '2026-12-01' };
t('duration describe', () => { const d = E.describe(base, { entries: [], items: [], fields: [] }); assert.equal(d.main, '1h 05m 36s / 2h 25m 45s'); assert.equal(d.rem, '1h 20m 09s left'); assert.ok(Math.abs(d.p - 3936 / 8745) < 1e-12); });
t('number describe + over target', () => {
  const n = { kind: 'number', unit: 'pages', precision: 0, start_value: 0, current_value: 145, target_value: 320, config: {} };
  assert.equal(E.describe(n, { entries: [] }).main, '145 / 320 pages'); n.current_value = 330; assert.equal(E.describe(n, { entries: [] }).rem, '10 pages over target');
  const w = { kind: 'number', unit: 'kg', precision: 1, start_value: 80, current_value: 75, target_value: 70, config: {} };
  assert.equal(E.describe(w, { entries: [] }).p, 0.5);
});
t('parseAmount', () => {
  const sp = E.specOf({ kind: 'duration' });
  assert.deepEqual(E.parseAmount(sp, '00:18:42', 'add'), { mode: 'add', value: 1122 }); assert.deepEqual(E.parseAmount(sp, '1h', 'set'), { mode: 'set', value: 3600 });
  assert.equal(E.parseAmount(sp, '-5m', 'set').mode, 'add'); assert.ok(E.parseAmount(sp, 'zzz').error);
  const np = E.specOf({ kind: 'number', unit: 'pages' }); assert.deepEqual(E.parseAmount(np, '+25 pages'), { mode: 'add', value: 25 }); assert.ok(E.parseAmount(np, '-3', 'set').mode === 'add');
  assert.ok(E.parseAmount(np, '-3', 'set').value === -3);
  assert.ok(E.legal(np, -1)); assert.equal(E.legal(np, 0), null);
});
t('checklist weights & nesting', () => {
  const it = (id, parent, w, done, pos = 0) => ({ id, parent_id: parent, weight: w, done, position: pos, title: id });
  const c = E.checklistTree([it('a', null, 1, true, 0), it('b', null, 3, false, 1), it('b1', 'b', 1, true, 0), it('b2', 'b', 1, false, 1)]);
  assert.equal(c.total, 2); assert.equal(c.done, 1); assert.ok(Math.abs(c.p - (1 * 1 + 3 * 0.5) / 4) < 1e-12); assert.equal(c.leafTotal, 3); assert.equal(c.leafDone, 2);
});
t('streaks', () => { const s = E.streaks(new Set(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-10']), '2026-12-19'); assert.equal(s.current, 3); assert.equal(s.longest, 3); assert.equal(s.today, false); });
t('custom rules', () => {
  const fs = [{ id: 'x', start_value: 0, current_value: 120, target_value: 300, weight: 1 }, { id: 'y', start_value: 0, current_value: 3, target_value: 8, weight: 3 }];
  assert.ok(Math.abs(E.customProgress({ config: {} }, fs) - (0.4 * 1 + 0.375 * 3) / 4) < 1e-9); assert.equal(E.customProgress({ config: { rule: 'min' } }, fs), 0.375);
  assert.equal(E.customProgress({ config: { rule: 'primary', primary: 'x' } }, fs), 0.4);
});
t('bucket', () => {
  const ctx = { entries: [], items: [], fields: [] };
  assert.equal(E.bucket({ ...base, current_value: 8745 }, ctx), 'completed'); assert.equal(E.bucket({ ...base, current_value: 0 }, ctx), 'notstarted');
  assert.equal(E.bucket({ ...base, deadline: '2020-01-01' }, ctx), 'overdue'); assert.equal(E.bucket({ ...base, status: 'archived' }, ctx), 'archived');
});
console.log(n + ' test groups passed');
