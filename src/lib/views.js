// Renders the HTML pages in views/. A page can include a shared piece from
// views/partials with  <!-- @include name.html -->  and pass values to it:
//   <!-- @include rules-content.html base=/account -->
// fills {{base}} in the partial with "/account" (an unset value is empty).
// Pages are cached after the first render in production.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const VIEWS_DIR = path.join(__dirname, '..', '..', 'views');
const PARTIALS_DIR = path.join(VIEWS_DIR, 'partials');
const INCLUDE_RE = /^([ \t]*)<!-- @include ([\w.-]+\.html)((?: [\w-]+=[^\s>]*)*) -->\r?\n?/gm;
const cache = new Map();

function expand(html, depth = 0) {
  if (depth > 5) throw new Error('views: includes nested too deeply');
  return html.replace(INCLUDE_RE, (match, indent, name, args) => {
    const vars = Object.fromEntries(args.trim().split(/\s+/).filter(Boolean).map((a) => a.split('=')));
    const partial = fs.readFileSync(path.join(PARTIALS_DIR, name), 'utf8')
      .replace(/\{\{(\w+)\}\}/g, (m, key) => vars[key] ?? '');
    const body = expand(partial, depth + 1);
    return body.split(/\r?\n/).map((line) => (line ? indent + line : line)).join('\n').replace(/\n*$/, '\n');
  });
}

// Returns the rendered page for a path such as "site/index.html".
function render(view) {
  if (cache.has(view)) return cache.get(view);
  const html = expand(fs.readFileSync(path.join(VIEWS_DIR, view), 'utf8'));
  if (config.isProduction) cache.set(view, html);
  return html;
}

const exists = (view) => fs.existsSync(path.join(VIEWS_DIR, view));

module.exports = { render, exists, VIEWS_DIR };
