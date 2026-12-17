import { api, fileUrl } from '../api.js';
import { html, icon, toast, modal, confirmDialog, statusPill, fmtDate, fmtDateTime, fmtNum, cityLine, getLocation, prepareImage, $, $$ } from '../ui.js';
import { setHeader, store, can, role, statusInfo, categoryLabel } from '../app.js';
import { openSignDialog } from '../signature.js';

const SIGN_PARTIES = { admin: ['shipper', 'carrier', 'receiver'], dispatcher: ['shipper', 'carrier', 'receiver'], driver: ['shipper', 'carrier', 'receiver'], shipper: ['shipper'], receiver: ['receiver'] };
const COPY_ACCESS = { admin: null, dispatcher: null, driver: ['carrier', 'receiver', 'shipper'], shipper: ['shipper'], receiver: ['receiver'] };
const KIND_LABEL = { photo: 'Photo', damage: 'Damage', document: 'Document', pod: 'POD' };

const fmtCustom = (fd, v) => (fd.type === 'checkbox' ? (v ? 'Yes' : 'No') : fd.type === 'date' ? fmtDate(v) : fd.type === 'number' ? fmtNum(v) : v);
const mapUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.address, p.city, p.region, p.postal, p.country].filter(Boolean).join(', '))}`;

export async function render(el, [id]) {
  let s = await api(`/shipments/${id}`);
  const settings = store.settings;

  const draw = () => {
    const st = s.status_info;
    const canEdit = can('shipments.edit') && (!['delivered', 'cancelled'].includes(s.phase) || role() === 'admin');
    setHeader(html`<span>${s.number}</span>${statusPill(st)}`, html`
      ${canEdit ? html`<a class="btn" href="#/shipments/${s.id}/edit">${icon('edit')}<span>Edit</span></a>` : ''}
      <a class="btn btn-primary" target="_blank" rel="noopener" href="${fileUrl(`/shipments/${s.id}/pdf`, { copy: allowedCopies().join(',') })}">${icon('file')}<span>${allowedCopies().length > 1 ? 'Print all copies' : 'View document'}</span></a>`);
    const sigState = s.signature_state;
    const due = Object.entries(sigState.parties).filter(([, p]) => p.due && !p.signed);
    const w = settings.units.weight;

    el.innerHTML = String(html`
    <div class="detail-grid">
      <div class="stack">
        ${due.length ? html`<div class="alert">${icon('alert')}<div><b>Signature pending:</b> ${due.map(([, p]) => p.label).join(', ')}. ${s.phase === 'delivered' ? 'This shipment was completed without all required signatures.' : ''}</div></div>` : ''}
        ${statusCard()}
        <section class="card">
          <div class="grid grid-2">
            ${partyBlock('Ship from — Shipper', s.shipper, s.picked_up_at ? `Picked up ${fmtDateTime(s.picked_up_at)}` : s.pickup_date ? `Pickup ${fmtDate(s.pickup_date)}` : '')}
            ${partyBlock('Ship to — Receiver', s.receiver, s.delivered_at ? `Delivered ${fmtDateTime(s.delivered_at)}` : s.delivery_date ? `Due ${fmtDate(s.delivery_date)}` : '')}
          </div>
        </section>
        <section class="card">
          <h3>Details</h3>
          <dl class="kv">
            <dt>Type</dt><dd>${categoryLabel(s.category)}</dd>
            ${s.reference ? html`<dt>Reference</dt><dd>${s.reference}</dd>` : ''}
            ${s.po_number ? html`<dt>PO #</dt><dd>${s.po_number}</dd>` : ''}
            <dt>Carrier</dt><dd>${s.carrier.name || '—'}</dd>
            <dt>Driver</dt><dd>${s.carrier.driver_name || html`<span class="muted">Not assigned</span>`}${s.carrier.driver_phone ? html` · <a href="tel:${s.carrier.driver_phone}">${s.carrier.driver_phone}</a>` : ''}</dd>
            ${[['Truck / unit', s.carrier.vehicle], ['Trailer', s.carrier.trailer], ['Seal #', s.carrier.seal], ['PRO #', s.carrier.pro]].filter(([, v]) => v).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}
            ${settings.fields.shipment.filter((fd) => s.custom[fd.key] !== undefined && s.custom[fd.key] !== '' && s.custom[fd.key] !== null).map((fd) => html`<dt>${fd.label}</dt><dd>${fmtCustom(fd, s.custom[fd.key])}</dd>`)}
            <dt>Created</dt><dd>${fmtDateTime(s.created_at)}</dd>
          </dl>
        </section>
        <section class="card">
          <div class="card-head"><h3>Items</h3><span class="muted small">${s.items.length} line${s.items.length === 1 ? '' : 's'}${settings.itemColumns.quantity.enabled ? ` · ${fmtNum(s.totals.quantity)} pcs` : ''}${settings.itemColumns.weight.enabled ? ` · ${fmtNum(s.totals.weight)} ${w}` : ''}</span></div>
          ${itemsTable()}
        </section>
        ${s.instructions ? html`<section class="card"><h3>Special instructions</h3><div class="instructions">${s.instructions}</div></section>` : ''}
        ${photosCard()}
      </div>
      <aside class="stack">
        ${signaturesCard()}
        ${documentsCard()}
        <section class="card"><h3>Activity</h3>${timeline()}</section>
      </aside>
    </div>`);
    bind();
  };

  const allowedCopies = () => settings.documents.copies.filter((c) => c.enabled && (!COPY_ACCESS[role()] || COPY_ACCESS[role()].includes(c.key))).map((c) => c.key);

  function partyBlock(title, p, note) {
    return html`<div class="party"><h4>${title}</h4><div class="name">${p.name}</div>
      ${p.address ? html`<p>${p.address}</p>` : ''}<p>${[cityLine(p), p.postal].filter(Boolean).join(' ')}</p>
      ${p.contact_name || p.phone ? html`<p style="margin-top:6px">${p.contact_name}${p.phone ? html` · <a href="tel:${p.phone}">${p.phone}</a>` : ''}</p>` : ''}
      <div class="row" style="margin-top:8px">${p.address || p.city ? html`<a class="btn btn-sm" target="_blank" rel="noopener" href="${mapUrl(p)}">${icon('map', 15)} Map</a>` : ''}
        ${note ? html`<span class="tag">${note}</span>` : ''}</div></div>`;
  }

  function statusCard() {
    if (!can('shipments.status') || !s.next_statuses.length) return '';
    return html`<section class="card"><div class="card-head"><h3>Update status</h3><span class="muted small">Current: ${s.status_info.label}</span></div>
      <div class="status-actions" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
      ${s.next_statuses.map((n) => html`<button class="btn btn-lg" data-status="${n.key}" style="border-color:${n.color};color:${n.phase === 'cancelled' ? '#475569' : n.color}">
        ${n.phase === 'delivered' ? icon('check') : n.phase === 'cancelled' ? icon('x') : icon('truck')} ${n.label}
        ${n.missingSignatures.length ? html`<span class="tag tag-warn" title="Signature required first">${icon('pen', 13)}</span>` : ''}</button>`)}
      </div></section>`;
  }

  function itemsTable() {
    const ic = settings.itemColumns, u = settings.units;
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>#</th>
      ${ic.quantity.enabled ? html`<th class="num">${ic.quantity.label}</th>` : ''}${ic.unit.enabled ? html`<th>${ic.unit.label}</th>` : ''}<th>${ic.description.label}</th>
      ${settings.fields.item.map((fd) => html`<th>${fd.label}</th>`)}
      ${ic.dimensions.enabled ? html`<th>Dims (${u.dimension})</th>` : ''}${ic.weight.enabled ? html`<th class="num">${ic.weight.label} (${u.weight})</th>` : ''}</tr></thead>
      <tbody>${s.items.map((it) => html`<tr><td class="muted">${it.position}</td>
        ${ic.quantity.enabled ? html`<td class="num">${fmtNum(it.quantity)}</td>` : ''}${ic.unit.enabled ? html`<td>${it.unit}</td>` : ''}<td><b>${it.description}</b></td>
        ${settings.fields.item.map((fd) => html`<td>${fd.type === 'checkbox' ? (it.custom[fd.key] ? '✔' : '') : fmtCustom(fd, it.custom[fd.key])}</td>`)}
        ${ic.dimensions.enabled ? html`<td class="nowrap">${[it.length, it.width, it.height].some((v) => v != null) ? [it.length, it.width, it.height].map((v) => fmtNum(v) || '–').join(' × ') : ''}</td>` : ''}
        ${ic.weight.enabled ? html`<td class="num">${fmtNum(it.weight)}</td>` : ''}</tr>`)}</tbody></table></div>`;
  }

  function signaturesCard() {
    const mine = SIGN_PARTIES[role()] || [];
    const parties = ['shipper', 'carrier', 'receiver'].filter((p) => s.signature_state.parties[p].mode !== 'disabled');
    return html`<section class="card"><div class="card-head"><h3>Signatures</h3></div><div class="sig-grid">
      ${parties.map((p) => {
        const info = s.signature_state.parties[p];
        const sig = s.signatures.find((x) => x.party === p);
        const canSign = !sig && mine.includes(p) && s.phase !== 'cancelled';
        return html`<div class="sig ${sig ? 'signed' : info.due ? 'due' : ''}">
          <div><b>${info.label}</b> <span class="muted small">${info.mode === 'required' ? 'Required' : 'Optional'}</span></div>
          <div>${sig ? html`<span class="tag tag-ok">${icon('check', 13)} Signed</span>` : info.due ? html`<span class="tag tag-err">Due</span>` : html`<span class="tag">Waiting</span>`}</div>
          ${sig ? html`<img src="${sig.image}" alt="Signature of ${sig.signer_name}">
            <div class="small" style="grid-column:1/-1"><b>${sig.signer_name}</b> · ${fmtDateTime(sig.signed_at)}${sig.via === 'link' ? ' · via secure link' : ''}
              ${sig.lat != null ? html` · <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${sig.lat},${sig.lng}">GPS</a>` : ''}
              ${sig.remarks ? html`<div style="color:#b91c1c">Remarks: ${sig.remarks}</div>` : ''}</div>`
            : html`<div class="row" style="grid-column:1/-1">
              ${canSign ? html`<button class="btn btn-sm btn-primary" data-sign="${p}">${icon('pen', 15)} Collect signature</button>` : ''}
              ${can('shipments.share') && p !== 'carrier' && s.phase !== 'cancelled' ? html`<button class="btn btn-sm" data-share="${p}">${icon('link', 15)} Send signing link</button>` : ''}</div>`}
        </div>`;
      })}</div></section>`;
  }

  function documentsCard() {
    const copies = settings.documents.copies.filter((c) => allowedCopies().includes(c.key));
    return html`<section class="card"><div class="card-head"><h3>Documents</h3></div><div class="copies">
      ${copies.map((c) => html`<div class="row" style="flex-wrap:nowrap;gap:6px">
        <a class="copy-btn" style="--c:${c.color};flex:1" target="_blank" rel="noopener" href="${fileUrl(`/shipments/${s.id}/pdf`, { copy: c.key })}"><span class="sw"></span><span><b>${c.label}</b><small>${settings.documents.title} · PDF</small></span></a>
        <a class="icon-btn" title="Download" href="${fileUrl(`/shipments/${s.id}/pdf`, { copy: c.key, download: 1 })}">${icon('download')}</a></div>`)}
      ${copies.length > 1 ? html`<a class="btn btn-sm" target="_blank" rel="noopener" href="${fileUrl(`/shipments/${s.id}/pdf`, { copy: 'all' })}">${icon('file', 15)} All ${copies.length} copies (print)</a>` : ''}
    </div></section>`;
  }

  function photosCard() {
    const canAttach = can('shipments.attach') && s.phase !== 'cancelled';
    if (!s.attachments.length && !canAttach) return '';
    return html`<section class="card"><div class="card-head"><h3>Photos &amp; documents</h3>
      ${canAttach ? html`<div class="row"><select class="input" id="att-kind" style="width:auto;min-height:34px;padding:5px 8px">${Object.entries(KIND_LABEL).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select>
        <label class="btn btn-sm btn-primary">${icon('camera', 15)} Take photo<input type="file" accept="image/*" capture="environment" hidden data-upload></label>
        <label class="btn btn-sm">${icon('file', 15)} Upload<input type="file" accept="image/*,application/pdf" multiple hidden data-upload></label></div>` : ''}</div>
      ${s.attachments.length ? html`<div class="thumbs">${s.attachments.map((a) => html`<button class="thumb" data-att="${a.id}" title="${a.filename}">
        ${a.mime.startsWith('image/') && a.mime !== 'image/heic' ? html`<img loading="lazy" src="${fileUrl(`/shipments/${s.id}/attachments/${a.id}`)}" alt="${a.caption || a.filename}">` : html`<span>${icon('file', 28)}<br>${a.filename}</span>`}
        <span class="k">${KIND_LABEL[a.kind] || a.kind}</span></button>`)}</div>` : html`<p class="muted small">No photos yet. Capture pickup condition, damage or proof of delivery.</p>`}
    </section>`;
  }

  function timeline() {
    const evs = [...s.events].reverse();
    return html`<ul class="timeline">${evs.map((e) => {
      const to = e.to_status ? statusInfo(e.to_status) : null;
      const text = e.type === 'status' ? html`Status changed to <b>${to.label}</b>${e.message ? html`<div class="muted small">“${e.message}”</div>` : ''}` : e.message;
      return html`<li style="--c:${to?.color || (e.type === 'signature' ? '#16a34a' : '#94a3b8')}"><div>${text}</div>
        <div class="when">${fmtDateTime(e.created_at)} · ${e.user_name || 'System'}${e.lat != null ? html` · <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${e.lat},${e.lng}">location</a>` : ''}</div></li>`;
    })}</ul>`;
  }

  async function collect(party) {
    const cfg = s.signature_state.parties[party];
    const defaults = { shipper: s.shipper.contact_name, receiver: s.receiver.contact_name, carrier: s.carrier.driver_name };
    return openSignDialog({ party, cfg, shipmentNumber: s.number, defaultName: role() === party ? store.me.name : defaults[party] || '',
      submit: async (payload) => { s = await api(`/shipments/${s.id}/signatures`, { method: 'POST', body: payload }); draw(); } });
  }

  async function changeStatus(key) {
    let target = s.next_statuses.find((n) => n.key === key);
    // Collect required signatures first (e.g. receiver signs before "Delivered").
    for (const party of target.missingSignatures) {
      if (!(SIGN_PARTIES[role()] || []).includes(party)) return toast(`${s.signature_state.parties[party].label} signature is required first.`, 'err');
      toast(`${s.signature_state.parties[party].label} signature required before "${target.label}"`);
      if (!(await collect(party))) return;
    }
    target = s.next_statuses.find((n) => n.key === key) || target;
    const needsNote = ['cancelled'].includes(target.phase) || /delay|exception|hold/i.test(target.label);
    const ok = await confirmDialog(html`Change status to <b>${target.label}</b>?`, { okLabel: target.label, danger: target.phase === 'cancelled', input: needsNote ? 'Reason / note' : 'Note (optional)' });
    if (!ok) return;
    const loc = await getLocation(3000);
    try {
      s = await api(`/shipments/${s.id}/status`, { method: 'POST', body: { status: key, note: ok.note, ...(loc || {}) } });
      toast(`Status: ${target.label}`);
      draw();
    } catch (err) { toast(err.message, 'err'); }
  }

  async function share(party) {
    const res = await api(`/shipments/${s.id}/share`, { method: 'POST', body: { party, days: 7 } });
    const url = `${location.origin}${res.url}`;
    const m = modal({ title: `Signing link for ${party}`, body: html`<p class="muted small">Anyone with this link can view the ${party} copy and sign as ${party} until ${fmtDate(res.expires_at)}. Send it by email or text.</p>
      <input class="input" readonly value="${url}" onclick="this.select()"><div class="modal-actions">
      <a class="btn" href="mailto:${(party === 'receiver' ? s.receiver.email : s.shipper.email) || ''}?subject=${encodeURIComponent(`${settings.documents.title} ${s.number}`)}&body=${encodeURIComponent(`Please review and sign: ${url}`)}">Email</a>
      <a class="btn" href="sms:${(party === 'receiver' ? s.receiver.phone : s.shipper.phone) || ''}?&body=${encodeURIComponent(`${settings.branding.name} ${s.number}: ${url}`)}">Text</a>
      <button class="btn btn-primary" data-copy>Copy link</button></div>` });
    m.el.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard?.writeText(url).catch(() => {}); toast('Link copied'); m.close(); };
    s = await api(`/shipments/${s.id}`); draw();
  }

  function bind() {
    $$('[data-status]', el).forEach((b) => { b.onclick = () => changeStatus(b.dataset.status); });
    $$('[data-sign]', el).forEach((b) => { b.onclick = () => collect(b.dataset.sign); });
    $$('[data-share]', el).forEach((b) => { b.onclick = () => share(b.dataset.share); });
    $$('[data-upload]', el).forEach((inp) => {
      inp.onchange = async () => {
        const kind = $('#att-kind', el).value;
        for (const file of inp.files) {
          try {
            toast(`Uploading ${file.name}…`);
            const f = await prepareImage(file);
            s = await api(`/shipments/${s.id}/attachments`, { method: 'POST', body: { filename: f.name, mime: f.mime || file.type, data: f.data, kind } });
          } catch (err) { toast(err.message, 'err'); }
        }
        toast('Upload complete'); draw();
      };
    });
    $$('[data-att]', el).forEach((b) => {
      b.onclick = () => {
        const a = s.attachments.find((x) => String(x.id) === b.dataset.att);
        const src = fileUrl(`/shipments/${s.id}/attachments/${a.id}`);
        if (!a.mime.startsWith('image/') || a.mime === 'image/heic') return window.open(src, '_blank', 'noopener');
        const m = modal({ title: a.filename, wide: true, body: html`<div class="lightbox"><img src="${src}" alt=""></div>
          <p class="muted small" style="margin-top:8px">${KIND_LABEL[a.kind]} · uploaded by ${a.uploaded_by_name} · ${fmtDateTime(a.created_at)}</p>
          <div class="modal-actions"><a class="btn" href="${fileUrl(`/shipments/${s.id}/attachments/${a.id}`, { download: 1 })}">${icon('download', 15)} Download</a>
          ${can('shipments.edit') ? html`<button class="btn btn-danger" data-del>${icon('trash', 15)} Delete</button>` : ''}</div>` });
        const del = m.el.querySelector('[data-del]');
        if (del) del.onclick = async () => { s = await api(`/shipments/${s.id}/attachments/${a.id}`, { method: 'DELETE' }); m.close(); draw(); toast('File removed'); };
      };
    });
  }

  draw();
}
