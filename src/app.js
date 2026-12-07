// The Express application, shared by the local server (server.js) and the
// Vercel serverless function (api/index.js).
const path = require('path');
const express = require('express');
const api = require('./routes');
const pages = require('./routes/pages.routes');
const { loadUser } = require('./middleware/auth');
const { pageNotFound, pageErrorHandler } = require('./middleware/errors');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Same headers vercel.json sets on the files Vercel serves directly.
function securityHeaders(req, res, next) {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
}

// serveStatic: also serve the assets in public/ (local only; on Vercel the
// CDN serves them and only page and API requests reach this app).
function createApp({ serveStatic = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  if (serveStatic) app.use(express.static(PUBLIC_DIR, { index: false }));

  // Old addresses from earlier versions (vercel.json has the same redirects).
  app.get(['/dashboard', '/dashboard.html'], (req, res) => res.redirect(301, '/account/'));
  app.get('/admin.html', (req, res) => res.redirect(301, '/account/'));

  app.use('/api/live', require('./routes/live.routes')); // before loadUser: no session needed
  app.use(loadUser);
  app.use('/api', api);
  app.use(pages);

  app.use(pageNotFound);
  app.use(pageErrorHandler);
  return app;
}

module.exports = createApp;
