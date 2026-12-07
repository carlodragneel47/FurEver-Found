// Reset password, in two steps on one page:
//   1. the member's email → POST /auth/forgot-password emails a 6-digit code;
//   2. the code and a new password → POST /auth/reset-password, then logged in.
// /reset-password?email=... pre-fills step 1 (from "Forgot password?" on Log in).
import { $, param } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { busy, errorBox } from '../core/ui.js';
import { wirePasswordToggles } from './auth-shared.js';
import { wireCodeInput, wireResend } from './code-shared.js';

const me = await initPublic('login');
if (me) location.replace('/account/');
wirePasswordToggles();

const emailForm = $('#email-form');
const form = $('#form');
const emailInput = emailForm.elements.email;
let email = '';

emailInput.value = (param('email') || '').trim();
history.replaceState(null, '', location.pathname); // keep the address out of history
emailInput.focus();

function showStep(step) {
  $('#step-email').classList.toggle('hidden', step !== 'email');
  $('#step-code').classList.toggle('hidden', step !== 'code');
  (step === 'email' ? emailInput : form.elements.code).focus();
}

const resend = wireResend($('#resend'), {
  purpose: 'reset',
  getEmail: () => email,
  onSent: () => { form.elements.code.value = ''; form.elements.code.focus(); },
});

// Step 1
emailForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err-email').innerHTML = '';
  const value = emailInput.value.trim().toLowerCase();
  if (!value || !emailInput.checkValidity()) {
    $('#err-email').innerHTML = errorBox(new Error('Please enter a valid email address.'));
    emailInput.focus();
    return;
  }
  await busy($('#send'), async () => {
    try {
      const { retryAfter } = await api('/auth/forgot-password', { method: 'POST', body: { email: value } });
      email = value;
      $('#sent-to').textContent = email;
      $('#err').innerHTML = '';
      form.reset();
      form.elements.username.value = email; // lets password managers save the new password for this account
      showStep('code');
      resend.countdown(retryAfter || 60);
    } catch (err) { $('#err-email').innerHTML = errorBox(err); }
  });
});

$('#change-email').addEventListener('click', () => showStep('email'));

// Step 2
const { code, password, confirm } = form.elements;
wireCodeInput(code, () => password.focus());

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').innerHTML = '';
  let problem = null;
  if (!/^\d{6}$/.test(code.value)) problem = [code, 'Please enter the 6-digit code from the email.'];
  else if (password.value.length < 6) problem = [password, 'Password must be at least 6 characters.'];
  else if (password.value !== confirm.value) problem = [confirm, 'The two passwords do not match.'];
  if (problem) {
    $('#err').innerHTML = errorBox(new Error(problem[1]));
    problem[0].focus();
    return;
  }
  await busy($('#submit'), async () => {
    try {
      const { user } = await api('/auth/reset-password', { method: 'POST', body: { email, code: code.value, password: password.value } });
      location.href = user ? '/account/' : '/login';
    } catch (err) {
      $('#err').innerHTML = errorBox(err);
      if (err.data?.codeError) { code.setAttribute('aria-invalid', 'true'); code.select(); }
    }
  });
});
