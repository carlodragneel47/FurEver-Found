// Member accounts: a Supabase Auth user (email and password) plus a row in the
// profiles table (name, contact details, saved questionnaire answers).
const { admin, freshClient } = require('../lib/supabase');
const HttpError = require('../lib/http-error');
const store = require('../db/store');
const session = require('./session');
const { removePhoto } = require('./photos');

// Creates the Supabase Auth account and its profile. If the profile cannot be
// saved, the Auth account is removed again so the two never get out of step.
// New members start with an unconfirmed email and cannot log in until they
// enter the code that was emailed to them; the sample data and tests create
// accounts that are already confirmed (emailConfirmed: true).
async function createAccount({ name, email, password, phone = null, address = null, preferences = null, createdAt, emailConfirmed = false }) {
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: emailConfirmed, user_metadata: { name } });
  if (error) {
    if (error.code === 'email_exists' || /already.*registered|already exists/i.test(error.message)) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    if (error.code === 'weak_password') throw new HttpError(400, error.message);
    throw new Error('Could not create the account: ' + error.message);
  }
  try {
    return await store.insert('users', { id: data.user.id, name, email, phone, address, preferences, createdAt: createdAt || new Date().toISOString() });
  } catch (err) {
    await admin().auth.admin.deleteUser(data.user.id).catch(() => {});
    throw err;
  }
}

// Logs in. Returns { user } (the profile) on success, { unconfirmed: true }
// when the password is right but the email has not been confirmed yet,
// { banned: profile } when an admin banned the account, or {} when the email
// or password is wrong.
async function logIn(res, email, password) {
  const { authUser, reason } = await session.startSession(res, email, password);
  if (reason === 'unconfirmed') return { unconfirmed: true };
  if (reason === 'banned') {
    const profile = await findByEmail(email);
    return profile?.bannedAt ? { banned: profile } : {};
  }
  const profile = authUser && (await store.get('users', authUser.id));
  if (!profile) { session.clearCookies(res); return {}; }
  if (profile.bannedAt) { session.clearCookies(res); return { banned: profile }; }
  return { user: profile };
}

// Bans or unbans an account (admin Reports and Members pages). The profile
// holds the ban, which every request checks; Supabase Auth's own ban is set
// too, so the member's saved sessions cannot be refreshed either.
async function setBanned(userId, banned, reason = null) {
  const profile = await store.update('users', userId, banned
    ? { bannedAt: new Date().toISOString(), banReason: reason }
    : { bannedAt: null, banReason: null });
  // ~100 years; 'none' lifts it.
  const { error } = await admin().auth.admin.updateUserById(userId, { ban_duration: banned ? '876000h' : 'none' });
  if (error) console.error('Supabase Auth ban could not be updated (the profile ban still applies):', error.message);
  return profile;
}

// Creates an admin account, or makes an existing account an admin (and sets
// its password). Used by `npm run create-admin` and the sample data.
async function createAdmin({ name, email, password }) {
  const existing = await findByEmail(email);
  if (existing) {
    const { error } = await admin().auth.admin.updateUserById(existing.id, { password, email_confirm: true, ban_duration: 'none' });
    if (error) throw new Error('Could not update the account: ' + error.message);
    return store.update('users', existing.id, { role: 'admin', bannedAt: null, banReason: null });
  }
  const profile = await createAccount({ name, email, password, emailConfirmed: true });
  return store.update('users', profile.id, { role: 'admin' });
}

async function findByEmail(email) {
  const [profile] = await store.list('users', { email });
  return profile || null;
}

async function isEmailConfirmed(userId) {
  const { data, error } = await admin().auth.admin.getUserById(userId);
  if (error) throw new Error('Could not read the account: ' + error.message);
  return Boolean(data.user.email_confirmed_at);
}

async function confirmEmail(userId) {
  const { error } = await admin().auth.admin.updateUserById(userId, { email_confirm: true });
  if (error) throw new Error('Could not confirm the email: ' + error.message);
}

async function checkPassword(email, password) {
  const { error } = await freshClient().auth.signInWithPassword({ email, password });
  return !error;
}

async function setPassword(userId, password) {
  const { error } = await admin().auth.admin.updateUserById(userId, { password });
  if (error) throw new HttpError(400, error.message);
}

// Forgot password: sets the new password after a correct reset code. The code
// also proves the member owns the email, so an unconfirmed email becomes
// confirmed (this is how the real owner recovers an address someone else
// signed up with).
async function resetPassword(userId, password) {
  const { error } = await admin().auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) throw new HttpError(400, error.message);
}

async function deleteAuthUser(userId) {
  const { error } = await admin().auth.admin.deleteUser(userId);
  if (error) throw new Error('Could not delete the account: ' + error.message);
}

// Deleting the Supabase Auth account also deletes the profile, the member's
// listings, applications and reports (ON DELETE CASCADE in database/schema.sql).
// Uploaded photos live in Storage, so they are removed separately.
async function deleteAccount(userId) {
  const [profile, pets] = await Promise.all([store.get('users', userId), store.list('pets', { ownerId: userId })]);
  await deleteAuthUser(userId);
  for (const pet of pets) await removePhoto(pet.photo);
  await removePhoto(profile?.avatar);
}

// Deletes every Supabase Auth account in the project (reset script only).
async function deleteAllAccounts() {
  for (;;) {
    const { data, error } = await admin().auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) throw new Error('Could not list accounts: ' + error.message);
    if (!data.users.length) return;
    for (const u of data.users) await deleteAuthUser(u.id);
  }
}

module.exports = {
  createAccount, createAdmin, setBanned, logIn, findByEmail, isEmailConfirmed, confirmEmail,
  checkPassword, setPassword, resetPassword, deleteAccount, deleteAllAccounts,
};
