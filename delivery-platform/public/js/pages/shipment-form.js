// Create / edit shipment. Every field, column and option comes from company settings.
import { api } from '../api.js';
import { html, icon, toast, today, fmtNum, $, $$ } from '../ui.js';
import { setHeader, store } from '../app.js';

const PARTY_FIELDS = [['name', 'Company / name', 'span-2', true], ['contact_name', 'Contact person'], ['phone', 'Phone'], ['email', 'Email'],
  ['address', 'Street address', 'span-2'], ['city', 'City'], ['region', 'Province / State'], ['postal', 'Postal / ZIP'], ['country', 'Country']];

export function customInput(fd, value, prefix = 'custom') {
  const name = `${prefix}.${fd.key}`;
  const req = fd.required ? 'required' : '';
  if (fd.type === 'checkbox') return html`<label class="field field-check"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}><span>${fd.label}</span></label>`;
  const label = html`<span class="${fd.required ? 'req' : ''}">${fd.label}</span>`;
  if (fd.type === 'select') return html`<label class="field">${label}<select class="input" name="${name}" ${req}><option value=""></option>${fd.options.map((o) => html`<option ${o === value ? 'selected' : ''}>${o}</option>`)}</select></label>`;
  if (fd.type === 'textarea') return html`<label class="field span-2">${label}<textarea class="input" name="${name}" rows="2" ${req}>${value ?? ''}</textarea></label>`;
  return html`<label class="field">${label}<input class="input" type="${fd.type === 'number' ? 'number' : fd.type === 'date' ? 'date' : 'text'}" ${fd.type === 'number' ? 'step="any"' : ''} name="${name}" value="${value ?? ''}" ${req}></label>`;
}

export async function render(el, [id]) {
  const s = store.settings;
  const editing = !!id;
  const [existing, contacts, drivers] = await Promise.all([
    editing ? api(`/shipments/${id}`) : null,
    api('/contacts').then((r) => r.contacts),
    api('/users?role=driver').then((r) => r.users.filter((u) => u.active)),
  ]);
  const sh = existing || { shipper: {}, receiver: {}, carrier: {}, custom: {}, items: [{ custom: {} }], pickup_date: today(), category: s.categories[0]?.key };
  setHeader(editing ? `Edit ${sh.number}` : 'New shipment', html`<a class="btn btn-ghost" href="${editing ? `#/shipments/${id}` : '#/shipments'}">Cancel</a>`);
  const ic = s.itemColumns, cf = s.carrierFields || {};
  const u = s.units;

  const partySection = (key, title) => {
    const p = sh[key] || {};
    const options = contacts.filter((c) => c.kind === 'both' || c.kind === key);
    return html`<section class="card" data-party="${key}">
      <div class="card-head"><h3>${title}</h3>
        <select class="input" data-pick="${key}" style="width:auto;max-width:60%"><option value="">Choose from address book…</option>
          ${options.map((c) => html`<option value="${c.id}" ${sh[`${key}_contact_id`] === c.id ? 'selected' : ''}>${c.name}${c.city ? ` — ${c.city}` : ''}</option>`)}</select></div>
      <input type="hidden" name="${key}_contact_id" value="${sh[`${key}_contact_id`] || ''}">
      <div class="form-grid">${PARTY_FIELDS.map(([f, label, cls, req]) => html`<label class="field ${cls || ''}"><span class="${req ? 'req' : ''}">${label}</span><input class="input" name="${key}.${f}" value="${p[f] || ''}" ${req ? 'required' : ''}></label>`)}</div>
      <label class="row small muted" style="margin-top:10px" data-save-wrap><input type="checkbox" data-save="${key}"> Save to address book</label>
    </section>`;
  };

  const itemHead = () => html`<tr><th style="width:28px">#</th>
    ${ic.quantity.enabled ? html`<th style="width:80px" class="${ic.quantity.required ? 'req' : ''}">${ic.quantity.label}</th>` : ''}
    ${ic.unit.enabled ? html`<th style="width:120px">${ic.unit.label}</th>` : ''}
    <th style="min-width:200px" class="${ic.description.required ? 'req' : ''}">${ic.description.label}</th>
    ${s.fields.item.map((fd) => html`<th style="min-width:${fd.type === 'checkbox' ? 40 : 110}px" class="${fd.required ? 'req' : ''}">${fd.label}</th>`)}
    ${ic.dimensions.enabled ? html`<th style="min-width:190px">L × W × H (${u.dimension})</th>` : ''}
    ${ic.weight.enabled ? html`<th style="width:100px" class="${ic.weight.required ? 'req' : ''}">${ic.weight.label} (${u.weight})</th>` : ''}
    <th style="width:70px"></th></tr>`;

  const itemRow = (it = { custom: {} }, i = 0) => html`<tr data-item>
    <td class="muted" data-pos>${i + 1}</td>
    ${ic.quantity.enabled ? html`<td><input class="input" type="number" step="any" min="0" data-f="quantity" value="${it.quantity ?? ''}"></td>` : ''}
    ${ic.unit.enabled ? html`<td><input class="input" data-f="unit" list="unit-options" value="${it.unit || ''}"></td>` : ''}
    <td><input class="input" data-f="description" value="${it.description || ''}"></td>
    ${s.fields.item.map((fd) => {
      const v = it.custom?.[fd.key];
      if (fd.type === 'checkbox') return html`<td style="text-align:center"><input type="checkbox" data-c="${fd.key}" ${v ? 'checked' : ''}></td>`;
      if (fd.type === 'select') return html`<td><select class="input" data-c="${fd.key}"><option value=""></option>${fd.options.map((o) => html`<option ${o === v ? 'selected' : ''}>${o}</option>`)}</select></td>`;
      return html`<td><input class="input" data-c="${fd.key}" type="${fd.type === 'number' ? 'number' : fd.type === 'date' ? 'date' : 'text'}" step="any" value="${v ?? ''}"></td>`;
    })}
    ${ic.dimensions.enabled ? html`<td><div class="row" style="gap:4px;flex-wrap:nowrap">${['length', 'width', 'height'].map((d) => html`<input class="input" type="number" step="any" min="0" data-f="${d}" value="${it[d] ?? ''}" placeholder="${d[0].toUpperCase()}">`)}</div></td>` : ''}
    ${ic.weight.enabled ? html`<td><input class="input" type="number" step="any" min="0" data-f="weight" value="${it.weight ?? ''}"></td>` : ''}
    <td class="nowrap"><button type="button" class="icon-btn" data-dup title="Duplicate line">${icon('plus', 16)}</button><button type="button" class="icon-btn" data-del title="Remove line">${icon('trash', 16)}</button></td>
  </tr>`;

  el.innerHTML = String(html`<form id="sf" class="stack" novalidate>
    <datalist id="unit-options">${(ic.unit.options || []).map((o) => html`<option value="${o}">`)}</datalist>
    <section class="card">
      <div class="card-head"><h3>Shipment details</h3>${editing ? html`<span class="tag">${sh.number}</span>` : html`<span class="muted small">Number assigned automatically on save</span>`}</div>
      <div class="form-grid">
        <label class="field"><span>Type</span><select class="input" name="category">${s.categories.map((c) => html`<option value="${c.key}" ${sh.category === c.key ? 'selected' : ''}>${c.label}</option>`)}</select></label>
        <label class="field"><span>Customer reference</span><input class="input" name="reference" value="${sh.reference || ''}"></label>
        <label class="field"><span>PO number</span><input class="input" name="po_number" value="${sh.po_number || ''}"></label>
        <label class="field"><span>Pickup date</span><input class="input" type="date" name="pickup_date" value="${sh.pickup_date || ''}"></label>
        <label class="field"><span>Delivery date</span><input class="input" type="date" name="delivery_date" value="${sh.delivery_date || ''}"></label>
        ${s.fields.shipment.map((fd) => customInput(fd, sh.custom?.[fd.key]))}
      </div>
    </section>
    <div class="grid grid-2">${partySection('shipper', 'Shipper (Ship from)')}${partySection('receiver', 'Receiver (Ship to)')}</div>
    <section class="card">
      <div class="card-head"><h3>Carrier &amp; driver</h3></div>
      <div class="form-grid">
        <label class="field"><span>Assign driver</span><select class="input" name="driver_id"><option value="">— Not assigned —</option>${drivers.map((d) => html`<option value="${d.id}" data-carrier="${d.carrier_name || ''}" data-vehicle="${d.vehicle || ''}" data-phone="${d.phone || ''}" data-name="${d.name}" ${sh.driver_id === d.id ? 'selected' : ''}>${d.name}${d.vehicle ? ` · ${d.vehicle}` : ''}</option>`)}</select></label>
        ${cf.carrierName !== false ? html`<label class="field"><span>Carrier name</span><input class="input" name="carrier.name" value="${sh.carrier.name || ''}"></label>` : ''}
        <label class="field"><span>Driver name</span><input class="input" name="carrier.driver_name" value="${sh.carrier.driver_name || ''}" placeholder="Auto-filled from assignment"></label>
        <label class="field"><span>Driver phone</span><input class="input" name="carrier.driver_phone" value="${sh.carrier.driver_phone || ''}"></label>
        ${cf.vehicle !== false ? html`<label class="field"><span>Truck / unit #</span><input class="input" name="carrier.vehicle" value="${sh.carrier.vehicle || ''}"></label>` : ''}
        ${cf.trailer !== false ? html`<label class="field"><span>Trailer #</span><input class="input" name="carrier.trailer" value="${sh.carrier.trailer || ''}"></label>` : ''}
        ${cf.seal !== false ? html`<label class="field"><span>Seal #</span><input class="input" name="carrier.seal" value="${sh.carrier.seal || ''}"></label>` : ''}
        ${cf.pro !== false ? html`<label class="field"><span>PRO / tracking #</span><input class="input" name="carrier.pro" value="${sh.carrier.pro || ''}"></label>` : ''}
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h3>Items</h3><span class="muted small" id="totals"></span></div>
      <div class="table-wrap"><table class="table items-table"><thead>${itemHead()}</thead><tbody id="items">${(sh.items.length ? sh.items : [{ custom: {} }]).map((it, i) => itemRow(it, i))}</tbody></table></div>
      <button type="button" class="btn btn-sm" id="add-item" style="margin-top:10px">${icon('plus', 16)} Add line</button>
    </section>
    <section class="card">
      <h3>Special instructions</h3>
      <textarea class="input" name="instructions" rows="3" placeholder="Dock hours, access codes, handling notes, appointment details…">${sh.instructions || ''}</textarea>
    </section>
    <div class="row" style="justify-content:flex-end">
      <a class="btn" href="${editing ? `#/shipments/${id}` : '#/shipments'}">Cancel</a>
      ${!editing ? html`<button class="btn" type="submit" data-ready="1" title="Requires an assigned driver">Save &amp; release for pickup</button>` : ''}
      <button class="btn btn-primary btn-lg" type="submit">${editing ? 'Save changes' : 'Create shipment'}</button>
    </div>
  </form>`);

  const form = $('#sf', el);
  const tbody = $('#items', el);
  const renumber = () => {
    $$('[data-item]', tbody).forEach((tr, i) => { tr.querySelector('[data-pos]').textContent = i + 1; });
    const items = readItems();
    const q = items.reduce((a, i) => a + (Number(i.quantity) || 0), 0), w = items.reduce((a, i) => a + (Number(i.weight) || 0), 0);
    $('#totals', el).textContent = `${items.length} line${items.length === 1 ? '' : 's'}${ic.quantity.enabled ? ` · ${fmtNum(q)} pcs` : ''}${ic.weight.enabled ? ` · ${fmtNum(w)} ${u.weight}` : ''}`;
  };
  const readItems = () => $$('[data-item]', tbody).map((tr) => {
    const it = { custom: {} };
    $$('[data-f]', tr).forEach((i) => { it[i.dataset.f] = i.value; });
    $$('[data-c]', tr).forEach((i) => { it.custom[i.dataset.c] = i.type === 'checkbox' ? i.checked : i.value; });
    return it;
  });
  $('#add-item', el).onclick = () => { tbody.insertAdjacentHTML('beforeend', String(itemRow({ custom: {} }, 0))); renumber(); tbody.lastElementChild.querySelector('input')?.focus(); };
  tbody.onclick = (e) => {
    const tr = e.target.closest('[data-item]');
    if (e.target.closest('[data-del]')) { if ($$('[data-item]', tbody).length > 1) tr.remove(); else toast('A shipment needs at least one line.', 'err'); renumber(); }
    if (e.target.closest('[data-dup]')) { tr.insertAdjacentHTML('afterend', tr.outerHTML); const copy = tr.nextElementSibling; $$('select', tr).forEach((s0, i) => { $$('select', copy)[i].value = s0.value; }); renumber(); }
  };
  tbody.oninput = renumber;
  renumber();

  // Address book pickers
  $$('[data-pick]', el).forEach((sel) => {
    const key = sel.dataset.pick;
    const toggleSave = () => { form.querySelector(`[data-party=${key}] [data-save-wrap]`).style.display = sel.value ? 'none' : ''; };
    toggleSave();
    sel.onchange = () => {
      form[`${key}_contact_id`].value = sel.value;
      const c = contacts.find((x) => String(x.id) === sel.value);
      if (c) PARTY_FIELDS.forEach(([f]) => { form[`${key}.${f}`].value = c[f] || ''; });
      toggleSave();
    };
  });
  // Driver assignment auto-fills carrier info
  form.driver_id.onchange = () => {
    const o = form.driver_id.selectedOptions[0];
    if (!o.value) return;
    form['carrier.driver_name'].value = o.dataset.name;
    form['carrier.driver_phone'].value = o.dataset.phone;
    if (form['carrier.name'] && !form['carrier.name'].value) form['carrier.name'].value = o.dataset.carrier;
    if (form['carrier.vehicle']) form['carrier.vehicle'].value = o.dataset.vehicle || form['carrier.vehicle'].value;
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const ready = e.submitter?.dataset.ready === '1';
    if (!form.reportValidity()) return;
    if (ready && !form.driver_id.value) return toast('Assign a driver before releasing for pickup.', 'err');
    const body = { custom: {}, shipper: {}, receiver: {}, carrier: {} };
    for (const inp of form.elements) {
      if (!inp.name || inp.closest('[data-item]')) continue;
      const v = inp.type === 'checkbox' ? inp.checked : inp.value;
      const [a, b] = inp.name.split('.');
      if (b) body[a][b] = v; else body[a] = v;
    }
    body.items = readItems();
    body.mark_ready = ready;
    const btns = $$('[type=submit]', form); btns.forEach((b) => { b.disabled = true; });
    try {
      for (const key of ['shipper', 'receiver']) {
        if (!body[`${key}_contact_id`] && form.querySelector(`[data-save=${key}]`)?.checked) {
          const c = await api('/contacts', { method: 'POST', body: { ...body[key], kind: key } });
          body[`${key}_contact_id`] = c.contact.id;
        }
      }
      const saved = await api(editing ? `/shipments/${id}` : '/shipments', { method: editing ? 'PUT' : 'POST', body });
      toast(editing ? 'Shipment updated' : `Shipment ${saved.number} created`);
      location.hash = `#/shipments/${saved.id}`;
    } catch (err) { toast(err.message, 'err'); btns.forEach((b) => { b.disabled = false; }); }
  };
}
