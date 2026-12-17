import { api } from '../api.js';
import { html, icon, timeAgo } from '../ui.js';
import { setHeader, can, store } from '../app.js';
import { bucketCards, shipmentTable, bindRowLinks } from '../components.js';

export async function render(el) {
  setHeader('Dashboard', can('shipments.create') ? html`<a class="btn btn-primary" href="#/shipments/new">${icon('plus')}<span>New shipment</span></a>` : '');
  const [summary, active, pending] = await Promise.all([
    api('/shipments/summary'),
    api('/shipments?bucket=active&limit=12'),
    api('/shipments?bucket=pending_signatures&limit=6'),
  ]);
  const c = summary.counts;
  const hour = new Date().getHours();
  el.innerHTML = String(html`
    <div class="row-between" style="margin-bottom:16px">
      <div><h2 style="margin:0">Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${store.me.name.split(' ')[0]}</h2>
      <p class="muted" style="margin:0">${c.today_deliveries} deliveries scheduled today · ${c.delivered_today} delivered today</p></div>
    </div>
    ${bucketCards(c)}
    <div class="detail-grid" style="margin-top:18px">
      <section class="card">
        <div class="card-head"><h3>Active shipments</h3><a href="#/shipments?bucket=active" class="small">View all</a></div>
        ${shipmentTable(active.shipments, { empty: 'No active shipments. Create your first one!' })}
      </section>
      <aside class="stack">
        <section class="card">
          <div class="card-head"><h3>${icon('pen')} Pending signatures</h3><span class="tag ${c.pending_signatures ? 'tag-err' : 'tag-ok'}">${c.pending_signatures}</span></div>
          ${pending.shipments.length ? html`<div class="stack">${pending.shipments.map((s) => html`<a class="copy-btn" href="#/shipments/${s.id}" style="--c:#dc2626"><span class="sw"></span><span><b>${s.number}</b><small>${s.receiver.name} · updated ${timeAgo(s.updated_at)}</small></span></a>`)}</div>`
            : html`<p class="muted small">All required signatures are collected.</p>`}
        </section>
        ${c.new ? html`<section class="card"><div class="card-head"><h3>Needs dispatch</h3></div>
          <p class="muted small">${c.new} shipment${c.new === 1 ? '' : 's'} not yet released for pickup.</p>
          <a class="btn btn-sm" href="#/shipments?phase=new">Review</a></section>` : ''}
      </aside>
    </div>`);
  bindRowLinks(el);
}
