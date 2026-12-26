import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { REPO, SECTION_FILES, exportFromRepo, sectionsFromRepo, seedRoot } from './fixtures/current.mjs';
import { LOCALES } from '../sheet/sections.mjs';
import { parseFeed, pickRates } from '../update-rates.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'sheet-sections-'));
const full = () => ({ ...exportFromRepo(), ...sectionsFromRepo() });
const text = (root, f) => readFileSync(join(root, f), 'utf8');
const data = (root, f) => (f.endsWith('.json') ? JSON.parse(text(root, f)) : text(root, f));
const contents = (root) => Object.fromEntries(SECTION_FILES.map((f) => [f, text(root, f)]));

function pull(x, root, ...args) {
  const from = join(temp(), 'export.json');
  writeFileSync(from, JSON.stringify(x));
  const env = { ...process.env, PUBLIC_ORDER_ENDPOINT: '', GITHUB_ACTIONS: '' };
  return new Promise((done) => {
    execFile(process.execPath, [join(REPO, 'scripts/sheet-pull.mjs'), '--from', from, '--out', root, ...args], { env },
      (err, stdout, stderr) => done({ code: err ? err.code : 0, out: stdout + stderr }));
  });
}

test('the languages are those of the site', () => {
  const found = text(REPO, 'src/i18n/config.ts').match(/locales = \[([^\]]+)\]/)[1];
  assert.deepEqual([...found.matchAll(/'(\w+)'/g)].map((m) => m[1]), LOCALES);
});

test('round trip from the current files changes nothing', async () => {
  const root = seedRoot(temp());
  const before = contents(root);
  const res = await pull(full(), root, '--dry-run');
  assert.equal(res.code, 0, res.out);
  assert.doesNotMatch(res.out, /company|interface|translations|guide|materials|testimonials/);
  await pull(full(), root);
  assert.deepEqual(contents(root), before);
  assert.match((await pull(full(), root)).out, /nothing changed/);
});

// files written from nothing are byte for byte today's, except where today's layout differs from plain JSON
// (catalog en and ko, guide fr) and site.json, which needs the keys the sheet does not have
test('files written from scratch match today\'s', async () => {
  const root = temp();
  const res = await pull(full(), root);
  assert.equal(res.code, 0, res.out);
  const loose = ['src/i18n/catalog/en.json', 'src/i18n/catalog/ko.json', 'src/i18n/guide/fr.json', 'src/data/site.json'];
  for (const f of SECTION_FILES) {
    if (!loose.includes(f)) assert.equal(text(root, f), text(REPO, f), f);
    else if (f !== 'src/data/site.json') assert.deepEqual(data(root, f), data(REPO, f), f);
  }
  const before = contents(root);
  assert.match((await pull(full(), root)).out, /nothing changed/);
  assert.deepEqual(contents(root), before);
});

test('site.json keeps its layout and its other keys', async () => {
  const root = seedRoot(temp());
  const x = full();
  x.site.phone = `${x.site.phone}0`;
  x.site.currencies = ['GBP', 'EUR', 'USD'];
  x.site.imagesDefault = 'illustration';
  const res = await pull(x, root);
  assert.equal(res.code, 0, res.out);
  const was = data(REPO, 'src/data/site.json');
  const expected = text(REPO, 'src/data/site.json')
    .replace(`"phone": "${was.phone}"`, `"phone": "${x.site.phone}"`)
    .replace(/"available": \[[^\]]+\]/, '"available": ["EUR", "GBP", "USD"]')
    .replace('"ko": "KRW"', '"ko": "EUR"')
    .replace('"images": { "default": "photo" }', '"images": { "default": "illustration" }');
  assert.equal(text(root, 'src/data/site.json'), expected);
});

test('texts: edits and new keys keep the order, empty translations are left out', async () => {
  const root = seedRoot(temp());
  const x = full();
  const reversed = (o) => Object.fromEntries(Object.entries(o).reverse());
  x.ui.it = reversed({ ...x.ui.it, 'nav.newEntry': 'Nuovo' });
  x.ui.en['nav.products'] = '';
  x.ui.fr = reversed({ ...x.ui.fr, 'nav.company': 'X' });
  const [first] = Object.keys(x.translations.catalog.de);
  x.translations.catalog.de[first] = '';
  const res = await pull(x, root);
  assert.equal(res.code, 0, res.out);
  const nav = (r, l) => Object.keys(data(r, `src/i18n/ui/${l}.json`).nav);
  assert.deepEqual(nav(root, 'it'), [...nav(REPO, 'it'), 'newEntry']);
  assert.deepEqual(nav(root, 'en'), nav(REPO, 'en').filter((k) => k !== 'products'));
  assert.equal(text(root, 'src/i18n/ui/fr.json'), text(REPO, 'src/i18n/ui/fr.json').replace(`"company": ${JSON.stringify(data(REPO, 'src/i18n/ui/fr.json').nav.company)}`, '"company": "X"'));
  assert.deepEqual(Object.keys(data(root, 'src/i18n/catalog/de.json')), Object.keys(data(REPO, 'src/i18n/catalog/de.json')).filter((k) => k !== first));
  assert.equal(data(root, 'src/i18n/ui/it.json').terms.note, '');
});

test('testimonials are written with empty texts left out', async () => {
  const root = seedRoot(temp());
  const x = full();
  // the site's own company name stands in for a quote: no invented customers
  const name = x.site.name;
  x.testimonials = [{ quote: { en: name, it: name, fr: '' }, author: name, role: { it: '' } }];
  const res = await pull(x, root);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(data(root, 'src/data/testimonials.json'), [{ quote: { it: name, en: name }, author: name }]);
});

test('a section that is absent leaves its files alone', async () => {
  const root = seedRoot(temp());
  for (const f of SECTION_FILES) writeFileSync(join(root, f), `${text(root, f)}\n`);
  const before = contents(root);
  const res = await pull(exportFromRepo(), root);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(contents(root), before);
});

const firstKey = (o, test) => Object.keys(o).find((k) => test(o[k]));
const emptied = (x) => {
  const it = Object.fromEntries(Object.keys(x.ui.it).map((k, i) => [k, i % 3 === 0 ? '' : x.ui.it[k]]));
  x.ui = { it };
};
const refusals = {
  'missing Italian key': [(x) => { delete x.ui.it['nav.products']; }, /Italian: 1 text\(s\).*nav\.products/s],
  'placeholder mismatch': [(x) => { const k = firstKey(x.ui.it, (v) => v.includes('{')); x.ui.de[k] = 'ohne'; }, /\{braces\}/],
  'bad currency': [(x) => { x.site.currencies = ['EUR', 'euro']; }, /not a currency code/],
  'malformed materials row': [(x) => { x.materials.mechanical[0].values.pop(); }, /has 7 values for 8 materials/],
  'bad material rating': [(x) => { x.materials.resistance[0].values[0] = 'Z'; }, /not a rating/],
  'bad guide rating': [(x) => { x.guide[0].viton = 'D'; }, /not a rating/],
  'semicolon in a fluid': [(x) => { x.guide[0].fluid += '; x'; }, /semicolon/],
  'quote without Italian': [(x) => { x.testimonials = [{ quote: { en: 'x' }, author: 'x' }]; }, /at least the Italian/],
  'unknown language': [(x) => { x.ui.xx = {}; }, /unknown language/],
  'shrunk interface texts': [emptied, /Italian interface texts.*--allow-shrink/s],
  'shrunk guide': [(x) => { x.guide = x.guide.slice(0, 200); }, /fluids in the elastomer guide.*--allow-shrink/s],
};
for (const [name, [breakIt, message]] of Object.entries(refusals)) {
  test(`refuses: ${name}`, async () => {
    const root = seedRoot(temp());
    const x = full();
    x.variants[0].price_eur += 1; // a good change elsewhere must not be written either
    breakIt(x);
    const before = [contents(root), text(root, 'src/data/variants.csv')];
    const res = await pull(x, root);
    assert.equal(res.code, 1, res.out);
    assert.match(res.out, message);
    assert.deepEqual([contents(root), text(root, 'src/data/variants.csv')], before);
  });
}

test('--allow-shrink accepts a shorter guide', async () => {
  const root = seedRoot(temp());
  const x = full();
  x.guide = x.guide.slice(0, 200);
  const res = await pull(x, root, '--allow-shrink');
  assert.equal(res.code, 0, res.out);
  assert.equal(text(root, 'src/data/elastomer-guide.csv').trim().split('\n').length, 201);
});

// pictures: copies of one of the repo's own, listed with their real size so nothing is downloaded
const picture = join(REPO, 'src/assets/products/guko.photo.draft.jpg');
const PICTURES = ['guko.illustration.draft.jpg', 'guko.photo.draft.jpg', 'tappo-haurio.photo.jpg', 'gone-product.photo.png', 'notes.txt', 'guko.sketch.jpg'];
function pictureRoot(managed) {
  const root = seedRoot(temp());
  const files = [...PICTURES.map((f) => `src/assets/products/${f}`), 'src/assets/site/hero.photo.jpg'];
  for (const f of files) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    copyFileSync(picture, join(root, f));
  }
  const x = full();
  const size = readFileSync(picture).length;
  x.images = [{ slug: 'guko', kind: 'photo', draft: true, id: 'a', name: 'g.jpg', mime: 'image/jpeg', size }];
  if (managed !== undefined) x.imagesManaged = managed;
  return { root, x, list: (dir) => readdirSync(join(root, 'src/assets', dir)).sort() };
}

test('imagesManaged removes exactly the unlisted product pictures', async () => {
  const { root, x, list } = pictureRoot(true);
  const res = await pull(x, root);
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /3 file\(s\) no longer in the sheet removed/);
  assert.deepEqual(list('products'), ['guko.photo.draft.jpg', 'guko.sketch.jpg', 'notes.txt']);
  assert.deepEqual(list('site'), ['hero.photo.jpg']);
  assert.match((await pull(x, root)).out, /nothing changed/);
});

for (const [name, managed, args] of [['the flag is absent', undefined, []], ['the flag is false', false, []], ['--no-images', true, ['--no-images']]]) {
  test(`no picture is removed when ${name}`, async () => {
    const { root, x, list } = pictureRoot(managed);
    const res = await pull(x, root, ...args);
    assert.equal(res.code, 0, res.out);
    assert.deepEqual(list('products'), [...PICTURES].sort());
  });
}

test('the workflow commits every path the pull writes, and only data', () => {
  const step = text(REPO, '.github/workflows/deploy-pages.yml').match(/git add -A -- \\\n([\s\S]*?)\n +if git diff/)[1];
  const paths = step.split(/[\s\\]+/).filter(Boolean);
  const written = [...SECTION_FILES, 'src/data/variants.csv', 'src/data/pricing.json', 'src/data/shipping.json', 'src/data/sheet-images.json', 'src/content/products/x.yaml', 'src/assets/products/x.photo.jpg'];
  for (const f of written) assert.ok(paths.some((p) => f === p || f.startsWith(`${p}/`)), `${f} is not committed`);
  for (const p of paths) assert.ok(written.some((f) => f === p || f.startsWith(`${p}/`)), `${p} is not written by the pull`);
});

test('a currency the ECB feed does not carry is named', () => {
  const feed = parseFeed("<Cube time='2026-01-02'><Cube currency='GBP' rate='0.8'/></Cube>");
  assert.deepEqual(pickRates(feed, ['GBP']), { GBP: 0.8 });
  assert.throws(() => pickRates(feed, ['GBP', 'XYZ']), /no rate for XYZ/);
  assert.throws(() => pickRates(parseFeed('<html>'), ['GBP']), /could not read/);
});
