// Shipper / receiver portal: their own shipments only (scoped server-side).
import { api } from '../api.js';
import { html, icon } from '../ui.js';
import { setHeader, store } from '../app.js';
import { jobCard } from '../components.js';

export async function render(el) {
  const isReceiver = store.me.role === 'receiver';
  setHeader(isReceiver ? 'Incoming deliveries' : 'My shipments');
  const [{ shipments }, pending] = await Promise.all([api('/shipments?limit=100'), api('/shipments?bucket=pending_signatures&limit=100')]);
  const active = shipments.filter((s) => !['delivered', 'cancelled'].includes(s.phase));
  const done = shipments.filter((s) => ['delivered', 'cancelled'].includes(s.phase));
  el.innerHTML = String(html`
    <p class="muted">${store.company.name} shares your ${isReceiver ? 'delivery receipts' : 'bills of lading'} here. Open a shipment to review it, sign, or download your copy.</p>
    ${pending.shipments.length ? html`<div class="alert alert-info" style="margin-bottom:12px">${icon('pen')}<div>${pending.shipments.length} shipment(s) awaiting signatures.</div></div>` : ''}
    <h4 class="section-title" style="margin-top:12px">In progress (${active.length})</h4>
    ${active.length ? active.map(jobCard) : html`<p class="muted small">Nothing in progress.</p>`}
    <h4 class="section-title" style="margin-top:22px">Completed (${done.length})</h4>
    ${done.length ? done.map(jobCard) : html`<p class="muted small">No completed shipments yet.</p>`}`);
}
