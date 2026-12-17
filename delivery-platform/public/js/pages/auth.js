import { api, auth } from '../api.js';
import { html, icon, toast, formData } from '../ui.js';

const DEMO = [
  ['Admin', 'admin@northwind.demo'], ['Dispatcher', 'dispatch@northwind.demo'], ['Driver', 'driver@northwind.demo'],
  ['Shipper', 'shipper@northwind.demo'], ['Receiver', 'receiver@northwind.demo'], ['Other company (admin)', 'admin@summit.demo'],
];

export async function render(root, mode) {
  const presets = mode === 'signup' ? (await api('/presets')).presets : [];
  root.innerHTML = String(html`
  <div class="auth">
    <section class="auth-hero">
      <div class="logo-line"><span class="brand-mark">S</span> ShipDesk</div>
      <div>
        <h1>Paperless Bills of Lading, live tracking and proof of delivery.</h1>
        <p style="opacity:.85;max-width:480px">One platform for any company that moves goods — configured to your paperwork, your workflow and your brand.</p>
        <ul>
          <li>${icon('file')} Enter shipment details once — Shipper, Receiver and Carrier copies are generated automatically.</li>
          <li>${icon('pen')} Signatures captured on phone, tablet or computer with date, time and GPS.</li>
          <li>${icon('truck')} Drivers update statuses from their phones. Every change is time-stamped.</li>
          <li>${icon('settings')} Your fields, statuses, document layout, colours and logo.</li>
        </ul>
      </div>
      <small style="opacity:.6">© ${new Date().getFullYear()} ShipDesk</small>
    </section>
    <section class="auth-form">
      ${mode === 'signup' ? html`
      <form id="f">
        <div><h2 style="font-size:1.5rem">Create your company workspace</h2><p class="muted">Takes one minute. You can customise everything later.</p></div>
        <label class="field"><span>Company name</span><input class="input" name="companyName" required></label>
        <div class="field"><span>Your industry (starting template)</span>
          <div class="presets">${presets.map((p, i) => html`<label class="preset"><input type="radio" name="industry" value="${p.key}" ${i === 0 ? 'checked' : ''}><span><b>${p.label}</b><small>${p.description}</small></span></label>`)}</div>
        </div>
        <div class="grid grid-2"><label class="field"><span>Your name</span><input class="input" name="name" required autocomplete="name"></label>
        <label class="field"><span>Work email</span><input class="input" name="email" type="email" required autocomplete="email"></label></div>
        <label class="field"><span>Password (8+ characters)</span><input class="input" name="password" type="password" minlength="8" required autocomplete="new-password"></label>
        <button class="btn btn-primary btn-lg">Create workspace</button>
        <p class="muted small">Already have an account? <a href="#/login">Sign in</a></p>
      </form>` : html`
      <form id="f">
        <div><h2 style="font-size:1.5rem">Sign in</h2><p class="muted">Welcome back.</p></div>
        <label class="field"><span>Email</span><input class="input" name="email" type="email" required autocomplete="username"></label>
        <label class="field"><span>Password</span><input class="input" name="password" type="password" required autocomplete="current-password"></label>
        <button class="btn btn-primary btn-lg">Sign in</button>
        <p class="muted small">New company? <a href="#/signup">Create a workspace</a></p>
        <div class="demo-box"><b>Demo accounts</b> (password <code>demo1234</code>)<br>
          ${DEMO.map(([l, e], i) => html`${i ? ' · ' : ''}<button type="button" data-email="${e}">${l}</button>`)}</div>
      </form>`}
    </section>
  </div>`);
  const f = root.querySelector('#f');
  root.querySelectorAll('[data-email]').forEach((b) => { b.onclick = () => { f.email.value = b.dataset.email; f.password.value = 'demo1234'; f.requestSubmit(); }; });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('.btn-primary'); btn.disabled = true;
    try {
      const res = await api(mode === 'signup' ? '/auth/signup' : '/auth/login', { method: 'POST', body: formData(f) });
      auth.set(res.token);
      location.hash = mode === 'signup' ? '#/settings' : '#/';
      location.reload();
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  };
}
