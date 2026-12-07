// Form checks before sending, with the same rules as the server
// (src/lib/validation.js). The server checks everything again, so these are
// for quick, clear feedback, not for security.
import { barangayPicker } from './barangay-picker.js';

// Letters in any language (ñ, é ...), spaces, periods, hyphens, apostrophes; at least 2 characters.
const PERSON_NAME = "[\\p{L}][\\p{L}\\p{M} .'\\-]+";
// Philippine mobile number: 0917 123 4567, 09171234567, +63 917 123 4567.
const PH_MOBILE = '(\\+?63|0)[\\s\\-]?9\\d{2}[\\s\\-]?\\d{3}[\\s\\-]?\\d{4}';

const MESSAGES = {
  name: 'Please enter a valid full name using letters only (periods, hyphens and apostrophes are allowed).',
  phone: 'Please enter a valid mobile number, for example 0917 123 4567.',
  email: 'Please enter a valid email address.',
  password: 'Password must be at least 6 characters.',
  newPassword: 'New password must be at least 6 characters.',
};

// Adds the name and mobile number rules to a form about a person, and the
// barangay dropdown to its address field.
export function wirePersonFields(form) {
  form.querySelectorAll('input[name="name"]').forEach((el) => { el.pattern = PERSON_NAME; el.minLength = 2; });
  form.querySelectorAll('input[type="tel"]').forEach((el) => { el.pattern = PH_MOBILE; el.inputMode = 'tel'; el.placeholder ||= '0917 123 4567'; });
  form.querySelectorAll('input[name="address"]').forEach((el) => barangayPicker(el));
}

// Returns the first problem in the form as an Error (and moves the cursor to
// that field), or null when everything is valid. `messages` overrides the
// default message for a field name.
export function checkForm(form, messages = {}) {
  // A field holding only spaces counts as empty.
  form.querySelectorAll('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], textarea')
    .forEach((el) => { if (el.value && !el.value.trim()) el.value = ''; });
  // Only real fields: a <fieldset> also matches :invalid when it contains one.
  const bad = form.querySelector('input:invalid, select:invalid, textarea:invalid');
  if (!bad) return null;
  bad.focus();
  const empty = bad.validity.valueMissing;
  const label = form.querySelector(`label[for="${bad.id}"]`)?.childNodes[0]?.textContent.trim();
  return new Error(messages[bad.name]
    || (empty && label ? `Please enter the ${label.toLowerCase()}.` : MESSAGES[bad.name])
    || 'Please check the highlighted field.');
}
