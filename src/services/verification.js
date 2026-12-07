// Emails a confirmation or password reset code to a member.
const codes = require('./email-codes');
const mailer = require('./mailer');
const templates = require('./email-templates');

const TEMPLATE = { verify: templates.verifyEmail, reset: templates.resetPassword };

// Sends a new code to `profile` ({ name, email }). Returns { sent: true }, or
// { sent: false, retryAfter } when a code was sent less than a minute ago (the
// earlier email is still valid). Throws if the email cannot be sent.
async function sendCode(profile, purpose) {
  const { code, retryAfter } = await codes.issue(profile.email, purpose);
  if (!code) return { sent: false, retryAfter };
  try {
    await mailer.send({ to: profile.email, ...TEMPLATE[purpose]({ name: profile.name, code }) });
  } catch (err) {
    await codes.discard(profile.email, purpose).catch(() => {});
    throw err;
  }
  return { sent: true };
}

module.exports = { sendCode };
