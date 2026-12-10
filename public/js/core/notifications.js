// The bell in the dashboard's top bar: new adoption requests for the member's
// pets, and decisions on the requests they sent. It reloads with the live
// updates (live.js), so a new notification shows up within a few seconds, with
// a toast, without refreshing the page.
import { $, esc } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { timeAgo } from './format.js';
import { toast } from './ui.js';
import { onLiveChange, onMessageChange } from './live.js';

const TYPES = {
  request_new: { ic: 'inbox', tone: '', toast: 'info' },
  application_approved: { ic: 'heart-handshake', tone: 'ico-success', toast: 'success' },
  application_rejected: { ic: 'circle-x', tone: 'ico-danger', toast: 'info' },
  listing_moderated: { ic: 'triangle-alert', tone: 'ico-danger', toast: 'info' },
  // New chat messages have their own toast (layout.js), so not a second one here.
  message_new: { ic: 'message-circle', tone: '', toast: null },
};
const typeOf = (n) => TYPES[n.type] || { ic: 'bell', tone: '', toast: 'info' };
const currentPage = () => location.pathname + location.search;

let items = [];
let unread = 0;
let newestSeen = null; // id of the newest notification already shown; null until the first load

export function initNotifications(host) {
  host.innerHTML = `
    <button type="button" class="btn btn-soft btn-icon notif-btn" aria-haspopup="true" aria-expanded="false" aria-controls="notif-panel" aria-label="Notifications">
      ${icon('bell')}<span class="notif-count hidden" aria-hidden="true"></span>
    </button>
    <div class="notif-panel" id="notif-panel" role="region" aria-label="Notifications" hidden>
      <div class="notif-head"><b>Notifications</b><button type="button" class="notif-read-all" hidden>Mark all as read</button></div>
      <div class="notif-list"></div>
    </div>`;
  const btn = $('.notif-btn', host);
  const panel = $('.notif-panel', host);

  const setOpen = (open) => {
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); setOpen(panel.hidden); });
  document.addEventListener('click', (e) => { if (!panel.hidden && !host.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { setOpen(false); btn.focus(); } });

  $('.notif-read-all', host).addEventListener('click', async () => {
    items.forEach((n) => { n.readAt ||= new Date().toISOString(); });
    unread = 0;
    render(host);
    try { await api('/notifications/read', { method: 'PUT', body: {} }); } catch { load(host); }
  });

  // Opening a notification marks it read, then goes to its page.
  $('.notif-list', host).addEventListener('click', async (e) => {
    const a = e.target.closest('a[data-id]');
    if (!a) return;
    const n = items.find((x) => x.id === Number(a.dataset.id));
    if (!n || n.readAt) return;
    e.preventDefault();
    n.readAt = new Date().toISOString();
    unread = Math.max(0, unread - 1);
    render(host);
    try { await api('/notifications/read', { method: 'PUT', body: { ids: [n.id] } }); } catch { /* still open the page */ }
    if (a.getAttribute('href') === currentPage()) setOpen(false);
    else location.href = a.getAttribute('href');
  });

  bell = host;
  load(host);
  onLiveChange(() => load(host));
  onMessageChange(() => load(host));
}

// Reloads the bell, e.g. after opening a conversation marked its notification read.
let bell = null;
export const refreshNotifications = () => bell && load(bell);

async function load(host) {
  let data;
  try { data = await api('/notifications'); } catch { return; }
  items = data.notifications;
  unread = data.unread;
  const newest = items[0]?.id ?? 0;
  if (newestSeen !== null) {
    // Arrived while the page was open: announce them, newest last.
    items.filter((n) => n.id > newestSeen && !n.readAt && typeOf(n).toast).slice(0, 3).reverse()
      .forEach((n) => toast(n.title, typeOf(n).toast));
  }
  newestSeen = Math.max(newestSeen ?? 0, newest);
  render(host);
}

function render(host) {
  const count = $('.notif-count', host);
  count.textContent = unread > 9 ? '9+' : String(unread);
  count.classList.toggle('hidden', !unread);
  $('.notif-btn', host).setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
  $('.notif-read-all', host).hidden = !unread;

  $('.notif-list', host).innerHTML = items.length
    ? items.map((n) => {
      const t = typeOf(n);
      return `<a class="notif-item${n.readAt ? '' : ' unread'}" href="${esc(n.link || '/account/')}" data-id="${n.id}">
        <span class="ico ico-sm ${t.tone}">${icon(t.ic)}</span>
        <span class="notif-text"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${esc(timeAgo(n.createdAt))}</small></span>
      </a>`;
    }).join('')
    : `<div class="notif-empty">${icon('bell')}<p>No notifications yet. You will be told here when someone asks to adopt one of your pets, or when an owner answers your request.</p></div>`;
}
