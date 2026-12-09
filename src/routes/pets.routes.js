// /api/pets: browsing pets (public), posting and managing your own listings
// (My Listings), and reporting a listing.
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const { ENUMS, str, toBool, parsePetInput } = require('../lib/validation');
const config = require('../config');
const store = require('../db/store');
const rules = require('../services/rules-engine');
const listings = require('../services/listings');
const { withUploadedPhoto, removePhoto } = require('../services/photos');
const { logActivity } = require('../services/activity-log');
const { notify, declined } = require('../services/notifications');
const messages = require('../services/messages');
const { requireAuth } = require('../middleware/auth');
const { uploadPetPhoto } = require('../middleware/upload');

const router = Router();
const now = () => new Date().toISOString();
const ref = (pet) => `${pet.name} (#${pet.id})`;

// A listing the visitor may see (hidden listings, and those of banned
// members, only exist for their owner).
async function findPet(req) {
  const pet = await store.get('pets', req.params.id);
  if (!(await listings.canSee(pet, req.user?.id))) throw new HttpError(404, 'Pet not found');
  return pet;
}

// A listing the logged-in member posted.
async function findOwnPet(req) {
  const pet = await findPet(req);
  if (pet.ownerId !== req.user.id) throw new HttpError(403, 'Only the member who posted this pet can change it');
  return pet;
}

// Search filters from the Browse Pets page.
function applyFilters(pets, { q, species, size, age, sex, kids }) {
  let out = pets;
  if (species && species !== 'any') out = out.filter((p) => p.species === species);
  if (size && size !== 'any') out = out.filter((p) => p.size === size);
  if (sex && sex !== 'any') out = out.filter((p) => p.sex === sex);
  if (age && age !== 'any') out = out.filter((p) => rules.ageGroup(p) === age);
  if (kids === 'yes') out = out.filter((p) => p.goodWithKids === 'yes');
  if (q) {
    const needle = String(q).toLowerCase();
    out = out.filter((p) => [p.name, p.breed, p.color, p.location, ...(p.temperament || [])]
      .some((f) => f && String(f).toLowerCase().includes(needle)));
  }
  return out;
}

router.get('/', asyncHandler(async (req, res) => {
  const me = req.user?.id;

  // ?mine=1: the member's own listings, with the requests waiting for them.
  if (req.query.mine) {
    if (!me) throw new HttpError(401, 'Please log in first');
    const pets = await store.list('pets', { ownerId: me });
    const apps = await store.list('applications', { petId: pets.map((p) => p.id), status: ['pending', 'approved'] });
    res.json({
      pets: pets.sort((a, b) => b.id - a.id).map((p) => ({
        ...listings.forViewer(p, me),
        healthChecklist: rules.healthChecklist(p),
        pendingRequests: apps.filter((a) => a.petId === p.id && a.status === 'pending').length,
        // Adopted through an approved request: undone in Adoption Requests, not relisted.
        approvedAdopter: apps.some((a) => a.petId === p.id && a.status === 'approved'),
      })),
    });
    return;
  }

  const status = req.query.status === 'adopted' ? 'adopted' : 'available';
  const filters = { q: req.query.q, species: req.query.species, size: req.query.size, age: req.query.age, sex: req.query.sex, kids: req.query.kids };
  const pets = applyFilters(await listings.publicPets(status), filters);
  const used = Object.entries(filters).filter(([, v]) => v && v !== 'any');
  // ?silent=1: a live refresh of an open page, not a new search.
  if (used.length && !req.query.silent) await logActivity(req, 'pet_search', used.map(([k, v]) => `${k}=${v}`).join(', '));
  res.json({ pets: pets.sort((a, b) => b.id - a.id).map((p) => listings.forViewer(p, me)) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const pet = await findPet(req);
  const me = req.user?.id;
  const isMine = pet.ownerId === me;
  // ?silent=1: a live refresh of a page already open, so not a new view.
  if (!isMine && !req.query.silent) {
    await store.update('pets', pet.id, { views: (pet.views || 0) + 1 });
    await logActivity(req, 'pet_view', ref(pet));
  }
  const out = {
    pet: listings.forViewer(pet, me),
    owner: await listings.ownerSummary(pet.ownerId),
    healthChecklist: rules.healthChecklist(pet),
    ageGroup: rules.ageGroup(pet),
  };
  if (isMine) {
    out.pendingRequests = (await store.list('applications', { petId: pet.id, status: 'pending' })).length;
    out.approvedAdopter = pet.status === 'adopted' && (await hasApprovedAdopter(pet.id));
  } else if (me) {
    const prefs = req.profile.preferences;
    if (prefs) out.match = rules.evaluatePet(rules.normalizePreferences(prefs), { ...pet, status: 'available' });
    const [apps, reports, ownerReports] = await Promise.all([
      store.list('applications', { userId: me, petId: pet.id }),
      store.list('reports', { petId: pet.id, reporterId: me }),
      store.count('userReports', { targetId: pet.ownerId, reporterId: me, resolvedAt: null }),
    ]);
    out.reportedOwner = ownerReports > 0;
    out.myApplication = apps.sort((a, b) => b.id - a.id)[0] || null;
    // Once approved, the adopter can contact the owner directly.
    if (out.myApplication?.status === 'approved') out.ownerContact = listings.contactCard(await store.get('users', pet.ownerId));
    out.reported = reports.length > 0;
  }
  res.json(out);
}));

router.post('/', requireAuth, uploadPetPhoto, asyncHandler(async (req, res) => {
  const data = parsePetInput(req.body);
  if (!toBool(req.body.agree)) throw new HttpError(400, 'Please confirm that the pet is free to adopt and the details are true');
  const active = await store.count('pets', { ownerId: req.user.id, status: 'available' });
  if (active >= config.listings.maxActive) {
    throw new HttpError(400, `You can have up to ${config.listings.maxActive} pets listed at a time. Mark a pet as adopted or remove a listing first.`);
  }
  const pet = await withUploadedPhoto(req.file, (photo) => store.insert('pets', {
    ...data, ownerId: req.user.id, status: 'available', photo, views: 0, createdAt: now(), updatedAt: now(),
  }));
  await logActivity(req, 'pet_create', ref(pet));
  res.status(201).json({ pet: listings.forViewer(pet, req.user.id) });
}));

router.put('/:id', requireAuth, uploadPetPhoto, asyncHandler(async (req, res) => {
  const existing = await findOwnPet(req);

  // An adopted pet's listing is the record of the adoption, so it is locked.
  // The one change allowed is listing it again when it was marked adopted
  // outside the site by mistake; an adoption approved here is undone in
  // Adoption Requests instead (assertNoApprovedAdopter).
  if (existing.status === 'adopted') {
    if (req.body.status !== 'available') {
      throw new HttpError(400, `${existing.name} has been adopted, so this listing can no longer be edited.`);
    }
    await assertNoApprovedAdopter(existing);
    const pet = await store.update('pets', existing.id, { status: 'available', adoptedAt: null, updatedAt: now() });
    await logActivity(req, 'pet_update', `${ref(pet)}: status adopted → available`);
    return res.json({ pet: listings.forViewer(pet, req.user.id) });
  }

  const data = parsePetInput(req.body, existing);
  let status = existing.status;
  if (req.body.status !== undefined && req.body.status !== existing.status) {
    if (!ENUMS.status.includes(req.body.status)) throw new HttpError(400, 'Invalid value for status');
    status = req.body.status;
  }

  const replacePhoto = Boolean(req.file) || toBool(req.body.removePhoto);
  const pet = await withUploadedPhoto(req.file, (photo) => store.update('pets', existing.id, {
    ...data, status, ...(replacePhoto ? { photo } : {}), ...(status !== existing.status ? { adoptedAt: status === 'adopted' ? now() : null } : {}), updatedAt: now(),
  }));
  // Only delete the old photo once the new record is safely saved.
  if (replacePhoto && existing.photo) await removePhoto(existing.photo);

  // Rehomed outside the site: close the requests that are still waiting.
  if (status === 'adopted' && existing.status !== 'adopted') {
    const closed = [];
    for (const a of await store.list('applications', { petId: pet.id, status: 'pending' })) {
      await store.update('applications', a.id, { status: 'rejected', ownerNote: `${pet.name} has already found a home.`, updatedAt: now() });
      await messages.systemMessage(a.id, req.user.id, `${pet.name} has already found a home, so this request was closed.`);
      closed.push(declined(a.userId, pet, `${pet.name} has already found a home, so your request was closed. Thank you for offering a home; there are more pets waiting for one.`));
    }
    await notify(req, closed);
  }
  const changes = existing.status !== pet.status ? `status ${existing.status} → ${pet.status}` : 'details updated';
  await logActivity(req, 'pet_update', `${ref(pet)}: ${changes}`);
  res.json({ pet: listings.forViewer(pet, req.user.id) });
}));

async function hasApprovedAdopter(petId) {
  return (await store.count('applications', { petId, status: 'approved' })) > 0;
}

async function assertNoApprovedAdopter(pet) {
  if (await hasApprovedAdopter(pet.id)) {
    throw new HttpError(400, `You approved an adopter for ${pet.name}. Undo that approval in Adoption Requests to list ${pet.name} again.`);
  }
}

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const pet = await findOwnPet(req);
  await store.remove('pets', pet.id);
  await removePhoto(pet.photo);
  await logActivity(req, 'pet_delete', ref(pet));
  res.json({ ok: true });
}));

// Reporting a listing. Enough reports from different members hide it until
// an admin reviews it on the admin Reports page.
router.post('/:id/report', requireAuth, asyncHandler(async (req, res) => {
  const pet = await findPet(req);
  if (pet.ownerId === req.user.id) throw new HttpError(400, 'You cannot report your own listing');
  const reason = req.body.reason;
  if (!ENUMS.reportReason.includes(reason)) throw new HttpError(400, 'Please choose a reason for the report');
  if ((await store.list('reports', { petId: pet.id, reporterId: req.user.id })).length) {
    throw new HttpError(409, 'You have already reported this listing');
  }
  await store.insert('reports', { petId: pet.id, reporterId: req.user.id, reason, details: str(req.body.details, 500) || null, createdAt: now() });
  await logActivity(req, 'pet_report', `${ref(pet)}: ${reason}`);

  // Reports an admin already reviewed (and restored the listing after) do not count again.
  const reports = await store.count('reports', { petId: pet.id, resolvedAt: null });
  let hidden = Boolean(pet.hiddenAt);
  if (!hidden && reports >= config.listings.reportsToHide) {
    await store.update('pets', pet.id, { hiddenAt: now() });
    await logActivity(req, 'pet_hidden', `${ref(pet)} hidden after ${reports} reports`);
    hidden = true;
  }
  res.status(201).json({ ok: true, hidden });
}));

module.exports = router;
