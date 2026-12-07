// Who is making the request. Every member has the same rights: what they may
// change depends on ownership (their own listings, their own applications),
// which the routes check.
const HttpError = require('../lib/http-error');
const store = require('../db/store');
const session = require('../services/session');

const toSessionUser = (profile) => ({ id: profile.id, name: profile.name, email: profile.email });

// Sets req.user ({ id, name, email }) and req.profile (the full profile row)
// when the visitor is logged in, otherwise both are null. The profile is read
// on every request, so a deleted account loses access at once.
async function loadUser(req, res, next) {
  req.user = null;
  req.profile = null;
  try {
    const current = await session.readSession(req, res);
    const profile = current && (await store.get('users', current.authUser.id));
    if (current && !profile) session.clearCookies(res);
    if (profile) {
      req.profile = profile;
      req.user = toSessionUser(profile);
      req.accessToken = current.accessToken;
    }
    next();
  } catch (err) { next(err); }
}

// API guard: responds with a 401 JSON error.
const requireAuth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Please log in first')));

// Page guard for the dashboard: a guest is sent to the log in page first.
function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  res.set('Cache-Control', 'no-store');
  next();
}

module.exports = { loadUser, toSessionUser, requireAuth, requireLogin };
