// Messages: the chat between an applicant and the member who posted the pet,
// one conversation per adoption request. The list of conversations is on the
// left; the open conversation on the right (one at a time on phones).
//
// The open conversation checks for new messages every 2 seconds while the tab
// is visible; the list refreshes with the live updates (live.js). Your
// messages show Sent, Delivered or Seen. The ⋮ menu ignores or blocks the
// other person, or deletes the conversation (which cancels a waiting request).
import { $, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { initPortal, refreshMessageCount } from '../../core/layout.js';
import { icon } from '../../core/icons.js';
import { avatar, petThumb, appBadge, scoreRing } from '../../core/components.js';
import { LABELS, fmtDate, firstName } from '../../core/format.js';
import { toast, emptyState, errorBox, alertBox, confirmDialog, modal, busy } from '../../core/ui.js';
import { onLiveChange, onMessageChange } from '../../core/live.js';
import { refreshNotifications } from '../../core/notifications.js';
import { openMemberReport } from '../../core/report-member.js';

const POLL_MS = 2000;
const shell = $('#chat-shell');
const pane = $('#chat-pane');

let conversations = [];
let currentId = idFromUrl();
let thread = null;   // { conversation, messages } of the open conversation
let lastId = 0;      // newest message id shown
let pollTimer = null;

const me = await initPortal({ active: 'messages', title: 'Messages', subtitle: 'Talk with adopters and pet owners about each adoption request' });
if (me) start();

function idFromUrl() { return Number(new URLSearchParams(location.search).get('c')) || null; }

// "3:05 PM" today, "Dec 8" this year, otherwise "Dec 8, 2025".
function shortTime(iso) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('en-PH', d.getFullYear() === today.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
const fullTime = (iso) => new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function start() {
  $('#chat-q').addEventListener('input', renderList);
  $('#chat-items').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-id]');
    if (!a) return;
    e.preventDefault();
    go(Number(a.dataset.id));
  });
  window.addEventListener('popstate', () => { currentId = idFromUrl(); openCurrent(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  // The ⋮ menu closes when clicking elsewhere or pressing Escape.
  document.addEventListener('click', (e) => { if (!e.target.closest('.chat-menu')) setMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  onMessageChange(loadList);
  onLiveChange(loadList); // a request approved, declined or withdrawn
  loadList();
  openCurrent();
}

function go(id) {
  if (id === currentId) return;
  history.pushState(null, '', id ? `?c=${id}` : location.pathname);
  currentId = id;
  openCurrent();
}

// ------------------------------------------------------------------ list
async function loadList() {
  try {
    ({ conversations } = await api('/messages'));
    renderList();
  } catch (err) {
    if (!conversations.length) $('#chat-items').innerHTML = `<div style="padding:16px">${errorBox(err)}</div>`;
  }
}

function renderList() {
  const box = $('#chat-items');
  if (!conversations.length) {
    box.innerHTML = emptyState({ ic: 'message-circle', title: 'No conversations yet', text: 'When you send an adoption request, or someone sends one for your pet, you can talk about it here.', action: '<a class="btn btn-soft" href="/account/pets">Browse pets</a>' });
    return;
  }
  const q = $('#chat-q').value.trim().toLowerCase();
  const rows = conversations.filter((c) => !q || c.with.name.toLowerCase().includes(q) || c.pet.name.toLowerCase().includes(q));
  box.innerHTML = rows.length ? rows.map((c) => `
    <a class="chat-item${c.id === currentId ? ' active' : ''}${c.unread ? ' unread' : ''}${c.ignored || c.blocked ? ' quiet' : ''}" href="?c=${c.id}" data-id="${c.id}" ${c.id === currentId ? 'aria-current="true"' : ''}>
      <span class="chat-item-media">${petThumb(c.pet)}${avatar(c.with.name, 'avatar-sm', c.with.avatar)}</span>
      <span class="chat-item-text">
        <span class="chat-item-top"><b>${esc(c.with.name)}</b>${c.blocked ? `<span class="chat-flag" title="Blocked">${icon('ban')}</span>` : c.ignored ? `<span class="chat-flag" title="Ignored">${icon('bell-off')}</span>` : ''}<small>${esc(shortTime(c.last.at))}</small></span>
        <span class="chat-item-pet">${c.role === 'owner' ? 'Wants to adopt' : 'Your request for'} ${esc(c.pet.name)} · ${esc(LABELS.appStatus[c.status] || c.status)}</span>
        <span class="chat-item-last">${c.last.kind === 'system' ? icon('info') : c.last.mine ? 'You: ' : ''}${esc(c.last.body)}</span>
      </span>
      ${c.unread ? `<span class="count" aria-label="${c.unread} unread">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}
    </a>`).join('') : '<p class="muted small" style="padding:18px;margin:0">No conversations match your search.</p>';
}

// ------------------------------------------------------------------ conversation
async function openCurrent() {
  clearTimeout(pollTimer);
  thread = null; lastId = 0;
  shell.classList.toggle('has-open', Boolean(currentId));
  renderList();
  if (!currentId) {
    pane.innerHTML = `<div class="chat-placeholder">${emptyState({ ic: 'message-circle', title: 'Choose a conversation', text: 'Pick someone on the left to read and reply to their messages.' })}</div>`;
    return;
  }
  pane.innerHTML = '<div class="chat-placeholder"><div class="spinner" role="status" aria-label="Loading"></div></div>';
  const id = currentId;
  try {
    const data = await api(`/messages/${id}`);
    if (id !== currentId) return; // switched while loading
    thread = data;
    lastId = data.messages.at(-1)?.id || 0;
    renderPane();
    afterRead();
    pollTimer = setTimeout(poll, POLL_MS);
  } catch (err) {
    if (id !== currentId) return;
    pane.innerHTML = `<div class="chat-placeholder">${backButton()}${errorBox(err)}</div>`;
    wireBack();
  }
}

// New messages in the open conversation (and its latest status).
async function poll() {
  clearTimeout(pollTimer);
  if (!thread || document.hidden) return; // resumed by visibilitychange
  const id = thread.conversation.id;
  try {
    const data = await api(`/messages/${id}?after=${lastId}`);
    if (!thread || thread.conversation.id !== id) return;
    const before = thread.conversation;
    thread.conversation = data.conversation;
    const fresh = data.messages.filter((m) => !thread.messages.some((x) => x.id === m.id));
    if (fresh.length) {
      thread.messages.push(...fresh);
      lastId = thread.messages.at(-1).id;
      afterRead();
    }
    const after = data.conversation;
    if (['open', 'status', 'ignored', 'blocked', 'blockedByThem', 'suspended', 'reported'].some((k) => before[k] !== after[k])) renderPane();
    else if (fresh.length || before.theirReadId !== after.theirReadId || before.theirDeliveredId !== after.theirDeliveredId) renderMessages();
  } catch (err) {
    if (err.status === 404) { thread = null; openCurrent(); return; } // deleted elsewhere
  }
  pollTimer = setTimeout(poll, POLL_MS);
}

// Opening the conversation marked it read: update the counts that show it.
function afterRead() {
  const c = conversations.find((x) => x.id === thread.conversation.id);
  if (c?.unread) { c.unread = 0; renderList(); }
  refreshMessageCount();
  refreshNotifications();
}

const backButton = () => `<button type="button" class="btn btn-soft btn-icon chat-back" aria-label="Back to conversations">${icon('arrow-left')}</button>`;
function wireBack() { pane.querySelector('.chat-back')?.addEventListener('click', () => go(null)); }

function renderPane() {
  const c = thread.conversation;
  pane.innerHTML = `
    <header class="chat-head" id="chat-head"></header>
    <div class="chat-scroll" id="chat-scroll">
      ${alertBox('warn', '<b>Stay safe:</b> never send money or a deposit to anyone. Adopting on FurEver Found is free. Meet in a safe public place first.', 'shield-check')}
      <div class="chat-opening">
        ${c.pet ? petThumb(c.pet) : ''}
        <div><b>${c.role === 'owner' ? `${esc(c.with.name)} wants to adopt ${esc(c.pet?.name || 'your pet')}` : `You asked to adopt ${esc(c.pet?.name || 'this pet')}`}</b>
          <span>Request sent ${esc(fmtDate(c.createdAt))}</span></div>
        ${c.matchScore != null ? scoreRing(c.matchScore, 'sm') : ''}
      </div>
      <div id="chat-messages"></div>
    </div>
    <div class="chat-compose" id="chat-compose"></div>`;
  renderHead();
  renderMessages(true);
  renderComposer();
}

function renderHead() {
  const c = thread.conversation;
  const petLink = c.pet ? `<a class="btn btn-soft btn-sm" href="/account/pet?id=${c.pet.id}">${icon('paw-print')}<span class="hide-sm">View pet</span></a>` : '';
  const requestLink = c.role === 'owner'
    ? `<a class="btn btn-soft btn-sm" href="/account/requests">${icon('inbox')}<span class="hide-sm">Review request</span></a>`
    : `<a class="btn btn-soft btn-sm" href="/account/applications">${icon('clipboard-list')}<span class="hide-sm">My application</span></a>`;
  // On phones the two links above are hidden and shown in the ⋮ menu instead.
  const menuLinks = [
    c.pet ? `<a class="menu-sm" role="menuitem" href="/account/pet?id=${c.pet.id}">${icon('paw-print')}View ${esc(c.pet.name)}</a>` : '',
    c.role === 'owner'
      ? `<a class="menu-sm" role="menuitem" href="/account/requests">${icon('inbox')}Review request</a>`
      : `<a class="menu-sm" role="menuitem" href="/account/applications">${icon('clipboard-list')}My application</a>`,
    '<div class="chat-menu-sep menu-sm" role="separator"></div>',
  ].join('');
  const name = esc(firstName(c.with.name));
  const flag = c.blocked ? `<span class="badge plain b-danger">${icon('ban')}Blocked</span>` : c.ignored ? `<span class="badge plain">${icon('bell-off')}Ignored</span>` : '';
  $('#chat-head').innerHTML = `
    ${backButton()}
    ${avatar(c.with.name, '', c.with.avatar)}
    <div class="chat-head-text"><b>${esc(c.with.name)}</b><span>${c.role === 'owner' ? 'Wants to adopt' : 'Owner of'} ${esc(c.pet?.name || 'a removed listing')} ${appBadge(c.status)}${flag}</span></div>
    <div class="chat-head-actions">${petLink}${requestLink}
      <div class="chat-menu">
        <button type="button" class="btn btn-soft btn-icon btn-sm" id="chat-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="chat-menu-list" aria-label="More options">${icon('ellipsis-vertical')}</button>
        <div class="chat-menu-list" id="chat-menu-list" role="menu" hidden>
          ${menuLinks}
          <button type="button" role="menuitem" data-act="ignore">${icon('bell-off')}${c.ignored ? `Stop ignoring ${name}` : `Ignore ${name}`}<small>${c.ignored ? 'Get notified about their messages again' : 'Their messages arrive without notifications'}</small></button>
          <button type="button" role="menuitem" data-act="block">${icon('ban')}${c.blocked ? `Unblock ${name}` : `Block ${name}`}<small>${c.blocked ? 'Let them message you again' : 'They cannot message you or request your pets'}</small></button>
          <button type="button" role="menuitem" data-act="report"${c.reported ? ' disabled' : ''}>${icon('flag')}${c.reported ? `You reported ${name}` : `Report ${name}`}<small>${c.reported ? 'The FurEver Found team is reviewing it' : 'Tell the FurEver Found team about bad behaviour'}</small></button>
          <button type="button" role="menuitem" class="danger" data-act="delete">${icon('trash-2')}Delete conversation<small>${c.status === 'pending' ? (c.role === 'owner' ? 'Also declines this request' : 'Also withdraws your request') : 'Removes it from your messages'}</small></button>
        </div>
      </div>
    </div>`;
  wireBack();
  $('#chat-menu-btn').addEventListener('click', (e) => { e.stopPropagation(); setMenu($('#chat-menu-list').hidden); });
  $('#chat-menu-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    setMenu(false);
    ({ ignore: toggleIgnore, block: toggleBlock, report: reportMember, delete: deleteConversation })[b.dataset.act]();
  });
}

function setMenu(open) {
  const list = $('#chat-menu-list');
  if (!list) return;
  list.hidden = !open;
  $('#chat-menu-btn').setAttribute('aria-expanded', String(open));
}

// ------------------------------------------------------------------ ignore, block, delete
async function setRelation(kind, done) {
  const c = thread.conversation;
  try {
    await api(`/messages/${c.id}/relation`, { method: 'PUT', body: { kind } });
    toast(done);
    await poll();
    loadList();
    refreshMessageCount();
  } catch (err) { toast(err.message, 'error'); }
}

function toggleIgnore() {
  const c = thread.conversation;
  const name = firstName(c.with.name);
  if (c.ignored) return setRelation('none', `You will be notified about messages from ${name} again`);
  setRelation('ignore', `Ignoring ${name}: their messages will arrive without notifications`);
}

async function toggleBlock() {
  const c = thread.conversation;
  const name = firstName(c.with.name);
  if (c.blocked) return setRelation('none', `${name} is unblocked`);
  const ok = await confirmDialog({
    title: `Block ${name}?`,
    text: `${name} will not be able to message you or send adoption requests for your pets. You will not be able to message them either. You can unblock them at any time from this menu.`,
    confirmLabel: 'Block', tone: 'danger', ic: 'ban',
  });
  if (ok) setRelation('block', `${name} is blocked`);
}

// Reports the other person to the admins (they review the conversation).
async function reportMember() {
  const c = thread.conversation;
  if (await openMemberReport(c.with.name, { applicationId: c.id })) await poll();
}

async function deleteConversation() {
  const c = thread.conversation;
  const name = firstName(c.with.name);
  const pet = c.pet?.name || 'this pet';
  if (c.status === 'approved') {
    modal({
      title: 'This conversation cannot be deleted',
      size: 'sm',
      body: `<p style="margin:0">${c.role === 'owner'
        ? `You approved ${esc(name)}'s adoption of ${esc(pet)}. If the adoption is not going ahead, move the request back to waiting on <a href="/account/requests">Adoption Requests</a> first.`
        : `The owner approved your adoption of ${esc(pet)}. If you are no longer adopting, ask ${esc(name)} to undo the approval first.`}</p>`,
      foot: '<button type="button" class="btn btn-primary" data-close>OK</button>',
    });
    return;
  }
  const text = c.status !== 'pending'
    ? `The conversation will be removed from your messages. ${name} keeps their copy.`
    : c.role === 'owner'
      ? `The conversation will be removed from your messages and ${name}'s request for ${pet} will be declined. They will be notified.`
      : `The conversation will be removed from your messages and your adoption request for ${pet} will be withdrawn. ${name} will see that you withdrew.`;
  const ok = await confirmDialog({ title: 'Delete this conversation?', text, confirmLabel: 'Delete', tone: 'danger', ic: 'trash-2' });
  if (!ok) return;
  try {
    const { cancelled } = await api(`/messages/${c.id}`, { method: 'DELETE' });
    toast(cancelled === 'withdrawn' ? 'Conversation deleted and request withdrawn' : cancelled === 'rejected' ? 'Conversation deleted and request declined' : 'Conversation deleted');
    conversations = conversations.filter((x) => x.id !== c.id);
    thread = null;
    go(null);
    refreshMessageCount();
    refreshNotifications();
  } catch (err) { toast(err.message, 'error'); }
}

function renderMessages(forceBottom = false) {
  const scroller = $('#chat-scroll');
  const nearBottom = forceBottom || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const c = thread.conversation;
  // The conversation opens with the applicant's reason for adopting.
  const opening = { id: 0, kind: 'text', body: c.reason, createdAt: c.createdAt, mine: c.role === 'applicant', reason: true };
  const all = [opening, ...thread.messages];
  const lastMine = [...all].reverse().find((m) => m.kind === 'text' && m.mine && m.id);
  // Sent ✓ (saved), Delivered ✓✓ (their page received it), Seen ✓✓ (they opened the chat).
  const stateOf = (m) => (m.id <= c.theirReadId ? 'seen' : m.id <= c.theirDeliveredId ? 'delivered' : 'sent');
  $('#chat-messages').innerHTML = all.map((m, i) => {
    if (m.kind === 'system') return `<div class="chat-system">${icon('info')}<span>${esc(m.body)}<small>${esc(fullTime(m.createdAt))}</small></span></div>`;
    const prev = all[i - 1];
    // Messages from the same person within 5 minutes are grouped.
    const grouped = prev && prev.kind === 'text' && prev.mine === m.mine && !prev.reason && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < 5 * 60 * 1000;
    let state = '';
    if (m.mine && m.id) {
      const s = stateOf(m);
      const label = { sent: 'Sent', delivered: 'Delivered', seen: 'Seen' }[s];
      state = `<span class="msg-state ${s}" title="${label}">${icon(s === 'sent' ? 'check' : 'check-check')}${m === lastMine ? label : `<span class="sr-only">${label}</span>`}</span>`;
    }
    return `<div class="msg ${m.mine ? 'mine' : 'theirs'}${grouped ? ' grouped' : ''}">
      ${m.reason ? `<span class="msg-label">${m.mine ? 'Your reason for adopting' : 'Why they want to adopt'}</span>` : ''}
      <div class="bubble">${esc(m.body)}</div>
      <small>${esc(fullTime(m.createdAt))}${state}</small>
    </div>`;
  }).join('');
  if (nearBottom) scroller.scrollTop = scroller.scrollHeight;
}

function renderComposer() {
  const c = thread.conversation;
  const box = $('#chat-compose');
  if (!c.open) {
    box.innerHTML = `<p class="chat-closed">${icon('lock')}This request was ${c.status === 'withdrawn' ? 'withdrawn' : 'declined'}, so the conversation is closed. You can still read it.</p>`;
    return;
  }
  if (c.suspended) {
    box.innerHTML = `<p class="chat-closed">${icon('lock')}This member's account has been suspended, so the conversation is closed. You can still read it.</p>`;
    return;
  }
  if (c.blocked) {
    box.innerHTML = `<p class="chat-closed">${icon('ban')}<span>You blocked ${esc(firstName(c.with.name))}, so you cannot message each other.</span><button type="button" class="btn btn-soft btn-sm" id="chat-unblock">Unblock</button></p>`;
    $('#chat-unblock').addEventListener('click', (e) => busy(e.currentTarget, () => setRelation('none', `${firstName(c.with.name)} is unblocked`)));
    return;
  }
  if (c.blockedByThem) {
    box.innerHTML = `<p class="chat-closed">${icon('lock')}You can no longer reply to this conversation.</p>`;
    return;
  }
  box.innerHTML = `
    <form id="chat-form" class="chat-form" novalidate>
      <textarea id="chat-text" rows="1" maxlength="2000" placeholder="Write a message…" aria-label="Message"></textarea>
      <button class="btn btn-primary btn-icon" type="submit" id="chat-send" aria-label="Send">${icon('send')}</button>
    </form>`;
  const form = $('#chat-form');
  const text = $('#chat-text');
  const grow = () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 160) + 'px'; };
  text.addEventListener('input', grow);
  // Enter sends on a computer; Shift+Enter (or Enter on a phone) adds a new line.
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = text.value.trim();
    if (!body) { text.focus(); return; }
    const btn = $('#chat-send');
    btn.disabled = true;
    try {
      const { message } = await api(`/messages/${c.id}`, { method: 'POST', body: { body } });
      text.value = ''; grow();
      if (!thread.messages.some((m) => m.id === message.id)) thread.messages.push(message);
      lastId = Math.max(lastId, message.id);
      renderMessages(true);
      const item = conversations.find((x) => x.id === c.id);
      if (item) {
        item.last = { body: message.body, kind: 'text', mine: true, at: message.createdAt };
        conversations.sort((a, b) => Date.parse(b.last.at) - Date.parse(a.last.at));
        renderList();
      }
    } catch (err) {
      toast(err.message, 'error');
      if (err.status === 400 || err.status === 403) poll(); // closed or blocked meanwhile: show it
    } finally {
      btn.disabled = false;
      text.focus();
    }
  });
  if (matchMedia('(pointer: fine)').matches) text.focus();
}
