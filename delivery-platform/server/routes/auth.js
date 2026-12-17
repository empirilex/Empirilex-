'use strict';
const express = require('express');
const crypto = require('node:crypto');
const { get, run, tx } = require('../db');
const { hashPassword, verifyPassword, issueToken, requireAuth, publicUser } = require('../auth');
const { CAPS, ROLE_LABELS } = require('../permissions');
const { presetList, buildPreset, PHASES, PHASE_LABELS } = require('../presets');
const { ValidationError } = require('../settings');

const r = express.Router();
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));

// Simple in-memory login throttling (per email + IP).
const attempts = new Map();
function throttle(key) {
  const now = Date.now();
  const a = attempts.get(key) || { n: 0, t: now };
  if (now - a.t > 15 * 60_000) { a.n = 0; a.t = now; }
  a.n += 1; attempts.set(key, a);
  if (a.n > 10) { const e = new Error('Too many attempts. Please wait a few minutes.'); e.status = 429; throw e; }
}

r.get('/presets', (req, res) => res.json({ presets: presetList() }));

r.post('/auth/signup', (req, res) => {
  const { companyName, industry, name, email, password } = req.body || {};
  if (!String(companyName || '').trim()) throw new ValidationError('Company name is required.');
  if (!String(name || '').trim()) throw new ValidationError('Your name is required.');
  if (!emailOk(email)) throw new ValidationError('A valid email is required.');
  if (String(password || '').length < 8) throw new ValidationError('Password must be at least 8 characters.');
  if (get('SELECT id FROM users WHERE email = ?', email)) throw new ValidationError('An account with this email already exists.');
  const settings = buildPreset(industry);
  settings.branding.name = String(companyName).trim().slice(0, 120);
  const slugBase = settings.branding.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'company';
  const user = tx(() => {
    const slug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;
    const c = run('INSERT INTO companies (name, slug, industry, settings) VALUES (?,?,?,?)', settings.branding.name, slug, settings.industry, JSON.stringify(settings));
    const u = run('INSERT INTO users (company_id, email, name, role, password_hash) VALUES (?,?,?,?,?)',
      Number(c.lastInsertRowid), String(email).trim(), String(name).trim().slice(0, 120), 'admin', hashPassword(password));
    return get('SELECT * FROM users WHERE id = ?', Number(u.lastInsertRowid));
  });
  res.status(201).json({ token: issueToken(user), user: publicUser(user) });
});

r.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  throttle(`${String(email).toLowerCase()}|${req.ip}`);
  const user = get('SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!user || !user.active || !verifyPassword(String(password || ''), user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  attempts.delete(`${String(email).toLowerCase()}|${req.ip}`);
  res.json({ token: issueToken(user), user: publicUser(user) });
});

r.get('/me', requireAuth, (req, res) => {
  const c = get('SELECT id, name, slug, industry, settings FROM companies WHERE id = ?', req.companyId);
  res.json({
    user: publicUser(req.user),
    company: { id: c.id, name: c.name, slug: c.slug, industry: c.industry, settings: JSON.parse(c.settings) },
    caps: CAPS[req.user.role], roleLabels: ROLE_LABELS, phases: PHASES, phaseLabels: PHASE_LABELS,
  });
});

r.post('/auth/password', requireAuth, (req, res) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(String(current || ''), req.user.password_hash)) throw new ValidationError('Current password is incorrect.');
  if (String(next || '').length < 8) throw new ValidationError('New password must be at least 8 characters.');
  run('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', hashPassword(next), req.user.id);
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  res.json({ token: issueToken(u) });
});

module.exports = r;
