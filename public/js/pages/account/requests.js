// Adoption Requests: applications other members sent for the member's pets.
import { $, $$, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initPortal, refreshRequestCount } from '../../core/layout.js';
import { PREF_LABELS, fmtDate } from '../../core/format.js';
import { petThumb, appBadge, statusBadge, scoreRing, avatar, appTracker } from '../../core/components.js';
import { toast, busy, errorBox, emptyState, modal, confirmDialog, alertBox } from '../../core/ui.js';
import { onLiveChange } from '../../core/live.js';

const me = await initPortal({ active: 'requests', title: 'Adoption Requests', subtitle: 'Review who wants to adopt your pets and choose the right home' });
let status = 'pending';
let apps = [];

if (me) {
  $$('#status-filter input').forEach((r) => r.addEventListener('change', () => { status = r.value; load(); }));
  $('#q').addEventListener('input', render);
  load();
  onLiveChange(() => load(true)); // new requests appear as soon as they are sent
}

// live: a real-time refresh, so the table stays in place until the new rows arrive.
async function load(live = false) {
  if (!live) $('#apps-table').innerHTML = '<div class="spinner" role="status" aria-label="Loading"></div>';
  try { apps = (await api('/applications/received?status=' + status)).applications; render(); }
  catch (e) { $('#apps-table').innerHTML = errorBox(e); }
}

function render() {
  const q = $('#q').value.trim().toLowerCase();
  const rows = apps.filter((a) => !q || `${a.applicant?.name || ''} ${a.pet?.name || ''}`.toLowerCase().includes(q));
  const table = $('#apps-table');
  if (!rows.length) {
    table.innerHTML = emptyState({
      ic: 'inbox',
      title: status === 'pending' ? 'No requests waiting' : 'Nothing here',
      text: status === 'pending' ? 'When someone applies for one of your pets, their request will appear here.' : 'Try another filter.',
      action: status === 'pending' ? '<a class="btn btn-soft" href="/account/listings">Go to My Listings</a>' : '',
    });
    return;
  }
  table.innerHTML = `<table class="table-cards">
    <thead><tr><th>Applicant</th><th>Pet</th><th class="num">Match</th><th>Received</th><th>Status</th><th class="num">Action</th></tr></thead>
    <tbody>${rows.map((a) => `<tr>
      <td><span class="cell-main">${avatar(a.applicant?.name || '?', 'avatar-sm', a.applicant?.avatar)}<span>${esc(a.applicant?.name || 'Deleted account')}<span class="sub">${esc(a.address)}</span></span></span></td>
      <td data-label="Pet">${a.pet ? `<a class="cell-main" href="/account/pet?id=${a.pet.id}" style="min-width:150px">${petThumb(a.pet)}<span>${esc(a.pet.name)}</span></a>` : '<span class="muted">Removed</span>'}</td>
      <td class="num" data-label="Match">${a.matchScore != null ? `<b>${a.matchScore}%</b>` : '<span class="small muted">No quiz</span>'}</td>
      <td style="white-space:nowrap" data-label="Received">${esc(fmtDate(a.createdAt))}</td>
      <td data-label="Status">${appBadge(a.status)}</td>
      <td class="num cell-actions"><button class="btn btn-soft btn-sm" data-review="${a.id}">${icon('eye')}Review</button></td>
    </tr>`).join('')}</tbody></table>`;
  $$('[data-review]', table).forEach((b) => b.addEventListener('click', () => review(apps.find((a) => a.id === Number(b.dataset.review)))));
}

function household(p) {
  if (!p) return '<p class="muted small" style="margin:0">The applicant has not answered the match questionnaire.</p>';
  const items = [PREF_LABELS.homeType[p.homeType], p.hasChildren ? 'Has children' : 'No children', PREF_LABELS.otherPets[p.otherPets], PREF_LABELS.activity[p.activity], PREF_LABELS.hoursAlone[p.hoursAlone], PREF_LABELS.experience[p.experience]];
  return `<div class="tags">${items.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>`;
}

function review(a) {
  const closed = a.status === 'withdrawn';
  const u = a.applicant;
  const decision = closed ? alertBox('info', 'The applicant withdrew this request, so no decision is needed.', 'undo-2') : `
    <div class="field"><label for="a-note">Message to the applicant <span class="faint">(optional)</span></label><textarea id="a-note" maxlength="255" placeholder="For example: Can we meet on Saturday at 10 AM so you can get to know ${esc(a.pet?.name || 'the pet')}?">${esc(a.ownerNote || '')}</textarea></div>`;
  const chat = `<a class="btn btn-soft" href="/account/messages?c=${a.id}">${icon('message-circle')}Message</a>`;
  const actions = closed ? `${chat}<button type="button" class="btn btn-soft" data-close>Close</button>` : `
    ${chat}
    ${a.status !== 'pending' ? `<button type="button" class="btn btn-soft" data-set="pending">${icon('undo-2')}Move back to waiting</button>` : ''}
    ${a.status !== 'rejected' ? `<button type="button" class="btn btn-danger" data-set="rejected">${icon('circle-x')}Decline</button>` : ''}
    ${a.status !== 'approved' ? `<button type="button" class="btn btn-success" data-set="approved">${icon('circle-check')}Approve adoption</button>` : ''}`;

  const dlg = modal({
    title: `Request from ${u?.name || 'a deleted account'}`,
    body: `<div class="stack">
      ${appTracker(a)}
      <div class="grid grid-2" style="gap:18px">
        <div class="card card-pad">
          <span class="label">Applicant</span>
          <div class="row" style="margin-top:12px;flex-wrap:nowrap">${avatar(u?.name || '?', '', u?.avatar)}<div style="min-width:0"><b>${esc(u?.name || 'Deleted account')}</b><div class="small muted">${u ? `Member since ${esc(fmtDate(u.memberSince))}` : ''}</div></div></div>
          <ul class="list small" style="margin-top:12px">
            <li><span class="muted">${icon('phone')} Mobile</span><b>${esc(a.phone)}</b></li>
            ${u?.email ? `<li><span class="muted">${icon('mail')} Email</span><b style="overflow-wrap:anywhere;text-align:right">${esc(u.email)}</b></li>` : ''}
            <li><span class="muted">${icon('map-pin')} Address</span><b style="text-align:right">${esc(a.address)}</b></li>
            <li><span class="muted">${icon('house')} Home visit</span><b>${a.homeVisitOk ? 'Agreed' : 'Not agreed'}</b></li>
          </ul>
        </div>
        <div class="card card-pad">
          <span class="label">Pet</span>
          ${a.pet ? `<div class="row" style="margin-top:12px">${petThumb(a.pet)}<div><a href="/account/pet?id=${a.pet.id}" target="_blank" rel="noopener"><b>${esc(a.pet.name)}</b></a><div style="margin-top:4px">${statusBadge(a.pet.status)}</div></div></div>` : '<p class="muted">This listing was removed.</p>'}
          ${a.matchScore != null ? `<div class="row" style="margin-top:16px">${scoreRing(a.matchScore, 'sm')}<span class="small muted">Rule based match score when the request was sent</span></div>` : ''}
        </div>
      </div>
      <div><span class="label">Household from the match questionnaire</span><div style="margin-top:10px">${household(u?.preferences)}</div></div>
      <div><span class="label">Why they want to adopt</span><p class="inset" style="padding:16px;margin:10px 0 0;white-space:pre-wrap">${esc(a.reason)}</p></div>
      ${a.status === 'pending' ? alertBox('info', 'Tip: talk to the applicant and meet in person or on a video call before you approve. Approving shares your email and mobile number with them.', 'info') : ''}
      ${decision}
    </div>`,
    foot: actions,
  });

  $$('[data-set]', dlg).forEach((b) => b.addEventListener('click', async () => {
    const next = b.dataset.set;
    const petName = a.pet?.name || 'The pet';
    if (next === 'approved') {
      const ok = await confirmDialog({ title: 'Approve this adoption?', text: `${petName} will be marked as adopted, any other waiting requests for ${petName} will be declined, and you and ${u?.name || 'the applicant'} will see each other's contact details.`, confirmLabel: 'Approve', tone: 'success', ic: 'heart-handshake' });
      if (!ok) return;
    } else if (a.status === 'approved') {
      const ok = await confirmDialog({ title: 'Undo this approval?', text: `${petName} will be listed as available for adoption again.`, confirmLabel: 'Undo approval', tone: 'danger', ic: 'undo-2' });
      if (!ok) return;
    }
    await busy(b, async () => {
      try {
        await api(`/applications/${a.id}/decision`, { method: 'PUT', body: { status: next, note: $('#a-note', dlg)?.value || '' } });
        dlg.close();
        toast({ approved: 'Adoption approved', rejected: 'Request declined', pending: 'Request moved back to waiting' }[next]);
        refreshRequestCount();
        load();
      } catch (err) { toast(err.message, 'error'); }
    });
  }));
}
