'use strict';
// Shipment domain service: numbering, validation, workflow rules, signatures, event log.
const { get, all, run, tx, now } = require('./db');
const { shipmentScope, can, SIGN_PARTIES } = require('./permissions');
const { PHASES } = require('./presets');
const { ValidationError } = require('./settings');

const PHASE_RANK = Object.fromEntries(PHASES.map((p, i) => [p, i]));
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function loadCompany(companyId) {
  const c = get('SELECT * FROM companies WHERE id = ?', companyId);
  if (!c) throw new HttpError(404, 'Company not found');
  return { company: c, settings: JSON.parse(c.settings) };
}

const parse = (s, d = {}) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

/** Atomically allocate the next document number, e.g. BOL-2026-000042. */
function nextNumber(companyId, settings) {
  const row = get('UPDATE companies SET next_number = next_number + 1 WHERE id = ? RETURNING next_number - 1 AS n', companyId);
  const { prefix, includeYear, pad } = settings.numbering;
  return [prefix, includeYear ? new Date().getFullYear() : null, String(row.n).padStart(pad, '0')].filter((x) => x !== null && x !== '').join('-');
}

const str = (v, max = 2000) => (v == null ? '' : String(v)).slice(0, max).trim();
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

function cleanCustom(defs, input, label) {
  const out = {};
  for (const fd of defs) {
    let v = input?.[fd.key];
    if (fd.type === 'checkbox') v = !!v;
    else if (fd.type === 'number') v = num(v);
    else v = str(v, fd.type === 'textarea' ? 2000 : 300);
    if (fd.type === 'select' && v && !fd.options.includes(v)) throw new ValidationError(`${label}: "${v}" is not a valid option for ${fd.label}.`);
    if (fd.required && (v === null || v === '' || v === false)) throw new ValidationError(`${label}: ${fd.label} is required.`);
    out[fd.key] = v;
  }
  return out;
}

function cleanParty(p) {
  p = p || {};
  return { name: str(p.name, 160), contact_name: str(p.contact_name, 120), phone: str(p.phone, 40), email: str(p.email, 120),
    address: str(p.address, 300), city: str(p.city, 80), region: str(p.region, 80), postal: str(p.postal, 20), country: str(p.country, 60) };
}

/** Validate and normalise a create/update payload against the company's configuration. */
function cleanShipmentInput(companyId, settings, body) {
  const shipper = cleanParty(body.shipper);
  const receiver = cleanParty(body.receiver);
  if (!shipper.name) throw new ValidationError('Shipper name is required.');
  if (!receiver.name) throw new ValidationError('Receiver name is required.');
  const category = str(body.category, 60);
  if (category && !settings.categories.some((c) => c.key === category)) throw new ValidationError('Unknown shipment category.');

  const contactId = (id) => {
    if (!id) return null;
    const c = get('SELECT id FROM contacts WHERE id = ? AND company_id = ?', Number(id), companyId);
    if (!c) throw new ValidationError('Selected contact does not exist.');
    return c.id;
  };
  let driverId = null;
  if (body.driver_id) {
    const d = get("SELECT id FROM users WHERE id = ? AND company_id = ? AND role = 'driver' AND active = 1", Number(body.driver_id), companyId);
    if (!d) throw new ValidationError('Selected driver does not exist.');
    driverId = d.id;
  }
  const cols = settings.itemColumns;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems.filter((it) => it && Object.values(it).some((v) => v !== '' && v != null && !(typeof v === 'object' && !Object.values(v).some(Boolean))))
    .slice(0, 200).map((it, idx) => {
      const label = `Item ${idx + 1}`;
      const item = {
        description: str(it.description, 500), quantity: cols.quantity.enabled ? num(it.quantity) : null, unit: cols.unit.enabled ? str(it.unit, 40) : '',
        weight: cols.weight.enabled ? num(it.weight) : null,
        length: cols.dimensions.enabled ? num(it.length) : null, width: cols.dimensions.enabled ? num(it.width) : null, height: cols.dimensions.enabled ? num(it.height) : null,
        custom: cleanCustom(settings.fields.item, it.custom, label),
      };
      if (cols.description.required && !item.description) throw new ValidationError(`${label}: ${cols.description.label} is required.`);
      if (cols.quantity.enabled && cols.quantity.required && item.quantity == null) throw new ValidationError(`${label}: ${cols.quantity.label} is required.`);
      if (cols.weight.enabled && cols.weight.required && item.weight == null) throw new ValidationError(`${label}: ${cols.weight.label} is required.`);
      return item;
    });
  if (!items.length) throw new ValidationError('Add at least one item to the shipment.');

  const c = body.carrier || {};
  return {
    category: category || settings.categories[0]?.key || null,
    reference: str(body.reference, 80), po_number: str(body.po_number, 80),
    shipper_contact_id: contactId(body.shipper_contact_id), receiver_contact_id: contactId(body.receiver_contact_id),
    shipper, receiver,
    carrier: { name: str(c.name, 160), vehicle: str(c.vehicle, 60), trailer: str(c.trailer, 60), seal: str(c.seal, 60), pro: str(c.pro, 60), driver_name: str(c.driver_name, 120), driver_phone: str(c.driver_phone, 40) },
    driver_id: driverId,
    pickup_date: str(body.pickup_date, 30) || null, delivery_date: str(body.delivery_date, 30) || null,
    instructions: str(body.instructions, 4000),
    custom: cleanCustom(settings.fields.shipment, body.custom, 'Shipment'),
    items,
  };
}

function logEvent(user, shipmentId, type, extra = {}) {
  run(`INSERT INTO events (company_id, shipment_id, type, from_status, to_status, message, user_id, user_name, user_role, lat, lng)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, user.company_id, shipmentId, type, extra.from ?? null, extra.to ?? null, extra.message ?? null,
  user.id ?? null, user.name ?? null, user.role ?? null, num(extra.lat), num(extra.lng));
}

function writeItems(companyId, shipmentId, items) {
  run('DELETE FROM shipment_items WHERE shipment_id = ? AND company_id = ?', shipmentId, companyId);
  items.forEach((it, i) => run(`INSERT INTO shipment_items (company_id, shipment_id, position, description, quantity, unit, weight, length, width, height, custom)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, companyId, shipmentId, i + 1, it.description, it.quantity, it.unit, it.weight, it.length, it.width, it.height, JSON.stringify(it.custom)));
}

function driverCarrierDefaults(data) {
  if (!data.driver_id) return;
  const d = get('SELECT name, phone, carrier_name, vehicle FROM users WHERE id = ?', data.driver_id);
  data.carrier.driver_name ||= d.name; data.carrier.driver_phone ||= d.phone || '';
  data.carrier.name ||= d.carrier_name || ''; data.carrier.vehicle ||= d.vehicle || '';
}

function createShipment(user, body) {
  const { settings } = loadCompany(user.company_id);
  const data = cleanShipmentInput(user.company_id, settings, body);
  driverCarrierDefaults(data);
  const initial = settings.statuses.find((s) => s.phase === 'new');
  const ready = data.driver_id && body.mark_ready ? settings.statuses.find((s) => s.phase === 'ready') : null;
  const status = ready || initial;
  return tx(() => {
    const number = nextNumber(user.company_id, settings);
    const r = run(`INSERT INTO shipments (company_id, number, category, status, phase, reference, po_number, shipper_contact_id, receiver_contact_id,
      shipper, receiver, carrier, driver_id, pickup_date, delivery_date, instructions, custom, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, user.company_id, number, data.category, status.key, status.phase, data.reference, data.po_number,
    data.shipper_contact_id, data.receiver_contact_id, JSON.stringify(data.shipper), JSON.stringify(data.receiver), JSON.stringify(data.carrier),
    data.driver_id, data.pickup_date, data.delivery_date, data.instructions, JSON.stringify(data.custom), user.id);
    const id = Number(r.lastInsertRowid);
    writeItems(user.company_id, id, data.items);
    logEvent(user, id, 'created', { to: status.key, message: `Shipment ${number} created` });
    if (data.driver_id) logEvent(user, id, 'assigned', { message: `Assigned to ${data.carrier.driver_name}` });
    return id;
  });
}

function updateShipment(user, id, body) {
  const s = findShipment(user, id);
  if (['delivered', 'cancelled'].includes(s.phase) && user.role !== 'admin') throw new HttpError(409, 'Delivered or cancelled shipments can only be edited by an admin.');
  const { settings } = loadCompany(user.company_id);
  const data = cleanShipmentInput(user.company_id, settings, body);
  driverCarrierDefaults(data);
  tx(() => {
    run(`UPDATE shipments SET category=?, reference=?, po_number=?, shipper_contact_id=?, receiver_contact_id=?, shipper=?, receiver=?, carrier=?, driver_id=?,
      pickup_date=?, delivery_date=?, instructions=?, custom=?, updated_at=? WHERE id=? AND company_id=?`,
    data.category, data.reference, data.po_number, data.shipper_contact_id, data.receiver_contact_id, JSON.stringify(data.shipper), JSON.stringify(data.receiver),
    JSON.stringify(data.carrier), data.driver_id, data.pickup_date, data.delivery_date, data.instructions, JSON.stringify(data.custom), now(), s.id, user.company_id);
    writeItems(user.company_id, s.id, data.items);
    logEvent(user, s.id, 'edited', { message: 'Shipment details updated' });
    if (data.driver_id !== s.driver_id) logEvent(user, s.id, 'assigned', { message: data.driver_id ? `Assigned to ${data.carrier.driver_name}` : 'Driver unassigned' });
  });
}

/** Fetch one shipment row the user may see, or throw 404 (never reveals other tenants' ids). */
function findShipment(user, id) {
  const scope = shipmentScope(user);
  const s = get(`SELECT s.* FROM shipments s WHERE s.id = ? AND ${scope.where}`, Number(id), ...scope.params);
  if (!s) throw new HttpError(404, 'Shipment not found.');
  return s;
}

/** Signature requirements for a shipment, given its phase and captured signatures. */
function signatureState(settings, shipment, sigs) {
  const out = {};
  let pending = false;
  for (const party of ['shipper', 'carrier', 'receiver']) {
    const cfg = settings.signatures[party];
    const signed = sigs.find((x) => x.party === party) || null;
    const due = cfg.mode === 'required' && shipment.phase !== 'cancelled' && PHASE_RANK[shipment.phase] >= PHASE_RANK[cfg.at];
    if (due && !signed) pending = true;
    out[party] = { mode: cfg.mode, at: cfg.at, label: cfg.label, statement: cfg.statement, signed: !!signed, due };
  }
  return { parties: out, pending };
}

/** Required signatures that are missing before entering `phase`. */
function missingSignaturesFor(settings, shipmentId, phase) {
  if (!settings.signatures.enforce || phase === 'cancelled') return [];
  const have = new Set(all('SELECT party FROM signatures WHERE shipment_id = ?', shipmentId).map((r) => r.party));
  return ['shipper', 'carrier', 'receiver'].filter((p) => {
    const cfg = settings.signatures[p];
    return cfg.mode === 'required' && !have.has(p) && PHASE_RANK[phase] >= PHASE_RANK[cfg.at];
  });
}

function allowedNextStatuses(user, settings, shipment) {
  const current = settings.statuses.find((s) => s.key === shipment.status);
  const candidates = current ? current.next : settings.statuses.map((s) => s.key);
  return settings.statuses.filter((s) => candidates.includes(s.key))
    .filter((s) => user.role === 'admin' || s.roles.includes(user.role));
}

function changeStatus(user, id, toKey, { note, lat, lng } = {}) {
  if (!can(user, 'shipments.status')) throw new HttpError(403, 'You do not have permission to update statuses.');
  const s = findShipment(user, id);
  const { settings } = loadCompany(user.company_id);
  const target = settings.statuses.find((x) => x.key === toKey);
  if (!target) throw new ValidationError('Unknown status.');
  const allowed = allowedNextStatuses(user, settings, s);
  if (!allowed.some((x) => x.key === toKey) && user.role !== 'admin') throw new HttpError(409, `Cannot move from this status to "${target.label}".`);
  const missing = missingSignaturesFor(settings, s.id, target.phase);
  if (missing.length) {
    const labels = missing.map((p) => settings.signatures[p].label).join(', ');
    const err = new HttpError(409, `Signature required before "${target.label}": ${labels}.`);
    err.missingSignatures = missing;
    throw err;
  }
  const ts = now();
  const extra = [];
  if (target.phase === 'picked_up' && !s.picked_up_at) extra.push(['picked_up_at', ts]);
  if (target.phase === 'delivered') extra.push(['delivered_at', ts]);
  tx(() => {
    run(`UPDATE shipments SET status=?, phase=?, updated_at=? ${extra.map(([k]) => `, ${k}=?`).join('')} WHERE id=? AND company_id=?`,
      target.key, target.phase, ts, ...extra.map(([, v]) => v), s.id, user.company_id);
    logEvent(user, s.id, 'status', { from: s.status, to: target.key, message: str(note, 500) || null, lat, lng });
  });
}

function addSignature(user, id, body, meta = {}) {
  const s = meta.shipment || findShipment(user, id);
  const party = String(body.party || '');
  if (!['shipper', 'carrier', 'receiver'].includes(party)) throw new ValidationError('Unknown signature party.');
  if (!meta.viaLink && !SIGN_PARTIES[user.role].includes(party)) throw new HttpError(403, 'You cannot sign for this party.');
  const { settings } = loadCompany(s.company_id);
  if (settings.signatures[party].mode === 'disabled') throw new ValidationError('This signature is disabled for your company.');
  if (s.phase === 'cancelled') throw new HttpError(409, 'Shipment is cancelled.');
  const image = String(body.image || '');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 400_000) throw new ValidationError('Invalid signature image.');
  const signer = str(body.signer_name, 120);
  if (!signer) throw new ValidationError('Please print the signer\'s name.');
  if (get('SELECT id FROM signatures WHERE shipment_id = ? AND party = ?', s.id, party)) throw new HttpError(409, `${settings.signatures[party].label} signature already captured.`);
  tx(() => {
    run(`INSERT INTO signatures (company_id, shipment_id, party, signer_name, image, remarks, captured_by, captured_by_name, via, ip, user_agent, lat, lng)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, s.company_id, s.id, party, signer, image, str(body.remarks, 1000) || null, user.id ?? null, user.name ?? null,
    meta.viaLink ? 'link' : 'app', str(meta.ip, 64), str(meta.userAgent, 300), num(body.lat), num(body.lng));
    logEvent(user, s.id, 'signature', { message: `${settings.signatures[party].label} signed by ${signer}${body.remarks ? ` — "${str(body.remarks, 200)}"` : ''}`, lat: body.lat, lng: body.lng });
  });
}

function hydrate(row) {
  return { ...row, shipper: parse(row.shipper), receiver: parse(row.receiver), carrier: parse(row.carrier), custom: parse(row.custom) };
}

/** Full shipment detail for UI / PDF. `opts.forParty` limits to one copy's view (share links). */
function getShipmentDetail(user, id, opts = {}) {
  const row = opts.row || findShipment(user, id);
  const { settings, company } = loadCompany(row.company_id);
  const s = hydrate(row);
  s.items = all('SELECT * FROM shipment_items WHERE shipment_id = ? AND company_id = ? ORDER BY position', s.id, s.company_id).map((i) => ({ ...i, custom: parse(i.custom) }));
  s.signatures = all('SELECT id, party, signer_name, image, remarks, captured_by_name, via, lat, lng, signed_at FROM signatures WHERE shipment_id = ? AND company_id = ?', s.id, s.company_id);
  s.attachments = all('SELECT id, kind, filename, mime, size, caption, uploaded_by_name, created_at FROM attachments WHERE shipment_id = ? AND company_id = ? ORDER BY id', s.id, s.company_id);
  s.events = all('SELECT id, type, from_status, to_status, message, user_name, user_role, lat, lng, created_at FROM events WHERE shipment_id = ? AND company_id = ? ORDER BY id', s.id, s.company_id);
  s.driver = s.driver_id ? get('SELECT id, name, phone FROM users WHERE id = ? AND company_id = ?', s.driver_id, s.company_id) || null : null;
  s.signature_state = signatureState(settings, s, s.signatures);
  s.status_info = settings.statuses.find((x) => x.key === s.status) || { key: s.status, label: s.status, color: '#64748b', phase: s.phase };
  s.next_statuses = opts.forParty ? [] : allowedNextStatuses(user, settings, s).map((x) => ({ ...x, missingSignatures: missingSignaturesFor(settings, s.id, x.phase) }));
  s.totals = {
    quantity: s.items.reduce((a, i) => a + (i.quantity || 0), 0),
    weight: s.items.reduce((a, i) => a + (i.weight || 0), 0),
  };
  return { shipment: s, settings, company };
}

module.exports = { loadCompany, createShipment, updateShipment, findShipment, changeStatus, addSignature, getShipmentDetail, signatureState,
  logEvent, hydrate, HttpError, PHASE_RANK, parse };
