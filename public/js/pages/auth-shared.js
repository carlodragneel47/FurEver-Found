// Show/hide buttons for password fields (log in, sign up, reset password and
// profile). `root` limits it to one form or dialog.
import { $$ } from '../core/dom.js';
import { icon } from '../core/icons.js';

export function wirePasswordToggles(root = document) {
  $$('[data-toggle-pw]', root).forEach((btn) => btn.addEventListener('click', () => {
    const input = document.getElementById(btn.getAttribute('aria-controls'));
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = icon(show ? 'eye-off' : 'eye');
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));
}
