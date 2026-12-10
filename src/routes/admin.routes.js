// /api/admin: the admin dashboard. Only admin accounts may call it (others
// get a 404). Admin accounts are made with `npm run create-admin`.
//
//   GET    /counts                     members and listings with reports waiting
//   GET    /overview?from&to           site figures, and the pets posted and adopted in a date range
//   GET    /reports/members?status      reported members, grouped by member (status: open | resolved)
//   GET    /reports/listings?status     reported listings, grouped by listing
//   POST   /reports/members/:id/dismiss the reports about a member were not a problem
//   POST   /listings/:id/restore        show a reported or hidden listing again
//   POST   /listings/:id/hide           hide a listing from everyone but its owner
//   GET    /listings/:id                one post in full, to review it
//   POST   /listings/:id/remove { reason }  delete a post for good; its owner is told the reason
//   GET    /members?q&status            every member (status: all | reported | banned)
//   PUT    /members/:id/ban { reason }  ban a member
//   PUT    /members/:id/unban           lift the ban
//   GET    /conversations/:id           a reported chat, to review what was said
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const { str } = require('../lib/validation');
const store = require('../db/store');
const moderation = require('../services/moderation');
const { logActivity } = require('../services/activity-log');
const { requireAdmin } = require('../middleware/auth');

const router = Router();
router.use(requireAdmin);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const now = () => new Date().toISOString();
const byId = (rows) => new Map(rows.map((r) => [r.id, r]));
const usersById = async (ids) => byId(await store.list('users', { id: [...new Set(ids.filter(Boolean))] }));
const openOrResolved = (status) => (status === 'resolved' ? { notNull: true } : null);

const person = (u) => (u ? {
  id: u.id, name: u.name, email: u.email, avatar: u.avatar || null, phone: u.phone || null,
  memberSince: u.createdAt, bannedAt: u.bannedAt || null, banReason: u.banReason || null,
} : null);

// The listing as the admin sees it: every detail, including hidden ones.
const petCard = (p) => (p ? {
  id: p.id, name: p.name, species: p.species, breed: p.breed, sex: p.sex, ageMonths: p.ageMonths, size: p.size,
  location: p.location, description: p.description, photo: p.photo, status: p.status,
  hiddenAt: p.hiddenAt || null, createdAt: p.createdAt, adoptedAt: p.adoptedAt || null,
} : null);

// Everything the post says, for reviewing it (View post).
const fullPet = (p) => ({
  ...petCard(p),
  color: p.color, energy: p.energy, temperament: p.temperament || [], training: p.training,
  goodWithKids: p.goodWithKids, goodWithDogs: p.goodWithDogs, goodWithCats: p.goodWithCats,
  healthStatus: p.healthStatus, vaccinated: p.vaccinated, dewormed: p.dewormed, neutered: p.neutered,
  specialNeeds: p.specialNeeds, specialNeedsNotes: p.specialNeedsNotes, views: p.views || 0,
});

// An ISO time from the query, or the fallback when it is missing or invalid.
function parseTime(value, fallback) {
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : fallback;
}

// How many members and listings have reports waiting (the count next to
// Reports in the admin top bar).
async function openReportCounts() {
  const [memberReports, listingReports] = await Promise.all([
    store.list('userReports', { resolvedAt: null }),
    store.list('reports', { resolvedAt: null }),
  ]);
  return {
    reportedMembers: new Set(memberReports.map((r) => r.targetId)).size,
    reportedListings: new Set(listingReports.map((r) => r.petId)).size,
  };
}

router.get('/counts', asyncHandler(async (req, res) => res.json(await openReportCounts())));

// ------------------------------------------------------------------ dashboard
router.get('/overview', asyncHandler(async (req, res) => {
  const to = parseTime(req.query.to, now());
  let from = parseTime(req.query.from, null);
  if (!from) {
    // All time: from the first pet ever posted.
    const [first] = await store.list('pets', {}).then((all) => all.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)));
    from = first ? first.createdAt : new Date(Date.parse(to) - 30 * 864e5).toISOString();
  }
  if (Date.parse(from) >= Date.parse(to)) throw new HttpError(400, 'The start date must be before the end date');

  const [posted, adopted, members, banned, available, adoptedTotal, hidden, reportCounts] = await Promise.all([
    store.list('pets', { createdAt: { gte: from, lt: to } }),
    store.list('pets', { status: 'adopted', adoptedAt: { gte: from, lt: to } }),
    store.count('users', { role: 'member' }),
    store.count('users', { role: 'member', bannedAt: { notNull: true } }),
    store.count('pets', { status: 'available', hiddenAt: null }),
    store.count('pets', { status: 'adopted' }),
    store.count('pets', { hiddenAt: { notNull: true } }),
    openReportCounts(),
  ]);

  // Who adopted each pet: the applicant whose request was approved.
  const approved = await store.list('applications', { petId: adopted.map((p) => p.id), status: 'approved' });
  const people = await usersById([...posted, ...adopted].map((p) => p.ownerId).concat(approved.map((a) => a.userId)));
  const row = (p) => {
    const owner = people.get(p.ownerId);
    const adopter = people.get(approved.find((a) => a.petId === p.id)?.userId);
    return {
      id: p.id, name: p.name, species: p.species, breed: p.breed, photo: p.photo, status: p.status,
      hidden: Boolean(p.hiddenAt), createdAt: p.createdAt, adoptedAt: p.adoptedAt || null,
      owner: owner ? { name: owner.name, banned: Boolean(owner.bannedAt) } : null,
      adopter: adopter ? adopter.name : null,
    };
  };
  const newestFirst = (key) => (a, b) => Date.parse(b[key]) - Date.parse(a[key]);
  res.json({
    range: { from, to },
    totals: { members, banned, available, adopted: adoptedTotal, hidden, ...reportCounts },
    posted: posted.sort(newestFirst('createdAt')).map(row),
    adopted: adopted.sort(newestFirst('adoptedAt')).map(row),
  });
}));

// ------------------------------------------------------------------ reports
router.get('/reports/members', asyncHandler(async (req, res) => {
  const reports = await store.list('userReports', { resolvedAt: openOrResolved(req.query.status) });
  const [people, pets] = await Promise.all([
    usersById(reports.flatMap((r) => [r.targetId, r.reporterId])),
    store.list('pets', { id: [...new Set(reports.map((r) => r.petId).filter(Boolean))] }).then(byId),
  ]);
  const listingCounts = await store.list('pets', { ownerId: [...new Set(reports.map((r) => r.targetId))] });
  const groups = new Map();
  for (const r of reports.sort((a, b) => b.id - a.id)) {
    if (!groups.has(r.targetId)) {
      groups.set(r.targetId, {
        member: { ...person(people.get(r.targetId)), listings: listingCounts.filter((p) => p.ownerId === r.targetId).length },
        reports: [],
      });
    }
    const pet = pets.get(r.petId);
    groups.get(r.targetId).reports.push({
      id: r.id, reason: r.reason, details: r.details, createdAt: r.createdAt, resolvedAt: r.resolvedAt, resolution: r.resolution,
      reporter: person(people.get(r.reporterId)),
      applicationId: r.applicationId, pet: pet ? { id: pet.id, name: pet.name } : null,
    });
  }
  res.json({ groups: [...groups.values()].filter((g) => g.member.id).sort((a, b) => b.reports.length - a.reports.length) });
}));

router.get('/reports/listings', asyncHandler(async (req, res) => {
  const reports = await store.list('reports', { resolvedAt: openOrResolved(req.query.status) });
  const pets = byId(await store.list('pets', { id: [...new Set(reports.map((r) => r.petId))] }));
  const people = await usersById([...reports.map((r) => r.reporterId), ...[...pets.values()].map((p) => p.ownerId)]);
  const groups = new Map();
  for (const r of reports.sort((a, b) => b.id - a.id)) {
    const pet = pets.get(r.petId);
    if (!pet) continue;
    if (!groups.has(pet.id)) groups.set(pet.id, { pet: petCard(pet), owner: person(people.get(pet.ownerId)), reports: [] });
    groups.get(pet.id).reports.push({
      id: r.id, reason: r.reason, details: r.details, createdAt: r.createdAt, resolvedAt: r.resolvedAt, resolution: r.resolution,
      reporter: person(people.get(r.reporterId)),
    });
  }
  res.json({ groups: [...groups.values()].sort((a, b) => b.reports.length - a.reports.length) });
}));

async function findMember(req) {
  const user = await store.get('users', req.params.id);
  if (!user || user.role === 'admin') throw new HttpError(404, 'Member not found');
  return user;
}

async function findListing(req) {
  const pet = await store.get('pets', req.params.id);
  if (!pet) throw new HttpError(404, 'This listing no longer exists');
  return pet;
}

router.post('/reports/members/:id/dismiss', asyncHandler(async (req, res) => {
  const member = await findMember(req);
  const n = await moderation.resolveMemberReports(member.id, 'dismissed');
  await logActivity(req, 'report_dismiss', `${n} report(s) about ${member.name} dismissed`);
  res.json({ resolved: n });
}));

router.post('/listings/:id/restore', asyncHandler(async (req, res) => {
  const pet = await findListing(req);
  await store.update('pets', pet.id, { hiddenAt: null });
  const n = await moderation.resolveListingReports(pet.id, 'restored');
  await logActivity(req, 'listing_restore', `${pet.name} (#${pet.id}) shown again, ${n} report(s) dismissed`);
  res.json({ resolved: n });
}));

router.post('/listings/:id/hide', asyncHandler(async (req, res) => {
  const pet = await findListing(req);
  if (!pet.hiddenAt) await store.update('pets', pet.id, { hiddenAt: now() });
  const n = await moderation.resolveListingReports(pet.id, 'hidden');
  await moderation.notifyOwner(req, pet, `Your listing for ${pet.name} was hidden`,
    `The FurEver Found team hid ${pet.name}'s listing after members reported it, so other members can no longer see it. You can still edit or remove it in My Listings.`);
  await logActivity(req, 'listing_hide', `${pet.name} (#${pet.id}) hidden by an admin`);
  res.json({ resolved: n });
}));

router.get('/listings/:id', asyncHandler(async (req, res) => {
  const pet = await findListing(req);
  const [owner, openReports, requests] = await Promise.all([
    store.get('users', pet.ownerId),
    store.count('reports', { petId: pet.id, resolvedAt: null }),
    store.count('applications', { petId: pet.id }),
  ]);
  res.json({ pet: fullPet(pet), owner: person(owner), openReports, requests });
}));

router.post('/listings/:id/remove', asyncHandler(async (req, res) => {
  const pet = await findListing(req);
  const reason = str(req.body.reason, moderation.MAX_REASON);
  if (reason.length < 3) throw new HttpError(400, 'Please give the reason for deleting this post (it is sent to the member who posted it)');
  if (!(await moderation.removeListing(req, pet, reason))) throw new HttpError(404, 'This listing no longer exists');
  await logActivity(req, 'listing_remove', `${pet.name} (#${pet.id}) removed by an admin: ${reason}`);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ members
router.get('/members', asyncHandler(async (req, res) => {
  const [users, pets, open] = await Promise.all([
    store.list('users', { role: 'member' }),
    store.list('pets', {}),
    store.list('userReports', { resolvedAt: null }),
  ]);
  const q = str(req.query.q, 120).toLowerCase();
  const status = req.query.status;
  const members = users.map((u) => ({
    ...person(u),
    listings: pets.filter((p) => p.ownerId === u.id).length,
    rehomed: pets.filter((p) => p.ownerId === u.id && p.status === 'adopted').length,
    openReports: open.filter((r) => r.targetId === u.id).length,
  })).filter((m) => (!q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
    && (status === 'banned' ? m.bannedAt : status === 'reported' ? m.openReports > 0 : true));
  res.json({ members: members.sort((a, b) => Date.parse(b.memberSince) - Date.parse(a.memberSince)) });
}));

router.put('/members/:id/ban', asyncHandler(async (req, res) => {
  const member = await findMember(req);
  if (member.bannedAt) throw new HttpError(400, `${member.name} is already banned`);
  const reason = str(req.body.reason, 500);
  if (reason.length < 3) throw new HttpError(400, 'Please give the reason for the ban (the member sees it when they try to log in)');
  const out = await moderation.banMember(req, member, reason);
  await logActivity(req, 'member_ban', `${member.name} (${member.email}): ${reason}`);
  res.json(out);
}));

router.put('/members/:id/unban', asyncHandler(async (req, res) => {
  const member = await findMember(req);
  if (!member.bannedAt) throw new HttpError(400, `${member.name} is not banned`);
  await moderation.unbanMember(member);
  await logActivity(req, 'member_unban', `${member.name} (${member.email})`);
  res.json({ ok: true });
}));

// ------------------------------------------------------------------ conversations
// The whole chat of an adoption request, for reviewing a report about it.
router.get('/conversations/:id', asyncHandler(async (req, res) => {
  const app = await store.get('applications', req.params.id);
  const pet = app && (await store.get('pets', app.petId));
  if (!app || !pet) throw new HttpError(404, 'This conversation no longer exists');
  const [msgs, people] = await Promise.all([
    store.list('messages', { applicationId: app.id }),
    usersById([app.userId, pet.ownerId]),
  ]);
  const nameOf = (id) => people.get(id)?.name || 'Deleted account';
  const roleOf = (id) => (id === app.userId ? 'applicant' : id === pet.ownerId ? 'owner' : 'admin');
  await logActivity(req, 'admin_conversation_view', `Application #${app.id}`);
  res.json({
    conversation: {
      id: app.id, status: app.status, createdAt: app.createdAt,
      pet: { id: pet.id, name: pet.name },
      applicant: { id: app.userId, name: nameOf(app.userId) },
      owner: { id: pet.ownerId, name: nameOf(pet.ownerId) },
    },
    messages: [
      // The request's reason opens the conversation.
      { id: 0, kind: 'text', body: app.reason, createdAt: app.createdAt, from: nameOf(app.userId), role: 'applicant', senderId: app.userId },
      ...msgs.map((m) => ({ id: m.id, kind: m.kind, body: m.body, createdAt: m.createdAt, from: nameOf(m.senderId), role: roleOf(m.senderId), senderId: m.senderId })),
    ],
  });
}));

module.exports = router;
