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

module.exports = { logActivity };
