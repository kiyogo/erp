import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregatePendingPurchaseItems, filterPurchaseRequests, purchaseRequestSummary } from '../src/modules/finance/purchaseRequestRules.ts';

const requests = [
  {
    key: 'YCMS-2026-0001', requestNumber: 'YCMS-2026-0001', requestDate: '2026-10-28',
    departmentName: 'Công nghệ', requester: 'Nguyễn An', deliveryDeadline: '2026-11-10', purpose: 'Thay máy tính',
    status: 'Chờ xác định nhà cung cấp', supplierName: '',
    items: [
      { itemName: 'Máy tính', unit: 'Bộ', quantity: 2, estimatedUnitPrice: 1000, lineTotal: 2000 },
      { itemName: 'Bàn phím', unit: 'Cái', quantity: 2, estimatedUnitPrice: 100, lineTotal: 200 },
    ],
  },
  {
    key: 'YCMS-2025-0001', requestNumber: 'YCMS-2025-0001', requestDate: '2025-05-02',
    departmentName: 'Công nghệ', requester: 'Trần Bình', deliveryDeadline: '2025-05-20', purpose: 'Nâng cấp thiết bị',
    status: 'Đã xác định nhà cung cấp', supplierName: 'Công ty Thiết bị',
    items: [{ itemName: 'Máy tính', unit: 'Bộ', quantity: 3, estimatedUnitPrice: 900, lineTotal: 2700 }],
  },
];

test('purchase request filters match year, status, purpose, supplier and item text', () => {
  assert.deepEqual(filterPurchaseRequests(requests, { year: '2026', status: 'Chờ xác định nhà cung cấp' }).map((item) => item.key), ['YCMS-2026-0001']);
  assert.deepEqual(filterPurchaseRequests(requests, { query: 'thiết bị' }).map((item) => item.key), ['YCMS-2025-0001']);
  assert.deepEqual(filterPurchaseRequests(requests, { query: 'bàn phím' }).map((item) => item.key), ['YCMS-2026-0001']);
  assert.equal(filterPurchaseRequests(requests, { year: '2024' }).length, 0);
});

test('purchase request aggregation combines only pending matching item and unit pairs', () => {
  const result = aggregatePendingPurchaseItems(requests);
  assert.deepEqual(result, [
    { itemName: 'Bàn phím', unit: 'Cái', quantity: 2, estimatedTotal: 200n, requestCount: 1 },
    { itemName: 'Máy tính', unit: 'Bộ', quantity: 2, estimatedTotal: 2000n, requestCount: 1 },
  ]);
});

test('purchase filters use stable identities and the same rows for totals, details and delivery search', () => {
  const rows = [
    { ...requests[0], departmentKey: 'd1', requesterId: 'u1', deliveryLocation: 'Kho nhận hàng', estimatedTotal: 2200 },
    { ...requests[1], departmentKey: 'd2', requesterId: 'u2', requester: requests[0].requester, estimatedTotal: 2700 },
  ];
  assert.deepEqual(filterPurchaseRequests(rows, { requesterId: 'u2' }), [rows[1]]);
  assert.deepEqual(filterPurchaseRequests(rows, { departmentKey: 'd1', requesterId: 'u2' }), []);
  const filtered = filterPurchaseRequests(rows, { departmentKey: 'd1', requesterId: 'u1', query: 'KHO NHẬN', year: '2026' });
  assert.deepEqual(filtered, [rows[0]]);
  assert.deepEqual(purchaseRequestSummary(filtered), { pendingCount: 1, selectedCount: 0, estimatedAmount: 2200n });
  assert.deepEqual(purchaseRequestSummary([]), { pendingCount: 0, selectedCount: 0, estimatedAmount: 0n });
  assert.deepEqual(purchaseRequestSummary(rows), { pendingCount: 1, selectedCount: 1, estimatedAmount: 4900n });
  assert.equal(purchaseRequestSummary([{ ...rows[0], estimatedTotal: Number.MAX_SAFE_INTEGER }, rows[1]]).estimatedAmount, 9007199254743691n);
});
