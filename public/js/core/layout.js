// Page frames. initPublic() renders the website header/footer; initPortal()
// renders the top bar of the member dashboard.
import { $, $$, esc } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { avatar } from './components.js';
import { firstName, fmtDate } from './format.js';
import { toast } from './ui.js';
import { inPortal } from './links.js';
import { onLiveChange, onMessageChange } from './live.js';
import { initNotifications } from './notifications.js';
import { startTour, shouldStartTour } from './tour.js';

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
// is in the top bar, so they never land on the public website.
const NAV = [
  ['overview', '/account/', 'Dashboard', 'layout-dashboard'],
  ['pets', '/account/pets', 'Browse Pets', 'paw-print'],
  ['match', '/account/match', 'Find a Match', 'sparkles'],
  ['applications', '/account/applications', 'My Applications', 'clipboard-list'],
  ['listings', '/account/listings', 'My Listings', 'house'],
  ['requests', '/account/requests', 'Requests', 'inbox'],
  ['messages', '/account/messages', 'Messages', 'message-circle'],
];
// Menu items with a red count next to them.
const COUNTS = { messages: 'message-count', requests: 'pending-count' };

// For the pages shared by the website and the dashboard (browse pets, pet
// profile, match, rules): renders the frame of the area the page is in.
export async function initPage(active, { title, subtitle = '', actions = '' } = {}) {
  if (!inPortal) return initPublic(active);
  return initPortal({ active, title, subtitle, actions });
}

// The page title is only in the browser tab (and, for screen readers, a hidden
// heading): the top bar already shows where the member is.
export async function initPortal({ active, title, actions = '' }) {
  const user = await getMe();
  if (!user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return null; }
  if (user.role === 'admin') { location.href = '/admin/'; return null; }
  document.title = `${title} | ${SITE}`;
  const heading = $('#page-title');
  if (heading) heading.textContent = title;

  const current = (key) => (active === key ? ' class="active" aria-current="page"' : '');
  const links = NAV.map(([key, href, text, ic]) => `<a href="${href}"${current(key)}>${icon(ic)}<span>${text}</span>${COUNTS[key] ? `<span class="count hidden" id="${COUNTS[key]}"></span>` : ''}</a>`).join('');

  $('#app-header').innerHTML = `<div class="app-bar">
    ${brand(HOME)}
    <nav class="app-nav" id="app-nav" aria-label="Main">${links}</nav>
    <div class="app-actions">
      <div class="notif" id="notif"></div>
      <div class="account">
        <button type="button" class="account-btn" aria-haspopup="true" aria-expanded="false" aria-controls="account-panel" aria-label="Your account">
          ${avatar(user.name, '', user.avatar)}<span class="account-name">${esc(firstName(user.name))}</span>${icon('chevron-down')}
        </button>
        <div class="account-panel" id="account-panel" hidden>
          <div class="account-who">${avatar(user.name, '', user.avatar)}<div><b>${esc(user.name)}</b><span>Member since ${esc(fmtDate(user.createdAt))}</span></div></div>
          <a href="/account/profile"${current('profile')}>${icon('settings')}Profile and Security</a>
          <a href="/account/rules"${current('rules')}>${icon('list-checks')}How Matching Works</a>
          <button type="button" data-tour>${icon('sparkles')}Take the tour</button>
          <button type="button" data-logout>${icon('log-out')}Log out</button>
        </div>
      </div>
      <button type="button" class="btn btn-soft btn-icon app-menu-btn" aria-label="Open menu" aria-expanded="false" aria-controls="app-nav">${icon('menu')}</button>
    </div>
  </div>`;
  $('#topbar-actions').innerHTML = actions;
  initNotifications($('#notif'));
  const foot = $('.portal-foot');
  if (foot) foot.textContent = `© ${new Date().getFullYear()} ${SITE} Pet Adoption Community`;

  wireAppHeader();
  refreshRequestCount();
  onLiveChange(refreshRequestCount);
  refreshMessageCount();
  onMessageChange(refreshMessageCount);

  // The walkthrough: on its own on a new member's first visit, and from the
  // account menu whenever they want it again.
  $('[data-tour]', $('#app-header')).addEventListener('click', () => {
    $('#account-panel').hidden = true;
    $('#app-header .account-btn').setAttribute('aria-expanded', 'false');
    startTour(user);
  });
  if (shouldStartTour(user)) setTimeout(() => startTour(user, { first: true }), 500);
  return user;
}

// ------------------------------------------------------------------ admin dashboard
// Admin accounts work in their own area (/admin/): the site figures, reports
// from members, and the member list. Members are sent away by the server.
const ADMIN_NAV = [
  ['overview', '/admin/', 'Dashboard', 'layout-dashboard'],
  ['reports', '/admin/reports', 'Reports', 'flag'],
  ['members', '/admin/members', 'Members', 'users'],
];

export async function initAdmin({ active, title }) {
  const user = await getMe();
  if (!user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return null; }
  if (user.role !== 'admin') { location.href = HOME; return null; }
  document.title = `${title} | ${SITE} Admin`;
  const heading = $('#page-title');
  if (heading) heading.textContent = title;

  const current = (key) => (active === key ? ' class="active" aria-current="page"' : '');
  const links = ADMIN_NAV.map(([key, href, text, ic]) => `<a href="${href}"${current(key)}>${icon(ic)}<span>${text}</span>${key === 'reports' ? '<span class="count hidden" id="report-count"></span>' : ''}</a>`).join('');
  $('#app-header').innerHTML = `<div class="app-bar">
    ${brand('/admin/').replace('Pet Adoption Community', 'Admin Dashboard')}
    <nav class="app-nav" id="app-nav" aria-label="Main">${links}</nav>
    <div class="app-actions">
      <div class="account">
        <button type="button" class="account-btn" aria-haspopup="true" aria-expanded="false" aria-controls="account-panel" aria-label="Your account">
          ${avatar(user.name, '', user.avatar)}<span class="account-name">${esc(firstName(user.name))}</span>${icon('chevron-down')}
        </button>
        <div class="account-panel" id="account-panel" hidden>
          <div class="account-who">${avatar(user.name, '', user.avatar)}<div><b>${esc(user.name)}</b><span>Administrator · ${esc(user.email)}</span></div></div>
          <button type="button" data-logout>${icon('log-out')}Log out</button>
        </div>
      </div>
      <button type="button" class="btn btn-soft btn-icon app-menu-btn" aria-label="Open menu" aria-expanded="false" aria-controls="app-nav">${icon('menu')}</button>
    </div>
  </div>`;
  const foot = $('.portal-foot');
  if (foot) foot.textContent = `© ${new Date().getFullYear()} ${SITE} Admin`;
  wireAppHeader();
  refreshReportCount();
  onLiveChange(refreshReportCount);
  return user;
}

// Members and listings with reports waiting for review, next to Reports.
export function refreshReportCount() {
  api('/admin/counts').then((counts) => {
    const n = counts.reportedMembers + counts.reportedListings;
    const c = $('#report-count');
    if (!c) return;
    c.textContent = n;
    c.classList.toggle('hidden', !n);
    c.setAttribute('aria-label', `${n} waiting for review`);
  }).catch(() => {});
}

// The account menu and, on small screens, the page menu: one open at a time,
// closed by clicking elsewhere or Escape.
function wireAppHeader() {
  const header = $('#app-header');
  const accountBtn = $('.account-btn', header); const panel = $('#account-panel');
  const menuBtn = $('.app-menu-btn', header); const nav = $('#app-nav');
  const setAccount = (open) => { panel.hidden = !open; accountBtn.setAttribute('aria-expanded', String(open)); };
  const setMenu = (open) => {
    nav.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menuBtn.innerHTML = icon(open ? 'x' : 'menu');
  };
  accountBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(false); setAccount(panel.hidden); });
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); setAccount(false); setMenu(!nav.classList.contains('open')); });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.account')) setAccount(false);
    if (!e.target.closest('#app-nav') && !e.target.closest('.app-menu-btn')) setMenu(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setAccount(false); setMenu(false); } });
  $$('[data-logout]', header).forEach((b) => b.addEventListener('click', logout));
}

// Shows the member's new name or picture in the top bar (Profile page).
export function updateAccount(user) {
  document.querySelectorAll('#app-header .account .avatar').forEach((el) => { el.outerHTML = avatar(user.name, '', user.avatar); });
  const who = $('#app-header .account-who b');
  if (who) who.textContent = user.name;
  const first = $('#app-header .account-name');
  if (first) first.textContent = firstName(user.name);
}

// Unread chat messages, in the top bar. A new one pops up as a toast, except
// on the Messages page, which shows it in the conversation list already.
let newestMessageSeen = null;
export async function refreshMessageCount() {
  let data;
  try { data = await api('/messages/unread'); } catch { return; }
  const c = $('#message-count');
  if (!c) return;
  c.textContent = data.unread > 99 ? '99+' : data.unread;
  c.classList.toggle('hidden', !data.unread);
  c.setAttribute('aria-label', `${data.unread} unread`);
  const latest = data.latest;
  if (latest && newestMessageSeen !== null && latest.messageId > newestMessageSeen && location.pathname !== '/account/messages') {
    toast(`New message from ${latest.from} about ${latest.pet}`, 'info');
  }
  newestMessageSeen = Math.max(newestMessageSeen ?? 0, latest?.messageId ?? 0);
}

// Number of adoption requests waiting for the member's decision, in the top bar.
export function refreshRequestCount() {
  api('/applications/received?status=pending').then(({ applications }) => {
    const c = $('#pending-count');
    if (!c) return;
    c.textContent = applications.length;
    c.classList.toggle('hidden', !applications.length);
    c.setAttribute('aria-label', `${applications.length} waiting for your decision`);
  }).catch(() => {});
}
