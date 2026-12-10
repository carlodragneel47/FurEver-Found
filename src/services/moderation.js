// What admins do about reported members and listings (admin Reports and
// Members pages, src/routes/admin.routes.js).
//
// Banning a member:
//   - they cannot log in, and any open session ends on its next request;
//   - their listings disappear for everyone else (services/listings.js);
//   - the adoption requests still waiting, both the ones they sent and the
//     ones for their pets, are closed, with a line in each conversation;
//   - the open reports about them and their listings are marked resolved.
// Unbanning lets them log in again and shows their listings again; closed
// requests stay closed.
const store = require('../db/store');
const accounts = require('./accounts');
const messages = require('./messages');
const { shortName } = require('./listings');
const { notify, declined } = require('./notifications');
const { removePhoto } = require('./photos');

const now = () => new Date().toISOString();

async function banMember(req, target, reason) {
  await accounts.setBanned(target.id, true, reason);
  const pets = await store.list('pets', { ownerId: target.id });
  await store.updateWhere('userReports', { targetId: target.id, resolvedAt: null }, { resolvedAt: now(), resolution: 'banned' });
  await store.updateWhere('reports', { petId: pets.map((p) => p.id), resolvedAt: null }, { resolvedAt: now(), resolution: 'banned' });

  const name = shortName(target.name);
  const sent = await store.list('applications', { userId: target.id, status: 'pending' });
  for (const a of sent) {
    await store.update('applications', a.id, { status: 'withdrawn', updatedAt: now() });
    await messages.systemMessage(a.id, req.user.id, `${name}'s account was suspended, so this request was closed.`);
  }

  const notices = [];
  const received = await store.list('applications', { petId: pets.map((p) => p.id), status: 'pending' });
  for (const a of received) {
    const pet = pets.find((p) => p.id === a.petId);
    await store.update('applications', a.id, { status: 'rejected', ownerNote: `${pet.name}'s listing is no longer available.`, updatedAt: now() });
    await messages.systemMessage(a.id, req.user.id, `The member who posted ${pet.name} is no longer on FurEver Found, so this request was closed.`);
    notices.push(declined(a.userId, pet, `${pet.name}'s listing is no longer available, so your request was closed. There are more pets waiting for a home.`));
  }
  await notify(req, notices);
  return { closedRequests: sent.length + received.length };
}

const unbanMember = (target) => accounts.setBanned(target.id, false);

// Marks the open reports about a member, or about a listing, as reviewed.
const resolveMemberReports = (targetId, resolution) =>
  store.updateWhere('userReports', { targetId, resolvedAt: null }, { resolvedAt: now(), resolution });
const resolveListingReports = (petId, resolution) =>
  store.updateWhere('reports', { petId, resolvedAt: null }, { resolvedAt: now(), resolution });

// Tells the member who posted a listing what the admin did with it.
function notifyOwner(req, pet, title, body) {
  return notify(req, [{ userId: pet.ownerId, type: 'listing_moderated', title, body, link: '/account/listings' }]);
}

// The longest reason an admin can give for removing a listing. With the pet's
// name (80) and the words around it, the notification stays under the 500
// characters its database column holds.
const MAX_REASON = 300;

// Removes a listing for good: the pet, its photo and every request for it
// (ON DELETE CASCADE). The member who posted it is told the admin's reason,
// and applicants still waiting are told it is gone. Resolves false when the
// listing was already gone, so nobody is told twice.
async function removeListing(req, pet, reason) {
  const waiting = await store.list('applications', { petId: pet.id, status: 'pending' });
  if (!(await store.remove('pets', pet.id))) return false;
  await removePhoto(pet.photo);
  await notify(req, waiting.map((a) => declined(a.userId, pet, `${pet.name}'s listing was removed because it broke the FurEver Found listing rules, so your request was closed.`)));
  await notifyOwner(req, pet, `Your post for ${pet.name} was deleted`,
    `The FurEver Found team deleted your post for ${pet.name}. Reason: ${reason}${/[.!?]$/.test(reason) ? '' : '.'} Please read the rules before posting again.`);
  return true;
}

module.exports = { banMember, unbanMember, resolveMemberReports, resolveListingReports, notifyOwner, removeListing, MAX_REASON };
