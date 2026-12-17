// Driver home: large, glanceable cards for today's work.
import { api } from '../api.js';
import { html } from '../ui.js';
import { setHeader, store } from '../app.js';
import { jobCard } from '../components.js';

export async function render(el) {
  setHeader('My deliveries');
  const { shipments } = await api('/shipments?bucket=active&limit=100');
  const groups = [
    ['On board — deliver next', shipments.filter((s) => ['picked_up', 'in_transit'].includes(s.phase))],
    ['Ready for pickup', shipments.filter((s) => s.phase === 'ready')],
    ['Upcoming', shipments.filter((s) => s.phase === 'new')],
  ];
  const sortByDate = (a, b) => String(a.delivery_date || '9').localeCompare(String(b.delivery_date || '9'));
  el.innerHTML = String(html`
    <p class="muted">Hi ${store.me.name.split(' ')[0]} — you have <b>${shipments.length}</b> active shipment${shipments.length === 1 ? '' : 's'}.</p>
    ${shipments.length ? groups.filter(([, list]) => list.length).map(([title, list]) => html`
      <h4 class="section-title" style="margin-top:18px">${title} (${list.length})</h4>
      ${list.sort(sortByDate).map(jobCard)}`)
    : html`<div class="empty"><h3>All done!</h3><p>No assigned deliveries right now.</p><a class="btn" href="#/shipments">View history</a></div>`}`);
}
