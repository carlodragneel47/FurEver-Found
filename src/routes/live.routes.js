// GET /api/live → { v, m }
//   v: a number that changes whenever a pet or an adoption request changes
//      anywhere on the site;
//   m: the id of the newest chat message anywhere on the site.
// Open pages ask for it every few seconds (public/js/core/live.js) and reload
// their data when it changes, so members see new pets, requests, decisions and
// messages without refreshing the page. A new message only refreshes the
// parts that show messages, not every list on the page.
//
// It is mounted before the session middleware: it reveals nothing about anyone,
// and skipping the log in lookup keeps each check to two small queries.
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const store = require('../db/store');
const { lastChange } = require('../services/activity-log');

const router = Router();

// 0 until database/schema.sql has created the messages table.
const lastMessage = () => store.lastId('messages').catch(() => 0);

router.get('/', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [v, m] = await Promise.all([lastChange(), lastMessage()]);
  res.json({ v, m });
}));

module.exports = router;
