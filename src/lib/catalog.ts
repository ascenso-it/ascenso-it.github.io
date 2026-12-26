import { getCollection, type CollectionEntry } from 'astro:content';
import raw from '../data/variants.csv?raw';
import { parseCsv, num } from './csv';
import { fmt } from './units';
import { t, tr, type Locale } from '../i18n';
import pricing from '../data/pricing.json';
import { checkPricing } from './pricing';

export const families = ['tubing', 'stoppers', 'sheets', 'tools'] as const;
export type Family = (typeof families)[number];

// Measurement columns of src/data/variants.csv, in the order they appear in the tables.
export const dimKeys = [
  'inner_mm', 'outer_mm', 'top_mm', 'bottom_mm', 'height_mm', 'bore_mm', 'a_mm', 'b_mm', 'c_mm', 'd_mm',
  'size_mm', 'length_mm', 'width_mm', 'thickness_mm', 'volume_ml',
] as const;
export type DimKey = (typeof dimKeys)[number];

export interface Variant {
  product: string;
  code: string;
  group: string; // Italian source text, translate with tr()
  label: string; // Italian source text, translate with tr()
  dims: Partial<Record<DimKey, number>>;
  priceEur?: number;
  weightG?: number; // grams per piece (or per metre for tubing sold by length); used only for the shipping estimate
}
export interface Product {
  slug: string;
  data: CollectionEntry<'products'>['data'];
  variants: Variant[];
}
export interface VariantGroup {
  title: string;
  rows: Variant[];
  columns: DimKey[];
  hasLabel: boolean;
  hasPrice: boolean;
}

let cache: Promise<Product[]> | undefined;
export function getCatalog(): Promise<Product[]> {
  return (cache ??= load());
}

async function load(): Promise<Product[]> {
  // Placeholder prices must never reach the public site.
  if (pricing.test && import.meta.env.PUBLIC_INDEXABLE === 'true') {
    throw new Error('src/data/pricing.json: "test" is still true. Put the real prices in src/data/variants.csv (or empty the price_eur column) and the real discounts in "tiers", set "test" to false, then build the public site.');
  }
  const entries = await getCollection('products');
  const bySlug = new Map<string, Product>(entries.map((e) => [e.id, { slug: e.id, data: e.data, variants: [] }]));
  const seen = new Set<string>();
  parseCsv(raw).forEach((r, i) => {
    const where = `src/data/variants.csv, line ${i + 2}`;
    const product = bySlug.get(r.product);
    if (!product) throw new Error(`${where}: unknown product "${r.product}" (no src/content/products/${r.product}.yaml)`);
    if (!r.code) throw new Error(`${where}: missing code`);
    if (seen.has(r.code)) throw new Error(`${where}: code "${r.code}" appears twice`);
    seen.add(r.code);
    const dims: Variant['dims'] = {};
    for (const k of dimKeys) {
      const n = num(r[k]);
      if (n !== undefined) dims[k] = n;
    }
    product.variants.push({ product: r.product, code: r.code, group: r.group ?? '', label: r.label ?? '', dims, priceEur: num(r.price_eur), weightG: num(r.weight_g) });
  });
  checkPricing(pricing, [...bySlug.keys()], [...bySlug.values()].flatMap((p) => p.variants));
  for (const p of bySlug.values()) {
    for (const rel of p.data.related) {
      if (!bySlug.has(rel)) throw new Error(`src/content/products/${p.slug}.yaml: related product "${rel}" does not exist`);
    }
  }
  return [...bySlug.values()].sort((a, b) => a.data.order - b.data.order);
}

/** Splits a product's variants into the tables shown on its page (one per "group" value). */
export function groupVariants(variants: Variant[]): VariantGroup[] {
  const map = new Map<string, Variant[]>();
  for (const v of variants) map.set(v.group, [...(map.get(v.group) ?? []), v]);
  return [...map.entries()].map(([title, rows]) => ({
    title,
    rows,
    columns: dimKeys.filter((k) => rows.some((r) => r.dims[k] !== undefined)),
    hasLabel: rows.some((r) => r.label !== ''),
    hasPrice: rows.some((r) => r.priceEur !== undefined),
  }));
}

/** One-line description of a variant in metric units, used in the cart, the order email and search. */
export function variantText(v: Variant, locale: Locale): string {
  const n = (x: number) => fmt(x, locale);
  const d = v.dims;
  const parts: string[] = [];
  if (v.group) parts.push(tr(locale, v.group));
  if (v.label) parts.push(tr(locale, v.label));
  if (d.inner_mm !== undefined && d.outer_mm !== undefined) parts.push(`${n(d.inner_mm)} × ${n(d.outer_mm)} mm`);
  if (d.length_mm !== undefined && d.width_mm !== undefined) {
    parts.push(`${n(d.length_mm)} × ${n(d.width_mm)}${d.thickness_mm !== undefined ? ` × ${n(d.thickness_mm)}` : ''} mm`);
  } else if (d.thickness_mm !== undefined) {
    parts.push(t(locale, 'dims.thicknessText', { n: `${n(d.thickness_mm)} mm` }));
  }
  if (d.top_mm !== undefined && d.bottom_mm !== undefined) {
    parts.push(`Ø ${n(d.top_mm)}/${n(d.bottom_mm)}${d.height_mm !== undefined ? ` × ${n(d.height_mm)}` : ''} mm`);
  }
  if (d.bore_mm !== undefined) parts.push(t(locale, 'dims.boreText', { n: `${n(d.bore_mm)} mm` }));
  if (d.volume_ml !== undefined) parts.push(`${n(d.volume_ml)} ml`);
  if (d.size_mm !== undefined) parts.push(`${n(d.size_mm)} mm`);
  return parts.join(' · ');
}
