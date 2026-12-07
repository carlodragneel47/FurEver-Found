// Profile and Security: personal details, password and deleting the account.
import { $, esc, formData } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPortal } from '../core/layout.js';
import { avatar } from '../core/components.js';
import { fmtDate } from '../core/format.js';
import { toast, busy, errorBox, modal } from '../core/ui.js';
import { wirePersonFields, checkForm } from '../core/validate.js';
import { wirePasswordToggles } from './auth-shared.js';

const me = await initPortal({ active: 'profile', title: 'Profile and Security', subtitle: 'Manage your personal details, password and account' });
if (me) setup(me);

function header(user) {
  $('#profile-head').innerHTML = `${avatar(user.name, 'avatar-lg')}<div><h3>${esc(user.name)}</h3><p class="card-sub">Member since ${esc(fmtDate(user.createdAt))}</p></div>`;
}

function setup(user) {
  header(user);
  const pf = $('#profile');
  pf.elements.name.value = user.name;
  $('#p-email').value = user.email;
  pf.elements.phone.value = user.phone || '';
  pf.elements.address.value = user.address || '';
  wirePersonFields(pf);
  wirePasswordToggles();
  $('#delete-account').addEventListener('click', openDeleteAccount);

  pf.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#profile-msg').innerHTML = '';
    const problem = checkForm(pf);
    if (problem) { $('#profile-msg').innerHTML = errorBox(problem); return; }
    await busy($('#p-save'), async () => {
      try {
        const { user: updated } = await api('/auth/profile', { method: 'PUT', body: formData(pf) });
        header(updated);
        const sideName = document.querySelector('.side-user b');
        if (sideName) sideName.textContent = updated.name;
        toast('Your profile was saved');
      } catch (err) { $('#profile-msg').innerHTML = errorBox(err); }
    });
  });

  const pw = $('#password');
  pw.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#pw-msg').innerHTML = '';
    const v = formData(pw);
    let problem = '';
    if (!v.currentPassword) problem = 'Please enter your current password.';
    else if ((v.newPassword || '').length < 6) problem = 'New password must be at least 6 characters.';
    else if (v.newPassword !== v.confirm) problem = 'The new passwords do not match.';
    if (problem) { $('#pw-msg').innerHTML = errorBox(new Error(problem)); return; }
    await busy($('#pw-save'), async () => {
      try {
        await api('/auth/password', { method: 'PUT', body: { currentPassword: v.currentPassword, newPassword: v.newPassword } });
        pw.reset();
        toast('Your password was updated');
      } catch (err) { $('#pw-msg').innerHTML = errorBox(err); }
    });
  });
}

// Asks for the password again before deleting everything.
function openDeleteAccount() {
  const dlg = modal({
    title: 'Delete your account?',
    size: 'sm',
    body: `<form id="del-form" class="stack" novalidate>
      <div id="del-err"></div>
      <p class="small muted" style="margin:0">Your listings, the requests for them, your applications and your saved answers will be permanently deleted.</p>
      <div class="field"><label for="del-pw">Enter your password to confirm</label><input type="password" id="del-pw" name="password" required autocomplete="current-password"></div>
    </form>`,
    foot: `<button type="button" class="btn btn-soft" data-close>Keep my account</button><button type="submit" form="del-form" class="btn btn-danger" id="del-go">Delete permanently</button>`,
  });
  const form = $('#del-form', dlg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#del-err', dlg);
    err.innerHTML = '';
    if (!form.elements.password.value) { err.innerHTML = errorBox(new Error('Please enter your password.')); form.elements.password.focus(); return; }
    await busy($('#del-go', dlg), async () => {
      try {
        await api('/auth/account', { method: 'DELETE', body: { password: form.elements.password.value } });
        location.href = '/';
      } catch (ex) { err.innerHTML = errorBox(ex); form.elements.password.select(); }
    });
  });
}
