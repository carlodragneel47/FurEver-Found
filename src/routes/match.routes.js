// /api/match: the rule-based matching questionnaire (Find a Match).
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const store = require('../db/store');
const rules = require('../services/rules-engine');
const listings = require('../services/listings');
const { logActivity } = require('../services/activity-log');

const router = Router();

router.post('/', asyncHandler(async (req, res) => {
  const prefs = rules.normalizePreferences(req.body || {});
  const me = req.user?.id;
  // Members' answers are saved, so pet profiles can show their match score.
  if (me) await store.update('users', me, { preferences: prefs });
  // A member's own listings are never recommended to them.
  const pets = (await store.list('pets', { status: 'available', hiddenAt: null })).filter((p) => p.ownerId !== me);
  const out = rules.recommend(prefs, pets.map((p) => listings.forViewer(p, me)));
  // ?silent=1 is used by the dashboard preview so it does not inflate usage logs.
  if (!req.query.silent) {
    await logActivity(req, 'match_run', `${out.results.length} matches, ${out.excludedCount} excluded, top score ${out.results[0]?.score ?? '-'}`);
  }
  res.json({ preferences: prefs, ...out });
}));

module.exports = router;
