// The emails the site sends, each as { subject, text, html }.
// HTML email has to work in Gmail, Outlook and phone mail apps, so the layout
// uses tables and inline styles only (no stylesheets, web fonts or images).
// Colours follow the site palette: cream, butter, sunflower, olive.
const config = require('../config');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const spaced = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;

// The centre of the email: a code to type in, or a button to open the site.
const codeBox = (code) => `<div style="display:inline-block;padding:16px 28px;background:#feed9f;border:1px solid #d0a823;border-radius:14px;font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:bold;letter-spacing:8px;color:#36332b;">${spaced(code)}</div>`;
const buttonBox = ({ href, label }, font) => `<a href="${esc(href)}" style="display:inline-block;padding:14px 26px;background:#f7d327;border-radius:14px;font-family:${font};font-size:15px;font-weight:bold;color:#36332b;text-decoration:none;">${esc(label)}</a>`;

function layout({ preheader, heading, intro, code, button, after }) {
  const font = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f2e7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f4f2e7;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2e7;padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fbfbf5;border:1px solid #e7e2cd;border-radius:20px;overflow:hidden;">
      <tr><td style="background:#504c41;padding:22px 32px;">
        <span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:bold;color:#f7d327;">FurEver Found</span>
        <span style="font-family:${font};font-size:12px;color:#e8e3cc;padding-left:8px;">Pet Adoption Community</span>
      </td></tr>
      <tr><td style="padding:32px 32px 8px;font-family:${font};color:#504c41;">
        <h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:#36332b;">${esc(heading)}</h1>
        <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">${intro}</p>
      </td></tr>
      <tr><td align="center" style="padding:0 32px;">
        ${code ? codeBox(code) : buttonBox(button, font)}
      </td></tr>
      <tr><td style="padding:24px 32px 32px;font-family:${font};color:#6f6a5b;font-size:13px;line-height:1.6;">
        ${after}
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font-family:${font};font-size:12px;color:#a39d88;">FurEver Found, a community pet adoption platform for Santa Maria, Bulacan.</p>
  </td></tr>
</table>
</body></html>`;
}

const expiry = () => `This code expires in ${config.codes.minutes} minutes and can be used once.`;

function verifyEmail({ name, code }) {
  return {
    subject: 'Confirm your email for FurEver Found',
    preview: `Code: ${code}`,
    text: [
      `Hi ${firstName(name)},`,
      '',
      'Welcome to FurEver Found! Enter this code to confirm your email address and finish creating your account:',
      '',
      `    ${spaced(code)}`,
      '',
      expiry(),
      'If you did not sign up for FurEver Found, you can ignore this email; no account will be activated.',
    ].join('\n'),
    html: layout({
      preheader: `Your FurEver Found confirmation code is ${code}`,
      heading: 'Confirm your email',
      intro: `Hi ${esc(firstName(name))}, welcome to FurEver Found! Enter this code to confirm your email address and finish creating your account.`,
      code,
      after: `${expiry()}<br>If you did not sign up for FurEver Found, you can ignore this email; no account will be activated.`,
    }),
  };
}

function resetPassword({ name, code }) {
  return {
    subject: 'Reset your FurEver Found password',
    preview: `Code: ${code}`,
    text: [
      `Hi ${firstName(name)},`,
      '',
      'We received a request to reset the password of your FurEver Found account. Enter this code to choose a new password:',
      '',
      `    ${spaced(code)}`,
      '',
      expiry(),
      'If you did not ask to reset your password, ignore this email. Your password stays the same.',
    ].join('\n'),
    html: layout({
      preheader: `Your FurEver Found password reset code is ${code}`,
      heading: 'Reset your password',
      intro: `Hi ${esc(firstName(name))}, we received a request to reset the password of your FurEver Found account. Enter this code to choose a new password.`,
      code,
      after: `${expiry()}<br>If you did not ask to reset your password, ignore this email. Your password stays the same.`,
    }),
  };
}

// A notification (new adoption request, decision on a request) as an email,
// with a button to the dashboard page where the member can act on it.
function notification({ name, title, body, url, linkLabel }) {
  const footer = 'You are getting this email because you have a FurEver Found account. You can also see your notifications under the bell in your dashboard.';
  return {
    subject: title,
    preview: body,
    text: [`Hi ${firstName(name)},`, '', title, '', body, '', `${linkLabel}: ${url}`, '', footer].join('\n'),
    html: layout({
      preheader: body,
      heading: title,
      intro: `Hi ${esc(firstName(name))}, ${esc(body)}`,
      button: { href: url, label: linkLabel },
      after: footer,
    }),
  };
}

module.exports = { verifyEmail, resetPassword, notification };
