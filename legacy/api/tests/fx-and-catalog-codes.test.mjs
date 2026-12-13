import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFxRevaluationPreview,
  DEFAULT_FX_RATES,
  scanCatalogCodeIssues,
} from '../fxAndCatalogCodeEngine.mjs';

test('computeFxRevaluationPreview calculates exact BigInt FX gain/loss for assets and liabilities and closes 4131', () => {
  const preview = computeFxRevaluationPreview({
    asOfDate: '2026-12-31',
    rates: DEFAULT_FX_RATES,
    positions: [
      { account: '1122', currency: 'USD', nature: 'asset', foreignBalance: 1000, bookVndBalance: 25_000_000 }, // 1000 * 25400 = 25,400,000 => +400,000 gain
      { account: '331', currency: 'USD', nature: 'liability', foreignBalance: 1000, bookVndBalance: 25_600_000 }, // 1000 * 25750 = 25,750,000 => -150,000 loss
    ],
  });
  assert.equal(preview.summary.totalGainVnd, 400_000);
  assert.equal(preview.summary.totalLossVnd, 150_000);
  assert.equal(preview.summary.net4131Vnd, 250_000);
  assert.equal(preview.summary.closingAccount, '515');
  assert.equal(preview.closingJournalLines.length, 2);
  assert.equal(preview.closingJournalLines[0].debit, 250_000);
  assert.equal(preview.closingJournalLines[1].credit, 250_000);
});

test('scanCatalogCodeIssues flags missing, duplicate, and invalid character codes', () => {
  const res = scanCatalogCodeIssues({
    customers: [
      { key: '1', code: 'KH001', name: 'A' },
      { key: '2', code: 'kh001', name: 'B' },
      { key: '3', code: '', name: 'C' },
      { key: '4', code: 'KH 004 có dấu', name: 'D' },
    ],
  });
  assert.equal(res.totalIssues, 3);
  assert.deepEqual(
    res.issues.map((i) => i.issueType).sort(),
    ['duplicate', 'invalid_chars', 'missing'],
  );
});
