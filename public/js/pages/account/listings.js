// My Listings: the pets the member posted for adoption.
import { $, $$, esc, param } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initPortal } from '../../core/layout.js';
import { LABELS, ageLabel, timeAgo } from '../../core/format.js';
import { petThumb, statusBadge, hiddenBadge, checklistPill } from '../../core/components.js';
import { toast, busy, errorBox, emptyState, confirmDialog } from '../../core/ui.js';
import { openPetForm } from './pet-form.js';
import { onLiveChange } from '../../core/live.js';

const me = await initPortal({
  active: 'listings', title: 'My Listings', subtitle: 'Pets you have posted for adoption',
  actions: `<button class="btn btn-primary btn-sm" id="add-pet">${icon('plus')}Post a pet</button>`,
});

let pets = [];
let status = 'all';

if (me) {
  $('#add-pet').addEventListener('click', () => openPetForm(null, load, me));
  $$('#status-filter input').forEach((r) => r.addEventListener('change', () => { status = r.value; render(); }));
  $('#q').addEventListener('input', render);
  await load();
  onLiveChange(load); // request counts and adopted pets update by themselves
  // /account/listings?new=1 (from the website's Rehome a Pet page) opens the form.
  if (param('new')) { history.replaceState(null, '', location.pathname); openPetForm(null, load, me); }
}

async function load() {
  try { pets = (await api('/pets?mine=1')).pets; render(); }
  catch (e) { $('#pets-table').innerHTML = errorBox(e); }
}

function render() {
  const q = $('#q').value.trim().toLowerCase();
  const rows = pets.filter((p) => (status === 'all' || p.status === status) && (!q || `${p.name} ${p.breed || ''}`.toLowerCase().includes(q)));
  const table = $('#pets-table');
  if (!rows.length) {
    table.innerHTML = pets.length
      ? emptyState({ ic: 'search', title: 'No pets match this view', text: 'Try another filter or search term.' })
      : emptyState({ ic: 'house', title: 'You have not posted any pets yet', text: 'Rehoming a pet, or found a stray that needs a family? Post it here and review the requests you receive.', action: '<button type="button" class="btn btn-primary" id="add-first">Post a pet</button>' });
    $('#add-first')?.addEventListener('click', () => openPetForm(null, load, me));
    return;
  }
  table.innerHTML = `<table class="table-cards">
    <thead><tr><th>Pet</th><th>Status</th><th>Health checklist</th><th class="num">Views</th><th class="num">Requests</th><th>Listed</th><th class="num">Actions</th></tr></thead>
    <tbody>${rows.map((p) => `<tr>
      <td><a class="cell-main" href="/account/pet?id=${p.id}">${petThumb(p)}<span>${esc(p.name)}<span class="sub">${esc(LABELS.species[p.species])} · ${esc(ageLabel(p.ageMonths))}</span></span></a></td>
      <td data-label="Status"><div class="row" style="gap:6px">${statusBadge(p.status)}${p.hiddenAt ? hiddenBadge() : ''}</div></td>
      <td data-label="Health">${checklistPill(p.healthChecklist)}</td>
      <td class="num" data-label="Views">${p.views || 0}</td>
      <td class="num" data-label="Requests">${p.pendingRequests ? `<a href="/account/requests" class="badge b-warn plain" title="Waiting for your decision">${p.pendingRequests} new</a>` : '<span class="muted">0</span>'}</td>
      <td style="white-space:nowrap" class="small muted" data-label="Listed">${esc(timeAgo(p.createdAt))}</td>
      <td data-label="Actions"><div class="actions">
        ${p.status === 'available'
    ? `<button class="btn btn-soft btn-icon btn-sm" data-adopted="${p.id}" title="Mark as adopted" aria-label="Mark ${esc(p.name)} as adopted">${icon('heart-handshake')}</button>`
    : ''}
        ${p.status === 'adopted'
    ? (p.approvedAdopter
      ? `<span class="btn btn-soft btn-icon btn-sm is-locked" title="Adopted: the listing is locked" aria-label="${esc(p.name)} was adopted, so the listing is locked">${icon('lock')}</span>`
      : `<button class="btn btn-soft btn-icon btn-sm" data-relist="${p.id}" title="List again" aria-label="List ${esc(p.name)} again">${icon('undo-2')}</button>`)
    : `<button class="btn btn-soft btn-icon btn-sm" data-edit="${p.id}" title="Edit" aria-label="Edit ${esc(p.name)}">${icon('pencil')}</button>`}
        <button class="btn btn-danger btn-icon btn-sm" data-del="${p.id}" title="Remove listing" aria-label="Remove ${esc(p.name)}">${icon('trash-2')}</button>
      </div></td>
    </tr>`).join('')}</tbody></table>
    ${rows.some((p) => p.status === 'adopted') ? `<p class="small muted" style="margin:16px 0 0">${icon('lock')} Adopted listings are locked and can no longer be edited. A pet you marked as adopted by mistake can be listed again; an adoption you approved is undone in <a href="/account/requests">Adoption Requests</a>.</p>` : ''}
    ${rows.some((p) => p.hiddenAt) ? `<p class="small muted" style="margin:16px 0 0">${icon('info')} Listings marked <b>Hidden</b> were reported by several members and are no longer shown to others.</p>` : ''}`;

  const find = (id) => pets.find((p) => p.id === Number(id));
  $$('[data-edit]', table).forEach((b) => b.addEventListener('click', () => openPetForm(find(b.dataset.edit), load, me)));
  $$('[data-adopted]', table).forEach((b) => b.addEventListener('click', async () => {
    const pet = find(b.dataset.adopted);
    const ok = await confirmDialog({ title: `Did ${pet.name} find a home?`, text: 'Use this if the pet was adopted outside FurEver Found. Any requests still waiting will be closed.', confirmLabel: 'Mark as adopted', tone: 'success', ic: 'heart-handshake' });
    if (!ok) return;
    await busy(b, async () => {
      try { await api('/pets/' + pet.id, { method: 'PUT', body: { status: 'adopted' } }); toast(`${pet.name} is marked as adopted`); await load(); }
      catch (e) { toast(e.message, 'error'); }
    });
  }));
  $$('[data-relist]', table).forEach((b) => b.addEventListener('click', async () => {
    const pet = find(b.dataset.relist);
    const ok = await confirmDialog({ title: `List ${pet.name} again?`, text: `${pet.name} will be available for adoption again and can be edited.`, confirmLabel: 'List again', ic: 'undo-2' });
    if (!ok) return;
    await busy(b, async () => {
      try { await api('/pets/' + pet.id, { method: 'PUT', body: { status: 'available' } }); toast(`${pet.name} is available for adoption again`); await load(); }
      catch (e) { toast(e.message, 'error'); }
    });
  }));
  $$('[data-del]', table).forEach((b) => b.addEventListener('click', async () => {
    const pet = find(b.dataset.del);
    const ok = await confirmDialog({ title: `Remove ${pet.name}?`, text: 'The listing and every adoption request for it will be deleted. This cannot be undone.', confirmLabel: 'Remove listing', tone: 'danger', ic: 'trash-2' });
    if (!ok) return;
    await busy(b, async () => {
      try { await api('/pets/' + pet.id, { method: 'DELETE' }); toast(`${pet.name} was removed`); await load(); }
      catch (e) { toast(e.message, 'error'); }
    });
  }));
}
