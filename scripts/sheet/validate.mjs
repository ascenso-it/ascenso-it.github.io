// checks an export object (docs/sheet-contract.md) before anything is written.
// mirrors the build checks in src/lib/catalog.ts and src/lib/shipping.ts, so a bad sheet fails here with a clear message.

export const FAMILIES = ['tubing', 'stoppers', 'sheets', 'tools'];
export const SERVICES = ['economy', 'standard', 'express']; // the speeds the site has names for
export const DIMS = [
  'inner_mm', 'outer_mm', 'top_mm', 'bottom_mm', 'height_mm', 'bore_mm', 'a_mm', 'b_mm', 'c_mm', 'd_mm',
  'size_mm', 'length_mm', 'width_mm', 'thickness_mm', 'volume_ml',
];
export const MIMES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_IMAGE = 15 * 1024 * 1024;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const empty = (x) => x === undefined || x === null || x === '';
const show = (x) => JSON.stringify(x) ?? 'nothing';

// slugs become file names and URLs
export const safeSlug = (s) =>
  typeof s === 'string' && s.length <= 80 && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(s) && !['true', 'false', 'null'].includes(s);

/** returns a list of problems, empty when the export is usable */
export function validate(x) {
  const errors = [];
  const bad = (where, msg) => errors.push(`${where}: ${msg}`);
  const need = (ok, where, msg) => { if (!ok) bad(where, msg); return ok; };
  const list = (v, where) => {
    if (!need(Array.isArray(v), where, 'is missing or is not a list')) return [];
    return v.filter((row, i) => need(isObj(row), `${where}, row ${i + 1}`, 'is not a record'));
  };
  const amount = (v, where) => need(isNum(v) && v >= 0, where, `must be a number, 0 or more (got ${show(v)})`);
  const optAmount = (v, where) => empty(v) || amount(v, where);

  if (x.version !== 1) return [`export: version ${show(x.version)} is not supported by this site (expected 1)`];

  const s = x.settings;
  if (need(isObj(s), 'settings', 'are missing')) {
    for (const k of ['testData', 'shippingEnabled', 'shippingTest']) need(typeof s[k] === 'boolean', `settings.${k}`, `must be true or false (got ${show(s[k])})`);
    for (const k of ['minimumEur', 'fxMarkupPct', 'packagingGrams', 'defaultItemGrams']) amount(s[k], `settings.${k}`);
    need(isNum(s.maxKg) && s.maxKg > 0, 'settings.maxKg', `must be a number above 0 (got ${show(s.maxKg)})`);
  }

  // products
  const products = list(x.products, 'products');
  need(products.length > 0, 'products', 'the list is empty');
  const slugs = new Set();
  for (const p of products) {
    const where = `product ${show(p.slug)}`;
    if (!need(safeSlug(p.slug), where, 'the slug must be lowercase letters, digits and single hyphens, starting with a letter')) continue;
    need(!slugs.has(p.slug), where, 'appears twice');
    slugs.add(p.slug);
    need(FAMILIES.includes(p.family), where, `unknown family ${show(p.family)} (use ${FAMILIES.join(', ')})`);
    need(isNum(p.order), where, `"order" must be a number (got ${show(p.order)})`);
    need(empty(p.featured) || typeof p.featured === 'boolean', where, '"featured" must be true or false');
    need(isStr(p.name), where, 'the name is missing');
    for (const k of ['summary', 'material', 'use']) need(empty(p[k]) || typeof p[k] === 'string', where, `"${k}" must be text`);
    const t = p.temperature;
    need(empty(t) || (isObj(t) && isNum(t.min) && isNum(t.max) && t.min <= t.max), where, `temperature needs both a minimum and a maximum, minimum first (got ${show(t)})`);
    for (const k of ['features', 'howto', 'related', 'todo']) {
      need(empty(p[k]) || (Array.isArray(p[k]) && p[k].every((v) => typeof v === 'string')), where, `"${k}" must be a list of texts`);
    }
  }
  for (const p of products) {
    if (!Array.isArray(p.related)) continue;
    for (const rel of p.related) need(slugs.has(rel), `product ${show(p.slug)}`, `related product ${show(rel)} does not exist`);
  }

  // variants
  const variants = list(x.variants, 'variants');
  need(variants.length > 0, 'variants', 'the list is empty');
  const codes = new Map(); // code -> product
  for (const v of variants) {
    const where = `code ${show(v.code)} (product ${show(v.product)})`;
    need(slugs.has(v.product), where, 'unknown product');
    if (!need(typeof v.code === 'string' && v.code.trim() !== '', where, 'the code is missing or is not text (codes are text, so that leading zeros stay)')) continue;
    need(v.code === v.code.trim() && !/[\r\n]/.test(v.code), where, 'the code has spaces or line breaks around or inside it');
    need(!codes.has(v.code), where, 'the code appears twice');
    codes.set(v.code, v.product);
    for (const k of ['group', 'label']) need(empty(v[k]) || (typeof v[k] === 'string' && !/[\r\n]/.test(v[k])), where, `"${k}" must be one line of text`);
    for (const k of [...DIMS, 'price_eur', 'weight_g']) optAmount(v[k], `${where}, ${k}`);
  }

  // quantity discounts
  const seenTiers = new Set();
  for (const t of list(x.tiers, 'tiers')) {
    const code = t.code ?? '';
    const where = `discount for product ${show(t.product)}${code ? `, code ${show(code)}` : ''}, from ${show(t.minQty)} pieces`;
    need(t.product === '*' || slugs.has(t.product), where, 'unknown product (use a product or "*")');
    if (code !== '' && need(codes.has(code), where, 'unknown code')) {
      need(t.product === '*' || codes.get(code) === t.product, where, `that code belongs to product ${show(codes.get(code))}`);
    }
    need(Number.isInteger(t.minQty) && t.minQty >= 1, where, 'the minimum quantity must be a whole number, 1 or more');
    need(empty(t.discountPct) || (isNum(t.discountPct) && t.discountPct >= 0 && t.discountPct < 100), where, `the discount must be a percentage from 0 to below 100 (got ${show(t.discountPct)})`);
    optAmount(t.priceEur, `${where}, price`);
    need(!empty(t.discountPct) || !empty(t.priceEur), where, 'needs a discount or a price');
    const key = show([t.product, code, t.minQty]);
    need(!seenTiers.has(key), where, 'appears twice');
    seenTiers.add(key);
  }

  validateShipping(x.shipping, { need, list, bad });
  validateImages(x.images, { need, list, slugs });
  return errors;
}

function validateShipping(sh, { need, list }) {
  if (!need(isObj(sh), 'shipping', 'is missing')) return;
  if (need(Array.isArray(sh.services), 'shipping.services', 'is not a list')) {
    for (const s of sh.services) need(SERVICES.includes(s), 'shipping.services', `unknown speed ${show(s)} (use ${SERVICES.join(', ')})`);
  }
  const iso = (c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c);
  if (need(Array.isArray(sh.eu), 'shipping.eu', 'is not a list')) {
    for (const c of sh.eu) need(iso(c), 'shipping.eu', `${show(c)} is not a two-letter country code`);
  }
  const lanes = new Map(); // zone + speed -> last row
  const zones = new Set();
  for (const r of list(sh.rates, 'shipping.rates')) {
    const where = `shipping rate, zone ${show(r.zone)}, speed ${show(r.service)}, up to ${show(r.upToKg)} kg`;
    if (!need(isStr(r.zone) && r.zone !== '__proto__', where, 'the zone is missing')) continue;
    zones.add(r.zone);
    need(Array.isArray(sh.services) && sh.services.includes(r.service), where, 'the speed is not listed under services');
    need(isNum(r.daysMin) && isNum(r.daysMax) && r.daysMin >= 0 && r.daysMin <= r.daysMax, where, 'delivery days must be shortest, then longest');
    need(isNum(r.upToKg) && r.upToKg > 0, where, 'the weight must be above 0');
    need(isNum(r.priceEur) && r.priceEur >= 0, where, `the price must be a number, 0 or more (got ${show(r.priceEur)})`);
    const key = show([r.zone, r.service]);
    const prev = lanes.get(key);
    if (prev) {
      need(r.upToKg > prev.upToKg, where, 'weights must rise from one row to the next');
      need(r.daysMin === prev.daysMin && r.daysMax === prev.daysMax, where, 'delivery days differ between rows of the same zone and speed');
    }
    lanes.set(key, r);
  }
  const countries = new Set();
  for (const c of list(sh.countries, 'shipping.countries')) {
    const where = `shipping country ${show(c.country)}`;
    need(iso(c.country), where, 'is not a two-letter country code');
    need(!countries.has(c.country), where, 'appears twice');
    countries.add(c.country);
    need(zones.has(c.zone), where, `uses zone ${show(c.zone)}, which has no rates`);
  }
}

function validateImages(images, { need, list, slugs }) {
  const seen = new Set();
  for (const im of list(images, 'images')) {
    const where = `image ${show(im.name)} (product ${show(im.slug)}, ${show(im.kind)})`;
    need(slugs.has(im.slug), where, 'unknown product');
    need(im.kind === 'photo' || im.kind === 'illustration', where, 'the kind must be photo or illustration');
    need(typeof im.draft === 'boolean', where, '"draft" must be true or false');
    need(typeof im.id === 'string' && /^[A-Za-z0-9_-]+$/.test(im.id), where, `the file id ${show(im.id)} is not a Drive file id`);
    need(Object.hasOwn(MIMES, im.mime), where, `file type ${show(im.mime)} is not accepted (use JPG, PNG or WebP)`);
    need(Number.isInteger(im.size) && im.size > 0 && im.size <= MAX_IMAGE, where, `the file must be between 1 byte and 15 MB (got ${show(im.size)} bytes)`);
    need(im.updated === undefined || (Number.isInteger(im.updated) && im.updated > 0), where, `the time of the last change ${show(im.updated)} is not a time`);
    const key = show([im.slug, im.kind, im.draft]);
    need(!seen.has(key), where, `there are two ${im.draft ? 'draft ' : ''}files for this product and kind, keep one`);
    seen.add(key);
  }
}
