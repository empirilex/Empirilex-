'use strict';
const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { get, all, run, tx, UPLOAD_DIR } = require('../db');
const { requireCap, shipmentScope, canDownloadCopy } = require('../permissions');
const svc = require('../shipments');
const { renderBol } = require('../pdf');
const { ValidationError } = require('../settings');
const { PHASES } = require('../presets');

const r = express.Router();
const MIME_OK = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'application/pdf': '.pdf' };
const MAX_FILE = 10 * 1024 * 1024;

/** SQL: shipment `s` has a required signature that is due but missing. */
function pendingSignatureSql(settings) {
  const rank = svc.PHASE_RANK;
  const clauses = ['shipper', 'carrier', 'receiver'].filter((p) => settings.signatures[p].mode === 'required').map((p) => {
    const phases = PHASES.filter((ph) => ph !== 'cancelled' && rank[ph] >= rank[settings.signatures[p].at]).map((ph) => `'${ph}'`).join(',');
    return `(s.phase IN (${phases}) AND NOT EXISTS (SELECT 1 FROM signatures g WHERE g.shipment_id = s.id AND g.party = '${p}'))`;
  });
  return clauses.length ? `(${clauses.join(' OR ')})` : '0';
}

function listQuery(req, settings) {
  const scope = shipmentScope(req.user);
  const where = [scope.where];
  const params = [...scope.params];
  const q = req.query;
  if (q.bucket === 'pending_signatures') where.push(pendingSignatureSql(settings));
  else if (q.bucket === 'active') where.push("s.phase NOT IN ('delivered','cancelled')");
  else if (q.phase && PHASES.includes(q.phase)) { where.push('s.phase = ?'); params.push(q.phase); }
  if (q.status) { where.push('s.status = ?'); params.push(String(q.status)); }
  if (q.category) { where.push('s.category = ?'); params.push(String(q.category)); }
  if (q.driver) { where.push('s.driver_id = ?'); params.push(Number(q.driver)); }
  if (q.from) { where.push('date(s.created_at) >= date(?)'); params.push(String(q.from)); }
  if (q.to) { where.push('date(s.created_at) <= date(?)'); params.push(String(q.to)); }
  if (q.q) {
    const like = `%${String(q.q).trim()}%`;
    where.push(`(s.number LIKE ? OR s.reference LIKE ? OR s.po_number LIKE ? OR json_extract(s.shipper,'$.name') LIKE ? OR json_extract(s.receiver,'$.name') LIKE ?
      OR json_extract(s.receiver,'$.city') LIKE ? OR EXISTS (SELECT 1 FROM shipment_items i WHERE i.shipment_id = s.id AND (i.description LIKE ? OR i.custom LIKE ?)))`);
    params.push(like, like, like, like, like, like, like, like);
  }
  return { where: where.join(' AND '), params };
}

r.get('/shipments', (req, res) => {
  const { settings } = svc.loadCompany(req.companyId);
  const { where, params } = listQuery(req, settings);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const total = get(`SELECT COUNT(*) AS n FROM shipments s WHERE ${where}`, ...params).n;
  const pendingSql = pendingSignatureSql(settings);
  const rows = all(`SELECT s.*, u.name AS driver_name, ${pendingSql} AS pending_signatures,
      (SELECT COUNT(*) FROM shipment_items i WHERE i.shipment_id = s.id) AS item_count,
      (SELECT SUM(weight) FROM shipment_items i WHERE i.shipment_id = s.id) AS total_weight
    FROM shipments s LEFT JOIN users u ON u.id = s.driver_id
    WHERE ${where} ORDER BY s.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
  res.json({
    total,
    shipments: rows.map((row) => {
      const s = svc.hydrate(row);
      return { id: s.id, number: s.number, category: s.category, status: s.status, phase: s.phase, reference: s.reference, po_number: s.po_number,
        shipper: { name: s.shipper.name, city: s.shipper.city }, receiver: { name: s.receiver.name, city: s.receiver.city, address: s.receiver.address, phone: s.receiver.phone },
        driver_id: s.driver_id, driver_name: s.driver_name, pickup_date: s.pickup_date, delivery_date: s.delivery_date,
        delivered_at: s.delivered_at, item_count: s.item_count, total_weight: s.total_weight, pending_signatures: !!s.pending_signatures, created_at: s.created_at, updated_at: s.updated_at };
    }),
  });
});

r.get('/shipments/summary', (req, res) => {
  const { settings } = svc.loadCompany(req.companyId);
  const scope = shipmentScope(req.user);
  const counts = Object.fromEntries(PHASES.map((p) => [p, 0]));
  all(`SELECT s.phase, COUNT(*) AS n FROM shipments s WHERE ${scope.where} GROUP BY s.phase`, ...scope.params).forEach((row) => { counts[row.phase] = row.n; });
  counts.pending_signatures = get(`SELECT COUNT(*) AS n FROM shipments s WHERE ${scope.where} AND ${pendingSignatureSql(settings)}`, ...scope.params).n;
  counts.today_deliveries = get(`SELECT COUNT(*) AS n FROM shipments s WHERE ${scope.where} AND s.delivery_date = date('now','localtime') AND s.phase NOT IN ('delivered','cancelled')`, ...scope.params).n;
  counts.delivered_today = get(`SELECT COUNT(*) AS n FROM shipments s WHERE ${scope.where} AND date(s.delivered_at) = date('now')`, ...scope.params).n;
  res.json({ counts });
});

r.post('/shipments', requireCap('shipments.create'), (req, res) => {
  const id = svc.createShipment(req.user, req.body || {});
  res.status(201).json(svc.getShipmentDetail(req.user, id).shipment);
});

r.get('/shipments/:id', (req, res) => {
  const { shipment } = svc.getShipmentDetail(req.user, req.params.id);
  res.json(shipment);
});

r.put('/shipments/:id', requireCap('shipments.edit'), (req, res) => {
  svc.updateShipment(req.user, req.params.id, req.body || {});
  res.json(svc.getShipmentDetail(req.user, req.params.id).shipment);
});

r.delete('/shipments/:id', requireCap('shipments.delete'), (req, res) => {
  const s = svc.findShipment(req.user, req.params.id);
  const files = all('SELECT stored_name FROM attachments WHERE shipment_id = ? AND company_id = ?', s.id, req.companyId);
  run('DELETE FROM shipments WHERE id = ? AND company_id = ?', s.id, req.companyId);
  files.forEach((f) => fs.rm(path.join(UPLOAD_DIR, String(req.companyId), f.stored_name), { force: true }, () => {}));
  res.json({ ok: true });
});

r.post('/shipments/:id/status', (req, res) => {
  const b = req.body || {};
  try {
    svc.changeStatus(req.user, req.params.id, String(b.status || ''), { note: b.note, lat: b.lat, lng: b.lng });
  } catch (e) {
    if (e.missingSignatures) return res.status(409).json({ error: e.message, missingSignatures: e.missingSignatures });
    throw e;
  }
  res.json(svc.getShipmentDetail(req.user, req.params.id).shipment);
});

r.post('/shipments/:id/signatures', (req, res) => {
  svc.addSignature(req.user, req.params.id, req.body || {}, { ip: req.ip, userAgent: req.get('user-agent') });
  res.status(201).json(svc.getShipmentDetail(req.user, req.params.id).shipment);
});

r.delete('/shipments/:id/signatures/:party', requireCap('settings.manage'), (req, res) => {
  const s = svc.findShipment(req.user, req.params.id);
  const result = run('DELETE FROM signatures WHERE shipment_id = ? AND company_id = ? AND party = ?', s.id, req.companyId, String(req.params.party));
  if (!result.changes) return res.status(404).json({ error: 'Signature not found.' });
  svc.logEvent(req.user, s.id, 'signature', { message: `${req.params.party} signature voided${req.body?.reason ? `: ${String(req.body.reason).slice(0, 200)}` : ''}` });
  res.json(svc.getShipmentDetail(req.user, s.id).shipment);
});

// ── Photos & supporting documents ──────────────────────────────────────────
r.post('/shipments/:id/attachments', requireCap('shipments.attach'), (req, res) => {
  const s = svc.findShipment(req.user, req.params.id);
  const { filename, mime, data, kind, caption } = req.body || {};
  if (!MIME_OK[mime]) throw new ValidationError('Only photos (JPG, PNG, WEBP, HEIC) and PDF files are allowed.');
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length) throw new ValidationError('The file is empty.');
  if (buf.length > MAX_FILE) throw new ValidationError('Files must be 10 MB or smaller.');
  const stored = `${crypto.randomBytes(16).toString('hex')}${MIME_OK[mime]}`;
  const dir = path.join(UPLOAD_DIR, String(req.companyId));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, stored), buf);
  const k = ['photo', 'document', 'damage', 'pod'].includes(kind) ? kind : (mime === 'application/pdf' ? 'document' : 'photo');
  const name = String(filename || 'upload').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  tx(() => {
    run(`INSERT INTO attachments (company_id, shipment_id, kind, filename, mime, size, stored_name, caption, uploaded_by, uploaded_by_name)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, req.companyId, s.id, k, name, mime, buf.length, stored, String(caption || '').slice(0, 300) || null, req.user.id, req.user.name);
    svc.logEvent(req.user, s.id, 'attachment', { message: `${k === 'damage' ? 'Damage photo' : k === 'document' ? 'Document' : 'Photo'} uploaded: ${name}` });
  });
  res.status(201).json(svc.getShipmentDetail(req.user, s.id).shipment);
});

r.get('/shipments/:id/attachments/:aid', (req, res) => {
  const s = svc.findShipment(req.user, req.params.id); // enforces tenant + role scope
  const a = get('SELECT * FROM attachments WHERE id = ? AND shipment_id = ? AND company_id = ?', Number(req.params.aid), s.id, req.companyId);
  if (!a) return res.status(404).json({ error: 'File not found.' });
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${a.filename.replace(/"/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(UPLOAD_DIR, String(req.companyId), a.stored_name));
});

r.delete('/shipments/:id/attachments/:aid', requireCap('shipments.edit'), (req, res) => {
  const s = svc.findShipment(req.user, req.params.id);
  const a = get('SELECT * FROM attachments WHERE id = ? AND shipment_id = ? AND company_id = ?', Number(req.params.aid), s.id, req.companyId);
  if (!a) return res.status(404).json({ error: 'File not found.' });
  run('DELETE FROM attachments WHERE id = ?', a.id);
  fs.rm(path.join(UPLOAD_DIR, String(req.companyId), a.stored_name), { force: true }, () => {});
  svc.logEvent(req.user, s.id, 'attachment', { message: `File removed: ${a.filename}` });
  res.json(svc.getShipmentDetail(req.user, s.id).shipment);
});

// ── Documents: Shipper / Receiver / Carrier copies ─────────────────────────
r.get('/shipments/:id/pdf', async (req, res) => {
  const detail = svc.getShipmentDetail(req.user, req.params.id);
  const enabled = detail.settings.documents.copies.filter((c) => c.enabled).map((c) => c.key);
  const requested = req.query.copy === 'all' || !req.query.copy ? enabled : String(req.query.copy).split(',');
  const copies = requested.filter((c) => enabled.includes(c) && canDownloadCopy(req.user, c));
  if (!copies.length) return res.status(403).json({ error: 'You cannot download this copy.' });
  const pdf = await renderBol(detail, copies);
  const label = copies.length > 1 ? 'all-copies' : `${copies[0]}-copy`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${detail.shipment.number}-${label}.pdf"`);
  res.send(pdf);
});

// ── Remote signing / viewing links for shipper & receiver ─────────────────
r.post('/shipments/:id/share', requireCap('shipments.share'), (req, res) => {
  const s = svc.findShipment(req.user, req.params.id);
  const party = String(req.body?.party || '');
  if (!['shipper', 'receiver', 'carrier'].includes(party)) throw new ValidationError('Unknown party.');
  const days = Math.min(30, Math.max(1, parseInt(req.body?.days, 10) || 7));
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + days * 86400_000).toISOString();
  run('INSERT INTO share_links (token, company_id, shipment_id, party, created_by, expires_at) VALUES (?,?,?,?,?,?)', token, req.companyId, s.id, party, req.user.id, expires);
  svc.logEvent(req.user, s.id, 'link', { message: `${party[0].toUpperCase() + party.slice(1)} link created (expires in ${days} days)` });
  res.status(201).json({ token, url: `/#/share/${token}`, expires_at: expires });
});

module.exports = { router: r, pendingSignatureSql };
