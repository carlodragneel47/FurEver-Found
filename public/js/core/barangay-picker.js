// Location fields with a barangay dropdown. Members can type anything (a
// purok, street or house number, or a place outside Santa Maria), and get a
// list of the barangays of Santa Maria, Bulacan as they type, or all of them
// from the arrow button. Picking one fills in "Barangay, Santa Maria, Bulacan"
// and keeps what was typed before a comma: "Purok 2, bag" → "Purok 2,
// Bagbaguin, Santa Maria, Bulacan".
//
// Usage: barangayPicker(inputElement, { suffix: ', Santa Maria' });
import { icon } from './icons.js';
import { esc } from './dom.js';

// The 24 barangays of Santa Maria, Bulacan (PhilAtlas / PSA).
export const BARANGAYS = [
  'Bagbaguin', 'Balasing', 'Buenavista', 'Bulac', 'Camangyanan', 'Catmon', 'Cay Pombo', 'Caysio',
  'Guyong', 'Lalakhan', 'Mag-asawang Sapa', 'Mahabang Parang', 'Manggahan', 'Parada', 'Poblacion',
  'Pulong Buhangin', 'San Gabriel', 'San Jose Patag', 'San Vicente', 'Santa Clara', 'Santa Cruz',
  'Silangan', 'Tabing Bakod', 'Tumana',
];

const TOWN = ', Santa Maria, Bulacan';
// Letters and digits only, lower case: "Mag-asawang" and "mag asawang" match,
// and "Sta." is read as "Santa" ("sta clara" finds Santa Clara).
const norm = (s) => s.toLowerCase().replace(/\bsta\b\.?/g, 'santa').replace(/[^a-z0-9]/g, '');
let uid = 0;

// Splits the value into what comes before the barangay and the barangay part
// being typed: "Purok 2, Bagbaguin, Santa Maria, Bulacan" → ["Purok 2, ", "Bagbaguin"].
export function split(value) {
  const v = value.replace(/,\s*(sta\.?|santa)\s*maria(,\s*bulacan)?\s*$/i, '');
  const i = v.lastIndexOf(',');
  return i < 0 ? ['', v.trim()] : [v.slice(0, i + 1) + ' ', v.slice(i + 1).trim()];
}

export function matches(term) {
  const t = norm(term);
  if (!t) return BARANGAYS;
  const hits = BARANGAYS.filter((b) => norm(b).includes(t));
  // Names that start with what was typed come first.
  return [...hits.filter((b) => norm(b).startsWith(t)), ...hits.filter((b) => !norm(b).startsWith(t))];
}

export function barangayPicker(input, { suffix = TOWN } = {}) {
  if (!input || input.dataset.barangayPicker) return;
  input.dataset.barangayPicker = '1';

  // The list is placed under the input, inside an .input-wrap.
  let wrap = input.parentElement;
  if (!wrap.classList.contains('input-wrap')) {
    wrap = document.createElement('div');
    wrap.className = 'input-wrap';
    input.replaceWith(wrap);
    wrap.append(input);
  }
  wrap.classList.add('has-action', 'combo');

  const listId = `brgy-list-${++uid}`;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'input-action';
  toggle.tabIndex = -1; // the keyboard opens the list with the arrow keys
  toggle.setAttribute('aria-label', 'Show the barangays of Santa Maria');
  toggle.innerHTML = icon('chevron-down');
  const list = document.createElement('ul');
  list.className = 'combo-list';
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Barangays of Santa Maria, Bulacan');
  list.hidden = true;
  wrap.append(toggle, list);

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off'; // the browser's own suggestions would cover the list
  input.placeholder ||= 'Type or choose a barangay';

  let options = [];
  let active = -1;

  const isOpen = () => !list.hidden;
  function close() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    wrap.classList.remove('open');
  }
  function setActive(i) {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    const li = list.children[i];
    if (li) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  // all: show every barangay (arrow button), otherwise filter by what is typed.
  function open(all = false) {
    const [, term] = split(input.value);
    options = all ? BARANGAYS : matches(term);
    if (!options.length) { close(); return; }
    list.innerHTML = options.map((b, i) => `<li role="option" id="${listId}-${i}" aria-selected="false" data-i="${i}">${icon('map-pin')}<span><b>${esc(b)}</b><small>Santa Maria, Bulacan</small></span></li>`).join('');
    list.hidden = false;
    wrap.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
    // Highlight the barangay already in the field, if any.
    setActive(Math.max(-1, options.findIndex((b) => norm(b) === norm(term))));
  }
  function pick(name) {
    const [before, term] = split(input.value);
    // Replace the barangay being typed; keep anything else that was typed.
    const typedBarangay = !term || BARANGAYS.some((b) => norm(b).includes(norm(term)));
    const prefix = typedBarangay ? before : `${[before, term].join('').trim()}, `;
    input.value = `${prefix}${name}${suffix}`.slice(0, input.maxLength > 0 ? input.maxLength : undefined);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close();
    input.focus();
  }

  input.addEventListener('input', (e) => { if (e.isTrusted) open(); });
  input.addEventListener('focus', () => { if (!input.value.trim()) open(true); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) { open(true); return; }
      const n = options.length;
      setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
    } else if (e.key === 'Enter' && isOpen() && active >= 0) {
      e.preventDefault(); // choose the barangay instead of sending the form
      pick(options[active]);
    } else if (e.key === 'Escape' && isOpen()) {
      e.preventDefault(); // close the list, not the dialog around it
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close();
    }
  });
  toggle.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
  toggle.addEventListener('click', () => { if (isOpen()) close(); else { input.focus(); open(true); } });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) pick(options[Number(li.dataset.i)]);
  });
}
