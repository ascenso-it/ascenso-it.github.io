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

const LOCALES = ['it', 'en', 'fr', 'de', 'es', 'ko'];
const readI18n = (root, dir, l) => JSON.parse(readFileSync(join(root, 'src/i18n', dir, `${l}.json`), 'utf8'));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));

/** the optional sections of the export, from the repo's files */
export function sectionsFromRepo(root = REPO) {
  const { orders, units, currency, images, ...company } = readData(root, 'site.json');
  const set = (dir) => Object.fromEntries(LOCALES.slice(1).map((l) => [l, readI18n(root, dir, l)]));
  const [head, ...lines] = readFileSync(join(root, 'src/data/elastomer-guide.csv'), 'utf8').split('\n').filter(Boolean);
  return {
    site: { ...company, imagesDefault: images.default, currencies: currency.available },
    ui: Object.fromEntries(LOCALES.map((l) => [l, Object.fromEntries(flat(readI18n(root, 'ui', l)))])),
    translations: { catalog: set('catalog'), guide: set('guide') },
    guide: lines.map((l) => Object.fromEntries(l.split(';').map((c, i) => [head.split(';')[i], c]))),
    materials: readData(root, 'materials.json'),
    testimonials: readData(root, 'testimonials.json'),
  };
}

export const SECTION_FILES = [
  'src/data/site.json', 'src/data/elastomer-guide.csv', 'src/data/materials.json', 'src/data/testimonials.json',
  ...['ui', 'catalog', 'guide'].flatMap((dir) => LOCALES.filter((l) => dir === 'ui' || l !== 'it').map((l) => `src/i18n/${dir}/${l}.json`)),
];

/** copies the data files (not the images) into an empty root */
export function seedRoot(root) {
  for (const p of ['src/data/variants.csv', 'src/data/pricing.json', 'src/data/shipping.json', 'src/content/products', ...SECTION_FILES]) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    cpSync(join(REPO, p), join(root, p), { recursive: true });
  }
  return root;
}
