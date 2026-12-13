import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STAT_CODE_RULES,
  DEFAULT_TRANSACTION_CODES,
  computeDimensionProfitLossReport,
  mergeEntrySettings,
  validateJournalStatDimensions,
} from '../accountingDimensionsAndCodes.mjs';

test('validateJournalStatDimensions blocks when onMissing=block and warns when onMissing=warn', () => {
  const rules = DEFAULT_STAT_CODE_RULES.map((r) => (r.dimension === 'project' ? { ...r, onMissing: 'block' } : r));
  const res = validateJournalStatDimensions([
    { debitAccount: '154', creditAccount: '1121', amount: 1_000_000, statCodes: {} },
    { debitAccount: '6422', creditAccount: '1121', amount: 500_000, statCodes: { department: 'BP-QL' } },
  ], rules);
  assert.equal(res.blocked, true);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].dimension, 'project');
  assert.ok(res.warnings.some((w) => w.dimension === 'cost_item'));
});

test('computeDimensionProfitLossReport aggregates exact BigInt P&L by dimension', () => {
  const report = computeDimensionProfitLossReport([
    { entryDate: '2026-12-05', debitAccount: '131', creditAccount: '5111', amount: 10_000_000, statCodes: { project: 'DA-01' } },
    { entryDate: '2026-12-06', debitAccount: '6422', creditAccount: '1121', amount: 3_500_000, statCodes: { project: 'DA-01' } },
    { entryDate: '2026-12-07', debitAccount: '131', creditAccount: '5111', amount: 4_000_000, statCodes: { project: 'DA-02' } },
  ], 'project', [
    { dimension: 'project', code: 'DA-01', name: 'Dự án Cloud' },
    { dimension: 'project', code: 'DA-02', name: 'Dự án ERP' },
  ], { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(report.totals.revenue, 14_000_000);
  assert.equal(report.totals.expense, 3_500_000);
  assert.equal(report.totals.profit, 10_500_000);
  assert.equal(report.rows.find((r) => r.code === 'DA-01').profit, 6_500_000);
  assert.equal(report.rows.find((r) => r.code === 'DA-02').profit, 4_000_000);
});

test('mergeEntrySettings clamps numeric scales and validates enums cleanly', () => {
  const merged = mergeEntrySettings({ quantityScale: 9, negativeStockPolicy: 'block', payroll334PrivacyMode: 'per_employee' });
  assert.equal(merged.quantityScale, 4);
  assert.equal(merged.negativeStockPolicy, 'block');
  assert.equal(merged.payroll334PrivacyMode, 'per_employee');
  assert.ok(DEFAULT_TRANSACTION_CODES.length >= 12);
});
