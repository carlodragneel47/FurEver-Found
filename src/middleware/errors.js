// 404 and error responses: JSON for the API, HTML pages for everything else.
const multer = require('multer');
const HttpError = require('../lib/http-error');
const views = require('../lib/views');
const config = require('../config');

const mb = Math.round(config.uploads.maxBytes / (1024 * 1024));

const apiNotFound = (req, res) => res.status(404).json({ error: 'Not found' });

// eslint-disable-next-line no-unused-vars
function apiErrorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `Photo must be ${mb} MB or smaller` : err.message });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
  // The browser cancelled the request (for example the visitor left the page)
  // before its body was read. Nothing is waiting for an answer.
  if (err.type === 'stream.not.readable' || err.type === 'request.aborted') return res.status(400).end();
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}

const pageNotFound = (req, res) => res.status(404).type('html').send(views.render('site/404.html'));

// eslint-disable-next-line no-unused-vars
function pageErrorHandler(err, req, res, next) {
  console.error(err);
  const configError = err.message?.startsWith('Supabase is not configured');
  res.status(500).type('text').send(configError ? err.message : 'Something went wrong on the server');
}

module.exports = { apiNotFound, apiErrorHandler, pageNotFound, pageErrorHandler };
