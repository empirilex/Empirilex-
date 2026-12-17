# ShipDesk — Customizable Delivery Management Platform

A multi-company web app that replaces paper Bills of Lading with one digital record. The
**Shipper, Receiver and Carrier/Driver copies** are generated automatically as professional
PDFs. The app also handles digital signatures, photos, live status tracking and reports.
Each company configures its own branding, fields, workflow and documents, with no code changes.

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for the system design: multi-tenancy, the
configuration model and role permissions.

## Quick start

```bash
cd delivery-platform
npm install
npm run seed      # optional: two demo companies (freight + equipment)
npm start         # http://localhost:3000
npm test          # API tests: isolation, roles, workflow, PDFs, share links
```

Requires Node.js 22.13+ (it uses the built-in `node:sqlite`, so no database server is needed).
Data is stored in `data/`. In production, set `APP_SECRET` (token signing key), `PORT` and,
optionally, `DATA_DIR`.

### Demo accounts (password `demo1234`)

| Company | Role | Email |
|---|---|---|
| Northwind Freight Lines (freight template) | Admin | admin@northwind.demo |
| | Dispatcher | dispatch@northwind.demo |
| | Driver | driver@northwind.demo, driver2@northwind.demo |
| | Shipper portal | shipper@northwind.demo |
| | Receiver portal | receiver@northwind.demo |
| Summit Equipment Rentals (equipment template) | Admin / Dispatcher / Driver / Receiver | admin@ / dispatch@ / driver@ / receiver@summit.demo |

## Features

- **Digital BOL**: auto-numbered (configurable prefix, year and digits). Shipper and receiver
  come from the address book or are typed in. Carrier and driver details, pickup and delivery
  dates, multiple item lines and special instructions are all on one record.
- **Three copies, one data entry**: each copy has its own colour, label and notice text. Field
  visibility is set per copy (e.g. declared value hidden from the carrier copy), and the carrier
  copy can include the chain of custody. Download one copy or all three as a single print-ready PDF.
- **Customisation per company**: logo, colours, time zone, shipment types, custom shipment
  fields and item columns (text, number, date, dropdown, checkbox, long text), required or
  optional rules, statuses with colours, allowed transitions and who can set them, signature
  rules, document title, terms and paper size. Industry templates: freight (LTL/FTL),
  equipment, courier/last-mile, building materials, or start from scratch.
- **Roles**: Company Admin, Dispatcher, Driver/Carrier, Shipper and Receiver. Each sees only
  what is relevant to them, and this is enforced on the server.
- **Tracking dashboard**: New, Ready for pickup, Picked up, In transit, Delivered, Pending
  signatures and Cancelled. Every status change records the user, timestamp and GPS (when the
  device shares it).
- **Signatures and proof of delivery**: captured with finger, stylus or mouse, with printed
  name, time, device and GPS. The receiver can add remarks such as damage or shortage. Each
  party's signature can be required, optional or disabled. Required signatures can block the
  status change (e.g. the receiver must sign before "Delivered"), or the shipment can show up
  under *Pending signatures* instead.
- **Remote signing links** for shippers and receivers without accounts. A link expires, shows
  only that party's copy, and can only sign for that party.
- **Photos and documents**: phone camera capture with automatic downscaling, plus PDF uploads.
  Files can be tagged as photo, damage, document or POD.
- **Reports**: volume, on-time %, average transit time, by status, type and driver, plus CSV export.
- **Mobile first for drivers**: large tap targets, bottom navigation and a simple "My deliveries" list.

## Project layout

```
server/   Express API, SQLite schema, auth, permissions, presets, PDF renderer, seed
public/   Single-page app (ES modules, no build step)
test/     node:test integration tests
```
