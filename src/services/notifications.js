// Notifications for members: shown under the bell in the dashboard, and sent
// by email too.
//
//   request_new            to the owner: someone wants to adopt one of their pets
//   application_approved   to the applicant: the owner approved their request
//   application_rejected   to the applicant: declined, or the pet found another home
//   listing_moderated      to the owner: an admin hid or deleted one of their listings, and why
//   message_new            new chat message (one per conversation until it is read;
//                          see services/messages.js)
//
// notify() never throws: a notification problem must not undo the adoption
// request, decision or message that caused it.
const config = require('../config');
const store = require('../db/store');
const mailer = require('./mailer');
const templates = require('./email-templates');

function linkLabel(link) {
  if (link.startsWith('/account/messages')) return 'Open the conversation';
  return { '/account/requests': 'Review the request', '/account/applications': 'Open My Applications', '/account/listings': 'Open My Listings' }[link] || 'Open FurEver Found';
}

// The address of the site, for the links in emails.
const siteUrl = (req) => config.siteUrl || `${req.protocol}://${req.get('host')}`;

// Emails one notification ({ userId, title, body, link }), unless the member
// turned notification emails off on their Profile page. Never throws.
async function emailOne(req, n) {
  try {
    if (!mailer.isReady()) return;
    const user = await store.get('users', n.userId);
    if (!user?.email || user.emailNotifications === false) return;
    await mailer.send({
      to: user.email,
      ...templates.notification({ name: user.name, title: n.title, body: n.body, url: siteUrl(req) + n.link, linkLabel: linkLabel(n.link) }),
    });
  } catch (err) {
    console.error('Notification email failed:', err.message);
  }
}

// Runs a slow side task (sending email) without making the member wait. A
// serverless function can be frozen as soon as the response is sent, so there
// the task finishes first; tests wait too, so they can read the outbox.
async function inBackground(task) {
  const p = task();
  if (config.serverless || mailer.mode === 'outbox') await p;
}

// items: [{ userId, type, title, body, link }]. email: false keeps them to the bell.
async function notify(req, items, { email = true } = {}) {
  for (const item of items) {
    try {
      await store.insert('notifications', { ...item, readAt: null, createdAt: new Date().toISOString() });
    } catch (err) {
      console.error('Saving a notification failed:', err.message);
    }
  }
  if (email && items.length) await inBackground(() => Promise.all(items.map((n) => emailOne(req, n))));
}

// The notification an applicant gets when their request is closed without
// being approved (declined, or the pet found another home).
const declined = (userId, pet, body) => ({
  userId, type: 'application_rejected', title: `Update on your adoption request for ${pet.name}`, body, link: '/account/applications',
});

module.exports = { notify, declined, emailOne, inBackground, siteUrl };
