import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiersFor, unitPrice, breaks, convert, checkPricing } from '../../src/lib/pricing.ts';

const row = (product, code, minQty, discountPct, priceEur) => ({ product, code, minQty, discountPct, ...(priceEur === undefined ? {} : { priceEur }) });
const tiers = [
  row('*', '', 50, 10), row('*', '', 10, 5), row('*', '', 100, 15), // out of order on purpose
  row('tubing', '', 20, 8),
  row('tubing', '010305', 30, 12),
  row('fixed', '', 10, 50, 7.5),
  row('optout', '', 1, 0),
];
const price = (product, code, qty, base = 9.99) => unitPrice(base, qty, tiersFor(tiers, product, code));

test('default scope, sorted', () => {
  assert.deepEqual(tiersFor(tiers, 'other', 'x').map((r) => r.minQty), [10, 50, 100]);
  assert.equal(price('other', 'x', 10), 9.49);
  assert.equal(price('other', 'x', 50), 8.99);
  assert.equal(price('other', 'x', 1000), 8.49);
});
test('product rows replace the default', () => {
  assert.equal(price('tubing', 'zzz', 10), 9.99); // the default 10+ no longer applies
  assert.equal(price('tubing', 'zzz', 100), 9.19);
});
test('code rows replace the product rows', () => {
  assert.equal(price('tubing', '010305', 20), 9.99);
  assert.equal(price('tubing', '010305', 30), 8.79);
});
test('a fixed price beats the percentage', () => assert.equal(price('fixed', 'x', 10), 7.5));
test('below the first break', () => assert.equal(price('other', 'x', 9), 9.99));
test('opt-out row', () => {
  assert.equal(price('optout', 'x', 500), 9.99);
  assert.deepEqual(breaks(9.99, tiersFor(tiers, 'optout', 'x')), []);
});
test('rounding to cents', () => {
  assert.equal(unitPrice(1.005, 1, [row('*', '', 1, 0)]), 1.01);
  assert.equal(unitPrice(0.1, 10, tiersFor(tiers, 'other', 'x')), 0.1);
});
test('no base price', () => {
  assert.equal(price('fixed', 'x', 10, null), null);
  assert.equal(unitPrice(undefined, 10, tiers), undefined);
  assert.deepEqual(breaks(undefined, tiers), []);
});
test('no rows at all', () => assert.equal(unitPrice(9.99, 100, []), 9.99));
test('currency markup', () => {
  assert.equal(convert(10, 2), 20);
  assert.equal(convert(10, 2, 3), 20.6);
});
test('bad rows are refused', () => {
  const ok = { test: true, minimumEur: 60, fxMarkupPct: 0, tiers };
  const items = [{ product: 'tubing', code: '010305' }];
  const products = ['tubing', 'fixed', 'optout'];
  const check = (p) => checkPricing(p, products, items);
  check(ok);
  const bad = (r, message) => assert.throws(() => check({ ...ok, tiers: [r] }), message);
  bad(row('nope', '', 10, 5), /unknown product/);
  bad(row('*', '999', 10, 5), /unknown code/);
  bad(row('fixed', '010305', 10, 5), /belongs to product "tubing"/);
  bad(row('*', '', 0, 5), /minQty/);
  bad(row('*', '', 10, 100), /discountPct/);
  bad(row('*', '', 10, null), /needs/);
  bad(row('*', '', 10, 5, -1), /priceEur/);
  assert.throws(() => check({ ...ok, tiers: [row('*', '', 10, 5), row('*', '', 10, 6)] }), /twice/);
  assert.throws(() => check({ ...ok, fxMarkupPct: -1 }), /fxMarkupPct/);
});
