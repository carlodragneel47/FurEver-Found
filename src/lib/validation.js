// Input validation shared by the API routes. Every value from the browser is
// checked here before it reaches the database.
const HttpError = require('./http-error');

const ENUMS = {
  species: ['dog', 'cat'],
  sex: ['male', 'female'],
  size: ['small', 'medium', 'large'],
  energy: ['low', 'moderate', 'high'],
  yesNo: ['yes', 'no', 'unknown'],
  aloneTolerance: ['low', 'medium', 'high'],
  training: ['none', 'basic', 'trained'],
  healthStatus: ['healthy', 'recovering', 'under_treatment'],
  status: ['available', 'adopted'],
  reportReason: ['selling', 'fake', 'mistreatment', 'inappropriate', 'unrelated', 'other'],
  memberReportReason: ['harassment', 'scam', 'spam', 'unrelated', 'fake', 'other'],
  temperament: ['friendly', 'calm', 'playful', 'shy', 'gentle', 'independent', 'protective', 'affectionate', 'curious'],
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 6;

// A person's name: letters in any language (ñ, é ...), spaces, periods,
// hyphens and apostrophes, at least 2 characters. Same rule as the forms
// (public/js/core/validate.js).
const PERSON_NAME_RE = /^[\p{L}][\p{L}\p{M} .'-]+$/u;
// A Philippine mobile number: 09XXXXXXXXX, 639XXXXXXXXX or +639XXXXXXXXX
// (spaces and dashes allowed).
const PH_MOBILE_RE = /^(?:\+?63|0)9\d{9}$/;

const toBool = (v) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;
const str = (v, max = 255) => (v == null ? '' : String(v).trim().slice(0, max));

function parsePersonName(value) {
  const name = str(value, 120).replace(/\s+/g, ' ');
  if (!name) throw new HttpError(400, 'Name is required');
  if (!PERSON_NAME_RE.test(name)) throw new HttpError(400, 'Please enter a valid name using letters only (periods, hyphens and apostrophes are allowed)');
  return name;
}

// Returns the number in one format ("0917 123 4567"), or null when it is
// empty and not required.
function parseMobile(value, { required = false } = {}) {
  const raw = str(value, 40);
  if (!raw) {
    if (required) throw new HttpError(400, 'Mobile number is required');
    return null;
  }
  const compact = raw.replace(/[\s-]/g, '');
  if (!PH_MOBILE_RE.test(compact)) throw new HttpError(400, 'Please enter a valid mobile number, for example 0917 123 4567');
  const local = '0' + compact.slice(-10);
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

// Name, email and password for a new account (sign up).
// An email address from a form, trimmed and lower-cased, or '' when invalid.
function parseEmail(value) {
  const email = str(value, 160).toLowerCase();
  return EMAIL_RE.test(email) ? email : '';
}

function parseNewAccount(body) {
  const email = str(body.email, 160).toLowerCase();
  const password = String(body.password || '');
  if (!str(body.name) || !email || !password) throw new HttpError(400, 'Name, email and password are required');
  const name = parsePersonName(body.name);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address');
  if (password.length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
  return { name, email, password, phone: parseMobile(body.phone) };
}

// A pet listing from the Post a Pet form. When editing, missing fields keep
// their current value from `existing`. The status and owner are set by the
// routes, never from this input.
function parsePetInput(body, existing = {}) {
  const e = (field, list, dflt) => {
    const v = body[field] ?? existing[field] ?? dflt;
    if (!list.includes(v)) throw new HttpError(400, `Invalid value for ${field}`);
    return v;
  };
  const b = (field) => (body[field] !== undefined ? toBool(body[field]) : !!existing[field]);
  let temperament = body.temperament ?? existing.temperament ?? [];
  if (typeof temperament === 'string') temperament = temperament.split(',');
  temperament = [...new Set(temperament.map((t) => String(t).trim()).filter((t) => ENUMS.temperament.includes(t)))];

  const name = str(body.name ?? existing.name, 80);
  if (!name) throw new HttpError(400, 'Pet name is required');
  const ageMonths = Number(body.ageMonths ?? existing.ageMonths ?? 0);
  if (!Number.isFinite(ageMonths) || ageMonths < 0 || ageMonths > 300) throw new HttpError(400, 'Age must be between 0 and 25 years');
  const location = str(body.location ?? existing.location, 160);
  if (!location) throw new HttpError(400, 'Please say where the pet is (barangay and town)');

  return {
    name,
    species: e('species', ENUMS.species),
    breed: str(body.breed ?? existing.breed, 80) || null,
    sex: e('sex', ENUMS.sex),
    ageMonths: Math.round(ageMonths),
    size: e('size', ENUMS.size),
    color: str(body.color ?? existing.color, 80) || null,
    energy: e('energy', ENUMS.energy, 'moderate'),
    temperament,
    goodWithKids: e('goodWithKids', ENUMS.yesNo, 'unknown'),
    goodWithDogs: e('goodWithDogs', ENUMS.yesNo, 'unknown'),
    goodWithCats: e('goodWithCats', ENUMS.yesNo, 'unknown'),
    needsYard: b('needsYard'),
    aloneTolerance: e('aloneTolerance', ENUMS.aloneTolerance, 'medium'),
    training: e('training', ENUMS.training, 'none'),
    specialNeeds: b('specialNeeds'),
    specialNeedsNotes: str(body.specialNeedsNotes ?? existing.specialNeedsNotes) || null,
    healthStatus: e('healthStatus', ENUMS.healthStatus, 'healthy'),
    vaccinated: b('vaccinated'),
    dewormed: b('dewormed'),
    neutered: b('neutered'),
    location,
    description: str(body.description ?? existing.description, 3000) || null,
  };
}

module.exports = { ENUMS, EMAIL_RE, MIN_PASSWORD, toBool, str, parseEmail, parsePersonName, parseMobile, parseNewAccount, parsePetInput };
