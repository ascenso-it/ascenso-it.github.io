// Sends a form to the Google Apps Script web app (see apps-script/Code.gs).
// The body is sent as text/plain so the browser makes a "simple" request with no CORS preflight.
export interface Reply { ok: boolean; id?: string; error?: string }

export async function send(endpoint: string, payload: unknown): Promise<Reply> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Reply;
}

export function mailto(email: string, subject: string, body: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function formValues(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((v, k) => { if (typeof v === 'string') out[k] = v.trim(); });
  return out;
}
