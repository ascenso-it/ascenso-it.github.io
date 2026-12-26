import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, exportFromRepo, readCsv, readData, readProducts, seedRoot } from './fixtures/current.mjs';

const SCRIPT = join(REPO, 'scripts/sheet-pull.mjs');
// numbers compare by value (19.0 and 19 are the same size), product, code and texts stay as written
const rows = (root) => readCsv(root).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) =>
  [k, v === '' || ['product', 'code', 'group', 'label'].includes(k) ? v : Number(v)])));
const temp = () => mkdtempSync(join(tmpdir(), 'sheet-pull-'));

function run(args, endpoint = '') {
  return new Promise((done) => {
    const env = { ...process.env, PUBLIC_ORDER_ENDPOINT: endpoint, GITHUB_ACTIONS: '' };
    execFile(process.execPath, [SCRIPT, ...args], { env }, (err, stdout, stderr) => done({ code: err ? err.code : 0, out: stdout + stderr }));
  });
}
function exportFile(x) {
  const file = join(temp(), 'export.json');
  writeFileSync(file, JSON.stringify(x));
  return file;
}
/** every file under root with its content, to show that nothing was written */
const snapshot = (root) =>
  readdirSync(root, { recursive: true }).sort()
    .filter((f) => statSync(join(root, f)).isFile())
    .map((f) => [f, readFileSync(join(root, f), 'base64')]);

async function server(answer) {
  const s = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    // one redirect first, as apps script does
    if (url.pathname === '/exec') return res.writeHead(302, { location: `/out${url.search}` }).end();
    const body = answer(url.searchParams);
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}/exec`, close: () => s.close() };
}

test('round trip keeps the data, and a second pull changes nothing', async () => {
  const root = seedRoot(temp());
  const x = exportFromRepo();
  const from = exportFile(x);
  const first = await run(['--from', from, '--out', root]);
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(rows(root), rows(REPO));
  assert.deepEqual(readData(root, 'pricing.json'), readData(REPO, 'pricing.json'));
  assert.deepEqual(readData(root, 'shipping.json'), readData(REPO, 'shipping.json'));
  assert.deepEqual(readProducts(root), readProducts(REPO));
  assert.match(readFileSync(join(root, 'src/data/variants.csv'), 'utf8'), /^tubo-lattice;010305;/m);
  const second = await run(['--from', from, '--out', root]);
  assert.match(second.out, /nothing changed/);
});

test('an empty root is filled from the export, identical to the repo', async () => {
  const root = temp();
  const from = exportFile(exportFromRepo());
  const first = await run(['--from', from, '--out', root]);
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(rows(root), rows(REPO));
  assert.deepEqual(readData(root, 'pricing.json'), readData(REPO, 'pricing.json'));
  assert.deepEqual(readProducts(root), readProducts(REPO));
  // about, source and checked come from the existing file, so a new root has none
  const { about, source, checked, ...rest } = readData(REPO, 'shipping.json');
  assert.deepEqual(readData(root, 'shipping.json'), rest);
  const before = snapshot(root);
  assert.match((await run(['--from', from, '--out', root])).out, /nothing changed/);
  assert.deepEqual(snapshot(root), before);
});

test('text that needs quoting survives, and empty fields are left out', async () => {
  const root = seedRoot(temp());
  const x = exportFromRepo();
  x.variants[0].label = `${x.products[0].name}; "${x.variants[0].code}"`;
  x.products[0] = { ...x.products[0], summary: '', features: [`${x.products[0].name}: #1 \u0085 \u2028 "x"\ny`], todo: [] };
  const res = await run(['--from', exportFile(x), '--out', root]);
  assert.equal(res.code, 0, res.out);
  const p = readProducts(root)[x.products[0].slug];
  assert.deepEqual(p.features, x.products[0].features);
  assert.ok(!('summary' in p) && !('todo' in p));
  const { parseCsv } = await import('../../src/lib/csv.ts');
  assert.equal(parseCsv(readFileSync(join(root, 'src/data/variants.csv'), 'utf8'))[0].label, x.variants[0].label);
});

test('dry run reports and writes nothing', async () => {
  const root = seedRoot(temp());
  const x = exportFromRepo();
  x.variants[0].price_eur += 1;
  const before = snapshot(root);
  const res = await run(['--from', exportFile(x), '--out', root, '--dry-run']);
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /would change[^]*codes: \d+ changed/);
  assert.deepEqual(snapshot(root), before);
});

const refusals = {
  'duplicate code': [(x) => { x.variants[1].code = x.variants[0].code; }, /appears twice/],
  'numeric code': [(x) => { x.variants[0].code = Number(x.variants[0].code); }, /leading zeros/],
  'unknown product': [(x) => { x.variants[0].product = `${x.variants[0].product}-x`; }, /unknown product/],
  'unsafe slug': [(x) => { x.products[0].slug = `../${x.products[0].slug}`; }, /slug must be/],
  'unknown family': [(x) => { x.products[0].family = 'other'; }, /unknown family/],
  'missing related product': [(x) => { x.products[0].related = ['nothing-here']; }, /does not exist/],
  'negative price': [(x) => { x.variants[0].price_eur = -1; }, /0 or more/],
  'missing zone': [(x) => { const z = x.shipping.countries[0].zone; x.shipping.rates = x.shipping.rates.filter((r) => r.zone !== z); }, /has no rates/],
  'weights not rising': [(x) => { x.shipping.rates[1].upToKg = x.shipping.rates[0].upToKg; }, /weights must rise/],
  'unknown speed': [(x) => { x.shipping.rates[0].service = 'drone'; }, /not listed under services/],
  'bad discount': [(x) => { x.tiers[0].discountPct = 120; }, /percentage/],
  'wrong version': [(x) => { x.version = 2; }, /version 2/],
  'half-filled codes': [(x) => { x.variants = x.variants.slice(0, Math.floor(x.variants.length / 2)); x.tiers = []; }, /--allow-shrink/],
  'half-filled products': [(x) => {
    x.products = x.products.slice(0, 20).map((p) => ({ ...p, related: [] }));
    const keep = new Set(x.products.map((p) => p.slug));
    x.variants = x.variants.filter((v) => keep.has(v.product));
    x.tiers = [];
  }, /of the 35 products/],
};
for (const [name, [breakIt, message]] of Object.entries(refusals)) {
  test(`refuses: ${name}`, async () => {
    const root = seedRoot(temp());
    const x = exportFromRepo();
    breakIt(x);
    const before = snapshot(root);
    const res = await run(['--from', exportFile(x), '--out', root]);
    assert.equal(res.code, 1, res.out);
    assert.match(res.out, message);
    assert.deepEqual(snapshot(root), before);
  });
}

test('--allow-shrink removes products that are gone', async () => {
  const root = seedRoot(temp());
  const x = exportFromRepo();
  x.products = x.products.slice(0, 20).map((p) => ({ ...p, related: [] }));
  const keep = new Set(x.products.map((p) => p.slug));
  x.variants = x.variants.filter((v) => keep.has(v.product));
  x.tiers = [];
  const res = await run(['--from', exportFile(x), '--out', root, '--allow-shrink']);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(Object.keys(readProducts(root)), [...keep]);
});

test('a sheet that is not set up or not reachable exits 0 and writes nothing', async () => {
  const root = seedRoot(temp());
  const before = snapshot(root);
  const none = await run(['--out', root]);
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /no web app address/);
  for (const answer of [{ ok: false, error: 'not_configured' }, { ok: true, service: 'ascenso-requests' }, '<html>error</html>']) {
    const s = await server(() => answer);
    const res = await run(['--out', root], s.url);
    s.close();
    assert.equal(res.code, 0, res.out);
    assert.match(res.out, /keeping the committed files/);
  }
  const down = await run(['--out', root], 'http://127.0.0.1:1/exec');
  assert.equal(down.code, 0, down.out);
  assert.deepEqual(snapshot(root), before);
});

// images: a stand-in web app serving one of the repo's own pictures
const slug = 'tappo-haurio';
const picture = readFileSync(join(REPO, 'src/assets/products/guko.photo.draft.jpg'));
function imageSetup(entry = {}, reply = {}) {
  const root = seedRoot(temp());
  const dir = join(root, 'src/assets/products');
  mkdirSync(dir, { recursive: true });
  for (const kind of ['photo', 'illustration']) copyFileSync(join(REPO, `src/assets/products/${slug}.${kind}.draft.jpg`), join(dir, `${slug}.${kind}.draft.jpg`));
  const x = exportFromRepo();
  x.images = [{ slug, kind: 'photo', draft: false, id: 'abc_123', name: 'haurio.jpg', mime: 'image/jpeg', size: picture.length, ...entry }];
  const answer = (q) => {
    if (q.get('q') === 'export') return x;
    if (q.get('id') !== 'abc_123') return { ok: false, error: 'unknown_file' };
    return { ok: true, name: '../../evil.jpg', mime: 'image/jpeg', size: picture.length, base64: picture.toString('base64'), ...reply };
  };
  return { root, dir, answer };
}

test('a new image is saved under its own name and replaces the draft of the same kind', async () => {
  const { root, dir, answer } = imageSetup();
  const s = await server(answer);
  const res = await run(['--out', root], s.url);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(readdirSync(dir).sort(), [`${slug}.illustration.draft.jpg`, `${slug}.photo.jpg`]);
  assert.deepEqual(readFileSync(join(dir, `${slug}.photo.jpg`)), picture);
  const again = await run(['--out', root], s.url);
  s.close();
  assert.match(again.out, /nothing changed/);
});

test('--no-images leaves pictures alone', async () => {
  const { root, dir, answer } = imageSetup();
  const before = readdirSync(dir).sort();
  const res = await run(['--out', root, '--no-images', '--from', exportFile(answer(new URLSearchParams('q=export')))]);
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(readdirSync(dir).sort(), before);
});

const badImages = {
  'id the web app does not know': [{ id: 'other' }, {}, /refused file id other/],
  'malformed id': [{ id: '../x' }, {}, /not a Drive file id/],
  'listed size over the cap': [{ size: 16 * 1024 * 1024 }, {}, /15 MB/],
  'answer over the cap': [{}, { base64: Buffer.alloc(15 * 1024 * 1024 + 1).toString('base64') }, /15 MB/],
  'size differs': [{}, { base64: picture.subarray(0, 100).toString('base64') }, /got 100 bytes/],
  'wrong mime in the answer': [{}, { mime: 'text/html' }, /expected image\/jpeg/],
  'listed mime not accepted': [{ mime: 'image/svg+xml' }, {}, /not accepted/],
  'content is not a picture': [{ size: 5 }, { base64: Buffer.from('<svg>').toString('base64') }, /not a JPG picture/],
  'unknown product': [{ slug: 'nothing-here' }, {}, /unknown product/],
  'unknown kind': [{ kind: '../photo' }, {}, /photo or illustration/],
};
for (const [name, [entry, reply, message]] of Object.entries(badImages)) {
  test(`refuses an image: ${name}`, async () => {
    const { root, answer } = imageSetup(entry, reply);
    const s = await server(answer);
    const before = snapshot(root);
    const res = await run(['--out', root], s.url);
    s.close();
    assert.equal(res.code, 1, res.out);
    assert.match(res.out, message);
    assert.deepEqual(snapshot(root), before);
  });
}

test('a picture swapped in Drive under the same name and size is downloaded again', async () => {
  const { root, dir, answer } = imageSetup({ updated: 5000 });
  const record = () => JSON.parse(readFileSync(join(root, 'src/data/sheet-images.json'), 'utf8'));
  const x = answer(new URLSearchParams('q=export'));
  // same number of bytes, other content: only the Drive file's time (or id) can tell
  let bytes = picture;
  const other = Buffer.from(picture);
  other[other.length - 1] ^= 0xff;
  const s = await server((q) => (q.get('q') === 'export' ? x : { ...answer(q), base64: bytes.toString('base64') }));
  const pull = async () => { const res = await run(['--out', root], s.url); assert.equal(res.code, 0, res.out); return res.out; };
  await pull();
  assert.deepEqual(record(), { [`${slug}.photo`]: { id: 'abc_123', size: picture.length, updated: 5000 } });
  assert.match(await pull(), /nothing changed/);
  // a new version of the same Drive file
  bytes = other;
  x.images[0].updated = 9000;
  assert.match(await pull(), /images: 1 saved/);
  assert.deepEqual(readFileSync(join(dir, `${slug}.photo.jpg`)), other);
  assert.equal(record()[`${slug}.photo`].updated, 9000);
  assert.match(await pull(), /nothing changed/);
  // another Drive file under the same name
  bytes = picture;
  x.images[0].id = 'def_456';
  const s2 = await server((q) => (q.get('q') === 'export' ? x : { ok: true, mime: 'image/jpeg', size: picture.length, base64: picture.toString('base64') }));
  const res = await run(['--out', root], s2.url);
  s.close();
  s2.close();
  assert.equal(res.code, 0, res.out);
  assert.deepEqual(readFileSync(join(dir, `${slug}.photo.jpg`)), picture);
  assert.equal(record()[`${slug}.photo`].id, 'def_456');
});

test('a script that sends no times for pictures keeps working, and writes no record', async () => {
  const { root, answer } = imageSetup();
  const s = await server(answer);
  const res = await run(['--out', root], s.url);
  s.close();
  assert.equal(res.code, 0, res.out);
  assert.equal(existsSync(join(root, 'src/data/sheet-images.json')), false);
});

test('refuses an image whose time of the last change is not a time', async () => {
  const { root, answer } = imageSetup({ updated: 'ieri' });
  const res = await run(['--out', root, '--from', exportFile(answer(new URLSearchParams('q=export')))]);
  assert.equal(res.code, 1);
  assert.match(res.out, /time of the last change/);
});
