'use strict';
// Validation & normalisation of a company's configuration document.
const { PHASES, ALL_COPIES } = require('./presets');

const FIELD_TYPES = ['text', 'number', 'date', 'select', 'checkbox', 'textarea'];
const SIG_MODES = ['required', 'optional', 'disabled'];
const PARTIES = ['shipper', 'carrier', 'receiver'];

class ValidationError extends Error { constructor(msg) { super(msg); this.status = 400; } }

const str = (v, max = 500) => (v == null ? '' : String(v)).slice(0, max).trim();
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : d);
const slug = (v) => str(v, 60).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function normalizeField(fd) {
  const key = slug(fd.key || fd.label);
  if (!key) throw new ValidationError('Every custom field needs a name.');
  const type = FIELD_TYPES.includes(fd.type) ? fd.type : 'text';
  const out = { key, label: str(fd.label, 80) || key, type, required: !!fd.required,
    copies: Array.isArray(fd.copies) ? fd.copies.filter((c) => ALL_COPIES.includes(c)) : ALL_COPIES.slice() };
  if (type === 'select') {
    out.options = (Array.isArray(fd.options) ? fd.options : String(fd.options || '').split(','))
      .map((o) => str(o, 80)).filter(Boolean).slice(0, 100);
    if (!out.options.length) throw new ValidationError(`Dropdown field "${out.label}" needs at least one option.`);
  }
  return out;
}

function uniqueKeys(list, what) {
  const seen = new Set();
  for (const x of list) {
    if (seen.has(x.key)) throw new ValidationError(`Duplicate ${what}: "${x.key}".`);
    seen.add(x.key);
  }
  return list;
}

function normalizeSettings(input, current) {
  const s = structuredClone(current);
  const i = input || {};

  if (i.branding) {
    const b = i.branding;
    s.branding = {
      name: str(b.name, 120) || s.branding.name, legalName: str(b.legalName, 160), address: str(b.address, 300),
      phone: str(b.phone, 40), email: str(b.email, 120), website: str(b.website, 160),
      primaryColor: hex(b.primaryColor, s.branding.primaryColor), accentColor: hex(b.accentColor, s.branding.accentColor),
      logo: s.branding.logo,
    };
    if (b.logo !== undefined) {
      if (b.logo === '' || b.logo === null) s.branding.logo = '';
      else if (/^data:image\/(png|jpeg);base64,/.test(b.logo) && b.logo.length < 700_000) s.branding.logo = b.logo;
      else throw new ValidationError('Logo must be a PNG or JPEG under 500 KB.');
    }
  }
  if (i.numbering) {
    s.numbering = { prefix: str(i.numbering.prefix, 12).replace(/[^A-Za-z0-9-]/g, '') , includeYear: !!i.numbering.includeYear,
      pad: Math.min(10, Math.max(3, parseInt(i.numbering.pad, 10) || 6)) };
  }
  if (i.units) s.units = { weight: ['lb', 'kg'].includes(i.units.weight) ? i.units.weight : 'lb', dimension: ['in', 'cm', 'ft', 'm'].includes(i.units.dimension) ? i.units.dimension : 'in' };
  if (i.timezone) {
    try { new Intl.DateTimeFormat('en-CA', { timeZone: i.timezone }); s.timezone = i.timezone; }
    catch { throw new ValidationError('Unknown time zone.'); }
  }
  if (i.categories) {
    s.categories = uniqueKeys(i.categories.map((c) => ({ key: slug(c.key || c.label), label: str(c.label, 80) })).filter((c) => c.key && c.label), 'category');
    if (!s.categories.length) throw new ValidationError('Add at least one shipment category.');
  }
  if (i.statuses) {
    const list = uniqueKeys(i.statuses.map((st) => ({
      key: slug(st.key || st.label), label: str(st.label, 60), phase: PHASES.includes(st.phase) ? st.phase : 'in_transit',
      color: hex(st.color, '#64748b'), roles: (st.roles || []).filter((r) => ['dispatcher', 'driver'].includes(r)),
      next: Array.isArray(st.next) ? st.next.map(slug) : [],
    })).filter((st) => st.key && st.label), 'status');
    const keys = new Set(list.map((x) => x.key));
    list.forEach((st) => { st.next = st.next.filter((n) => keys.has(n) && n !== st.key); });
    if (!list.some((x) => x.phase === 'new')) throw new ValidationError('At least one status must be in the "New" phase (the starting status).');
    if (!list.some((x) => x.phase === 'delivered')) throw new ValidationError('At least one status must be in the "Delivered" phase.');
    s.statuses = list;
  }
  if (i.itemColumns) {
    const c = i.itemColumns;
    const col = (k, extra = {}) => ({ enabled: k === 'description' ? true : !!c[k]?.enabled, required: !!c[k]?.required, label: str(c[k]?.label, 60) || s.itemColumns[k].label, ...extra });
    s.itemColumns = {
      description: col('description'), quantity: col('quantity'), weight: col('weight'), dimensions: col('dimensions'),
      unit: col('unit', { options: (Array.isArray(c.unit?.options) ? c.unit.options : String(c.unit?.options || '').split(',')).map((o) => str(o, 40)).filter(Boolean) }),
    };
  }
  if (i.fields) {
    s.fields = {
      shipment: uniqueKeys((i.fields.shipment || []).map(normalizeField), 'shipment field'),
      item: uniqueKeys((i.fields.item || []).map(normalizeField), 'item field'),
    };
  }
  if (i.carrierFields) {
    s.carrierFields = Object.fromEntries(['carrierName', 'vehicle', 'trailer', 'seal', 'pro'].map((k) => [k, !!i.carrierFields[k]]));
  }
  if (i.signatures) {
    const out = { enforce: !!i.signatures.enforce };
    for (const p of PARTIES) {
      const src = i.signatures[p] || {};
      out[p] = { mode: SIG_MODES.includes(src.mode) ? src.mode : 'optional', at: PHASES.includes(src.at) && src.at !== 'cancelled' ? src.at : s.signatures[p].at,
        label: str(src.label, 40) || s.signatures[p].label, statement: str(src.statement, 600) };
    }
    s.signatures = out;
  }
  if (i.documents) {
    const d = i.documents;
    s.documents = {
      title: str(d.title, 80) || 'Bill of Lading', subtitle: str(d.subtitle, 120), paperSize: d.paperSize === 'A4' ? 'A4' : 'LETTER',
      terms: str(d.terms, 4000),
      copies: ALL_COPIES.map((key) => {
        const src = (d.copies || []).find((c) => c.key === key) || s.documents.copies.find((c) => c.key === key) || {};
        return { key, label: str(src.label, 40) || key, color: hex(src.color, '#334155'), enabled: src.enabled !== false, notice: str(src.notice, 300),
          show: { instructions: src.show?.instructions !== false, terms: src.show?.terms !== false, events: !!src.show?.events } };
      }),
    };
  }
  return s;
}

module.exports = { normalizeSettings, ValidationError, FIELD_TYPES, PARTIES };
