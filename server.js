// Local development server (npm start / npm run dev).
// On Vercel the same app runs as a serverless function: see api/index.js.
const createApp = require('./src/app');
const config = require('./src/config');
const store = require('./src/db/store');
const { assertConfigured } = require('./src/lib/supabase');

(async () => {
  assertConfigured();
  if ((await store.count('users')) === 0) {
    console.log('The database is empty. Run "npm run seed" to load the sample pets and accounts.');
  }
  createApp({ serveStatic: true }).listen(config.port, () => {
    console.log(`Database: Supabase (${config.supabase.url})`);
    console.log(`FurEver Found is running at http://localhost:${config.port}`);
  });
})().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
