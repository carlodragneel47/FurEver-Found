// npm run reset-data  → wipes the database and reloads the sample data.
// npm run clear-data  → wipes the database and leaves it empty (no sample data).
// Both delete EVERY account in the Supabase project's Auth, every pet,
// application, report, email code and log, and every uploaded photo.
const store = require('../src/db/store');
const { deleteAllAccounts } = require('../src/services/accounts');
const { removeAllPhotos } = require('../src/services/photos');
const { seed } = require('../src/db/seed');
const { SAMPLE_PASSWORD } = require('../src/db/seed-data');

const empty = process.argv.includes('--empty');

(async () => {
  await deleteAllAccounts(); // also deletes profiles, pets, applications and reports (cascade)
  for (const table of ['logs', 'emailCodes', 'userReports', 'reports', 'applications', 'pets', 'users']) await store.clear(table);
  await removeAllPhotos();
  if (empty) {
    console.log('Database cleared. There are no accounts or pets; sign up to create a new account.');
    return;
  }
  await seed();
  console.log(`Database reset with sample data. Log in as juan@furever.local or liza@furever.local, or as the admin admin@furever.local (password: ${SAMPLE_PASSWORD}).`);
})().catch((err) => { console.error('Reset failed:', err.message); process.exit(1); });
