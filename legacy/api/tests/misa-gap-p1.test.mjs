import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeferredRevenueSchedule,
  computeDeferredRevenueRecognition,
  computeElevenPointAuditReport,
  computeInvoiceClearingCandidates,
  scanRiskySupplierExposure,
} from '../misaGapP1Engine.mjs';

test('buildDeferredRevenueSchedule and computeDeferredRevenueRecognition preserve exact BigInt sum across TK 3387 -> 511', () => {
  const sched = buildDeferredRevenueSchedule({
    totalAmount: 10_000_000,
    months: 3,
    startPeriod: '2026-10',
  });
  assert.equal(sched.schedule.length, 3);
  assert.equal(
    sched.schedule.reduce((s, r) => s + r.plannedAmount, 0),
    10_000_000,
  );
  assert.equal(sched.schedule[0].plannedAmount, 3_333_333);
  assert.equal(sched.schedule[2].plannedAmount, 3_333_334);

  const rec1 = computeDeferredRevenueRecognition({
    item: { ...sched, recognizedAmount: 0, deferredAccount: '3387', revenueAccount: '5113' },
    period: '2026-10',
  });
  assert.equal(rec1.amount, 3_333_333);
  assert.equal(rec1.nextRemainingAmount, 6_666_667);
  assert.equal(rec1.lines[0].account, '3387');
  assert.equal(rec1.lines[1].account, '5113');
});

test('computeInvoiceClearingCandidates filters remaining unpaid invoices and unallocated cash vouchers accurately', () => {
  const res = computeInvoiceClearingCandidates({
    side: 'receivable',
    documents: [
      { key: 'd1', documentType: 'sale', code: 'BH-01', amount: 1000000, paidAmount: 400000, status: 'Đang theo dõi', documentDate: '2026-12-01', dueDate: '2026-12-15', partnerName: 'Khách A' },
      { key: 'd2', documentType: 'sale', code: 'BH-02', amount: 500000, paidAmount: 500000, status: 'Hoàn thành', documentDate: '2026-12-02' },
    ],
    cashVouchers: [
      { id: 'c1', type: 'Thu', code: 'PT-01', amount: 1000000, status: 'Hoàn thành', transaction_date: '2026-12-05', recipient_or_payer: 'Khách A' },
    ],
    clearings: [{ cashVoucherId: 'c1', amount: 400000 }],
  });
  assert.equal(res.unpaidInvoices.length, 1);
  assert.equal(res.unpaidInvoices[0].remainingAmount, 600000);
  assert.equal(res.availableVouchers.length, 1);
  assert.equal(res.availableVouchers[0].availableAmount, 600000);
});

test('scanRiskySupplierExposure and computeElevenPointAuditReport detect real tax and ledger issues', () => {
  const exposure = scanRiskySupplierExposure({
    riskyList: [{ supplierName: 'Công ty X', taxCode: '0109999999', riskLevel: 'Cao', reason: 'Ngừng hoạt động' }],
    documents: [{ key: 'p1', documentType: 'purchase', code: 'MH-01', partnerName: 'Công ty X', taxCode: '0109999999', amount: 12000000, vatAmount: 1000000, documentDate: '2026-12-01' }],
    inputEInvoices: [],
  });
  assert.equal(exposure.matchedCount, 1);
  assert.equal(exposure.totalVatAtRiskVnd, 1000000);

  const audit = computeElevenPointAuditReport({
    from: '2026-01-01',
    to: '2026-12-31',
    glEntries: [
      { key: 'g1', voucherCode: 'CT-01', entryDate: '2026-12-01', status: 'Đã ghi sổ cái', lines: [{ account: '1121', debit: 1000000, credit: 0 }, { account: '5113', debit: 0, credit: 1000000 }] },
    ],
    inputEInvoices: [
      { invoiceSeries: '1C26TAA', invoiceNumber: '12', invoiceDate: '2026-12-05', sellerName: 'NCC Y', totalAmount: 6000000, paymentMethod: 'Tiền mặt' },
    ],
  });
  assert.equal(audit.totals.totalGroups, 11);
  assert.equal(audit.groups[6].status, 'error'); // Group 7: >=5M cash input invoice
  assert.equal(audit.groups[10].status, 'warn'); // Group 11: unclosed 5113
});
