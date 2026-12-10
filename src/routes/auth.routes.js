// /api/auth: sign up (with email confirmation), log in, log out, current user,
// profile, password (change, forgot and reset) and deleting the account.
//
// Email codes (src/services/email-codes.js):
//   sign up        → account created, unconfirmed → code emailed → POST /verify-email
//   log in before confirming → a new code is emailed → 403 { needsVerification }
//   forgot password → code emailed → POST /reset-password with the code
// Answers never reveal whether an email address has an account, except sign up
// itself ("an account with this email already exists").
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const { str, toBool, parseEmail, parseNewAccount, parsePersonName, parseMobile, MIN_PASSWORD } = require('../lib/validation');
const config = require('../config');
const store = require('../db/store');
const accounts = require('../services/accounts');
const session = require('../services/session');
const codes = require('../services/email-codes');
const mailer = require('../services/mailer');
const { sendCode } = require('../services/verification');
const { logActivity } = require('../services/activity-log');
const { requireAuth, toSessionUser, SUSPENDED, suspendedMessage } = require('../middleware/auth');
const { uploadAvatar } = require('../middleware/upload');
const { withUploadedPhoto, removePhoto } = require('../services/photos');

const router = Router();
const RESEND = config.codes.resendSeconds;

function requireEmail(value) {
  const email = parseEmail(value);
  if (!email) throw new HttpError(400, 'Please enter a valid email address');
  return email;
}

function requireNewPassword(value) {
  const password = String(value || '');
  if (password.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
  return password;
}

// Sends a code, but a failed email does not fail the request: the page then
// tells the member to press "Send a new code". Returns true when an email went out
// (or one was sent less than a minute ago and is still valid).
async function trySendCode(profile, purpose) {
  try {
    await sendCode(profile, purpose);
    return true;
  } catch (err) {
    if (err instanceof HttpError) return false;
    throw err;
  }
}

// ------------------------------------------------------------------ sign up
router.post('/register', asyncHandler(async (req, res) => {
  const input = parseNewAccount(req.body);
  mailer.assertReady(); // never create an account that cannot be confirmed
  let user;
  try {
    user = await accounts.createAccount({ ...input, address: str(req.body.address) || null });
  } catch (err) {
    if (err instanceof HttpError && err.status === 409) {
      const existing = await accounts.findByEmail(input.email);
      if (existing && !(await accounts.isEmailConfirmed(existing.id))) {
        throw new HttpError(409, 'An account with this email was started but not confirmed yet. Log in to get a new confirmation code.', { unconfirmed: true });
      }
    }
    throw err;
  }
  req.user = toSessionUser(user);
  await logActivity(req, 'register', `New account: ${input.email}`);
  const emailSent = await trySendCode(user, 'verify');
  res.status(201).json({ verify: true, email: input.email, emailSent, retryAfter: RESEND });
}));

// Confirms the email with the code, then logs the member in.
router.post('/verify-email', asyncHandler(async (req, res) => {
  const email = requireEmail(req.body.email);
  const profile = await accounts.findByEmail(email);
  if (!profile) throw codes.codeError(codes.EXPIRED, 'expired');
  await codes.consume(email, 'verify', req.body.code);
  if (profile.bannedAt) throw new HttpError(403, SUSPENDED, { banned: true });
  await accounts.confirmEmail(profile.id);
  await session.startSessionForEmail(res, email);
  req.user = toSessionUser(profile);
  await logActivity(req, 'email_verified', email);
  res.json({ user: profile });
}));

// "Send a new code" on the confirm email and reset password pages. The same answer
// whether or not the email has an account; at most one email a minute.
router.post('/resend-code', asyncHandler(async (req, res) => {
  const email = requireEmail(req.body.email);
  const purpose = req.body.purpose === 'reset' ? 'reset' : 'verify';
  mailer.assertReady();
  const profile = await accounts.findByEmail(email);
  if (profile && (purpose === 'reset' || !(await accounts.isEmailConfirmed(profile.id)))) {
    await sendCode(profile, purpose);
  }
  res.json({ ok: true, retryAfter: RESEND });
}));

// ------------------------------------------------------------------ log in / out
router.post('/login', asyncHandler(async (req, res) => {
  const email = parseEmail(req.body.email);
  const result = email ? await accounts.logIn(res, email, String(req.body.password || '')) : {};
  if (result.unconfirmed) {
    // Right password, email not confirmed yet: send a fresh code and let the
    // page take the member to the confirmation step.
    const profile = await accounts.findByEmail(email);
    const emailSent = profile ? await trySendCode(profile, 'verify') : false;
    await logActivity(req, 'login_unverified', email);
    throw new HttpError(403, 'Please confirm your email address first. We sent a 6-digit code to your inbox.', { needsVerification: true, email, emailSent });
  }
  if (result.banned) {
    await logActivity(req, 'login_banned', email);
    const reason = result.banned.banReason;
    throw new HttpError(403, suspendedMessage(reason), { banned: true });
  }
  if (!result.user) {
    await logActivity(req, 'login_failed', email || str(req.body.email, 160));
    throw new HttpError(401, 'Incorrect email or password');
  }
  req.user = toSessionUser(result.user);
  await logActivity(req, 'login', email);
  res.json({ user: result.user });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  if (req.user) await logActivity(req, 'logout', req.user.name);
  await session.endSession(res, req.accessToken);
  res.json({ ok: true });
}));

// banned: an admin banned the account while it was logged in (the session has
// just ended); the page shows why on the log in page.
router.get('/me', (req, res) => res.json(req.banned ? { user: null, banned: true, error: suspendedMessage(req.banReason) } : { user: req.profile }));

// ------------------------------------------------------------------ profile
router.put('/profile', requireAuth, asyncHandler(async (req, res) => {
  const patch = {};
  if (req.body.name !== undefined) patch.name = parsePersonName(req.body.name);
  if (req.body.phone !== undefined) patch.phone = parseMobile(req.body.phone);
  if (req.body.address !== undefined) patch.address = str(req.body.address) || null;
  if (req.body.emailNotifications !== undefined) patch.emailNotifications = toBool(req.body.emailNotifications);
  const user = await store.update('users', req.user.id, patch);
  if (!user) throw new HttpError(401, 'Your account no longer exists. Please log in again.');
  res.json({ user });
}));

// The dashboard walkthrough was finished or skipped: it is not shown again
// on its own (the account menu can still replay it).
router.put('/tour', requireAuth, asyncHandler(async (req, res) => {
  if (!req.profile.tourDoneAt) await store.update('users', req.user.id, { tourDoneAt: new Date().toISOString() });
  res.json({ ok: true });
}));

// Profile picture. The member adjusts and confirms it in the browser, which
// sends a small square (public/js/core/photo-editor.js); the server checks the
// type and size.
router.put('/avatar', requireAuth, uploadAvatar, asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Please choose a photo');
  const old = req.profile.avatar;
  const user = await withUploadedPhoto(req.file, (avatar) => store.update('users', req.user.id, { avatar }), 'avatars');
  await removePhoto(old); // only once the new one is saved
  res.json({ user });
}));

router.delete('/avatar', requireAuth, asyncHandler(async (req, res) => {
  const user = await store.update('users', req.user.id, { avatar: null });
  await removePhoto(req.profile.avatar);
  res.json({ user });
}));

// ------------------------------------------------------------------ passwords
router.put('/password', requireAuth, asyncHandler(async (req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');
  if (!(await accounts.checkPassword(req.user.email, current))) throw new HttpError(400, 'Your current password is incorrect');
  if (next.length < MIN_PASSWORD) throw new HttpError(400, `New password must be at least ${MIN_PASSWORD} characters`);
  if (next === current) throw new HttpError(400, 'New password must be different from the current one');
  await accounts.setPassword(req.user.id, next);
  // Supabase ends the account's sessions when the password changes, so start a
  // new one with the new password; otherwise the user is logged out.
  await accounts.logIn(res, req.user.email, next);
  await logActivity(req, 'password_change', req.user.email);
  res.json({ ok: true });
}));

// Forgot password: emails a reset code. The same answer whether or not the
// email has an account.
router.post('/forgot-password', asyncHandler(async (req, res) => {
  const email = requireEmail(req.body.email);
  mailer.assertReady();
  const profile = await accounts.findByEmail(email);
  if (profile) await sendCode(profile, 'reset');
  await logActivity(req, 'password_reset_request', email);
  res.json({ ok: true, retryAfter: RESEND });
}));

// Sets the new password with the reset code, then logs the member in.
router.post('/reset-password', asyncHandler(async (req, res) => {
  const email = requireEmail(req.body.email);
  const password = requireNewPassword(req.body.password); // checked first, so a typo does not use up a try
  const profile = await accounts.findByEmail(email);
  if (!profile) throw codes.codeError(codes.EXPIRED, 'expired');
  await codes.consume(email, 'reset', req.body.code);
  if (profile.bannedAt) throw new HttpError(403, SUSPENDED, { banned: true });
  await accounts.resetPassword(profile.id, password);
  await codes.clear(email);
  const { user } = await accounts.logIn(res, email, password);
  req.user = toSessionUser(profile);
  await logActivity(req, 'password_reset', email);
  res.json({ user: user || null });
}));

// Profile and Security → Delete account. Asks for the password again, and
// removes the member's listings, applications and photos with the account.
router.delete('/account', requireAuth, asyncHandler(async (req, res) => {
  if (!(await accounts.checkPassword(req.user.email, String(req.body.password || '')))) {
    throw new HttpError(400, 'Your password is incorrect');
  }
  await logActivity(req, 'account_delete', req.user.email);
  await accounts.deleteAccount(req.user.id);
  await codes.clear(req.user.email);
  session.clearCookies(res);
  res.json({ ok: true });
}));

module.exports = router;
