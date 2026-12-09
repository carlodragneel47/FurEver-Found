// Counting dates per day, week, month or year, and drawing them as a column
// chart (inline SVG, no chart library). Used by the admin dashboard.
//
// The chart follows one set of rules: thin columns (at most 24px) with a 4px
// rounded top, square at the baseline; hairline gridlines at round numbers;
// only the highest column is labelled; every column shows its value on hover;
// and a table view lists every value (the Table button).
import { esc } from '../../core/dom.js';
import { plural } from '../../core/format.js';

// ------------------------------------------------------------------ periods
const DAY = 864e5;
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// The start of the day, week (Monday), month or year containing `d`.
function periodStart(d, unit) {
  if (unit === 'year') return new Date(d.getFullYear(), 0, 1);
  if (unit === 'month') return new Date(d.getFullYear(), d.getMonth(), 1);
  const day = startOfDay(d);
  return unit === 'week' ? addDays(day, -((day.getDay() + 6) % 7)) : day;
}

function nextPeriod(d, unit) {
  if (unit === 'year') return new Date(d.getFullYear() + 1, 0, 1);
  if (unit === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return addDays(d, unit === 'week' ? 7 : 1);
}

const fmt = (d, opts) => d.toLocaleDateString('en-PH', opts);

// Every period from `from` (inclusive) to `to` (exclusive), empty ones too:
// [{ start, end, label, short, value: 0 }].
export function periods(from, to, unit) {
  const out = [];
  const manyYears = from.getFullYear() !== addDays(to, -1).getFullYear();
  for (let start = periodStart(from, unit); start < to; start = nextPeriod(start, unit)) {
    const end = nextPeriod(start, unit);
    let label; let short;
    if (unit === 'year') { label = short = String(start.getFullYear()); }
    else if (unit === 'month') {
      label = fmt(start, { month: 'long', year: 'numeric' });
      // "Jan '25", not "Jan 25", which reads as a date.
      short = fmt(start, { month: 'short' }) + (manyYears ? ` '${String(start.getFullYear()).slice(2)}` : '');
    } else if (unit === 'week') {
      label = `Week of ${fmt(start, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      short = fmt(start, { month: 'short', day: 'numeric' });
    } else {
      label = fmt(start, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      short = fmt(start, { month: 'short', day: 'numeric' });
    }
    out.push({ start, end, label, short, value: 0 });
  }
  return out;
}

// Counts each ISO time into the period it falls in. Returns the periods.
export function countInto(list, isoTimes) {
  for (const iso of isoTimes) {
    const t = Date.parse(iso);
    const p = list.find((x) => t >= x.start.getTime() && t < x.end.getTime());
    if (p) p.value += 1;
  }
  return list;
}

// Whole days between two dates (at least 1).
export const daysBetween = (from, to) => Math.max(1, Math.round((startOfDay(to) - startOfDay(from)) / DAY));

// ------------------------------------------------------------------ chart
// Round tick values from 0 up to at least `max`, at most about 5 of them.
function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw));
  const ticks = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}

const H = 240;
const M = { top: 22, right: 6, bottom: 30, left: 34 };

// A column whose top corners are rounded (r) and bottom is square.
function columnPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Draws `data` (periods with values) into `el`. color: the column color;
// what: plural noun for the tooltip and summary ("pets posted").
// Redraws itself when the card changes width.
export function columnChart(el, { data, color, what, unit }) {
  el.classList.add('chart');
  el._chart = { data, color, what, unit };
  if (!el._observer) {
    el._observer = new ResizeObserver(() => draw(el));
    el._observer.observe(el);
  }
  draw(el);
}

function draw(el) {
  const { data, color, what, unit } = el._chart;
  const W = Math.max(280, Math.round(el.clientWidth || 600));
  if (el._drawnWidth === W && el._drawnData === data) return;
  el._drawnWidth = W; el._drawnData = data;

  const iw = W - M.left - M.right; const ih = H - M.top - M.bottom;
  const values = data.map((d) => d.value);
  const max = Math.max(0, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const ticks = niceTicks(max);
  const top = ticks.at(-1);
  const band = iw / Math.max(1, data.length);
  const bw = Math.max(1, Math.min(24, band - 2));
  const y = (v) => M.top + ih - (v / top) * ih;
  const peak = values.indexOf(max);

  // About one date label per 70px, always including the first column.
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(iw / 70))));
  const grid = ticks.map((t) => `<line x1="${M.left}" x2="${W - M.right}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${M.left - 8}" y="${y(t)}" class="tick" text-anchor="end" dominant-baseline="middle">${t}</text>`).join('');
  const cols = data.map((d, i) => {
    const cx = M.left + band * i + band / 2;
    const h = Math.max(0, M.top + ih - y(d.value));
    const bar = d.value ? `<path d="${columnPath(cx - bw / 2, y(d.value), bw, h, 4)}" fill="${color}" class="bar" data-i="${i}"/>` : '';
    const label = i % every === 0 ? `<text x="${cx}" y="${H - 10}" class="tick" text-anchor="middle">${esc(d.short)}</text>` : '';
    const peakLabel = i === peak && max > 0 && bw >= 8 ? `<text x="${cx}" y="${y(d.value) - 7}" class="peak" text-anchor="middle">${d.value}</text>` : '';
    return bar + label + peakLabel;
  }).join('');
  // Hover targets: the whole column band, not just the painted column.
  const hits = data.map((d, i) => `<rect x="${M.left + band * i}" y="${M.top}" width="${band}" height="${ih}" class="hit" data-i="${i}"/>`).join('');
  const summary = `${what} per ${unit}: ${plural(total, 'pet')} in ${plural(data.length, unit)}${max ? `, the most (${max}) in ${data[peak].label}` : ''}.`;

  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(summary)}">
      <line x1="${M.left}" x2="${W - M.right}" y1="${M.top + ih}" y2="${M.top + ih}" class="axis"/>${grid}${cols}${hits}
    </svg>
    ${total ? '' : `<p class="chart-empty">No ${esc(what)} in this period</p>`}
    <div class="chart-tip" role="status" hidden></div>`;
  wireTooltip(el, data, what);
}

function wireTooltip(el, data, what) {
  const tip = el.querySelector('.chart-tip');
  const svg = el.querySelector('svg');
  let active = null;
  const show = (e) => {
    const hit = e.target.closest('.hit');
    if (!hit) return hide();
    const i = Number(hit.dataset.i);
    if (active !== i) {
      svg.querySelectorAll('.bar.on').forEach((b) => b.classList.remove('on'));
      svg.querySelector(`.bar[data-i="${i}"]`)?.classList.add('on');
      active = i;
      // Values lead, labels follow; text only, never HTML.
      tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: String(data[i].value) }),
        document.createTextNode(` ${what}`), document.createElement('br'),
        Object.assign(document.createElement('span'), { textContent: data[i].label }));
    }
    tip.hidden = false;
    const box = el.getBoundingClientRect();
    const x = e.clientX - box.left; const yy = e.clientY - box.top;
    // Right of the pointer, or left of it near the right edge.
    let left = x + 14;
    if (left + tip.offsetWidth > box.width - 8) left = x - tip.offsetWidth - 14;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(4, yy - tip.offsetHeight - 10)}px`;
  };
  const hide = () => { tip.hidden = true; active = null; svg.querySelectorAll('.bar.on').forEach((b) => b.classList.remove('on')); };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', hide);
}

// The same values as a table (the Table button), for reading every value
// without hovering, and for screen readers.
export function chartTable(data, what) {
  const rows = data.map((d) => `<tr><td>${esc(d.label)}</td><td class="num">${d.value}</td></tr>`).join('');
  return `<div class="table-wrap chart-table"><table><thead><tr><th scope="col">Period</th><th scope="col" class="num">${esc(what)}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
