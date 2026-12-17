'use strict';
const express = require('express');
const { get, all } = require('../db');
const { requireCap } = require('../permissions');
const svc = require('../shipments');
const { pendingSignatureSql } = require('./shipments');

const r = express.Router();
r.use('/reports', requireCap('reports.view'));

function range(req) {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : new Date().toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  return { from, to };
}

r.get('/reports/summary', (req, res) => {
  const { settings } = svc.loadCompany(req.companyId);
  const { from, to } = range(req);
  const base = 'FROM shipments s WHERE s.company_id = ? AND date(s.created_at) BETWEEN date(?) AND date(?)';
  const p = [req.companyId, from, to];
  const byPhase = all(`SELECT s.phase AS key, COUNT(*) AS n ${base} GROUP BY s.phase`, ...p);
  const byStatus = all(`SELECT s.status AS key, COUNT(*) AS n ${base} GROUP BY s.status ORDER BY n DESC`, ...p)
    .map((x) => ({ ...x, label: settings.statuses.find((st) => st.key === x.key)?.label || x.key, color: settings.statuses.find((st) => st.key === x.key)?.color }));
  const byCategory = all(`SELECT s.category AS key, COUNT(*) AS n ${base} GROUP BY s.category ORDER BY n DESC`, ...p)
    .map((x) => ({ ...x, label: settings.categories.find((c) => c.key === x.key)?.label || x.key || 'Uncategorised' }));
  const byDriver = all(`SELECT COALESCE(u.name, 'Unassigned') AS label, COUNT(*) AS n,
      SUM(s.phase = 'delivered') AS delivered,
      SUM(s.phase = 'delivered' AND s.delivery_date IS NOT NULL AND date(s.delivered_at) <= date(s.delivery_date)) AS on_time
    FROM shipments s LEFT JOIN users u ON u.id = s.driver_id
    WHERE s.company_id = ? AND date(s.created_at) BETWEEN date(?) AND date(?) GROUP BY s.driver_id ORDER BY n DESC`, ...p);
  const totals = get(`SELECT COUNT(*) AS shipments, SUM(s.phase = 'delivered') AS delivered, SUM(s.phase = 'cancelled') AS cancelled,
      SUM(s.phase = 'delivered' AND s.delivery_date IS NOT NULL) AS with_due,
      SUM(s.phase = 'delivered' AND s.delivery_date IS NOT NULL AND date(s.delivered_at) <= date(s.delivery_date)) AS on_time,
      AVG(CASE WHEN s.delivered_at IS NOT NULL AND s.picked_up_at IS NOT NULL THEN (julianday(s.delivered_at) - julianday(s.picked_up_at)) * 24 END) AS avg_transit_hours,
      SUM(${pendingSignatureSql(settings)}) AS pending_signatures
    ${base}`, ...p);
  const weight = get(`SELECT SUM(i.weight) AS w, SUM(i.quantity) AS q FROM shipment_items i JOIN shipments s ON s.id = i.shipment_id
    WHERE s.company_id = ? AND date(s.created_at) BETWEEN date(?) AND date(?)`, ...p);
  const daily = all(`SELECT date(s.created_at) AS day, COUNT(*) AS created, SUM(s.phase = 'delivered') AS delivered ${base} GROUP BY day ORDER BY day`, ...p);
  res.json({ from, to, totals: { ...totals, weight: weight.w || 0, quantity: weight.q || 0 }, byPhase, byStatus, byCategory, byDriver, daily, units: settings.units });
});

const csvCell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

r.get('/reports/export.csv', (req, res) => {
  const { settings } = svc.loadCompany(req.companyId);
  const { from, to } = range(req);
  const rows = all(`SELECT s.*, u.name AS driver_name,
      (SELECT SUM(quantity) FROM shipment_items i WHERE i.shipment_id = s.id) AS qty,
      (SELECT SUM(weight) FROM shipment_items i WHERE i.shipment_id = s.id) AS weight,
      (SELECT signed_at FROM signatures g WHERE g.shipment_id = s.id AND g.party = 'receiver') AS receiver_signed_at,
      (SELECT signer_name FROM signatures g WHERE g.shipment_id = s.id AND g.party = 'receiver') AS receiver_signed_by
    FROM shipments s LEFT JOIN users u ON u.id = s.driver_id
    WHERE s.company_id = ? AND date(s.created_at) BETWEEN date(?) AND date(?) ORDER BY s.id`, req.companyId, from, to);
  const custom = settings.fields.shipment;
  const head = ['Number', 'Created', 'Category', 'Status', 'Reference', 'PO', 'Shipper', 'Shipper City', 'Receiver', 'Receiver City', 'Driver', 'Carrier',
    'Pickup Date', 'Delivery Date', 'Picked Up At', 'Delivered At', `Total Qty`, `Total Weight (${settings.units.weight})`, 'Received By', 'Received At', ...custom.map((f) => f.label)];
  const lines = [head.map(csvCell).join(',')];
  for (const row of rows) {
    const s = svc.hydrate(row);
    lines.push([s.number, s.created_at, settings.categories.find((c) => c.key === s.category)?.label || s.category, settings.statuses.find((x) => x.key === s.status)?.label || s.status,
      s.reference, s.po_number, s.shipper.name, s.shipper.city, s.receiver.name, s.receiver.city, s.driver_name, s.carrier.name, s.pickup_date, s.delivery_date,
      s.picked_up_at, s.delivered_at, s.qty, s.weight, s.receiver_signed_by, s.receiver_signed_at, ...custom.map((f) => s.custom[f.key])].map(csvCell).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="shipments-${from}-to-${to}.csv"`);
  res.send('\ufeff' + lines.join('\r\n'));
});

module.exports = r;
