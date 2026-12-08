// Notifications for members: shown under the bell in the dashboard, and sent
// by email too.
//
//   request_new            to the owner: someone wants to adopt one of their pets
//   application_approved   to the applicant: the owner approved their request
//   application_rejected   to the applicant: declined, or the pet found another home
//
// notify() never throws: a notification problem must not undo the adoption
// request or decision that caused it.
const config = require('../config');
const store = require('../db/store');
const mailer = require('./mailer');
const templates = require('./email-templates');

const LINK_LABELS = {
  '/account/requests': 'Review the request',
  '/account/applications': 'Open My Applications',
};

// The address of the site, for the links in emails.
const siteUrl = (req) => config.siteUrl || `${req.protocol}://${req.get('host')}`;

async function emailOne(req, n) {
  const user = await store.get('users', n.userId);
  // Members can turn these emails off on their Profile page; the bell still shows them.
  if (!user?.email || user.emailNotifications === false) return;
  await mailer.send({
    to: user.email,
    ...templates.notification({ name: user.name, title: n.title, body: n.body, url: siteUrl(req) + n.link, linkLabel: LINK_LABELS[n.link] || 'Open FurEver Found' }),
  });
}

// items: [{ userId, type, title, body, link }]
async function notify(req, items) {
  for (const item of items) {
    try {
      await store.insert('notifications', { ...item, readAt: null, createdAt: new Date().toISOString() });
    } catch (err) {
      console.error('Saving a notification failed:', err.message);
    }
  }
  if (!items.length || !mailer.isReady()) return;
  const emails = Promise.all(items.map((n) => emailOne(req, n).catch((err) => console.error('Notification email failed:', err.message))));
  // A serverless function can be frozen as soon as the response is sent, so
  // there the emails go out first. A normal server answers straight away and
  // sends them in the background, so approving does not wait on the mail server.
  if (config.serverless || mailer.mode === 'outbox') await emails;
}

// The notification an applicant gets when their request is closed without
// being approved (declined, or the pet found another home).
const declined = (userId, pet, body) => ({
  userId, type: 'application_rejected', title: `Update on your adoption request for ${pet.name}`, body, link: '/account/applications',
});

module.exports = { notify, declined };
