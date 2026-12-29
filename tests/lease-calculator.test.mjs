import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/new-version-lease-v1.js';

const {cap, rentFor, depositFor, raised, protection} = globalThis.JSLeaseCalculatorV1;

test('a deposit and a rent change into each other at the yearly rate', () => {
  // 1,000만원 more at 12% a year is 10만원 less a month.
  assert.equal(rentFor(2000, 130, 3000, 12), 120);
  assert.equal(rentFor(3000, 100, 1000, 12), 120);
  assert.equal(depositFor(2000, 130, 120, 12), 3000);
  // 전세 2억 into a deposit of 5,000만원, and back.
  assert.equal(rentFor(20000, 0, 5000, 5.25), 65.625);
  assert.equal(depositFor(5000, 65.625, 0, 5.25), 20000);
  assert.equal(depositFor(5000, 60, 0, 0), null);
  for (const rate of [3, 5.25, 7.3, 12]) for (const next of [0, 1234, 9000]) assert.ok(Math.abs(depositFor(4000, 55, rentFor(4000, 55, next, rate), rate) - next) < 0.05);
});

test('the highest rate follows the base rate of the Bank of Korea', () => {
  assert.deepEqual([cap('home', 3.25), cap('home', 2.5), cap('home', 9)], [5.25, 4.5, 10]);
  assert.deepEqual([cap('shop', 3.25), cap('shop', 2.5), cap('shop', 1)], [12, 11.25, 4.5]);
});

test('a renewal raises both amounts by the same part', () => {
  assert.deepEqual([raised(3000, 5), raised(130, 5), raised(0, 5), raised(3000, 0)], [3150, 136.5, 0, 3000]);
});

test('the protection of a shop counts the rent a hundred times, the one of a home only the deposit', () => {
  const read = (...all) => { const {sum, over, first} = protection(...all); return [sum, over, first]; };
  assert.deepEqual(read('shop', 'daejeon', 5000, 490), [54000, false, 0]);
  assert.deepEqual(read('shop', 'daejeon', 5000, 491), [54100, true, 0]);
  assert.deepEqual(read('shop', 'other', 7000, 301), [37100, true, 0]);
  // A small deposit comes before other claims, never more than was paid.
  assert.deepEqual(read('shop', 'daejeon', 800, 30), [3800, false, 800]);
  assert.deepEqual(read('shop', 'daejeon', 1500, 23), [3800, false, 1300]);
  assert.deepEqual(read('shop', 'sejong', 1500, 23), [3800, false, 0]);
  assert.deepEqual(read('home', 'daejeon', 8500, 200), [8500, false, 2800]);
  assert.deepEqual(read('home', 'daejeon', 8501, 0), [8501, false, 0]);
  assert.deepEqual(read('home', 'sejong', 14500, 0), [14500, false, 4800]);
  assert.deepEqual(read('home', 'other', 2000, 40), [2000, false, 2000]);
});
