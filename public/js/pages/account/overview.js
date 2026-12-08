// Dashboard home: both sides of the member's activity at a glance.
import { $, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { initPortal } from '../../core/layout.js';
import { PREF_LABELS, firstName, fmtDate, timeAgo } from '../../core/format.js';
import { petCard, petMedia, petThumb, appBadge, appTracker, scoreRing, avatar } from '../../core/components.js';
import { errorBox, emptyState, skeletonCards } from '../../core/ui.js';
import { onLiveChange } from '../../core/live.js';

const me = await initPortal({ active: 'overview', title: 'Dashboard', subtitle: 'Your adoptions and listings at a glance' });
if (me) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#greeting').textContent = `${part}, ${firstName(me.name)}`;
  renderPrefs(me.preferences);
  loadActivity();
  loadMatches(me.preferences);
  onLiveChange(() => { loadActivity(); loadMatches(me.preferences, true); });
}

function stat(ic, value, lbl, sub, tone = '', href = '') {
  const inner = `<span class="ico ${tone}">${icon(ic)}</span><div><div class="v">${value}</div><div class="l">${lbl}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  return href ? `<a class="card stat" href="${href}">${inner}</a>` : `<div class="card stat">${inner}</div>`;
}

async function loadActivity() {
  try {
    const [{ applications: sent }, { applications: received }, { pets }] = await Promise.all([
      api('/applications/mine'), api('/applications/received?status=pending'), api('/pets?mine=1'),
    ]);
    const active = pets.filter((p) => p.status === 'available' && !p.hiddenAt).length;
    const rehomed = pets.filter((p) => p.status === 'adopted').length;
    $('#stats').innerHTML =
      stat('inbox', received.length, 'Requests to review', received.length ? 'Waiting for your decision' : 'You are all caught up', received.length ? 'ico-warn' : '', '/account/requests') +
      stat('house', active, 'Pets listed', rehomed ? `${rehomed} found a home` : 'Available for adoption', 'ico-grad', '/account/listings') +
      stat('clipboard-list', sent.filter((a) => a.status === 'pending').length, 'Applications pending', `${sent.length} sent in total`, '', '/account/applications') +
      stat('heart-handshake', sent.filter((a) => a.status === 'approved').length, 'Adoptions approved', 'Pets you are adopting', 'ico-success', '/account/applications');
    renderRequests(received);
    renderLatest(sent[0]);
  } catch (e) {
    $('#stats').innerHTML = '';
    $('#requests').innerHTML = errorBox(e);
    $('#latest').innerHTML = '';
  }
}

function renderRequests(received) {
  if (!received.length) {
    $('#requests').innerHTML = emptyState({ ic: 'inbox', title: 'No requests waiting', text: 'When someone applies to adopt one of your pets, you will review their request here.', action: '<a class="btn btn-soft" href="/account/listings?new=1">Post a pet</a>' });
    return;
  }
  $('#requests').innerHTML = `<ul class="list">${received.slice(0, 4).map((a) => `
    <li><span class="cell-main">${avatar(a.applicant?.name || '?', 'avatar-sm', a.applicant?.avatar)}<span><b>${esc(a.applicant?.name || 'Deleted account')}</b><span class="sub">wants to adopt ${esc(a.pet?.name || 'your pet')} · ${esc(timeAgo(a.createdAt))}</span></span></span>
      <span class="row" style="gap:10px">${a.pet ? petThumb(a.pet) : ''}${a.matchScore != null ? `<b class="small">${a.matchScore}%</b>` : ''}</span></li>`).join('')}</ul>
    ${received.length > 4 ? `<p class="small muted" style="margin:12px 0 0">And ${received.length - 4} more.</p>` : ''}
    <a class="btn btn-primary btn-sm" style="margin-top:16px" href="/account/requests">${icon('eye')}Review requests</a>`;
}

function renderLatest(a) {
  $('#latest').innerHTML = a
    ? `<div class="latest-app">
        <a class="latest-photo" href="/account/pet?id=${a.pet?.id ?? ''}" aria-label="View ${esc(a.pet?.name || 'pet')}">${a.pet ? petMedia(a.pet) : ''}</a>
        <div class="latest-info">
          <h3>${esc(a.pet?.name || 'Listing removed')}</h3>
          <p class="small muted">${a.ownerName ? `Posted by ${esc(a.ownerName)} · ` : ''}Sent ${esc(fmtDate(a.createdAt))}</p>
          ${appBadge(a.status)}
        </div>
        ${a.matchScore != null ? `<div class="latest-score">${scoreRing(a.matchScore, 'sm')}</div>` : ''}
      </div>
      <div class="latest-tracker">${appTracker(a)}</div>
      ${a.ownerNote ? `<div class="app-note"><b>Note from ${esc(a.ownerName || 'the owner')}:</b> ${esc(a.ownerNote)}</div>` : ''}`
    : emptyState({ ic: 'clipboard-list', title: 'No applications yet', text: 'When you apply for a pet, its progress will appear here.', action: '<a class="btn btn-primary" href="/account/pets">Browse pets</a>' });
}

// live: a real-time refresh, so the current cards stay until the new ones arrive.
async function loadMatches(prefs, live = false) {
  const top = $('#top');
  if (!prefs) {
    top.innerHTML = `<div class="card full">${emptyState({ ic: 'sparkles', title: 'Get personalised recommendations', text: 'Answer the match questionnaire to see the pets that fit your home best.', action: '<a class="btn btn-primary" href="/account/match">Start the questionnaire</a>' })}</div>`;
    return;
  }
  if (!live) top.innerHTML = skeletonCards(3);
  try {
    const out = await api('/match?silent=1', { method: 'POST', body: prefs });
    top.innerHTML = out.results.slice(0, 3).map((r) => petCard(r.pet, { extra: `<div class="row">${scoreRing(r.score, 'sm')}<b class="small">${esc(r.label)}</b></div>` })).join('')
      || `<div class="card full">${emptyState({ ic: 'search', title: 'No matches right now', text: 'New pets are posted every week. Please check back soon.' })}</div>`;
  } catch (e) { top.innerHTML = `<div class="full">${errorBox(e)}</div>`; }
}

function renderPrefs(P) {
  const head = `<div class="card-head"><div class="card-title"><span class="ico">${icon('sparkles')}</span><div><h3>Match profile</h3><p class="card-sub">Used to score every pet you view</p></div></div></div>`;
  if (!P) {
    $('#prefs').innerHTML = `${head}<p class="muted small">You have not answered the match questionnaire yet. It takes about a minute.</p><a class="btn btn-primary btn-block" href="/account/match">Start the questionnaire</a>`;
    return;
  }
  const items = [
    ['paw-print', PREF_LABELS.species[P.species]], ['ruler', PREF_LABELS.size[P.size]], ['cake', PREF_LABELS.age[P.age]],
    ['house', PREF_LABELS.homeType[P.homeType]], ['baby', P.hasChildren ? 'Has children' : 'No children'], ['dog', PREF_LABELS.otherPets[P.otherPets]],
    ['zap', PREF_LABELS.activity[P.activity]], ['clock', PREF_LABELS.hoursAlone[P.hoursAlone]], ['star', PREF_LABELS.experience[P.experience]],
    ['heart', P.specialNeedsOk ? 'Open to special needs' : 'No special needs'],
  ];
  $('#prefs').innerHTML = `${head}<div class="pref-grid">${items.map(([ic, t]) => `<div>${icon(ic)}${esc(t)}</div>`).join('')}</div><a class="btn btn-soft btn-sm btn-block" style="margin-top:18px" href="/account/match">${icon('pencil')}Update answers</a>`;
}
