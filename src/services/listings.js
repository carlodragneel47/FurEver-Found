// How pet listings are shown to other members: who posted them, who may see
// them, and which fields leave the server.
const store = require('../db/store');

// Listings hidden after reports are only visible to the member who posted them.
const visibleTo = (pet, userId) => !pet.hiddenAt || pet.ownerId === userId;

// The fields every visitor may see. The owner's account id never leaves the
// server; `isMine` tells the page whether to show the owner's controls.
function forViewer(pet, userId) {
  if (!pet) return null;
  const { ownerId, hiddenAt, ...rest } = pet;
  const isMine = Boolean(userId) && ownerId === userId;
  return { ...rest, isMine, ...(isMine ? { hiddenAt } : {}) };
}

// "Juan Dela Cruz" → "Juan D.": enough to recognise a member, without
// publishing their full name to every visitor.
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0] || 'Member';
}

// Public summary of the member who posted a pet.
async function ownerSummary(ownerId) {
  const [owner, pets] = await Promise.all([store.get('users', ownerId), store.list('pets', { ownerId })]);
  if (!owner) return null;
  return {
    name: shortName(owner.name),
    avatar: owner.avatar || null,
    memberSince: owner.createdAt,
    listings: pets.filter((p) => !p.hiddenAt).length,
    rehomed: pets.filter((p) => p.status === 'adopted').length,
  };
}

// Contact details, shared only between an owner and the adopter they approved.
const contactCard = (profile) => (profile ? { name: profile.name, email: profile.email, phone: profile.phone || null } : null);

module.exports = { visibleTo, forViewer, shortName, ownerSummary, contactCard };
