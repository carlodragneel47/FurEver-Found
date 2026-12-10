// Admin dashboard: site totals, then the pets posted and adopted
// in a date range, counted per day, week, month or year. The lists under the
// charts are those same pets; each post can be viewed, and deleted with a
// reason that is sent to the member who posted it.
//
// The date range and "Show per" controls sit in one row above everything
// they change: the figures, both charts and both lists use the same range.
import { $, $$, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initAdmin, refreshReportCount } from '../../core/layout.js';
import { LABELS, fmtDate, firstName, plural } from '../../core/format.js';
import { petThumb } from '../../core/components.js';
import { errorBox, emptyState } from '../../core/ui.js';
import { onLiveChange } from '../../core/live.js';
import { periods, countInto, daysBetween, startOfDay, columnChart, chartTable } from './chart.js';
import { viewListing, deleteListing } from './shared.js';

// Series colors (checked for color-blind separation against the cream card).
const POSTED = '#c29a16';
const ADOPTED = '#2f8a5b';
const DAYS_PER_MONTH = 365.25 / 12;
const PAGE = 15; // rows shown in each list before "Show more"

const me = await initAdmin({ active: 'overview', title: 'Dashboard' });
let data = null;
const shown = { posted: PAGE, adopted: PAGE };
// Set when the date range changes: the next load picks the "Show per" that
// suits the range (Day for a month, Month for a year...). Choosing one by hand
// keeps it until the range changes again.
let pickGroup = true;

// ------------------------------------------------------------------ filters
const choice = (name) => $(`input[name="${name}"]:checked`).value;
const toInputDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromInputDate = (v) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };

function wireFilters() {
  const today = startOfDay(new Date());
  $('#from').value = toInputDate(new Date(today.getFullYear(), today.getMonth(), 1));
  $('#to').value = toInputDate(today);
  $('#from').max = $('#to').max = toInputDate(today);
  $('#range').addEventListener('change', () => {
    $('#custom').hidden = choice('range') !== 'custom';
    shown.posted = shown.adopted = PAGE;
    pickGroup = true;
    load();
  });
  $('#group').addEventListener('change', render);
  for (const el of [$('#from'), $('#to')]) el.addEventListener('change', () => { shown.posted = shown.adopted = PAGE; pickGroup = true; load(); });
  $$('[data-table]').forEach((btn) => btn.addEventListener('click', () => toggleTable(btn)));
}

// The selected range as local dates: from (inclusive) and to (exclusive), or
// from = null for all time (the server starts at the first pet posted).
function selectedRange() {
  const tomorrow = startOfDay(new Date(Date.now() + 864e5));
  const today = startOfDay(new Date());
  const r = choice('range');
  if (r === 'all') return { from: null, to: tomorrow };
  if (r === 'year') return { from: new Date(today.getFullYear(), 0, 1), to: tomorrow };
  if (r === 'custom') {
    let from = $('#from').value ? fromInputDate($('#from').value) : today;
    let to = $('#to').value ? fromInputDate($('#to').value) : today;
    if (from > to) [from, to] = [to, from];
    return { from, to: new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) };
  }
  const days = Number(r);
  return { from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1), to: tomorrow };
}

// About 7 to 60 columns whatever the range: per day up to two months, per
// week up to half a year, per month up to five years, then per year.
const groupFor = (days) => (days <= 62 ? 'day' : days <= 183 ? 'week' : days <= 1827 ? 'month' : 'year');

// ------------------------------------------------------------------ data
// live: a real-time refresh, so the page keeps what it shows until the new data arrives.
async function load(live = false) {
  const { from, to } = selectedRange();
  const q = new URLSearchParams({ to: to.toISOString() });
  if (from) q.set('from', from.toISOString());
  if (!live) $('#ranged').classList.add('is-loading');
  try {
    const out = await api('/admin/overview?' + q);
    // All time: the server says when the first pet was posted.
    data = { ...out, from: from || startOfDay(new Date(out.range.from)), to };
    if (pickGroup) {
      pickGroup = false;
      $(`input[name="group"][value="${groupFor(daysBetween(data.from, to))}"]`).checked = true;
    }
    renderNow(out.totals);
    render();
  } catch (e) {
    $('#kpis').innerHTML = `<div class="full" style="grid-column:1/-1">${errorBox(e)}</div>`;
  } finally {
    $('#ranged').classList.remove('is-loading');
  }
}

// ------------------------------------------------------------------ render
function stat(ic, value, lbl, sub, tone = '', href = '') {
  const inner = `<span class="ico ${tone}">${icon(ic)}</span><div><div class="v">${value}</div><div class="l">${lbl}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  return href ? `<a class="card stat" href="${href}">${inner}</a>` : `<div class="card stat">${inner}</div>`;
}

const one = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(n < 10 ? 2 : 1));

function renderNow(t) {
  const reports = t.reportedMembers + t.reportedListings;
  $('#now').innerHTML =
    stat('users', t.members, 'Members', t.banned ? `${t.banned} banned` : 'None banned', '', '/admin/members') +
    stat('paw-print', t.available, 'Pets available', t.hidden ? `${t.hidden} hidden listing${t.hidden === 1 ? '' : 's'}` : 'Listed for adoption') +
    stat('heart-handshake', t.adopted, 'Pets adopted', 'Since the site opened', 'ico-success') +
    stat('flag', reports, 'Reports to review', reports ? `${plural(t.reportedMembers, 'member')}, ${plural(t.reportedListings, 'listing')}` : 'You are all caught up', reports ? 'ico-warn' : '', '/admin/reports');
}

const UNIT_LABEL = { day: 'day', week: 'week', month: 'month', year: 'year' };

function render() {
  if (!data) return;
  const unit = choice('group');
  const { from, to } = data;
  const days = daysBetween(from, to);
  const postedCount = data.posted.length;
  const adoptedCount = data.adopted.length;
  const lastDay = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 1);
  $('#range-text').textContent = `${fmtDate(from.toISOString())} to ${fmtDate(lastDay.toISOString())} (${plural(days, 'day')})`;

  $('#kpis').innerHTML =
    stat('plus', postedCount, 'Pets posted', 'In the selected period') +
    stat('calendar', one(postedCount / days), 'Posted per day', 'Average over the period') +
    // Under a month of data, the monthly figure is a projection: say so.
    stat('chart-column', one(postedCount / (days / DAYS_PER_MONTH)), 'Posted per month', days < 28 ? `Projected from ${plural(days, 'day')}` : 'Average over the period') +
    stat('heart-handshake', adoptedCount, 'Pets adopted', `${one(adoptedCount / days)} a day · ${one(adoptedCount / (days / DAYS_PER_MONTH))} a month`, 'ico-success');

  const posted = countInto(periods(from, to, unit), data.posted.map((p) => p.createdAt));
  const adopted = countInto(periods(from, to, unit), data.adopted.map((p) => p.adoptedAt));
  const per = (n, list) => `${plural(n, 'pet')} · average ${one(n / list.length)} per ${UNIT_LABEL[unit]}`;
  $('#posted-sub').textContent = per(postedCount, posted);
  $('#adopted-sub').textContent = per(adoptedCount, adopted);
  drawChart('posted-chart', posted, POSTED, 'pets posted', unit);
  drawChart('adopted-chart', adopted, ADOPTED, 'pets adopted', unit);
  renderLists();
}

function drawChart(id, list, color, what, unit) {
  const el = $('#' + id);
  columnChart(el, { data: list, color, what, unit: UNIT_LABEL[unit] });
  const table = el.nextElementSibling?.classList.contains('chart-table-box') ? el.nextElementSibling : null;
  const box = table || el.insertAdjacentElement('afterend', Object.assign(document.createElement('div'), { className: 'chart-table-box' }));
  box.innerHTML = chartTable(list, what);
  const on = $(`[data-table="${id}"]`).getAttribute('aria-pressed') === 'true';
  el.hidden = on; box.hidden = !on;
}

function toggleTable(btn) {
  const on = btn.getAttribute('aria-pressed') !== 'true';
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? 'Chart' : 'Table';
  const el = $('#' + btn.dataset.table);
  el.hidden = on;
  el.nextElementSibling.hidden = !on;
}

// ------------------------------------------------------------------ lists
const petCell = (p) => `<span class="cell-main">${petThumb(p)}<span><b>${esc(p.name)}</b><span class="sub">${esc(LABELS.species[p.species])}${p.breed ? ` · ${esc(p.breed)}` : ''}</span></span></span>`;
const ownerCell = (o) => (o ? `${esc(o.name)}${o.banned ? ` <span class="badge b-danger plain">${icon('ban')}Banned</span>` : ''}` : '<span class="muted">Deleted account</span>');
const listingStatus = (p) => (p.hidden
  ? `<span class="badge b-danger">${icon('eye-off')}Hidden</span>`
  : `<span class="badge ${p.status === 'adopted' ? 'b-info' : 'b-success'}">${esc(LABELS.status[p.status])}</span>`);

const actionsCell = (p) => `<td class="cell-actions"><div class="actions"><button type="button" class="btn btn-soft btn-sm" data-view="${p.id}" aria-label="View ${esc(p.name)}'s post">${icon('eye')}View</button><button type="button" class="btn btn-danger btn-sm" data-delete="${p.id}" aria-label="Delete ${esc(p.name)}'s post">${icon('trash-2')}Delete</button></div></td>`;
const ACTIONS_HEAD = '<th scope="col"><span class="sr-only">Actions</span></th>';

// "3 pets posted from Dec 1, 2026 to Dec 11, 2026, newest first"
function listSummary(n, what) {
  const last = new Date(data.to.getFullYear(), data.to.getMonth(), data.to.getDate() - 1);
  const [a, b] = [data.from, last].map((d) => fmtDate(d.toISOString()));
  return `${plural(n, 'pet')} ${what} ${a === b ? `on ${a}` : `from ${a} to ${b}`}${n > 1 ? ', newest first' : ''}`;
}

function table(key, rows, head, row, empty) {
  if (!rows.length) return emptyState(empty);
  const more = rows.length > shown[key]
    ? `<div class="list-more"><button type="button" class="btn btn-soft btn-sm" data-more="${key}">Show ${Math.min(PAGE, rows.length - shown[key])} more of ${rows.length - shown[key]}</button></div>` : '';
  return `<div class="table-wrap"><table class="table-cards"><thead><tr>${head}${ACTIONS_HEAD}</tr></thead><tbody>${rows.slice(0, shown[key]).map(row).join('')}</tbody></table></div>${more}`;
}

function renderLists() {
  $('#posted-list-sub').textContent = listSummary(data.posted.length, 'posted');
  $('#adopted-list-sub').textContent = listSummary(data.adopted.length, 'adopted');
  $('#posted-list').innerHTML = table('posted', data.posted,
    '<th scope="col">Pet</th><th scope="col">Posted by</th><th scope="col">Posted on</th><th scope="col">Status</th>',
    (p) => `<tr><td>${petCell(p)}</td><td data-label="Posted by"><span>${ownerCell(p.owner)}</span></td><td data-label="Posted on" class="nowrap">${esc(fmtDate(p.createdAt))}</td><td data-label="Status">${listingStatus(p)}</td>${actionsCell(p)}</tr>`,
    { ic: 'paw-print', title: 'No pets posted', text: 'No member posted a pet in this period. Try a longer date range.' });
  $('#adopted-list').innerHTML = table('adopted', data.adopted,
    '<th scope="col">Pet</th><th scope="col">Posted by</th><th scope="col">Adopted by</th><th scope="col">Adopted on</th>',
    (p) => `<tr><td>${petCell(p)}</td><td data-label="Posted by"><span>${ownerCell(p.owner)}</span></td><td data-label="Adopted by">${p.adopter ? esc(p.adopter) : '<span class="muted">Outside FurEver Found</span>'}</td><td data-label="Adopted on" class="nowrap">${esc(fmtDate(p.adoptedAt))}</td>${actionsCell(p)}</tr>`,
    { ic: 'heart-handshake', title: 'No adoptions', text: 'No pet was adopted in this period. Try a longer date range.' });
  $$('[data-more]').forEach((b) => b.addEventListener('click', () => { shown[b.dataset.more] += PAGE; renderLists(); }));
  const reloadIf = async (changed) => { if (await changed) { await load(true); refreshReportCount(); } };
  const find = (id) => [...data.posted, ...data.adopted].find((p) => p.id === Number(id));
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => reloadIf(viewListing(b.dataset.view))));
  $$('[data-delete]').forEach((b) => b.addEventListener('click', () => reloadIf(deleteListing(find(b.dataset.delete)))));
}

// ------------------------------------------------------------------ start
// Last, so every helper above is defined before the page uses it.
if (me) {
  const hour = new Date().getHours();
  $('#greeting').textContent = `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${firstName(me.name)}`;
  wireFilters();
  load();
  onLiveChange(() => load(true));
}
