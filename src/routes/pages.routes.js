// The HTML pages.
//
// Guests see the public website (views/site). Logged-in members never do:
// they work entirely inside their dashboard (views/account). A member who
// opens a website address is sent to the same page inside the dashboard when
// there is one (for example /pets → /account/pets), otherwise to the dashboard.
//
// Admin accounts have their own dashboard (views/admin, /admin/...) and are
// always sent there; members cannot open it.
const { Router } = require('express');
const views = require('../lib/views');
const { requireLogin, isAdmin } = require('../middleware/auth');

const router = Router();

const MEMBER_HOME = '/account/';
const ADMIN_HOME = '/admin/';
const homeFor = (user) => (isAdmin(user) ? ADMIN_HOME : MEMBER_HOME);
const SAME_PAGE = {
  '/pets': '/account/pets',
  '/pet': '/account/pet',
  '/match': '/account/match',
  '/rules': '/account/rules',
  '/rehome': '/account/listings',
};
const SITE_PAGES = ['pets', 'pet', 'match', 'rules', 'rehome', 'login', 'register', 'verify-email', 'reset-password'];

// Accepts only same-site paths, so ?next= cannot redirect to another site.
const safeNext = (next) => (typeof next === 'string' && /^\/(?![/\\])/.test(next) ? next : null);
const queryString = (req) => { const i = req.originalUrl.indexOf('?'); return i < 0 ? '' : req.originalUrl.slice(i); };

// Website pages can change between visits (logged in or not), so browsers must
// check with the server each time; dashboard pages are never stored at all.
function sendView(res, view, cacheControl) {
  res.set('Cache-Control', cacheControl).type('html').send(views.render(view));
}

function guestOnly(req, res, next) {
  if (!req.user) return next();
  if (isAdmin(req.user)) return res.redirect(ADMIN_HOME);
  if (req.path === '/login' || req.path === '/register') return res.redirect(safeNext(req.query.next) || MEMBER_HOME);
  const target = SAME_PAGE[req.path];
  res.redirect(target ? target + queryString(req) : MEMBER_HOME);
}

// ------------------------------------------------------------------ website
router.get('/', guestOnly, (req, res) => sendView(res, 'site/index.html', 'no-cache'));
for (const page of SITE_PAGES) {
  router.get(`/${page}`, guestOnly, (req, res) => sendView(res, `site/${page}.html`, 'no-cache'));
}

// Addresses from earlier versions.
router.get(/^\/(index|pets|pet|match|rules|login|register)\.html$/, (req, res) => {
  const page = req.params[0];
  res.redirect(301, (page === 'index' ? '/' : `/${page}`) + queryString(req));
});
router.get(['/care', '/care.html'], (req, res) => res.redirect(301, '/rehome'));

// ------------------------------------------------------------------ dashboards
// area: 'account' (members) or 'admin'. Each account type is kept in its own.
function dashboard(area) {
  const r = Router();
  r.use(requireLogin);
  r.use((req, res, next) => {
    const home = homeFor(req.user);
    return home === `/${area}/` ? next() : res.redirect(home);
  });
  r.get('/:page?', (req, res, next) => {
    if (!req.params.page && !req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(`/${area}/${queryString(req)}`);
    const page = req.params.page || 'index';
    if (!/^[a-z-]+$/.test(page) || !views.exists(`${area}/${page}.html`)) return next();
    sendView(res, `${area}/${page}.html`, 'no-store');
  });
  return r;
}
router.use('/account', dashboard('account'));
router.use('/admin', dashboard('admin'));

module.exports = router;
