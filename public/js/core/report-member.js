// "Report this member" dialog, from a conversation (Messages) or a pet's
// profile. The report goes to the FurEver Found admins, who can ban the member.
//   context: { applicationId } or { petId }  (where the report comes from)
// Resolves true when the report was sent.
import { $, esc, formData } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { LABELS } from './format.js';
import { checkForm } from './validate.js';
import { toast, busy, errorBox, modal } from './ui.js';

export function openMemberReport(name, context) {
  return new Promise((resolve) => {
    let sent = false;
    const reasons = Object.entries(LABELS.memberReportReason);
    const dlg = modal({
      title: `Report ${name}`,
      size: 'sm',
      body: `<form id="member-report-form" class="stack" novalidate>
        <div id="member-report-error"></div>
        <p class="small muted" style="margin:0">Your report goes to the FurEver Found team and is not shown to ${esc(name)}. The team reviews it, and can suspend accounts that break the community rules.</p>
        <fieldset class="stack-sm" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:8px">What is the problem?</legend>
          ${reasons.map(([v, t], i) => `<label class="check"><input type="radio" name="reason" value="${v}" ${i === 0 ? 'required' : ''}>${esc(t)}</label>`).join('')}
        </fieldset>
        <div class="field"><label for="mr-details">Details <span class="faint">(optional)</span></label><textarea id="mr-details" name="details" maxlength="500" placeholder="What happened? This helps the team decide."></textarea></div>
      </form>`,
      foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="member-report-form" class="btn btn-danger" id="member-report-submit">${icon('flag')}Send report</button>`,
    });
    dlg.addEventListener('close', () => resolve(sent));
    const form = $('#member-report-form', dlg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#member-report-error', dlg);
      err.innerHTML = '';
      const problem = checkForm(form, { reason: 'Please choose what the problem is.' });
      if (problem) { err.innerHTML = errorBox(problem); return; }
      await busy($('#member-report-submit', dlg), async () => {
        try {
          await api('/reports/member', { method: 'POST', body: { ...formData(form), ...context } });
          sent = true;
          dlg.close();
          toast('Thank you. The FurEver Found team will review your report.');
        } catch (ex) { err.innerHTML = errorBox(ex); }
      });
    });
  });
}
