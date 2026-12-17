'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { get, DATA_DIR } = require('./db');

// Signing secret: env var in production, otherwise generated once and stored in data/.
function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const f = path.join(DATA_DIR, '.secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}
const SECRET = loadSecret();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function issueToken(user) {
  const payload = b64(JSON.stringify({ uid: user.id, cid: user.company_id, v: user.token_version, exp: Date.now() + TOKEN_TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!data.exp || data.exp < Date.now()) return null;
  const user = get('SELECT * FROM users WHERE id = ? AND company_id = ? AND active = 1', data.uid, data.cid);
  if (!user || user.token_version !== data.v) return null;
  return user;
}

/** Express middleware: resolves req.user (and req.companyId) or responds 401. */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  let token = header.startsWith('Bearer ') ? header.slice(7) : null;
  // Downloads opened in a new tab (PDFs, photos) can pass the token as a query param.
  if (!token && req.method === 'GET' && req.query.access_token) token = String(req.query.access_token);
  const user = readToken(token);
  if (!user) return res.status(401).json({ error: 'Please sign in again.' });
  req.user = user;
  req.companyId = user.company_id; // the ONLY source of tenant identity
  next();
}

function publicUser(u) {
  return { id: u.id, company_id: u.company_id, email: u.email, name: u.name, phone: u.phone, role: u.role,
    contact_id: u.contact_id, carrier_name: u.carrier_name, vehicle: u.vehicle, active: !!u.active, created_at: u.created_at };
}

module.exports = { hashPassword, verifyPassword, issueToken, readToken, requireAuth, publicUser };
