import { api } from '../api.js';
import { html, icon, modal, toast, confirmDialog, formData, $ } from '../ui.js';
import { setHeader } from '../app.js';

const FIELDS = [['name', 'Company / name', 'span-2', true], ['contact_name', 'Contact person'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Street address', 'span-2'],
  ['city', 'City'], ['region', 'Province / State'], ['postal', 'Postal / ZIP'], ['country', 'Country']];
const KIND = { shipper: 'Shipper', receiver: 'Receiver', both: 'Shipper & receiver' };

export async function render(el) {
  setHeader('Address book', html`<button class="btn btn-primary" id="add">${icon('plus')}<span>Add contact</span></button>`);
  let q = '';
  const load = async () => {
    const { contacts } = await api(`/contacts?q=${encodeURIComponent(q)}`);
    $('#list', el).innerHTML = String(contacts.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Type</th><th class="hide-mobile">Contact</th><th>Location</th></tr></thead>
      <tbody>${contacts.map((c) => html`<tr class="click" data-id="${c.id}"><td><b>${c.name}</b></td><td><span class="tag">${KIND[c.kind]}</span></td>
        <td class="hide-mobile">${c.contact_name}${c.phone ? html`<div class="muted small">${c.phone}</div>` : ''}</td><td>${[c.city, c.region].filter(Boolean).join(', ')}</td></tr>`)}</tbody></table></div>`
      : html`<div class="empty"><p>No contacts yet. Saved shippers and receivers make new shipments one click.</p></div>`);
    el.querySelectorAll('tr[data-id]').forEach((tr) => { tr.onclick = () => edit(contacts.find((c) => String(c.id) === tr.dataset.id)); });
  };
  const edit = (c = { kind: 'both', country: 'Canada' }) => {
    const m = modal({ title: c.id ? 'Edit contact' : 'New contact', wide: true, body: html`<form class="stack">
      <div class="form-grid">
        <label class="field"><span>Type</span><select class="input" name="kind">${Object.entries(KIND).map(([k, v]) => html`<option value="${k}" ${c.kind === k ? 'selected' : ''}>${v}</option>`)}</select></label>
        ${FIELDS.map(([k, l, cls, req]) => html`<label class="field ${cls || ''}"><span class="${req ? 'req' : ''}">${l}</span><input class="input" name="${k}" value="${c[k] || ''}" ${req ? 'required' : ''}></label>`)}
        <label class="field span-all"><span>Notes</span><textarea class="input" name="notes" rows="2">${c.notes || ''}</textarea></label>
      </div>
      <div class="modal-actions">${c.id ? html`<button type="button" class="btn btn-danger" data-del style="margin-right:auto">Delete</button>` : ''}<button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary">Save</button></div>
    </form>` });
    const f = m.el.querySelector('form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { await api(c.id ? `/contacts/${c.id}` : '/contacts', { method: c.id ? 'PUT' : 'POST', body: formData(f) }); m.close(); toast('Saved'); load(); } catch (err) { toast(err.message, 'err'); }
    };
    const del = m.el.querySelector('[data-del]');
    if (del) del.onclick = async () => { if (await confirmDialog(`Delete ${c.name}? Existing shipments keep their copy of the address.`, { danger: true, okLabel: 'Delete' })) { await api(`/contacts/${c.id}`, { method: 'DELETE' }); m.close(); load(); } };
  };
  el.innerHTML = String(html`<section class="card"><label class="search" style="display:block;margin-bottom:12px">${icon('search')}<input class="input" id="q" placeholder="Search contacts…"></label><div id="list"></div></section>`);
  $('#add').onclick = () => edit();
  let t; $('#q', el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; load(); }, 250); };
  await load();
}
