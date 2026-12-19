// Bootstrap: auth, hash router, shell, sync status, PWA registration.
import * as store from './store.js';
import { $, $$ } from './util.js';
import { ic, toast, initTips, typing, applyTheme, confirmBox } from './ui.js';
import { showAuth, hideAuth } from './views/auth.js';
import * as dashboard from './views/dashboard.js';
import * as detail from './views/detail.js';
import * as analytics from './views/analytics.js';
import * as historyView from './views/history.js';
import * as settings from './views/settings.js';
import { openTrackerForm } from './views/form.js';
import { pwDialog } from './views/settings.js';

const { sb } = store;
const view = $('#view');
let user = null, cleanup = null, raf = 0, deferred = false;
const ROUTES = { '': ['Trackers', dashboard], analytics: ['Analytics', analytics], history: ['History', historyView], settings: ['Settings', settings] };
const NAV = [['', 'home', 'Home'], ['analytics', 'chart', 'Analytics'], ['history', 'history', 'History'], ['settings', 'gear', 'Settings']];

applyTheme(localStorage.getItem('shinpo:theme') || 'dark');
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => store.settings().theme === 'system' && applyTheme('system'));
addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__bip = e; });

function drawShell() {
  const link = (r, i, l, s) => `<a href="#/${r}" data-r="${r}">${ic(i, s)}<span>${l}</span></a>`;
  $('#nav').innerHTML = NAV.map(([r, i, l]) => link(r, i, l, 17)).join('');
  $('#tabbar').innerHTML = NAV.slice(0, 2).map(([r, i, l]) => link(r, i, l, 22)).join('') + `<button class="fab" data-new aria-label="New tracker">${ic('plus', 24)}</button>` + NAV.slice(2).map(([r, i, l]) => link(r, i, l, 22)).join('');
}
function route() {
  if (!user) return;
  const h = location.hash;
  if (h && !h.startsWith('#/')) return;                 // Supabase auth fragments (#access_token=…) are not routes
  const [name = '', arg] = h.slice(2).split('/');
  cleanup?.(); cleanup = null;
  view.onclick = view.onchange = view.oninput = view.onsubmit = view.onkeydown = null;
  let c, key = ROUTES[name] ? name : '';
  if (name === 't' && arg) { c = detail.render(view, arg); document.title = '進歩 Shinpo'; }
  else { const [title, mod] = ROUTES[key]; c = mod.render(view, { user, signOut }); document.title = (key ? title + ' · ' : '') + '進歩 Shinpo'; }
  cleanup = typeof c === 'function' ? c : null;
  $$('[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === key));
}
function refresh() { const y = scrollY; route(); scrollTo(0, y); }
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

/* store changes → re-render. Remote pulls never clobber a field the user is typing in. */
store.on(src => {
  if (!user) return;
  applyTheme(store.settings().theme);
  if (src === 'remote' && typing(view)) { deferred = true; return; }
  cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh);
});
view.addEventListener('focusout', () => setTimeout(() => { if (deferred && !typing(view)) { deferred = false; refresh(); } }, 80));

store.onStatus(s => {
  const chip = $('#st'); if (!chip) return;
  const m = s.state === 'offline' ? ['Offline', 'off'] : s.state === 'syncing' ? ['Syncing…', ''] : s.state === 'error' ? ['Sync error', 'off'] : s.pending ? [`${s.pending} pending`, 'off'] : s.state === 'ok' ? ['Synced', 'ok'] : ['Local', ''];
  chip.textContent = m[0]; chip.className = 'chip ' + m[1]; chip.title = s.error || 'Tap to sync now';
});
$('#st').onclick = () => store.sync();
document.addEventListener('click', e => { if (e.target.closest('[data-new]')) openTrackerForm(); });
addEventListener('keydown', e => { if (e.altKey && e.key.toLowerCase() === 'n' && user && !document.querySelector('dialog[open]')) { e.preventDefault(); openTrackerForm(); } });

/* ───────── auth lifecycle ───────── */
async function start(u) {
  if (user?.id === u.id) { user = { ...user, ...u }; return; }
  user = { id: u.id, email: u.email };
  localStorage.setItem('shinpo:last', JSON.stringify(user));
  store.load(user.id); hideAuth(); $('#app').hidden = false; drawShell();
  if (!location.hash.startsWith('#/')) history.replaceState(null, '', location.pathname + '#/');
  route(); store.startSync();
  setTimeout(() => { if (user && !store.profile() && store.status.state === 'ok') store.saveProfile({ display_name: '' }); }, 4000);
}
function stop() { cleanup?.(); cleanup = null; user = null; store.unload(); $('#app').hidden = true; view.innerHTML = ''; }
async function signOut() {
  await store.flush();
  if (store.status.pending && !(await confirmBox({ title: 'Unsynced changes', text: `${store.status.pending} change(s) haven’t reached the cloud yet. They stay on this device and upload next time you sign in. Sign out anyway?`, ok: 'Sign out' }))) return;
  const id = user?.id, pending = store.status.pending;
  await sb.auth.signOut(); stop(); if (id && !pending) localStorage.removeItem('shinpo:v1:' + id); localStorage.removeItem('shinpo:last'); showAuth();
}
sb.auth.onAuthStateChange((ev, sess) => setTimeout(async () => {   // never await supabase calls inside this callback
  if (ev === 'SIGNED_OUT' && user) { stop(); showAuth(); }
  else if (sess?.user && ['SIGNED_IN', 'INITIAL_SESSION', 'TOKEN_REFRESHED', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(ev)) {
    await start(sess.user);
    if (ev === 'PASSWORD_RECOVERY') pwDialog(true);
  }
}, 0));

(async function boot() {
  initTips();
  let sess = null; try { sess = (await sb.auth.getSession()).data.session; } catch { /* offline with an unreadable token */ }
  if (sess?.user) await start(sess.user);
  else {
    const last = (() => { try { return JSON.parse(localStorage.getItem('shinpo:last')); } catch { return null; } })();
    if (last && !navigator.onLine) { await start(last); toast('Offline — showing your saved data'); }
    else if (!user) showAuth();
  }
})();

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(e => console.warn('SW', e)));
