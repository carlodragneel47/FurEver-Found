// npm run seed  → loads the sample members, pets and applications into an
// empty Supabase database. Does nothing if accounts exist.
const { seed } = require('../src/db/seed');
const { SAMPLE_PASSWORD } = require('../src/db/seed-data');

seed()
  .then((loaded) => console.log(loaded
    ? `Sample data loaded. Log in as juan@furever.local or liza@furever.local, or as the admin admin@furever.local (password: ${SAMPLE_PASSWORD}).`
    : 'The database already has accounts, so nothing was loaded. Use "npm run reset-data" to start over.'))
  .catch((err) => {
    console.error('Seeding failed:', err.message);
    if (err.status === 409) console.error('Some sample accounts already exist in Supabase Auth. Run "npm run reset-data" to start over.');
    process.exit(1);
  });
