// Shared UI primitives: icons, toast, dialogs, confirm, popup menu, chart tooltip.
import { esc, $, $$ } from './util.js';

const P = {
  book: '<path d="M5 4h13a1 1 0 0 1 1 1v14H6a1 1 0 0 0-1 1z"/><path d="M5 4v16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  dumbbell: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.4-1-1.4-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1.1 0-2.1-.5-2.5-1.5M12 6.5V8m0 8v1.5"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.2l-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  bolt: '<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>',
  home: '<path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
  plane: '<path d="M3 12 21 4l-5 16-4-7z"/>',
  pen: '<path d="M4 20l1-4L16 5a2 2 0 0 1 3 3L8 19z"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/>',
  moon: '<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z"/>',
  leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15"/><path d="M5 19 13 11"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  // interface
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  back: '<path d="m15 5-7 7 7 7"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', edit: '<path d="M4 20l1-4L16 5a2 2 0 0 1 3 3L8 19z"/>',
  pin: '<path d="M9 3h6l-1 6 3 3H7l3-3zM12 15v6"/>', archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  check: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/>',
  play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', indent: '<path d="M4 6h16M12 12h8M12 18h8M4 9l3 3-3 3"/>', outdent: '<path d="M4 6h16M12 12h8M12 18h8M7 9l-3 3 3 3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', cloud: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 10a4 4 0 0 1 0 8z"/>',
};
export const ICON_KEYS = ['target', 'book', 'clock', 'dumbbell', 'code', 'music', 'heart', 'coin', 'flag', 'star', 'bolt', 'home', 'plane', 'pen', 'flask', 'moon', 'leaf', 'cap'];
export const ic = (n, s = 18, cls = '') => `<svg class="ic ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || P.target}</svg>`;
export const COLORS = ['#3ecf8e', '#5aa9ff', '#ff8a3d', '#b085f5', '#f5c542', '#ff6b8a', '#2dd4bf', '#a3a3a3'];

/* toast */
let tt;
export function toast(msg, type = '') {
  const t = $('#toast'); t.textContent = msg; t.className = 'on ' + type; clearTimeout(tt); tt = setTimeout(() => t.className = '', type === 'err' ? 5000 : 2600);
}

/* dialogs */
export function dialog(html, { cls = '', onClose } = {}) {
  const d = document.createElement('dialog'); d.className = cls; d.innerHTML = html; document.body.append(d);
  const done = () => { onClose?.(); d.remove(); };
  d.addEventListener('close', done); d.addEventListener('cancel', () => { });
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('click', e => { if (e.target.closest('[data-close]')) d.close(); });
  d.showModal(); return d;
}
export function confirmBox({ title = 'Are you sure?', text = '', ok = 'Confirm', danger = false } = {}) {
  return new Promise(res => {
    let val = false;
    const d = dialog(`<h2>${esc(title)}</h2><p class="muted">${esc(text)}</p><div class="row end"><button data-close class="ghost">Cancel</button><button id="cok" class="${danger ? 'danger' : 'pri'}">${esc(ok)}</button></div>`, { cls: 'small', onClose: () => res(val) });
    $('#cok', d).onclick = () => { val = true; d.close(); }; $('#cok', d).focus();
  });
}
/* popup menu: items = [{label, icon, act, danger}] → calls cb(act) */
export function menu(anchor, items, cb) {
  $$('.menu').forEach(m => m.remove());
  const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  m.innerHTML = items.map(i => i.sep ? '<hr>' : `<button role="menuitem" data-a="${i.act}" class="${i.danger ? 'dg' : ''}">${ic(i.icon || 'more', 15)}<span>${esc(i.label)}</span></button>`).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  m.style.top = (r.bottom + h + 12 > innerHeight && r.top > h ? r.top - h - 4 : r.bottom + 4) + 'px';
  const close = () => { m.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', esck, true); };
  const away = e => { if (!m.contains(e.target)) close(); }, esck = e => { if (e.key === 'Escape') close(); };
  setTimeout(() => { addEventListener('pointerdown', away, true); addEventListener('keydown', esck, true); });
  m.onclick = e => { const b = e.target.closest('[data-a]'); if (b) { close(); cb(b.dataset.a); } };
  m.querySelector('button')?.focus();
}
/* chart tooltip (any element with data-tip) */
export function initTips() {
  const tip = document.createElement('div'); tip.id = 'tip'; document.body.append(tip);
  const show = (e, el) => { tip.textContent = el.dataset.tip; tip.classList.add('on'); const w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, e.clientX - w / 2)) + 'px'; tip.style.top = Math.max(6, e.clientY - tip.offsetHeight - 14) + 'px'; };
  document.addEventListener('pointermove', e => { const el = e.target.closest?.('[data-tip]'); el ? show(e, el) : tip.classList.remove('on'); });
  document.addEventListener('pointerdown', e => { const el = e.target.closest?.('[data-tip]'); el ? show(e, el) : tip.classList.remove('on'); });
  document.addEventListener('scroll', () => tip.classList.remove('on'), true);
}
export const typing = root => { const a = document.activeElement; return !!a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };

export function applyTheme(mode = 'dark') {
  const eff = mode === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : mode;
  document.documentElement.dataset.theme = eff; localStorage.setItem('shinpo:theme', mode);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', eff === 'light' ? '#f4f4f1' : '#171717');
}
