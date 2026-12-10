// End-to-end test of every feature, against the Supabase project in .env.
//   npm test
// It creates its own temporary members and pets (all tagged "qa-"), runs the
// whole flow (post a pet, apply, review, approve, report, delete) and deletes
// everything it created afterwards, including log entries and uploaded photos.
// The sample data is never modified. Emails are kept in memory (MAIL_OUTBOX),
// never sent, so the tests can read the codes.
process.env.MAIL_OUTBOX = '1'; // before anything reads the config
process.env.MESSAGE_EMAIL_DELAY_SECONDS = '0'; // chat emails decided at once, not minutes later
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const createApp = require('../src/app');
const store = require('../src/db/store');
const accounts = require('../src/services/accounts');
const mailer = require('../src/services/mailer');
const { removePhoto } = require('../src/services/photos');
const { admin: supabase } = require('../src/lib/supabase');

const TAG = `qa-${Date.now().toString(36)}`;
// Names may only contain letters, so the tag's digits become letters in names.
const NAME_TAG = TAG.replace(/\d/g, (d) => 'abcdefghij'[d]);
const member = (key, name) => ({ name: `${name} ${NAME_TAG}`, email: `${TAG}-${key}@furever.local`, password: `${key}-pass-123` });
const OWNER = member('owner', 'QA Owner');     // posts the pets
const ADOPTER = member('adopter', 'QA Adopter'); // signs up through the API and applies
const R1 = member('rone', 'QA Neighbour');       // second applicant and reporter
const R2 = member('rtwo', 'QA Reporter');        // third reporter, then deletes their account
const PENDING = member('pending', 'QA Pending'); // signs up and tries the confirmation code rules
const ADMIN = member('admin', 'QA Admin');       // reviews reports, bans and unbans
// 1×1 PNG, for the photo upload test.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PET = { species: 'dog', sex: 'male', size: 'medium', ageMonths: '24', energy: 'moderate', healthStatus: 'healthy', location: 'Poblacion, Santa Maria', temperament: 'friendly,calm', goodWithKids: 'yes', vaccinated: 'true', agree: 'true' };
const APPLY = { phone: '0917 111 2222', address: 'Santa Maria, Bulacan', reason: 'We have a yard and lots of time.', agree: true, homeVisitOk: true };

let server;
let base;
const created = { userIds: [], petIds: [] };

// A browser-like client that keeps its own cookies.
function client() {
  const jar = new Map();
  return async function request(path, { method = 'GET', json, form } = {}) {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
    if (form) body = form;
    const res = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const value = pair.slice(i + 1);
      if (value) jar.set(pair.slice(0, i), value); else jar.delete(pair.slice(0, i));
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, location: res.headers.get('location'), headers: res.headers, data };
  };
}

const guest = client();
const owner = client();
const adopter = client();
const r1 = client();
const r2 = client();
const adminC = client();
let adminId;
let pet;        // OWNER's listing used through the flow
let application;  // ADOPTER's application for it

const logIn = async (c, u) => {
  const res = await c('/api/auth/login', { method: 'POST', json: { email: u.email, password: u.password } });
  assert.equal(res.status, 200, `log in ${u.email}`);
};
const petForm = (fields, photo) => {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  if (photo) form.append('photo', photo.blob, photo.name);
  return form;
};
// Emails "sent" to an address (newest last), and the code in the newest one.
const mailsTo = (email) => mailer.outbox.filter((m) => m.to === email);
const lastCode = (email) => {
  const mail = mailsTo(email).at(-1);
  assert.ok(mail, `an email was sent to ${email}`);
  return mail.text.match(/\b(\d{3}) (\d{3})\b/).slice(1).join('');
};
// Makes the newest code for an email look older, as if time had passed.
const ageCode = async (email, purpose, { sentSecondsAgo = 0, expired = false }) => {
  const [row] = (await store.list('emailCodes', { email, purpose })).slice(-1);
  await store.update('emailCodes', row.id, {
    createdAt: new Date(Date.now() - sentSecondsAgo * 1000).toISOString(),
    ...(expired ? { expiresAt: new Date(Date.now() - 1000).toISOString() } : {}),
  });
};
const inStorage = async (url) => {
  const [folder, fileName] = url.split('/').slice(-2); // pets/… or avatars/…
  return (await supabase().storage.from('pet-photos').list(folder, { search: fileName })).data.some((f) => f.name === fileName);
};
const pngForm = (field, name) => { const f = new FormData(); f.append(field, new Blob([PNG], { type: 'image/png' }), name); return f; };

before(async () => {
  server = createApp({ serveStatic: true }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  for (const u of [OWNER, R1, R2]) created.userIds.push((await accounts.createAccount({ ...u, emailConfirmed: true })).id);
  adminId = (await accounts.createAdmin(ADMIN)).id;
  created.userIds.push(adminId);
});

after(async () => {
  for (const id of created.petIds) {
    const p = await store.get('pets', id);
    if (p) { await store.remove('pets', id); await removePhoto(p.photo); }
  }
  for (const id of created.userIds) await accounts.deleteAccount(id).catch(() => {});
  if (created.userIds.length) await supabase().from('logs').delete().in('user_id', created.userIds);
  await supabase().from('logs').delete().ilike('details', `%${TAG}%`);
  await supabase().from('email_codes').delete().ilike('email', `${TAG}%`);
  server.close();
});

// ------------------------------------------------------------------ website
test('public pages and assets load', async () => {
  for (const path of ['/', '/pets', '/match', '/rules', '/rehome', '/login', '/register', '/verify-email', '/reset-password', '/pet?id=1', '/css/base.css', '/js/core/api.js', '/img/favicon.svg']) {
    const res = await guest(path);
    assert.equal(res.status, 200, path);
  }
  assert.equal((await guest('/no-such-page')).status, 404);
  assert.equal((await guest('/dashboard')).location, '/account/');
  assert.equal((await guest('/pets.html?species=dog')).location, '/pets?species=dog');
  assert.equal((await guest('/care')).location, '/rehome', 'old Rescue and Care page');
  assert.match((await guest('/admin/')).location, /^\/login\?next=%2Fadmin%2F/, 'admin dashboard needs a log in');
});

test('pages are assembled from the shared partials', async () => {
  for (const path of ['/', '/pets', '/match', '/rules', '/rehome', '/no-such-page']) {
    const { data } = await guest(path);
    assert.ok(!data.includes('@include') && !data.includes('{{'), `${path} has no unexpanded include`);
    assert.ok(data.includes('/css/base.css') && data.includes('<title>'), `${path} has the shared head`);
  }
  assert.ok((await guest('/pets')).data.includes('id="filters"'), 'browse page has the filters partial');
  assert.ok((await guest('/rules')).data.includes('href="/match"'), 'website rules page links to the website match page');
});

test('every password field has a show password button', async () => {
  await logIn(owner, OWNER);
  for (const [c, path, fields] of [[guest, '/login', 1], [guest, '/register', 1], [guest, '/reset-password', 2], [owner, '/account/profile', 3]]) {
    const { data } = await c(path);
    const ids = [...data.matchAll(/<input type="password" id="([\w-]+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, fields, path);
    for (const id of ids) assert.match(data, new RegExp(`data-toggle-pw[^>]*aria-controls="${id}"`), `${path} #${id}`);
  }
});

test('public API: stats, rules, available pets', async () => {
  const stats = await guest('/api/stats');
  assert.equal(stats.status, 200);
  assert.deepEqual(Object.keys(stats.data).sort(), ['adopted', 'available', 'members']);
  const rules = await guest('/api/rules');
  assert.equal(rules.data.baseScore, 50);
  assert.equal(rules.data.health.length, 5, 'health checklist rules H1 to H5');
  assert.ok(rules.data.eligibility.length && rules.data.compatibility.length);
  const pets = await guest('/api/pets?status=all');
  assert.ok(pets.data.pets.every((p) => p.status === 'available'), 'guests only see available pets');
  assert.ok(pets.data.pets.every((p) => !('ownerId' in p) && p.isMine === false), 'owner ids never leave the server');
  assert.equal((await guest('/api/admin/stats')).status, 404, 'no admin API');
  assert.equal((await guest('/api/nope')).status, 404);
});

test('guests are kept out of the dashboard and member actions', async () => {
  for (const path of ['/account/', '/account/listings', '/account/requests']) {
    assert.match((await guest(path)).location, /^\/login\?next=/, path);
  }
  assert.equal((await guest('/api/pets', { method: 'POST', form: petForm({ ...PET, name: 'Nope' }) })).status, 401);
  assert.equal((await guest('/api/pets?mine=1')).status, 401);
  assert.equal((await guest('/api/applications/mine')).status, 401);
  assert.equal((await guest('/api/applications/received')).status, 401);
  assert.deepEqual((await guest('/api/auth/me')).data, { user: null });
});

// ------------------------------------------------------------------ accounts
test('sign up rejects invalid names and mobile numbers', async () => {
  const bad = [
    { name: '12345' }, { name: '<script>' }, { name: 'J' }, { name: 'Juan 2' },
    { phone: '12345' }, { phone: '0817 123 4567' }, { phone: '0917 123 45678' }, { phone: 'abc' },
  ];
  for (const change of bad) {
    const res = await guest('/api/auth/register', { method: 'POST', json: { ...ADOPTER, email: `${TAG}-bad@furever.local`, ...change } });
    assert.equal(res.status, 400, JSON.stringify(change));
  }
  assert.equal((await store.list('users', { email: `${TAG}-bad@furever.local` })).length, 0, 'no account was created');
});

test('sign up, confirm the email with the code, and log in', async () => {
  const res = await adopter('/api/auth/register', { method: 'POST', json: { ...ADOPTER, name: `María-José O'Brien ${NAME_TAG}`, phone: '09171112222' } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.deepEqual(res.data, { verify: true, email: ADOPTER.email, emailSent: true, retryAfter: 60 });
  const [profile] = await store.list('users', { email: ADOPTER.email });
  created.userIds.push(profile.id);
  assert.equal(profile.phone, '0917 111 2222');
  assert.equal(profile.name, `María-José O'Brien ${NAME_TAG}`, 'accents, hyphens and apostrophes allowed');
  assert.equal(profile.role, 'member', 'sign-ups are always members, never admins');
  assert.deepEqual((await adopter('/api/auth/me')).data, { user: null }, 'not logged in until the email is confirmed');

  const mail = mailsTo(ADOPTER.email).at(-1);
  assert.equal(mail.subject, 'Confirm your email for FurEver Found');
  assert.ok(mail.html.includes('María-José') && !mail.html.includes('<script'), 'personal, escaped HTML email');
  const stored = (await store.list('emailCodes', { email: ADOPTER.email }))[0];
  assert.ok(!JSON.stringify(stored).includes(lastCode(ADOPTER.email)), 'the code itself is never stored');

  // Logging in before confirming: right password → asked to confirm; wrong password → normal error.
  const early = await adopter('/api/auth/login', { method: 'POST', json: { email: ADOPTER.email, password: ADOPTER.password } });
  assert.equal(early.status, 403);
  assert.equal(early.data.needsVerification, true);
  assert.equal((await adopter('/api/auth/login', { method: 'POST', json: { email: ADOPTER.email, password: 'wrong-pass' } })).status, 401);

  const code = lastCode(ADOPTER.email);
  const wrong = code === '000000' ? '111111' : '000000';
  let v = await adopter('/api/auth/verify-email', { method: 'POST', json: { email: ADOPTER.email, code: '12ab' } });
  assert.equal(v.data.codeError, 'format');
  v = await adopter('/api/auth/verify-email', { method: 'POST', json: { email: ADOPTER.email, code: wrong } });
  assert.equal(v.status, 400);
  assert.equal(v.data.codeError, 'invalid');
  assert.match(v.data.error, /4 tries left/);
  v = await adopter('/api/auth/verify-email', { method: 'POST', json: { email: ADOPTER.email, code: `${code.slice(0, 3)} ${code.slice(3)}` } });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal(v.data.user.email, ADOPTER.email);
  assert.equal((await adopter('/api/auth/me')).data.user?.email, ADOPTER.email, 'logged in right after confirming');
  assert.equal(await accounts.isEmailConfirmed(profile.id), true);
  assert.equal((await guest('/api/auth/verify-email', { method: 'POST', json: { email: ADOPTER.email, code } })).data.codeError, 'expired', 'a code works once');
  const dup = await guest('/api/auth/register', { method: 'POST', json: ADOPTER });
  assert.equal(dup.status, 409, 'duplicate email');
  assert.equal(dup.data.unconfirmed, undefined);

  assert.equal((await owner('/api/auth/login', { method: 'POST', json: { email: OWNER.email, password: 'wrong' } })).status, 401);
  await logIn(owner, OWNER);
  await logIn(r1, R1);
  await logIn(r2, R2);
  for (const path of ['/account/', '/account/pets', '/account/pet?id=1', '/account/match', '/account/rules', '/account/applications', '/account/listings', '/account/requests', '/account/profile']) {
    const page = await adopter(path);
    assert.equal(page.status, 200, path);
    assert.ok(page.data.includes('data-portal="account"') && page.data.includes('id="app-header"'), `${path} uses the dashboard frame`);
  }
});

test('confirmation codes: one email a minute, 5 tries, 15 minutes', async () => {
  const pending = client();
  assert.equal((await pending('/api/auth/register', { method: 'POST', json: PENDING })).status, 201);
  const [profile] = await store.list('users', { email: PENDING.email });
  created.userIds.push(profile.id);
  const first = lastCode(PENDING.email);
  const resend = () => guest('/api/auth/resend-code', { method: 'POST', json: { email: PENDING.email, purpose: 'verify' } });

  // Signing up again before confirming explains what to do.
  const again = await guest('/api/auth/register', { method: 'POST', json: PENDING });
  assert.equal(again.status, 409);
  assert.equal(again.data.unconfirmed, true);

  // Resend within a minute: same answer, but no second email.
  const sentBefore = mailsTo(PENDING.email).length;
  assert.deepEqual((await resend()).data, { ok: true, retryAfter: 60 });
  assert.equal(mailsTo(PENDING.email).length, sentBefore, 'at most one email a minute');
  // Unknown address: same answer, nothing sent.
  assert.deepEqual((await guest('/api/auth/resend-code', { method: 'POST', json: { email: `${TAG}-nobody@furever.local` } })).data, { ok: true, retryAfter: 60 });
  assert.equal(mailsTo(`${TAG}-nobody@furever.local`).length, 0);

  // Five wrong tries throw the code away; even the right code no longer works.
  const wrong = first === '000000' ? '111111' : '000000';
  const verify = (code) => pending('/api/auth/verify-email', { method: 'POST', json: { email: PENDING.email, code } });
  for (let i = 1; i <= 4; i++) assert.equal((await verify(wrong)).data.codeError, 'invalid');
  assert.equal((await verify(wrong)).data.codeError, 'locked');
  assert.equal((await verify(first)).data.codeError, 'expired');

  // A new code after the minute; an expired one is refused.
  await resend();
  assert.equal(mailsTo(PENDING.email).length, sentBefore + 1, 'new code sent');
  const second = lastCode(PENDING.email);
  await ageCode(PENDING.email, 'verify', { sentSecondsAgo: 61, expired: true });
  assert.equal((await verify(second)).data.codeError, 'expired');
  await resend();
  assert.equal((await verify(lastCode(PENDING.email))).status, 200);
  assert.equal((await pending('/api/auth/me')).data.user?.email, PENDING.email);
  assert.equal((await resend()).status, 200, 'resend for a confirmed account sends nothing');
  assert.equal((await store.list('emailCodes', { email: PENDING.email })).length, 0, 'used codes are deleted');
});

test('members stay inside the dashboard', async () => {
  assert.equal((await owner('/')).location, '/account/');
  assert.equal((await owner('/pets?species=cat')).location, '/account/pets?species=cat');
  assert.equal((await owner('/pet?id=1')).location, '/account/pet?id=1');
  assert.equal((await owner('/rehome')).location, '/account/listings');
  assert.equal((await owner('/login?next=/account/requests')).location, '/account/requests');
  assert.equal((await owner('/login?next=//evil.example')).location, '/account/', 'no redirect to another site');
  assert.equal((await owner('/account')).location, '/account/');
  assert.equal((await owner('/account/nope')).status, 404);
  assert.equal((await owner('/account/pets.html')).status, 404);
  assert.equal((await owner('/reset-password')).location, '/account/', 'already logged in');
  assert.equal((await owner('/verify-email')).location, '/account/', 'already logged in');
  assert.equal((await owner('/admin/')).location, '/account/', 'members cannot open the admin dashboard');
  assert.equal((await owner('/api/admin/overview')).status, 404, 'nor the admin API');
});

// ------------------------------------------------------------------ listings
test('posting a pet: required details, agreement and photo type', async () => {
  let res = await owner('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `Buddy ${TAG}`, location: ' ' }) });
  assert.equal(res.status, 400, 'location required');
  res = await owner('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `Buddy ${TAG}`, agree: 'false' }) });
  assert.equal(res.status, 400, 'agreement required');
  res = await owner('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `Buddy ${TAG}` }, { blob: new Blob(['<script>'], { type: 'text/html' }), name: 'x.html' }) });
  assert.equal(res.status, 400, 'only images');
});

test('posting a pet with a photo (Supabase Storage)', async () => {
  const res = await owner('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `Buddy ${TAG}`, status: 'adopted' }, { blob: new Blob([PNG], { type: 'image/png' }), name: 'buddy.png' }) });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  pet = res.data.pet;
  created.petIds.push(pet.id);
  assert.equal(pet.status, 'available', 'new listings are always available');
  assert.equal(pet.isMine, true);
  assert.equal('ownerId' in pet, false);
  assert.deepEqual(pet.temperament, ['friendly', 'calm']);
  assert.match(pet.photo, /\/storage\/v1\/object\/public\/pet-photos\/pets\/.+\.png$/);
  assert.equal((await fetch(pet.photo)).status, 200, 'uploaded photo is publicly readable');
});

test('listings: public view, owner view and health checklist', async () => {
  const list = await guest('/api/pets');
  assert.ok(list.data.pets.some((p) => p.id === pet.id), 'new listing is public');
  const detail = await guest(`/api/pets/${pet.id}`);
  assert.equal(detail.status, 200);
  // "QA Owner qa-xyz" → first name and the initial of the last name.
  assert.equal(detail.data.owner.name, `QA ${NAME_TAG[0]}.`, 'owner shown as first name and initial');
  assert.equal(JSON.stringify(detail.data).includes(OWNER.email), false, 'owner email is private');
  assert.equal(detail.data.healthChecklist.total, 5);
  assert.equal(detail.data.healthChecklist.passed, 3, 'healthy, vaccinated, behaviour with kids known');
  assert.equal((await store.get('pets', pet.id)).views, 1, 'guest view counted');

  const mine = await owner('/api/pets?mine=1');
  const row = mine.data.pets.find((p) => p.id === pet.id);
  assert.ok(row && row.isMine && row.pendingRequests === 0 && row.healthChecklist.passed === 3);
  assert.equal((await owner(`/api/pets/${pet.id}`)).data.pet.isMine, true);
  assert.equal((await store.get('pets', pet.id)).views, 1, "owner's own views are not counted");
});

test('only the owner can change or remove a listing', async () => {
  assert.equal((await adopter(`/api/pets/${pet.id}`, { method: 'PUT', json: { name: 'Stolen' } })).status, 403);
  assert.equal((await adopter(`/api/pets/${pet.id}`, { method: 'DELETE' })).status, 403);
  const res = await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { dewormed: true, goodWithCats: 'yes' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.pet.dewormed, true);
  assert.ok(res.data.pet.photo, 'photo kept when not replaced');
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { status: 'lost' } })).status, 400);
});

test('live updates: changes move /api/live, views and searches do not', async () => {
  const live = async () => {
    const res = await guest('/api/live');
    assert.equal(res.status, 200);
    assert.equal(typeof res.data.v, 'number');
    return res.data.v;
  };
  const before = await live();
  const views = (await store.get('pets', pet.id)).views;
  assert.equal((await guest(`/api/pets/${pet.id}?silent=1`)).status, 200);
  assert.equal((await store.get('pets', pet.id)).views, views, 'a live refresh is not counted as a view');
  await guest('/api/pets?species=dog&silent=1');
  await guest(`/api/pets/${pet.id}`);
  assert.equal(await live(), before, 'views and searches do not trigger a refresh');

  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { color: 'Brown' } })).status, 200);
  assert.ok((await live()) > before, 'editing a listing triggers a refresh');
});

test('matching saves answers and never recommends your own pets', async () => {
  const prefs = { species: 'dog', size: 'any', age: 'any', homeType: 'house_yard', hasChildren: true, otherPets: 'none', activity: 'moderate', hoursAlone: 'medium', experience: 'some', specialNeedsOk: false };
  let res = await adopter('/api/match', { method: 'POST', json: prefs });
  assert.equal(res.status, 200);
  const hit = res.data.results.find((r) => r.pet.id === pet.id);
  assert.ok(hit && hit.score >= 0 && hit.score <= 100 && Array.isArray(hit.reasons), 'the new pet is recommended to others');
  assert.equal((await adopter(`/api/pets/${pet.id}`)).data.match.eligible, true, 'pet profile shows the saved match');
  res = await owner('/api/match', { method: 'POST', json: prefs });
  assert.equal(res.data.results.some((r) => r.pet.id === pet.id), false, 'own listing excluded');
});

// ------------------------------------------------------------------ adoption
test('applying: checks, duplicates and your own pet', async () => {
  assert.equal((await owner('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).status, 400, 'cannot adopt your own pet');
  assert.equal((await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id, agree: false } })).status, 400, 'agreement required');
  assert.equal((await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id, phone: '0917' } })).status, 400, 'incomplete mobile number');
  const res = await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  application = res.data.application;
  assert.equal(application.status, 'pending');
  assert.equal(typeof application.matchScore, 'number');
  assert.equal((await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).status, 409);

  const mine = (await adopter('/api/applications/mine')).data.applications;
  assert.equal(mine[0].pet.id, pet.id);
  assert.equal(mine[0].ownerContact, null, 'owner contact hidden until approved');
  assert.ok(mine[0].ownerName);
  const received = (await owner('/api/applications/received?status=pending')).data.applications;
  const req = received.find((a) => a.id === application.id);
  assert.ok(req && req.phone === APPLY.phone && req.applicant.name.startsWith('María'));
  assert.equal(req.applicant.email, undefined, 'applicant email hidden until approved');
  assert.equal((await adopter('/api/applications/received')).data.applications.length, 0, 'requests are per owner');
});

test('the owner approves: pet adopted, contacts shared, others closed', async () => {
  await r1('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } });
  assert.equal((await adopter(`/api/applications/${application.id}/decision`, { method: 'PUT', json: { status: 'approved' } })).status, 404, 'only the owner decides');
  const res = await owner(`/api/applications/${application.id}/decision`, { method: 'PUT', json: { status: 'approved', note: 'See you Saturday!' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await store.get('pets', pet.id)).status, 'adopted');
  const other = (await r1('/api/applications/mine')).data.applications.find((a) => a.petId === pet.id);
  assert.equal(other.status, 'rejected', 'competing request closed');

  const mine = (await adopter('/api/applications/mine')).data.applications[0];
  assert.equal(mine.ownerNote, 'See you Saturday!');
  assert.equal(mine.ownerContact.email, OWNER.email, 'adopter now sees the owner contact');
  assert.equal((await adopter(`/api/pets/${pet.id}`)).data.ownerContact.email, OWNER.email);
  const req = (await owner('/api/applications/received?status=approved')).data.applications.find((a) => a.id === application.id);
  assert.equal(req.applicant.email, ADOPTER.email, 'owner now sees the adopter email');

  const locked = await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { name: 'Renamed', dewormed: false } });
  assert.equal(locked.status, 400, 'an adopted listing cannot be edited');
  assert.match(locked.data.error, /adopted/);
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { removePhoto: true } })).status, 400, 'nor its photo removed');
  assert.equal((await store.get('pets', pet.id)).name, pet.name, 'details unchanged');
  assert.equal((await owner('/api/pets?mine=1')).data.pets.find((p) => p.id === pet.id).approvedAdopter, true);
  assert.equal((await owner(`/api/pets/${pet.id}`)).data.approvedAdopter, true);
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { status: 'available' } })).status, 400, 'undo the approval first');
  assert.equal((await owner(`/api/applications/${application.id}/decision`, { method: 'PUT', json: { status: 'pending' } })).status, 200);
  assert.equal((await store.get('pets', pet.id)).status, 'available', 'undoing the approval relists the pet');
  assert.equal((await adopter(`/api/applications/${application.id}/withdraw`, { method: 'PUT' })).data.application.status, 'withdrawn');
  assert.equal((await owner(`/api/applications/${application.id}/decision`, { method: 'PUT', json: { status: 'approved' } })).status, 400, 'withdrawn requests are closed');
});

test('marking a pet adopted outside FurEver Found closes waiting requests', async () => {
  const res = await r1('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } });
  assert.equal(res.status, 201);
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { status: 'adopted' } })).status, 200);
  const a = await store.get('applications', res.data.application.id);
  assert.equal(a.status, 'rejected');
  assert.match(a.ownerNote, /found a home/);
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { color: 'Black' } })).status, 400, 'locked once adopted');
  assert.equal((await owner('/api/pets?mine=1')).data.pets.find((p) => p.id === pet.id).approvedAdopter, false);
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { status: 'available' } })).status, 200, 'can be listed again');
  assert.equal((await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { color: 'Black' } })).status, 200, 'editable again once relisted');
});

test('notifications: requests, approvals and declines, in the dashboard and by email', async () => {
  assert.equal((await guest('/api/notifications')).status, 401, 'members only');
  // The owner was told about each request: ADOPTER once, R1 twice.
  let res = await owner('/api/notifications');
  assert.equal(res.status, 200);
  const requests = res.data.notifications.filter((n) => n.type === 'request_new');
  assert.equal(requests.length, 3);
  assert.equal(res.data.unread, 3);
  assert.ok(requests.every((n) => n.title.includes(pet.name) && n.link === '/account/requests' && !n.readAt));
  assert.equal('userId' in requests[0], false, 'account ids stay on the server');

  // The applicants were told about the decisions.
  const mine = (await adopter('/api/notifications')).data.notifications;
  assert.deepEqual(mine.map((n) => n.type), ['application_approved']);
  assert.match(mine[0].body, /See you Saturday!/, 'the owner note is included');
  const theirs = (await r1('/api/notifications')).data.notifications;
  assert.deepEqual(theirs.map((n) => n.type), ['application_rejected', 'application_rejected'], 'adopted by another, then found a home');

  // And each one was emailed with a link to the right page.
  assert.ok(mailsTo(OWNER.email).some((m) => m.subject === `New adoption request for ${pet.name}` && m.text.includes('/account/requests')));
  assert.ok(mailsTo(ADOPTER.email).some((m) => m.subject === `Your adoption request for ${pet.name} was approved!`));
  assert.equal(mailsTo(R1.email).filter((m) => m.subject.startsWith('Update on your adoption request')).length, 2);

  // Marking read: one, then the rest; never someone else's.
  assert.equal((await adopter('/api/notifications/read', { method: 'PUT', json: { ids: [requests[0].id] } })).data.marked, 0, 'cannot mark another member\'s');
  assert.equal((await owner('/api/notifications/read', { method: 'PUT', json: { ids: [requests[0].id] } })).data.marked, 1);
  assert.equal((await owner('/api/notifications')).data.unread, 2);
  assert.equal((await owner('/api/notifications/read', { method: 'PUT', json: {} })).data.marked, 2);
  res = await owner('/api/notifications');
  assert.equal(res.data.unread, 0);
  assert.ok(res.data.notifications.every((n) => n.readAt));

  // Emails are on by default and can be turned off on the Profile page: the
  // bell still shows the notification, but no email is sent.
  assert.equal((await owner('/api/auth/me')).data.user.emailNotifications, true);
  assert.equal((await owner('/api/auth/profile', { method: 'PUT', json: { emailNotifications: false } })).data.user.emailNotifications, false);
  const sent = mailsTo(OWNER.email).length;
  const again = await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } });
  assert.equal(again.status, 201);
  assert.equal((await owner('/api/notifications')).data.unread, 1, 'still shown under the bell');
  assert.equal(mailsTo(OWNER.email).length, sent, 'but not emailed');
  await adopter(`/api/applications/${again.data.application.id}/withdraw`, { method: 'PUT' });
  assert.equal((await owner('/api/auth/profile', { method: 'PUT', json: { emailNotifications: true } })).data.user.emailNotifications, true);
});

test('chat: one conversation per request, unread counts, notifications and email', async () => {
  const res = await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id, reason: `Chat test ${TAG}` } });
  assert.equal(res.status, 201);
  const id = res.data.application.id;
  assert.equal((await guest(`/api/messages/${id}`)).status, 401);
  assert.equal((await r1(`/api/messages/${id}`)).status, 404, 'only its two people can open it');

  // It opens with the applicant's reason.
  const convo = (await owner('/api/messages')).data.conversations.find((c) => c.id === id);
  assert.equal(convo.role, 'owner');
  assert.equal(convo.last.body, `Chat test ${TAG}`);
  assert.equal(convo.open, true);
  assert.equal(convo.unread, 0);
  assert.equal((await adopter(`/api/messages/${id}`)).data.conversation.role, 'applicant');

  // The owner is not in the chat: the first message notifies them under the
  // bell and by email; the second one adds to the unread count only.
  const liveBefore = (await guest('/api/live')).data.m;
  const ownerMails = mailsTo(OWNER.email).length;
  const ownerBell = (await owner('/api/notifications')).data.unread;
  assert.equal((await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: '   ' } })).status, 400, 'empty message');
  const first = await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'Hi! Is he still available?' } });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'We can visit this weekend.' } });
  assert.ok((await guest('/api/live')).data.m > liveBefore, 'open pages see a new message');

  let unread = (await owner('/api/messages/unread')).data;
  assert.equal(unread.unread, 2);
  assert.equal(unread.latest.conversation, id);
  const bell = (await owner('/api/notifications')).data;
  assert.equal(bell.unread, ownerBell + 1, 'one bell notification per conversation');
  assert.equal(bell.notifications[0].type, 'message_new');
  assert.equal(bell.notifications[0].link, `/account/messages?c=${id}`);
  const mails = mailsTo(OWNER.email).slice(ownerMails);
  assert.equal(mails.length, 1, 'one email per conversation');
  assert.match(mails[0].subject, /^New message from /);
  assert.match(mails[0].text, /Is he still available\?/);

  // Opening the conversation reads it: the count and the bell clear.
  const thread = (await owner(`/api/messages/${id}`)).data;
  assert.deepEqual(thread.messages.map((m) => [m.body, m.mine]), [['Hi! Is he still available?', false], ['We can visit this weekend.', false]]);
  assert.equal((await owner('/api/messages/unread')).data.unread, 0);
  assert.equal((await owner('/api/notifications')).data.unread, ownerBell);

  // The adopter is in the chat (they just wrote): a reply reaches their unread
  // count, without a bell notification or an email.
  const adopterMails = mailsTo(ADOPTER.email).length;
  const adopterBell = (await adopter('/api/notifications')).data.unread;
  const reply = await owner(`/api/messages/${id}`, { method: 'POST', json: { body: 'Yes! Saturday works.' } });
  assert.equal(reply.status, 201);
  assert.equal((await adopter('/api/messages/unread')).data.unread, 1);
  assert.equal((await adopter('/api/notifications')).data.unread, adopterBell);
  assert.equal(mailsTo(ADOPTER.email).length, adopterMails);
  const newer = (await adopter(`/api/messages/${id}?after=${first.data.message.id}`)).data.messages;
  assert.deepEqual(newer.map((m) => m.body), ['We can visit this weekend.', 'Yes! Saturday works.']);
  assert.ok((await owner(`/api/messages/${id}`)).data.conversation.theirReadId >= reply.data.message.id, 'seen');

  // Withdrawing closes the conversation, with an update line in it.
  assert.equal((await adopter(`/api/applications/${id}/withdraw`, { method: 'PUT' })).status, 200);
  const closed = (await owner(`/api/messages/${id}`)).data;
  assert.equal(closed.conversation.open, false);
  assert.equal(closed.messages.at(-1).kind, 'system');
  assert.match(closed.messages.at(-1).body, /withdrew/);
  assert.equal((await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'Wait!' } })).status, 400, 'read-only once closed');
  assert.equal((await owner('/api/messages/unread')).data.unread, 0, 'updates are not counted as unread messages');
});

test('chat: sent, delivered and seen; ignore; block; deleting cancels the request', async () => {
  let res = await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } });
  assert.equal(res.status, 201);
  const id = res.data.application.id;
  const convo = async (c) => (await c(`/api/messages/${id}`)).data.conversation;

  // Sent → Delivered (the owner's page received it) → Seen (they opened it).
  const hello = (await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'Hello again' } })).data.message;
  let c = await convo(adopter);
  assert.ok(c.theirDeliveredId < hello.id, 'sent');
  await owner('/api/messages/unread');
  c = await convo(adopter);
  assert.ok(c.theirDeliveredId >= hello.id && c.theirReadId < hello.id, 'delivered');
  await owner(`/api/messages/${id}`);
  assert.ok((await convo(adopter)).theirReadId >= hello.id, 'seen');

  // Ignoring: messages still arrive, without a count, bell notification or email.
  assert.equal((await owner(`/api/messages/${id}/relation`, { method: 'PUT', json: { kind: 'mute' } })).status, 400);
  assert.equal((await owner(`/api/messages/${id}/relation`, { method: 'PUT', json: { kind: 'ignore' } })).status, 200);
  await store.update('applications', id, { ownerReadAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() }); // owner left the chat
  const bell = (await owner('/api/notifications')).data.unread;
  const mails = mailsTo(OWNER.email).length;
  assert.equal((await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'Are you there?' } })).status, 201);
  assert.equal((await owner('/api/messages/unread')).data.unread, 0, 'not counted');
  const listed = (await owner('/api/messages')).data;
  assert.equal(listed.unread, 0);
  assert.deepEqual([listed.conversations.find((x) => x.id === id).ignored, listed.conversations.find((x) => x.id === id).unread], [true, 1]);
  assert.equal((await owner('/api/notifications')).data.unread, bell, 'no bell notification');
  assert.equal(mailsTo(OWNER.email).length, mails, 'no email');
  assert.equal((await convo(adopter)).blockedByThem, false, 'ignoring is private');
  await owner(`/api/messages/${id}/relation`, { method: 'PUT', json: { kind: 'none' } });
  assert.equal((await owner('/api/messages/unread')).data.unread, 1, 'counted again');

  // Blocking: neither side can write, and no new requests for the owner's pets.
  assert.equal((await owner(`/api/messages/${id}/relation`, { method: 'PUT', json: { kind: 'block' } })).status, 200);
  assert.equal((await adopter(`/api/messages/${id}`, { method: 'POST', json: { body: 'Hello?' } })).status, 403);
  assert.equal((await owner(`/api/messages/${id}`, { method: 'POST', json: { body: 'Bye' } })).status, 403);
  assert.equal((await convo(adopter)).blockedByThem, true);
  assert.equal((await convo(owner)).blocked, true);
  assert.equal((await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).status, 403, 'cannot request their pets');
  await owner(`/api/messages/${id}/relation`, { method: 'PUT', json: { kind: 'none' } });

  // The applicant deletes it: gone for them, request withdrawn, the owner sees why.
  res = await adopter(`/api/messages/${id}`, { method: 'DELETE' });
  assert.deepEqual(res.data, { cancelled: 'withdrawn' });
  assert.equal((await store.get('applications', id)).status, 'withdrawn');
  assert.equal((await adopter(`/api/messages/${id}`)).status, 404);
  assert.equal((await adopter('/api/messages')).data.conversations.some((x) => x.id === id), false);
  const ownerSide = (await owner(`/api/messages/${id}`)).data;
  assert.equal(ownerSide.conversation.open, false);
  assert.match(ownerSide.messages.at(-1).body, /deleted the conversation and withdrew/);

  // The owner deletes a waiting request: declined, and the applicant is told.
  const second = (await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).data.application.id;
  assert.deepEqual((await owner(`/api/messages/${second}`, { method: 'DELETE' })).data, { cancelled: 'rejected' });
  assert.equal((await store.get('applications', second)).status, 'rejected');
  assert.ok((await adopter('/api/notifications')).data.notifications.some((n) => n.type === 'application_rejected' && n.body.includes('closed your request')));
  assert.equal((await adopter(`/api/messages/${second}`)).data.conversation.open, false, 'closed for the applicant');

  // Moving it back to waiting brings the conversation back; an approved one cannot be deleted.
  assert.equal((await owner(`/api/applications/${second}/decision`, { method: 'PUT', json: { status: 'pending' } })).status, 200);
  assert.equal((await owner(`/api/messages/${second}`)).status, 200, 'restored');
  assert.equal((await owner(`/api/applications/${second}/decision`, { method: 'PUT', json: { status: 'approved' } })).status, 200);
  res = await owner(`/api/messages/${second}`, { method: 'DELETE' });
  assert.equal(res.status, 400);
  assert.match(res.data.error, /approved/);
  assert.equal((await adopter(`/api/messages/${second}`, { method: 'DELETE' })).status, 400);
  // Put the pet back as it was for the next tests.
  assert.equal((await owner(`/api/applications/${second}/decision`, { method: 'PUT', json: { status: 'pending' } })).status, 200);
  assert.equal((await adopter(`/api/applications/${second}/withdraw`, { method: 'PUT' })).status, 200);
  assert.equal((await store.get('pets', pet.id)).status, 'available');
});

// ------------------------------------------------------------------ reports
test('reports: three members hide a listing', async () => {
  assert.equal((await owner(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'fake' } })).status, 400, 'not your own listing');
  assert.equal((await adopter(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'boring' } })).status, 400, 'reason must be valid');
  let res = await adopter(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'selling', details: `Asked for money ${TAG}` } });
  assert.deepEqual(res.data, { ok: true, hidden: false });
  assert.equal((await adopter(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'fake' } })).status, 409, 'one report per member');
  assert.equal((await adopter(`/api/pets/${pet.id}`)).data.reported, true);
  await r1(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'fake' } });
  res = await r2(`/api/pets/${pet.id}/report`, { method: 'POST', json: { reason: 'other' } });
  assert.equal(res.data.hidden, true, 'third report hides the listing');

  assert.equal((await guest(`/api/pets/${pet.id}`)).status, 404);
  assert.equal((await guest('/api/pets')).data.pets.some((p) => p.id === pet.id), false);
  assert.equal((await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).status, 404, 'no applications for hidden listings');
  const own = await owner(`/api/pets/${pet.id}`);
  assert.equal(own.status, 200, 'the owner still sees it');
  assert.ok(own.data.pet.hiddenAt);
  assert.ok((await owner('/api/pets?mine=1')).data.pets.find((p) => p.id === pet.id).hiddenAt);
});

// ------------------------------------------------------------------ admin
test('admin: own dashboard, figures, reported listings and members', async () => {
  const res = await adminC('/api/auth/login', { method: 'POST', json: { email: ADMIN.email, password: ADMIN.password } });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.role, 'admin');
  assert.equal((await adminC('/')).location, '/admin/', 'admins always land on the admin dashboard');
  assert.equal((await adminC('/account/')).location, '/admin/');
  assert.equal((await adminC('/login')).location, '/admin/');
  for (const path of ['/admin/', '/admin/reports', '/admin/members']) assert.equal((await adminC(path)).status, 200, path);
  assert.equal((await adminC('/admin/nope')).status, 404);

  const from = new Date(Date.now() - 864e5).toISOString();
  const overview = await adminC(`/api/admin/overview?from=${encodeURIComponent(from)}`);
  assert.equal(overview.status, 200);
  assert.ok(overview.data.posted.some((p) => p.id === pet.id), 'pets posted in the range are listed');
  assert.ok(overview.data.adopted.every((p) => p.adoptedAt >= from), 'adoptions are counted by adoption date');
  assert.ok(overview.data.totals.reportedListings >= 1);
  assert.equal((await adminC('/api/admin/overview?from=2026-02-01&to=2026-01-01')).status, 400, 'start before end');

  // The listing three members reported is waiting; the admin shows it again.
  const listings = await adminC('/api/admin/reports/listings');
  const group = listings.data.groups.find((g) => g.pet.id === pet.id);
  assert.equal(group.reports.length, 3);
  assert.equal(group.owner.email, OWNER.email);
  assert.equal((await adminC(`/api/admin/listings/${pet.id}/restore`, { method: 'POST' })).data.resolved, 3);
  assert.equal((await guest(`/api/pets/${pet.id}`)).status, 200, 'shown again');
  assert.ok(!(await adminC('/api/admin/reports/listings')).data.groups.some((g) => g.pet.id === pet.id), 'no longer waiting');
  assert.ok((await adminC('/api/admin/reports/listings?status=resolved')).data.groups.some((g) => g.pet.id === pet.id), 'kept as reviewed');
});

test('members report members; admins ban and unban them', async () => {
  // From a conversation (the adopter's request) and from a pet's profile.
  assert.equal((await adopter('/api/reports/member', { method: 'POST', json: { applicationId: application.id, reason: 'boring' } })).status, 400, 'reason must be valid');
  assert.equal((await adopter('/api/reports/member', { method: 'POST', json: { applicationId: application.id, reason: 'scam', details: `Asked for a deposit ${TAG}` } })).status, 201);
  assert.equal((await adopter('/api/reports/member', { method: 'POST', json: { applicationId: application.id, reason: 'spam' } })).status, 409, 'one open report per member');
  assert.equal((await adopter(`/api/messages/${application.id}`)).data.conversation.reported, true);
  assert.equal((await owner('/api/reports/member', { method: 'POST', json: { petId: pet.id, reason: 'spam' } })).status, 400, 'not yourself');
  assert.equal((await r1('/api/reports/member', { method: 'POST', json: { petId: pet.id, reason: 'unrelated' } })).status, 201);
  assert.equal((await r1(`/api/pets/${pet.id}`)).data.reportedOwner, true);
  assert.equal((await r1('/api/reports/member', { method: 'POST', json: { applicationId: application.id, reason: 'spam' } })).status, 404, 'only your own conversations');

  const owners = (await adminC('/api/admin/reports/members')).data.groups;
  const group = owners.find((g) => g.member.email === OWNER.email);
  assert.equal(group.reports.length, 2);
  assert.ok(group.reports.some((r) => r.applicationId === application.id));
  const convo = await adminC(`/api/admin/conversations/${application.id}`);
  assert.equal(convo.status, 200, 'the admin can read the reported chat');
  assert.equal(convo.data.messages[0].role, 'applicant', 'it opens with the request');
  assert.equal((await owner('/api/admin/reports/members')).status, 404, 'members cannot');

  // Ban: a reason is required; the owner is logged out and cannot log in.
  const ownerId = group.member.id;
  const waiting = (await adopter('/api/applications', { method: 'POST', json: { ...APPLY, petId: pet.id } })).data.application.id;
  assert.equal((await adminC(`/api/admin/members/${ownerId}/ban`, { method: 'PUT', json: { reason: '' } })).status, 400);
  assert.equal((await adminC(`/api/admin/members/${ownerId}/ban`, { method: 'PUT', json: { reason: `Scam ${TAG}` } })).status, 200);
  // Supabase Auth refuses the session at once. Whatever the open page asks for
  // next (here a public list), the answer says the account is suspended and why.
  const ended = await owner('/api/pets?mine=1');
  assert.match(decodeURIComponent(ended.headers.get('x-account-suspended') || ''), /suspended.*Scam/, 'the page is told why the session ended');
  assert.deepEqual((await owner('/api/auth/me')).data, { user: null }, 'and the session cookies are gone');
  const login = await owner('/api/auth/login', { method: 'POST', json: { email: OWNER.email, password: OWNER.password } });
  assert.equal(login.status, 403);
  assert.equal(login.data.banned, true);
  assert.match(login.data.error, /suspended.*Scam/);
  assert.equal((await guest(`/api/pets/${pet.id}`)).status, 404, 'their listings are hidden');
  assert.ok(!(await guest('/api/pets')).data.pets.some((p) => p.id === pet.id));
  assert.equal((await store.get('applications', waiting)).status, 'rejected', 'requests for their pets are closed');
  assert.equal((await adopter(`/api/messages/${waiting}`)).data.conversation.suspended, true, 'the chat says so');
  assert.ok(!(await adminC('/api/admin/reports/members')).data.groups.some((g) => g.member.id === ownerId), 'their reports are resolved');
  assert.ok((await adminC('/api/admin/members?status=banned')).data.members.some((m) => m.id === ownerId));
  assert.equal((await adminC(`/api/admin/members/${adminId}/ban`, { method: 'PUT', json: { reason: 'Nope' } })).status, 404, 'admins cannot be banned');

  // Unban: they log in again and their listings are back.
  assert.equal((await adminC(`/api/admin/members/${ownerId}/unban`, { method: 'PUT' })).status, 200);
  await logIn(owner, OWNER);
  assert.equal((await guest(`/api/pets/${pet.id}`)).status, 200);
});

test('admins view any post and delete it; the owner is told the reason', async () => {
  const post = async (name) => {
    const out = (await owner('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `${name} ${TAG}`, description: `Buy now ${TAG}` }) })).data.pet;
    created.petIds.push(out.id);
    return out;
  };
  const spam = await post('Spam');
  const waiting = await r1('/api/applications', { method: 'POST', json: { ...APPLY, petId: spam.id } });
  assert.equal(waiting.status, 201);

  const view = await adminC(`/api/admin/listings/${spam.id}`);
  assert.equal(view.status, 200);
  assert.equal(view.data.pet.description, `Buy now ${TAG}`);
  assert.equal(view.data.owner.email, OWNER.email);
  assert.equal(view.data.requests, 1);
  assert.equal((await owner(`/api/admin/listings/${spam.id}`)).status, 404, 'members cannot use the admin API');

  const remove = (c, id, reason) => c(`/api/admin/listings/${id}/remove`, { method: 'POST', json: { reason } });
  assert.equal((await remove(owner, spam.id, 'Mine')).status, 404);
  assert.equal((await remove(adminC, spam.id, ' ')).status, 400, 'a reason is required');
  assert.ok(await store.get('pets', spam.id), 'so the post is still there');

  assert.equal((await remove(adminC, spam.id, 'Spam or repeated post')).status, 200);
  assert.equal(await store.get('pets', spam.id), null);
  assert.equal((await remove(adminC, spam.id, 'Spam or repeated post')).status, 404, 'already gone');
  const told = (await owner('/api/notifications')).data.notifications.filter((n) => n.title === `Your post for ${spam.name} was deleted`);
  assert.equal(told.length, 1, 'told once');
  assert.match(told[0].body, /Reason: Spam or repeated post\./);
  const email = mailsTo(OWNER.email).find((m) => m.subject === told[0].title);
  assert.match(email.text, /Reason: Spam or repeated post\./, 'and by email');
  assert.ok((await r1('/api/notifications')).data.notifications.some((n) => n.title.includes(spam.name)), 'the waiting applicant is told too');

  // The longest name and reason still fit in the notification.
  const long = await post('L'.repeat(80 - TAG.length - 1));
  assert.equal(long.name.length, 80);
  assert.equal((await remove(adminC, long.id, 'x'.repeat(400))).status, 200);
  const last = (await owner('/api/notifications')).data.notifications[0];
  assert.ok(last.title.includes(long.name) && last.body.includes('x'.repeat(300)) && last.body.endsWith('posting again.'));
});

// ------------------------------------------------------------------ profile and security
test('profile: names and mobile numbers are checked and formatted', async () => {
  let res = await adopter('/api/auth/profile', { method: 'PUT', json: { name: `  QA   Renamed ${NAME_TAG} `, phone: '+63 917-333-4444', address: 'Bulacan' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.user.name, `QA Renamed ${NAME_TAG}`, 'extra spaces removed');
  assert.equal(res.data.user.phone, '0917 333 4444', 'mobile number saved in one format');
  assert.equal((await adopter('/api/auth/profile', { method: 'PUT', json: { name: 'R2-D2' } })).status, 400);
  assert.equal((await adopter('/api/auth/profile', { method: 'PUT', json: { phone: 'call me' } })).status, 400);
  assert.equal((await adopter('/api/auth/me')).data.user.name, `QA Renamed ${NAME_TAG}`, 'rejected changes were not saved');
});

test('walkthrough: shown to new members until they finish or skip it', async () => {
  assert.equal((await adopter('/api/auth/me')).data.user.tourDoneAt, null, 'a new member has not seen it');
  assert.equal((await guest('/api/auth/tour', { method: 'PUT' })).status, 401);
  assert.equal((await adopter('/api/auth/tour', { method: 'PUT' })).status, 200);
  const done = (await adopter('/api/auth/me')).data.user.tourDoneAt;
  assert.ok(done, 'saved on the account, so other devices skip it too');
  assert.equal((await adopter('/api/auth/tour', { method: 'PUT' })).status, 200);
  assert.equal((await adopter('/api/auth/me')).data.user.tourDoneAt, done, 'replaying it changes nothing');
});

test('profile picture: upload, shown to others, replace and remove', async () => {
  assert.equal((await guest('/api/auth/avatar', { method: 'PUT', form: pngForm('avatar', 'me.png') })).status, 401);
  assert.equal((await owner('/api/auth/avatar', { method: 'PUT', form: new FormData() })).status, 400, 'a photo is required');
  const text = new FormData(); text.append('avatar', new Blob(['hello'], { type: 'text/plain' }), 'me.txt');
  assert.equal((await owner('/api/auth/avatar', { method: 'PUT', form: text })).status, 400, 'images only');

  let res = await owner('/api/auth/avatar', { method: 'PUT', form: pngForm('avatar', 'me.png') });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const first = res.data.user.avatar;
  assert.match(first, /\/storage\/v1\/object\/public\/pet-photos\/avatars\/.+\.png$/);
  assert.equal((await fetch(first)).status, 200, 'publicly readable');
  assert.equal((await owner('/api/auth/me')).data.user.avatar, first);
  assert.equal((await owner(`/api/pets/${pet.id}`)).data.owner.avatar, first, 'shown on the owner card of their pets');

  res = await owner('/api/auth/avatar', { method: 'PUT', form: pngForm('avatar', 'me2.png') });
  assert.notEqual(res.data.user.avatar, first);
  assert.equal(await inStorage(first), false, 'the old picture is deleted when replaced');

  const second = res.data.user.avatar;
  res = await owner('/api/auth/avatar', { method: 'DELETE' });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.avatar, null);
  assert.equal(await inStorage(second), false, 'and when removed');
  assert.equal((await owner(`/api/pets/${pet.id}`)).data.owner.avatar, null);
});

test('change password and log in with it', async () => {
  assert.equal((await adopter('/api/auth/password', { method: 'PUT', json: { currentPassword: 'wrong', newPassword: 'new-pass-123' } })).status, 400);
  assert.equal((await adopter('/api/auth/password', { method: 'PUT', json: { currentPassword: ADOPTER.password, newPassword: 'new-pass-123' } })).status, 200);
  assert.equal((await adopter('/api/auth/me')).data.user?.email, ADOPTER.email, 'still logged in after changing password');
  const fresh = client();
  assert.equal((await fresh('/api/auth/login', { method: 'POST', json: { email: ADOPTER.email, password: 'new-pass-123' } })).status, 200);
  assert.equal((await fresh('/api/auth/login', { method: 'POST', json: { email: ADOPTER.email, password: ADOPTER.password } })).status, 401);
});

test('forgot password: reset code, new password, logged in', async () => {
  const forgot = (email) => guest('/api/auth/forgot-password', { method: 'POST', json: { email } });
  const browser = client(); // the device where the member resets the password
  const reset = (body) => browser('/api/auth/reset-password', { method: 'POST', json: { email: ADOPTER.email, ...body } });
  assert.equal((await forgot('not-an-email')).status, 400);
  // An address with no account: same answer, and nothing is sent.
  assert.deepEqual((await forgot(`${TAG}-nobody@furever.local`)).data, { ok: true, retryAfter: 60 });
  assert.equal(mailsTo(`${TAG}-nobody@furever.local`).length, 0);

  assert.deepEqual((await forgot(ADOPTER.email.toUpperCase())).data, { ok: true, retryAfter: 60 }, 'email is not case-sensitive');
  assert.equal(mailsTo(ADOPTER.email).at(-1).subject, 'Reset your FurEver Found password');
  const code = lastCode(ADOPTER.email);
  const wrong = code === '000000' ? '111111' : '000000';

  assert.equal((await reset({ code, password: '123' })).status, 400, 'short password, checked before the code');
  assert.equal((await reset({ code: wrong, password: 'reset-pass-123' })).data.codeError, 'invalid');
  const done = await reset({ code, password: 'reset-pass-123' });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal((await browser('/api/auth/me')).data.user?.email, ADOPTER.email, 'logged in with the new password');
  assert.equal((await reset({ code, password: 'other-pass-123' })).data.codeError, 'expired', 'a reset code works once');
  assert.equal((await client()('/api/auth/login', { method: 'POST', json: { email: ADOPTER.email, password: 'new-pass-123' } })).status, 401, 'old password no longer works');
  assert.equal((await store.list('emailCodes', { email: ADOPTER.email })).length, 0, 'codes deleted after the reset');
  await logIn(adopter, { email: ADOPTER.email, password: 'reset-pass-123' }); // later tests use the adopter client
});

test('forgot password also confirms an email that was never confirmed', async () => {
  const email = `${TAG}-forgot@furever.local`;
  const c = client();
  assert.equal((await c('/api/auth/register', { method: 'POST', json: { ...member('forgot', 'QA Forgetful'), email } })).status, 201);
  const [profile] = await store.list('users', { email });
  created.userIds.push(profile.id);
  await guest('/api/auth/forgot-password', { method: 'POST', json: { email } });
  assert.equal(mailsTo(email).at(-1).subject, 'Reset your FurEver Found password');
  const res = await c('/api/auth/reset-password', { method: 'POST', json: { email, code: lastCode(email), password: 'owner-pass-123' } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal((await c('/api/auth/me')).data.user?.email, email, 'logged in');
  assert.equal(await accounts.isEmailConfirmed(profile.id), true, 'the reset code proved the email');
});

test('delete account removes the member and their data', async () => {
  const res = await r2('/api/pets', { method: 'POST', form: petForm({ ...PET, name: `Gone ${TAG}` }, { blob: new Blob([PNG], { type: 'image/png' }), name: 'gone.png' }) });
  assert.equal(res.status, 201);
  const photo = res.data.pet.photo;
  const { avatar } = (await r2('/api/auth/avatar', { method: 'PUT', form: pngForm('avatar', 'r2.png') })).data.user;
  assert.ok(avatar && (await inStorage(avatar)));
  assert.equal((await r2('/api/auth/account', { method: 'DELETE', json: { password: 'wrong' } })).status, 400);
  assert.equal((await r2('/api/auth/account', { method: 'DELETE', json: { password: R2.password } })).status, 200);
  assert.deepEqual((await r2('/api/auth/me')).data, { user: null });
  assert.equal(await store.get('pets', res.data.pet.id), null, 'listings deleted with the account');
  assert.equal(await inStorage(photo), false, 'their photos deleted from storage');
  assert.equal(await inStorage(avatar), false, 'and their profile picture');
  assert.equal((await r2('/api/auth/login', { method: 'POST', json: { email: R2.email, password: R2.password } })).status, 401);
});

test('owner removes the photo, then the listing', async () => {
  const photo = (await store.get('pets', pet.id)).photo;
  assert.equal(await inStorage(photo), true);
  let res = await owner(`/api/pets/${pet.id}`, { method: 'PUT', json: { removePhoto: true } });
  assert.equal(res.data.pet.photo, null);
  assert.equal(await inStorage(photo), false, 'old photo deleted from storage');
  res = await owner(`/api/pets/${pet.id}`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  assert.equal((await owner(`/api/pets/${pet.id}`)).status, 404);
  assert.equal((await adopter('/api/applications/mine')).data.applications.length, 0, 'applications deleted with the pet');
});

test('log out ends the session', async () => {
  assert.equal((await adopter('/api/auth/logout', { method: 'POST' })).status, 200);
  assert.deepEqual((await adopter('/api/auth/me')).data, { user: null });
  assert.match((await adopter('/account/')).location, /^\/login/);
});
