// Sends email (config.mail).
//
// Four modes:
//   api      BREVO_API_KEY is set: sent through Brevo's HTTPS API. For hosts
//            that block SMTP ports, such as Render's free plan.
//   smtp     SMTP settings are present: sent over SMTP (Gmail App Password ...).
//   console  Neither, local development: the email is printed in the
//            terminal running `npm run dev`, so sign up and password reset can
//            be tried without an email account.
//   outbox   Tests (MAIL_OUTBOX=1): kept in memory only, in `outbox`.
// In production one of api or smtp is required; without them sending fails
// with a clear error.
const nodemailer = require('nodemailer');
const config = require('../config');
const HttpError = require('../lib/http-error');

const { mail } = config;
const apiReady = Boolean(mail.brevoKey && mail.from);
const smtpReady = Boolean(mail.host && mail.user && mail.pass && mail.from);
const mode = mail.outboxOnly ? 'outbox' : apiReady ? 'api' : smtpReady ? 'smtp' : config.isProduction ? 'off' : 'console';

// The last emails "sent" in console and outbox modes (newest last), for tests.
const outbox = [];

let transport = null;
function smtp() {
  transport ||= nodemailer.createTransport({
    host: mail.host,
    port: mail.port,
    secure: mail.port === 465,        // 465 = TLS from the start; 587 upgrades with STARTTLS
    auth: { user: mail.user, pass: mail.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transport;
}

// "FurEver Found <name@gmail.com>" → { name: 'FurEver Found', email: 'name@gmail.com' }
function parseAddress(from) {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || undefined, email: m[2].trim() } : { email: from.trim() };
}

async function sendWithBrevo(message) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': mail.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: parseAddress(mail.from),
      to: [{ email: message.to }],
      subject: message.subject,
      textContent: message.text,
      htmlContent: message.html,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Brevo responded ${res.status} ${detail.slice(0, 300)}`);
  }
}

const isReady = () => mode !== 'off';

// Fails before any work is done (for example before creating an account) when
// emails cannot be sent.
function assertReady() {
  if (!isReady()) {
    console.error('Email is not configured: set BREVO_API_KEY and MAIL_FROM, or SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (and MAIL_FROM) in the environment.');
    throw new HttpError(503, 'Email sending is not set up on the server yet. Please try again later.');
  }
}

// message: { to, subject, text, html, preview } (preview: a short summary for
// the terminal, for example the code).
async function send(message) {
  assertReady();
  if (mode === 'outbox' || mode === 'console') {
    outbox.push({ ...message, sentAt: new Date().toISOString() });
    if (outbox.length > 50) outbox.shift();
    if (mode === 'console') {
      console.log(`\n[email] Email is not set up, so this email is shown here instead of being sent.\n  To:      ${message.to}\n  Subject: ${message.subject}\n  ${message.preview || ''}\n`);
    }
    return;
  }
  try {
    if (mode === 'api') await sendWithBrevo(message);
    else await smtp().sendMail({ from: mail.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
  } catch (err) {
    console.error('Sending email failed:', err.message);
    throw new HttpError(502, 'We could not send the email right now. Please try again in a few minutes.');
  }
}

module.exports = { send, isReady, assertReady, outbox, mode };
