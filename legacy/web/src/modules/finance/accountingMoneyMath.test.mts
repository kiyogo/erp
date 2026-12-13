import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateAmountBigInt,
  computeLineAmountBigInt,
  parseAccountingShorthand,
  splitVatFromGrossBigInt,
  sumMoneyBigInt,
} from './accountingMoneyMath.ts';

test('parseAccountingShorthand parses Vietnamese money units and safe expressions', () => {
  assert.equal(parseAccountingShorthand('15tr'), 15_000_000);
  assert.equal(parseAccountingShorthand('1.5tr'), 1_500_000);
  assert.equal(parseAccountingShorthand('2,5 triệu'), 2_500_000);
  assert.equal(parseAccountingShorthand('250k'), 250_000);
  assert.equal(parseAccountingShorthand('1.2ty'), 1_200_000_000);
  assert.equal(parseAccountingShorthand('1.250.000'), 1_250_000);
  assert.equal(parseAccountingShorthand('100*1.1'), 110);
  assert.equal(parseAccountingShorthand('15tr + 250k'), 15_250_000);
  assert.equal(parseAccountingShorthand('(100k + 50k) * 2'), 300_000);
  assert.equal(parseAccountingShorthand('100/0'), null);
  assert.equal(parseAccountingShorthand('not-a-number'), null);
});

test('allocateAmountBigInt preserves exact sum with zero rounding drift', () => {
  const shares = allocateAmountBigInt(1_000_000n, [1n, 1n, 1n]);
  assert.deepEqual(shares, [333_334n, 333_333n, 333_333n]);
  assert.equal(sumMoneyBigInt(shares), 1_000_000n);

  const weighted = allocateAmountBigInt(100n, [2n, 3n, 5n]);
  assert.deepEqual(weighted, [20n, 30n, 50n]);
});

test('computeLineAmountBigInt and splitVatFromGrossBigInt avoid float drift', () => {
  const line = computeLineAmountBigInt({ quantity: '3.333', unitPrice: '100000', discount: '300' });
  assert.equal(line, 333_000n);

  const split = splitVatFromGrossBigInt(10_000n, 8);
  assert.equal(split.net + split.vat, 10_000n);
  assert.equal(split.net, 9_259n);
  assert.equal(split.vat, 741n);
});
