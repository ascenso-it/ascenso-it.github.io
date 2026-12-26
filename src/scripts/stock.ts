// Live stock, read from the order endpoint (GET ?q=stock). Information only: it never stops anyone adding or sending,
// and when it cannot be read (no endpoint, an older script, an error, a slow reply) nothing is shown.
export type Entry = [pieces: number, leadDays: number | null];
export type Stock = Record<string, Entry>; // by item code; codes that are not listed are not tracked

const KEY = 'ascenso.stock.v1';
const FRESH_MS = 60_000;
let request: Promise<Stock | null> | undefined; // one request per page view

function parse(raw: unknown): Stock | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Stock = {};
  for (const [code, value] of Object.entries(raw)) {
    if (!Array.isArray(value) || typeof value[0] !== 'number' || !Number.isFinite(value[0])) continue;
    const days = typeof value[1] === 'number' && value[1] > 0 ? Math.ceil(value[1]) : null;
    out[code] = [Math.max(0, Math.floor(value[0])), days];
  }
  return out;
}

async function fetchStock(endpoint: string): Promise<Stock | null> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && saved.endpoint === endpoint && Date.now() - saved.at < FRESH_MS) return parse(saved.stock);
  } catch { /* storage unavailable: ask the server */ }
  try {
    const url = new URL(endpoint);
    url.searchParams.set('q', 'stock');
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const reply = await res.json();
    const stock = reply?.ok ? parse(reply.stock) : null;
    if (stock) {
      try { sessionStorage.setItem(KEY, JSON.stringify({ endpoint, at: Date.now(), stock })); } catch { /* storage unavailable */ }
    }
    return stock;
  } catch {
    return null;
  }
}

export function loadStock(endpoint: string): Promise<Stock | null> {
  return (request ??= endpoint ? fetchStock(endpoint) : Promise.resolve(null));
}

/** Wording for one code: on product pages without a quantity, on order lines for the quantity asked. */
export function stockText(s: Record<string, string>, [pieces, days]: Entry, qty?: number): string {
  const fill = (key: string) => s[key].replace('{n}', String(days)).replace('{x}', String(pieces));
  if (qty !== undefined && qty <= pieces) return s.lineIn;
  if (qty === undefined && pieces > 0) return s.inStock.replace('{n}', String(pieces));
  if (pieces > 0) return fill(days === null ? 'partialUnknown' : days === 1 ? 'partialOne' : 'partial');
  return fill(days === null ? 'out' : days === 1 ? 'shipsOne' : 'ships');
}

// Product pages: fill the availability cells and show the column of each table that has a tracked code.
const node = document.getElementById('stock-data');
if (node) {
  const data: { endpoint: string; s: Record<string, string> } = JSON.parse(node.textContent!);
  loadStock(data.endpoint).then((stock) => {
    if (!stock) return;
    let shown = false;
    document.querySelectorAll<HTMLTableElement>('table.variants').forEach((table) => {
      const cells = [...table.querySelectorAll<HTMLElement>('[data-stock]')];
      if (!cells.some((c) => Object.hasOwn(stock, c.dataset.stock!))) return;
      shown = true;
      for (const cell of cells) {
        const code = cell.dataset.stock!;
        const entry = Object.hasOwn(stock, code) ? stock[code] : undefined;
        cell.classList.toggle('c-none', !entry);
        cell.querySelector('[data-stock-text]')!.textContent = entry ? stockText(data.s, entry) : '';
      }
      table.querySelectorAll<HTMLElement>('[data-stock], [data-stock-col]').forEach((el) => { el.hidden = false; });
    });
    const status = document.getElementById('stock-status');
    if (shown && status) status.textContent = data.s.shown;
  });
}
