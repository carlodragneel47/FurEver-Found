// Chat between an applicant and the member who posted the pet. Every adoption
// request is one conversation: it opens with the applicant's reason for
// adopting, then the messages both sides send, and short "system" lines when
// the request is approved, declined or withdrawn.
//
// New messages reach the other person in three ways:
//   1. the unread count on Messages in the top bar (and a toast on other pages)
//   2. one notification under the bell per conversation, until they read it
//   3. one email per conversation, only if the message is still unread a few
//      minutes later (and they have not turned notification emails off)
//
// Each message you send shows as Sent (saved), Delivered (their open page has
// received it) or Seen (they opened the conversation).
//
// A member can ignore someone (their messages arrive without any notification
// or unread count) or block them (they can no longer message the member or
// request the member's pets). Deleting a conversation hides it for the member
// who deleted it and cancels the request if it was still waiting.
const config = require('../config');
const store = require('../db/store');
const HttpError = require('../lib/http-error');
const listings = require('./listings');
const { notify, declined, emailOne, inBackground } = require('./notifications');

const OPEN = ['pending', 'approved']; // declined or withdrawn requests are read-only
const ACTIVE_MS = 2 * 60 * 1000;      // read in the last 2 minutes: they are in the chat now
const MAX_LENGTH = 2000;

const now = () => new Date().toISOString();
const chatLink = (applicationId) => `/account/messages?c=${applicationId}`;
const other = (role) => (role === 'owner' ? 'applicant' : 'owner');
const snippet = (text, n = 120) => (text.length > n ? text.slice(0, n - 1).trimEnd() + '…' : text);

// ------------------------------------------------------------------ block and ignore
// What `userId` set for `targetId`: 'block', 'ignore' or null.
async function relation(userId, targetId) {
  const [row] = await store.list('userBlocks', { userId, targetId });
  return row?.kind || null;
}

async function setRelation(userId, targetId, kind) {
  await store.removeWhere('userBlocks', { userId, targetId });
  if (kind) await store.insert('userBlocks', { userId, targetId, kind, createdAt: now() });
}

// Has the owner of a pet blocked this member? (They cannot request it.)
const isBlockedBy = async (ownerId, userId) => (await relation(ownerId, userId)) === 'block';

// ------------------------------------------------------------------ conversations
// The conversation of an adoption request, or null when the member is not one
// of its two people. role: 'owner' or 'applicant'; deleted: they deleted it.
async function open(applicationId, userId) {
  const app = await store.get('applications', applicationId);
  const pet = app && (await store.get('pets', app.petId));
  if (!app || !pet) return null;
  const role = app.userId === userId ? 'applicant' : pet.ownerId === userId ? 'owner' : null;
  if (!role) return null;
  return { app, pet, role, otherId: role === 'owner' ? app.userId : pet.ownerId, deleted: Boolean(app[`${role}DeletedAt`]) };
}

// What each side sees of the other: an owner sees the applicant's full name
// (as on Adoption Requests); an applicant sees the owner's short name.
const personFor = (role, profile) => (profile
  ? { name: role === 'owner' ? profile.name : listings.shortName(profile.name), avatar: profile.avatar || null }
  : { name: 'Deleted account', avatar: null });

// Records what happened to the request in the conversation. Never throws.
async function systemMessage(applicationId, senderId, body) {
  try {
    await store.insert('messages', { applicationId, senderId, kind: 'system', body: snippet(body, MAX_LENGTH), createdAt: now() });
  } catch (err) {
    console.error('Saving a chat update failed:', err.message);
  }
}

// The member's page has just received their messages: what they were sent
// until now counts as delivered.
const touchDelivered = (userId) => store.update('users', userId, { messagesCheckedAt: now() }).catch(() => {});

// The member has seen the conversation up to message `upToId`: moves their
// read marker and clears the bell notification for it.
async function markRead({ app, role }, userId, upToId) {
  const readId = app[`${role}ReadId`] || 0;
  const readAt = app[`${role}ReadAt`];
  const patch = {};
  if (upToId > readId) patch[`${role}ReadId`] = upToId;
  // Written at most every 30 seconds while the chat stays open.
  if (patch[`${role}ReadId`] || !readAt || Date.now() - Date.parse(readAt) > 30_000) patch[`${role}ReadAt`] = now();
  if (Object.keys(patch).length) await store.update('applications', app.id, patch);
  if (patch[`${role}ReadId`]) {
    await store.updateWhere('notifications', { userId, link: chatLink(app.id), readAt: null }, { readAt: now() });
  }
}

// Emails the other person if the message is still unread after the delay.
function emailIfUnread(req, applicationId, role, messageId, notice, inChat) {
  const check = async () => {
    const app = await store.get('applications', applicationId).catch(() => null);
    if (app && (app[`${role}ReadId`] || 0) < messageId) await emailOne(req, notice);
  };
  const delay = config.messages.emailDelaySeconds * 1000;
  // A serverless function cannot wait minutes, so there it is decided at once:
  // no email while they have the chat open.
  if (config.serverless || !delay) return inChat ? undefined : inBackground(check);
  setTimeout(() => check().catch(() => {}), delay).unref();
}

// Why the member cannot send in this conversation ({ status, message }), or
// null when they can: 400 for a closed request, 403 for a block.
async function cannotSend(convo, profile) {
  if (!OPEN.includes(convo.app.status)) {
    return { status: 400, message: `This request was ${convo.app.status === 'withdrawn' ? 'withdrawn' : 'declined'}, so the conversation is closed` };
  }
  const [mine, theirs, person] = await Promise.all([relation(profile.id, convo.otherId), relation(convo.otherId, profile.id), store.get('users', convo.otherId)]);
  if (person?.bannedAt) return { status: 403, message: 'This member\'s account has been suspended, so the conversation is closed.' };
  if (mine === 'block') return { status: 403, message: 'You blocked this member. Unblock them to send messages.' };
  if (theirs === 'block') return { status: 403, message: 'You can no longer reply to this conversation.' };
  return null;
}

async function send(req, convo, text) {
  const { app, pet, role, otherId } = convo;
  const message = await store.insert('messages', { applicationId: app.id, senderId: req.user.id, kind: 'text', body: text, createdAt: now() });
  await markRead(convo, req.user.id, message.id); // you have seen your own message

  // Someone who ignores you gets your messages without being notified.
  if ((await relation(otherId, req.user.id)) === 'ignore') return message;

  // Only the first unread message of a conversation notifies: someone sending
  // five quick messages gives the other person one notification, not five.
  const otherRole = other(role);
  const theirReadId = app[`${otherRole}ReadId`] || 0;
  const mine = await store.list('messages', { applicationId: app.id, kind: 'text', senderId: req.user.id });
  if (mine.some((m) => m.id > theirReadId && m.id < message.id)) return message;

  const from = listings.shortName(req.profile.name);
  const notice = {
    userId: otherId,
    type: 'message_new',
    title: `New message from ${from} about ${pet.name}`,
    body: `${from} wrote: "${snippet(text)}"`,
    link: chatLink(app.id),
  };
  const theirReadAt = app[`${otherRole}ReadAt`];
  const inChat = theirReadAt && Date.now() - Date.parse(theirReadAt) < ACTIVE_MS;
  if (!inChat) await notify(req, [notice], { email: false });
  await emailIfUnread(req, app.id, otherRole, message.id, notice, inChat);
  return message;
}

// Who the member blocked or ignores: Map of member id → 'block' | 'ignore'.
async function relationsOf(userId) {
  return new Map((await store.list('userBlocks', { userId })).map((r) => [r.targetId, r.kind]));
}

// The member's conversations, newest activity first, with unread counts.
async function list(userId) {
  const [rows, rel] = await Promise.all([store.rpc('conversation_summaries', { uid: userId }), relationsOf(userId)]);
  await touchDelivered(userId);
  if (!rows.length) return [];
  const apps = await store.list('applications', { id: rows.map((r) => r.applicationId) });
  const pets = await store.list('pets', { id: [...new Set(apps.map((a) => a.petId))] });
  const people = await store.list('users', { id: [...new Set([...apps.map((a) => a.userId), ...pets.map((p) => p.ownerId)])] });
  return rows.map((r) => {
    const app = apps.find((a) => a.id === r.applicationId);
    const pet = app && pets.find((p) => p.id === app.petId);
    if (!pet) return null;
    const role = app.userId === userId ? 'applicant' : 'owner';
    if (app[`${role}DeletedAt`]) return null; // deleted by this member
    const otherId = role === 'owner' ? app.userId : pet.ownerId;
    // Before anyone writes, the conversation's opening is the applicant's reason.
    const last = r.lastId
      ? { body: r.lastBody, kind: r.lastKind, mine: r.lastSender === userId, at: r.lastAt }
      : { body: app.reason, kind: 'text', mine: role === 'applicant', at: app.createdAt };
    return {
      id: app.id,
      role,
      status: app.status,
      open: OPEN.includes(app.status),
      pet: { id: pet.id, name: pet.name, photo: pet.photo, species: pet.species, status: pet.status },
      with: personFor(role, people.find((u) => u.id === otherId)),
      last: { ...last, body: snippet(last.body) },
      unread: Number(r.unread) || 0,
      ignored: rel.get(otherId) === 'ignore',
      blocked: rel.get(otherId) === 'block',
    };
  }).filter(Boolean).sort((a, b) => Date.parse(b.last.at) - Date.parse(a.last.at));
}

// The number of unread messages (not counting people the member ignores or
// blocked), and the newest conversation with some, for the toast.
async function unread(userId) {
  const [rows, rel] = await Promise.all([store.rpc('conversation_summaries', { uid: userId }), relationsOf(userId)]);
  await touchDelivered(userId);
  let waiting = rows.filter((r) => Number(r.unread) > 0);
  if (waiting.length && rel.size) {
    const apps = await store.list('applications', { id: waiting.map((r) => r.applicationId) });
    const pets = await store.list('pets', { id: [...new Set(apps.map((a) => a.petId))] });
    waiting = waiting.filter((r) => {
      const app = apps.find((a) => a.id === r.applicationId);
      const pet = app && pets.find((p) => p.id === app.petId);
      return pet && !rel.has(app.userId === userId ? pet.ownerId : app.userId);
    });
  }
  const total = waiting.reduce((n, r) => n + Number(r.unread), 0);
  if (!total) return { unread: 0, latest: null };
  const newest = waiting.sort((a, b) => b.lastId - a.lastId)[0];
  const convo = await open(newest.applicationId, userId);
  const last = convo && (await store.get('messages', newest.lastId));
  const from = last && (await store.get('users', last.senderId));
  return {
    unread: total,
    latest: convo ? { conversation: newest.applicationId, messageId: newest.lastId, from: personFor(convo.role, from).name, pet: convo.pet.name } : null,
  };
}

// One conversation: the request it belongs to, and its messages after `after`.
async function thread(convo, profile, after = 0) {
  const { app, pet, role, otherId } = convo;
  const userId = profile.id;
  const [messages, person, mine, theirs, reported] = await Promise.all([
    store.list('messages', { applicationId: app.id }),
    store.get('users', otherId),
    relation(userId, otherId),
    relation(otherId, userId),
    store.count('userReports', { targetId: otherId, reporterId: userId, resolvedAt: null }),
  ]);
  const latest = messages.length ? messages[messages.length - 1].id : 0;
  await Promise.all([markRead(convo, userId, latest), touchDelivered(userId)]);
  // Your messages sent before the other person's page last checked for new
  // ones have reached them.
  const checked = person?.messagesCheckedAt ? Date.parse(person.messagesCheckedAt) : 0;
  const delivered = messages.filter((m) => m.senderId === userId && Date.parse(m.createdAt) <= checked).at(-1)?.id || 0;
  const theirReadId = app[`${other(role)}ReadId`] || 0;
  return {
    conversation: {
      id: app.id,
      role,
      status: app.status,
      open: OPEN.includes(app.status),
      matchScore: app.matchScore,
      reason: app.reason,
      createdAt: app.createdAt,
      pet: listings.forViewer(pet, userId),
      with: personFor(role, person),
      theirReadId,
      theirDeliveredId: Math.max(delivered, theirReadId),
      ignored: mine === 'ignore',
      blocked: mine === 'block',
      // Only a block is shown to the other person; ignoring is private.
      blockedByThem: theirs === 'block',
      // The other person was banned by an admin: the chat is read-only.
      suspended: Boolean(person?.bannedAt),
      // You reported them and the admin has not reviewed it yet.
      reported: reported > 0,
    },
    messages: messages.filter((m) => m.id > after).map((m) => ({ id: m.id, kind: m.kind, body: m.body, createdAt: m.createdAt, mine: m.senderId === userId })),
  };
}

// Deletes the conversation for this member. A request still waiting is
// cancelled: withdrawn when the applicant deletes it, declined when the owner
// does. An approved adoption cannot be deleted this way.
async function remove(req, convo) {
  const { app, pet, role } = convo;
  if (app.status === 'approved') {
    throw new HttpError(400, role === 'owner'
      ? `You approved this adoption, so the conversation cannot be deleted. If ${pet.name} is not going to this adopter, move the request back to waiting on Adoption Requests first.`
      : `The owner approved this adoption, so the conversation cannot be deleted. If you are no longer adopting ${pet.name}, ask the owner to undo the approval first.`);
  }
  const messages = await store.list('messages', { applicationId: app.id });
  const cancel = app.status === 'pending';
  const patch = { [`${role}DeletedAt`]: now(), [`${role}ReadId`]: Math.max(app[`${role}ReadId`] || 0, messages.at(-1)?.id || 0) };
  if (cancel) {
    Object.assign(patch, role === 'applicant'
      ? { status: 'withdrawn', updatedAt: now() }
      : { status: 'rejected', ownerNote: 'The owner closed this request.', updatedAt: now() });
  }
  await store.update('applications', app.id, patch);
  await store.updateWhere('notifications', { userId: req.user.id, link: chatLink(app.id), readAt: null }, { readAt: now() });
  if (cancel) {
    const name = listings.shortName(req.profile.name);
    await systemMessage(app.id, req.user.id, role === 'applicant'
      ? `${name} deleted the conversation and withdrew this adoption request.`
      : `${name} deleted the conversation and declined this adoption request.`);
    if (role === 'owner') await notify(req, [declined(app.userId, pet, `${name} closed your request for ${pet.name}.`)]);
  }
  return { cancelled: cancel ? patch.status : null };
}

module.exports = {
  OPEN, MAX_LENGTH, open, send, list, unread, thread, remove, systemMessage, chatLink,
  relation, setRelation, isBlockedBy, cannotSend,
};
