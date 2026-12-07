// Shared by the Confirm email and Reset password pages: the 6-digit code box
// and the "Send a new code" button with its one-minute countdown.
import { api } from '../core/api.js';
import { toast } from '../core/ui.js';

// Keeps only digits (pasting "123 456" or "Code: 123456" works) and calls
// onComplete once 6 digits are in. Phones offer the code from the email or SMS
// keyboard suggestion because of autocomplete="one-time-code".
export function wireCodeInput(input, onComplete) {
  input.addEventListener('input', () => {
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    if (input.value !== digits) input.value = digits;
    input.removeAttribute('aria-invalid');
    if (digits.length === 6) onComplete?.();
  });
}

// button: the "Send a new code" button. getEmail(): the address to send to.
// waitSeconds: start with the button disabled for this long (a code was just sent).
export function wireResend(button, { getEmail, purpose, waitSeconds = 0, onSent }) {
  const label = button.textContent.trim();
  let timer = null;

  function countdown(seconds) {
    clearInterval(timer);
    let left = seconds;
    const tick = () => {
      if (left <= 0) { clearInterval(timer); button.disabled = false; button.textContent = label; return; }
      button.disabled = true;
      button.textContent = `${label} in 0:${String(left).padStart(2, '0')}`;
      left -= 1;
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  button.addEventListener('click', async () => {
    const email = getEmail();
    if (!email) return;
    button.disabled = true;
    try {
      const { retryAfter } = await api('/auth/resend-code', { method: 'POST', body: { email, purpose } });
      toast('A new code is on its way. Check your inbox and spam folder.');
      countdown(retryAfter || 60);
      onSent?.();
    } catch (err) {
      button.disabled = false;
      toast(err.message, 'error');
    }
  });

  if (waitSeconds > 0) countdown(waitSeconds);
  return { countdown };
}
