// /api/applications: members apply for pets posted by other members (My
// Applications), and review the requests for their own pets (Adoption Requests).
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const { str, toBool, parseMobile } = require('../lib/validation');
const store = require('../db/store');
const rules = require('../services/rules-engine');
const listings = require('../services/listings');
const { logActivity } = require('../services/activity-log');
const { notify, declined } = require('../services/notifications');
const messages = require('../services/messages');
const { requireAuth } = require('../middleware/auth');

const router = Router();
router.use(requireAuth);
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- sent
router.post('/', asyncHandler(async (req, res) => {
  const pet = await store.get('pets', req.body.petId);
  if (!(await listings.canSee(pet, req.user.id))) throw new HttpError(404, 'Pet not found');
  if (pet.ownerId === req.user.id) throw new HttpError(400, 'You cannot apply to adopt your own pet');
  if (pet.status !== 'available') throw new HttpError(400, `${pet.name} is not available for adoption right now`);
  if (await messages.isBlockedBy(pet.ownerId, req.user.id)) throw new HttpError(403, `You cannot send an adoption request for ${pet.name}.`);
  const mine = await store.list('applications', { userId: req.user.id, petId: pet.id });
  if (mine.some((a) => a.status === 'pending')) throw new HttpError(409, 'You already have a pending application for this pet');
  const address = str(req.body.address);
  const reason = str(req.body.reason, 2000);
  if (!str(req.body.phone) || !address || !reason) throw new HttpError(400, 'Phone, address and reason are required');
  const phone = parseMobile(req.body.phone, { required: true });
  if (!toBool(req.body.agree)) throw new HttpError(400, 'Please confirm the responsible-ownership agreement');

  // The rule-based score is attached to the application for the owner's review.
  const me = req.profile;
  let matchScore = null;
  if (me.preferences) {
    const ev = rules.evaluatePet(rules.normalizePreferences(me.preferences), pet);
    matchScore = ev.eligible ? ev.score : 0;
  }
  const application = await store.insert('applications', {
    userId: me.id, petId: pet.id, phone, address, reason, homeVisitOk: toBool(req.body.homeVisitOk),
    matchScore, status: 'pending', ownerNote: null, createdAt: now(), updatedAt: now(),
  });
  if (!me.phone || !me.address) await store.update('users', me.id, { phone: me.phone || phone, address: me.address || address });
  await notify(req, [{
    userId: pet.ownerId,
    type: 'request_new',
    title: `New adoption request for ${pet.name}`,
    body: `${listings.shortName(me.name)} wants to adopt ${pet.name}${matchScore != null ? ` (${matchScore}% match)` : ''}. Review the request and get in touch when you are ready.`,
    link: '/account/requests',
  }]);
  await logActivity(req, 'application_submit', `${me.name} → ${pet.name} (#${pet.id}), score ${matchScore ?? 'n/a'}`);
  res.status(201).json({ application });
}));

router.get('/mine', asyncHandler(async (req, res) => {
  const apps = await store.list('applications', { userId: req.user.id });
  const pets = await store.list('pets', { id: [...new Set(apps.map((a) => a.petId))] });
  const owners = await store.list('users', { id: [...new Set(pets.map((p) => p.ownerId))] });
  res.json({
    applications: apps.sort((a, b) => b.id - a.id).map((a) => {
      const pet = pets.find((p) => p.id === a.petId);
      const owner = pet && owners.find((u) => u.id === pet.ownerId);
      return {
        ...a,
        pet: listings.forViewer(pet, req.user.id),
        ownerName: owner ? listings.shortName(owner.name) : null,
        // The owner's contact details are shared once they approve the adoption.
        ownerContact: a.status === 'approved' ? listings.contactCard(owner) : null,
      };
    }),
  });
}));

router.put('/:id/withdraw', asyncHandler(async (req, res) => {
  const a = await store.get('applications', req.params.id);
  if (!a || a.userId !== req.user.id) throw new HttpError(404, 'Application not found');
  if (a.status !== 'pending') throw new HttpError(400, 'Only pending applications can be withdrawn');
  const application = await store.update('applications', a.id, { status: 'withdrawn', updatedAt: now() });
  await messages.systemMessage(a.id, req.user.id, `${listings.shortName(req.profile.name)} withdrew this adoption request.`);
  await logActivity(req, 'application_withdraw', `Application #${a.id}`);
  res.json({ application });
}));

// ---------------------------------------------------------------- received
router.get('/received', asyncHandler(async (req, res) => {
  const pets = await store.list('pets', { ownerId: req.user.id });
  let apps = await store.list('applications', { petId: pets.map((p) => p.id) });
  if (req.query.status && req.query.status !== 'all') apps = apps.filter((a) => a.status === req.query.status);
  const applicants = await store.list('users', { id: [...new Set(apps.map((a) => a.userId))] });
  res.json({
    applications: apps.sort((a, b) => b.id - a.id).map((a) => {
      const u = applicants.find((x) => x.id === a.userId);
      return {
        ...a,
        pet: listings.forViewer(pets.find((p) => p.id === a.petId), req.user.id),
        // The phone and address are in the application itself; the email is
        // shared once the owner approves the adoption.
        applicant: u ? { name: u.name, avatar: u.avatar || null, preferences: u.preferences, memberSince: u.createdAt, ...(a.status === 'approved' ? { email: u.email } : {}) } : null,
      };
    }),
  });
}));

router.put('/:id/decision', asyncHandler(async (req, res) => {
  const a = await store.get('applications', req.params.id);
  const pet = a && (await store.get('pets', a.petId));
  if (!a || !pet || pet.ownerId !== req.user.id) throw new HttpError(404, 'Application not found');
  const { status } = req.body;
  if (!['approved', 'rejected', 'pending'].includes(status)) throw new HttpError(400, 'Invalid status');
  if (a.status === 'withdrawn') throw new HttpError(400, 'The applicant withdrew this application');
  if (a.status === status) throw new HttpError(400, `This application is already ${status}`);
  if (status === 'approved' && pet.status !== 'available') throw new HttpError(400, `${pet.name} is no longer available`);

  const note = str(req.body.note) || null;
  // Moving a request back to waiting brings its conversation back for both.
  const restore = status === 'pending' ? { applicantDeletedAt: null, ownerDeletedAt: null } : {};
  const application = await store.update('applications', a.id, { status, ownerNote: note, updatedAt: now(), ...restore });
  const ownerName = listings.shortName(req.profile.name);
  const noteText = note ? ` Their note: "${note}"` : '';
  const toNotify = [];
  if (status === 'approved') {
    // Approving marks the pet adopted and closes the competing applications.
    await store.update('pets', pet.id, { status: 'adopted', adoptedAt: now(), updatedAt: now() });
    const others = (await store.list('applications', { petId: pet.id, status: 'pending' })).filter((o) => o.id !== a.id);
    for (const o of others) {
      await store.update('applications', o.id, { status: 'rejected', ownerNote: `${pet.name} has been adopted by another applicant.`, updatedAt: now() });
      await messages.systemMessage(o.id, req.user.id, `${pet.name} has been adopted by another applicant, so this request was closed.`);
      toNotify.push(declined(o.userId, pet, `${pet.name} has been adopted by another applicant. Thank you for offering a home; there are more pets waiting for one.`));
    }
    toNotify.unshift({
      userId: a.userId,
      type: 'application_approved',
      title: `Your adoption request for ${pet.name} was approved!`,
      body: `${ownerName} chose you as ${pet.name}'s new family. Their contact details are now in My Applications, so you can arrange the handover.${noteText}`,
      link: '/account/applications',
    });
  } else if (status === 'rejected') {
    toNotify.push(declined(a.userId, pet, `${ownerName} did not approve your request for ${pet.name} this time.${noteText}`));
  } else if (a.status === 'approved' && pet.status === 'adopted') {
    // Undoing an approval puts the pet back on the adoption list; otherwise it
    // would stay "adopted" with no approved adopter.
    await store.update('pets', pet.id, { status: 'available', adoptedAt: null, updatedAt: now() });
  }
  const done = { approved: 'approved this adoption request', rejected: 'declined this adoption request', pending: 'moved this request back to waiting' }[status];
  await messages.systemMessage(a.id, req.user.id, `${ownerName} ${done}.${note ? ` Note: "${note}"` : ''}`);
  await notify(req, toNotify);
  const action = { approved: 'approve', rejected: 'reject', pending: 'reopen' }[status];
  await logActivity(req, 'application_' + action, `Application #${a.id} for ${pet.name}`);
  res.json({ application });
}));

module.exports = router;
