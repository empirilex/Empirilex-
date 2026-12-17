// Shared shipment UI pieces.
import { html, statusPill, fmtDate, fmtNum, cityLine, icon } from './ui.js';
import { store, statusInfo, categoryLabel } from './app.js';

export const PHASE_COLORS = { new: '#64748b', ready: '#0ea5e9', picked_up: '#8b5cf6', in_transit: '#f59e0b', delivered: '#16a34a', cancelled: '#94a3b8', pending_signatures: '#dc2626' };

export function bucketCards(counts, active) {
  const items = [
    ['new', 'New shipments'], ['ready', 'Ready for pickup'], ['picked_up', 'Picked up'], ['in_transit', 'In transit'],
    ['delivered', 'Delivered'], ['pending_signatures', 'Pending signatures'], ['cancelled', 'Cancelled'],
  ];
  return html`<div class="stats">${items.map(([k, label]) => {
    const href = k === 'pending_signatures' ? '#/shipments?bucket=pending_signatures' : `#/shipments?phase=${k}`;
    return html`<a class="stat ${active === k ? 'active' : ''}" href="${href}" style="--c:${PHASE_COLORS[k]}"><b>${counts[k] ?? 0}</b><span>${label}</span></a>`;
  })}</div>`;
}

export function shipmentTable(rows, { empty = 'No shipments found.' } = {}) {
  if (!rows.length) return html`<div class="empty"><p>${empty}</p></div>`;
  const w = store.settings.units.weight;
  return html`<div class="table-wrap"><table class="table">
    <thead><tr><th>Number</th><th>Status</th><th>Shipper → Receiver</th><th class="hide-mobile">Driver</th><th class="hide-mobile">Delivery</th><th class="hide-mobile num">Weight</th></tr></thead>
    <tbody>${rows.map((s) => html`<tr class="click" data-href="#/shipments/${s.id}">
      <td><b class="nowrap">${s.number}</b><div class="muted small">${categoryLabel(s.category)}${s.reference ? ` · ${s.reference}` : ''}</div></td>
      <td>${statusPill(statusInfo(s.status))}${s.pending_signatures ? html`<div style="margin-top:4px"><span class="tag tag-err">Signature pending</span></div>` : ''}</td>
      <td><div>${s.shipper.name} <span class="muted">→</span> <b>${s.receiver.name}</b></div><div class="muted small">${cityLine(s.shipper)} → ${cityLine(s.receiver)}</div></td>
      <td class="hide-mobile">${s.driver_name || html`<span class="muted">Unassigned</span>`}</td>
      <td class="hide-mobile nowrap">${s.delivered_at ? html`<span class="tag tag-ok">${fmtDate(s.delivered_at)}</span>` : fmtDate(s.delivery_date)}</td>
      <td class="hide-mobile num">${s.total_weight ? `${fmtNum(s.total_weight)} ${w}` : ''}</td>
    </tr>`)}</tbody></table></div>`;
}

export function bindRowLinks(root) {
  root.querySelectorAll('tr[data-href]').forEach((tr) => { tr.onclick = (e) => { if (!e.target.closest('a,button')) location.hash = tr.dataset.href; }; });
}

/** Driver/portal card. */
export function jobCard(s) {
  const st = statusInfo(s.status);
  return html`<a class="job" href="#/shipments/${s.id}" style="--c:${st.color}">
    <div class="top"><b>${s.number}</b>${statusPill(st)}</div>
    <div class="to">${s.receiver.name}</div>
    <div class="addr">${[s.receiver.address, cityLine(s.receiver)].filter(Boolean).join(', ')}</div>
    <div class="meta"><span>${icon('box', 15)} ${s.item_count} item${s.item_count === 1 ? '' : 's'}</span>
      ${s.delivery_date ? html`<span>${icon('clock', 15)} ${fmtDate(s.delivery_date)}</span>` : ''}
      <span>From: ${s.shipper.name}</span>
      ${s.pending_signatures ? html`<span class="tag tag-err">Signature needed</span>` : ''}</div>
  </a>`;
}
