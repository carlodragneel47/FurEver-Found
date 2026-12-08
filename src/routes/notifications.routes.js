// /api/notifications: the member's notifications, shown under the bell in the
// dashboard (new adoption requests, decisions on their requests).
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const store = require('../db/store');
const { requireAuth } = require('../middleware/auth');

const router = Router();
router.use(requireAuth);

const SHOWN = 20; // the newest ones; older ones stay in the database

// GET /api/notifications → { notifications, unread }
router.get('/', asyncHandler(async (req, res) => {
  const [notifications, unread] = await Promise.all([
    store.recent('notifications', { userId: req.user.id }, SHOWN),
    store.count('notifications', { userId: req.user.id, readAt: null }),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ notifications: notifications.map(({ userId, ...n }) => n), unread });
}));

// PUT /api/notifications/read { ids?: [1, 2] } → marks those, or all, as read.
router.put('/read', asyncHandler(async (req, res) => {
  const where = { userId: req.user.id, readAt: null };
  if (Array.isArray(req.body.ids)) where.id = req.body.ids.map(Number).filter(Number.isInteger).slice(0, 100);
  const marked = await store.updateWhere('notifications', where, { readAt: new Date().toISOString() });
  res.json({ marked });
}));

module.exports = router;
