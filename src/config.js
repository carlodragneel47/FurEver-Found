// All configuration comes from environment variables: .env locally, and the
// Vercel project settings in production. Nothing else reads process.env.
const env = process.env;

// Only the base project URL is needed. The dashboard sometimes shows it with
// /rest/v1/ on the end, so that part is removed if it was copied too.
const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1$/, '');

module.exports = {
  port: Number(env.PORT || 3000),
  isProduction: Boolean(env.VERCEL) || env.NODE_ENV === 'production',
  // Vercel freezes the function once the response is sent, so background work
  // (notification emails) has to finish first there.
  serverless: Boolean(env.VERCEL),
  // Optional: the public address used in links in emails, e.g.
  // https://furever-found.onrender.com. Without it, the address of the request is used.
  siteUrl: (env.SITE_URL || '').trim().replace(/\/+$/, ''),

  supabase: {
    url: supabaseUrl,
    // SUPABASE_SERVICE_ROLE_KEY is accepted too (older projects, Vercel integration).
    secretKey: (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    bucket: env.SUPABASE_BUCKET || 'pet-photos',
  },

  // Outgoing email (verification and password reset codes), sent over SMTP.
  // Any provider works: Gmail with an App Password, Resend, Brevo ...
  // Without SMTP settings, emails are printed in the terminal during local
  // development; in production they are required.
  mail: {
    host: (env.SMTP_HOST || '').trim(),
    port: Number(env.SMTP_PORT || 587),
    user: (env.SMTP_USER || '').trim(),
    // Gmail shows App Passwords in groups of four; the spaces are not part of it.
    pass: (env.SMTP_PASS || '').replace(/\s+/g, ''),
    from: (env.MAIL_FROM || '').trim() || (env.SMTP_USER ? `FurEver Found <${env.SMTP_USER.trim()}>` : ''),
    // Brevo (brevo.com) API key. When set, emails are sent through Brevo's
    // HTTPS API instead of SMTP: for hosts that block SMTP, such as Render's
    // free plan. MAIL_FROM must then be a sender verified in Brevo.
    brevoKey: (env.BREVO_API_KEY || '').trim(),
    // Tests set MAIL_OUTBOX=1 to keep emails in memory instead of sending them.
    outboxOnly: env.MAIL_OUTBOX === '1',
  },

  // Email codes: 6 digits, valid for 15 minutes, 5 tries, one email a minute.
  codes: { minutes: 15, maxAttempts: 5, resendSeconds: 60 },

  // Chat: a message still unread this many seconds after it was sent is
  // emailed (once per conversation until it is read). 0 sends at once.
  messages: { emailDelaySeconds: /^\d+$/.test((env.MESSAGE_EMAIL_DELAY_SECONDS || '').trim()) ? Number(env.MESSAGE_EMAIL_DELAY_SECONDS) : 180 },

  session: { hours: 8 },
  uploads: { maxBytes: 4 * 1024 * 1024 },
  listings: {
    maxActive: 20,     // available listings one member may have at a time
    reportsToHide: 3,  // reports from different members that hide a listing
  },
};
