// npm run reset-data  → wipes the database and reloads the sample data.
// This deletes EVERY account in the Supabase project's Auth, every pet,
// application, report, email code and log, and every uploaded photo.
const store = require('../src/db/store');
const { deleteAllAccounts } = require('../src/services/accounts');
const { removeAllPhotos } = require('../src/services/photos');
const { seed } = require('../src/db/seed');
const { SAMPLE_PASSWORD } = require('../src/db/seed-data');

(async () => {
  await deleteAllAccounts(); // also deletes profiles, pets, applications and reports (cascade)
  for (const table of ['logs', 'emailCodes', 'reports', 'applications', 'pets', 'users']) await store.clear(table);
  await removeAllPhotos();
  await seed();
  console.log(`Database reset with sample data. Log in as juan@ampon.local or liza@ampon.local (password: ${SAMPLE_PASSWORD}).`);
})().catch((err) => { console.error('Reset failed:', err.message); process.exit(1); });
