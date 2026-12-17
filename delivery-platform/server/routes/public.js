'use strict';
// Token-based access for shippers / receivers without accounts: view one copy and sign.
const express = require('express');
const { get } = require('../db');
const svc = require('../shipments');
const { renderBol } = require('../pdf');

const r = express.Router();

function resolve(token) {
  const link = get('SELECT * FROM share_links WHERE token = ?', String(token || ''));
  if (!link || link.expires_at < new Date().toISOString()) throw new svc.HttpError(404, 'This link is invalid or has expired.');
  const row = get('SELECT * FROM shipments WHERE id = ? AND company_id = ?', link.shipment_id, link.company_id);
  if (!row) throw new svc.HttpError(404, 'This link is invalid or has expired.');
  return { link, row };
}

/** Strip a detail object down to what one party's copy contains. */
function partyView(detail, party) {
  const { shipment: s, settings } = detail;
  const visible = (defs) => defs.filter((fd) => fd.copies.includes(party)).map((fd) => fd.key);
  const shipKeys = visible(settings.fields.shipment);
  const itemKeys = visible(settings.fields.item);
  return {
    party,
    branding: { name: settings.branding.name, logo: settings.branding.logo, primaryColor: settings.branding.primaryColor, accentColor: settings.branding.accentColor, phone: settings.branding.phone, email: settings.branding.email },
    settings: { fields: { shipment: settings.fields.shipment.filter((f) => shipKeys.includes(f.key)), item: settings.fields.item.filter((f) => itemKeys.includes(f.key)) },
      itemColumns: settings.itemColumns, units: settings.units, documents: { title: settings.documents.title, copies: settings.documents.copies.filter((c) => c.key === party) }, signatures: settings.signatures, timezone: settings.timezone },
    shipment: {
      number: s.number, status_info: s.status_info, phase: s.phase, reference: s.reference, po_number: s.po_number, pickup_date: s.pickup_date, delivery_date: s.delivery_date,
      picked_up_at: s.picked_up_at, delivered_at: s.delivered_at, shipper: s.shipper, receiver: s.receiver,
      carrier: { name: s.carrier.name, driver_name: s.carrier.driver_name, vehicle: s.carrier.vehicle }, instructions: s.instructions,
      custom: Object.fromEntries(shipKeys.map((k) => [k, s.custom[k]])),
      items: s.items.map((i) => ({ ...i, custom: Object.fromEntries(itemKeys.map((k) => [k, i.custom[k]])) })), totals: s.totals,
      signatures: s.signatures.map(({ party: p, signer_name, image, remarks, signed_at }) => ({ party: p, signer_name, image, remarks, signed_at })),
      signature_state: s.signature_state,
    },
  };
}

r.get('/public/share/:token', (req, res) => {
  const { link, row } = resolve(req.params.token);
  const detail = svc.getShipmentDetail({ company_id: link.company_id }, row.id, { row, forParty: link.party });
  res.json(partyView(detail, link.party));
});

r.post('/public/share/:token/sign', (req, res) => {
  const { link, row } = resolve(req.params.token);
  const body = { ...(req.body || {}), party: link.party }; // a link can only sign for its own party
  const actor = { company_id: link.company_id, id: null, name: `${String(body.signer_name || '').slice(0, 80)} (via secure link)`, role: 'external' };
  svc.addSignature(actor, row.id, body, { shipment: row, viaLink: true, ip: req.ip, userAgent: req.get('user-agent') });
  const detail = svc.getShipmentDetail(actor, row.id, { row, forParty: link.party });
  res.status(201).json(partyView(detail, link.party));
});

r.get('/public/share/:token/pdf', async (req, res) => {
  const { link, row } = resolve(req.params.token);
  const detail = svc.getShipmentDetail({ company_id: link.company_id }, row.id, { row, forParty: link.party });
  const pdf = await renderBol(detail, [link.party]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${row.number}-${link.party}-copy.pdf"`);
  res.send(pdf);
});

module.exports = r;
