import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAssetRevaluationOrLeaseEntry,
  computeFourMethodInventoryValuation,
  computeFxOutflowRealizedGainLoss,
  convertUomQuantity,
  evaluateSalesPricePolicy,
} from '../misaGapP2Engine.mjs';

test('evaluateSalesPricePolicy applies highest-priority quantity tier within date window', () => {
  const res = evaluateSalesPricePolicy({
    policies: [
      { code: 'P1', name: 'Giá lẻ', sku: 'SP01', customerGroup: 'all', minQty: 1, fixedUnitPrice: 100000, discountPct: 0, priority: 1 },
      { code: 'P2', name: 'Giá sỉ VIP >=10', sku: 'SP01', customerGroup: 'VIP', minQty: 10, fixedUnitPrice: 100000, discountPct: 15, priority: 5, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' },
    ],
    sku: 'SP01',
    customerGroup: 'VIP',
    quantity: 12,
    asOfDate: '2026-12-10',
  });
  assert.equal(res.matched, true);
  assert.equal(res.policyCode, 'P2');
  assert.equal(res.netUnitPrice, 85000);
});

test('convertUomQuantity and computeFourMethodInventoryValuation compute all 4 methods cleanly', () => {
  assert.equal(convertUomQuantity({ quantity: 2, conversionRate: 24, direction: 'to_base' }), 48);
  const moves = [
    { date: '2026-12-01', ref: 'NK1', type: 'in', lotCode: 'L1', quantity: 10, unitCost: 100000 },
    { date: '2026-12-05', ref: 'NK2', type: 'in', lotCode: 'L2', quantity: 10, unitCost: 120000 },
    { date: '2026-12-10', ref: 'XK1', type: 'out', lotCode: 'L2', quantity: 5 },
  ];
  const fifo = computeFourMethodInventoryValuation({ method: 'fifo', movements: moves });
  const specific = computeFourMethodInventoryValuation({ method: 'specific', movements: moves });
  const moving = computeFourMethodInventoryValuation({ method: 'moving_average', movements: moves });
  const period = computeFourMethodInventoryValuation({ method: 'weighted_period', movements: moves });
  assert.equal(fifo.totalCogsVnd, 500000);
  assert.equal(specific.totalCogsVnd, 600000);
  assert.equal(moving.totalCogsVnd, 550000);
  assert.equal(period.totalCogsVnd, 550000);
});

test('computeFxOutflowRealizedGainLoss and computeAssetRevaluationOrLeaseEntry produce balanced GL entries', () => {
  const fx = computeFxOutflowRealizedGainLoss({
    account: '1122',
    currency: 'USD',
    openingForeign: 1000,
    openingVnd: 25_000_000,
    movements: [{ date: '2026-12-12', ref: 'UNC1', type: 'out', foreignAmount: 400, rate: 25500 }],
  });
  assert.equal(fx.totalGainVnd, 200_000);
  assert.equal(fx.endingForeign, 600);
  assert.equal(fx.endingVnd, 15_000_000);

  const lease = computeAssetRevaluationOrLeaseEntry({
    actionType: 'lease_to_owned',
    currentCost: 500_000_000,
    currentDepr: 300_000_000,
  });
  assert.equal(lease.lines.length, 4);
  assert.equal(lease.lines[0].account, '211');
  assert.equal(lease.lines[1].account, '212');
});
