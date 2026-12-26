// The order request ("cart"): a list of lines kept in the visitor's browser until they send it.
import { toast } from './site';

export interface Item {
  id: string; // the item code, or "note:<slug>:<stamp>" for a product requested with a free-text note
  slug: string;
  code?: string;
  qty: number;
  note?: string;
}

const KEY = 'ascenso.cart.v1';

export function read(): Item[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(v)) return [];
    return v.filter((i): i is Item => Boolean(i) && typeof i.id === 'string' && typeof i.slug === 'string' && Number(i.qty) > 0);
  } catch {
    return [];
  }
}

export function write(items: Item[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage unavailable */ }
  badge();
  document.dispatchEvent(new CustomEvent('cart:change'));
}

export function add(item: Item): void {
  const items = read();
  const existing = items.find((i) => i.id === item.id);
  if (existing) existing.qty += item.qty;
  else items.push(item);
  write(items);
}

function badge(): void {
  const n = read().length;
  document.querySelectorAll<HTMLElement>('[data-cart-count]').forEach((el) => {
    el.textContent = String(n);
    el.hidden = n === 0;
  });
}

// "Add" buttons: <button data-add data-slug="…" data-code="…" data-item="…" data-added="…"> inside an element
// marked data-row that may hold a quantity field (data-qty) and a note field (data-note).
document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-add]');
  if (!btn || !btn.dataset.slug) return;
  const row = btn.closest<HTMLElement>('[data-row]') ?? btn.parentElement;
  const qtyEl = row?.querySelector<HTMLInputElement>('[data-qty]');
  const noteEl = row?.querySelector<HTMLInputElement>('[data-note]');
  const qty = Math.min(99999, Math.max(1, Math.floor(Number(qtyEl?.value) || 1)));
  const note = noteEl?.value.trim().slice(0, 300) || undefined;
  const code = btn.dataset.code || undefined;
  if (!code && !note) { noteEl?.focus(); return; }
  add({ id: code ?? `note:${btn.dataset.slug}:${Date.now().toString(36)}`, slug: btn.dataset.slug, code, qty, note });
  if (noteEl) noteEl.value = '';
  toast((btn.dataset.added || '').replace('{item}', btn.dataset.item || code || ''));
});

window.addEventListener('storage', (e) => { if (e.key === KEY) badge(); });
badge();
