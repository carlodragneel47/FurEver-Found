// JSON / multipart client for the /api endpoints.
export async function api(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }

  let res;
  try { res = await fetch('/api' + path, opts); }
  catch { throw Object.assign(new Error('Cannot reach the server. Please check your connection and try again.'), { status: 0 }); }

  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  // An admin banned this account while it was logged in. The log in, confirm
  // email and reset password forms show the message themselves; anywhere else
  // the member is taken to the log in page, which says why.
  const suspended = res.headers.get('X-Account-Suspended');
  if ((suspended || data.banned) && !(path.startsWith('/auth/') && path !== '/auth/me')) {
    let message = data.banned ? data.error : '';
    if (!message && suspended) try { message = decodeURIComponent(suspended); } catch { /* malformed header */ }
    try { sessionStorage.setItem(SUSPENDED_KEY, message || ''); } catch { /* private mode */ }
    // Never resolves, so the page does not flash an error before it goes.
    if (location.pathname !== '/login') { location.replace('/login?suspended=1'); return new Promise(() => {}); }
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

// The suspension message, kept for the log in page (which shows it once).
export const SUSPENDED_KEY = 'furever-suspended';
