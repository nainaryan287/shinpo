import { sb } from '../store.js';
import { $, esc } from '../util.js';

const redirect = () => location.origin + location.pathname;
export function showAuth(note = '') {
  const el = $('#auth'); el.hidden = false; let mode = 'in';
  const draw = (msg = note, err = false) => {
    el.innerHTML = `<form id="authf" class="panel authbox" novalidate>
      <div class="logo"><img src="icons/favicon.svg" width="52" height="52" alt=""></div>
      <h1>進歩 <span class="muted">Shinpo</span></h1><p class="muted">${mode === 'up' ? 'Create your account to start tracking.' : mode === 'reset' ? 'We’ll email you a link to reset your password.' : 'Track anything. Synced across your devices.'}</p>
      <input id="em" type="email" placeholder="Email" autocomplete="email" required aria-label="Email">
      ${mode === 'reset' ? '' : `<input id="pw" type="password" placeholder="Password (min 6 characters)" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" minlength="6" required aria-label="Password">`}
      <button class="pri" type="submit" id="go">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      ${mode === 'in' ? '<button type="button" class="ghost" data-m="up">Create account</button><button type="button" class="link" data-m="reset">Forgot password?</button>' : '<button type="button" class="ghost" data-m="in">← Back to sign in</button>'}
      <p id="autherr" class="${err ? 'err' : 'muted'}" role="status" aria-live="polite">${esc(msg)}</p></form>`;
    $('#em', el).focus();
  };
  draw();
  el.onclick = e => { const m = e.target.closest('[data-m]'); if (m) { mode = m.dataset.m; draw(''); } };
  el.onsubmit = async e => {
    e.preventDefault(); const email = $('#em', el).value.trim(), pw = $('#pw', el)?.value || '', go = $('#go', el); const say = (m, err = true) => { $('#autherr', el).textContent = m; $('#autherr', el).className = err ? 'err' : 'muted'; };
    if (!/^\S+@\S+\.\S+$/.test(email)) return say('Enter a valid email address.');
    if (mode !== 'reset' && pw.length < 6) return say('Password must be at least 6 characters.');
    if (!navigator.onLine) return say('You’re offline — connect to sign in.');
    go.disabled = true; go.textContent = 'Please wait…';
    try {
      if (mode === 'in') { const { error } = await sb.auth.signInWithPassword({ email, password: pw }); if (error) throw error; }
      else if (mode === 'up') { const { data, error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: redirect() } }); if (error) throw error;
        if (!data.session) { say(data.user?.identities?.length === 0 ? 'An account with this email already exists — sign in instead.' : 'Check your inbox and confirm your email, then sign in.', data.user?.identities?.length === 0); } }
      else { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirect() }); if (error) throw error; say('If that account exists, a reset link is on its way.', false); }
    } catch (err) { say(/Invalid login/i.test(err.message) ? 'Wrong email or password.' : /not confirmed/i.test(err.message) ? 'Please confirm your email first (check your inbox).' : err.message); }
    finally { const g = $('#go', el); if (g) { g.disabled = false; g.textContent = mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'; } }
  };
}
export const hideAuth = () => { const el = $('#auth'); el.hidden = true; el.innerHTML = ''; };
