'use strict';
// Bill of Lading renderer. One shipment record + the company's document template
// → Shipper / Receiver / Carrier copies (each clearly labelled, formatted for its party).
const PDFDocument = require('pdfkit');

const M = 36; // page margin
const GREY = '#475569', LIGHT = '#e2e8f0', INK = '#0f172a';

function fmtDate(v, tz, withTime = false) {
  if (!v) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const opts = { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'UTC' : tz, year: 'numeric', month: 'short', day: '2-digit' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
  return d.toLocaleString('en-CA', opts);
}
const fmtNum = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('en-CA', { maximumFractionDigits: 2 }));
const fmtCustom = (fd, v) => (fd.type === 'checkbox' ? (v ? 'Yes' : 'No') : fd.type === 'date' ? fmtDate(v) : fd.type === 'number' ? fmtNum(v) : (v ?? ''));
const partyLines = (p) => [p.name, p.address, [p.city, p.region, p.postal].filter(Boolean).join(', '), p.country,
  [p.contact_name, p.phone].filter(Boolean).join(' · '), p.email].filter(Boolean);

function imageFromDataUrl(dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || '');
  return m ? Buffer.from(m[2], 'base64') : null;
}

/**
 * Render a PDF for the given copies.
 * @param {{shipment, settings, company}} detail
 * @param {string[]} copies e.g. ['shipper','receiver','carrier']
 * @returns {Promise<Buffer>}
 */
function renderBol(detail, copies) {
  const { shipment: s, settings } = detail;
  const doc = new PDFDocument({ size: settings.documents.paperSize || 'LETTER', margin: M, bufferPages: true,
    info: { Title: `${settings.documents.title} ${s.number}`, Author: settings.branding.name, Creator: 'ShipDesk' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const copyDefs = copies.map((k) => settings.documents.copies.find((c) => c.key === k)).filter(Boolean);
  const pageCopy = []; // copy label per page, for footers
  copyDefs.forEach((copy, idx) => {
    if (idx > 0) doc.addPage();
    renderCopy(doc, detail, copy, idx + 1, copyDefs.length, pageCopy);
  });

  // Footers on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const copy = pageCopy[i] || copyDefs[0];
    doc.page.margins.bottom = 0; // writing inside the bottom margin must not trigger a page break
    const y = doc.page.height - M + 8;
    const w = doc.page.width - 2 * M;
    doc.save().moveTo(M, y - 4).lineTo(M + w, y - 4).lineWidth(0.5).strokeColor(LIGHT).stroke().restore();
    doc.font('Helvetica').fontSize(7).fillColor(GREY);
    doc.text(`${copy.label.toUpperCase()}  ·  ${s.number}`, M, y, { width: w / 2, lineBreak: false });
    doc.text(`Generated ${fmtDate(new Date().toISOString(), settings.timezone, true)} · ShipDesk`, M + w / 2, y, { width: w / 2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

function renderCopy(doc, detail, copy, n, total, pageCopy) {
  const { shipment: s, settings } = detail;
  const b = settings.branding;
  const W = doc.page.width - 2 * M;
  const primary = b.primaryColor || '#1e3a8a';
  const bottom = () => doc.page.height - M - 14;
  pageCopy[doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1] = copy;

  const copyBand = () => {
    doc.save().rect(0, 0, doc.page.width, 22).fill(copy.color).restore();
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#ffffff')
      .text(copy.label.toUpperCase(), M, 6, { width: W / 2, lineBreak: false })
      .font('Helvetica').fontSize(8).text(`Copy ${n} of ${total}  ·  ${s.number}`, M + W / 2, 7.5, { width: W / 2, align: 'right', lineBreak: false });
  };
  const newPage = () => {
    doc.addPage();
    pageCopy[doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1] = copy;
    copyBand();
    return 34;
  };
  const ensure = (y, need) => (y + need > bottom() ? newPage() : y);

  copyBand();
  let y = 34;

  // ── Header: brand left, document identity right ─────────────────────────────
  let textX = M;
  const logo = imageFromDataUrl(b.logo);
  if (logo) {
    try { doc.image(logo, M, y, { fit: [90, 54] }); textX = M + 100; } catch { /* ignore bad image */ }
  }
  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text(b.name || detail.company.name, textX, y, { width: W * 0.55 - (textX - M) });
  doc.font('Helvetica').fontSize(8).fillColor(GREY);
  [b.legalName && b.legalName !== b.name ? b.legalName : '', b.address, [b.phone, b.email].filter(Boolean).join('  ·  '), b.website].filter(Boolean)
    .forEach((l) => doc.text(l, textX, undefined, { width: W * 0.55 - (textX - M) }));
  const leftBottom = Math.max(doc.y, logo ? y + 56 : y);

  const rx = M + W * 0.55, rw = W * 0.45;
  doc.font('Helvetica-Bold').fontSize(16).fillColor(primary).text(settings.documents.title.toUpperCase(), rx, y, { width: rw, align: 'right' });
  if (settings.documents.subtitle) doc.font('Helvetica').fontSize(8).fillColor(GREY).text(settings.documents.subtitle, rx, undefined, { width: rw, align: 'right' });
  doc.moveDown(0.3);
  const idRows = [
    ['No.', s.number],
    ['Date', fmtDate(s.created_at, settings.timezone)],
    ['Type', settings.categories.find((c) => c.key === s.category)?.label || ''],
    ['Reference', s.reference], ['PO #', s.po_number],
  ].filter(([, v]) => v);
  idRows.forEach(([k, v], i) => {
    const yy = doc.y;
    doc.font('Helvetica').fontSize(i === 0 ? 9 : 8).fillColor(GREY).text(k, rx, yy, { width: rw - 130, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(i === 0 ? 11 : 8.5).fillColor(INK).text(v, rx + rw - 125, yy - (i === 0 ? 1 : 0), { width: 125, align: 'right' });
  });
  y = Math.max(leftBottom, doc.y) + 10;
  doc.save().moveTo(M, y).lineTo(M + W, y).lineWidth(1.5).strokeColor(primary).stroke().restore();
  y += 10;

  // ── Parties ───────────────────────────────────────────────────────────────
  const box = (x, yy, w, title, lines, extra = []) => {
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(primary).text(title.toUpperCase(), x + 8, yy + 6, { width: w - 16, characterSpacing: 0.5 });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(lines[0] || '—', x + 8, undefined, { width: w - 16 });
    doc.font('Helvetica').fontSize(8.5).fillColor('#1e293b');
    lines.slice(1).forEach((l) => doc.text(l, x + 8, undefined, { width: w - 16 }));
    if (extra.length) doc.moveDown(0.3);
    extra.forEach(([k, v]) => { doc.font('Helvetica-Bold').fontSize(8).fillColor(GREY).text(`${k}: `, x + 8, undefined, { continued: true, width: w - 16 }).font('Helvetica').fillColor(INK).text(v || '—'); });
    return doc.y + 6;
  };
  const half = (W - 10) / 2;
  const h1 = box(M, y, half, 'Ship From (Shipper)', partyLines(s.shipper), [['Pickup date', fmtDate(s.pickup_date)], ...(s.picked_up_at ? [['Picked up', fmtDate(s.picked_up_at, settings.timezone, true)]] : [])]);
  const h2 = box(M + half + 10, y, half, 'Ship To (Receiver / Consignee)', partyLines(s.receiver), [['Delivery date', fmtDate(s.delivery_date)], ...(s.delivered_at ? [['Delivered', fmtDate(s.delivered_at, settings.timezone, true)]] : [])]);
  const ph = Math.max(h1, h2) - y;
  doc.save().lineWidth(0.75).strokeColor('#cbd5e1').roundedRect(M, y, half, ph, 3).stroke().roundedRect(M + half + 10, y, half, ph, 3).stroke().restore();
  y += ph + 8;

  // ── Carrier strip ─────────────────────────────────────────────────────────
  const cf = settings.carrierFields || {};
  const c = s.carrier || {};
  const carrierCells = [
    cf.carrierName !== false && ['Carrier', c.name], ['Driver', [c.driver_name, c.driver_phone].filter(Boolean).join(' · ')],
    cf.vehicle !== false && ['Truck / Unit', c.vehicle], cf.trailer !== false && ['Trailer', c.trailer],
    cf.seal !== false && ['Seal #', c.seal], cf.pro !== false && ['PRO #', c.pro],
  ].filter(Boolean);
  y = cellGrid(doc, M, y, W, carrierCells, Math.min(6, carrierCells.length), primary);

  // ── Custom shipment fields visible on this copy ──────────────────────────
  const custom = settings.fields.shipment.filter((fd) => fd.copies.includes(copy.key))
    .map((fd) => [fd.label, String(fmtCustom(fd, s.custom[fd.key]))]).filter(([, v]) => v !== '');
  if (custom.length) y = cellGrid(doc, M, y + 4, W, custom, Math.min(4, custom.length), primary);
  y += 8;

  // ── Items table ───────────────────────────────────────────────────────────
  const ic = settings.itemColumns;
  const u = settings.units;
  const cols = [{ key: '#', label: '#', w: 20, align: 'center', get: (it) => String(it.position) }];
  if (ic.quantity.enabled) cols.push({ label: ic.quantity.label, w: 38, align: 'right', get: (it) => fmtNum(it.quantity), total: 'quantity' });
  if (ic.unit.enabled) cols.push({ label: ic.unit.label, w: 58, get: (it) => it.unit || '' });
  cols.push({ label: ic.description.label, w: 0, get: (it) => it.description || '' });
  settings.fields.item.filter((fd) => fd.copies.includes(copy.key)).forEach((fd) =>
    cols.push({ label: fd.label, w: fd.type === 'checkbox' ? 26 : fd.type === 'number' ? 44 : 62, align: fd.type === 'number' ? 'right' : fd.type === 'checkbox' ? 'center' : 'left',
      get: (it) => (fd.type === 'checkbox' ? (it.custom[fd.key] ? 'X' : '') : String(fmtCustom(fd, it.custom[fd.key]))) }));
  if (ic.dimensions.enabled) cols.push({ label: `L×W×H (${u.dimension})`, w: 70, align: 'center', get: (it) => ([it.length, it.width, it.height].some((v) => v != null) ? [it.length, it.width, it.height].map((v) => fmtNum(v) || '–').join('×') : '') });
  if (ic.weight.enabled) cols.push({ label: `${ic.weight.label} (${u.weight})`, w: 56, align: 'right', get: (it) => fmtNum(it.weight), total: 'weight' });
  const fixed = cols.reduce((a, col) => a + col.w, 0);
  const desc = cols.find((col) => col.w === 0);
  desc.w = Math.max(110, W - fixed);
  if (fixed + desc.w > W) { // squeeze optional columns proportionally when there are many
    const scale = (W - desc.w) / fixed;
    cols.forEach((col) => { if (col !== desc) col.w *= scale; });
  }

  const header = (yy) => {
    let h = 0;
    doc.font('Helvetica-Bold').fontSize(7);
    cols.forEach((col) => { h = Math.max(h, doc.heightOfString(col.label.toUpperCase(), { width: col.w - 6 })); });
    h += 8;
    doc.save().rect(M, yy, W, h).fill(primary).restore();
    let x = M;
    cols.forEach((col) => { doc.fillColor('#ffffff').text(col.label.toUpperCase(), x + 3, yy + 4, { width: col.w - 6, align: col.align || 'left' }); x += col.w; });
    return yy + h;
  };
  y = ensure(y, 60);
  y = header(y);
  doc.font('Helvetica').fontSize(8);
  s.items.forEach((it, idx) => {
    const vals = cols.map((col) => col.get(it));
    const h = Math.max(...vals.map((v, i) => doc.heightOfString(v || ' ', { width: cols[i].w - 6 }))) + 8;
    if (y + h > bottom()) { y = header(newPage()); doc.font('Helvetica').fontSize(8); }
    if (idx % 2) doc.save().rect(M, y, W, h).fill('#f8fafc').restore();
    let x = M;
    vals.forEach((v, i) => { doc.fillColor(INK).text(v, x + 3, y + 4, { width: cols[i].w - 6, align: cols[i].align || 'left' }); x += cols[i].w; });
    doc.save().moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LIGHT).stroke().restore();
    y += h;
  });
  // Totals
  y = ensure(y, 18);
  doc.save().rect(M, y, W, 16).fill('#f1f5f9').restore();
  let x = M;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK);
  cols.forEach((col, i) => {
    const t = col.total ? fmtNum(s.totals[col.total]) : i === 0 ? '' : col === desc ? `TOTAL  ·  ${s.items.length} line${s.items.length === 1 ? '' : 's'}` : '';
    if (t) doc.text(t, x + 3, y + 4.5, { width: col.w - 6, align: col.align || 'left', lineBreak: false });
    x += col.w;
  });
  y += 24;

  // ── Special instructions ─────────────────────────────────────────────────
  if (copy.show.instructions && s.instructions) {
    doc.font('Helvetica').fontSize(8.5);
    const h = doc.heightOfString(s.instructions, { width: W - 16 }) + 22;
    y = ensure(y, h + 4);
    doc.save().roundedRect(M, y, W, h, 3).fillAndStroke('#fffbeb', '#f59e0b').restore();
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#92400e').text('SPECIAL INSTRUCTIONS', M + 8, y + 6);
    doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(s.instructions, M + 8, y + 16, { width: W - 16 });
    y += h + 8;
  }

  // ── Terms ────────────────────────────────────────────────────────────────
  if (copy.show.terms && settings.documents.terms) {
    doc.font('Helvetica').fontSize(6.5);
    const h = doc.heightOfString(settings.documents.terms, { width: W });
    y = ensure(y, h + 6);
    doc.fillColor(GREY).text(settings.documents.terms, M, y, { width: W, align: 'justify' });
    y += h + 8;
  }

  // ── Copy notice ──────────────────────────────────────────────────────────
  if (copy.notice) {
    y = ensure(y, 22);
    doc.save().rect(M, y, 3, 14).fill(copy.color).restore();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(copy.color).text(copy.notice, M + 9, y + 3, { width: W - 10 });
    y = doc.y + 8;
  }

  // ── Signatures ───────────────────────────────────────────────────────────
  const parties = ['shipper', 'carrier', 'receiver'].filter((p) => settings.signatures[p].mode !== 'disabled');
  if (parties.length) {
    const sw = (W - 10 * (parties.length - 1)) / parties.length;
    y = ensure(y, 150);
    let maxH = 0;
    parties.forEach((p, i) => {
      const cfg = settings.signatures[p];
      const sig = s.signatures.find((x) => x.party === p);
      const bx = M + i * (sw + 10);
      let yy = y + 6;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(primary).text(`${cfg.label.toUpperCase()} SIGNATURE${cfg.mode === 'optional' ? ' (OPTIONAL)' : ''}`, bx + 8, yy, { width: sw - 16 });
      yy = doc.y + 2;
      if (cfg.statement) { doc.font('Helvetica').fontSize(6.3).fillColor(GREY).text(cfg.statement, bx + 8, yy, { width: sw - 16 }); yy = doc.y + 3; }
      const img = sig && imageFromDataUrl(sig.image);
      if (img) { try { doc.image(img, bx + 8, yy, { fit: [sw - 16, 42], align: 'center' }); } catch { /* ignore */ } }
      yy += 44;
      doc.save().moveTo(bx + 8, yy).lineTo(bx + sw - 8, yy).lineWidth(0.6).strokeColor('#94a3b8').stroke().restore();
      yy += 3;
      if (sig) {
        doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text(sig.signer_name, bx + 8, yy, { width: sw - 16 });
        doc.font('Helvetica').fontSize(7).fillColor(GREY).text(fmtDate(sig.signed_at, settings.timezone, true), bx + 8, undefined, { width: sw - 16 });
        if (sig.remarks) doc.font('Helvetica-Oblique').fontSize(7).fillColor('#b91c1c').text(`Remarks: ${sig.remarks}`, bx + 8, undefined, { width: sw - 16 });
      } else {
        doc.font('Helvetica').fontSize(7).fillColor(GREY).text('Print name: ____________________', bx + 8, yy, { width: sw - 16 })
          .text('Date / time: ___________________', bx + 8, undefined, { width: sw - 16 });
      }
      maxH = Math.max(maxH, doc.y - y + 6);
    });
    parties.forEach((p, i) => doc.save().lineWidth(0.75).strokeColor('#cbd5e1').roundedRect(M + i * (sw + 10), y, sw, maxH, 3).stroke().restore());
    y += maxH + 10;
  }

  // ── Chain of custody (carrier copy by default) ───────────────────────────
  if (copy.show.events && s.events.length) {
    y = ensure(y, 40);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(primary).text('CHAIN OF CUSTODY', M, y);
    y = doc.y + 2;
    doc.font('Helvetica').fontSize(7);
    for (const e of s.events) {
      const label = e.type === 'status' ? `Status: ${settings.statuses.find((x) => x.key === e.to_status)?.label || e.to_status}${e.message ? ` (${e.message})` : ''}` : e.message || e.type;
      const line = `${fmtDate(e.created_at, settings.timezone, true)}   ${label}   — ${e.user_name || 'System'}${e.lat != null ? `  [${e.lat.toFixed(4)}, ${e.lng.toFixed(4)}]` : ''}`;
      const h = doc.heightOfString(line, { width: W });
      y = ensure(y, h + 2);
      doc.fillColor('#334155').text(line, M, y, { width: W });
      y += h + 1.5;
    }
  }
}

function cellGrid(doc, x0, y, W, cells, perRow, primary) {
  const cw = W / perRow;
  for (let r = 0; r < cells.length; r += perRow) {
    const row = cells.slice(r, r + perRow);
    let h = 0;
    row.forEach(([, v]) => { doc.font('Helvetica').fontSize(8.5); h = Math.max(h, doc.heightOfString(v || '—', { width: cw - 12 })); });
    h += 20;
    row.forEach(([k, v], i) => {
      const x = x0 + i * cw;
      doc.save().lineWidth(0.5).strokeColor('#cbd5e1').rect(x, y, cw, h).stroke().restore();
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor(primary).text(k.toUpperCase(), x + 6, y + 4, { width: cw - 12, lineBreak: false, ellipsis: true });
      doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(v || '—', x + 6, y + 13, { width: cw - 12 });
    });
    y += h;
  }
  return y;
}

module.exports = { renderBol };
