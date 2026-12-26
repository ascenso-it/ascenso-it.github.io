#!/usr/bin/env node
// Lists what is still untranslated in each language. Run: npm run i18n:check
// Italian is the source: interface text in src/i18n/ui/it.json, catalogue text in the product
// YAML files, src/data/variants.csv (group, label) and src/data/materials.json, fluid names in the guide CSV.
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [`${p}${k}`]));
const csv = (f) => {
  const [head, ...rows] = readFileSync(f, 'utf8').trim().split(/\r?\n/).map((l) => l.split(';'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
};

const source = new Set();
for (const f of readdirSync('src/content/products')) {
  const d = parse(readFileSync(`src/content/products/${f}`, 'utf8'));
  for (const v of [d.name, d.summary, d.material, d.use, ...(d.features ?? []), ...(d.howto ?? [])]) if (v) source.add(v);
}
for (const r of csv('src/data/variants.csv')) for (const v of [r.group, r.label]) if (v) source.add(v);
const mat = read('src/data/materials.json');
for (const row of [...mat.mechanical, ...mat.resistance]) {
  source.add(row.label);
  if (row.translate) row.values.filter(Boolean).forEach((v) => source.add(v));
}
const fluids = csv('src/data/elastomer-guide.csv').map((r) => r.fluid);
const uiKeys = flat(read('src/i18n/ui/it.json'));

let missing = 0;
const locales = readdirSync('src/i18n/ui').map((f) => f.replace('.json', '')).filter((l) => l !== 'it');
for (const l of locales) {
  const ui = new Set(flat(read(`src/i18n/ui/${l}.json`)));
  const load = (dir) => { try { return read(`src/i18n/${dir}/${l}.json`); } catch { return {}; } };
  const cat = load('catalog');
  const guide = load('guide');
  const report = {
    'interface keys': uiKeys.filter((k) => !ui.has(k)),
    'catalogue texts': [...source].filter((s) => !(s in cat)),
    'guide fluids': fluids.filter((s) => !(s in guide)),
    'unused catalogue entries (safe to delete)': Object.keys(cat).filter((s) => !source.has(s)),
  };
  console.log(`\n== ${l} ==`);
  for (const [title, list] of Object.entries(report)) {
    console.log(`${title}: ${list.length}`);
    list.slice(0, 40).forEach((s) => console.log(`  - ${s}`));
    if (list.length > 40) console.log(`  … and ${list.length - 40} more`);
    if (!title.startsWith('unused')) missing += list.length;
  }
}
console.log(missing ? `\n${missing} missing translation(s): the site shows English, then Italian, in their place.` : '\nAll languages are complete.');
