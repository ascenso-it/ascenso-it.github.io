// turns a validated export into the text of the site's data files.
// no dependencies, so the deploy workflows can run the pull before anything is installed.
import { DIMS } from './validate.mjs';

export const CSV_HEADER = ['product', 'code', 'group', 'label', ...DIMS, 'price_eur', 'weight_g'];

const empty = (x) => x === undefined || x === null || x === '';
const cell = (v) => {
  if (empty(v)) return '';
  const s = String(v).trim();
  return s.includes(';') || s.startsWith('"') ? `"${s.replaceAll('"', '""')}"` : s;
};

export function variantsCsv(variants) {
  const rows = variants.map((v) => CSV_HEADER.map((k) => cell(v[k])).join(';'));
  return [CSV_HEADER.join(';'), ...rows].join('\n') + '\n';
}

// compact json: short arrays stay on one line, like the files in the repo
const inline = (v) => {
  if (Array.isArray(v)) {
    const items = v.map(inline).join(', ');
    return v.length && v.every((x) => typeof x === 'string') ? `[ ${items} ]` : `[${items}]`;
  }
  return JSON.stringify(v);
};
const pretty = (v, pad = '') => {
  const deeper = `${pad}  `;
  if (Array.isArray(v) && v.some((x) => x && typeof x === 'object' && !Array.isArray(x))) {
    const rows = v.map((o) => `${deeper}{ ${Object.entries(o).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }`);
    return `[\n${rows.join(',\n')}\n${pad}]`;
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const rows = Object.entries(v).map(([k, x]) => `${deeper}${JSON.stringify(k)}: ${pretty(x, deeper)}`);
    return rows.length ? `{\n${rows.join(',\n')}\n${pad}}` : '{}';
  }
  return inline(v);
};
export const json = (v) => pretty(v) + '\n';

export function pricing(x) {
  const s = x.settings;
  return {
    test: s.testData,
    minimumEur: s.minimumEur,
    fxMarkupPct: s.fxMarkupPct,
    tiers: x.tiers.map((t) => ({
      product: t.product,
      code: t.code ?? '',
      minQty: t.minQty,
      discountPct: empty(t.discountPct) ? 0 : t.discountPct,
      ...(empty(t.priceEur) ? {} : { priceEur: t.priceEur }),
    })),
  };
}

export function shipping(x, current = {}) {
  const s = x.settings;
  const sh = x.shipping;
  const zones = new Map();
  for (const r of sh.rates) {
    const speeds = zones.get(r.zone) ?? zones.set(r.zone, new Map()).get(r.zone);
    const rate = speeds.get(r.service) ?? speeds.set(r.service, { days: [r.daysMin, r.daysMax], steps: [] }).get(r.service);
    rate.steps.push([r.upToKg, r.priceEur]);
  }
  const kept = Object.fromEntries(['about', 'source', 'checked'].filter((k) => current[k] !== undefined).map((k) => [k, current[k]]));
  return {
    enabled: s.shippingEnabled,
    test: s.shippingTest,
    ...kept,
    packagingGrams: s.packagingGrams,
    defaultItemGrams: s.defaultItemGrams,
    maxKg: s.maxKg,
    services: sh.services,
    eu: sh.eu,
    countries: Object.fromEntries(sh.countries.map((c) => [c.country, c.zone])),
    zones: Object.fromEntries([...zones].map(([z, speeds]) => [z, Object.fromEntries(speeds)])),
  };
}

// a json string is a valid yaml double-quoted string once the characters yaml rejects are escaped
const quote = (s) => JSON.stringify(s).replace(/[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function productYaml(p) {
  const out = [`family: ${p.family}`, `order: ${p.order}`];
  if (p.featured) out.push('featured: true');
  out.push(`name: ${quote(p.name)}`);
  for (const k of ['summary', 'material', 'use']) if (!empty(p[k])) out.push(`${k}: ${quote(p[k])}`);
  if (p.temperature) out.push('temperature:', `  min: ${p.temperature.min}`, `  max: ${p.temperature.max}`);
  const block = (k) => { if (p[k]?.length) out.push(`${k}:`, ...p[k].map((v) => `  - ${quote(v)}`)); };
  block('features');
  block('howto');
  if (p.related?.length) out.push(`related: [${p.related.join(', ')}]`);
  block('todo');
  return out.join('\n') + '\n';
}
