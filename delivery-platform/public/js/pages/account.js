import { api, auth } from '../api.js';
import { html, toast, formData } from '../ui.js';
import { setHeader, store } from '../app.js';

export async function render(el) {
  setHeader('My account');
  const u = store.me;
  el.innerHTML = String(html`<div class="grid grid-2">
    <section class="card"><h3>Profile</h3><dl class="kv"><dt>Name</dt><dd>${u.name}</dd><dt>Email</dt><dd>${u.email}</dd><dt>Role</dt><dd>${store.roleLabels[u.role]}</dd><dt>Company</dt><dd>${store.company.name}</dd></dl></section>
    <section class="card"><h3>Change password</h3><form id="pw" class="stack">
      <label class="field"><span>Current password</span><input class="input" type="password" name="current" required autocomplete="current-password"></label>
      <label class="field"><span>New password</span><input class="input" type="password" name="next" minlength="8" required autocomplete="new-password"></label>
      <button class="btn btn-primary">Update password</button></form></section></div>`);
  el.querySelector('#pw').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/auth/password', { method: 'POST', body: formData(e.target) }); auth.set(r.token); e.target.reset(); toast('Password updated'); } catch (err) { toast(err.message, 'err'); }
  };
}
