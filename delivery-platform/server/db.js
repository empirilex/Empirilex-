'use strict';
// SQLite persistence (node:sqlite, built into Node 22+). Every business table is
// keyed by company_id — see ARCHITECTURE.md §2.
process.removeAllListeners('warning'); // silence the "SQLite is experimental" banner
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'shipdesk.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  industry TEXT NOT NULL,
  settings TEXT NOT NULL,
  next_number INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'both',          -- shipper | receiver | both
  name TEXT NOT NULL,
  contact_name TEXT, phone TEXT, email TEXT,
  address TEXT, city TEXT, region TEXT, postal TEXT, country TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_contacts_company ON contacts(company_id);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL,                         -- admin | dispatcher | driver | shipper | receiver
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,  -- shipper/receiver portal link
  carrier_name TEXT, vehicle TEXT,            -- driver defaults
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_users_company ON users(company_id);

CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  category TEXT,
  status TEXT NOT NULL,
  phase TEXT NOT NULL,
  reference TEXT, po_number TEXT,
  shipper_contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  receiver_contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  shipper TEXT NOT NULL DEFAULT '{}',          -- snapshot of party at time of shipment
  receiver TEXT NOT NULL DEFAULT '{}',
  carrier TEXT NOT NULL DEFAULT '{}',          -- carrier name, vehicle, trailer, seal, pro...
  driver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  pickup_date TEXT, delivery_date TEXT,        -- scheduled
  picked_up_at TEXT, delivered_at TEXT,        -- actual (from status events)
  instructions TEXT,
  custom TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, number)
);
CREATE INDEX IF NOT EXISTS ix_shipments_company ON shipments(company_id, phase);
CREATE INDEX IF NOT EXISTS ix_shipments_driver ON shipments(company_id, driver_id);

CREATE TABLE IF NOT EXISTS shipment_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  description TEXT,
  quantity REAL, unit TEXT, weight REAL,
  length REAL, width REAL, height REAL,
  custom TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS ix_items_shipment ON shipment_items(shipment_id);

CREATE TABLE IF NOT EXISTS signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  party TEXT NOT NULL,                         -- shipper | carrier | receiver
  signer_name TEXT NOT NULL,
  image TEXT NOT NULL,                         -- PNG data URL
  remarks TEXT,
  captured_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  captured_by_name TEXT,
  via TEXT NOT NULL DEFAULT 'app',             -- app | link
  ip TEXT, user_agent TEXT, lat REAL, lng REAL,
  signed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(shipment_id, party)
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'photo',          -- photo | document | damage | pod
  filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  stored_name TEXT NOT NULL,
  caption TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_by_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                          -- created | edited | status | signature | attachment | link
  from_status TEXT, to_status TEXT,
  message TEXT,
  user_id INTEGER, user_name TEXT, user_role TEXT,
  lat REAL, lng REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_events_shipment ON events(shipment_id);

CREATE TABLE IF NOT EXISTS share_links (
  token TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  party TEXT NOT NULL,                         -- shipper | receiver | carrier
  created_by INTEGER,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`);

const now = () => new Date().toISOString();

/** Run fn inside a transaction. */
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

const get = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

module.exports = { db, get, all, run, tx, now, DATA_DIR, UPLOAD_DIR };
