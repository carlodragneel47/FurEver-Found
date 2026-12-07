// Confirm email: the step after signing up (or after logging in to an account
// whose email is not confirmed yet). The member enters the 6-digit code from
// the email and is logged in.
//   /verify-email?email=...&sent=1   sent=0 means the email could not be sent
import { $, param, safeNext, esc } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { busy, errorBox, alertBox } from '../core/ui.js';
import { wireCodeInput, wireResend } from './code-shared.js';

const me = await initPublic('register');
const next = safeNext(param('next'));
if (me) location.replace(next || '/account/');

const form = $('#form');
const emailInput = form.elements.email;
const codeInput = form.elements.code;
// The address comes in the link from sign up / log in; it is kept for this tab
// only (sessionStorage) so a page refresh does not lose it.
const KEY = 'furever-verify-email';
const fromLink = (param('email') || '').trim().toLowerCase();
const knownEmail = fromLink || sessionStorage.getItem(KEY) || '';
if (knownEmail) sessionStorage.setItem(KEY, knownEmail);
const sent = param('sent') !== '0';

if (knownEmail) {
  emailInput.value = knownEmail;
  $('#sent-to').innerHTML = `We sent a 6-digit code to <b>${esc(knownEmail)}</b>. Enter it below to confirm your address.`;
} else {
  $('#email-field').classList.remove('hidden');
}
if (fromLink && !sent) {
  $('#err').innerHTML = alertBox('warn', 'We could not send the email just now. Press <b>Send a new code</b> to try again.', 'triangle-alert');
}
history.replaceState(null, '', location.pathname + (next ? `?next=${encodeURIComponent(next)}` : '')); // keep the address out of history
if (next) $('#alt-link').href = '/register?next=' + encodeURIComponent(next);

wireResend($('#resend'), {
  purpose: 'verify',
  waitSeconds: fromLink && sent ? 60 : 0,
  getEmail: () => {
    const email = emailInput.value.trim().toLowerCase();
    if (!emailInput.checkValidity() || !email) {
      $('#email-field').classList.remove('hidden');
      $('#err').innerHTML = errorBox(new Error('Please enter the email address you signed up with.'));
      emailInput.focus();
      return '';
    }
    $('#err').innerHTML = '';
    return email;
  },
  onSent: () => { codeInput.value = ''; codeInput.focus(); },
});

wireCodeInput(codeInput, () => form.requestSubmit());
(knownEmail ? codeInput : emailInput).focus();

let submitting = false;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitting) return;
  $('#err').innerHTML = '';
  const email = emailInput.value.trim().toLowerCase();
  if (!email || !emailInput.checkValidity()) {
    $('#email-field').classList.remove('hidden');
    $('#err').innerHTML = errorBox(new Error('Please enter the email address you signed up with.'));
    emailInput.focus();
    return;
  }
  if (!/^\d{6}$/.test(codeInput.value)) {
    $('#err').innerHTML = errorBox(new Error('Please enter the 6-digit code from the email.'));
    codeInput.setAttribute('aria-invalid', 'true');
    codeInput.focus();
    return;
  }
  submitting = true;
  await busy($('#submit'), async () => {
    try {
      await api('/auth/verify-email', { method: 'POST', body: { email, code: codeInput.value } });
      sessionStorage.removeItem(KEY);
      location.href = next || '/account/';
    } catch (err) {
      $('#err').innerHTML = errorBox(err);
      codeInput.setAttribute('aria-invalid', 'true');
      codeInput.select();
    }
  });
  submitting = false;
});
