// Contact form: sends to the same Apps Script web app as order requests, or opens the visitor's mail program.
import { send, mailto, formValues } from './send';

const form = document.getElementById('contact-form') as HTMLFormElement | null;
if (form) {
  const status = document.getElementById('contact-status')!;
  const { endpoint = '', email = '', locale = 'it', subject = '', sending = '', success = '', error = '' } = form.dataset;
  const started = Date.now();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const f = formValues(form);
    const mail = mailto(email, `${subject}: ${f.reason}`, `${f.message}\n\n${[f.name, f.email, f.phone].filter(Boolean).join('\n')}`);
    if (!endpoint) { location.href = mail; return; }
    const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
    button.disabled = true;
    status.textContent = sending;
    try {
      const reply = await send(endpoint, {
        type: 'contact', locale, page: location.href, elapsed_ms: Date.now() - started, website: f.website ?? '',
        consent: (form.elements.namedItem('consent') as HTMLInputElement).checked,
        customer: { name: f.name, email: f.email, phone: f.phone }, reason: f.reason, notes: f.message, items: [],
      });
      if (!reply.ok) throw new Error(reply.error || 'error');
      form.reset();
      status.textContent = success;
    } catch {
      const link = document.createElement('a');
      link.href = mail;
      link.textContent = email;
      status.replaceChildren(error + ' ', link);
    }
    button.disabled = false;
  });
}
