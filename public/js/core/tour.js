// The dashboard walkthrough: a short guided tour of the member dashboard,
// shown on a new member's first visit and again from the account menu
// ("Take the tour").
//
// Each step lights up one part of the top bar and explains it in a card next
// to it. It runs in a modal <dialog>, so the keyboard stays inside the tour
// (Tab, arrow keys, Esc to close) and live updates wait until it is closed.
// On small screens the menu items are folded into the menu button, so those
// steps light up the menu button instead.
import { esc } from './dom.js';
import { icon } from './icons.js';
import { firstName } from './format.js';

// target: what to light up (none: a card in the middle of the screen).
const STEPS = [
  { title: 'Welcome to FurEver Found, {name}!', ic: 'paw-print',
    text: 'This is your dashboard, where you adopt and rehome pets. Here is a quick look around. It takes less than a minute.' },
  { target: '#app-nav a[href="/account/pets"]', title: 'Browse pets', ic: 'paw-print',
    text: 'Every dog and cat posted by the community. Filter by species, size, age or sex, and open a pet to see its health details and apply.' },
  { target: '#app-nav a[href="/account/match"]', title: 'Find a match', ic: 'sparkles',
    text: 'Answer 10 questions about your home and daily life. Every available pet gets a match score, with the reasons behind it.' },
  { target: '#app-nav a[href="/account/applications"]', title: 'My applications', ic: 'clipboard-list',
    text: 'The adoption requests you sent, and where each one stands: waiting, approved or declined.' },
  { target: '#app-nav a[href="/account/listings"]', title: 'My listings', ic: 'house',
    text: 'Rehoming a pet? Post it here with a photo and its health details, then edit it or mark it adopted.' },
  { target: '#app-nav a[href="/account/requests"]', title: 'Requests', ic: 'inbox',
    text: 'When someone wants to adopt one of your pets, their request arrives here. Approve one and the others are closed for you.' },
  { target: '#app-nav a[href="/account/messages"]', title: 'Messages', ic: 'message-circle',
    text: 'Each request has its own chat between the adopter and the owner. If someone behaves badly, report them from the chat menu.' },
  { target: '#notif', title: 'Notifications', ic: 'bell',
    text: 'The bell tells you when someone applies for your pet, or when your request is approved or declined.' },
  { target: '.account-btn', title: 'Your account', ic: 'user',
    text: 'Edit your profile and password, read how matching works, or take this tour again.' },
  { title: 'You are all set!', ic: 'heart-handshake', last: true,
    text: 'Start by finding the pets that suit your home, or browse them all.' },
];

let open = false;

// first: the automatic tour on a new member's first visit. Finishing or
// skipping it is saved, so it is not shown on its own again.
export function startTour(user, { first = false } = {}) {
  if (open) return;
  open = true;
  const opener = document.activeElement;
  const dlg = document.createElement('dialog');
  dlg.className = 'tour';
  dlg.setAttribute('aria-labelledby', 'tour-title');
  dlg.innerHTML = `<div class="tour-spot" aria-hidden="true"></div>
    <div class="tour-card" aria-live="polite"></div>`;
  document.body.appendChild(dlg);
  const spot = dlg.querySelector('.tour-spot');
  const card = dlg.querySelector('.tour-card');
  let i = 0;

  const targetOf = (step) => {
    if (!step.target) return null;
    const el = document.querySelector(step.target);
    if (el && el.getClientRects().length) return { el, folded: false };
    // Folded into the menu on small screens.
    const menu = document.querySelector('.app-menu-btn');
    return menu && menu.getClientRects().length ? { el: menu, folded: true } : null;
  };

  function show(n) {
    i = n;
    const step = STEPS[i];
    const target = targetOf(step);
    const title = step.title.replace('{name}', esc(firstName(user.name)));
    const dots = STEPS.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('');
    const actions = step.last
      ? `<a class="btn btn-soft btn-sm" href="/account/pets" data-go>${icon('paw-print')}Browse pets</a>
         <a class="btn btn-primary btn-sm" href="/account/match" data-go>${icon('sparkles')}Find my match</a>`
      : `${i === 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-skip>Skip tour</button>'
          : `<button type="button" class="btn btn-soft btn-sm" data-back>${icon('arrow-left')}Back</button>`}
         <button type="button" class="btn btn-primary btn-sm" data-next>${i === 0 ? 'Show me around' : 'Next'}${icon('arrow-right')}</button>`;
    card.innerHTML = `
      <button type="button" class="btn btn-soft btn-icon btn-sm tour-close" data-skip aria-label="Close the tour">${icon('x')}</button>
      <span class="ico">${icon(step.ic)}</span>
      <h3 id="tour-title">${title}</h3>
      <p>${esc(step.text)}${target?.folded ? ' <b>Open the menu to find it.</b>' : ''}</p>
      <div class="tour-foot">
        ${i > 0 && !step.last ? `<span class="tour-step">${i} of ${STEPS.length - 2}</span>` : '<span class="tour-dots" aria-hidden="true">' + dots + '</span>'}
        <div class="tour-actions">${actions}</div>
      </div>`;
    dlg.classList.toggle('centered', !target);
    place(target?.el);
    card.querySelector('[data-next], [data-go]:last-child')?.focus();
  }

  // Lights up the target and puts the card below it (above it when there is
  // no room), kept inside the screen.
  function place(el) {
    if (!el) { spot.hidden = true; card.style.left = card.style.top = ''; return; }
    spot.hidden = false;
    const r = el.getBoundingClientRect();
    const pad = 6;
    Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const cw = card.offsetWidth; const ch = card.offsetHeight;
    const gap = 14;
    const below = r.bottom + pad + gap;
    const top = below + ch <= innerHeight - 12 ? below : Math.max(12, r.top - pad - gap - ch);
    const left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), innerWidth - cw - 12);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  const reposition = () => place(targetOf(STEPS[i])?.el);
  addEventListener('resize', reposition);
  addEventListener('scroll', reposition, true);

  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-next]')) show(i + 1);
    else if (e.target.closest('[data-back]')) show(i - 1);
    else if (e.target.closest('[data-skip]')) dlg.close();
    else if (e.target.closest('[data-go]')) dlg.close();
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && !STEPS[i].last) show(i + 1);
    if (e.key === 'ArrowLeft' && i > 0) show(i - 1);
  });
  dlg.addEventListener('close', () => {
    open = false;
    removeEventListener('resize', reposition);
    removeEventListener('scroll', reposition, true);
    setTimeout(() => dlg.remove(), 50);
    if (first) markDone(user);
    if (opener?.isConnected) opener.focus();
  });

  dlg.showModal();
  show(0);
}

// Shown on its own once: saved on the account, and in this browser in case
// the server cannot be reached.
const doneKey = (user) => `furever-tour-done-${user.id}`;

// keepalive: still sent when the last step's buttons open another page.
function markDone(user) {
  try { localStorage.setItem(doneKey(user), '1'); } catch { /* private mode */ }
  fetch('/api/auth/tour', { method: 'PUT', credentials: 'same-origin', keepalive: true }).catch(() => {});
}

export function shouldStartTour(user) {
  if (!user || user.role === 'admin' || user.tourDoneAt) return false;
  try { return !localStorage.getItem(doneKey(user)); } catch { return true; }
}
