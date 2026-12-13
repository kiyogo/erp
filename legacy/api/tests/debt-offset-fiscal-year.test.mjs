import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDebtOffsetCandidates,
  computeFiscalYearRollover,
} from '../debtOffsetAndFiscalYear.mjs';

test('computeDebtOffsetCandidates detects dual AR/AP partners and computes exact max offset', () => {
  const sales = [
    { key: 's1', documentNumber: 'BH-01', partnerName: 'Công ty ABC', partnerTaxCode: '0101234567', documentDate: '2026-11-01', dueDate: '2026-11-15', remainingAmount: 15_000_000, status: 'Chưa thanh toán' },
    { key: 's2', documentNumber: 'BH-02', partnerName: 'Khách lẻ', partnerTaxCode: '', documentDate: '2026-11-05', dueDate: '2026-11-20', remainingAmount: 5_000_000, status: 'Chưa thanh toán' },
  ];
  const purchases = [
    { key: 'p1', documentNumber: 'MH-01', partnerName: 'Cty ABC', partnerTaxCode: '0101234567', documentDate: '2026-11-10', dueDate: '2026-11-25', remainingAmount: 9_000_000, status: 'Chưa thanh toán' },
  ];
  const candidates = computeDebtOffsetCandidates(sales, purchases);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].taxCode, '0101234567');
  assert.equal(candidates[0].receivableTotal, 15_000_000);
  assert.equal(candidates[0].payableTotal, 9_000_000);
  assert.equal(candidates[0].maxOffsetAmount, 9_000_000);
});

test('computeFiscalYearRollover carries balance sheet accounts and rolls 5xx/6xx/4212 into 4211 balanced', () => {
  const gl = [
    { entryDate: '2026-01-01', status: 'Đã ghi sổ cái', lines: [{ account: '1121', debit: 100_000_000, credit: 0 }, { account: '4111', debit: 0, credit: 100_000_000 }] },
    { entryDate: '2026-06-15', status: 'Đã ghi sổ cái', lines: [{ account: '1121', debit: 50_000_000, credit: 0 }, { account: '5113', debit: 0, credit: 50_000_000 }] },
    { entryDate: '2026-09-20', status: 'Đã ghi sổ cái', lines: [{ account: '6427', debit: 20_000_000, credit: 0 }, { account: '1121', debit: 0, credit: 20_000_000 }] },
  ];
  const rollover = computeFiscalYearRollover(gl, 2026, 2027);
  assert.equal(rollover.balanced, true);
  assert.equal(rollover.totalDebit, 130_000_000);
  assert.equal(rollover.totalCredit, 130_000_000);
  assert.equal(rollover.retainedEarnings4211NetCredit, 30_000_000);
  const line1121 = rollover.lines.find((l) => l.account === '1121');
  const line4111 = rollover.lines.find((l) => l.account === '4111');
  const line4211 = rollover.lines.find((l) => l.account === '4211');
  assert.equal(line1121?.debit, 130_000_000);
  assert.equal(line4111?.credit, 100_000_000);
  assert.equal(line4211?.credit, 30_000_000);
});
