import { api } from '../api.js';
import { html, icon, $ } from '../ui.js';
import { setHeader, can, store } from '../app.js';
import { bucketCards, shipmentTable, bindRowLinks } from '../components.js';

export async function render(el, _params, query) {
  setHeader('Shipments', can('shipments.create') ? html`<a class="btn btn-primary" href="#/shipments/new">${icon('plus')}<span>New shipment</span></a>` : '');
  const q = { limit: 50, offset: 0, ...query };
  const isDriver = store.me.role === 'driver';
  const summary = await api('/shipments/summary');
  const s = store.settings;
  let drivers = [];
  if (can('users.view')) drivers = (await api('/users?role=driver')).users;

  el.innerHTML = String(html`
    ${bucketCards(summary.counts, q.bucket || q.phase)}
    <section class="card" style="margin-top:16px">
      <form class="row" id="filters" style="margin-bottom:12px">
        <label class="search">${icon('search')}<input class="input" name="q" placeholder="Search number, reference, PO, customer, item…" value="${q.q || ''}"></label>
        <select class="input" name="status" style="width:auto"><option value="">All statuses</option>${s.statuses.map((x) => html`<option value="${x.key}" ${q.status === x.key ? 'selected' : ''}>${x.label}</option>`)}</select>
        <select class="input" name="category" style="width:auto"><option value="">All types</option>${s.categories.map((x) => html`<option value="${x.key}" ${q.category === x.key ? 'selected' : ''}>${x.label}</option>`)}</select>
        ${!isDriver && drivers.length ? html`<select class="input" name="driver" style="width:auto"><option value="">All drivers</option>${drivers.map((d) => html`<option value="${d.id}" ${String(q.driver) === String(d.id) ? 'selected' : ''}>${d.name}</option>`)}</select>` : ''}
        ${q.bucket || q.phase ? html`<a class="btn btn-ghost btn-sm" href="#/shipments">Clear filter ${icon('x', 14)}</a>` : ''}
      </form>
      <div id="results"><div class="loading"><span class="spinner"></span></div></div>
    </section>`);

  const form = $('#filters', el);
  const load = async () => {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null));
    const res = await api(`/shipments?${params}`);
    const pages = Math.ceil(res.total / q.limit);
    const page = Math.floor(q.offset / q.limit) + 1;
    $('#results', el).innerHTML = String(html`
      <p class="muted small">${res.total} shipment${res.total === 1 ? '' : 's'}</p>
      ${shipmentTable(res.shipments)}
      ${pages > 1 ? html`<div class="row" style="justify-content:center;margin-top:14px">
        <button class="btn btn-sm" data-page="-1" ${page <= 1 ? 'disabled' : ''}>Previous</button>
        <span class="muted small">Page ${page} of ${pages}</span>
        <button class="btn btn-sm" data-page="1" ${page >= pages ? 'disabled' : ''}>Next</button></div>` : ''}`);
    bindRowLinks(el);
    el.querySelectorAll('[data-page]').forEach((b) => { b.onclick = () => { q.offset = Math.max(0, q.offset + Number(b.dataset.page) * q.limit); load(); }; });
  };
  let t;
  form.oninput = (e) => {
    clearTimeout(t);
    t = setTimeout(() => { Object.assign(q, Object.fromEntries(new FormData(form)), { offset: 0 }); load(); }, e.target.name === 'q' ? 300 : 0);
  };
  form.onsubmit = (e) => e.preventDefault();
  await load();
}
