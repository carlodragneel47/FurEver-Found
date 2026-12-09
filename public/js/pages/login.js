import { $, param, safeNext, formData } from '../core/dom.js';
import { api, SUSPENDED_KEY } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { busy, errorBox } from '../core/ui.js';
import { wirePasswordToggles } from './auth-shared.js';

const me = await initPublic('login');
const next = safeNext(param('next'));
// Admin accounts always open the admin dashboard; members their own.
const home = (user) => (user?.role === 'admin' ? '/admin/' : next || '/account/');
if (me) location.replace(home(me));
if (next) $('#alt-link').href = '/register?next=' + encodeURIComponent(next);
// Sent here because an admin banned the account while it was logged in: the
// message from the server (with the admin's reason) if the page kept it.
let suspendedText = null;
try { suspendedText = sessionStorage.getItem(SUSPENDED_KEY); sessionStorage.removeItem(SUSPENDED_KEY); } catch { /* private mode */ }
if (param('suspended') || suspendedText) {
  $('#err').innerHTML = errorBox(new Error(`${suspendedText || 'Your account has been suspended by the FurEver Found team.'} You were logged out.`));
}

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
      const { user } = await api('/auth/login', { method: 'POST', body: formData(form) });
      location.href = home(user);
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
