// Real-time updates. While a page is open, it asks the server every few seconds
// whether anything changed (GET /api/live). When a member posts a pet, sends an
// adoption request, or approves or declines one, every open page that shows
// that data reloads it, without refreshing the whole page.
//
// Usage: onLiveChange(() => reloadMyData());
//
// Checks pause while the tab is hidden and run at once when it is shown again.
// An update waits while a dialog is open (an application form, a review), so
// nothing the member is typing or reading is replaced under them.
const EVERY_MS = 4000;

const listeners = new Set();
const messageListeners = new Set();
let version = null;   // last value seen from the server
let lastMessage = null; // id of the newest chat message on the site
let pending = false;  // a change arrived and has not been shown yet
let timer = null;
let started = false;

export function onLiveChange(fn) {
  listeners.add(fn);
  start();
  return () => listeners.delete(fn);
}

// A chat message was sent somewhere on the site: for the parts that show
// messages (the unread count, the Messages page). These run at once, even
// while a dialog is open, since they never replace what the member is typing.
export function onMessageChange(fn) {
  messageListeners.add(fn);
  start();
  return () => messageListeners.delete(fn);
}

function notifyMessages() {
  for (const fn of messageListeners) {
    try { Promise.resolve(fn()).catch(() => {}); } catch { /* keep the others running */ }
  }
}

const dialogOpen = () => Boolean(document.querySelector('dialog[open]'));

function flush() {
  if (!pending || dialogOpen()) return;
  pending = false;
  for (const fn of listeners) {
    try { Promise.resolve(fn()).catch(() => {}); } catch { /* one page section failing must not stop the others */ }
  }
}

let checking = false;
async function check() {
  clearTimeout(timer);
  if (document.hidden || checking) return; // hidden: resumed by visibilitychange
  checking = true;
  try {
    const res = await fetch('/api/live', { cache: 'no-store', credentials: 'same-origin' });
    if (res.ok) {
      const { v, m } = await res.json();
      if (version !== null && v !== version) pending = true;
      version = v;
      if (lastMessage !== null && m !== lastMessage) notifyMessages();
      lastMessage = m;
    }
  } catch { /* offline for a moment: try again on the next tick */ }
  checking = false;
  flush();
  timer = setTimeout(check, EVERY_MS);
}

function start() {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  // "close" does not bubble, so listen in the capture phase for any dialog.
  document.addEventListener('close', () => setTimeout(flush, 100), true);
  check();
}
