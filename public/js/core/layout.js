// Page frames. initPublic() renders the website header/footer; initPortal()
// renders the sidebar shell of the member dashboard.
import { $, $$, esc } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { avatar } from './components.js';
import { firstName, fmtDate } from './format.js';
import { toast } from './ui.js';
import { inPortal } from './links.js';
import { onLiveChange } from './live.js';
import { initNotifications } from './notifications.js';

const SITE = 'FurEver Found';
let me;

async function getMe() {
  if (me !== undefined) return me;
  try { me = (await api('/auth/me')).user; } catch { me = null; }
  return me;
}

export async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); location.href = '/'; }
  catch (err) { toast(err.message || 'Could not log out. Please try again.', 'error'); }
}

const brand = (href = '/') => `<a class="brand" href="${href}"><span class="brand-mark">${icon('paw-print')}</span><span><span class="brand-name">${SITE}</span><span class="brand-sub">Pet Adoption Community</span></span></a>`;
const HOME = '/account/';

// ------------------------------------------------------------------ public site
const PUBLIC_NAV = [
  ['home', '/', 'Home', 'house'],
  ['pets', '/pets', 'Adopt a Pet', 'paw-print'],
  ['match', '/match', 'Find a Match', 'sparkles'],
  ['rules', '/rules', 'How It Works', 'list-checks'],
  ['rehome', '/rehome', 'Rehome a Pet', 'heart-handshake'],
];

function renderHeader(active, user) {
  const header = $('#site-header');
  if (!header) return;
  const links = PUBLIC_NAV.map(([key, href, text, ic]) => `<a href="${href}" class="${active === key ? 'active' : ''}" ${active === key ? 'aria-current="page"' : ''}>${icon(ic)}<span>${text}</span></a>`).join('');
  // Log in and Sign up share one style; the one for the current page is highlighted.
  const current = (key) => (active === key ? ' active" aria-current="page' : '');
  const actions = user
    ? `<a class="user-pill" href="${HOME}">${avatar(user.name, '', user.avatar)}<span class="hide-sm">${esc(firstName(user.name))}</span></a>`
    : `<a class="auth-btn hide-sm${current('login')}" href="/login">${icon('log-in')}<span>Log in</span></a><a class="auth-btn${current('register')}" href="/register">${icon('user-plus')}<span>Sign up</span></a>`;
  const mobileExtra = user
    ? `<hr><a href="${HOME}">${icon('layout-dashboard')}My Dashboard</a><a href="#" data-logout>${icon('log-out')}Log out</a>`
    : `<hr><a class="${current('login')}" href="/login">${icon('log-in')}Log in</a><a class="${current('register')}" href="/register">${icon('user-plus')}Create an account</a>`;

  header.className = 'site-header';
  header.innerHTML = `<div class="container" style="position:relative">
    <div class="header-bar">
      ${brand()}
      <nav class="nav" aria-label="Main">${links}</nav>
      <div class="header-actions">
        ${actions}
        <button class="btn btn-soft btn-icon menu-btn" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">${icon('menu')}</button>
      </div>
    </div>
    <nav class="mobile-nav" id="mobile-nav" aria-label="Main">${links}${mobileExtra}</nav>
  </div>`;

  const btn = $('.menu-btn', header); const nav = $('#mobile-nav', header);
  const setOpen = (open) => {
    nav.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    btn.innerHTML = icon(open ? 'x' : 'menu');
  };
  btn.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { setOpen(false); btn.focus(); } });
  document.addEventListener('click', (e) => { if (nav.classList.contains('open') && !header.contains(e.target)) setOpen(false); });
  $$('[data-logout]', header).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); logout(); }));
}

function renderFooter() {
  const f = $('#site-footer');
  if (!f) return;
  f.className = 'site-footer';
  f.innerHTML = `<div class="container">
    <div class="footer-card">
      <div>${brand()}<p>A community pet adoption platform with rule based matching for the dogs and cats of Santa Maria, Bulacan.</p></div>
      <div><h4>Adopt</h4><ul><li><a href="/pets">Browse pets</a></li><li><a href="/match">Find a match</a></li><li><a href="/rules">How matching works</a></li></ul></div>
      <div><h4>Rehome</h4><ul><li><a href="/rehome">Rehome a pet</a></li><li><a href="/rehome#rules">Listing rules</a></li></ul></div>
      <div><h4>Account</h4><ul><li><a href="/login">Log in</a></li><li><a href="/register">Create an account</a></li><li><a href="/account/">My dashboard</a></li></ul></div>
    </div>
    <div class="footer-bottom"><span>© ${new Date().getFullYear()} ${SITE} Pet Adoption Community, Santa Maria, Bulacan</span><span>Thesis project, PUP Santa Maria Bulacan Campus, BS Information Technology</span></div>
  </div>`;
}

export async function initPublic(active) {
  const user = await getMe();
  renderHeader(active, user);
  renderFooter();
  return user;
}

// ------------------------------------------------------------------ dashboard
// Logged-in members work entirely inside the dashboard: every page they need
// is in this sidebar, so they never land on the public website.
const SECTIONS = [
  ['Overview', [
    ['overview', '/account/', 'Dashboard', 'layout-dashboard'],
  ]],
  ['Adopt', [
    ['pets', '/account/pets', 'Browse Pets', 'paw-print'],
    ['match', '/account/match', 'Find a Match', 'sparkles'],
    ['applications', '/account/applications', 'My Applications', 'clipboard-list'],
  ]],
  ['Rehome', [
    ['listings', '/account/listings', 'My Listings', 'house'],
    ['requests', '/account/requests', 'Adoption Requests', 'inbox'],
  ]],
  ['Help', [
    ['rules', '/account/rules', 'How Matching Works', 'list-checks'],
  ]],
];
// Profile and Security is the member card at the bottom of the sidebar.

// For the pages shared by the website and the dashboard (browse pets, pet
// profile, match, rules): renders the frame of the area the page is in.
export async function initPage(active, { title, subtitle = '', actions = '' } = {}) {
  if (!inPortal) return initPublic(active);
  return initPortal({ active, title, subtitle, actions });
}

export async function initPortal({ active, title, subtitle = '', actions = '' }) {
  const user = await getMe();
  if (!user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return null; }
  document.title = `${title} | ${SITE}`;

  const nav = SECTIONS.map(([heading, items]) => `
    <div class="side-label">${heading}</div>
    <nav class="side-nav" aria-label="${heading}">${items.map(([key, href, text, ic]) => `<a href="${href}" class="${active === key ? 'active' : ''}" ${active === key ? 'aria-current="page"' : ''}><span class="ico">${icon(ic)}</span><span>${text}</span>${key === 'requests' ? '<span class="count hidden" id="pending-count"></span>' : ''}</a>`).join('')}</nav>`).join('');

  // The menu scrolls on short screens; the brand and the member card with
  // Log out stay pinned at the top and bottom.
  $('#sidebar').innerHTML = `${brand(HOME)}<div class="side-scroll">${nav}</div>
    <div class="side-foot">
      <a class="side-user${active === 'profile' ? ' active' : ''}" href="/account/profile" ${active === 'profile' ? 'aria-current="page"' : ''} title="Member since ${esc(fmtDate(user.createdAt))}">
        ${avatar(user.name, '', user.avatar)}<div><b>${esc(user.name)}</b><span>Profile and Security</span></div>${icon('settings')}</a>
      <div class="side-nav"><button type="button" data-logout><span class="ico">${icon('log-out')}</span><span>Log out</span></button></div>
    </div>`;
  $('#topbar').innerHTML = `
    <button class="btn btn-soft btn-icon menu-btn" aria-label="Open navigation" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button>
    <div><h1>${esc(title)}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
    <div class="spacer"></div>
    <div class="notif" id="notif"></div>
    <div class="row" id="topbar-actions">${actions}</div>`;
  initNotifications($('#notif'));
  const foot = $('.portal-foot');
  if (foot) foot.textContent = `© ${new Date().getFullYear()} ${SITE} Pet Adoption Community`;

  // Off-canvas sidebar on small screens.
  const sidebar = $('#sidebar'); const overlay = $('.shell-overlay'); const btn = $('.menu-btn', $('#topbar'));
  const setOpen = (open) => { sidebar.classList.toggle('open', open); overlay?.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', () => setOpen(true));
  overlay?.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  $$('[data-logout]', sidebar).forEach((b) => b.addEventListener('click', logout));
  refreshRequestCount();
  onLiveChange(refreshRequestCount);
  return user;
}

// Number of adoption requests waiting for the member's decision, in the sidebar.
export function refreshRequestCount() {
  api('/applications/received?status=pending').then(({ applications }) => {
    const c = $('#pending-count');
    if (!c) return;
    c.textContent = applications.length;
    c.classList.toggle('hidden', !applications.length);
    c.setAttribute('aria-label', `${applications.length} waiting for your decision`);
  }).catch(() => {});
}
