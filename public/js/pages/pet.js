// Pet profile, on the website (/pet) and in the dashboard (/account/pet).
import { $, esc, param, formData } from '../core/dom.js';
import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { initPage } from '../core/layout.js';
import { links, inPortal } from '../core/links.js';
import { wirePersonFields, checkForm } from '../core/validate.js';
import { LABELS, ageLabel, cap, fmtDate, timeAgo } from '../core/format.js';
import { petMedia, scoreRing, reasonsList, checkItem, avatar, healthBadge } from '../core/components.js';
import { toast, busy, errorBox, emptyState, alertBox, modal, confirmDialog } from '../core/ui.js';
import { onLiveChange } from '../core/live.js';
import { openMemberReport } from '../core/report-member.js';

const page = $('#page');
const me = await initPage('pets', { title: 'Pet Profile' });
const id = param('id');

const notFound = (msg) => {
  page.innerHTML = `<div class="card" style="max-width:560px;margin:40px auto">${emptyState({ ic: 'paw-print', title: msg, text: 'The pet may have been adopted or the listing removed.', action: `<a class="btn btn-primary" href="${links.pets()}">Browse pets</a>` })}</div>`;
};

// live: a real-time refresh of the open page, so it does not count as a view.
async function load(live = false) {
  if (!id) return notFound('No pet selected');
  try { render(await api('/pets/' + encodeURIComponent(id) + (live === true ? '?silent=1' : ''))); }
  catch (e) { notFound(e.status === 404 ? 'Pet not found' : e.message); }
}
await load();
if (id) onLiveChange(() => load(true));

function render(data) {
  const { pet, owner, healthChecklist, match, ageGroup } = data;
  document.title = `${pet.name} | FurEver Found`;
  const compat = (title, v, ic) => `<div class="${v}"><span class="ico ico-sm">${icon(ic)}</span>${title}<b>${esc(LABELS.yesNo[v])}</b></div>`;
  const fact = (ic, dt, dd) => `<div><span class="ico ico-sm">${icon(ic)}</span><div><dt>${dt}</dt><dd>${dd}</dd></div></div>`;
  const temperament = (pet.temperament || []).map((t) => `<span class="tag">${esc(cap(t))}</span>`).join('') || '<span class="muted small">Not described yet</span>';

  page.innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="${pet.isMine ? '/account/listings' : links.pets()}">${icon('arrow-left')}${pet.isMine ? 'My Listings' : 'All pets'}</a><span>/</span><span>${esc(pet.name)}</span></nav>
    ${pet.hiddenAt ? alertBox('error', `<b>This listing is hidden.</b> Several members reported it, so it is no longer shown to others. You can still edit or remove it.`, 'eye-off') : ''}
    <div class="profile">
      <div class="profile-media stack">
        <div class="profile-photo">${petMedia(pet, { badge: true, eager: true })}</div>
        ${pet.isMine ? '' : matchBlock(pet, match)}
        ${ownerBlock(owner, pet, me && !pet.isMine ? data.reportedOwner : null)}
      </div>
      <div class="stack">
        <div class="profile-title">
          <h1>${esc(pet.name)}</h1>
          <div class="sub">
            <span>${icon(pet.species === 'cat' ? 'cat' : 'dog')}${esc(pet.breed || LABELS.species[pet.species])}</span>
            <span>${icon('user')}${esc(LABELS.sex[pet.sex])}</span>
            <span>${icon('cake')}${esc(ageLabel(pet.ageMonths))} (${esc(LABELS.ageGroup[ageGroup])})</span>
          </div>
        </div>
        <div id="action">${pet.isMine ? ownerActions(pet, data.pendingRequests, data.approvedAdopter) : actionBlock(pet, data.myApplication, data.ownerContact)}</div>
        ${pet.description ? `<p class="lead" style="margin:0;white-space:pre-line">${esc(pet.description)}</p>` : ''}
        <dl class="kv">
          ${fact('ruler', 'Size', esc(LABELS.size[pet.size]))}
          ${fact('palette', 'Colour', esc(pet.color || 'Not given'))}
          ${fact('zap', 'Energy level', esc(LABELS.energy[pet.energy]))}
          ${fact('badge-check', 'Training', esc(LABELS.training[pet.training]))}
          ${fact('clock', 'Can be left alone', esc(LABELS.aloneTolerance[pet.aloneTolerance]))}
          ${fact('trees', 'Needs a yard', pet.needsYard ? 'Yes' : 'No')}
          ${fact('map-pin', 'Location', esc(pet.location))}
          ${fact('calendar', 'Listed', esc(fmtDate(pet.createdAt)))}
        </dl>
        <div class="card card-pad"><h3>Personality</h3><div class="tags">${temperament}</div></div>
        <div><h3>Gets along with</h3><div class="compat">${compat('Children', pet.goodWithKids, 'baby')}${compat('Dogs', pet.goodWithDogs, 'dog')}${compat('Cats', pet.goodWithCats, 'cat')}</div></div>
        ${pet.specialNeeds ? alertBox('info', `<b>Special needs.</b> ${esc(pet.specialNeedsNotes || 'Requires extra care.')}`, 'heart') : ''}
        <div class="card card-pad">
          <div class="card-head"><div class="card-title"><span class="ico ico-success">${icon('stethoscope')}</span><div><h3>Health checklist</h3><p class="card-sub">${healthChecklist.passed} of ${healthChecklist.total} checks, as stated by the owner</p></div></div>${healthBadge(pet.healthStatus)}</div>
          <ul class="checks">${healthChecklist.checks.map((c) => checkItem(c.ok ? 'ok' : 'adv', esc(c.text))).join('')}</ul>
          <p class="small muted" style="margin:16px 0 0">Ask the owner for vet records when you meet. <a href="${links.rules()}">About the checklist</a></p>
        </div>
        ${!pet.isMine && me ? `<p class="small" style="margin:0">${data.reported
    ? `<span class="muted">${icon('flag')} You reported this listing. Thank you for keeping FurEver Found safe.</span>`
    : `<button type="button" class="link-btn muted" id="report-btn">${icon('flag')}Report this listing</button>`}</p>` : ''}
      </div>
    </div>`;

  $('#apply-btn')?.addEventListener('click', () => openApply(pet));
  $('#report-btn')?.addEventListener('click', () => openReport(pet));
  $('#report-owner-btn')?.addEventListener('click', async () => {
    if (await openMemberReport(owner.name, { petId: pet.id })) await load(true);
  });
  $('#edit-btn')?.addEventListener('click', () => import('./account/pet-form.js').then(({ openPetForm }) => openPetForm(pet, load, me)));
  $('#adopted-btn')?.addEventListener('click', () => markAdopted(pet));
  $('#relist-btn')?.addEventListener('click', () => relist(pet));
  $('#remove-btn')?.addEventListener('click', () => removeListing(pet));
}

// reported: for a logged-in member viewing someone else's pet, whether they
// already reported the owner (true / false); null hides the report link.
function ownerBlock(owner, pet, reported = null) {
  if (!owner) return '';
  const report = reported === null ? ''
    : reported
      ? `<p class="small muted" style="margin:14px 0 0">${icon('flag')} You reported this member. The FurEver Found team is reviewing it.</p>`
      : `<p class="small" style="margin:14px 0 0"><button type="button" class="link-btn muted" id="report-owner-btn">${icon('flag')}Report this member</button></p>`;
  return `<div class="card card-pad owner-card">
    <span class="label">${pet.isMine ? 'Your listing' : 'Posted by'}</span>
    <div class="row" style="margin-top:12px;flex-wrap:nowrap">${avatar(owner.name, '', owner.avatar)}<div><b>${esc(owner.name)}</b><div class="small muted">Member since ${esc(fmtDate(owner.memberSince))}</div></div></div>
    <ul class="list small" style="margin-top:14px">
      <li><span class="muted">${icon('house')} Pets listed</span><b>${owner.listings}</b></li>
      <li><span class="muted">${icon('heart-handshake')} Found homes</span><b>${owner.rehomed}</b></li>
    </ul>
    ${report}
  </div>`;
}

function ownerActions(pet, pending, approvedAdopter) {
  // An adopted pet's listing is locked (the server refuses edits too).
  if (pet.status === 'adopted') {
    const how = approvedAdopter
      ? `You approved an adopter, so this listing is locked and can no longer be edited. To change that decision, open <a href="${links.requests()}">Adoption Requests</a> and choose the Approved filter.`
      : 'You marked this pet as adopted, so the listing is locked and can no longer be edited. If that was a mistake, you can list the pet again.';
    return `<div class="card card-pad stack-sm">
      ${alertBox('success', `<b>${esc(pet.name)} found a home.</b> ${how}`, 'lock')}
      <div class="row btn-row" style="gap:10px">
        ${approvedAdopter ? '' : `<button type="button" class="btn btn-soft btn-sm" id="relist-btn">${icon('undo-2')}List again</button>`}
        <button type="button" class="btn btn-danger btn-sm" id="remove-btn">${icon('trash-2')}Remove</button>
      </div>
    </div>`;
  }
  const requests = pending
    ? `<a class="btn btn-primary btn-block" href="${links.requests()}">${icon('inbox')}Review ${pending} adoption request${pending === 1 ? '' : 's'}</a>`
    : `<p class="small muted" style="margin:0">No adoption requests waiting. Listed ${esc(timeAgo(pet.createdAt).toLowerCase())}, viewed ${pet.views || 0} times.</p>`;
  return `<div class="card card-pad stack-sm">
    ${requests}
    <div class="row btn-row" style="gap:10px">
      <button type="button" class="btn btn-soft btn-sm" id="edit-btn">${icon('pencil')}Edit listing</button>
      ${pet.status === 'available' ? `<button type="button" class="btn btn-soft btn-sm" id="adopted-btn">${icon('heart-handshake')}Mark as adopted</button>` : ''}
      <button type="button" class="btn btn-danger btn-sm" id="remove-btn">${icon('trash-2')}Remove</button>
    </div>
  </div>`;
}

function actionBlock(pet, app, ownerContact) {
  if (app?.status === 'approved') {
    const c = ownerContact;
    return alertBox('success', `<b>Your adoption of ${esc(pet.name)} was approved!</b>${app.ownerNote ? `<br>${esc(app.ownerNote)}` : ''}${c ? `<br>Contact ${esc(c.name)}: ${c.phone ? `<a href="tel:${esc(c.phone.replace(/\s/g, ''))}">${esc(c.phone)}</a> · ` : ''}<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}`, 'heart-handshake');
  }
  if (pet.status === 'adopted') return alertBox('success', `${esc(pet.name)} has already found a loving home.`, 'heart-handshake');
  if (!me) return `<a class="btn btn-primary btn-lg btn-block" href="/login?next=${encodeURIComponent(location.pathname + location.search)}">${icon('log-in')}Log in to apply for ${esc(pet.name)}</a>`;
  if (app?.status === 'pending') return alertBox('success', `You applied on ${esc(fmtDate(app.createdAt))}. The owner will review your request. <a href="${links.applications()}">Track it in My Applications</a>.`, 'circle-check');
  const prev = app?.status === 'rejected'
    ? alertBox('warn', `Your previous request was not approved.${app.ownerNote ? ` Owner's note: ${esc(app.ownerNote)}` : ''} You may apply again.`, 'info') + '<div style="height:12px"></div>'
    : '';
  return `${prev}<button class="btn btn-primary btn-lg btn-block" id="apply-btn">${icon('heart')}Apply to adopt ${esc(pet.name)}</button>`;
}

function matchBlock(pet, match) {
  if (pet.status !== 'available') return '';
  const quiz = (text) => `<div class="card card-pad"><div class="card-title" style="margin-bottom:10px"><span class="ico">${icon('sparkles')}</span><h3>Is ${esc(pet.name)} right for you?</h3></div><p class="muted small">${text}</p><a class="btn btn-primary btn-sm" href="${links.match()}">Take the match questionnaire</a></div>`;
  if (!me) return quiz('Answer a short questionnaire to see your compatibility score.');
  if (!match) return quiz('Complete the match questionnaire to see your compatibility score for every pet.');
  if (!match.eligible) {
    return `<div class="card card-pad"><h3>Your compatibility</h3>${alertBox('error', `Based on your saved answers, ${esc(pet.name)} is not recommended for your household:<ul>${match.excludedBy.map((x) => `<li>${esc(x.reason)} <span class="rule-id">${esc(x.rule)}</span></li>`).join('')}</ul>`, 'triangle-alert')}<p class="small muted" style="margin:14px 0 0">Did your situation change? <a href="${links.match()}">Update your answers</a>.</p></div>`;
  }
  return `<div class="card card-pad">
    <div class="match-box">${scoreRing(match.score, 'lg')}<div><span class="eyebrow" style="margin-bottom:6px">Your compatibility</span><h3 style="margin:0">${esc(match.label)}</h3><p class="small muted" style="margin:4px 0 0">Starts at 50. Each rule below adds or subtracts points.</p></div></div>
    ${reasonsList(match.reasons)}
    <p class="small" style="margin:16px 0 0"><a href="${links.rules()}">How is this calculated?</a> · <a href="${links.match()}">Update my answers</a></p>
  </div>`;
}

function openApply(pet) {
  const dlg = modal({
    title: `Apply to adopt ${pet.name}`,
    body: `<form id="apply-form" class="stack" novalidate>
        <div id="apply-error"></div>
        <p class="small muted" style="margin:0">Your mobile number, address and answers are shared only with the member who posted ${esc(pet.name)}.</p>
        <div class="form-grid">
          <div class="field"><label for="ap-phone">Mobile number</label><div class="input-wrap">${icon('phone')}<input type="tel" id="ap-phone" name="phone" required maxlength="40" autocomplete="tel" value="${esc(me.phone || '')}"></div></div>
          <div class="field"><label for="ap-address">Home address</label><div class="input-wrap">${icon('map-pin')}<input type="text" id="ap-address" name="address" required maxlength="255" autocomplete="street-address" value="${esc(me.address || '')}"></div></div>
          <div class="field full"><label for="ap-reason">Why would you like to adopt ${esc(pet.name)}?</label><textarea id="ap-reason" name="reason" required maxlength="2000" placeholder="Tell the owner about your household, your daily routine and how you plan to care for the pet."></textarea></div>
          <label class="switch full"><input type="checkbox" name="homeVisitOk" value="true" checked><span class="track"></span>I am open to a home visit or video call with the owner</label>
          <label class="check full"><input type="checkbox" name="agree" value="true" required>I commit to responsible pet ownership, including proper food, shelter and veterinary care, and I will never abandon or sell the pet.</label>
        </div>
      </form>`,
    foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="apply-form" class="btn btn-primary" id="apply-submit">${icon('send')}Send application</button>`,
  });
  const form = $('#apply-form', dlg);
  wirePersonFields(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#apply-error', dlg).innerHTML = '';
    const problem = checkForm(form, {
      reason: `Please tell the owner why you would like to adopt ${pet.name}.`,
      agree: 'Please confirm the responsible ownership agreement.',
    });
    if (problem) { $('#apply-error', dlg).innerHTML = errorBox(problem); return; }
    const v = formData(form);
    await busy($('#apply-submit', dlg), async () => {
      try {
        await api('/applications', { method: 'POST', body: { ...v, petId: pet.id } });
        dlg.close();
        toast(`Your application for ${pet.name} was sent`);
        await load();
      } catch (err) {
        $('#apply-error', dlg).innerHTML = errorBox(err);
        $('#apply-error', dlg).scrollIntoView({ block: 'nearest' });
      }
    });
  });
}

function openReport(pet) {
  const reasons = Object.entries(LABELS.reportReason);
  const dlg = modal({
    title: `Report ${pet.name}'s listing`,
    size: 'sm',
    body: `<form id="report-form" class="stack" novalidate>
      <div id="report-error"></div>
      <p class="small muted" style="margin:0">Reports are anonymous. A listing reported by several members is hidden automatically.</p>
      <fieldset class="stack-sm" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:8px">What is wrong with this listing?</legend>
        ${reasons.map(([v, t], i) => `<label class="check"><input type="radio" name="reason" value="${v}" ${i === 0 ? 'required' : ''}>${esc(t)}</label>`).join('')}
      </fieldset>
      <div class="field"><label for="rp-details">Details <span class="faint">(optional)</span></label><textarea id="rp-details" name="details" maxlength="500" placeholder="Anything that helps explain the problem"></textarea></div>
    </form>`,
    foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="report-form" class="btn btn-danger" id="report-submit">${icon('flag')}Send report</button>`,
  });
  const form = $('#report-form', dlg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#report-error', dlg);
    err.innerHTML = '';
    const problem = checkForm(form, { reason: 'Please choose what is wrong with this listing.' });
    if (problem) { err.innerHTML = errorBox(problem); return; }
    await busy($('#report-submit', dlg), async () => {
      try {
        const out = await api(`/pets/${pet.id}/report`, { method: 'POST', body: formData(form) });
        dlg.close();
        toast(out.hidden ? 'Thank you. This listing is now hidden.' : 'Thank you for your report');
        if (out.hidden) location.href = links.pets(); else await load();
      } catch (ex) { err.innerHTML = errorBox(ex); }
    });
  });
}

async function markAdopted(pet) {
  const ok = await confirmDialog({ title: `Did ${pet.name} find a home?`, text: 'Use this if the pet was adopted outside FurEver Found. Any requests still waiting will be closed.', confirmLabel: 'Mark as adopted', tone: 'success', ic: 'heart-handshake' });
  if (!ok) return;
  try { await api('/pets/' + pet.id, { method: 'PUT', body: { status: 'adopted' } }); toast(`${pet.name} is marked as adopted`); await load(); }
  catch (e) { toast(e.message, 'error'); }
}

async function relist(pet) {
  const ok = await confirmDialog({ title: `List ${pet.name} again?`, text: `${pet.name} will be available for adoption again and can be edited.`, confirmLabel: 'List again', ic: 'undo-2' });
  if (!ok) return;
  try { await api('/pets/' + pet.id, { method: 'PUT', body: { status: 'available' } }); toast(`${pet.name} is available for adoption again`); await load(); }
  catch (e) { toast(e.message, 'error'); }
}

async function removeListing(pet) {
  const ok = await confirmDialog({ title: `Remove ${pet.name}?`, text: 'The listing and every adoption request for it will be deleted. This cannot be undone.', confirmLabel: 'Remove listing', tone: 'danger', ic: 'trash-2' });
  if (!ok) return;
  try { await api('/pets/' + pet.id, { method: 'DELETE' }); toast(`${pet.name} was removed`); location.href = inPortal ? '/account/listings' : links.pets(); }
  catch (e) { toast(e.message, 'error'); }
}
