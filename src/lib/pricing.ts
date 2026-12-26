// Quantity discounts and currency markup: one rule, used at build time and by the browser scripts.
// Pure functions with no imports, so that `node --test` can load this file as it is.

export interface Tier {
  product: string; // product slug, or "*" for every product
  code: string; // one item code, or "" for every code of the product
  minQty: number;
  discountPct?: number | null;
  priceEur?: number | null; // fixed unit price, wins over the percentage
}

/** The rows that apply to one code: its own, else the product's, else the default ("*"); sorted by quantity. */
export function tiersFor(tiers: Tier[], product: string, code: string): Tier[] {
  let rows = code ? tiers.filter((r) => r.code === code) : [];
  if (!rows.length) rows = tiers.filter((r) => !r.code && r.product === product);
  if (!rows.length) rows = tiers.filter((r) => !r.code && r.product === '*');
  return [...rows].sort((a, b) => a.minQty - b.minQty);
}

// toFixed first: 1.005 * 100 is 100.4999… in floating point.
const cents = (n: number) => Math.round(Number((n * 100).toFixed(6))) / 100;

/** Unit price at a quantity. `rows` come from tiersFor. Without a base price there is nothing to discount. */
export function unitPrice<B extends number | null | undefined>(base: B, qty: number, rows: Tier[]): number | B {
  if (typeof base !== 'number') return base;
  let row: Tier | undefined;
  for (const r of rows) if (r.minQty <= qty && (!row || r.minQty > row.minQty)) row = r;
  if (!row) return base;
  return cents(row.priceEur ?? base * (1 - (row.discountPct ?? 0) / 100));
}

/** The quantity breaks worth showing: from the first row that changes the price (an opt-out row shows nothing). */
export function breaks(base: number | undefined, rows: Tier[]): Tier[] {
  if (base === undefined) return [];
  const first = rows.findIndex((r) => unitPrice(base, r.minQty, rows) !== base);
  return first < 0 ? [] : rows.slice(first);
}

/** An amount in euros in another currency, plus the markup that covers conversion costs. */
export function convert(eur: number, rate: number, markupPct = 0): number {
  return eur * rate * (1 + markupPct / 100);
}

/** Stops the build on settings that would give wrong prices. `items` are the codes of the catalogue. */
export function checkPricing(
  pricing: { test: unknown; minimumEur: unknown; fxMarkupPct?: unknown; tiers: Tier[] },
  products: string[],
  items: { product: string; code: string }[],
): void {
  const file = 'src/data/pricing.json';
  const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (typeof pricing.test !== 'boolean') throw new Error(`${file}: "test" must be true or false`);
  if (!isNum(pricing.minimumEur) || pricing.minimumEur < 0) throw new Error(`${file}: "minimumEur" must be a number, 0 or more`);
  const markup = pricing.fxMarkupPct ?? 0;
  if (!isNum(markup) || markup < 0) throw new Error(`${file}: "fxMarkupPct" must be a number, 0 or more`);
  if (!Array.isArray(pricing.tiers)) throw new Error(`${file}: "tiers" must be a list`);
  const owner = new Map(items.map((i) => [i.code, i.product]));
  const seen = new Set<string>();
  pricing.tiers.forEach((r, i) => {
    const where = `${file}: tiers[${i}] (product "${r.product}", code "${r.code}", minQty ${r.minQty})`;
    if (r.product !== '*' && !products.includes(r.product)) throw new Error(`${where}: unknown product`);
    if (typeof r.code !== 'string') throw new Error(`${where}: "code" must be text ("" for every code)`);
    if (r.code && !owner.has(r.code)) throw new Error(`${where}: unknown code`);
    if (r.code && r.product !== '*' && owner.get(r.code) !== r.product) throw new Error(`${where}: this code belongs to product "${owner.get(r.code)}"`);
    if (!Number.isInteger(r.minQty) || r.minQty < 1) throw new Error(`${where}: "minQty" must be a whole number, 1 or more`);
    if (r.priceEur != null) {
      if (!isNum(r.priceEur) || r.priceEur <= 0) throw new Error(`${where}: "priceEur" must be a number above 0`);
    } else if (!isNum(r.discountPct)) throw new Error(`${where}: needs "discountPct" or "priceEur"`);
    if (r.discountPct != null && !(isNum(r.discountPct) && r.discountPct >= 0 && r.discountPct < 100)) throw new Error(`${where}: "discountPct" must be from 0 to under 100`);
    // a code row applies whatever its product says, so it is one scope per code
    const key = `${r.code ? `code ${r.code}` : r.product}|${r.minQty}`;
    if (seen.has(key)) throw new Error(`${where}: this quantity is listed twice for the same scope`);
    seen.add(key);
  });
}
