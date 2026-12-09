// Loads the sample data (src/db/seed-data.js) into an empty database.
// Used by scripts/seed.js and scripts/reset.js.
const store = require('./store');
const rules = require('../services/rules-engine');
const { createAccount, createAdmin } = require('../services/accounts');
const { SAMPLE_PASSWORD, ADMIN, MEMBERS, PETS, APPLICATIONS } = require('./seed-data');

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString();
const samplePhoto = (name) => `/img/pets/${name.toLowerCase()}.jpg`;

// Returns false (and changes nothing) when the database already has accounts.
async function seed() {
  if ((await store.count('users')) > 0) return false;
  const now = new Date().toISOString();

  const users = {};
  for (const m of MEMBERS) {
    users[m.email] = await createAccount({
      name: m.name, email: m.email, password: SAMPLE_PASSWORD,
      phone: m.phone, address: m.address, preferences: m.preferences, createdAt: daysAgo(m.days),
      emailConfirmed: true, // sample accounts (@furever.local) cannot receive email
    });
  }

  const pets = {};
  for (const { owner, listedDays, ...pet } of PETS) {
    pets[pet.name] = await store.insert('pets', {
      specialNeedsNotes: null, views: 5 + Math.floor(Math.random() * 40), ...pet,
      ownerId: users[owner].id, photo: samplePhoto(pet.name), createdAt: daysAgo(listedDays), updatedAt: now,
    });
  }

  for (const a of APPLICATIONS) {
    const user = users[a.email];
    const pet = pets[a.pet];
    let matchScore = null;
    if (user.preferences) {
      const ev = rules.evaluatePet(rules.normalizePreferences(user.preferences), { ...pet, status: 'available' });
      matchScore = ev.eligible ? ev.score : 0;
    }
    const decidedAt = daysAgo(Math.max(0, a.days - 1));
    await store.insert('applications', {
      userId: user.id, petId: pet.id, phone: user.phone, address: user.address, reason: a.reason, homeVisitOk: true,
      matchScore, status: a.status, ownerNote: a.note || null, createdAt: daysAgo(a.days), updatedAt: decidedAt,
    });
    // An approved request is when the pet was adopted.
    if (a.status === 'approved') await store.update('pets', pet.id, { adoptedAt: decidedAt });
  }
  await createAdmin({ ...ADMIN, password: SAMPLE_PASSWORD });

  await store.insert('logs', { userId: null, action: 'system', details: 'Database initialised with sample data', createdAt: now });
  return true;
}

module.exports = { seed };
