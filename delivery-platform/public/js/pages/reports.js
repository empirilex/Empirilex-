import { api, fileUrl } from '../api.js';
import { html, icon, fmtNum, fmtDate, $ } from '../ui.js';
import { setHeader, store } from '../app.js';
import { PHASE_COLORS } from '../components.js';

const iso = (d) => d.toISOString().slice(0, 10);

export async function render(el, _p, query) {
  const to = query.to || iso(new Date());
  const from = query.from || iso(new Date(Date.now() - 29 * 86400_000));
  setHeader('Reports', html`<a class="btn" href="${fileUrl('/reports/export.csv', { from, to })}">${icon('download')}<span>Export CSV</span></a>`);
  const r = await api(`/reports/summary?from=${from}&to=${to}`);
  const t = r.totals;
  const onTime = t.with_due ? Math.round((t.on_time / t.with_due) * 100) : null;
  const maxDaily = Math.max(1, ...r.daily.map((d) => d.created));
  const bars = (rows, total, color) => rows.map((x) => html`<div style="margin-bottom:10px"><div class="row-between small"><span>${x.label}</span><b>${x.n}</b></div>
    <div class="bar" style="--c:${x.color || color}"><i style="width:${total ? (x.n / total) * 100 : 0}%"></i></div></div>`);

  el.innerHTML = String(html`
    <form class="row card" id="range" style="margin-bottom:16px">
      <label class="field"><span>From</span><input class="input" type="date" name="from" value="${from}"></label>
      <label class="field"><span>To</span><input class="input" type="date" name="to" value="${to}"></label>
      <div class="chips" style="align-self:flex-end">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months']].map(([n, l]) => html`<button type="button" class="chip" data-days="${n}">${l}</button>`)}</div>
    </form>
    <div class="stats">
      <div class="stat"><b>${t.shipments || 0}</b><span>Shipments created</span></div>
      <div class="stat" style="--c:${PHASE_COLORS.delivered}"><b>${t.delivered || 0}</b><span>Delivered</span></div>
      <div class="stat" style="--c:#0ea5e9"><b>${onTime == null ? '—' : `${onTime}%`}</b><span>On-time delivery</span></div>
      <div class="stat" style="--c:#8b5cf6"><b>${t.avg_transit_hours == null ? '—' : `${fmtNum(t.avg_transit_hours.toFixed(1))} h`}</b><span>Avg pickup → delivery</span></div>
      <div class="stat" style="--c:${PHASE_COLORS.pending_signatures}"><b>${t.pending_signatures || 0}</b><span>Pending signatures</span></div>
      <div class="stat" style="--c:#f59e0b"><b>${fmtNum(Math.round(t.weight))}</b><span>Total ${r.units.weight} shipped</span></div>
    </div>
    <div class="grid grid-2" style="margin-top:16px">
      <section class="card"><h3>Shipments per day</h3>
        <div class="chart">${r.daily.map((d) => html`<div class="col" title="${fmtDate(d.day)}: ${d.created} created, ${d.delivered} delivered"><i style="height:${(d.created / maxDaily) * 140}px"></i></div>`)}</div>
        <div class="legend" style="margin-top:8px"><span style="--c:var(--brand)">Created</span><span class="muted">${fmtDate(from)} – ${fmtDate(to)}</span></div></section>
      <section class="card"><h3>By status</h3>${r.byStatus.length ? bars(r.byStatus, t.shipments) : html`<p class="muted">No data.</p>`}</section>
      <section class="card"><h3>By type</h3>${r.byCategory.length ? bars(r.byCategory, t.shipments, 'var(--brand)') : html`<p class="muted">No data.</p>`}</section>
      <section class="card"><h3>Driver performance</h3>
        ${r.byDriver.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Driver</th><th class="num">Assigned</th><th class="num">Delivered</th><th class="num">On time</th></tr></thead>
          <tbody>${r.byDriver.map((d) => html`<tr><td>${d.label}</td><td class="num">${d.n}</td><td class="num">${d.delivered || 0}</td><td class="num">${d.delivered ? `${Math.round(((d.on_time || 0) / d.delivered) * 100)}%` : '—'}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">No data.</p>`}
      </section>
    </div>
    <p class="muted small" style="margin-top:12px">Report covers shipments created in the selected period · ${store.company.name}</p>`);

  const f = $('#range', el);
  const go = (a, b) => { location.hash = `#/reports?from=${a}&to=${b}`; };
  f.onchange = () => go(f.from.value, f.to.value);
  el.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => go(iso(new Date(Date.now() - (Number(b.dataset.days) - 1) * 86400_000)), iso(new Date())); });
}
