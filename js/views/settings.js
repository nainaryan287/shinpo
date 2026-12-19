import * as store from '../store.js';
import * as A from '../actions.js';
import { $, esc, download, todayKey, uid } from '../util.js';
import { ic, toast, confirmBox, dialog, COLORS, applyTheme } from '../ui.js';
import { APP_VERSION } from '../config.js';

export function render(root, ctx) {
  const set = store.settings(), pr = store.profile(), cats = store.all('categories').sort((a, b) => a.position - b.position), st = store.status;
  const user = ctx.user, ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  root.innerHTML = `<h1 class="ptitle">Settings</h1>
  <section class="panel"><div class="ph"><b>Profile</b></div>
    <form id="pf" class="grid2"><div class="fld"><label>Display name</label><input name="n" maxlength="60" value="${esc(pr?.display_name || '')}" placeholder="Your name"></div><div class="fld"><label>Email</label><input value="${esc(user.email || '')}" readonly></div><div><button class="pri">Save profile</button></div></form></section>
  <section class="panel"><div class="ph"><b>Appearance &amp; preferences</b></div><div class="grid3">
    <div class="fld"><label>Theme</label><select id="th"><option value="dark" ${set.theme === 'dark' ? 'selected' : ''}>Dark</option><option value="light" ${set.theme === 'light' ? 'selected' : ''}>Light</option><option value="system" ${set.theme === 'system' ? 'selected' : ''}>Match device</option></select></div>
    <div class="fld"><label>Week starts on</label><select id="ws"><option value="1" ${set.week_start === 1 ? 'selected' : ''}>Monday</option><option value="0" ${set.week_start === 0 ? 'selected' : ''}>Sunday</option><option value="6" ${set.week_start === 6 ? 'selected' : ''}>Saturday</option></select></div>
    <div class="fld"><label>Tracker layout</label><select id="vw"><option value="grid" ${set.view !== 'list' ? 'selected' : ''}>Grid</option><option value="list" ${set.view === 'list' ? 'selected' : ''}>List</option></select></div></div></section>
  <section class="panel"><div class="ph"><b>Categories</b><button data-a="addcat">${ic('plus', 14)} Add</button></div>
    <ul class="catl">${cats.map(c => `<li data-id="${c.id}"><input type="color" value="${c.color}" data-k="color" aria-label="Colour of ${esc(c.name)}"><input data-k="name" value="${esc(c.name)}" maxlength="40" aria-label="Category name"><span class="muted small">${store.all('trackers').filter(t => t.category_id === c.id).length} trackers</span><button class="ghost sm" data-a="delcat" aria-label="Delete ${esc(c.name)}">${ic('trash', 15)}</button></li>`).join('') || '<li class="muted small">No categories yet. Create them here or while creating a tracker.</li>'}</ul></section>
  <section class="panel"><div class="ph"><b>Data</b></div><p class="muted small">Backups contain every tracker, entry, checklist item and category. Restoring merges into your account (same IDs are overwritten).</p>
    <div class="row"><button data-a="json">${ic('archive', 15)} Export JSON backup</button><button data-a="restore">Restore from JSON…</button><button data-a="csvt">Trackers CSV</button><button data-a="csve">Activity CSV</button></div><input type="file" id="rf" accept="application/json,.json" hidden></section>
  <section class="panel"><div class="ph"><b>Sync</b><span class="chip ${st.state === 'ok' ? 'ok' : st.state === 'idle' ? '' : 'off'}">${esc(st.state)}</span></div>
    <p class="muted small">${st.pending ? `${st.pending} change(s) waiting to upload. ` : 'Everything is uploaded. '}${st.failed ? `${st.failed} change(s) were rejected by the server and replaced by the server version. ` : ''}${st.last ? 'Last sync ' + new Date(st.last).toLocaleTimeString() + '.' : ''}${st.error ? ` Last error: ${esc(st.error)}` : ''}</p><div class="row"><button data-a="sync">Sync now</button></div></section>
  <section class="panel"><div class="ph"><b>Install</b></div>
    <p class="muted small">${standalone ? 'You are running the installed app.' : ios ? 'On iPhone: open this page in <b>Safari</b> → <b>Share</b> → <b>Add to Home Screen</b>.' : 'Use your browser’s “Install app” option, or the button below when available.'}</p>
    <div class="row"><button class="pri" id="inst" hidden>Install app</button></div></section>
  <section class="panel"><div class="ph"><b>Account</b></div><p class="muted small">Signed in as <b>${esc(user.email || '')}</b></p>
    <div class="row"><button data-a="pw">Change password</button><button data-a="email">Change email</button><button data-a="out">Sign out</button></div>
    <hr><p class="muted small">Danger zone</p><div class="row"><button class="danger ghost" data-a="wipe">Delete all my data…</button><button class="danger ghost" data-a="delacc">Delete my account…</button></div></section>
  <p class="muted small ctr">進歩 Shinpo v${APP_VERSION} · data stored in your private Supabase project</p>`;

  if (window.__bip) { const b = $('#inst', root); b.hidden = false; b.onclick = async () => { window.__bip.prompt(); await window.__bip.userChoice; window.__bip = null; b.hidden = true; }; }
  $('#pf', root).onsubmit = e => { e.preventDefault(); store.saveProfile({ display_name: e.target.n.value.trim() }); toast('Profile saved'); };
  root.onchange = e => {
    const id = e.target.id;
    if (id === 'th') { store.saveProfile({}, { theme: e.target.value }); applyTheme(e.target.value); }
    else if (id === 'ws') store.saveProfile({}, { week_start: +e.target.value });
    else if (id === 'vw') store.saveProfile({}, { view: e.target.value });
    else if (id === 'rf') restore(e.target.files[0]);
    else { const li = e.target.closest('li[data-id]'); if (li && e.target.dataset.k) { const c = store.get('categories', li.dataset.id), v = e.target.value.trim(); if (e.target.dataset.k === 'name' && !v) { e.target.value = c.name; return; } store.put('categories', { ...c, [e.target.dataset.k]: v }); } }
  };
  root.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
    if (a === 'addcat') return catDialog();
    if (a === 'delcat') { const c = store.get('categories', b.closest('li').dataset.id); if (await confirmBox({ title: `Delete “${c.name}”?`, text: 'Trackers in it become uncategorised.', ok: 'Delete', danger: true })) store.remove('categories', c.id); }
    if (a === 'json') { download(`shinpo-backup-${todayKey()}.json`, JSON.stringify(store.exportAll(), null, 2)); toast('Backup exported'); }
    if (a === 'csvt') download(`shinpo-trackers-${todayKey()}.csv`, store.trackersCsv(), 'text/csv');
    if (a === 'csve') download(`shinpo-activity-${todayKey()}.csv`, store.entriesCsv(), 'text/csv');
    if (a === 'restore') $('#rf', root).click();
    if (a === 'sync') { await store.sync(); toast(store.status.state === 'ok' ? 'Synced' : 'Sync problem: ' + (store.status.error || store.status.state), store.status.state === 'ok' ? '' : 'err'); }
    if (a === 'out') ctx.signOut();
    if (a === 'pw') pwDialog(); if (a === 'email') emailDialog();
    if (a === 'wipe' && await confirmBox({ title: 'Delete all your data?', text: 'Every tracker, entry and category is removed from this device and the cloud. Export a backup first if unsure.', ok: 'Delete everything', danger: true })) { await store.wipeAll(); toast('All data deleted'); }
    if (a === 'delacc' && await confirmBox({ title: 'Delete your account?', text: 'Your login and all data are permanently removed. This can’t be undone.', ok: 'Delete account', danger: true })) {
      await store.flush(); const { error } = await store.sb.rpc('delete_my_account'); if (error) return toast('Couldn’t delete account: ' + error.message, 'err'); localStorage.removeItem('shinpo:v1:' + user.id); await ctx.signOut(); toast('Account deleted'); }
  };
}
async function restore(file) {
  if (!file) return;
  try { const j = JSON.parse(await file.text()), n = store.importAll(j); toast(`Restored ${n} records`); } catch (e) { toast(e.message || 'Could not read that file', 'err'); }
}
function catDialog() {
  const d = dialog(`<form id="cf"><div class="dh"><h2>New category</h2></div><div class="dbody"><div class="fld"><label>Name</label><input name="n" maxlength="40" required></div><div class="swatches">${COLORS.map((c, i) => `<label class="sw"><input type="radio" name="c" value="${c}" ${i === 0 ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</div></div><div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Add</button></div></form>`, { cls: 'small' });
  $('input', d).focus(); $('#cf', d).onsubmit = e => { e.preventDefault(); if (e.target.n.value.trim()) { A.ensureCategory(e.target.n.value, e.target.c.value); d.close(); } };
}
export function pwDialog(recovery = false) {
  const d = dialog(`<form id="pw"><div class="dh"><h2>${recovery ? 'Set a new password' : 'Change password'}</h2></div><div class="dbody"><div class="fld"><label>New password</label><input type="password" name="p" minlength="6" autocomplete="new-password" required></div><div class="fld"><label>Repeat</label><input type="password" name="q" minlength="6" autocomplete="new-password" required></div><p class="err" id="pe" role="alert"></p></div><div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Update</button></div></form>`, { cls: 'small' });
  $('#pw', d).onsubmit = async e => { e.preventDefault(); const f = e.target; if (f.p.value.length < 6) return $('#pe', d).textContent = 'Use at least 6 characters.'; if (f.p.value !== f.q.value) return $('#pe', d).textContent = 'Passwords don’t match.';
    const { error } = await store.sb.auth.updateUser({ password: f.p.value }); if (error) return $('#pe', d).textContent = error.message; d.close(); toast('Password updated'); if (recovery) history.replaceState(null, '', location.pathname + '#/'); };
}
function emailDialog() {
  const d = dialog(`<form id="em"><div class="dh"><h2>Change email</h2></div><div class="dbody"><div class="fld"><label>New email</label><input type="email" name="e" required autocomplete="email"></div><p class="muted small">Supabase sends a confirmation link to the new address.</p><p class="err" id="ee" role="alert"></p></div><div class="dfoot"><button type="button" class="ghost" data-close>Cancel</button><button class="pri">Send link</button></div></form>`, { cls: 'small' });
  $('#em', d).onsubmit = async e => { e.preventDefault(); const { error } = await store.sb.auth.updateUser({ email: e.target.e.value.trim() }, { emailRedirectTo: location.origin + location.pathname }); if (error) return $('#ee', d).textContent = error.message; d.close(); toast('Check your inbox to confirm'); };
}
