// Pieces shared by the admin pages: banning and unbanning a member, reading a
// reported conversation, and viewing or deleting a post.
import { $, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { LABELS, ageLabel, cap, fmtDate, fmtDateTime, plural } from '../../core/format.js';
import { avatar, petMedia, statusBadge } from '../../core/components.js';
import { toast, busy, errorBox, alertBox, modal, confirmDialog } from '../../core/ui.js';

// A member's picture, name and email, for lists and tables.
export const memberCell = (m, extra = '') => `<span class="cell-main">${avatar(m.name, 'avatar-sm', m.avatar)}<span><b>${esc(m.name)}</b><span class="sub">${esc(m.email)}${extra}</span></span></span>`;

export const bannedBadge = (m) => (m.bannedAt ? `<span class="badge b-danger" title="${esc(m.banReason || '')}">${icon('ban')}Banned</span>` : '');

// Asks for the reason, then bans. Resolves true once the member is banned.
export function banMember(member) {
  return new Promise((resolve) => {
    let done = false;
    const dlg = modal({
      title: `Ban ${member.name}?`,
      size: 'sm',
      body: `<form id="ban-form" class="stack" novalidate>
        <div id="ban-error"></div>
        ${alertBox('warn', `<b>What happens:</b> ${esc(member.name)} is logged out and cannot log in, their listings are hidden from everyone, and the adoption requests still waiting (sent by them or for their pets) are closed. You can unban them later; closed requests stay closed.`, 'triangle-alert')}
        <div class="field"><label for="ban-reason">Reason</label><textarea id="ban-reason" name="reason" maxlength="500" required minlength="3" placeholder="For example: asked adopters for money"></textarea><span class="hint">${esc(member.name)} sees this reason when they try to log in.</span></div>
      </form>`,
      foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="ban-form" class="btn btn-danger" id="ban-submit">${icon('ban')}Ban member</button>`,
    });
    dlg.addEventListener('close', () => resolve(done));
    const form = $('#ban-form', dlg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reason = form.elements.reason.value.trim();
      if (reason.length < 3) { $('#ban-error', dlg).innerHTML = errorBox(new Error('Please give the reason for the ban.')); form.elements.reason.focus(); return; }
      await busy($('#ban-submit', dlg), async () => {
        try {
          const out = await api(`/admin/members/${member.id}/ban`, { method: 'PUT', body: { reason } });
          done = true;
          dlg.close();
          toast(`${member.name} is banned${out.closedRequests ? `; ${out.closedRequests} waiting request${out.closedRequests === 1 ? ' was' : 's were'} closed` : ''}`);
        } catch (err) { $('#ban-error', dlg).innerHTML = errorBox(err); }
      });
    });
  });
}

export async function unbanMember(member) {
  const ok = await confirmDialog({
    title: `Unban ${member.name}?`,
    text: `${member.name} will be able to log in again, and their listings will be shown again.`,
    confirmLabel: 'Unban', tone: 'success', ic: 'undo-2',
  });
  if (!ok) return false;
  try {
    await api(`/admin/members/${member.id}/unban`, { method: 'PUT' });
    toast(`${member.name} can log in again`);
    return true;
  } catch (err) { toast(err.message, 'error'); return false; }
}

// The whole conversation of an adoption request, with the reported member's
// messages marked, so the admin can see what was said.
export async function viewConversation(applicationId, reportedId) {
  const dlg = modal({ title: 'Conversation', body: '<div class="spinner" role="status" aria-label="Loading"></div>' });
  try {
    const { conversation: c, messages } = await api(`/admin/conversations/${applicationId}`);
    const lines = messages.map((m) => (m.kind === 'system'
      ? `<li class="convo-system">${esc(m.body)}<time>${esc(fmtDateTime(m.createdAt))}</time></li>`
      : `<li class="convo-msg${m.senderId === reportedId ? ' reported' : ''}"><div><b>${esc(m.from)}</b><span>${m.role === 'owner' ? 'Owner' : 'Applicant'}</span>${m.senderId === reportedId ? '<span class="badge b-danger plain">Reported member</span>' : ''}<time>${esc(fmtDateTime(m.createdAt))}</time></div><p>${esc(m.body)}</p></li>`)).join('');
    $('.dlg-body', dlg).innerHTML = `
      <p class="small muted" style="margin-top:0">${esc(c.applicant.name)} asked ${esc(c.owner.name)} to adopt <b>${esc(c.pet.name)}</b> on ${esc(fmtDate(c.createdAt))}. Request: ${esc(LABELS.appStatus[c.status] || c.status)}.</p>
      <ol class="convo">${lines}</ol>`;
  } catch (err) { $('.dlg-body', dlg).innerHTML = errorBox(err); }
}

// Everything a post says, so the admin can check it, with a button to delete
// it. Resolves true when the post was deleted.
export function viewListing(petId) {
  return new Promise((resolve) => {
    let deleted = false;
    const dlg = modal({
      title: 'View post',
      body: '<div class="spinner" role="status" aria-label="Loading"></div>',
      foot: `<button type="button" class="btn btn-soft" data-close>Close</button><button type="button" class="btn btn-danger" id="view-delete" disabled>${icon('trash-2')}Delete post</button>`,
    });
    dlg.addEventListener('close', () => resolve(deleted));
    api(`/admin/listings/${petId}`).then((data) => {
      $('.dlg-head h3', dlg).textContent = data.pet.name;
      $('.dlg-body', dlg).innerHTML = listingDetails(data);
      const btn = $('#view-delete', dlg);
      btn.disabled = false;
      btn.addEventListener('click', async () => {
        if (await deleteListing(data.pet)) { deleted = true; dlg.close(); }
      });
    }).catch((err) => { $('.dlg-body', dlg).innerHTML = errorBox(err); });
  });
}

function listingDetails({ pet, owner, openReports, requests }) {
  const yesNo = (v) => (v ? 'Yes' : 'No');
  const facts = [
    ['Species', LABELS.species[pet.species]], ['Breed', pet.breed || 'Not stated'],
    ['Sex', LABELS.sex[pet.sex]], ['Age', ageLabel(pet.ageMonths)],
    ['Size', LABELS.size[pet.size]], ['Color', pet.color || 'Not stated'],
    ['Energy', LABELS.energy[pet.energy]], ['Training', LABELS.training[pet.training]],
    ['Good with kids', LABELS.yesNo[pet.goodWithKids]], ['Good with dogs', LABELS.yesNo[pet.goodWithDogs]],
    ['Good with cats', LABELS.yesNo[pet.goodWithCats]], ['Health', LABELS.healthStatus[pet.healthStatus]],
    ['Vaccinated', yesNo(pet.vaccinated)], ['Dewormed', yesNo(pet.dewormed)], ['Neutered', yesNo(pet.neutered)],
    ['Special needs', pet.specialNeeds ? pet.specialNeedsNotes || 'Yes' : 'None'],
  ];
  return `<div class="admin-listing">
    <div class="admin-listing-photo">${petMedia(pet, { eager: true })}</div>
    <div class="stack-sm admin-listing-text">
      <div class="row">${statusBadge(pet.status)}${pet.hiddenAt ? `<span class="badge b-danger">${icon('eye-off')}Hidden</span>` : ''}${openReports ? `<span class="badge b-warn">${icon('flag')}${plural(openReports, 'report')} waiting</span>` : ''}</div>
      <p class="small" style="margin:0">Posted by ${owner ? `<b>${esc(owner.name)}</b> ${bannedBadge(owner)}<br><span class="muted">${esc(owner.email)}${owner.phone ? ` · ${esc(owner.phone)}` : ''}</span>` : 'a deleted account'}</p>
      <p class="small muted" style="margin:0">Posted ${esc(fmtDate(pet.createdAt))}${pet.adoptedAt ? ` · Adopted ${esc(fmtDate(pet.adoptedAt))}` : ''} · ${esc(pet.location)}<br>${plural(pet.views, 'view')} · ${plural(requests, 'adoption request')}</p>
      <h4>Description</h4>
      ${pet.description ? `<p class="admin-listing-desc">${esc(pet.description)}</p>` : '<p class="muted small" style="margin:0">No description.</p>'}
    </div>
  </div>
  <dl class="admin-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  ${pet.temperament.length ? `<div class="tags">${pet.temperament.map((t) => `<span class="tag">${esc(cap(t))}</span>`).join('')}</div>` : ''}`;
}

// The usual reasons for deleting a post. The last one needs the details.
const DELETE_REASONS = ['Spam or repeated post', 'Offensive or inappropriate content', 'Not a pet for adoption', 'Asking for money or selling the pet', 'Fake or misleading post', 'Signs of neglect or mistreatment', 'Other'];

// Asks for the reason, then deletes the post. The member who posted it gets
// the reason. Resolves true once the post is deleted.
export function deleteListing(pet) {
  return new Promise((resolve) => {
    let done = false;
    const adopted = pet.status === 'adopted'
      ? ` ${esc(pet.name)} was adopted, so the record of that adoption is deleted too and the adoption figures go down.` : '';
    const dlg = modal({
      title: `Delete ${pet.name}'s post?`,
      size: 'sm',
      body: `<form id="delete-form" class="stack" novalidate>
        <div id="delete-error"></div>
        ${alertBox('warn', `The post, its photo, and every adoption request and chat about it are deleted.${adopted} <b>This cannot be undone.</b>`, 'triangle-alert')}
        <div class="field"><label for="delete-reason">Reason</label><select id="delete-reason" name="reason" required><option value="">Choose a reason</option>${DELETE_REASONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></div>
        <div class="field"><label for="delete-details">Details <span class="muted" id="delete-optional">(optional)</span></label><textarea id="delete-details" name="details" maxlength="240" placeholder="For example: the same dog was posted five times"></textarea><span class="hint">The reason and details are sent to the member who posted this, under their bell and by email if they have emails turned on.</span></div>
      </form>`,
      foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="delete-form" class="btn btn-danger" id="delete-submit">${icon('trash-2')}Delete post</button>`,
    });
    dlg.addEventListener('close', () => resolve(done));
    const form = $('#delete-form', dlg);
    const { reason, details } = form.elements;
    const fail = (err, field) => { $('#delete-error', dlg).innerHTML = errorBox(err); field?.focus(); };
    reason.addEventListener('change', () => { $('#delete-error', dlg).innerHTML = ''; $('#delete-optional', dlg).hidden = reason.value === 'Other'; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const more = details.value.trim();
      if (!reason.value) { fail(new Error('Please choose the reason.'), reason); return; }
      if (reason.value === 'Other' && more.length < 3) { fail(new Error('Please write the reason in Details.'), details); return; }
      const text = reason.value === 'Other' ? more : more ? `${reason.value}. ${more}` : reason.value;
      await busy($('#delete-submit', dlg), async () => {
        try {
          await api(`/admin/listings/${pet.id}/remove`, { method: 'POST', body: { reason: text } });
          done = true;
          dlg.close();
          toast(`${pet.name}'s post was deleted and the member was told why`);
        } catch (err) { fail(err); }
      });
    });
  });
}
