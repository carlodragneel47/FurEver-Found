// Profile and Security: personal details, password and deleting the account.
import { $, esc, formData } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPortal } from '../core/layout.js';
import { avatar } from '../core/components.js';
import { icon } from '../core/icons.js';
import { fmtDate } from '../core/format.js';
import { toast, busy, errorBox, modal } from '../core/ui.js';
import { wirePersonFields, checkForm } from '../core/validate.js';
import { wirePasswordToggles } from './auth-shared.js';

const me = await initPortal({ active: 'profile', title: 'Profile and Security', subtitle: 'Manage your personal details, password and account' });
if (me) setup(me);

function header(user) {
  $('#profile-head').innerHTML = `${avatar(user.name, 'avatar-xl', user.avatar)}
    <div>
      <h3>${esc(user.name)}</h3><p class="card-sub">Member since ${esc(fmtDate(user.createdAt))}</p>
      <div class="avatar-actions">
        <button type="button" class="btn btn-soft btn-sm" data-avatar-pick>${icon('upload')}${user.avatar ? 'Change photo' : 'Upload photo'}</button>
        ${user.avatar ? `<button type="button" class="btn btn-soft btn-sm" data-avatar-remove>${icon('trash-2')}Remove</button>` : ''}
      </div>
    </div>`;
  // The same picture in the sidebar.
  const side = $('.side-user .avatar');
  if (side) side.outerHTML = avatar(user.name, '', user.avatar);
}

// Profile picture: cropped to the centre square and shrunk in the browser, so
// a large phone photo uploads quickly and every page stays light.
async function squarePhoto(file, size = 400) {
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error('That file could not be opened as a picture. Please choose a JPG, PNG or WebP photo.'); }
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(size, side);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent PNGs get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
}

function wireAvatar() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/jpeg,image/png,image/webp,image/gif';
  input.hidden = true;
  document.body.appendChild(input);

  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    await busy($('[data-avatar-pick]'), async () => {
      try {
        const form = new FormData();
        form.append('avatar', await squarePhoto(file), 'avatar.jpg');
        header((await api('/auth/avatar', { method: 'PUT', form })).user);
        toast('Your profile picture was updated');
      } catch (err) { toast(err.message || 'Could not upload the photo. Please try again.', 'error'); }
    });
  });

  $('#profile-head').addEventListener('click', async (e) => {
    if (e.target.closest('[data-avatar-pick]')) input.click();
    const remove = e.target.closest('[data-avatar-remove]');
    if (remove) {
      await busy(remove, async () => {
        try {
          header((await api('/auth/avatar', { method: 'DELETE' })).user);
          toast('Your profile picture was removed');
        } catch (err) { toast(err.message || 'Could not remove the photo. Please try again.', 'error'); }
      });
    }
  });
}

function setup(user) {
  header(user);
  wireAvatar();
  const pf = $('#profile');
  pf.elements.name.value = user.name;
  $('#p-email').value = user.email;
  pf.elements.phone.value = user.phone || '';
  pf.elements.address.value = user.address || '';
  wirePersonFields(pf);
  wirePasswordToggles();
  wireEmailSwitch(user);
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

// Notification emails on or off. Saved as soon as the switch is flipped; if
// saving fails, the switch goes back to what is stored.
function wireEmailSwitch(user) {
  const box = $('#email-notifications');
  box.checked = user.emailNotifications !== false;
  box.addEventListener('change', async () => {
    const on = box.checked;
    box.disabled = true;
    try {
      await api('/auth/profile', { method: 'PUT', body: { emailNotifications: on } });
      toast(on ? 'Notification emails turned on' : 'Notification emails turned off. You will still see them under the bell.');
    } catch (err) {
      box.checked = !on;
      toast(err.message || 'Could not save. Please try again.', 'error');
    } finally { box.disabled = false; }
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
