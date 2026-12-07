// Vercel serverless function. Vercel's CDN serves the files in public/ (CSS,
// JavaScript, images); every other request (pages and /api) comes here.
const createApp = require('../src/app');

module.exports = createApp();
