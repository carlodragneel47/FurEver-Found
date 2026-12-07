// Sends email over SMTP (config.mail).
//
// Three modes:
//   smtp     SMTP settings are present: the email is really sent.
//   console  No SMTP settings, local development: the email is printed in the
//            terminal running `npm run dev`, so sign up and password reset can
//            be tried without an email account.
//   outbox   Tests (MAIL_OUTBOX=1): kept in memory only, in `outbox`.
// In production SMTP is required; without it sending fails with a clear error.
const nodemailer = require('nodemailer');
const config = require('../config');
const HttpError = require('../lib/http-error');

const { mail } = config;
const smtpReady = Boolean(mail.host && mail.user && mail.pass && mail.from);
const mode = mail.outboxOnly ? 'outbox' : smtpReady ? 'smtp' : config.isProduction ? 'off' : 'console';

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

const isReady = () => mode !== 'off';

// Fails before any work is done (for example before creating an account) when
// emails cannot be sent.
function assertReady() {
  if (!isReady()) {
    console.error('Email is not configured: set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (and MAIL_FROM) in the environment.');
    throw new HttpError(503, 'Email sending is not set up on the server yet. Please try again later.');
  }
}

// message: { to, subject, text, html, preview } (preview: a short summary for
// the terminal, for example the code).
async function send(message) {
  assertReady();
  if (mode !== 'smtp') {
    outbox.push({ ...message, sentAt: new Date().toISOString() });
    if (outbox.length > 50) outbox.shift();
    if (mode === 'console') {
      console.log(`\n[email] SMTP is not set up, so this email is shown here instead of being sent.\n  To:      ${message.to}\n  Subject: ${message.subject}\n  ${message.preview || ''}\n`);
    }
    return;
  }
  try {
    await smtp().sendMail({ from: mail.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
  } catch (err) {
    console.error('Sending email failed:', err.message);
    throw new HttpError(502, 'We could not send the email right now. Please try again in a few minutes.');
  }
}

module.exports = { send, isReady, assertReady, outbox, mode };
