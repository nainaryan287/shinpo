// Pure helpers: DOM, formatting, durations, numbers, dates. No app state here.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => globalThis.crypto?.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : r & 3 | 8).toString(16); });
export const pad = (n, l = 2) => String(n).padStart(l, '0');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const iso = (ms = Date.now()) => new Date(ms).toISOString();
export const ts = v => typeof v === 'number' ? v : Date.parse(v);
/** Kill binary-float noise (0.1+0.2 → 0.3). Values are kept to 6 decimals. */
export const r6 = v => { const x = Math.round(Math.abs(v) * 1e6 + 1e-9) / 1e6; return v < 0 ? -x : x; };
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ───────────── durations (stored as integer seconds) ───────────── */
const UNIT = { d: 86400, h: 3600, m: 60, s: 1 };
/** Accepts "1h 05m 36s", "1h5m", "01:05:36", "25:30" (mm:ss), "90" (seconds), "1.5h", "-18m". Returns integer seconds or null. */
export function parseDuration(input) {
  if (input == null) return null;
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  let sign = 1;
  if (s[0] === '-' || s[0] === '−') { sign = -1; s = s.slice(1).trim(); } else if (s[0] === '+') s = s.slice(1).trim();
  let total;
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s)) {
    const p = s.split(':').map(Number);
    if (p.length === 2) { if (p[1] >= 60) return null; total = p[0] * 60 + p[1]; }
    else { if (p[1] >= 60 || p[2] >= 60) return null; total = p[0] * 3600 + p[1] * 60 + p[2]; }
  } else if (/^\d+(\.\d+)?$/.test(s)) total = parseFloat(s);
  else {
    const re = /(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/g;
    let any = false; total = 0;
    const rest = s.replace(re, (_, n, u) => { any = true; total += parseFloat(n) * UNIT[u[0]]; return ' '; });
    if (!any || rest.replace(/[\s,]|and/g, '')) return null;
  }
  return sign * Math.round(total);
}
export const splitHMS = sec => { sec = Math.abs(Math.round(sec)); return { h: Math.floor(sec / 3600), m: Math.floor(sec % 3600 / 60), s: sec % 60 }; };
/** "1h 05m 36s", "18m 42s", "25h", "0s". secs:false drops seconds ("4h 35m"). Hours are never wrapped at 24. */
export function fmtDur(sec, { secs = true } = {}) {
  if (sec == null || Number.isNaN(+sec)) return '—';
  sec = Math.round(sec);
  const neg = sec < 0, { h, m, s } = splitHMS(sec), out = [];
  if (!secs && sec !== 0 && Math.abs(sec) < 60) return (neg ? '−' : '') + '<1m';
  if (h) out.push(h + 'h');
  const showS = secs && (s > 0 || (!h && !m));
  if (m || (h && showS && s)) out.push((h ? pad(m) : m) + 'm');
  else if (!h && !secs) out.push('0m');
  if (showS) out.push(((h || m) ? pad(s) : s) + 's');
  return (neg ? '−' : '') + out.join(' ');
}
export const fmtClock = sec => { const { h, m, s } = splitHMS(sec); return `${pad(h)}:${pad(m)}:${pad(s)}`; };

/* ───────────── numbers ───────────── */
const nf = {};
export const fmtNum = (v, p = 0) => (nf[p] ??= new Intl.NumberFormat(undefined, { minimumFractionDigits: p, maximumFractionDigits: p })).format(v === 0 ? 0 : v);
/** "+25", "-3.5", "1,250.5", "25 pages" → {value, signed}. Null when unreadable. */
export function parseNumber(str) {
  if (str == null) return null;
  const m = String(str).trim().replace(/,/g, '').replace('−', '-').match(/^([+-])?\s*(\d*\.?\d+)(?:\s*[a-zA-Z%/ ]*)?$/);
  if (!m) return null;
  const v = parseFloat(m[2]);
  return { value: m[1] === '-' ? -v : v, signed: !!m[1] };
}

/* ───────────── dates (local-time day keys: YYYY-MM-DD) ───────────── */
export const dayKey = x => { const d = x instanceof Date ? x : new Date(x); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const todayKey = () => dayKey(new Date());
export const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
const utcOf = k => { const d = parseKey(k); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
export const diffDays = (a, b) => Math.round((utcOf(b) - utcOf(a)) / 864e5);
export const fmtDate = (k, o = { day: 'numeric', month: 'short', year: 'numeric' }) => k ? parseKey(k).toLocaleDateString(undefined, o) : '—';
export const fmtShort = k => fmtDate(k, { day: 'numeric', month: 'short' });
export const fmtDateTime = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtTime = t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export const toLocalInput = t => { const d = new Date(t); return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fromLocalInput = s => { const t = new Date(s).getTime(); return Number.isNaN(t) ? null : t; };
export const noonOf = k => parseKey(k).getTime() + 12 * 3600e3;
export const weekStartKey = (k, startDay = 1) => { const d = parseKey(k); const diff = (d.getDay() - startDay + 7) % 7; d.setDate(d.getDate() - diff); return dayKey(d); };
export const plural = (n, w, p = w + 's') => `${fmtNum(n)} ${Math.abs(n) === 1 ? w : p}`;
export function ago(t) {
  const s = (Date.now() - ts(t)) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'; if (s < 604800) return Math.floor(s / 86400) + 'd ago';
  return fmtDate(dayKey(ts(t)));
}
export function download(name, text, mime = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
