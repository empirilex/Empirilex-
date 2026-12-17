'use strict';
// Demo data: two companies in different industries to show customisation and isolation.
//   node server/seed.js         (adds demo companies if they don't exist yet)
const zlib = require('node:zlib');
const { get, run } = require('./db');
const { hashPassword } = require('./auth');
const { buildPreset } = require('./presets');
const svc = require('./shipments');

const PASSWORD = 'demo1234';

/** Draw a handwriting-like squiggle and encode as a PNG data URL (no dependencies). */
function fakeSignature(seed) {
  const W = 360, H = 110;
  const px = Buffer.alloc(W * H * 4, 0);
  let rnd = seed * 9301 + 49297;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const dot = (x, y) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const X = Math.round(x + dx), Y = Math.round(y + dy);
      if (X >= 0 && Y >= 0 && X < W && Y < H) { const i = (Y * W + X) * 4; px[i] = 15; px[i + 1] = 23; px[i + 2] = 82; px[i + 3] = 255; }
    }
  };
  const a1 = 8 + rand() * 10, f1 = 0.05 + rand() * 0.05, f2 = 0.17 + rand() * 0.1;
  for (let t = 0; t < 1; t += 0.0008) {
    const x = 20 + t * 310;
    const y = 58 + Math.sin(x * f1) * a1 + Math.sin(x * f2) * 14 * Math.sin(t * Math.PI);
    dot(x + Math.cos(x * f2 * 2) * 9, y);
  }
  for (let x = 40; x < 300; x += 0.5) dot(x, 88 + Math.sin(x * 0.03) * 2); // underline flourish
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W * 4 + 1)] = 0; px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4); }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function company(name, industry, slug, tweak) {
  const existing = get('SELECT id FROM companies WHERE slug = ?', slug);
  if (existing) return null;
  const s = buildPreset(industry);
  s.branding.name = name;
  tweak(s);
  return Number(run('INSERT INTO companies (name, slug, industry, settings) VALUES (?,?,?,?)', name, slug, industry, JSON.stringify(s)).lastInsertRowid);
}
const user = (cid, email, name, role, extra = {}) => {
  const id = Number(run(`INSERT INTO users (company_id, email, name, role, phone, contact_id, carrier_name, vehicle, password_hash) VALUES (?,?,?,?,?,?,?,?,?)`,
    cid, email, name, role, extra.phone || '', extra.contact_id || null, extra.carrier_name || '', extra.vehicle || '', hashPassword(PASSWORD)).lastInsertRowid);
  return get('SELECT * FROM users WHERE id = ?', id);
};
const contact = (cid, c) => Number(run(`INSERT INTO contacts (company_id, kind, name, contact_name, phone, email, address, city, region, postal, country) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  cid, c.kind || 'both', c.name, c.contact_name || '', c.phone || '', c.email || '', c.address || '', c.city || '', c.region || '', c.postal || '', c.country || 'Canada').lastInsertRowid);
const partyOf = (cid, id) => { const c = get('SELECT * FROM contacts WHERE id = ? AND company_id = ?', id, cid); return { ...c }; };
const day = (offset) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);

function advance(actor, id, statuses, sigs = {}, dispatcher = actor) {
  for (const st of statuses) {
    for (const [party, name] of Object.entries(sigs[st] || {})) {
      svc.addSignature(actor, id, { party, signer_name: name, image: fakeSignature(name.length * 7 + id), remarks: party === 'receiver' && id % 4 === 0 ? '1 carton corner crushed — accepted' : '' }, { ip: '127.0.0.1', userAgent: 'seed' });
    }
    svc.changeStatus(st === 'ready' ? dispatcher : actor, id, st, { note: '', lat: 43.65 + Math.random() * 0.3, lng: -79.38 - Math.random() * 0.4 });
  }
}

function seedFreight() {
  const cid = company('Northwind Freight Lines', 'freight', 'northwind-demo', (s) => {
    Object.assign(s.branding, { legalName: 'Northwind Freight Lines Inc.', address: '2250 Industrial Pkwy, Mississauga, ON L5T 1A1', phone: '(905) 555-0142', email: 'dispatch@northwind.example', website: 'northwind.example', primaryColor: '#0f3d69', accentColor: '#f59e0b' });
    s.numbering.prefix = 'NWF';
  });
  if (!cid) return console.log('Northwind demo already exists — skipped.');
  const acme = contact(cid, { name: 'Acme Packaging Ltd.', contact_name: 'Priya Shah', phone: '(416) 555-0110', email: 'shipping@acme.example', address: '45 Commerce Rd', city: 'Toronto', region: 'ON', postal: 'M9W 5L4', kind: 'shipper' });
  const maple = contact(cid, { name: 'Maple Grocery Distribution', contact_name: 'Luc Tremblay', phone: '(514) 555-0177', address: '800 Rue Saint-Patrick', city: 'Montréal', region: 'QC', postal: 'H3K 1A1', kind: 'receiver' });
  const lakeside = contact(cid, { name: 'Lakeside Hardware', contact_name: 'Tom Becker', phone: '(705) 555-0190', address: '12 Front St', city: 'Barrie', region: 'ON', postal: 'L4M 1B2', kind: 'receiver' });
  const ottawa = contact(cid, { name: 'Capital Office Supply', contact_name: 'Sara Kim', phone: '(613) 555-0133', address: '300 Bank St', city: 'Ottawa', region: 'ON', postal: 'K2P 1X7', kind: 'receiver' });

  const admin = user(cid, 'admin@northwind.demo', 'Alex Morgan', 'admin', { phone: '(905) 555-0100' });
  const disp = user(cid, 'dispatch@northwind.demo', 'Dana Wright', 'dispatcher');
  const drv1 = user(cid, 'driver@northwind.demo', 'Marcus Lee', 'driver', { phone: '(647) 555-0199', carrier_name: 'Northwind Freight Lines', vehicle: 'Unit 214' });
  const drv2 = user(cid, 'driver2@northwind.demo', 'Jasmin Patel', 'driver', { phone: '(647) 555-0188', carrier_name: 'Northwind Freight Lines', vehicle: 'Unit 118' });
  user(cid, 'shipper@northwind.demo', 'Priya Shah', 'shipper', { contact_id: acme });
  user(cid, 'receiver@northwind.demo', 'Luc Tremblay', 'receiver', { contact_id: maple });

  const mk = (receiverId, driver, items, extra = {}) => svc.createShipment(disp, {
    category: extra.category || 'ltl', shipper_contact_id: acme, shipper: partyOf(cid, acme), receiver_contact_id: receiverId, receiver: partyOf(cid, receiverId),
    driver_id: driver?.id, carrier: { trailer: extra.trailer || '', seal: extra.seal || '', pro: extra.pro || '' }, reference: extra.reference || '', po_number: extra.po || '',
    pickup_date: day(extra.pickup ?? 0), delivery_date: day(extra.delivery ?? 1), instructions: extra.instructions || '',
    custom: { freight_terms: extra.terms || 'Prepaid', declared_value: extra.value ?? null, liftgate: !!extra.liftgate, appointment: !!extra.appointment }, items,
  });
  const pallets = (n, desc, w, cls = '70') => ({ quantity: n, unit: 'Pallet', description: desc, weight: w, length: 48, width: 40, height: 52, custom: { pallets: n, freight_class: cls, nmfc: '156600', hazmat: false } });

  const s1 = mk(maple, drv1, [pallets(6, 'Corrugated boxes, flattened', 2400), pallets(2, 'Stretch film rolls', 860, '85')], { reference: 'ACME-77812', po: 'PO-55102', trailer: 'TR-5531', seal: 'SL-889120', pro: '410-22918', value: 18500, appointment: true, instructions: 'Receiving hours 7:00–15:00. Call Luc 30 min before arrival. Dock door 4.', delivery: -1, pickup: -2 });
  advance(drv1, s1, ['ready', 'picked_up', 'in_transit', 'delivered'], { picked_up: { shipper: 'Priya Shah', carrier: 'Marcus Lee' }, delivered: { receiver: 'Luc Tremblay' } }, disp);
  const s2 = mk(lakeside, drv1, [pallets(3, 'Paint cans, latex (non-hazardous)', 1350, '55'), { quantity: 12, unit: 'Carton', description: 'Brush & roller kits', weight: 180, custom: { freight_class: '100' } }], { reference: 'ACME-77830', liftgate: true, instructions: 'Liftgate required — no dock at receiver.' });
  advance(drv1, s2, ['ready', 'picked_up', 'in_transit'], { picked_up: { shipper: 'Priya Shah', carrier: 'Marcus Lee' } }, disp);
  const s3 = mk(ottawa, drv2, [pallets(4, 'Copy paper, 8.5x11, 10 ream cases', 3100, '55')], { category: 'ftl', reference: 'ACME-77841', po: 'CAP-2231', value: 9200, delivery: 2 });
  advance(disp, s3, ['ready']);
  mk(maple, null, [pallets(10, 'Food-grade containers', 2900, '92.5')], { reference: 'ACME-77850', delivery: 3, terms: 'Collect' });
  const s5 = mk(lakeside, drv2, [{ quantity: 40, unit: 'Carton', description: 'Garden hoses 50 ft', weight: 640, custom: { freight_class: '85' } }], { category: 'local', delivery: 0, pickup: -1 });
  // Delivered without a receiver signature (e.g. signature collected on paper) → shows under "Pending signatures"
  const cfg = svc.loadCompany(cid).settings; cfg.signatures.enforce = false;
  run('UPDATE companies SET settings = ? WHERE id = ?', JSON.stringify(cfg), cid);
  advance(drv2, s5, ['ready', 'picked_up', 'delivered'], { picked_up: { shipper: 'Priya Shah', carrier: 'Jasmin Patel' } }, disp);
  cfg.signatures.enforce = true;
  run('UPDATE companies SET settings = ? WHERE id = ?', JSON.stringify(cfg), cid);
  const s6 = mk(ottawa, null, [pallets(1, 'Sample display unit', 300)], { reference: 'ACME-77790' });
  svc.changeStatus(admin, s6, 'cancelled', { note: 'Customer cancelled order' });
  console.log('Seeded Northwind Freight Lines (freight preset).');
}

function seedEquipment() {
  const cid = company('Summit Equipment Rentals', 'equipment', 'summit-demo', (s) => {
    Object.assign(s.branding, { legalName: 'Summit Equipment Rentals Ltd.', address: '75 Quarry Lane, Calgary, AB T2C 4M9', phone: '(403) 555-0160', email: 'logistics@summit.example', primaryColor: '#7c2d12', accentColor: '#facc15' });
    s.numbering.prefix = 'SER';
    s.timezone = 'America/Edmonton';
    s.signatures.shipper.mode = 'optional';
  });
  if (!cid) return console.log('Summit demo already exists — skipped.');
  const yard = contact(cid, { name: 'Summit Yard — Calgary', address: '75 Quarry Lane', city: 'Calgary', region: 'AB', postal: 'T2C 4M9', kind: 'shipper' });
  const site = contact(cid, { name: 'Bowline Construction — Site 14', contact_name: 'Rita Gomez', phone: '(403) 555-0122', address: '5100 Seton Blvd SE', city: 'Calgary', region: 'AB', postal: 'T3M 2N5', kind: 'receiver' });
  user(cid, 'admin@summit.demo', 'Grace Hall', 'admin');
  const disp = user(cid, 'dispatch@summit.demo', 'Owen Price', 'dispatcher');
  const drv = user(cid, 'driver@summit.demo', 'Ben Carter', 'driver', { carrier_name: 'Summit Equipment Rentals', vehicle: 'Lowbed 07' });
  user(cid, 'receiver@summit.demo', 'Rita Gomez', 'receiver', { contact_id: site });
  const id = svc.createShipment(disp, {
    category: 'delivery', shipper_contact_id: yard, shipper: partyOf(cid, yard), receiver_contact_id: site, receiver: partyOf(cid, site), driver_id: drv.id,
    pickup_date: day(0), delivery_date: day(0), instructions: 'Unload at north gate. Spotter required on site.',
    custom: { job_number: 'BOW-1412', rental_agreement: 'RA-55810', site_contact: 'Rita Gomez (403) 555-0122', permit_required: false },
    items: [
      { quantity: 1, description: 'Compact excavator 5t', weight: 11200, custom: { make_model: 'Kubota KX057-5', serial_number: 'KBX5-30551', asset_tag: 'EX-014', hours: 1240, condition: 'Good' } },
      { quantity: 1, description: 'Hydraulic breaker attachment', weight: 640, custom: { make_model: 'Stanley MB256', serial_number: 'ST256-8812', asset_tag: 'AT-221', condition: 'Good' } },
    ],
  });
  advance(drv, id, ['ready', 'picked_up', 'in_transit'], { picked_up: { carrier: 'Ben Carter' } }, disp);
  console.log('Seeded Summit Equipment Rentals (equipment preset).');
}

if (require.main === module) {
  seedFreight();
  seedEquipment();
  console.log(`\nDemo logins (password "${PASSWORD}"):\n  admin@northwind.demo · dispatch@northwind.demo · driver@northwind.demo · shipper@northwind.demo · receiver@northwind.demo\n  admin@summit.demo · dispatch@summit.demo · driver@summit.demo · receiver@summit.demo`);
}

module.exports = { fakeSignature, seedFreight, seedEquipment };
