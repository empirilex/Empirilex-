// App shell: session, branding, role-aware navigation and hash router.
import { api, auth } from './api.js';
import { html, icon, setTimezone, toast, $ } from './ui.js';

export const store = { me: null, company: null, settings: null, caps: [], roleLabels: {}, phases: [], phaseLabels: {} };
export const can = (cap) => store.caps.includes(cap);
export const role = () => store.me?.role;
export const statusInfo = (key) => store.settings.statuses.find((s) => s.key === key) || { key, label: key, color: '#64748b' };
export const categoryLabel = (key) => store.settings.categories.find((c) => c.key === key)?.label || key || '';

export async function loadSession() {
  const me = await api('/me');
  Object.assign(store, { me: me.user, company: me.company, settings: me.company.settings, caps: me.caps, roleLabels: me.roleLabels, phases: me.phases, phaseLabels: me.phaseLabels });
  applyBranding(store.settings);
}

export function applyBranding(s) {
  const r = document.documentElement.style;
  r.setProperty('--brand', s.branding.primaryColor);
  r.setProperty('--accent', s.branding.accentColor);
  document.querySelector('meta[name=theme-color]').content = s.branding.primaryColor;
  setTimezone(s.timezone);
}

function navItems() {
  const r = role();
  if (r === 'driver') return [['#/', 'truck', 'My deliveries'], ['#/shipments', 'list', 'History']];
  if (r === 'shipper' || r === 'receiver') return [['#/', 'box', 'My shipments']];
  const items = [['#/', 'dashboard', 'Dashboard'], ['#/shipments', 'list', 'Shipments']];
  if (can('shipments.create')) items.push(['#/shipments/new', 'plus', 'New shipment']);
  if (can('contacts.manage')) items.push(['#/contacts', 'book', 'Address book']);
  if (can('users.view')) items.push(['#/team', 'users', 'Team']);
  if (can('reports.view')) items.push(['#/reports', 'chart', 'Reports']);
  if (can('settings.manage')) items.push(['#/settings', 'settings', 'Settings']);
  return items;
}

function shell() {
  const b = store.settings.branding;
  const items = navItems();
  const mobileItems = items.slice(0, 5);
  return html`
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/">
        ${b.logo ? html`<img src="${b.logo}" alt="">` : html`<span class="brand-mark">${(b.name || 'S')[0]}</span>`}
        <span class="brand-name">${b.name}</span>
      </a>
      <nav>${items.map(([href, ic, label]) => html`<a href="${href}" data-nav="${href}">${icon(ic)}<span>${label}</span></a>`)}</nav>
      <div class="sidebar-foot">
        <a href="#/account" class="me"><span class="avatar">${store.me.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>
          <span><b>${store.me.name}</b><small>${store.roleLabels[store.me.role]}</small></span></a>
        <button class="icon-btn" id="logout" title="Sign out" aria-label="Sign out">${icon('logout')}</button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn only-mobile" id="menu-btn" aria-label="Menu">${icon('menu')}</button>
        <div class="topbar-title" id="page-title"></div>
        <div class="topbar-actions" id="page-actions"></div>
      </header>
      <main id="view" class="view"></main>
    </div>
    <nav class="bottom-nav">${mobileItems.map(([href, ic, label]) => html`<a href="${href}" data-nav="${href}">${icon(ic, 20)}<span>${label}</span></a>`)}</nav>
    <div class="scrim" id="scrim"></div>
  </div>`;
}

/** Pages call this to set the topbar title and optional action buttons. */
export function setHeader(title, actions = '') {
  $('#page-title').innerHTML = String(html`${title}`);
  $('#page-actions').innerHTML = String(actions);
  document.title = `${typeof title === 'string' ? title : 'ShipDesk'} · ${store.settings.branding.name}`;
}

const ROUTES = [
  [/^\/$/, () => (role() === 'driver' ? import('./pages/driver.js') : ['shipper', 'receiver'].includes(role()) ? import('./pages/portal.js') : import('./pages/dashboard.js'))],
  [/^\/shipments$/, () => (['shipper', 'receiver'].includes(role()) ? import('./pages/portal.js') : import('./pages/shipments.js'))],
  [/^\/shipments\/new$/, () => import('./pages/shipment-form.js')],
  [/^\/shipments\/(\d+)\/edit$/, () => import('./pages/shipment-form.js')],
  [/^\/shipments\/(\d+)$/, () => import('./pages/shipment-detail.js')],
  [/^\/contacts$/, () => import('./pages/contacts.js')],
  [/^\/team$/, () => import('./pages/team.js')],
  [/^\/reports$/, () => import('./pages/reports.js')],
  [/^\/settings(?:\/(\w+))?$/, () => import('./pages/settings.js')],
  [/^\/account$/, () => import('./pages/account.js')],
];

let cleanup = null;
async function route() {
  const hash = location.hash.slice(1) || '/';
  const [path, qs] = hash.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));

  // Public pages (no session)
  const share = /^\/share\/([\w-]+)$/.exec(path);
  if (share) return (await import('./pages/share.js')).render(document.getElementById('app'), share[1]);
  if (!auth.token) {
    if (!/^\/(login|signup)$/.test(path)) { location.hash = '#/login'; return; }
    return (await import('./pages/auth.js')).render(document.getElementById('app'), path === '/signup' ? 'signup' : 'login');
  }
  if (!store.me) {
    try { await loadSession(); } catch { auth.set(null); location.hash = '#/login'; return; }
  }
  if (/^\/(login|signup)$/.test(path)) { location.hash = '#/'; return; }
  if (!document.getElementById('view')) mountShell();

  document.querySelectorAll('[data-nav]').forEach((a) => {
    const href = a.dataset.nav.slice(1);
    a.classList.toggle('active', href === '/' ? path === '/' : path === href || (path.startsWith(`${href}/`) && !(href === '/shipments' && path === '/shipments/new')));
  });
  document.body.classList.remove('nav-open');

  for (const [re, loader] of ROUTES) {
    const m = re.exec(path);
    if (!m) continue;
    const view = document.getElementById('view');
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;
    view.innerHTML = '<div class="loading"><span class="spinner"></span></div>';
    setHeader('');
    try {
      const mod = await loader();
      cleanup = await mod.render(view, m.slice(1), query);
    } catch (e) {
      console.error(e);
      view.innerHTML = String(html`<div class="empty"><h3>${e.status === 404 ? 'Not found' : 'Something went wrong'}</h3><p class="muted">${e.message}</p><a class="btn" href="#/">Go to dashboard</a></div>`);
    }
    window.scrollTo(0, 0);
    return;
  }
  document.getElementById('view').innerHTML = String(html`<div class="empty"><h3>Page not found</h3><a class="btn" href="#/">Home</a></div>`);
}

function mountShell() {
  document.getElementById('app').innerHTML = String(shell());
  $('#logout').onclick = () => { auth.set(null); store.me = null; location.hash = '#/login'; location.reload(); };
  $('#menu-btn').onclick = () => document.body.classList.toggle('nav-open');
  $('#scrim').onclick = () => document.body.classList.remove('nav-open');
}

/** Re-render shell after branding / settings change. */
export async function refreshSession() {
  await loadSession();
  mountShell();
  route();
}

export function navigate(hash) { if (location.hash === hash) route(); else location.hash = hash; }

window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', (e) => { if (e.reason?.message) toast(e.reason.message, 'err'); });
route();
