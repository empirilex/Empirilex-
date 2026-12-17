'use strict';
const express = require('express');
const { get, all, run, now } = require('../db');
const { requireCap, ROLES } = require('../permissions');
const { normalizeSettings, ValidationError } = require('../settings');
const { buildPreset } = require('../presets');
const { hashPassword, publicUser } = require('../auth');

const r = express.Router();
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));
const loadSettings = (cid) => JSON.parse(get('SELECT settings FROM companies WHERE id = ?', cid).settings);
function saveSettings(cid, s) {
  run('UPDATE companies SET settings = ?, name = ?, industry = ?, updated_at = ? WHERE id = ?', JSON.stringify(s), s.branding.name, s.industry, now(), cid);
}

// ── Company configuration ──────────────────────────────────────────────────
r.get('/company/settings', (req, res) => res.json({ settings: loadSettings(req.companyId) }));

r.put('/company/settings', requireCap('settings.manage'), (req, res) => {
  const s = normalizeSettings(req.body, loadSettings(req.companyId));
  saveSettings(req.companyId, s);
  res.json({ settings: s });
});

/** Re-apply an industry preset (keeps branding & numbering). */
r.post('/company/settings/preset', requireCap('settings.manage'), (req, res) => {
  const current = loadSettings(req.companyId);
  const s = buildPreset(req.body?.industry);
  s.branding = current.branding; s.numbering = current.numbering; s.timezone = current.timezone;
  saveSettings(req.companyId, s);
  res.json({ settings: s });
});

// ── Employees & portal users ───────────────────────────────────────────────
r.get('/users', requireCap('users.view'), (req, res) => {
  const role = req.query.role;
  const rows = role ? all('SELECT * FROM users WHERE company_id = ? AND role = ? ORDER BY name', req.companyId, String(role))
    : all('SELECT * FROM users WHERE company_id = ? ORDER BY role, name', req.companyId);
  res.json({ users: rows.map(publicUser) });
});

function cleanUser(req, body, existing) {
  const out = {
    name: String(body.name ?? existing?.name ?? '').trim().slice(0, 120),
    email: String(body.email ?? existing?.email ?? '').trim().slice(0, 160),
    phone: String(body.phone ?? existing?.phone ?? '').trim().slice(0, 40),
    role: body.role ?? existing?.role,
    carrier_name: String(body.carrier_name ?? existing?.carrier_name ?? '').trim().slice(0, 160),
    vehicle: String(body.vehicle ?? existing?.vehicle ?? '').trim().slice(0, 60),
    contact_id: body.contact_id !== undefined ? (body.contact_id ? Number(body.contact_id) : null) : existing?.contact_id ?? null,
    active: body.active !== undefined ? (body.active ? 1 : 0) : existing?.active ?? 1,
  };
  if (!out.name) throw new ValidationError('Name is required.');
  if (!emailOk(out.email)) throw new ValidationError('A valid email is required.');
  if (!ROLES.includes(out.role)) throw new ValidationError('Invalid role.');
  if (['shipper', 'receiver'].includes(out.role)) {
    if (!out.contact_id || !get('SELECT id FROM contacts WHERE id = ? AND company_id = ?', out.contact_id, req.companyId)) {
      throw new ValidationError('Shipper and receiver accounts must be linked to a company in your address book.');
    }
  } else out.contact_id = null;
  const dup = get('SELECT id FROM users WHERE email = ?', out.email);
  if (dup && dup.id !== existing?.id) throw new ValidationError('That email is already in use.');
  return out;
}

r.post('/users', requireCap('users.manage'), (req, res) => {
  const u = cleanUser(req, req.body || {});
  if (String(req.body.password || '').length < 8) throw new ValidationError('Temporary password must be at least 8 characters.');
  const result = run(`INSERT INTO users (company_id, email, name, phone, role, contact_id, carrier_name, vehicle, password_hash, active)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, req.companyId, u.email, u.name, u.phone, u.role, u.contact_id, u.carrier_name, u.vehicle, hashPassword(req.body.password), u.active);
  res.status(201).json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', Number(result.lastInsertRowid))) });
});

r.put('/users/:id', requireCap('users.manage'), (req, res) => {
  const existing = get('SELECT * FROM users WHERE id = ? AND company_id = ?', Number(req.params.id), req.companyId);
  if (!existing) return res.status(404).json({ error: 'User not found.' });
  const u = cleanUser(req, req.body || {}, existing);
  if (existing.id === req.user.id && (u.role !== 'admin' || !u.active)) throw new ValidationError('You cannot remove your own admin access.');
  const bump = (!u.active || u.role !== existing.role) ? 1 : 0; // sign out on deactivate / role change
  run(`UPDATE users SET name=?, email=?, phone=?, role=?, contact_id=?, carrier_name=?, vehicle=?, active=?, token_version = token_version + ? WHERE id=? AND company_id=?`,
    u.name, u.email, u.phone, u.role, u.contact_id, u.carrier_name, u.vehicle, u.active, bump, existing.id, req.companyId);
  if (req.body.password) {
    if (String(req.body.password).length < 8) throw new ValidationError('Password must be at least 8 characters.');
    run('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ? AND company_id = ?', hashPassword(req.body.password), existing.id, req.companyId);
  }
  res.json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', existing.id)) });
});

// ── Address book ───────────────────────────────────────────────────────────
const CONTACT_FIELDS = ['kind', 'name', 'contact_name', 'phone', 'email', 'address', 'city', 'region', 'postal', 'country', 'notes'];
function cleanContact(b) {
  const c = Object.fromEntries(CONTACT_FIELDS.map((k) => [k, String(b[k] ?? '').trim().slice(0, k === 'notes' ? 1000 : 300)]));
  if (!['shipper', 'receiver', 'both'].includes(c.kind)) c.kind = 'both';
  if (!c.name) throw new ValidationError('Company / contact name is required.');
  return c;
}
r.get('/contacts', requireCap('contacts.manage'), (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  res.json({ contacts: all(`SELECT * FROM contacts WHERE company_id = ? AND (name LIKE ? OR city LIKE ? OR contact_name LIKE ?) ORDER BY name LIMIT 500`, req.companyId, q, q, q) });
});
r.post('/contacts', requireCap('contacts.manage'), (req, res) => {
  const c = cleanContact(req.body || {});
  const result = run(`INSERT INTO contacts (company_id, ${CONTACT_FIELDS.join(',')}) VALUES (?,${CONTACT_FIELDS.map(() => '?').join(',')})`, req.companyId, ...CONTACT_FIELDS.map((k) => c[k]));
  res.status(201).json({ contact: get('SELECT * FROM contacts WHERE id = ?', Number(result.lastInsertRowid)) });
});
r.put('/contacts/:id', requireCap('contacts.manage'), (req, res) => {
  const c = cleanContact(req.body || {});
  const result = run(`UPDATE contacts SET ${CONTACT_FIELDS.map((k) => `${k}=?`).join(',')} WHERE id=? AND company_id=?`, ...CONTACT_FIELDS.map((k) => c[k]), Number(req.params.id), req.companyId);
  if (!result.changes) return res.status(404).json({ error: 'Contact not found.' });
  res.json({ contact: get('SELECT * FROM contacts WHERE id = ?', Number(req.params.id)) });
});
r.delete('/contacts/:id', requireCap('contacts.manage'), (req, res) => {
  const result = run('DELETE FROM contacts WHERE id = ? AND company_id = ?', Number(req.params.id), req.companyId);
  if (!result.changes) return res.status(404).json({ error: 'Contact not found.' });
  res.json({ ok: true });
});

module.exports = r;
