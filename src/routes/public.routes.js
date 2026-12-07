// /api/stats and /api/rules: public figures for the home page and the rule
// list for the How It Works page.
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const store = require('../db/store');
const rules = require('../services/rules-engine');

const router = Router();

router.get('/stats', asyncHandler(async (req, res) => {
  const [available, adopted, members] = await Promise.all([
    store.count('pets', { status: 'available', hiddenAt: null }),
    store.count('pets', { status: 'adopted' }),
    store.count('users'),
  ]);
  res.json({ available, adopted, members });
}));

router.get('/rules', (req, res) => res.json(rules.describeRules()));

module.exports = router;
