// Pieces shared by the admin Reports and Members pages: banning and
// unbanning a member, and reading a reported conversation or listing.
import { $, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { LABELS, ageLabel, fmtDate, fmtDateTime } from '../../core/format.js';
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

// Every detail of a reported listing.
export function viewListing(pet, owner) {
  modal({
    title: pet.name,
    body: `<div class="admin-listing">
      <div class="admin-listing-photo">${petMedia(pet, { eager: true })}</div>
      <div class="stack-sm">
        <div class="row">${statusBadge(pet.status)}${pet.hiddenAt ? `<span class="badge b-danger">${icon('eye-off')}Hidden</span>` : ''}</div>
        <p class="small" style="margin:0">${esc(LABELS.species[pet.species])}${pet.breed ? ` · ${esc(pet.breed)}` : ''} · ${esc(LABELS.sex[pet.sex])} · ${esc(ageLabel(pet.ageMonths))} · ${esc(LABELS.size[pet.size])}</p>
        <p class="small muted" style="margin:0">${icon('map-pin')} ${esc(pet.location)} · Posted ${esc(fmtDate(pet.createdAt))}</p>
        ${owner ? `<p class="small" style="margin:0">Posted by <b>${esc(owner.name)}</b> (${esc(owner.email)}${owner.phone ? `, ${esc(owner.phone)}` : ''})</p>` : ''}
        ${pet.description ? `<p style="margin:8px 0 0;white-space:pre-line">${esc(pet.description)}</p>` : '<p class="muted small">No description.</p>'}
      </div>
    </div>`,
  });
}
