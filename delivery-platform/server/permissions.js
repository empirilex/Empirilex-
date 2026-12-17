'use strict';
// Role → capability matrix and row-level shipment scoping (ARCHITECTURE.md §4).

const ROLES = ['admin', 'dispatcher', 'driver', 'shipper', 'receiver'];
const ROLE_LABELS = { admin: 'Company Admin', dispatcher: 'Dispatcher', driver: 'Driver / Carrier', shipper: 'Shipper', receiver: 'Receiver' };

const CAPS = {
  admin: ['settings.manage', 'users.manage', 'users.view', 'contacts.manage', 'shipments.create', 'shipments.edit',
    'shipments.delete', 'shipments.viewAll', 'shipments.status', 'shipments.attach', 'shipments.share', 'reports.view'],
  dispatcher: ['users.view', 'contacts.manage', 'shipments.create', 'shipments.edit', 'shipments.viewAll',
    'shipments.status', 'shipments.attach', 'shipments.share', 'reports.view'],
  driver: ['shipments.status', 'shipments.attach'],
  shipper: [],
  receiver: [],
};

const can = (user, cap) => !!user && (CAPS[user.role] || []).includes(cap);

/** Which signature parties this role may capture. Drivers collect all parties on-site. */
const SIGN_PARTIES = {
  admin: ['shipper', 'carrier', 'receiver'],
  dispatcher: ['shipper', 'carrier', 'receiver'],
  driver: ['shipper', 'carrier', 'receiver'],
  shipper: ['shipper'],
  receiver: ['receiver'],
};

/** Which document copies this role may download. */
const COPY_ACCESS = {
  admin: '*', dispatcher: '*',
  driver: ['carrier', 'receiver', 'shipper'], // driver hands copies over on-site
  shipper: ['shipper'],
  receiver: ['receiver'],
};
const canDownloadCopy = (user, copy) => COPY_ACCESS[user.role] === '*' || (COPY_ACCESS[user.role] || []).includes(copy);

/**
 * SQL fragment restricting shipments (alias `s`) to what this user may see.
 * Always includes the tenant filter.
 */
function shipmentScope(user) {
  const where = ['s.company_id = ?'];
  const params = [user.company_id];
  if (!can(user, 'shipments.viewAll')) {
    if (user.role === 'driver') { where.push('s.driver_id = ?'); params.push(user.id); }
    else if (user.role === 'shipper') { where.push('s.shipper_contact_id = ?'); params.push(user.contact_id ?? -1); }
    else if (user.role === 'receiver') { where.push('s.receiver_contact_id = ?'); params.push(user.contact_id ?? -1); }
    else where.push('0');
  }
  return { where: where.join(' AND '), params };
}

/** Express middleware factory. */
const requireCap = (cap) => (req, res, next) =>
  can(req.user, cap) ? next() : res.status(403).json({ error: 'You do not have permission to do that.' });

module.exports = { ROLES, ROLE_LABELS, CAPS, can, requireCap, shipmentScope, SIGN_PARTIES, canDownloadCopy };
