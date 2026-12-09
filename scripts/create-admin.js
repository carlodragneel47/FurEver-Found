// npm run create-admin -- <email> <password> ["Full Name"]
//
// Creates an admin account (it logs in to the admin dashboard, /admin/), or
// turns an existing account with that email into an admin and sets its
// password. Admin accounts cannot be made by signing up on the website.
// The values can also come from ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_NAME.
const { createAdmin } = require('../src/services/accounts');
const { parseEmail, MIN_PASSWORD } = require('../src/lib/validation');

const [argEmail, argPassword, argName] = process.argv.slice(2);
const email = parseEmail(argEmail || process.env.ADMIN_EMAIL);
const password = String(argPassword || process.env.ADMIN_PASSWORD || '');
const name = String(argName || process.env.ADMIN_NAME || 'FurEver Admin').trim();

if (!email || password.length < MIN_PASSWORD) {
  console.error(`Usage: npm run create-admin -- <email> <password> ["Full Name"]\nThe password must be at least ${MIN_PASSWORD} characters.`);
  process.exit(1);
}

createAdmin({ name, email, password })
  .then((admin) => console.log(`Admin account ready: ${admin.email}. Log in on the website to open the admin dashboard.`))
  .catch((err) => {
    console.error('Could not create the admin account:', err.message);
    if (/role|banned_at|column/i.test(err.message)) console.error('Run database/schema.sql in the Supabase SQL Editor first.');
    process.exit(1);
  });
