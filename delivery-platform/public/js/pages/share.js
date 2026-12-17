// Public page reached through a secure signing link (no account needed).
import { html, icon, fmtDate, fmtDateTime, fmtNum, cityLine, statusPill, setTimezone, toast } from '../ui.js';
import { openSignDialog } from '../signature.js';

export async function render(root, token) {
  const load = async () => {
    const res = await fetch(`/api/public/share/${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  let d;
  try { d = await load(); } catch (e) {
    root.innerHTML = String(html`<div class="public"><div class="empty"><h3>Link unavailable</h3><p>${e.message}</p></div></div>`);
    return;
  }
  const draw = () => {
    const { shipment: s, settings, branding, party } = d;
    setTimezone(settings.timezone);
    document.documentElement.style.setProperty('--brand', branding.primaryColor);
    document.title = `${settings.documents.title} ${s.number} · ${branding.name}`;
    const copy = settings.documents.copies[0];
    const info = s.signature_state.parties[party];
    const sig = s.signatures.find((x) => x.party === party);
    const ic = settings.itemColumns;
    root.innerHTML = String(html`<div class="public">
      <div class="public-head">${branding.logo ? html`<img src="${branding.logo}" alt="">` : html`<span class="brand-mark">${branding.name[0]}</span>`}
        <div><b style="font-size:1.1rem">${branding.name}</b><div class="muted small">${[branding.phone, branding.email].filter(Boolean).join(' · ')}</div></div></div>
      <section class="card" style="border-top:4px solid ${copy?.color || 'var(--brand)'}">
        <div class="row-between"><div><span class="muted small">${copy?.label || ''}</span><h2 style="margin:0">${settings.documents.title} ${s.number}</h2></div>${statusPill(s.status_info)}</div>
        <div class="grid grid-2" style="margin-top:14px">
          ${[['Ship from', s.shipper, s.picked_up_at ? `Picked up ${fmtDateTime(s.picked_up_at)}` : s.pickup_date ? `Pickup ${fmtDate(s.pickup_date)}` : ''],
             ['Ship to', s.receiver, s.delivered_at ? `Delivered ${fmtDateTime(s.delivered_at)}` : s.delivery_date ? `Due ${fmtDate(s.delivery_date)}` : '']].map(([t, p, n]) => html`
            <div class="party"><h4>${t}</h4><div class="name">${p.name}</div><p>${p.address}</p><p>${cityLine(p)} ${p.postal}</p>${n ? html`<span class="tag" style="margin-top:6px">${n}</span>` : ''}</div>`)}
        </div>
        ${s.carrier.name || s.carrier.driver_name ? html`<p class="small" style="margin-top:12px">${icon('truck', 15)} ${[s.carrier.name, s.carrier.driver_name, s.carrier.vehicle].filter(Boolean).join(' · ')}</p>` : ''}
        <div class="table-wrap" style="margin-top:10px"><table class="table"><thead><tr>${ic.quantity.enabled ? html`<th class="num">${ic.quantity.label}</th>` : ''}<th>${ic.description.label}</th>
          ${settings.fields.item.map((f) => html`<th>${f.label}</th>`)}${ic.weight.enabled ? html`<th class="num">${ic.weight.label} (${settings.units.weight})</th>` : ''}</tr></thead>
          <tbody>${s.items.map((it) => html`<tr>${ic.quantity.enabled ? html`<td class="num">${fmtNum(it.quantity)} ${it.unit}</td>` : ''}<td>${it.description}</td>
            ${settings.fields.item.map((f) => html`<td>${f.type === 'checkbox' ? (it.custom[f.key] ? 'Yes' : '') : it.custom[f.key] ?? ''}</td>`)}${ic.weight.enabled ? html`<td class="num">${fmtNum(it.weight)}</td>` : ''}</tr>`)}</tbody></table></div>
        ${s.instructions ? html`<div class="instructions" style="margin-top:12px">${s.instructions}</div>` : ''}
      </section>
      <section class="card">
        <h3>${info.label} signature</h3>
        ${sig ? html`<div class="sig signed"><img src="${sig.image}" alt=""><div class="small" style="grid-column:1/-1"><b>${sig.signer_name}</b> · ${fmtDateTime(sig.signed_at)}${sig.remarks ? html`<div style="color:#b91c1c">Remarks: ${sig.remarks}</div>` : ''}</div></div>
          <p class="muted small" style="margin-top:10px">Thank you — your signature has been recorded.</p>`
          : s.phase === 'cancelled' ? html`<p class="muted">This shipment was cancelled.</p>`
          : html`${info.statement ? html`<p class="statement">${info.statement}</p>` : ''}<button class="btn btn-primary btn-lg btn-block" id="sign" style="margin-top:12px">${icon('pen')} Review &amp; sign</button>`}
        <a class="btn btn-block" style="margin-top:10px" target="_blank" rel="noopener" href="/api/public/share/${encodeURIComponent(token)}/pdf">${icon('download')} Download ${copy?.label || 'copy'} (PDF)</a>
      </section>
      <p class="muted small" style="text-align:center">Secured by ShipDesk</p>
    </div>`);
    const btn = root.querySelector('#sign');
    if (btn) btn.onclick = () => openSignDialog({ party, cfg: info, shipmentNumber: s.number, defaultName: s[party]?.contact_name || '',
      submit: async (payload) => {
        const res = await fetch(`/api/public/share/${encodeURIComponent(token)}/sign`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        d = data; draw(); toast('Signed. Thank you!');
      } });
  };
  draw();
}
