// builds an export object from the repo's own data files (test data is derived, never invented)
import { cpSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { DIMS } from '../../sheet/validate.mjs';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

// the repo's csv has no quoted cells
export function readCsv(root) {
  const [head, ...lines] = readFileSync(join(root, 'src/data/variants.csv'), 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const keys = head.split(';');
  return lines.map((l) => Object.fromEntries(l.split(';').map((c, i) => [keys[i], c])));
}
export const readData = (root, name) => JSON.parse(readFileSync(join(root, 'src/data', name), 'utf8'));
export function readProducts(root) {
  const dir = join(root, 'src/content/products');
  return Object.fromEntries(readdirSync(dir).sort().filter((f) => f.endsWith('.yaml')).map((f) => [f.slice(0, -5), parse(readFileSync(join(dir, f), 'utf8'))]));
}

export function exportFromRepo(root = REPO) {
  const pr = readData(root, 'pricing.json');
  const sh = readData(root, 'shipping.json');
  const n = (s) => (s === '' || s === undefined ? null : Number(s.replace(',', '.')));
  return {
    ok: true,
    version: 1,
    at: '2026-01-01T00:00:00Z',
    settings: {
      testData: pr.test, minimumEur: pr.minimumEur, fxMarkupPct: pr.fxMarkupPct,
      shippingEnabled: sh.enabled, shippingTest: sh.test,
      packagingGrams: sh.packagingGrams, defaultItemGrams: sh.defaultItemGrams, maxKg: sh.maxKg,
    },
    products: Object.entries(readProducts(root)).map(([slug, p]) => ({ slug, temperature: null, ...p })),
    variants: readCsv(root).map((r) => ({
      product: r.product, code: r.code, group: r.group, label: r.label,
      ...Object.fromEntries([...DIMS, 'price_eur', 'weight_g'].map((k) => [k, n(r[k])])),
    })),
    tiers: pr.tiers.map((t) => ({ priceEur: null, ...t })),
    shipping: {
      services: sh.services,
      eu: sh.eu,
      countries: Object.entries(sh.countries).map(([country, zone]) => ({ country, zone })),
      rates: Object.entries(sh.zones).flatMap(([zone, speeds]) => Object.entries(speeds).flatMap(([service, r]) =>
        r.steps.map(([upToKg, priceEur]) => ({ zone, service, daysMin: r.days[0], daysMax: r.days[1], upToKg, priceEur })))),
    },
    images: [],
  };
}

/** copies the data files (not the images) into an empty root */
export function seedRoot(root) {
  for (const p of ['src/data/variants.csv', 'src/data/pricing.json', 'src/data/shipping.json', 'src/content/products']) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    cpSync(join(REPO, p), join(root, p), { recursive: true });
  }
  return root;
}
