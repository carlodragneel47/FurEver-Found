// One-time 6-digit codes sent by email, for confirming a new account's email
// ("verify") and resetting a forgotten password ("reset").
//
// Security:
//   - codes come from a cryptographically secure random generator;
//   - only a keyed hash (HMAC-SHA256 with the server's secret key) is stored,
//     so a leaked table does not reveal usable codes;
//   - each code expires after config.codes.minutes and allows
//     config.codes.maxAttempts wrong guesses before it is thrown away;
//   - a new code can be requested once every config.codes.resendSeconds, and
//     it replaces the previous one; a code is deleted as soon as it is used.
const crypto = require('crypto');
const config = require('../config');
const store = require('../db/store');
const HttpError = require('../lib/http-error');

const PURPOSES = ['verify', 'reset'];
const CODE_RE = /^\d{6}$/;

function hash(email, purpose, code) {
  return crypto.createHmac('sha256', config.supabase.secretKey).update(`furever-email-code:${purpose}:${email}:${code}`).digest('hex');
}

const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function assertPurpose(purpose) {
  if (!PURPOSES.includes(purpose)) throw new Error('Unknown email code purpose ' + purpose);
}

// The newest code for this email and purpose, or null.
async function latest(email, purpose) {
  const rows = await store.list('emailCodes', { email, purpose });
  return rows.at(-1) || null;
}

// Creates a new code, replacing any earlier one. Returns { code } with the
// plain code (to put in the email), or { code: null, retryAfter } when the
// previous code was sent less than config.codes.resendSeconds ago.
async function issue(email, purpose) {
  assertPurpose(purpose);
  const prev = await latest(email, purpose);
  const waitMs = prev ? config.codes.resendSeconds * 1000 - (Date.now() - Date.parse(prev.createdAt)) : 0;
  if (waitMs > 0) return { code: null, retryAfter: Math.ceil(waitMs / 1000) };

  await store.removeWhere('emailCodes', { email, purpose });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const now = Date.now();
  await store.insert('emailCodes', {
    email, purpose, codeHash: hash(email, purpose, code), attempts: 0,
    expiresAt: new Date(now + config.codes.minutes * 60_000).toISOString(),
    createdAt: new Date(now).toISOString(),
  });
  return { code };
}

const codeError = (message, reason) => new HttpError(400, message, { codeError: reason });
const EXPIRED = 'This code has expired or was already used. Please request a new code.';

// Checks a code and uses it up. Throws a 400 HttpError with
// extra.codeError = 'format' | 'expired' | 'invalid' | 'locked' otherwise.
async function consume(email, purpose, code) {
  assertPurpose(purpose);
  code = String(code ?? '').replace(/\s+/g, '');
  if (!CODE_RE.test(code)) throw codeError('Please enter the 6-digit code from the email.', 'format');

  const row = await latest(email, purpose);
  if (!row) throw codeError(EXPIRED, 'expired');
  if (Date.parse(row.expiresAt) <= Date.now()) {
    await store.removeWhere('emailCodes', { email, purpose });
    throw codeError(EXPIRED, 'expired');
  }
  if (!sameHash(row.codeHash, hash(email, purpose, code))) {
    const attempts = row.attempts + 1;
    if (attempts >= config.codes.maxAttempts) {
      await store.removeWhere('emailCodes', { email, purpose });
      throw codeError('Too many incorrect attempts. Please request a new code.', 'locked');
    }
    await store.update('emailCodes', row.id, { attempts });
    const left = config.codes.maxAttempts - attempts;
    throw codeError(`That code is not correct. You have ${left} ${left === 1 ? 'try' : 'tries'} left.`, 'invalid');
  }
  await store.removeWhere('emailCodes', { email, purpose });
}

// Removes every code for an email (after a password reset, both the reset code
// and any unused confirmation code are no longer needed).
async function clear(email) {
  await store.removeWhere('emailCodes', { email });
}

// For a failed send: removes the code so a new one can be requested at once.
async function discard(email, purpose) {
  await store.removeWhere('emailCodes', { email, purpose });
}

module.exports = { issue, consume, clear, discard, EXPIRED, codeError };
