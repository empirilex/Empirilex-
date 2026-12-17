// Company customisation: branding, form builder, workflow, signatures, documents, templates.
import { api, fileUrl } from '../api.js';
import { html, icon, toast, confirmDialog, $, $$ } from '../ui.js';
import { setHeader, store, refreshSession } from '../app.js';

const TABS = [['branding', 'Branding'], ['forms', 'Shipment form'], ['workflow', 'Statuses & workflow'], ['signatures', 'Signatures'], ['documents', 'Documents & numbering'], ['template', 'Industry template']];
const TYPES = [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['select', 'Dropdown'], ['checkbox', 'Checkbox'], ['textarea', 'Long text']];
const COPIES = [['shipper', 'Shipper'], ['receiver', 'Receiver'], ['carrier', 'Carrier']];
const slug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const uniqueKey = (base, list) => { let k = slug(base) || 'field'; let i = 2; while (list.some((x) => x.key === k)) k = `${slug(base)}_${i++}`; return k; };

export async function render(el, [tab = 'branding']) {
  setHeader('Settings');
  const s = structuredClone(store.settings);
  const save = async (part, msg = 'Settings saved') => {
    try {
      await api('/company/settings', { method: 'PUT', body: part });
      toast(msg);
      await refreshSession();
    } catch (e) { toast(e.message, 'err'); }
  };
  el.innerHTML = String(html`<nav class="tabs">${TABS.map(([k, l]) => html`<a href="#/settings/${k}" class="${tab === k ? 'active' : ''}">${l}</a>`)}</nav><div id="pane"></div>`);
  const pane = $('#pane', el);
  const P = { branding, forms, workflow, signatures, documents, template }[tab] || branding;
  P(pane, s, save);
}

// ── Branding ─────────────────────────────────────────────────────────────
function branding(pane, s, save) {
  const b = s.branding;
  const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone').filter((z) => /^(America|Europe|Australia|Asia|Africa|Pacific)\//.test(z)) : [s.timezone];
  pane.innerHTML = String(html`<form class="grid grid-2" id="f">
    <section class="card"><h3>Company identity</h3><div class="form-grid">
      <label class="field span-2"><span class="req">Display name</span><input class="input" name="name" value="${b.name}" required></label>
      <label class="field span-2"><span>Legal name</span><input class="input" name="legalName" value="${b.legalName}"></label>
      <label class="field span-all"><span>Address (shown on documents)</span><input class="input" name="address" value="${b.address}"></label>
      <label class="field"><span>Phone</span><input class="input" name="phone" value="${b.phone}"></label>
      <label class="field"><span>Email</span><input class="input" name="email" value="${b.email}"></label>
      <label class="field"><span>Website</span><input class="input" name="website" value="${b.website}"></label>
      <label class="field"><span>Time zone</span><select class="input" name="timezone">${zones.map((z) => html`<option ${z === s.timezone ? 'selected' : ''}>${z}</option>`)}</select></label>
    </div></section>
    <section class="card"><h3>Look &amp; feel</h3>
      <div class="row" style="margin-bottom:14px">
        <div id="logo-prev" style="width:150px;height:70px;border:1px dashed var(--line-2);border-radius:10px;display:grid;place-items:center;background:#fff;overflow:hidden">${b.logo ? html`<img src="${b.logo}" style="max-width:100%;max-height:100%">` : html`<span class="muted small">No logo</span>`}</div>
        <div class="stack" style="flex:1"><label class="btn btn-sm">${icon('camera', 15)} Upload logo (PNG/JPG)<input type="file" accept="image/png,image/jpeg" hidden id="logo"></label>
          ${b.logo ? html`<button type="button" class="btn btn-sm btn-ghost" id="rm-logo">Remove logo</button>` : ''}</div>
      </div>
      <div class="row">
        <label class="field"><span>Primary colour</span><div class="row"><input type="color" name="primaryColor" value="${b.primaryColor}"><code class="small">${b.primaryColor}</code></div></label>
        <label class="field"><span>Accent colour</span><div class="row"><input type="color" name="accentColor" value="${b.accentColor}"><code class="small">${b.accentColor}</code></div></label>
      </div>
      <p class="muted small" style="margin-top:12px">Colours are used across the app, on documents and on signing pages your customers see.</p>
    </section>
    <div class="row span-all" style="grid-column:1/-1;justify-content:flex-end"><button class="btn btn-primary btn-lg">Save branding</button></div>
  </form>`);
  let logo;
  const f = $('#f', pane);
  $('#logo', pane).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 600 / bmp.width, 240 / bmp.height);
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    logo = c.toDataURL('image/png');
    $('#logo-prev', pane).innerHTML = `<img src="${logo}" style="max-width:100%;max-height:100%">`;
  };
  const rm = $('#rm-logo', pane);
  if (rm) rm.onclick = () => { logo = ''; $('#logo-prev', pane).innerHTML = '<span class="muted small">No logo</span>'; };
  f.oninput = (e) => { if (e.target.type === 'color') e.target.nextElementSibling.textContent = e.target.value; };
  f.onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const { timezone, ...br } = d;
    if (logo !== undefined) br.logo = logo;
    save({ branding: br, timezone });
  };
}

// ── Form builder ─────────────────────────────────────────────────────────
function fieldEditor(list, { withCopies = true } = {}) {
  return html`${list.map((fd, i) => html`<div class="builder-row" data-i="${i}">
      <label class="field"><span>Label</span><input class="input" data-k="label" value="${fd.label}" required></label>
      <label class="field"><span>Type</span><select class="input" data-k="type">${TYPES.map(([k, l]) => html`<option value="${k}" ${fd.type === k ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="field" style="${fd.type === 'select' ? '' : 'visibility:hidden'}"><span>Options (comma separated)</span><input class="input" data-k="options" value="${(fd.options || []).join(', ')}"></label>
      <label class="field field-check" style="padding-top:20px"><input type="checkbox" data-k="required" ${fd.required ? 'checked' : ''}><span>Required</span></label>
      <div class="row" style="gap:0;flex-wrap:nowrap;align-self:center"><button type="button" class="icon-btn" data-move="-1" title="Move up">${icon('up', 16)}</button><button type="button" class="icon-btn" data-move="1" title="Move down">${icon('down', 16)}</button><button type="button" class="icon-btn" data-remove title="Remove">${icon('trash', 16)}</button></div>
      ${withCopies ? html`<div class="copy-checks" style="grid-column:1/-1"><span class="muted">Show on:</span>${COPIES.map(([k, l]) => html`<label><input type="checkbox" data-copy="${k}" ${fd.copies.includes(k) ? 'checked' : ''}> ${l} copy</label>`)}</div>` : ''}
    </div>`)}`;
}

function bindFieldEditor(container, list, rerender) {
  container.oninput = container.onchange = (e) => {
    const row = e.target.closest('[data-i]');
    if (!row) return;
    const fd = list[Number(row.dataset.i)];
    const k = e.target.dataset.k;
    if (k === 'required') fd.required = e.target.checked;
    else if (k === 'options') fd.options = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
    else if (k === 'type') { fd.type = e.target.value; if (fd.type === 'select' && !fd.options?.length) fd.options = ['Option 1']; rerender(); }
    else if (k) fd[k] = e.target.value;
    if (e.target.dataset.copy) fd.copies = $$('[data-copy]', row).filter((x) => x.checked).map((x) => x.dataset.copy);
  };
  container.onclick = (e) => {
    const row = e.target.closest('[data-i]');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.target.closest('[data-remove]')) { list.splice(i, 1); rerender(); }
    const mv = e.target.closest('[data-move]');
    if (mv) { const j = i + Number(mv.dataset.move); if (j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; rerender(); } }
  };
}

function forms(pane, s, save) {
  const draw = () => {
    const ic = s.itemColumns;
    pane.innerHTML = String(html`<div class="stack">
      <section class="card"><div class="card-head"><h3>Shipment types</h3><button class="btn btn-sm" id="add-cat">${icon('plus', 15)} Add type</button></div>
        <div class="chips" id="cats">${s.categories.map((c, i) => html`<span class="chip" style="display:inline-flex;gap:6px;align-items:center"><input class="input" style="min-height:28px;padding:3px 6px;width:${Math.max(8, c.label.length + 2)}ch;border:0" data-cat="${i}" value="${c.label}"><button class="icon-btn" style="padding:2px" data-rmcat="${i}">${icon('x', 14)}</button></span>`)}</div></section>
      <section class="card"><div class="card-head"><div><h3>Custom shipment fields</h3><p class="muted small" style="margin:0">Extra information captured once per shipment (e.g. freight terms, job number, permit required).</p></div><button class="btn btn-sm" id="add-sf">${icon('plus', 15)} Add field</button></div>
        <div id="sf">${fieldEditor(s.fields.shipment)}</div>${s.fields.shipment.length ? '' : html`<p class="muted small">No custom fields.</p>`}</section>
      <section class="card"><h3>Item columns</h3><p class="muted small">Built-in columns for each line of goods.</p>
        <div class="table-wrap"><table class="table"><thead><tr><th>Column</th><th>Shown</th><th>Required</th><th>Label</th></tr></thead><tbody>
        ${[['description', 'Description'], ['quantity', 'Quantity'], ['unit', 'Handling unit / package'], ['weight', 'Weight'], ['dimensions', 'Dimensions L×W×H']].map(([k, l]) => html`<tr data-col="${k}">
          <td>${l}</td><td><input type="checkbox" data-ck="enabled" ${k === 'description' || ic[k].enabled ? 'checked' : ''} ${k === 'description' ? 'disabled' : ''}></td>
          <td>${k !== 'unit' && k !== 'dimensions' ? html`<input type="checkbox" data-ck="required" ${ic[k].required ? 'checked' : ''}>` : ''}</td>
          <td><input class="input" data-ck="label" value="${ic[k].label}" style="min-height:34px"></td></tr>`)}</tbody></table></div>
        <label class="field" style="margin-top:10px"><span>Handling unit choices (comma separated)</span><input class="input" id="unit-opts" value="${(ic.unit.options || []).join(', ')}"></label>
        <div class="row" style="margin-top:12px">
          <label class="field"><span>Weight unit</span><select class="input" id="wu">${['lb', 'kg'].map((u) => html`<option ${s.units.weight === u ? 'selected' : ''}>${u}</option>`)}</select></label>
          <label class="field"><span>Dimension unit</span><select class="input" id="du">${['in', 'cm', 'ft', 'm'].map((u) => html`<option ${s.units.dimension === u ? 'selected' : ''}>${u}</option>`)}</select></label></div></section>
      <section class="card"><div class="card-head"><div><h3>Custom item fields</h3><p class="muted small" style="margin:0">Extra columns per line (e.g. freight class, NMFC, serial #, asset tag).</p></div><button class="btn btn-sm" id="add-if">${icon('plus', 15)} Add column</button></div>
        <div id="if">${fieldEditor(s.fields.item)}</div></section>
      <section class="card"><h3>Carrier information captured</h3><div class="copy-checks">
        ${[['carrierName', 'Carrier name'], ['vehicle', 'Truck / unit #'], ['trailer', 'Trailer #'], ['seal', 'Seal #'], ['pro', 'PRO / tracking #']].map(([k, l]) => html`<label><input type="checkbox" data-cf="${k}" ${s.carrierFields?.[k] !== false ? 'checked' : ''}> ${l}</label>`)}</div></section>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary btn-lg" id="save">Save shipment form</button></div>
    </div>`);
    bindFieldEditor($('#sf', pane), s.fields.shipment, draw);
    bindFieldEditor($('#if', pane), s.fields.item, draw);
    $('#add-sf', pane).onclick = () => { s.fields.shipment.push({ _new: true, label: 'New field', type: 'text', required: false, copies: ['shipper', 'receiver', 'carrier'] }); draw(); };
    $('#add-if', pane).onclick = () => { s.fields.item.push({ _new: true, label: 'New column', type: 'text', required: false, copies: ['shipper', 'receiver', 'carrier'] }); draw(); };
    $('#add-cat', pane).onclick = () => { s.categories.push({ _new: true, label: 'New type' }); draw(); };
    $$('[data-cat]', pane).forEach((i) => { i.oninput = () => { s.categories[Number(i.dataset.cat)].label = i.value; i.style.width = `${Math.max(8, i.value.length + 2)}ch`; }; });
    $$('[data-rmcat]', pane).forEach((b) => { b.onclick = () => { if (s.categories.length > 1) { s.categories.splice(Number(b.dataset.rmcat), 1); draw(); } else toast('Keep at least one type.', 'err'); }; });
    $$('[data-col] [data-ck]', pane).forEach((inp) => {
      inp.oninput = inp.onchange = () => { const col = s.itemColumns[inp.closest('[data-col]').dataset.col]; col[inp.dataset.ck] = inp.type === 'checkbox' ? inp.checked : inp.value; };
    });
    $('#unit-opts', pane).oninput = (e) => { s.itemColumns.unit.options = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); };
    $('#wu', pane).onchange = (e) => { s.units.weight = e.target.value; };
    $('#du', pane).onchange = (e) => { s.units.dimension = e.target.value; };
    $$('[data-cf]', pane).forEach((c) => { c.onchange = () => { s.carrierFields = { ...s.carrierFields, [c.dataset.cf]: c.checked }; }; });
    $('#save', pane).onclick = () => {
      const keyed = (list) => { const done = []; list.forEach((x) => { if (x._new || !x.key) x.key = uniqueKey(x.label, done); delete x._new; done.push(x); }); return list; };
      save({ categories: keyed(s.categories), fields: { shipment: keyed(s.fields.shipment), item: keyed(s.fields.item) }, itemColumns: s.itemColumns, units: s.units, carrierFields: s.carrierFields });
    };
  };
  draw();
}

// ── Workflow ─────────────────────────────────────────────────────────────
function workflow(pane, s, save) {
  const draw = () => {
    pane.innerHTML = String(html`<div class="stack">
      <div class="alert alert-info">${icon('alert')}<div>Name statuses however your team talks. Each status belongs to a <b>phase</b> that powers the dashboard, reports and signature rules. The first “New” status is where shipments start. <b>Next</b> controls which status buttons appear.</div></div>
      <section class="card"><div class="card-head"><h3>Statuses</h3><button class="btn btn-sm" id="add">${icon('plus', 15)} Add status</button></div>
      ${s.statuses.map((st, i) => html`<div class="builder-row status-row" data-i="${i}">
        <label class="field"><span>Colour</span><input type="color" data-k="color" value="${st.color}"></label>
        <label class="field"><span>Label</span><input class="input" data-k="label" value="${st.label}"></label>
        <label class="field"><span>Phase</span><select class="input" data-k="phase">${store.phases.map((p) => html`<option value="${p}" ${st.phase === p ? 'selected' : ''}>${store.phaseLabels[p]}</option>`)}</select></label>
        <div class="field"><span>Next statuses</span><div class="copy-checks">${s.statuses.filter((o) => o.key !== st.key).map((o) => html`<label><input type="checkbox" data-next="${o.key}" ${st.next.includes(o.key) ? 'checked' : ''}> <span data-next-label="${o.key}">${o.label}</span></label>`)}</div></div>
        <div class="field"><span>Who can set it</span><div class="copy-checks"><label><input type="checkbox" data-role="dispatcher" ${st.roles.includes('dispatcher') ? 'checked' : ''}> Dispatcher</label><label><input type="checkbox" data-role="driver" ${st.roles.includes('driver') ? 'checked' : ''}> Driver</label></div></div>
        <div class="row" style="gap:0;flex-wrap:nowrap;align-self:center"><button type="button" class="icon-btn" data-move="-1">${icon('up', 16)}</button><button type="button" class="icon-btn" data-move="1">${icon('down', 16)}</button><button type="button" class="icon-btn" data-remove>${icon('trash', 16)}</button></div>
      </div>`)}</section>
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary btn-lg" id="save">Save workflow</button></div></div>`);
    $$('[data-i]', pane).forEach((row) => {
      const st = s.statuses[Number(row.dataset.i)];
      row.oninput = row.onchange = (e) => {
        const t = e.target;
        if (t.dataset.k) st[t.dataset.k] = t.value;
        if (t.dataset.next) st.next = $$('[data-next]', row).filter((x) => x.checked).map((x) => x.dataset.next);
        if (t.dataset.role) st.roles = $$('[data-role]', row).filter((x) => x.checked).map((x) => x.dataset.role);
      };
      row.onclick = (e) => {
        const i = Number(row.dataset.i);
        if (e.target.closest('[data-remove]')) { const [rm] = s.statuses.splice(i, 1); s.statuses.forEach((x) => { x.next = x.next.filter((n) => n !== rm.key); }); draw(); }
        const mv = e.target.closest('[data-move]');
        if (mv) { const j = i + Number(mv.dataset.move); if (j >= 0 && j < s.statuses.length) { [s.statuses[i], s.statuses[j]] = [s.statuses[j], s.statuses[i]]; draw(); } }
      };
      row.querySelector('[data-k=label]').addEventListener('input', (e) => { $$(`[data-next-label="${st.key}"]`, pane).forEach((x) => { x.textContent = e.target.value; }); });
    });
    $('#add', pane).onclick = () => { s.statuses.push({ key: uniqueKey(`status_${Math.random().toString(36).slice(2, 6)}`, s.statuses), label: 'New status', phase: 'in_transit', color: '#6366f1', roles: ['dispatcher', 'driver'], next: [] }); draw(); };
    $('#save', pane).onclick = () => save({ statuses: s.statuses });
  };
  draw();
}

// ── Signatures ───────────────────────────────────────────────────────────
function signatures(pane, s, save) {
  const sg = s.signatures;
  pane.innerHTML = String(html`<form id="f" class="stack">
    ${['shipper', 'carrier', 'receiver'].map((p) => html`<section class="card" data-p="${p}"><h3>${sg[p].label} signature</h3><div class="form-grid">
      <label class="field"><span>Requirement</span><select class="input" name="mode">${[['required', 'Required'], ['optional', 'Optional'], ['disabled', 'Not used']].map(([k, l]) => html`<option value="${k}" ${sg[p].mode === k ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="field"><span>Required by phase</span><select class="input" name="at">${store.phases.filter((x) => x !== 'cancelled').map((x) => html`<option value="${x}" ${sg[p].at === x ? 'selected' : ''}>${store.phaseLabels[x]}</option>`)}</select></label>
      <label class="field"><span>Label</span><input class="input" name="label" value="${sg[p].label}"></label>
      <label class="field span-all"><span>Certification statement shown when signing &amp; on documents</span><textarea class="input" name="statement" rows="2">${sg[p].statement}</textarea></label>
    </div></section>`)}
    <section class="card"><label class="row"><input type="checkbox" name="enforce" ${sg.enforce ? 'checked' : ''}> <span><b>Block status changes until required signatures are collected</b><br><span class="muted small">When off, shipments can move on and show under “Pending signatures” instead.</span></span></label></section>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-primary btn-lg">Save signature rules</button></div></form>`);
  $('#f', pane).onsubmit = (e) => {
    e.preventDefault();
    const out = { enforce: e.target.enforce.checked };
    $$('[data-p]', pane).forEach((sec) => { out[sec.dataset.p] = Object.fromEntries(['mode', 'at', 'label', 'statement'].map((k) => [k, sec.querySelector(`[name=${k}]`).value])); });
    save({ signatures: out });
  };
}

// ── Documents ────────────────────────────────────────────────────────────
async function documents(pane, s, save) {
  const d = s.documents, n = s.numbering;
  const latest = (await api('/shipments?limit=1')).shipments[0];
  const sample = [n.prefix, n.includeYear ? new Date().getFullYear() : null, '1'.padStart(n.pad, '0')].filter((x) => x !== null && x !== '').join('-');
  pane.innerHTML = String(html`<form id="f" class="stack">
    <section class="card"><div class="card-head"><h3>Document</h3>${latest ? html`<a class="btn btn-sm" target="_blank" rel="noopener" href="${fileUrl(`/shipments/${latest.id}/pdf`, { copy: 'all' })}">${icon('file', 15)} Preview with ${latest.number}</a>` : ''}</div>
      <div class="form-grid">
        <label class="field"><span>Title</span><input class="input" name="title" value="${d.title}"></label>
        <label class="field span-2"><span>Subtitle</span><input class="input" name="subtitle" value="${d.subtitle}"></label>
        <label class="field"><span>Paper size</span><select class="input" name="paperSize">${['LETTER', 'A4'].map((x) => html`<option ${d.paperSize === x ? 'selected' : ''}>${x}</option>`)}</select></label>
        <label class="field span-all"><span>Terms &amp; conditions (printed on copies)</span><textarea class="input" name="terms" rows="4">${d.terms}</textarea></label>
      </div></section>
    <section class="card"><h3>Copies generated automatically</h3><p class="muted small">Each copy is produced from the same shipment record. Custom fields can be hidden from specific copies in Shipment form settings.</p>
      ${d.copies.map((c) => html`<div class="builder-row" data-copy="${c.key}" style="grid-template-columns:auto 1fr 2fr auto">
        <label class="field"><span>Colour</span><input type="color" name="color" value="${c.color}"></label>
        <label class="field"><span>Label</span><input class="input" name="label" value="${c.label}"></label>
        <label class="field"><span>Notice printed on this copy</span><input class="input" name="notice" value="${c.notice}"></label>
        <label class="field field-check" style="padding-top:20px"><input type="checkbox" name="enabled" ${c.enabled ? 'checked' : ''}><span>Enabled</span></label>
        <div class="copy-checks" style="grid-column:1/-1"><span class="muted">Include:</span>
          <label><input type="checkbox" name="instructions" ${c.show.instructions ? 'checked' : ''}> Special instructions</label>
          <label><input type="checkbox" name="terms" ${c.show.terms ? 'checked' : ''}> Terms</label>
          <label><input type="checkbox" name="events" ${c.show.events ? 'checked' : ''}> Chain of custody (status history)</label></div>
      </div>`)}</section>
    <section class="card"><h3>Document numbering</h3><div class="form-grid">
      <label class="field"><span>Prefix</span><input class="input" name="prefix" value="${n.prefix}" maxlength="12"></label>
      <label class="field"><span>Digits</span><input class="input" type="number" min="3" max="10" name="pad" value="${n.pad}"></label>
      <label class="field field-check"><input type="checkbox" name="includeYear" ${n.includeYear ? 'checked' : ''}><span>Include year</span></label>
      <div class="field"><span>Example</span><b style="padding-top:8px" id="ex">${sample}</b></div></div>
      <p class="muted small">Numbers are assigned automatically and never reused.</p></section>
    <div class="row" style="justify-content:flex-end"><button class="btn btn-primary btn-lg">Save documents</button></div></form>`);
  const f = $('#f', pane);
  f.oninput = () => { $('#ex', pane).textContent = [f.prefix.value, f.includeYear.checked ? new Date().getFullYear() : null, '1'.padStart(Number(f.pad.value) || 6, '0')].filter((x) => x !== null && x !== '').join('-'); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const copies = $$('[data-copy]', pane).map((row) => {
      const v = (k) => row.querySelector(`[name=${k}]`);
      return { key: row.dataset.copy, color: v('color').value, label: v('label').value, notice: v('notice').value, enabled: v('enabled').checked,
        show: { instructions: v('instructions').checked, terms: v('terms').checked, events: v('events').checked } };
    });
    if (!copies.some((c) => c.enabled)) return toast('Enable at least one copy.', 'err');
    save({ documents: { title: f.title.value, subtitle: f.subtitle.value, paperSize: f.paperSize.value, terms: f.terms.value, copies },
      numbering: { prefix: f.prefix.value, pad: f.pad.value, includeYear: f.includeYear.checked } });
  };
}

// ── Industry template ────────────────────────────────────────────────────
async function template(pane) {
  const { presets } = await api('/presets');
  pane.innerHTML = String(html`<section class="card"><h3>Start from an industry template</h3>
    <p class="muted">Templates set shipment types, custom fields, item columns, statuses, signature rules and document wording for a typical operation. Your branding and numbering are kept. Existing shipments are not changed.</p>
    <div class="presets">${presets.map((p) => html`<label class="preset"><input type="radio" name="p" value="${p.key}" ${store.company.industry === p.key ? 'checked' : ''}><span><b>${p.label}</b>${store.company.industry === p.key ? html` <span class="tag">current</span>` : ''}<small>${p.description}</small></span></label>`)}</div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-primary" id="apply">Apply template</button></div></section>`);
  $('#apply', pane).onclick = async () => {
    const key = pane.querySelector('[name=p]:checked')?.value;
    if (!key || !(await confirmDialog('Replace your current fields, statuses, signature and document settings with this template?', { okLabel: 'Apply template', danger: true }))) return;
    await api('/company/settings/preset', { method: 'POST', body: { industry: key } });
    toast('Template applied');
    await refreshSession();
  };
}
