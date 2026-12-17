import { api } from '../api.js';
import { html, icon, modal, toast, formData } from '../ui.js';
import { setHeader, store, can } from '../app.js';

const ROLE_HELP = {
  admin: 'Full access: settings, employees, documents, reports and customisation.',
  dispatcher: 'Creates shipments, assigns drivers and manages deliveries.',
  driver: 'Sees assigned deliveries, updates statuses, collects signatures and photos.',
  shipper: 'Portal access to shipments sent by their company. Can sign as shipper.',
  receiver: 'Portal access to deliveries to their company. Can sign for received goods.',
};

export async function render(el) {
  const manage = can('users.manage');
  setHeader('Team & portal users', manage ? html`<button class="btn btn-primary" id="add">${icon('plus')}<span>Add user</span></button>` : '');
  const [{ users }, contacts] = await Promise.all([api('/users'), can('contacts.manage') ? api('/contacts').then((r) => r.contacts) : []]);
  const roles = Object.keys(ROLE_HELP);
  el.innerHTML = String(html`${roles.map((r) => {
    const list = users.filter((u) => u.role === r);
    if (!list.length && !manage) return '';
    return html`<section class="card"><div class="card-head"><h3>${store.roleLabels[r]} <span class="muted small">(${list.length})</span></h3></div>
      <p class="muted small">${ROLE_HELP[r]}</p>
      ${list.length ? html`<div class="table-wrap"><table class="table"><tbody>${list.map((u) => html`<tr class="${manage ? 'click' : ''}" data-id="${u.id}">
        <td><b>${u.name}</b>${!u.active ? html` <span class="tag tag-err">Inactive</span>` : ''}<div class="muted small">${u.email}</div></td>
        <td class="hide-mobile">${u.phone}</td>
        <td>${r === 'driver' ? [u.carrier_name, u.vehicle].filter(Boolean).join(' · ') : ['shipper', 'receiver'].includes(r) ? contacts.find((c) => c.id === u.contact_id)?.name || '' : ''}</td></tr>`)}</tbody></table></div>` : ''}
    </section>`;
  })}`);
  const edit = (u = { role: 'driver', active: true }) => {
    const m = modal({ title: u.id ? `Edit ${u.name}` : 'Add user', body: html`<form class="stack">
      <div class="form-grid">
        <label class="field span-all"><span>Role</span><select class="input" name="role">${roles.map((r) => html`<option value="${r}" ${u.role === r ? 'selected' : ''}>${store.roleLabels[r]}</option>`)}</select></label>
        <label class="field"><span class="req">Full name</span><input class="input" name="name" value="${u.name || ''}" required></label>
        <label class="field"><span class="req">Email (login)</span><input class="input" type="email" name="email" value="${u.email || ''}" required></label>
        <label class="field"><span>Phone</span><input class="input" name="phone" value="${u.phone || ''}"></label>
        <label class="field"><span class="${u.id ? '' : 'req'}">${u.id ? 'Reset password' : 'Temporary password'}</span><input class="input" name="password" type="text" minlength="8" ${u.id ? 'placeholder="Leave blank to keep"' : 'required'}></label>
        <label class="field" data-for="driver"><span>Carrier company</span><input class="input" name="carrier_name" value="${u.carrier_name || store.settings.branding.name}"></label>
        <label class="field" data-for="driver"><span>Default truck / unit</span><input class="input" name="vehicle" value="${u.vehicle || ''}"></label>
        <label class="field span-all" data-for="portal"><span class="req">Linked company (address book)</span><select class="input" name="contact_id"><option value="">Choose…</option>${contacts.map((c) => html`<option value="${c.id}" ${u.contact_id === c.id ? 'selected' : ''}>${c.name}${c.city ? ` — ${c.city}` : ''}</option>`)}</select>
          <small class="muted">They will only see shipments where this company is the shipper / receiver.</small></label>
        ${u.id ? html`<label class="field field-check span-all" style="padding-top:0"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}><span>Active (can sign in)</span></label>` : ''}
      </div>
      <p class="muted small" data-help></p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary">Save</button></div></form>` });
    const f = m.el.querySelector('form');
    const sync = () => {
      const r = f.role.value;
      m.el.querySelectorAll('[data-for=driver]').forEach((x) => { x.style.display = r === 'driver' ? '' : 'none'; });
      m.el.querySelector('[data-for=portal]').style.display = ['shipper', 'receiver'].includes(r) ? '' : 'none';
      m.el.querySelector('[data-help]').textContent = ROLE_HELP[r];
    };
    f.role.onchange = sync; sync();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = formData(f);
      if (u.id && !body.password) delete body.password;
      try { await api(u.id ? `/users/${u.id}` : '/users', { method: u.id ? 'PUT' : 'POST', body }); m.close(); toast('Saved'); render(el); } catch (err) { toast(err.message, 'err'); }
    };
  };
  if (manage) {
    document.getElementById('add').onclick = () => edit();
    el.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => edit(users.find((u) => String(u.id) === tr.dataset.id)); });
  }
}
