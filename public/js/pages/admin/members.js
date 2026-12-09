// Admin Members: every member account, with search, the reports waiting
// about each one, and banning or unbanning.
import { $, $$, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initAdmin, refreshReportCount } from '../../core/layout.js';
import { fmtDate } from '../../core/format.js';
import { errorBox, emptyState } from '../../core/ui.js';
import { onLiveChange } from '../../core/live.js';
import { banMember, unbanMember, memberCell, bannedBadge } from './shared.js';

const me = await initAdmin({ active: 'members', title: 'Members' });
let members = [];

if (me) {
  const status = new URLSearchParams(location.search).get('status');
  if (['reported', 'banned'].includes(status)) $(`input[name="filter"][value="${status}"]`).checked = true;
  $('#q').addEventListener('input', render);
  $('#filter').addEventListener('change', render);
  load();
  onLiveChange(load);
}

async function load() {
  try {
    members = (await api('/admin/members')).members;
    render();
  } catch (e) { $('#members').innerHTML = `<div class="card-pad">${errorBox(e)}</div>`; }
}

function render() {
  const q = $('#q').value.trim().toLowerCase();
  const filter = $('input[name="filter"]:checked').value;
  const rows = members.filter((m) => (!q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
    && (filter === 'banned' ? m.bannedAt : filter === 'reported' ? m.openReports > 0 : true));
  if (!rows.length) {
    $('#members').innerHTML = emptyState(q || filter !== 'all'
      ? { ic: 'search', title: 'No members found', text: 'Try another name or email, or show all members.' }
      : { ic: 'users', title: 'No members yet', text: 'Members appear here once they sign up.' });
    return;
  }
  $('#members').innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th scope="col">Member</th><th scope="col">Joined</th><th scope="col" class="num">Listings</th><th scope="col" class="num">Reports waiting</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
    <tbody>${rows.map((m) => `<tr>
      <td>${memberCell(m, m.phone ? ` · ${esc(m.phone)}` : '')}</td>
      <td class="nowrap">${esc(fmtDate(m.memberSince))}</td>
      <td class="num">${m.listings}${m.rehomed ? `<span class="sub muted"> (${m.rehomed} adopted)</span>` : ''}</td>
      <td class="num">${m.openReports ? `<a class="badge b-warn" href="/admin/reports">${icon('flag')}${m.openReports}</a>` : '<span class="muted">0</span>'}</td>
      <td>${m.bannedAt ? `${bannedBadge(m)}<span class="sub muted ban-why">${esc(m.banReason || '')}</span>` : '<span class="badge b-success">Active</span>'}</td>
      <td class="num">${m.bannedAt
        ? `<button type="button" class="btn btn-soft btn-sm" data-unban="${esc(m.id)}">${icon('undo-2')}Unban</button>`
        : `<button type="button" class="btn btn-danger btn-sm" data-ban="${esc(m.id)}">${icon('ban')}Ban</button>`}</td>
    </tr>`).join('')}</tbody></table></div>`;
  const find = (id) => members.find((m) => m.id === id);
  $$('[data-ban]').forEach((b) => b.addEventListener('click', async () => { if (await banMember(find(b.dataset.ban))) { await load(); refreshReportCount(); } }));
  $$('[data-unban]').forEach((b) => b.addEventListener('click', async () => { if (await unbanMember(find(b.dataset.unban))) await load(); }));
}
