// Login sessions, using Supabase Auth tokens.
//
// After a successful log in, the Supabase access token and refresh token are
// kept in two httpOnly cookies (JavaScript in the page cannot read them). Every
// request checks the access token; when it has expired (after 1 hour) the
// refresh token gets a new one automatically. Nothing is kept in server memory,
// which is what a serverless host such as Vercel needs.
const { admin, freshClient } = require('../lib/supabase');
const config = require('../config');

const ACCESS_COOKIE = 'furever_at';
const REFRESH_COOKIE = 'furever_rt';

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProduction,
  path: '/',
  maxAge: config.session.hours * 60 * 60 * 1000,
});

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore malformed cookie */ }
  }
  return out;
}

function setCookies(res, session) {
  res.cookie(ACCESS_COOKIE, session.access_token, cookieOptions());
  res.cookie(REFRESH_COOKIE, session.refresh_token, cookieOptions());
}

function clearCookies(res) {
  const { maxAge, ...opts } = cookieOptions();
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, opts);
}

// Reads the expiry from the token without a network call, so an expired token
// goes straight to the refresh step.
function isExpired(token) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return !exp || exp * 1000 < Date.now() + 10_000;
  } catch { return true; }
}

// Returns { authUser, accessToken } for the request's session, refreshing an
// expired access token when possible, { banned, userId } when an admin banned
// the account (the cookies are cleared), or null when there is no valid session.
async function readSession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const access = cookies[ACCESS_COOKIE];
  const refresh = cookies[REFRESH_COOKIE];
  if (!access && !refresh) return null;

  if (access && !isExpired(access)) {
    const { data, error } = await admin().auth.getUser(access);
    if (!error) return { authUser: data.user, accessToken: access };
    // Supabase checked the token, then found the account banned: the token
    // names the member, so the page can show them the reason.
    if (isBanError(error)) { clearCookies(res); return { banned: true, userId: tokenSubject(access) }; }
  }
  if (refresh) {
    const { data, error } = await freshClient().auth.refreshSession({ refresh_token: refresh });
    if (!error && data.session) {
      setCookies(res, data.session);
      return { authUser: data.user, accessToken: data.session.access_token };
    }
    if (isBanError(error)) { clearCookies(res); return { banned: true, userId: null }; }
  }
  clearCookies(res);
  return null;
}

// An admin banned the account (Supabase Auth answers "user_banned").
const isBanError = (error) => Boolean(error) && (error.code === 'user_banned' || /banned/i.test(error.message || ''));

function tokenSubject(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub || null; } catch { return null; }
}

// Checks the email and password with Supabase Auth. On success it sets the
// session cookies and returns { authUser }. Otherwise it returns { reason }:
// 'unconfirmed' when the password is right but the email is not confirmed yet
// (Supabase only says so after checking the password), 'banned' when an admin
// banned the account, else 'invalid'.
async function startSession(res, email, password) {
  const { data, error } = await freshClient().auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed') return { reason: 'unconfirmed' };
  if (error && (error.code === 'user_banned' || /banned/i.test(error.message))) return { reason: 'banned' };
  if (error || !data.session) return { reason: 'invalid' };
  setCookies(res, data.session);
  return { authUser: data.user };
}

// Logs a member in without their password, right after they proved they own
// the email address (a correct confirmation code). The server creates a
// one-time sign-in token and exchanges it at once; no email is sent.
async function startSessionForEmail(res, email) {
  const { data: link, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw new Error('Could not start a session: ' + error.message);
  const { data, error: verifyError } = await freshClient().auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (verifyError || !data.session) throw new Error('Could not start a session: ' + (verifyError?.message || 'no session'));
  setCookies(res, data.session);
  return data.user;
}

async function endSession(res, accessToken) {
  if (accessToken) await admin().auth.admin.signOut(accessToken, 'local').catch(() => {});
  clearCookies(res);
}

module.exports = { readSession, startSession, startSessionForEmail, endSession, clearCookies };
