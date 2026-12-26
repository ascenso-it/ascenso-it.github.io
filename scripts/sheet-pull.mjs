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

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

class SheetError extends Error {}
class Unavailable extends Error {}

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

function guardShrink(x, slugs, codes) {
  const gone = (now, next, what) => {
    const keep = new Set(next);
    const removed = now.filter((v) => !keep.has(v));
    if (removed.length <= now.length / 4) return;
    throw new SheetError(`the sheet would remove ${removed.length} of the ${now.length} ${what} now on the site (${removed.slice(0, 5).join(', ')}${removed.length > 5 ? ', ...' : ''}). Is a tab only half filled? If this is intended, run again with --allow-shrink.`);
  };
  gone(slugs, x.products.map((p) => p.slug), 'products');
  gone(codes, x.variants.map((v) => v.code), 'codes');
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
async function planImages(x, root, endpoint, dryRun) {
  const dir = join(root, 'src/assets/products');
  const local = existsSync(dir) ? readdirSync(dir) : [];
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
    if (!(local.includes(name) && statSync(file).size === im.size)) {
      writes.push({ file, data: dryRun ? undefined : await fetchImage(endpoint, im) });
    }
    const other = new RegExp(`^${im.slug}\\.${im.kind}(\\.draft)?\\.(jpe?g|png|webp|avif)$`);
    for (const f of local) if (f !== name && other.test(f)) removes.push(join(dir, f));
  }
  return { writes, removes };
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

  const errors = validate(x);
  if (errors.length) throw new SheetError(`${errors.length} problem(s) to fix in the sheet:\n  - ${errors.join('\n  - ')}`);

  const productDir = at('src/content/products');
  const slugs = existsSync(productDir) ? readdirSync(productDir).filter((f) => f.endsWith('.yaml')).map((f) => f.slice(0, -5)).sort() : [];
  const csvFile = at('src/data/variants.csv');
  const oldCsv = read(csvFile);
  if (!opt['allow-shrink']) guardShrink(x, slugs, currentCodes(oldCsv));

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
  const jsonFile = (path, label, make) => {
    const file = at(path);
    const old = readJson(file);
    const data = make(old);
    if (isDeepStrictEqual(old, data)) return;
    summary.push(`${label} updated`);
    writes.push({ file, data: json(data) });
  };
  jsonFile('src/data/pricing.json', 'prices and discounts', () => pricing(x));
  jsonFile('src/data/shipping.json', 'shipping', (old) => shipping(x, old));

  if (!opt['no-images']) {
    const img = await planImages(x, root, endpoint, opt['dry-run']);
    writes.push(...img.writes);
    removes.push(...img.removes);
    if (img.writes.length) summary.push(`images: ${img.writes.length} ${opt['dry-run'] ? 'to download' : 'saved'}`);
    if (img.removes.length) summary.push(`images: ${img.removes.length} replaced file(s) removed`);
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
