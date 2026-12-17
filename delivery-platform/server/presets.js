'use strict';
// Industry presets — pure data. A new industry = a new entry here; no other code changes.
// A company's settings start as a deep copy of a preset and are then customised freely.

const PHASES = ['new', 'ready', 'picked_up', 'in_transit', 'delivered', 'cancelled'];
const PHASE_LABELS = { new: 'New', ready: 'Ready for pickup', picked_up: 'Picked up', in_transit: 'In transit', delivered: 'Delivered', cancelled: 'Cancelled' };

const ALL_COPIES = ['shipper', 'receiver', 'carrier'];

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, required: false, copies: ALL_COPIES.slice(), ...extra });

function baseStatuses() {
  return [
    { key: 'booked', label: 'New / Booked', phase: 'new', color: '#64748b', roles: ['dispatcher'], next: ['ready', 'cancelled'] },
    { key: 'ready', label: 'Ready for Pickup', phase: 'ready', color: '#0ea5e9', roles: ['dispatcher'], next: ['picked_up', 'cancelled'] },
    { key: 'picked_up', label: 'Picked Up', phase: 'picked_up', color: '#8b5cf6', roles: ['dispatcher', 'driver'], next: ['in_transit', 'delivered'] },
    { key: 'in_transit', label: 'In Transit', phase: 'in_transit', color: '#f59e0b', roles: ['dispatcher', 'driver'], next: ['delivered', 'delayed'] },
    { key: 'delayed', label: 'Delayed / Exception', phase: 'in_transit', color: '#ef4444', roles: ['dispatcher', 'driver'], next: ['in_transit', 'delivered'] },
    { key: 'delivered', label: 'Delivered', phase: 'delivered', color: '#16a34a', roles: ['dispatcher', 'driver'], next: [] },
    { key: 'cancelled', label: 'Cancelled', phase: 'cancelled', color: '#94a3b8', roles: ['dispatcher'], next: ['booked'] },
  ];
}

function base(overrides) {
  const s = {
    industry: 'general',
    branding: { name: '', legalName: '', address: '', phone: '', email: '', website: '', logo: '', primaryColor: '#1e3a8a', accentColor: '#f59e0b' },
    numbering: { prefix: 'BOL', includeYear: true, pad: 6 },
    units: { weight: 'lb', dimension: 'in' },
    timezone: 'America/Toronto',
    categories: [{ key: 'standard', label: 'Standard Delivery' }],
    statuses: baseStatuses(),
    itemColumns: {
      description: { label: 'Description of Articles', required: true },
      quantity: { enabled: true, required: true, label: 'Qty' },
      unit: { enabled: true, label: 'Handling Unit', options: ['Pallet', 'Skid', 'Carton', 'Crate', 'Piece', 'Bundle'] },
      weight: { enabled: true, required: false, label: 'Weight' },
      dimensions: { enabled: true, label: 'Dimensions (L×W×H)' },
    },
    fields: { shipment: [], item: [] },
    carrierFields: { carrierName: true, vehicle: true, trailer: true, seal: true, pro: true },
    signatures: {
      shipper: { mode: 'required', at: 'picked_up', label: 'Shipper', statement: 'This is to certify that the above named materials are properly classified, packaged, marked and labelled, and are in proper condition for transportation.' },
      carrier: { mode: 'required', at: 'picked_up', label: 'Carrier / Driver', statement: 'Carrier acknowledges receipt of packages and required placards. Property described above is received in apparent good order, except as noted.' },
      receiver: { mode: 'required', at: 'delivered', label: 'Receiver', statement: 'Received the above described goods in apparent good order and condition, except as noted.' },
      enforce: true,
    },
    documents: {
      title: 'Bill of Lading',
      subtitle: 'Straight Bill of Lading — Not Negotiable',
      paperSize: 'LETTER',
      terms: 'Received, subject to the classifications and tariffs in effect on the date of issue of this Bill of Lading, the property described above in apparent good order, except as noted. Carrier liability is limited as per applicable regulations unless a higher value is declared. Claims for loss or damage must be filed within the time limits prescribed by law.',
      copies: [
        { key: 'shipper', label: 'Shipper Copy', color: '#1d4ed8', enabled: true, notice: 'Retain this copy for your records.', show: { instructions: true, terms: true, events: false } },
        { key: 'receiver', label: 'Receiver Copy', color: '#15803d', enabled: true, notice: 'Inspect all goods before signing. Note any shortage or damage on this document.', show: { instructions: true, terms: true, events: false } },
        { key: 'carrier', label: 'Carrier / Driver Copy', color: '#b45309', enabled: true, notice: 'Driver must obtain the receiver\'s signature upon delivery.', show: { instructions: true, terms: true, events: true } },
      ],
    },
  };
  return deepMerge(s, overrides || {});
}

function deepMerge(target, src) {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) deepMerge(target[k], v);
    else target[k] = v;
  }
  return target;
}

const PRESETS = {
  freight: {
    label: 'General Freight (LTL / FTL)',
    description: 'Pallets, weights, freight class, NMFC, freight terms and declared value.',
    build: () => base({
      industry: 'freight',
      categories: [{ key: 'ltl', label: 'LTL' }, { key: 'ftl', label: 'FTL / Truckload' }, { key: 'expedited', label: 'Expedited' }, { key: 'local', label: 'Local Delivery' }],
      fields: {
        shipment: [
          f('freight_terms', 'Freight Charge Terms', 'select', { options: ['Prepaid', 'Collect', '3rd Party'], required: true }),
          f('bill_to', 'Third-Party Bill To', 'textarea'),
          f('declared_value', 'Declared Value ($)', 'number', { copies: ['shipper', 'receiver'] }),
          f('cod_amount', 'COD Amount ($)', 'number', { copies: ['shipper', 'receiver', 'carrier'] }),
          f('liftgate', 'Liftgate Required', 'checkbox'),
          f('appointment', 'Delivery Appointment Required', 'checkbox'),
        ],
        item: [
          f('pallets', 'Pallets', 'number'),
          f('freight_class', 'Class', 'select', { options: ['50', '55', '60', '65', '70', '77.5', '85', '92.5', '100', '110', '125', '150', '175', '200', '250', '300', '400', '500'] }),
          f('nmfc', 'NMFC #'),
          f('hazmat', 'HM', 'checkbox'),
        ],
      },
    }),
  },
  equipment: {
    label: 'Equipment & Machinery',
    description: 'Serial numbers, models, asset tags, condition on pickup and delivery.',
    build: () => base({
      industry: 'equipment',
      categories: [{ key: 'delivery', label: 'Equipment Delivery' }, { key: 'return', label: 'Pickup / Return' }, { key: 'transfer', label: 'Site Transfer' }],
      itemColumns: { description: { label: 'Equipment Description', required: true }, unit: { enabled: false }, quantity: { enabled: true, required: true, label: 'Qty' }, weight: { enabled: true, label: 'Weight' }, dimensions: { enabled: false } },
      fields: {
        shipment: [
          f('job_number', 'Job / Project #', 'text', { required: true }),
          f('rental_agreement', 'Rental Agreement #'),
          f('site_contact', 'Site Contact & Phone'),
          f('permit_required', 'Oversize Permit Required', 'checkbox'),
        ],
        item: [
          f('make_model', 'Make / Model'),
          f('serial_number', 'Serial #', 'text', { required: true }),
          f('asset_tag', 'Asset Tag'),
          f('hours', 'Hours / Odometer', 'number'),
          f('condition', 'Condition', 'select', { options: ['New', 'Good', 'Fair', 'Damaged'] }),
        ],
      },
      documents: { title: 'Equipment Delivery Receipt', subtitle: 'Bill of Lading & Condition Report' },
      signatures: { receiver: { statement: 'Equipment received in the condition noted above. Serial numbers verified.' } },
    }),
  },
  courier: {
    label: 'Courier / Parcel / Last-Mile',
    description: 'Fast drop-offs, package types, delivery windows, optional signatures.',
    build: () => base({
      industry: 'courier',
      numbering: { prefix: 'DLV', includeYear: false, pad: 7 },
      units: { weight: 'kg', dimension: 'cm' },
      categories: [{ key: 'same_day', label: 'Same Day' }, { key: 'next_day', label: 'Next Day' }, { key: 'scheduled', label: 'Scheduled' }],
      itemColumns: { description: { label: 'Contents', required: false }, unit: { enabled: true, label: 'Package', options: ['Envelope', 'Small Box', 'Large Box', 'Bag', 'Tube'] }, dimensions: { enabled: false } },
      fields: {
        shipment: [
          f('delivery_window', 'Delivery Window'),
          f('leave_at_door', 'OK to Leave at Door', 'checkbox'),
          f('cod_amount', 'Collect on Delivery ($)', 'number'),
        ],
        item: [f('tracking_ref', 'Tracking Ref')],
      },
      signatures: { shipper: { mode: 'optional' }, carrier: { mode: 'optional' }, receiver: { mode: 'optional' }, enforce: false },
      documents: { title: 'Delivery Receipt', subtitle: 'Proof of Delivery' },
    }),
  },
  building_materials: {
    label: 'Building Materials & Construction Supply',
    description: 'Job sites, product codes, colours/finishes, unloading method and site access.',
    build: () => base({
      industry: 'building_materials',
      categories: [{ key: 'site', label: 'Job Site Delivery' }, { key: 'yard', label: 'Yard Transfer' }, { key: 'return', label: 'Return / Pickup' }],
      itemColumns: { unit: { options: ['Bundle', 'Pallet', 'Piece', 'Box', 'Sheet', 'Linear ft', 'Bag'] } },
      fields: {
        shipment: [
          f('job_site', 'Job Site / Lot #', 'text', { required: true }),
          f('site_contact', 'Site Contact & Phone'),
          f('unload_method', 'Unload Method', 'select', { options: ['Hand Unload', 'Forklift', 'Boom / Crane', 'Tailgate'] }),
          f('site_access', 'Site Access Notes', 'textarea'),
        ],
        item: [f('product_code', 'Product Code'), f('finish', 'Colour / Finish')],
      },
      documents: { title: 'Delivery Ticket / Bill of Lading' },
    }),
  },
  general: {
    label: 'Other / Start from scratch',
    description: 'A clean, generic delivery document you can shape to your process.',
    build: () => base({}),
  },
};

const presetList = () => Object.entries(PRESETS).map(([key, p]) => ({ key, label: p.label, description: p.description }));
const buildPreset = (key) => (PRESETS[key] || PRESETS.general).build();

module.exports = { PRESETS, presetList, buildPreset, PHASES, PHASE_LABELS, ALL_COPIES };
