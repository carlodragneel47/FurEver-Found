// System log records (Chapter 3: objective usage data). Log ins, searches,
// matching runs, applications and admin actions are written to the logs table.
const store = require('../db/store');

// Always await this before sending the response: on Vercel the function can be
// frozen as soon as the response is sent, and an unfinished write would be lost.
// It never throws, so a logging problem cannot break the request itself.
async function logActivity(req, action, details = '') {
  try {
    await store.insert('logs', { userId: req.user?.id ?? null, action, details: String(details).slice(0, 500), createdAt: new Date().toISOString() });
  } catch (err) {
    console.error('Activity log failed:', err.message);
  }
}

// The logged actions that change what other members see: pets posted, edited,
// adopted, hidden or removed, adoption requests sent or decided, and reports
// and admin decisions (the admin pages refresh too). Views, searches and log
// ins are left out, so they never trigger a refresh.
const DATA_CHANGES = [
  'pet_create', 'pet_update', 'pet_delete', 'pet_hidden', 'pet_report', 'member_report',
  'application_submit', 'application_withdraw', 'application_approve', 'application_reject', 'application_reopen',
  'register', 'account_delete',
  'member_ban', 'member_unban', 'report_dismiss', 'listing_restore', 'listing_hide', 'listing_remove',
];

// A number that grows every time one of DATA_CHANGES happens (the id of the
// newest such log record). Open pages poll it to refresh in real time.
const lastChange = () => store.lastId('logs', { action: DATA_CHANGES });

module.exports = { logActivity, lastChange };
