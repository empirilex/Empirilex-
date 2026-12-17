'use strict';
// Integration tests: tenancy isolation, roles, workflow & signatures, documents, share links.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shipdesk-test-'));
const { createApp } = require('../server/index');
const { seedFreight, seedEquipment, fakeSignature } = require('../server/seed');

let base, server;
const tokens = {};

async function call(method, url, { token, body } = {}) {
  const res = await fetch(base + url, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), type };
}
const as = (who) => ({ get: (u) => call('GET', u, { token: tokens[who] }), post: (u, b) => call('POST', u, { token: tokens[who], body: b }), put: (u, b) => call('PUT', u, { token: tokens[who], body: b }), del: (u) => call('DELETE', u, { token: tokens[who] }) });

test.before(async () => {
  seedFreight(); seedEquipment();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const [k, email] of Object.entries({ nwAdmin: 'admin@northwind.demo', nwDisp: 'dispatch@northwind.demo', nwDriver: 'driver@northwind.demo', nwDriver2: 'driver2@northwind.demo',
    nwShipper: 'shipper@northwind.demo', nwReceiver: 'receiver@northwind.demo', smAdmin: 'admin@summit.demo', smDriver: 'driver@summit.demo' })) {
    const r = await call('POST', '/auth/login', { body: { email, password: 'demo1234' } });
    assert.equal(r.status, 200, email);
    tokens[k] = r.body.token;
  }
});
test.after(() => server.close());

const shipmentBody = (extra = {}) => ({
  category: 'ltl', shipper: { name: 'Acme Packaging Ltd.', city: 'Toronto' }, receiver: { name: 'Lakeside Hardware', city: 'Barrie' },
  custom: { freight_terms: 'Prepaid' }, items: [{ quantity: 2, unit: 'Pallet', description: 'Widgets', weight: 500, custom: { freight_class: '70' } }], ...extra,
});

test('rejects bad logins and unauthenticated access', async () => {
  assert.equal((await call('POST', '/auth/login', { body: { email: 'admin@northwind.demo', password: 'wrong' } })).status, 401);
  assert.equal((await call('GET', '/shipments')).status, 401);
  assert.equal((await call('GET', '/shipments', { token: `${tokens.nwAdmin}x` })).status, 401);
});

test('companies are completely isolated', async () => {
  const nw = (await as('nwAdmin').get('/shipments?limit=200')).body.shipments;
  const sm = (await as('smAdmin').get('/shipments?limit=200')).body.shipments;
  assert.ok(nw.length > 0 && sm.length > 0);
  assert.ok(nw.every((s) => s.number.startsWith('NWF')));
  assert.ok(sm.every((s) => s.number.startsWith('SER')));
  const foreign = sm[0].id;
  assert.equal((await as('nwAdmin').get(`/shipments/${foreign}`)).status, 404);
  assert.equal((await as('nwAdmin').put(`/shipments/${foreign}`, shipmentBody())).status, 404);
  assert.equal((await as('nwAdmin').post(`/shipments/${foreign}/status`, { status: 'delivered' })).status, 404);
  assert.equal((await as('nwAdmin').post(`/shipments/${foreign}/signatures`, { party: 'receiver', signer_name: 'X', image: fakeSignature(1) })).status, 404);
  assert.equal((await as('nwAdmin').get(`/shipments/${foreign}/pdf?copy=all`)).status, 404);
  assert.equal((await as('nwAdmin').del(`/shipments/${foreign}`)).status, 404);
  assert.equal((await as('nwAdmin').post(`/shipments/${foreign}/share`, { party: 'receiver' })).status, 404);
  // Users / contacts / settings
  const smUsers = (await as('smAdmin').get('/users')).body.users;
  assert.equal((await as('nwAdmin').put(`/users/${smUsers[0].id}`, { name: 'Hacked' })).status, 404);
  const smContacts = (await as('smAdmin').get('/contacts')).body.contacts;
  assert.equal((await as('nwAdmin').put(`/contacts/${smContacts[0].id}`, { name: 'Hacked' })).status, 404);
  assert.ok((await as('nwAdmin').get('/users')).body.users.every((u) => u.email.endsWith('northwind.demo')));
  // Cannot reference another company's contact or driver on a shipment
  assert.equal((await as('nwDisp').post('/shipments', shipmentBody({ receiver_contact_id: smContacts[0].id }))).status, 400);
  const smDriver = smUsers.find((u) => u.role === 'driver');
  assert.equal((await as('nwDisp').post('/shipments', shipmentBody({ driver_id: smDriver.id }))).status, 400);
  // Reports only count own data
  const rep = (await as('nwAdmin').get('/reports/summary?from=2000-01-01&to=2100-01-01')).body;
  assert.equal(rep.totals.shipments, nw.length);
});

test('role permissions are enforced', async () => {
  assert.equal((await as('nwDriver').post('/shipments', shipmentBody())).status, 403);
  assert.equal((await as('nwShipper').post('/shipments', shipmentBody())).status, 403);
  assert.equal((await as('nwDisp').put('/company/settings', { branding: { name: 'X' } })).status, 403);
  assert.equal((await as('nwDisp').post('/users', { name: 'x', email: 'x@x.co', role: 'admin', password: '12345678' })).status, 403);
  assert.equal((await as('nwDriver').get('/reports/summary')).status, 403);
  assert.equal((await as('nwReceiver').get('/contacts')).status, 403);

  // Drivers only see their assigned shipments
  const d1 = (await as('nwDriver').get('/shipments?limit=200')).body.shipments;
  const all = (await as('nwAdmin').get('/shipments?limit=200')).body.shipments;
  assert.ok(d1.length > 0 && d1.length < all.length);
  const notMine = all.find((s) => !d1.some((x) => x.id === s.id));
  assert.equal((await as('nwDriver').get(`/shipments/${notMine.id}`)).status, 404);

  // Shipper/receiver portals only see shipments linked to their company
  const rec = (await as('nwReceiver').get('/shipments?limit=200')).body.shipments;
  assert.ok(rec.length > 0 && rec.every((s) => s.receiver.name === 'Maple Grocery Distribution'));
  const recShip = rec[0].id;
  assert.equal((await as('nwReceiver').get(`/shipments/${recShip}/pdf?copy=receiver`)).status, 200);
  assert.equal((await as('nwReceiver').get(`/shipments/${recShip}/pdf?copy=shipper`)).status, 403);
  assert.equal((await as('nwReceiver').post(`/shipments/${recShip}/status`, { status: 'delivered' })).status, 403);
});

test('full delivery workflow with signature enforcement', async () => {
  const drivers = (await as('nwDisp').get('/users?role=driver')).body.users;
  const driver = drivers.find((d) => d.email === 'driver@northwind.demo');
  const created = await as('nwDisp').post('/shipments', shipmentBody({ driver_id: driver.id, mark_ready: true }));
  assert.equal(created.status, 201);
  const s = created.body;
  assert.match(s.number, /^NWF-\d{4}-\d{6}$/);
  assert.equal(s.phase, 'ready');
  assert.equal(s.carrier.driver_name, 'Marcus Lee');

  // Required custom field / item validation
  assert.equal((await as('nwDisp').post('/shipments', shipmentBody({ custom: {} }))).status, 400);
  assert.equal((await as('nwDisp').post('/shipments', shipmentBody({ items: [] }))).status, 400);

  // Another driver cannot touch it
  assert.equal((await as('nwDriver2').post(`/shipments/${s.id}/status`, { status: 'picked_up' })).status, 404);

  // Pickup requires shipper + carrier signatures
  let r = await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'picked_up' });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body.missingSignatures.sort(), ['carrier', 'shipper']);
  for (const party of ['shipper', 'carrier']) {
    r = await as('nwDriver').post(`/shipments/${s.id}/signatures`, { party, signer_name: `${party} person`, image: fakeSignature(3), lat: 43.7, lng: -79.4 });
    assert.equal(r.status, 201);
  }
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/signatures`, { party: 'shipper', signer_name: 'again', image: fakeSignature(4) })).status, 409);
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/signatures`, { party: 'receiver', signer_name: 'bad', image: 'data:text/html;base64,AAAA' })).status, 400);
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'picked_up', lat: 43.7, lng: -79.4 })).status, 200);
  // Invalid transition (picked_up -> booked)
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'booked' })).status, 409);
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'in_transit' })).status, 200);
  // Delivery needs receiver signature
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'delivered' })).status, 409);
  await as('nwDriver').post(`/shipments/${s.id}/signatures`, { party: 'receiver', signer_name: 'Tom Becker', image: fakeSignature(5), remarks: 'All good' });
  r = await as('nwDriver').post(`/shipments/${s.id}/status`, { status: 'delivered' });
  assert.equal(r.status, 200);
  assert.equal(r.body.phase, 'delivered');
  assert.ok(r.body.delivered_at && r.body.picked_up_at);
  assert.equal(r.body.signature_state.pending, false);
  const statusEvents = r.body.events.filter((e) => e.type === 'status');
  assert.ok(statusEvents.every((e) => e.user_name && e.created_at));
  assert.ok(statusEvents.some((e) => e.lat === 43.7));

  // Driver can upload a photo; it is served only within scope
  const png = fakeSignature(9).split(',')[1];
  r = await as('nwDriver').post(`/shipments/${s.id}/attachments`, { filename: 'pod.png', mime: 'image/png', data: png, kind: 'pod' });
  assert.equal(r.status, 201);
  const att = r.body.attachments[0];
  assert.equal((await as('nwDriver').get(`/shipments/${s.id}/attachments/${att.id}`)).status, 200);
  assert.equal((await as('smAdmin').get(`/shipments/${s.id}/attachments/${att.id}`)).status, 404);
  assert.equal((await as('nwDriver').post(`/shipments/${s.id}/attachments`, { filename: 'x.exe', mime: 'application/x-msdownload', data: png })).status, 400);

  // Three copies in one PDF; each copy individually
  r = await as('nwAdmin').get(`/shipments/${s.id}/pdf?copy=all`);
  assert.equal(r.status, 200);
  assert.equal(r.body.subarray(0, 4).toString(), '%PDF');
  for (const copy of ['shipper', 'receiver', 'carrier']) assert.equal((await as('nwAdmin').get(`/shipments/${s.id}/pdf?copy=${copy}`)).status, 200);
});

test('pending signatures bucket', async () => {
  const r = await as('nwAdmin').get('/shipments?bucket=pending_signatures');
  assert.ok(r.body.shipments.length >= 1);
  assert.ok(r.body.shipments.every((s) => s.pending_signatures));
  const summary = (await as('nwAdmin').get('/shipments/summary')).body.counts;
  assert.equal(summary.pending_signatures, r.body.total);
});

test('secure share link lets a receiver view and sign only their copy', async () => {
  const created = (await as('nwDisp').post('/shipments', shipmentBody())).body;
  const link = await as('nwDisp').post(`/shipments/${created.id}/share`, { party: 'receiver' });
  assert.equal(link.status, 201);
  const pub = await call('GET', `/public/share/${link.body.token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.party, 'receiver');
  assert.ok(!('declared_value' in pub.body.shipment.custom) || pub.body.settings.fields.shipment.some((f) => f.key === 'declared_value'));
  // Even if asked to sign as shipper, the link signs only as its own party
  const signed = await call('POST', `/public/share/${link.body.token}/sign`, { body: { party: 'shipper', signer_name: 'Tom', image: fakeSignature(7) } });
  assert.equal(signed.status, 201);
  assert.deepEqual(signed.body.shipment.signatures.map((x) => x.party), ['receiver']);
  assert.equal((await call('GET', `/public/share/${link.body.token}/pdf`)).status, 200);
  assert.equal((await call('GET', '/public/share/not-a-real-token')).status, 404);
});

test('company customisation changes forms, numbering and validation', async () => {
  const s = (await as('nwAdmin').get('/company/settings')).body.settings;
  s.fields.item.push({ key: 'serial', label: 'Serial #', type: 'text', required: true, copies: ['carrier'] });
  let r = await as('nwAdmin').put('/company/settings', { fields: s.fields, numbering: { prefix: 'ZZ', includeYear: false, pad: 4 }, signatures: { ...s.signatures, receiver: { ...s.signatures.receiver, mode: 'optional' } } });
  assert.equal(r.status, 200);
  assert.equal((await as('nwDisp').post('/shipments', shipmentBody())).status, 400); // serial now required
  const body = shipmentBody();
  body.items[0].custom.serial = 'SN-1';
  r = await as('nwDisp').post('/shipments', body);
  assert.equal(r.status, 201);
  assert.match(r.body.number, /^ZZ-\d{4}$/);
  // Other company unaffected
  const other = (await as('smAdmin').get('/company/settings')).body.settings;
  assert.ok(!other.fields.item.some((f) => f.key === 'serial'));
  // Bad configuration is rejected
  assert.equal((await as('nwAdmin').put('/company/settings', { statuses: [{ key: 'a', label: 'A', phase: 'in_transit' }] })).status, 400);
});

test('signup creates an isolated workspace from an industry preset', async () => {
  const r = await call('POST', '/auth/signup', { body: { companyName: 'Fresh Courier Co', industry: 'courier', name: 'Owner', email: 'owner@fresh.test', password: 'password1' } });
  assert.equal(r.status, 201);
  const me = await call('GET', '/me', { token: r.body.token });
  assert.equal(me.body.company.settings.industry, 'courier');
  assert.equal(me.body.user.role, 'admin');
  assert.equal((await call('GET', '/shipments', { token: r.body.token })).body.total, 0);
  assert.equal((await call('POST', '/auth/signup', { body: { companyName: 'Dup', name: 'x', email: 'owner@fresh.test', password: 'password1' } })).status, 400);
});
