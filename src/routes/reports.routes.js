// /api/reports: a member reports another member for bad behaviour (rude or
// abusive messages, scams, spam, posts that have nothing to do with pet
// adoption, fake accounts). Admins review the reports on the admin Reports page.
//
// POST /api/reports/member { applicationId | petId, reason, details }
//   applicationId: report the other person in that conversation (Messages);
//   petId: report the member who posted that pet (the pet's profile).
// The reported member is worked out on the server, so the page never needs
// (or learns) their account id.
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const { ENUMS, str } = require('../lib/validation');
const store = require('../db/store');
const listings = require('../services/listings');
const messages = require('../services/messages');
const { logActivity } = require('../services/activity-log');
const { requireAuth } = require('../middleware/auth');

const router = Router();
router.use(requireAuth);

router.post('/member', asyncHandler(async (req, res) => {
  const me = req.user.id;
  let targetId = null;
  let applicationId = null;
  let petId = null;
  if (req.body.applicationId != null) {
    const convo = await messages.open(req.body.applicationId, me);
    if (!convo) throw new HttpError(404, 'This conversation does not exist or is not yours.');
    targetId = convo.otherId;
    applicationId = convo.app.id;
    petId = convo.pet.id;
  } else if (req.body.petId != null) {
    const pet = await store.get('pets', req.body.petId);
    if (!(await listings.canSee(pet, me))) throw new HttpError(404, 'Pet not found');
    targetId = pet.ownerId;
    petId = pet.id;
  } else {
    throw new HttpError(400, 'Choose the conversation or listing you are reporting from');
  }
  if (targetId === me) throw new HttpError(400, 'You cannot report yourself');
  const target = await store.get('users', targetId);
  if (!target) throw new HttpError(404, 'This member no longer exists');

  const reason = req.body.reason;
  if (!ENUMS.memberReportReason.includes(reason)) throw new HttpError(400, 'Please choose a reason for the report');
  if (await store.count('userReports', { targetId, reporterId: me, resolvedAt: null })) {
    throw new HttpError(409, 'You already reported this member. The FurEver Found team will review it.');
  }
  try {
    await store.insert('userReports', {
      targetId, reporterId: me, applicationId, petId, reason,
      details: str(req.body.details, 500) || null, createdAt: new Date().toISOString(),
    });
  } catch (err) {
    // Two quick clicks: the database allows one open report per member.
    if (/duplicate key/i.test(err.message)) throw new HttpError(409, 'You already reported this member. The FurEver Found team will review it.');
    throw err;
  }
  await logActivity(req, 'member_report', `${listings.shortName(target.name)}: ${reason}${applicationId ? ` (application #${applicationId})` : ` (pet #${petId})`}`);
  res.status(201).json({ ok: true });
}));

module.exports = router;
