// Who is making the request. Members all have the same rights: what they may
// change depends on ownership (their own listings, their own applications),
// which the routes check. Admin accounts (role 'admin') use the admin
// dashboard and the /api/admin routes instead.
const HttpError = require('../lib/http-error');
const store = require('../db/store');
const session = require('../services/session');

const toSessionUser = (profile) => ({ id: profile.id, name: profile.name, email: profile.email, role: profile.role || 'member' });
const isAdmin = (user) => user?.role === 'admin';

// Sets req.user ({ id, name, email, role }) and req.profile (the full profile
// row) when the visitor is logged in, otherwise both are null. The profile is
// read on every request, so a deleted or banned account loses access at once.
async function loadUser(req, res, next) {
  req.user = null;
  req.profile = null;
  try {
    const current = await session.readSession(req, res);
    if (current?.banned) {
      // Supabase Auth refused the session: an admin banned the account.
      const profile = current.userId && (await store.get('users', current.userId));
      markBanned(req, res, profile);
      return next();
    }
    const profile = current && (await store.get('users', current.authUser.id));
    if (current && (!profile || profile.bannedAt)) {
      // Banned by an admin: the session ends here.
      session.clearCookies(res);
      if (profile?.bannedAt) markBanned(req, res, profile);
    } else if (profile) {
      req.profile = profile;
      req.user = toSessionUser(profile);
      req.accessToken = current.accessToken;
    }
    next();
  } catch (err) { next(err); }
}

// The request came from a member an admin has just banned. Whatever it asked
// for, the response says so in a header (the session cookies are cleared, so
// only this first response can), and the page goes to the log in page.
function markBanned(req, res, profile) {
  req.banned = true;
  req.banReason = profile?.banReason || null;
  res.set('X-Account-Suspended', encodeURIComponent(suspendedMessage(req.banReason)));
}

const SUSPENDED = 'Your account has been suspended by the FurEver Found team.';
const suspendedMessage = (reason) => SUSPENDED + (reason ? ` Reason: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : '');

// API guard: responds with a 401 JSON error (403 for a banned account, which
// the page answers by going to the log in page with the message).
const requireAuth = (req, res, next) => {
  if (req.user) return next();
  next(req.banned ? new HttpError(403, suspendedMessage(req.banReason), { banned: true }) : new HttpError(401, 'Please log in first'));
};

// API guard for /api/admin: only admin accounts. Others get a 404, so the
// admin API does not reveal that it exists.
const requireAdmin = (req, res, next) => (isAdmin(req.user) ? next() : next(new HttpError(404, 'Not found')));

// Page guard for the dashboards: a guest is sent to the log in page first.
function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl) + (req.banned ? '&suspended=1' : ''));
  res.set('Cache-Control', 'no-store');
  next();
}

module.exports = { loadUser, toSessionUser, isAdmin, requireAuth, requireAdmin, requireLogin, SUSPENDED, suspendedMessage };
