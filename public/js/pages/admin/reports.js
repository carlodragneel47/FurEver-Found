// Admin Reports: members and listings reported by other members.
//
// Members: ban the member, or dismiss the reports when there is no problem.
// Reports made from a chat can be read in context (View conversation).
// Listings: show the listing again, hide it, remove it, or ban its owner.
// Listings reported by three members are already hidden automatically.
import { $, $$, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initAdmin, refreshReportCount } from '../../core/layout.js';
import { LABELS, fmtDate, timeAgo, plural } from '../../core/format.js';
import { avatar, petThumb, statusBadge } from '../../core/components.js';
import { toast, errorBox, emptyState, confirmDialog } from '../../core/ui.js';
import { onLiveChange } from '../../core/live.js';
import { banMember, unbanMember, bannedBadge, viewConversation, viewListing } from './shared.js';

const RESOLUTION = {
  banned: ['b-danger', 'Member banned'], dismissed: ['b-muted', 'Dismissed'],
  restored: ['b-success', 'Listing shown again'], hidden: ['b-warn', 'Listing hidden'],
};

const me = await initAdmin({ active: 'reports', title: 'Reports' });
let groups = [];

const choice = (name) => $(`input[name="${name}"]:checked`).value;

async function load(live = false) {
  const kind = choice('kind');
  const status = choice('status');
  if (!live) $('#list').innerHTML = '<div class="spinner" role="status" aria-label="Loading"></div>';
  try {
    const [counts, out] = await Promise.all([api('/admin/counts'), api(`/admin/reports/${kind}?status=${status}`)]);
    for (const [id, n] of [['count-members', counts.reportedMembers], ['count-listings', counts.reportedListings]]) {
      $('#' + id).textContent = n || '';
      $('#' + id).hidden = !n;
    }
    groups = out.groups;
    render(kind, status);
  } catch (e) { $('#list').innerHTML = errorBox(e); }
}

function render(kind, status) {
  if (!groups.length) {
    $('#list').innerHTML = `<div class="card">${emptyState(status === 'open'
      ? { ic: 'shield-check', title: 'Nothing to review', text: `No ${kind === 'members' ? 'member' : 'listing'} has a report waiting. New reports from members will appear here.` }
      : { ic: 'flag', title: 'No reviewed reports yet', text: 'Reports you dismiss, or that end in a ban or a hidden listing, are kept here.' })}</div>`;
    return;
  }
  $('#list').innerHTML = groups.map((g, i) => (kind === 'members' ? memberCard(g, i, status) : listingCard(g, i, status))).join('');
  wire(kind);
}

// One report: the reason, the reporter's words, who and when.
function reportItem(r, reasons, { reportedId } = {}) {
  const res = r.resolution && RESOLUTION[r.resolution];
  const where = r.applicationId
    ? ` · in the chat about ${esc(r.pet?.name || 'a pet')} <button type="button" class="link-btn" data-convo="${r.applicationId}" data-reported="${esc(reportedId || '')}">${icon('message-circle')}View conversation</button>`
    : r.pet ? ` · on ${esc(r.pet.name)}'s listing` : '';
  return `<li class="report-item">
    <div class="report-reason"><b>${esc(reasons[r.reason] || r.reason)}</b>${res ? `<span class="badge plain ${res[0]}">${res[1]}</span>` : ''}</div>
    ${r.details ? `<blockquote>${esc(r.details)}</blockquote>` : ''}
    <div class="small muted">Reported by ${esc(r.reporter?.name || 'a deleted account')} · <time title="${esc(fmtDate(r.createdAt))}">${esc(timeAgo(r.createdAt))}</time>${where}</div>
  </li>`;
}

function memberCard(g, i, status) {
  const m = g.member;
  const actions = m.bannedAt
    ? `<button type="button" class="btn btn-soft btn-sm" data-act="unban" data-i="${i}">${icon('undo-2')}Unban</button>`
    : `<button type="button" class="btn btn-danger btn-sm" data-act="ban" data-i="${i}">${icon('ban')}Ban member</button>
       ${status === 'open' ? `<button type="button" class="btn btn-soft btn-sm" data-act="dismiss" data-i="${i}">${icon('check')}Dismiss reports</button>` : ''}`;
  return `<article class="card card-pad report-card">
    <header class="report-head">
      <div class="report-who">${avatar(m.name, '', m.avatar)}<div><b>${esc(m.name)}</b> ${bannedBadge(m)}<span class="small muted">${esc(m.email)}${m.phone ? ` · ${esc(m.phone)}` : ''}</span><span class="small muted">Member since ${esc(fmtDate(m.memberSince))} · ${plural(m.listings, 'listing')}</span></div></div>
      <span class="badge ${status === 'open' ? 'b-warn' : 'b-muted'}">${icon('flag')}${plural(g.reports.length, 'report')}</span>
    </header>
    ${m.bannedAt && m.banReason ? `<p class="small report-ban">${icon('ban')}<span><b>Banned ${esc(fmtDate(m.bannedAt))}:</b> ${esc(m.banReason)}</span></p>` : ''}
    <ul class="report-list">${g.reports.map((r) => reportItem(r, LABELS.memberReportReason, { reportedId: m.id })).join('')}</ul>
    <footer class="report-actions btn-row">${actions}</footer>
  </article>`;
}

function listingCard(g, i, status) {
  const { pet, owner } = g;
  const open = status === 'open';
  const actions = [
    `<button type="button" class="btn btn-soft btn-sm" data-act="view" data-i="${i}">${icon('eye')}View listing</button>`,
    open || pet.hiddenAt ? `<button type="button" class="btn btn-success btn-sm" data-act="restore" data-i="${i}">${icon('undo-2')}${pet.hiddenAt ? 'Show again' : 'Keep listed'}</button>` : '',
    !pet.hiddenAt ? `<button type="button" class="btn btn-soft btn-sm" data-act="hide" data-i="${i}">${icon('eye-off')}Hide listing</button>` : '',
    `<button type="button" class="btn btn-danger btn-sm" data-act="remove" data-i="${i}">${icon('trash-2')}Remove listing</button>`,
    owner && !owner.bannedAt ? `<button type="button" class="btn btn-danger btn-sm" data-act="ban-owner" data-i="${i}">${icon('ban')}Ban owner</button>` : '',
  ].join('');
  return `<article class="card card-pad report-card">
    <header class="report-head">
      <div class="report-who">${petThumb(pet)}<div><b>${esc(pet.name)}</b> ${statusBadge(pet.status)}${pet.hiddenAt ? ` <span class="badge b-danger">${icon('eye-off')}Hidden</span>` : ''}
        <span class="small muted">${esc(LABELS.species[pet.species])}${pet.breed ? ` · ${esc(pet.breed)}` : ''} · posted ${esc(fmtDate(pet.createdAt))}</span>
        <span class="small muted">By ${owner ? `${esc(owner.name)} (${esc(owner.email)}) ${bannedBadge(owner)}` : 'a deleted account'}</span></div></div>
      <span class="badge ${open ? 'b-warn' : 'b-muted'}">${icon('flag')}${plural(g.reports.length, 'report')}</span>
    </header>
    <ul class="report-list">${g.reports.map((r) => reportItem(r, LABELS.reportReason)).join('')}</ul>
    <footer class="report-actions btn-row">${actions}</footer>
  </article>`;
}

function wire(kind) {
  $$('[data-convo]').forEach((b) => b.addEventListener('click', () => viewConversation(b.dataset.convo, b.dataset.reported)));
  $$('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const g = groups[Number(b.dataset.i)];
    const changed = kind === 'members' ? await memberAction(b.dataset.act, g) : await listingAction(b.dataset.act, g);
    if (changed) { await load(true); refreshReportCount(); }
  }));
}

async function memberAction(act, { member }) {
  if (act === 'ban') return banMember(member);
  if (act === 'unban') return unbanMember(member);
  if (act === 'dismiss') {
    const ok = await confirmDialog({ title: `Dismiss the reports about ${member.name}?`, text: 'Use this when the member did nothing wrong. The reports move to Reviewed, and the member is not told.', confirmLabel: 'Dismiss reports', ic: 'check' });
    return ok && run(`/admin/reports/members/${member.id}/dismiss`, 'POST', 'Reports dismissed');
  }
  return false;
}

async function listingAction(act, { pet, owner }) {
  if (act === 'view') { viewListing(pet, owner); return false; }
  if (act === 'ban-owner') return banMember(owner);
  if (act === 'restore') {
    const ok = await confirmDialog({ title: `Keep ${pet.name}'s listing?`, text: 'The listing is shown to members again and its reports are dismissed.', confirmLabel: pet.hiddenAt ? 'Show again' : 'Keep listed', tone: 'success', ic: 'undo-2' });
    return ok && run(`/admin/listings/${pet.id}/restore`, 'POST', `${pet.name}'s listing is shown again`);
  }
  if (act === 'hide') {
    const ok = await confirmDialog({ title: `Hide ${pet.name}'s listing?`, text: 'Only the member who posted it will still see it. They are notified and can edit or remove it.', confirmLabel: 'Hide listing', tone: 'danger', ic: 'eye-off' });
    return ok && run(`/admin/listings/${pet.id}/hide`, 'POST', `${pet.name}'s listing is hidden`);
  }
  if (act === 'remove') {
    const ok = await confirmDialog({ title: `Remove ${pet.name}'s listing?`, text: 'The listing, its photo and every adoption request for it are deleted, and the member who posted it is notified. This cannot be undone.', confirmLabel: 'Remove listing', tone: 'danger', ic: 'trash-2' });
    return ok && run(`/admin/listings/${pet.id}`, 'DELETE', `${pet.name}'s listing was removed`);
  }
  return false;
}

async function run(path, method, done) {
  try { await api(path, { method }); toast(done); return true; }
  catch (err) { toast(err.message, 'error'); return false; }
}

// ------------------------------------------------------------------ start
// Last, so every helper above is defined before the page uses it.
if (me) {
  const kind = new URLSearchParams(location.search).get('kind');
  if (kind === 'listings') $('input[name="kind"][value="listings"]').checked = true;
  $('#kind').addEventListener('change', () => load());
  $('#status').addEventListener('change', () => load());
  load();
  onLiveChange(() => load(true));
}
