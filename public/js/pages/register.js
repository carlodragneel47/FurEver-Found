import { $, param, safeNext, formData, esc } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { busy, errorBox, alertBox } from '../core/ui.js';
import { wirePersonFields, checkForm } from '../core/validate.js';
import { wirePasswordToggles } from './auth-shared.js';

const me = await initPublic('register');
const next = safeNext(param('next'));
if (me) location.replace('/account/');
if (next) $('#alt-link').href = '/login?next=' + encodeURIComponent(next);

wirePasswordToggles();

const form = $('#form');
wirePersonFields(form);
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#err').innerHTML = '';
  const problem = checkForm(form);
  if (problem) { $('#err').innerHTML = errorBox(problem); return; }
  await busy($('#submit'), async () => {
    try {
      // The account is created with an unconfirmed email and a 6-digit code is
      // emailed; the Confirm email page finishes signing up and logs in.
      const { email, emailSent } = await api('/auth/register', { method: 'POST', body: formData(form) });
      const q = new URLSearchParams({ email, sent: emailSent ? '1' : '0' });
      if (next) q.set('next', next);
      location.href = '/verify-email?' + q;
    } catch (err) {
      // Signed up before but never confirmed: logging in sends a new code.
      $('#err').innerHTML = err.data?.unconfirmed
        ? alertBox('error', `${esc(err.message)} <a href="${$('#alt-link').getAttribute('href')}">Log in</a>`, 'triangle-alert')
        : errorBox(err);
    }
  });
});
