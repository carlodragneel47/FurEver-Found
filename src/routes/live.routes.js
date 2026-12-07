// GET /api/live → { v }: a number that changes whenever a pet or an adoption
// request changes anywhere on the site. Open pages ask for it every few seconds
// (public/js/core/live.js) and reload their data when it changes, so members see
// new pets, requests and decisions without refreshing the page.
//
// It is mounted before the session middleware: it reveals nothing about anyone,
// and skipping the log in lookup keeps each check to one small query.
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const { lastChange } = require('../services/activity-log');

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ v: await lastChange() });
}));

module.exports = router;
