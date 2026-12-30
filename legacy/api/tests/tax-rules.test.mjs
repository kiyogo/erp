import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citRate, ledgerProfit, lateInterest, nextWorkingDay, taxFilingDeadline, vatNonCashThreshold, vatSummary } from '../taxRules.mjs';

test('hạn nộp theo kỳ: GTGT tháng ngày 20, quý ngày cuối tháng đầu quý sau, chuyển sang ngày làm việc kế tiếp', () => {
  const deadline = (taxType, periodEnd, filingMethod = '') => taxFilingDeadline({ taxType, filingMethod, periodEnd }).deadline;
  assert.equal(deadline('Thuế GTGT', '2026-10-31', 'Tháng'), '2026-11-20');
  assert.equal(deadline('Thuế GTGT', '2026-11-30', 'Tháng'), '2026-12-21', '20/12/2026 là chủ nhật');
  assert.equal(deadline('Thuế GTGT', '2026-09-30', 'Quý'), '2026-11-02', '31/10/2026 là thứ bảy');
  assert.throws(() => deadline('Thuế GTGT', '2026-09-30'), /Tháng hoặc Quý/);
  assert.equal(nextWorkingDay('2026-07-31'), '2026-07-31');
});

test('hạn tạm nộp TNDN quý thay đổi từ 01/07/2026, quyết toán năm theo tháng thứ ba', () => {
  const deadline = (taxType, periodEnd) => taxFilingDeadline({ taxType, filingMethod: '', periodEnd }).deadline;
  assert.equal(deadline('Thuế TNDN tạm tính', '2026-03-31'), '2026-05-04', 'trước 01/07/2026: ngày thứ 30, 30/4 và 01/5 là ngày lễ nên dời sang thứ hai 04/5');
  assert.equal(deadline('Thuế TNDN tạm tính', '2026-06-30'), '2026-07-31', 'từ 01/07/2026: ngày cuối tháng');
  assert.equal(deadline('Thuế TNDN tạm tính', '2026-12-31'), '2027-02-01', '31/01/2027 là chủ nhật');
  assert.equal(deadline('Quyết toán thuế TNDN', '2025-12-31'), '2026-03-31');
  assert.equal(deadline('Quyết toán thuế TNDN', '2026-12-31'), '2027-03-31');
  assert.throws(() => taxFilingDeadline({ taxType: 'Lệ phí Môn bài', periodEnd: '2025-12-31' }), /chưa có quy tắc/);
});

test('quyết toán TNDN năm tài chính khác năm dương lịch và ngày không tồn tại', () => {
  const filing = periodEnd => taxFilingDeadline({ taxType: 'Quyết toán thuế TNDN', periodEnd });
  assert.equal(filing('2024-09-30').deadline, '2024-12-31');
  assert.equal(filing('2025-06-30').deadline, '2025-09-30');
  assert.equal(filing('2026-03-31').deadline, '2026-06-30');
  assert.match(filing('2026-03-31').basis, /Điều 44/);
  assert.equal(filing('2026-06-30').deadline, '2026-09-30');
  assert.match(filing('2026-06-30').basis, /Điều 10/);
  assert.throws(() => filing('2026-02-29'), /không hợp lệ/);
  assert.throws(() => filing('2025-13-31'), /không hợp lệ/);
});

test('thuế suất TNDN theo doanh thu năm trước từ kỳ tính thuế 2025', () => {
  assert.equal(citRate({ taxYear: 2024, previousYearRevenue: 1 }).rate, 0.20);
  assert.equal(citRate({ taxYear: 2026, previousYearRevenue: 3_000_000_000 }).rate, 0.15);
  assert.equal(citRate({ taxYear: 2026, previousYearRevenue: 3_000_000_001 }).rate, 0.17);
  assert.equal(citRate({ taxYear: 2026, previousYearRevenue: 50_000_000_000 }).rate, 0.17);
  assert.equal(citRate({ taxYear: 2026, previousYearRevenue: 50_000_000_001 }).rate, 0.20);
  assert.throws(() => citRate({ taxYear: 2026, previousYearRevenue: -1 }));
});

test('lợi nhuận từ sổ cái bỏ bút toán kết chuyển, tài khoản 821 và ngoài kỳ', () => {
  const entry = (extra) => ({ status: 'Đã ghi sổ cái', entryDate: '2026-05-10', ...extra });
  const result = ledgerProfit([
    entry({ debitAccount: 'TK 112', creditAccount: 'TK 511', amount: 1_000_000 }),
    entry({ debitAccount: 'TK 642', creditAccount: 'TK 111', amount: 300_000 }),
    entry({ lines: [{ account: 'TK 811', debit: 50_000, credit: 0 }, { account: 'TK 112', debit: 0, credit: 50_000 }] }),
    entry({ debitAccount: 'TK 821', creditAccount: 'TK 333', amount: 99_000 }),
    entry({ debitAccount: 'TK 511', creditAccount: 'TK 911', amount: 1_000_000, sourceModule: 'general_ledger_close' }),
    entry({ debitAccount: 'TK 112', creditAccount: 'TK 511', amount: 777, entryDate: '2025-12-31' }),
  ], '2026-01-01', '2026-12-31');
  assert.deepEqual(result, { revenue: 1_000_000, expense: 350_000, profit: 650_000 });
});

test('GTGT phải nộp: đầu ra trừ đầu vào, hóa đơn đầu vào từ 5 triệu cần chứng từ chuyển khoản', () => {
  assert.equal(vatNonCashThreshold('2025-06-30'), 20_000_000);
  assert.equal(vatNonCashThreshold('2025-07-01'), 5_000_000);
  const doc = (subtype, partnerName, documentDate, amount, vatRate, vatAmount, status = 'Đã phát hành') => ({ subtype, partnerName, documentDate, amount, vatRate, vatAmount, status });
  const summary = vatSummary([
    doc('Đầu ra', 'Khách A', '2026-10-05', 110_000_000, 10, 10_000_000),
    doc('Đầu ra', 'Khách B', '2026-10-06', 5_400_000, 8, 400_000),
    doc('Đầu ra', 'Khách C', '2026-10-07', 999, 10, 99, 'Đã hủy'),
    doc('Đầu vào', 'NCC 1', '2026-10-08', 3_300_000, 10, 300_000),
    doc('Đầu vào', 'NCC 2', '2026-10-09', 2_200_000, 10, 200_000),
    doc('Đầu vào', 'NCC 2', '2026-10-09', 3_300_000, 10, 300_000),
    doc('Đầu vào', 'NCC 3', '2026-11-01', 9_900_000, 10, 900_000),
  ], '2026-10-01', '2026-10-31');
  assert.equal(summary.outputVat, 10_400_000);
  assert.deepEqual(summary.outputByRate.map(row => row.rate), [8, 10]);
  assert.equal(summary.deductibleInputVat, 300_000);
  assert.equal(summary.inputVatNeedingProof, 500_000, 'NCC 2 cùng ngày cộng gộp 5,5 triệu');
  assert.equal(summary.amountPayable, 10_100_000);
  assert.equal(vatSummary([doc('Đầu vào', 'NCC', '2026-10-08', 3_300_000, 10, 300_000)], '2026-10-01', '2026-10-31').carriedForward, 300_000);
});

test('tiền chậm nộp 0,03% mỗi ngày', () => {
  assert.equal(lateInterest(10_000_000, 10), 30_000);
  assert.throws(() => lateInterest(-1, 1));
});

test('GTGT cộng các hóa đơn dưới ngưỡng cùng mã số thuế, kể cả hóa đơn đã có chứng từ', () => {
  const input = (fields) => ({
    subtype: 'Đầu vào', documentDate: '2026-10-06', status: 'Đã phát hành',
    ...fields,
  });
  const summary = vatSummary([
    input({ partnerName: 'Công ty A', taxCode: '0123456789', amount: 2_200_000, vatAmount: 200_000, paymentProof: true }),
    input({ partnerName: 'Tên giao dịch của A', taxCode: '0123456789', amount: 2_800_000, vatAmount: 250_000 }),
    input({ partnerName: 'Công ty A', taxCode: '0987654321', amount: 3_300_000, vatAmount: 300_000 }),
    input({ partnerName: 'Công ty A', taxCode: '0987654321', amount: 6_600_000, vatAmount: 600_000, paymentProof: true }),
    input({ partnerName: 'Công ty A', taxCode: '0987654321', amount: 2_200_000, vatAmount: 200_000, status: 'Hóa đơn nháp' }),
  ], '2026-10-01', '2026-10-31');
  assert.equal(summary.deductibleInputVat, 1_100_000);
  assert.equal(summary.inputVatNeedingProof, 250_000);
  assert.equal(summary.needsProof[0].total, 5_000_000);
  assert.equal(summary.needsProof[0].invoices, 2);
});

test('GTGT tách riêng KCT/KKKNT/mã lỗi, không gộp vào 0% và chặn chứng từ Chờ duyệt / Đã thay thế (Mục 18-19)', () => {
  const summary = vatSummary([
    { subtype: 'Đầu ra', partnerName: 'Khách 1', documentDate: '2026-10-05', amount: 1_000_000, vatRate: 'KCT', vatAmount: 0, status: 'Đã phát hành' },
    { subtype: 'Đầu ra', partnerName: 'Khách 2', documentDate: '2026-10-05', amount: 2_000_000, vatRate: 'KKKNT', vatAmount: 0, status: 'Đã phát hành' },
    { subtype: 'Đầu ra', partnerName: 'Khách 3', documentDate: '2026-10-05', amount: 3_000_000, vatRate: 0, vatAmount: 0, status: 'Đã phát hành' },
    { subtype: 'Đầu ra', partnerName: 'Khách 4', documentDate: '2026-10-05', amount: 4_000_000, vatRate: 'XYZ', vatAmount: 0, status: 'Đã phát hành' },
    { subtype: 'Đầu ra', partnerName: 'Khách 5', documentDate: '2026-10-05', amount: 5_500_000, vatRate: 10, vatAmount: 500_000, status: 'Chờ duyệt' },
    { subtype: 'Đầu ra', partnerName: 'Khách 6', documentDate: '2026-10-05', amount: 5_500_000, vatRate: 10, vatAmount: 500_000, status: 'Đã thay thế' },
  ], '2026-10-01', '2026-10-31');
  assert.equal(summary.outputByRate.length, 1);
  assert.equal(summary.outputByRate[0].rate, 0);
  assert.equal(summary.outputByRate[0].base, 3_000_000);
  assert.deepEqual(summary.outputSpecialCategories.map((c) => c.code).sort(), ['KCT', 'KKKNT']);
  assert.equal(summary.invalidVatRateDocs.length, 1);
  assert.equal(summary.outputVat, 0);
});

test('GTGT gộp hóa đơn cùng tên thiếu 1 MST trong ngày vào cùng NCC và không làm âm đầu vào khi điều chỉnh hóa đơn bị tạm loại (Mục 14, 16)', () => {
  const s14 = vatSummary([
    { id: 'i1', subtype: 'Đầu vào', partnerName: 'Công ty X', taxCode: '0101234567', documentDate: '2026-10-08', amount: 3_000_000, vatAmount: 200_000, status: 'Đã phát hành' },
    { id: 'i2', subtype: 'Đầu vào', partnerName: 'Công ty X', taxCode: '', documentDate: '2026-10-08', amount: 3_000_000, vatAmount: 200_000, status: 'Đã phát hành' },
  ], '2026-10-01', '2026-10-31');
  assert.equal(s14.deductibleInputVat, 0);
  assert.equal(s14.inputVatNeedingProof, 400_000);

  const s16 = vatSummary([
    { id: 'orig-1', subtype: 'Đầu vào', partnerName: 'NCC B', taxCode: '0109998888', documentDate: '2026-10-08', amount: 6_000_000, vatAmount: 200_000, status: 'Đã phát hành', paymentProof: false },
    { id: 'adj-1', subtype: 'Giảm giá mua hàng', adjustsDocumentId: 'orig-1', partnerName: 'NCC B', documentDate: '2026-10-10', amount: 6_000_000, vatAmount: 200_000, status: 'Đã phát hành', adjustment: { side: 'purchase', onTaxInvoice: true, originalDate: '2026-10-08' } },
  ], '2026-10-01', '2026-10-31');
  assert.equal(s16.deductibleInputVat, 0);
  assert.equal(s16.amountPayable, 0);
  assert.equal(s16.inputVatNeedingProof, 0);
});

test('TNDN tách bậc thuế suất với miễn theo NĐ 141/2026, quy năm kỳ ngắn và xét ngoại lệ liên kết (Mục 20, 22)', () => {
  const exempt = citRate({ taxYear: 2026, previousYearRevenue: 900_000_000, activeMonths: 12, smeExemptionEligible: true, hasRelatedPartyException: false });
  assert.equal(exempt.rate, 0.15);
  assert.equal(exempt.exemptionApplied, true);
  assert.equal(exempt.effectiveRate, 0);

  const shortPeriod = citRate({ taxYear: 2026, previousYearRevenue: 900_000_000, activeMonths: 6, smeExemptionEligible: true, hasRelatedPartyException: false });
  assert.equal(shortPeriod.annualizedRevenue, 1_800_000_000);
  assert.equal(shortPeriod.exemptionApplied, false);
  assert.equal(shortPeriod.effectiveRate, 0.15);

  const related = citRate({ taxYear: 2026, previousYearRevenue: 900_000_000, activeMonths: 12, smeExemptionEligible: true, hasRelatedPartyException: true });
  assert.equal(related.exemptionApplied, false);
  assert.equal(related.effectiveRate, 0.15);
});

test('TNDN quy doanh thu kỳ ngắn theo tháng nguyên và không làm mất độ chính xác theo đồng', () => {
  const rate = (previousYearRevenue, activeMonths) => citRate({ taxYear: 2026, previousYearRevenue, activeMonths });
  assert.equal(rate(1500000000, 6).rate, 0.15);
  assert.equal(rate(1500000001, 6).rate, 0.17);
  assert.equal(rate(25000000001, 6).rate, 0.20);
  assert.equal(rate(10, 7).annualizedRevenue, 17);
  assert.throws(() => rate(1, 0));
  assert.throws(() => rate(1, 1.5));
  assert.throws(() => rate(Number.MAX_SAFE_INTEGER, 1));
  assert.equal(citRate({ taxYear: 2024, previousYearRevenue: null }).annualizedRevenue, null);
  assert.throws(() => citRate({ taxYear: 2024, previousYearRevenue: -10 }));
});

test('Cộng mua cùng ngày theo pháp nhân và MST, không tách theo phòng ban', () => {
  const left = { companyId: 'A', supplierId: 'dept1', subtype: 'Đầu vào', documentDate: '2026-10-08',
    status: 'Đã duyệt', taxCode: '0101234567-001', amount: 2900000, vatAmount: 200000 };
  const right = { ...left, taxCode: '0101234567001', supplierId: 'dept2', amount: 2400000, vatAmount: 150000 };
  const check = change => vatSummary([left, { ...right, ...change }], '2026-10-01', '2026-10-31');
  assert.equal(check({}).inputVatNeedingProof, 350000);
  assert.equal(check({ paymentProof: true }).inputVatNeedingProof, 200000);
  for (const different of [{ companyId: 'B' }, { taxCode: '0101234567-002' }, { documentDate: '2026-10-09' }]) {
    assert.equal(check(different).inputVatNeedingProof, 0);
  }
  for (const delta of [-1, 0, 1]) {
    assert.equal(check({ amount: 2100000 + delta }).inputVatNeedingProof, delta < 0 ? 0 : 350000);
  }
});
