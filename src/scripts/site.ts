// Visitor preferences (units, currency), the photo / drawing switch on product pictures, and small shared helpers.
// Preferences are kept in the browser (localStorage); nothing is sent to a server.
import { convert } from '../lib/pricing';

const root = document.documentElement;
const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* storage unavailable: preference lasts for this page only */ }
  },
};

interface Fx { rates: Record<string, number>; date?: string; markupPct?: number }
const fx: Fx = JSON.parse(document.getElementById('fx')?.textContent || '{"rates":{}}');

export function currency(): string {
  const c = root.dataset.currency || 'EUR';
  return c === 'EUR' || fx.rates[c] ? c : 'EUR';
}

/** Formats an amount stored in euros in the visitor's currency ("≈" marks an indicative conversion). */
export function money(eur: number): string {
  const c = currency();
  const value = c === 'EUR' ? eur : convert(eur, fx.rates[c], fx.markupPct);
  const text = new Intl.NumberFormat(root.lang || 'it', { style: 'currency', currency: c }).format(value);
  return c === 'EUR' ? text : `≈ ${text}`;
}

export function units(): 'metric' | 'imperial' {
  return root.dataset.units === 'imperial' ? 'imperial' : 'metric';
}

let toastTimer: number | undefined;
export function toast(message: string): void {
  const el = document.querySelector<HTMLElement>('[data-toast]');
  if (!el || !message) return;
  el.textContent = message;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.hidden = true; }, 3500);
}

function press(attr: string, value: string): void {
  document.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value)));
}

/** Re-applies the current preferences to the page (call after adding content with script). */
export function refresh(scope: ParentNode = document): void {
  const key = units() === 'imperial' ? 'i' : 'm';
  scope.querySelectorAll<HTMLElement>('.u').forEach((el) => {
    const v = el.dataset[key];
    if (v !== undefined) el.textContent = v;
  });
  scope.querySelectorAll<HTMLElement>('[data-eur]').forEach((el) => { el.textContent = money(Number(el.dataset.eur)); });
  document.querySelectorAll<HTMLElement>('[data-fx-note]').forEach((el) => { el.hidden = currency() === 'EUR'; });
  document.querySelectorAll<HTMLSelectElement>('[data-set-currency]').forEach((s) => { s.value = currency(); });
  press('data-set-units', units());
}

function changed(): void {
  refresh();
  document.dispatchEvent(new CustomEvent('settings:change'));
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  // Photo / drawing switch on a product picture: changes that picture only, nothing is saved.
  const show = target.closest<HTMLElement>('[data-pic-show]');
  if (show) {
    const pic = show.closest<HTMLElement>('.pic');
    if (pic) {
      pic.dataset.show = show.dataset.picShow;
      pic.querySelectorAll<HTMLElement>('[data-pic-show]').forEach((b) => b.setAttribute('aria-pressed', String(b === show)));
    }
    return;
  }
  const el = target.closest<HTMLElement>('[data-set-units]');
  if (!el) return;
  root.dataset.units = el.dataset.setUnits;
  store.set('ascenso.units', el.dataset.setUnits!);
  changed();
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el instanceof HTMLSelectElement && el.matches('[data-set-currency]')) {
    root.dataset.currency = el.value;
    store.set('ascenso.currency', el.value);
    changed();
  }
});

refresh();
