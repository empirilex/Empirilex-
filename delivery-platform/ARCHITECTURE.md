# ShipDesk — Architecture

A multi-company (multi-tenant) delivery management platform that replaces the paper
Bill of Lading (BOL) — shipper / receiver / carrier copies — with one digital record,
automatic copies, signatures, photos and live status tracking.

The design goal: **a new company, in a new industry, is onboarded by configuration, never by
code changes.**

---

## 1. Core idea: one record, many views

```
          ┌──────────────── Shipment (single source of truth) ────────────────┐
          │ number · category · status · dates · parties · driver · items     │
          │ custom fields · instructions · signatures · photos · event log    │
          └───────────────┬───────────────────┬────────────────────┬──────────┘
                          │                   │                    │
                  Shipper Copy PDF     Receiver Copy PDF     Carrier/Driver Copy PDF
                  (template + rules)   (template + rules)    (template + rules)
```

Data is entered **once**. The three copies are *renderings* of the same record, each
driven by the company's document template: which sections appear, which custom fields
are visible to which party (e.g. declared value hidden from the carrier copy), copy
colour, copy notice text, terms and conditions.

## 2. Multi-tenancy & isolation

* Every business table has a `company_id` column.
* The authenticated token carries `company_id`; **every query is scoped by the token's
  company**, never by a value from the request body/URL.
* Row-level rules on top of the company scope (see `server/permissions.js`):
  * **Driver** – only shipments where `driver_id = me`.
  * **Shipper** – only shipments whose shipper contact is linked to my account.
  * **Receiver** – only shipments whose receiver contact is linked to my account.
* Uploaded files are stored on disk under `data/uploads/<company_id>/` and are only
  served through an authenticated endpoint that re-checks the shipment scope.
* Public signing links use random 32-byte tokens bound to (company, shipment, party)
  and expire.
* An automated test (`test/api.test.js`) verifies one company can never read,
  modify, sign or download another company's data.

Upgrade path: the same schema moves to PostgreSQL with Row-Level Security
(`company_id = current_setting('app.company_id')`) for defence in depth.

## 3. Configuration model (per company)

Stored as one JSON document per company (`companies.settings`), edited from the
Settings screens, versioned by `updated_at`. Created from an **industry preset** at
sign-up and then freely customised.

| Area | What a company can change |
|---|---|
| `branding` | name, legal name, address, logo, primary/accent colours |
| `numbering` | prefix, year segment, padding, next number (`BOL-2026-000123`) |
| `categories` | shipment types (LTL, FTL, Equipment Move, Courier…) |
| `statuses` | labels, colours, order, allowed next statuses, which roles can set them, which **phase** each maps to |
| `fields.shipment` | custom shipment fields (text/number/date/select/checkbox/textarea), required flag, which copies show them |
| `fields.item` | built-in item columns on/off/required/renamed (qty, unit, weight, dimensions) + custom item columns (freight class, serial #, NMFC, hazmat…) |
| `signatures` | for shipper / carrier / receiver: `required`, `optional` or `disabled`, and the status that requires it |
| `documents` | title, paper size, terms, the copies to generate (label, colour, notice, sections shown) |
| `units` | weight & dimension units |

### Status phases
Companies can name statuses anything ("Loaded", "At Customs", "Out for delivery"),
but each one maps to a fixed **phase**: `new · ready · picked_up · in_transit ·
delivered · cancelled`. Dashboards, reports and signature rules are built on phases,
so they work for every company's workflow. *Pending signatures* is computed:
shipments past a status that requires a signature that has not been captured.

## 4. Roles

| Capability | Admin | Dispatcher | Driver | Shipper | Receiver |
|---|:-:|:-:|:-:|:-:|:-:|
| Company settings, branding, templates | ✔ | | | | |
| Manage employees | ✔ | | | | |
| Create / edit shipments, assign drivers | ✔ | ✔ | | | |
| Address book | ✔ | ✔ | | | |
| View shipments | all | all | assigned | own | own |
| Update status | ✔ | ✔ | allowed statuses | | |
| Capture signatures | all | all | all (on-site) | shipper | receiver |
| Upload photos / documents | ✔ | ✔ | ✔ | | |
| Download copies | all | all | carrier + receiver | shipper | receiver |
| Reports | ✔ | ✔ | | | |

## 5. Components

```
delivery-platform/
├─ server/
│  ├─ index.js          Express app, static SPA, error handling
│  ├─ db.js             SQLite (node:sqlite) schema & helpers
│  ├─ auth.js           scrypt password hashing, HMAC-signed tokens, middleware
│  ├─ permissions.js    role → capabilities, row-level shipment scope
│  ├─ presets.js        industry templates (freight, equipment, courier, building materials)
│  ├─ settings.js       settings validation / normalisation
│  ├─ shipments.js      shipment service: numbering, validation, status rules, signatures
│  ├─ pdf.js            BOL renderer (PDFKit) — three copies from one template
│  └─ routes/           auth, company, users, contacts, shipments, reports, public
├─ public/              Single-page app (no build step, ES modules)
│  ├─ js/pages/         dashboard, shipments, form, detail, driver, settings, team, reports, portal
│  └─ js/signature.js   touch/mouse/stylus signature pad
├─ test/                API integration tests (tenancy, roles, workflow, PDFs)
└─ data/                SQLite DB + uploads (git-ignored)
```

### Event log
Every change writes to `events` (created, edited, status change, signature,
attachment, link shared) with user, timestamp and optional GPS — this is the
audit trail / chain of custody shown on the shipment timeline.

### Signatures
Captured on a canvas (finger, stylus or mouse), stored as PNG along with printed name,
party, timestamp, the capturing user, IP / device and optional GPS location, plus
receiver remarks ("2 cartons damaged"). Embedded in all PDF copies.

## 6. Adding a new company / industry

1. Company signs up and picks the nearest industry preset.
2. Admin adjusts branding, fields, statuses, signatures and copies in Settings.
3. Done — no deployment. New industries are added by adding a preset object to
   `server/presets.js` (pure data).

## 7. Production hardening roadmap
PostgreSQL + RLS, object storage (S3) for files, e-mail delivery of copies and
signing links, SSO, rate limiting, offline-first driver mode (service worker queue),
public tracking page, API keys / webhooks for customer integrations, billing.
