// Data layer on Supabase (PostgreSQL). The rest of the app uses camelCase field
// names (ageMonths, userId); the database uses snake_case (age_months, user_id).
// This module converts between the two, so the API code stays simple.
const { admin } = require('../lib/supabase');

// The app calls the accounts table "users"; in Supabase it is public.profiles
// (linked to Supabase Auth's auth.users).
const TABLES = { users: 'profiles', pets: 'pets', applications: 'applications', reports: 'reports', userReports: 'user_reports', emailCodes: 'email_codes', notifications: 'notifications', messages: 'messages', userBlocks: 'user_blocks', logs: 'logs' };

// Whitelisted columns per table. Only these are ever written, so extra fields
// (for example computed "healthChecklist") never reach the database.
const COLUMNS = {
  users: ['id', 'name', 'email', 'phone', 'address', 'preferences', 'emailNotifications', 'avatar', 'messagesCheckedAt', 'role', 'bannedAt', 'banReason', 'tourDoneAt', 'createdAt'],
  pets: ['ownerId', 'name', 'species', 'breed', 'sex', 'ageMonths', 'size', 'color', 'energy', 'temperament',
    'goodWithKids', 'goodWithDogs', 'goodWithCats', 'needsYard', 'aloneTolerance', 'training',
    'specialNeeds', 'specialNeedsNotes', 'healthStatus', 'vaccinated', 'dewormed', 'neutered',
    'status', 'location', 'description', 'photo', 'views', 'hiddenAt', 'adoptedAt', 'createdAt', 'updatedAt'],
  applications: ['userId', 'petId', 'phone', 'address', 'reason', 'homeVisitOk', 'matchScore',
    'status', 'ownerNote', 'createdAt', 'updatedAt', 'applicantReadId', 'ownerReadId', 'applicantReadAt', 'ownerReadAt',
    'applicantDeletedAt', 'ownerDeletedAt'],
  reports: ['petId', 'reporterId', 'reason', 'details', 'resolvedAt', 'resolution', 'createdAt'],
  userReports: ['targetId', 'reporterId', 'applicationId', 'petId', 'reason', 'details', 'resolvedAt', 'resolution', 'createdAt'],
  emailCodes: ['email', 'purpose', 'codeHash', 'attempts', 'expiresAt', 'createdAt'],
  notifications: ['userId', 'type', 'title', 'body', 'link', 'readAt', 'createdAt'],
  messages: ['applicationId', 'senderId', 'kind', 'body', 'createdAt'],
  userBlocks: ['userId', 'targetId', 'kind', 'createdAt'],
  logs: ['userId', 'action', 'details', 'createdAt'],
};
const TIMESTAMP_COLS = new Set(['created_at', 'updated_at', 'hidden_at', 'expires_at', 'read_at',
  'applicant_read_at', 'owner_read_at', 'last_at', 'applicant_deleted_at', 'owner_deleted_at', 'messages_checked_at',
  'banned_at', 'adopted_at', 'resolved_at', 'tour_done_at']);
const PAGE = 1000; // Supabase returns at most 1000 rows per request

const toSnake = (s) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const toCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertTable(table) {
  if (!TABLES[table]) throw new Error('Unknown table ' + table);
}

// Accounts use UUIDs (from Supabase Auth); every other table uses numbers.
function validId(table, id) {
  return table === 'users' ? UUID_RE.test(String(id)) : /^\d{1,15}$/.test(String(id));
}

function toDb(table, obj) {
  const row = {};
  for (const col of COLUMNS[table]) if (obj[col] !== undefined) row[toSnake(col)] = obj[col];
  return row;
}

function fromDb(row) {
  if (!row) return null;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    // Same ISO format the app has always used ("2026-01-31T08:00:00.000Z").
    out[toCamel(k)] = TIMESTAMP_COLS.has(k) && v ? new Date(v).toISOString() : v;
  }
  return out;
}

function check(table, { data, error }) {
  if (error) throw new Error(`Database error (${TABLES[table]}): ${error.message}`);
  return data;
}

const db = (table) => admin().from(TABLES[table]);

// where: { column: value } filters; a value of null matches empty columns and
// an array matches any of its values (an empty array matches nothing). An
// object compares instead: { notNull: true } matches filled-in columns, and
// { gte, lt } a range (both optional), e.g. createdAt: { gte: from, lt: to }.
const matchesNothing = (where) => Object.values(where).some((v) => Array.isArray(v) && !v.length);
function filter(q, table, where) {
  for (const [k, v] of Object.entries(where)) {
    if (k !== 'id' && !COLUMNS[table].includes(k)) throw new Error(`Unknown column ${table}.${k}`);
    const col = toSnake(k);
    if (v === null) q = q.is(col, null);
    else if (Array.isArray(v)) q = q.in(col, v);
    else if (typeof v === 'object') {
      if (v.notNull) q = q.not(col, 'is', null);
      if (v.gte !== undefined) q = q.gte(col, v.gte);
      if (v.lt !== undefined) q = q.lt(col, v.lt);
    } else q = q.eq(col, v);
  }
  return q;
}

async function list(table, where = {}) {
  assertTable(table);
  if (matchesNothing(where)) return [];
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = filter(db(table).select('*'), table, where);
    if (table === 'users') q = q.order('created_at');
    const page = check(table, await q.order('id').range(from, from + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows.map(fromDb);
}

// The newest `limit` rows matching `where`, newest first.
async function recent(table, where = {}, limit = 20) {
  assertTable(table);
  if (matchesNothing(where)) return [];
  const q = filter(db(table).select('*'), table, where);
  return check(table, await q.order('id', { ascending: false }).limit(limit)).map(fromDb);
}

async function get(table, id) {
  assertTable(table);
  if (!validId(table, id)) return null;
  return fromDb(check(table, await db(table).select('*').eq('id', id).maybeSingle()));
}

async function insert(table, obj) {
  assertTable(table);
  return fromDb(check(table, await db(table).insert(toDb(table, obj)).select().single()));
}

async function update(table, id, patch) {
  assertTable(table);
  if (!validId(table, id)) return null;
  const row = toDb(table, patch);
  delete row.id;
  if (!Object.keys(row).length) return get(table, id);
  return fromDb(check(table, await db(table).update(row).eq('id', id).select().maybeSingle()));
}

async function remove(table, id) {
  assertTable(table);
  if (!validId(table, id)) return false;
  return check(table, await db(table).delete().eq('id', id).select('id')).length > 0;
}

// Updates the rows matching `where` (at least one filter is required) and
// returns how many changed.
async function updateWhere(table, where, patch) {
  assertTable(table);
  if (!Object.keys(where).length) throw new Error('updateWhere needs at least one filter');
  if (matchesNothing(where)) return 0;
  const row = toDb(table, patch);
  delete row.id;
  return check(table, await filter(db(table).update(row), table, where).select('id')).length;
}

// Deletes the rows matching `where` (at least one filter is required).
async function removeWhere(table, where) {
  assertTable(table);
  if (!Object.keys(where).length) throw new Error('removeWhere needs at least one filter');
  if (matchesNothing(where)) return 0;
  return check(table, await filter(db(table).delete(), table, where).select('id')).length;
}

async function count(table, where = {}) {
  assertTable(table);
  if (matchesNothing(where)) return 0;
  const { count: n, error, status } = await filter(db(table).select('*', { count: 'exact', head: true }), table, where);
  // A HEAD request has no body, so a failure can arrive with only a status code.
  if (error || status >= 400 || n == null) {
    throw new Error(`Database error (${TABLES[table]}): ${error?.message || `HTTP ${status}`}. Check SUPABASE_URL and that database/schema.sql was run.`);
  }
  return n;
}

// The highest id among the rows matching `where`, or 0 when there are none.
async function lastId(table, where = {}) {
  assertTable(table);
  if (matchesNothing(where)) return 0;
  const rows = check(table, await filter(db(table).select('id'), table, where).order('id', { ascending: false }).limit(1));
  return rows[0]?.id ?? 0;
}

// Calls a database function from database/schema.sql (camelCase rows back).
async function rpc(fn, args) {
  const { data, error } = await admin().rpc(fn, args);
  if (error) throw new Error(`Database error (${fn}): ${error.message}`);
  return (data || []).map(fromDb);
}

// Deletes every row of a table (used by the reset script only).
async function clear(table) {
  assertTable(table);
  check(table, await db(table).delete().not('id', 'is', null));
}

module.exports = { list, recent, get, insert, update, updateWhere, remove, removeWhere, count, lastId, rpc, clear };
