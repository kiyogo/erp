import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOUCHER_NUMBERING_RULES,
  RequestKeyIdempotencyGuard,
  buildBatchRenumberPreview,
  buildVoucherTrashRecord,
  formatVoucherNumber,
  mergeVoucherNumberingRules,
} from '../voucherControlEngine.mjs';

test('DEFAULT_VOUCHER_NUMBERING_RULES covers 30 voucher types and locks HDBR to e-invoice series', () => {
  assert.equal(DEFAULT_VOUCHER_NUMBERING_RULES.length, 30);
  const hdbr = DEFAULT_VOUCHER_NUMBERING_RULES.find((r) => r.code === 'HDBR');
  assert.equal(hdbr.lockedToEInvoice, true);
  const merged = mergeVoucherNumberingRules([{ code: 'HDBR', prefix: 'FAKE', digits: 4 }, { code: 'PT', prefix: 'PTH', digits: 5 }]);
  assert.equal(merged.find((r) => r.code === 'HDBR').prefix, 'HĐĐT');
  assert.equal(merged.find((r) => r.code === 'PT').prefix, 'PTH');
  assert.equal(formatVoucherNumber(merged.find((r) => r.code === 'PT'), 12, { year: '2026' }), 'PTH-2026-00012');
});

test('buildBatchRenumberPreview sorts chronologically and renumbers cleanly', () => {
  const rule = DEFAULT_VOUCHER_NUMBERING_RULES.find((r) => r.code === 'PT');
  const preview = buildBatchRenumberPreview({
    rule,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    startNumber: 5,
    records: [
      { id: '2', key: 'k2', date: '2026-12-10', voucherCode: 'PT-OLD-2', amount: 200000 },
      { id: '1', key: 'k1', date: '2026-12-02', voucherCode: 'PT-OLD-1', amount: 100000 },
      { id: '3', key: 'k3', date: '2026-11-28', voucherCode: 'PT-OUT', amount: 50000 },
    ],
  });
  assert.equal(preview.totalCount, 2);
  assert.equal(preview.items[0].id, '1');
  assert.equal(preview.items[0].newNumber, 'PT-2026-000005');
  assert.equal(preview.items[1].newNumber, 'PT-2026-000006');
  assert.equal(preview.nextSequenceAfter, 7);
});

test('buildVoucherTrashRecord sets 365-day retention preserving original voucherCode', () => {
  const rec = buildVoucherTrashRecord({
    id: 'tr-1',
    voucherType: 'PT',
    sourceScope: 'finance_cash_transactions',
    recordKey: 'k1',
    voucherCode: 'PT-2026-000009',
    entryDate: '2026-12-13',
    description: 'Thu tiền khách hàng',
    amount: 500000,
    payload: { voucherCode: 'PT-2026-000009' },
    deletedBy: 'Admin',
    deletedById: 'u1',
    reason: 'Nhập nhầm tài khoản',
    deletedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(rec.voucherCode, 'PT-2026-000009');
  assert.equal(rec.purgeAfter.slice(0, 10), '2027-12-13');
  assert.equal(rec.status, 'in_trash');
});

test('RequestKeyIdempotencyGuard blocks concurrent duplicates and replays completed 2xx responses', () => {
  const guard = new RequestKeyIdempotencyGuard(60_000, 100);
  const k = 'u1:POST:/finance/cash:req-abc';
  assert.equal(guard.check(k).state, 'proceed');
  assert.equal(guard.check(k).state, 'in_flight');
  guard.complete(k, 201, { id: 'created-1' });
  const replay = guard.check(k);
  assert.equal(replay.state, 'replay');
  assert.equal(replay.statusCode, 201);
  assert.equal(replay.payload.id, 'created-1');
});
