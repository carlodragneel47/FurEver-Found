import { $, param, safeNext, formData } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { busy, errorBox } from '../core/ui.js';
import { wirePasswordToggles } from './auth-shared.js';

const me = await initPublic('login');
const next = safeNext(param('next'));
const home = () => next || '/account/';
if (me) location.replace(home());
if (next) $('#alt-link').href = '/register?next=' + encodeURIComponent(next);

wirePasswordToggles();

const form = $('#form');

// Forgot password: the Reset Password page, with the email already filled in.
$('#forgot').addEventListener('click', () => {
  const email = form.elements.email.value.trim();
  location.href = '/reset-password' + (email ? `?email=${encodeURIComponent(email)}` : '');
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').innerHTML = '';
  if (!form.checkValidity()) {
    $('#err').innerHTML = errorBox(new Error('Please enter a valid email address and your password.'));
    (form.querySelector('input:invalid') || form.elements.email).focus();
    return;
  }
  await busy($('#submit'), async () => {
    try {
      await api('/auth/login', { method: 'POST', body: formData(form) });
      location.href = home();
    } catch (err) {
      // Right password, but the email was never confirmed: a new code was
      // emailed, so continue on the Confirm email page.
      if (err.status === 403 && err.data?.needsVerification) {
        const q = new URLSearchParams({ email: err.data.email, sent: err.data.emailSent ? '1' : '0' });
        if (next) q.set('next', next);
        location.href = '/verify-email?' + q;
        return;
      }
      $('#err').innerHTML = errorBox(err);
      form.elements.password.select();
    }
  });
});
