// The HTML pages.
//
// Guests see the public website (views/site). Logged-in members never do:
// they work entirely inside their dashboard (views/account). A member who
// opens a website address is sent to the same page inside the dashboard when
// there is one (for example /pets → /account/pets), otherwise to the dashboard.
const { Router } = require('express');
const views = require('../lib/views');
const { requireLogin } = require('../middleware/auth');

const router = Router();

const HOME = '/account/';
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
  if (req.path === '/login' || req.path === '/register') return res.redirect(safeNext(req.query.next) || HOME);
  const target = SAME_PAGE[req.path];
  res.redirect(target ? target + queryString(req) : HOME);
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
router.get(/^\/admin(\/.*)?$/, (req, res) => res.redirect(301, HOME));

// ------------------------------------------------------------------ dashboard
const dashboard = Router();
dashboard.use(requireLogin);
dashboard.get('/:page?', (req, res, next) => {
  if (!req.params.page && !req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(`/account/${queryString(req)}`);
  const page = req.params.page || 'index';
  if (!/^[a-z-]+$/.test(page) || !views.exists(`account/${page}.html`)) return next();
  sendView(res, `account/${page}.html`, 'no-store');
});
router.use('/account', dashboard);

module.exports = router;
