#!/usr/bin/env node
// Turns the office's Google Sheet into the files the site builds from (shapes: docs/sheet-contract.md).
//
//   npm run sheet:pull -- [--from export.json] [--out dir] [--dry-run] [--no-images] [--allow-shrink]
//
// Exit 0: files updated, nothing to change, or the sheet is not set up / not reachable (committed files stay).
// Exit 1: the sheet has an error; nothing is written.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { MAX_IMAGE, MIMES, validate } from './sheet/validate.mjs';
import { json, pricing, productYaml, shipping, variantsCsv } from './sheet/render.mjs';
import {
  LOCALES, flatten, guideCsv, inOrderOf, materialsData, siteData, siteJson, testimonialsData, translationData, uiData, validateSections,
} from './sheet/sections.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

class SheetError extends Error {}
class Unavailable extends Error {}

const IMAGE_RECORD = 'src/data/sheet-images.json';
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
const readJson = (file) => {
  const text = read(file);
  if (text === undefined) return undefined;
  try { return JSON.parse(text); } catch (e) { throw new SheetError(`${file} is not valid JSON: ${e.message}`); }
};

async function getJson(endpoint, params) {
  let res;
  try {
    const url = new URL(endpoint);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`it answered HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    throw new Unavailable(e.cause?.message ?? e.message);
  }
}

// product codes in the current csv; codes are the second column and never contain ";"
const currentCodes = (csv = '') =>
  csv.replace(/^\uFEFF/, '').split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => l.split(';')[1]?.trim().replace(/^"|"$/g, '')).filter(Boolean);
const csvRows = (csv = '') => new Map(csv.split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l) => [currentCodes(`\n${l}`)[0], l]));

// first column of the guide csv; fluid names never contain ";"
const currentFluids = (csv = '') => csv.split(/\r?\n/).slice(1).map((l) => l.split(';')[0].trim()).filter(Boolean);
const filled = (texts) => Object.entries(texts).filter(([, v]) => v !== '' && v !== null).map(([k]) => k);

function guardShrink(x, { slugs, codes, italian, fluids }) {
  const gone = (now, next, what) => {
    const keep = new Set(next);
    const removed = now.filter((v) => !keep.has(v));
    if (removed.length <= now.length / 4) return;
    throw new SheetError(`the sheet would remove ${removed.length} of the ${now.length} ${what} now on the site (${removed.slice(0, 5).join(', ')}${removed.length > 5 ? ', ...' : ''}). Is a tab only half filled? If this is intended, run again with --allow-shrink.`);
  };
  gone(slugs, x.products.map((p) => p.slug), 'products');
  gone(codes, x.variants.map((v) => v.code), 'codes');
  if (x.ui?.it) gone(filled(italian), filled(x.ui.it), 'Italian interface texts');
  if (x.guide) gone(fluids, x.guide.map((r) => r.fluid.trim()), 'fluids in the elastomer guide');
}

const looksLike = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

async function fetchImage(endpoint, im) {
  const where = `image ${JSON.stringify(im.name)} (${im.slug}, ${im.kind})`;
  if (!endpoint) throw new SheetError(`${where} has to be downloaded but no web app address is set (PUBLIC_ORDER_ENDPOINT); use --no-images to skip pictures`);
  let a;
  try {
    a = await getJson(endpoint, { q: 'image', id: im.id });
  } catch (e) {
    throw new SheetError(`${where} could not be downloaded: ${e.message}`);
  }
  if (!a?.ok) throw new SheetError(`${where}: the web app refused file id ${im.id} (${a?.error ?? 'no reason given'})`);
  if (a.mime !== im.mime) throw new SheetError(`${where}: expected ${im.mime}, got ${JSON.stringify(a.mime)}`);
  if (typeof a.base64 !== 'string' || a.base64.length > Math.ceil(MAX_IMAGE / 3) * 4 + 4) throw new SheetError(`${where}: the file is missing or larger than 15 MB`);
  const data = Buffer.from(a.base64, 'base64');
  if (data.length > MAX_IMAGE) throw new SheetError(`${where}: the file is larger than 15 MB`);
  if (data.length !== im.size) throw new SheetError(`${where}: got ${data.length} bytes, expected ${im.size}`);
  if (!looksLike[im.mime](data)) throw new SheetError(`${where}: the content is not a ${MIMES[im.mime].toUpperCase()} picture`);
  return data;
}

// one file per product and kind: a real picture wins over a draft, like in src/lib/images.ts
// with "imagesManaged" the sheet names every product picture, so the others go
// a picture swapped in Drive keeps its name and may keep its size: the record of which Drive file (id, size, time of
// the last change) each local picture came from tells when to download it again
async function planImages(x, root, endpoint, dryRun) {
  const dir = join(root, 'src/assets/products');
  const local = existsSync(dir) ? readdirSync(dir) : [];
  const recordFile = join(root, IMAGE_RECORD);
  const known = readJson(recordFile) ?? {};
  const record = {};
  const wanted = new Map();
  for (const im of x.images) {
    const key = `${im.slug}.${im.kind}`;
    if (!wanted.has(key) || !im.draft) wanted.set(key, im);
  }
  const writes = [];
  const removes = [];
  for (const [key, im] of wanted) {
    const name = `${key}${im.draft ? '.draft' : ''}.${MIMES[im.mime]}`;
    const file = join(dir, name);
    const was = known[key];
    const swapped = im.updated !== undefined && was !== undefined && (was.id !== im.id || was.updated !== im.updated);
    if (!(local.includes(name) && statSync(file).size === im.size) || swapped) {
      writes.push({ file, data: dryRun ? undefined : await fetchImage(endpoint, im) });
    }
    if (im.updated !== undefined) record[key] = { id: im.id, size: im.size, updated: im.updated };
    const other = new RegExp(`^${im.slug}\\.${im.kind}(\\.draft)?\\.(jpe?g|png|webp|avif)$`);
    for (const f of local) if (f !== name && other.test(f)) removes.push(join(dir, f));
  }
  const unlisted = !x.imagesManaged ? [] : local.filter((f) => {
    const m = f.match(/^([a-z0-9-]+\.(photo|illustration))(\.draft)?\.(jpe?g|png|webp|avif)$/);
    return m && !wanted.has(m[1]);
  }).map((f) => join(dir, f));
  // an older script sends no times: the record then stays as it is
  const text = JSON.stringify(Object.fromEntries(Object.keys(record).sort().map((k) => [k, record[k]])), null, 1) + '\n';
  const sends = x.images.some((im) => im.updated !== undefined) || (existsSync(recordFile) && !x.images.length);
  const notes = sends && text !== (read(recordFile) ?? '{}\n') ? [{ file: recordFile, data: text }] : [];
  return { writes, removes, unlisted, notes };
}

async function pull(opt) {
  const root = resolve(opt.out ?? REPO);
  const at = (p) => join(root, p);
  const endpoint = process.env.PUBLIC_ORDER_ENDPOINT?.trim() || readJson(at('src/data/site.json'))?.orders?.endpoint || '';

  let x;
  if (opt.from) {
    x = readJson(resolve(opt.from));
    if (x === undefined) throw new SheetError(`no such file: ${opt.from}`);
  } else {
    if (!endpoint) return console.log('sheet: no web app address set, keeping the committed files');
    x = await getJson(endpoint, { q: 'export' });
  }
  if (x?.ok === false && x.error && x.error !== 'not_configured') throw new SheetError(`the web app reports an error: ${x.error}`);
  if (x?.ok === false || x?.version === undefined || x?.variants === undefined) {
    return console.log('sheet: not set up yet (no data in the answer), keeping the committed files');
  }

  const uiFile = (l) => at(`src/i18n/ui/${l}.json`);
  const italian = flatten(readJson(uiFile('it')) ?? {});
  const errors = validate(x);
  if (x.version === 1) errors.push(...validateSections(x, Object.keys(italian)));
  if (errors.length) throw new SheetError(`${errors.length} problem(s) to fix in the sheet:\n  - ${errors.join('\n  - ')}`);

  const productDir = at('src/content/products');
  const slugs = existsSync(productDir) ? readdirSync(productDir).filter((f) => f.endsWith('.yaml')).map((f) => f.slice(0, -5)).sort() : [];
  const csvFile = at('src/data/variants.csv');
  const oldCsv = read(csvFile);
  const guideFile = at('src/data/elastomer-guide.csv');
  const oldGuide = read(guideFile);
  if (!opt['allow-shrink']) guardShrink(x, { slugs, codes: currentCodes(oldCsv), italian, fluids: currentFluids(oldGuide) });

  // plan every change before writing any of them
  const writes = [];
  const removes = [];
  const summary = [];

  const next = new Set(x.products.map((p) => p.slug));
  const count = { added: 0, changed: 0, removed: 0 };
  for (const p of x.products) {
    const file = join(productDir, `${p.slug}.yaml`);
    const old = read(file);
    const data = productYaml(p);
    if (old === data) continue;
    count[old === undefined ? 'added' : 'changed']++;
    writes.push({ file, data });
  }
  for (const slug of slugs.filter((s) => !next.has(s))) {
    count.removed++;
    removes.push(join(productDir, `${slug}.yaml`));
  }
  const tally = (c) => Object.entries(c).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ');
  if (tally(count)) summary.push(`products: ${tally(count)}`);

  const csv = variantsCsv(x.variants);
  if (csv !== oldCsv) {
    const before = csvRows(oldCsv);
    const after = csvRows(csv);
    const c = { added: 0, changed: 0, removed: 0 };
    for (const [code, line] of after) {
      if (!before.has(code)) c.added++;
      else if (before.get(code) !== line) c.changed++;
    }
    for (const code of before.keys()) if (!after.has(code)) c.removed++;
    summary.push(`codes: ${tally(c) || 'order or layout changed'}`);
    writes.push({ file: csvFile, data: csv });
  }

  // json files are only rewritten when their meaning changes, so hand formatting survives
  const jsonFile = (path, label, make, format = json) => {
    const file = at(path);
    const old = readJson(file);
    const data = make(old);
    if (isDeepStrictEqual(old, data)) return;
    summary.push(`${label} updated`);
    writes.push({ file, data: format(data) });
  };
  jsonFile('src/data/pricing.json', 'prices and discounts', () => pricing(x));
  jsonFile('src/data/shipping.json', 'shipping', (old) => shipping(x, old));

  // the optional sections: each only when the export has it
  const indented = (n, end = '\n') => (data) => JSON.stringify(data, null, n) + end;
  if (x.site) jsonFile('src/data/site.json', 'company details', (old) => siteData(x.site, old), siteJson);
  const textFiles = (dir, label, sets, make) => {
    for (const l of LOCALES.filter((l) => sets?.[l])) {
      jsonFile(`src/i18n/${dir}/${l}.json`, `${label} (${l})`, (old) => inOrderOf(old, make(sets[l], l)), indented(2));
    }
  };
  textFiles('ui', 'interface texts', x.ui, uiData);
  textFiles('catalog', 'product translations', x.translations?.catalog, translationData);
  textFiles('guide', 'fluid name translations', x.translations?.guide, translationData);
  if (x.guide) {
    const data = guideCsv(x.guide);
    if (data !== oldGuide) {
      summary.push('elastomer guide updated');
      writes.push({ file: guideFile, data });
    }
  }
  if (x.materials) jsonFile('src/data/materials.json', 'materials', () => materialsData(x.materials), indented(1, ''));
  if (x.testimonials) jsonFile('src/data/testimonials.json', 'testimonials', () => testimonialsData(x.testimonials), indented(2));

  if (!opt['no-images']) {
    const img = await planImages(x, root, endpoint, opt['dry-run']);
    writes.push(...img.writes, ...img.notes);
    removes.push(...img.removes, ...img.unlisted);
    if (img.notes.length && !img.writes.length) summary.push('images: record of the Drive files updated');
    if (img.writes.length) summary.push(`images: ${img.writes.length} ${opt['dry-run'] ? 'to download' : 'saved'}`);
    if (img.removes.length) summary.push(`images: ${img.removes.length} replaced file(s) removed`);
    if (img.unlisted.length) summary.push(`images: ${img.unlisted.length} file(s) no longer in the sheet removed`);
  }

  if (!summary.length) return console.log('sheet: nothing changed');
  if (!opt['dry-run']) {
    for (const { file, data } of writes) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    }
    for (const file of removes) unlinkSync(file);
  }
  console.log(`sheet: ${opt['dry-run'] ? 'would change (nothing written)' : 'updated'}\n  ${summary.join('\n  ')}`);
}

try {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      out: { type: 'string' },
      'dry-run': { type: 'boolean' },
      'no-images': { type: 'boolean' },
      'allow-shrink': { type: 'boolean' },
    },
  });
  await pull(values);
} catch (e) {
  if (e instanceof Unavailable) {
    const msg = `sheet: the web app could not be read (${e.message}), keeping the committed files`;
    console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
  } else {
    console.error(`sheet: ${e instanceof SheetError ? e.message : e.stack}`);
    process.exitCode = 1;
  }
}
