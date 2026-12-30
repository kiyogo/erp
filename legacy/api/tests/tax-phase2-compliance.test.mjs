import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  defaultTaxPolicy,
  evaluateInputVatEligibility,
  evaluateInputVatBatch,
  calculateGlBackedCit,
  buildHtkkXml,
  validateHtkkXml,
} from '../taxPolicyEngine.mjs';

test('evaluateInputVatBatch enforces VAT Law 48/2024 & Decree 181/2025 statutory input VAT deduction rules', () => {
  const policy = defaultTaxPolicy();
  const docs = [
    // 1. Under 5M threshold (2.2M incl. 200k VAT), valid MST, cash -> ELIGIBLE
    {
      id: 'p1',
      code: 'HD-UNDER-5M',
      partnerName: 'NCC A',
      taxCode: '0101234567',
      documentDate: '2026-12-05',
      amount: 2_200_000,
      vatAmount: 200_000,
      paymentMethod: 'cash',
      status: 'Đã thanh toán',
    },
    // 2. Over 5M threshold (6.6M incl. 600k VAT) after 2025-07-01, paid cash -> INELIGIBLE
    {
      id: 'p2',
      code: 'HD-CASH-6M',
      partnerName: 'NCC B',
      taxCode: '0101234567',
      documentDate: '2026-12-06',
      amount: 6_600_000,
      vatAmount: 600_000,
      paymentMethod: 'cash',
      status: 'Đã thanh toán',
    },
    // 3. Over 5M threshold, direct cash deposit to seller bank account -> INELIGIBLE (Decree 181/2025 Art. 26)
    {
      id: 'p3',
      code: 'HD-CASH-DEPOSIT',
      partnerName: 'NCC C',
      taxCode: '0101234567',
      documentDate: '2026-12-06',
      amount: 7_700_000,
      vatAmount: 700_000,
      paymentMethod: 'nộp tiền mặt vào tài khoản',
      status: 'Đã thanh toán',
    },
    // 4. Over 5M threshold (11M incl. 1M VAT), verified bank transfer proof -> ELIGIBLE
    {
      id: 'p4',
      code: 'HD-BANK-11M',
      partnerName: 'NCC D',
      taxCode: '0101234567',
      documentDate: '2026-12-07',
      amount: 11_000_000,
      vatAmount: 1_000_000,
      paymentMethod: 'bank_transfer',
      hasNonCashProof: true,
      nonCashProofRef: 'UNC-001',
      status: 'Đã thanh toán',
    },
    // 5. Deferred payment >= 5M within due date (2026-12-31 >= 2026-12-15) -> PROVISIONALLY ELIGIBLE (pending proof)
    {
      id: 'p5',
      code: 'HD-DEFERRED-OK',
      partnerName: 'NCC E',
      taxCode: '0101234567',
      documentDate: '2026-12-08',
      dueDate: '2026-12-31',
      amount: 8_800_000,
      vatAmount: 800_000,
      paidAmount: 0,
      status: 'Chờ thanh toán',
    },
    // 6. Deferred payment >= 5M OVERDUE (2026-12-01 < 2026-12-15) without non-cash proof -> INELIGIBLE
    {
      id: 'p6',
      code: 'HD-DEFERRED-OVERDUE',
      partnerName: 'NCC F',
      taxCode: '0101234567',
      documentDate: '2026-12-01',
      dueDate: '2026-12-05',
      amount: 9_900_000,
      vatAmount: 900_000,
      paidAmount: 0,
      status: 'Quá hạn',
    },
    // 7. Missing/invalid seller MST -> INELIGIBLE
    {
      id: 'p7',
      code: 'HD-BAD-MST',
      partnerName: 'NCC G',
      taxCode: '123',
      documentDate: '2026-12-08',
      amount: 1_100_000,
      vatAmount: 100_000,
      paymentMethod: 'bank_transfer',
      hasNonCashProof: true,
      status: 'Đã thanh toán',
    },
    // 8. Non-deductible expense subtype -> INELIGIBLE
    {
      id: 'p8',
      code: 'HD-NONDEDUCT',
      partnerName: 'NCC H',
      taxCode: '0101234567',
      subtype: 'Chi phí không phục vụ SXKD',
      documentDate: '2026-12-08',
      amount: 1_100_000,
      vatAmount: 100_000,
      paymentMethod: 'bank_transfer',
      hasNonCashProof: true,
      status: 'Đã thanh toán',
    },
  ];

  const batch = evaluateInputVatBatch(docs, {
    periodFrom: '2026-12-01',
    periodTo: '2026-12-31',
    asOfDate: '2026-12-15',
    priorPeriodCarriedVat: 500_000,
  }, policy);

  assert.equal(batch.estimatedInputVat, 4_400_000);
  // Eligible: p1 (200k) + p4 (1M) + p5 (800k deferred within due date) = 2,000,000
  assert.equal(batch.eligibleDeductibleInputVat, 2_000_000);
  assert.equal(batch.pendingProofInputVat, 800_000);
  // Ineligible: p2 (600k) + p3 (700k) + p6 (900k) + p7 (100k) + p8 (100k) = 2,400,000
  assert.equal(batch.ineligibleInputVat, 2_400_000);
  assert.equal(batch.totalCreditAvailable, 2_500_000);
  assert.equal(batch.ineligibleDocumentCount, 5);

  // Legacy 20M threshold prior to 2025-07-01: 11M cash invoice on 2025-06-30 is ELIGIBLE
  const legacyCash = evaluateInputVatEligibility({
    code: 'HD-LEGACY-2025',
    taxCode: '0101234567',
    documentDate: '2025-06-30',
    amount: 11_000_000,
    vatAmount: 1_000_000,
    paymentMethod: 'cash',
  }, { asOfDate: '2025-06-30' }, policy);
  assert.equal(legacyCash.threshold, 20_000_000);
  assert.equal(legacyCash.eligible, true);

  // Direct VAT method disqualifies ALL input VAT
  const directBatch = evaluateInputVatBatch([docs[0], docs[3]], { vatMethod: 'direct', asOfDate: '2026-12-15' }, policy);
  assert.equal(directBatch.eligibleDeductibleInputVat, 0);
  assert.equal(directBatch.ineligibleInputVat, 1_200_000);

  // Taxable/exempt allocation ratio (75%)
  const allocBatch = evaluateInputVatBatch([docs[3]], { taxableAllocationRatio: 0.75, asOfDate: '2026-12-15' }, policy);
  assert.equal(allocBatch.eligibleDeductibleInputVat, 750_000);
  assert.equal(allocBatch.ineligibleInputVat, 250_000);

  // Single-app filter excludes unallocated corporate purchase docs
  const appFiltered = evaluateInputVatBatch([docs[0]], { appCode: 'kiyomc', asOfDate: '2026-12-15' }, policy);
  assert.equal(appFiltered.eligibleDeductibleInputVat, 0);
  assert.equal(appFiltered.excludedCrossAppInputVat, 200_000);
});

test('calculateGlBackedCit uses General Ledger P&L accounts and explicitly marks incomplete GL as forecast', () => {
  const policy = defaultTaxPolicy();

  // 1. Empty GL -> forecast mode with explicit missingAccountingData list
  const forecast = calculateGlBackedCit({
    taxYear: 2026,
    periodFrom: '2026-01-01',
    periodTo: '2026-12-31',
    ledgerEntries: [],
    fallbackTaxableRevenue: 500_000_000,
    fallbackPurchaseBase: 100_000_000,
    previousYearRevenue: 2_000_000_000,
    previousYearRevenueSource: 'configured',
  }, policy);
  assert.equal(forecast.calculationMode, 'forecast');
  assert.equal(forecast.isOfficialStatutoryLiability, false);
  assert.ok(forecast.missingAccountingData.length >= 2);
  assert.equal(forecast.baseRate, 0.15);

  // 2. Complete GL entries -> gl_backed mode with tax adjustments and closing-entry exclusion
  const glEntries = [
    {
      entryDate: '2026-06-15',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '131', debit: 1_000_000_000, credit: 0 },
        { account: '5113', debit: 0, credit: 1_000_000_000 },
      ],
    },
    {
      entryDate: '2026-06-20',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '5212', debit: 20_000_000, credit: 0 },
        { account: '131', debit: 0, credit: 20_000_000 },
      ],
    },
    {
      entryDate: '2026-06-25',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '1121', debit: 10_000_000, credit: 0 },
        { account: '515', debit: 0, credit: 10_000_000 },
      ],
    },
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '632', debit: 400_000_000, credit: 0 },
        { account: '154', debit: 0, credit: 400_000_000 },
      ],
    },
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '6421', debit: 250_000_000, credit: 0 },
        { account: '334', debit: 0, credit: 250_000_000 },
      ],
    },
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '6424', debit: 30_000_000, credit: 0 },
        { account: '214', debit: 0, credit: 30_000_000 },
      ],
    },
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '6427', debit: 10_000_000, credit: 0 },
        { account: '242', debit: 0, credit: 10_000_000 },
      ],
    },
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      lines: [
        { account: '811', debit: 5_000_000, credit: 0 },
        { account: '1121', debit: 0, credit: 5_000_000 },
      ],
    },
    // Closing entry must be ignored
    {
      entryDate: '2026-06-30',
      status: 'Đã ghi sổ cái',
      sourceModule: 'general_ledger_close',
      lines: [
        { account: '5113', debit: 980_000_000, credit: 0 },
        { account: '911', debit: 0, credit: 980_000_000 },
      ],
    },
  ];

  // Income = 1000M - 20M + 10M = 990M; Expenses = 400M + 250M + 30M + 10M + 5M = 695M; Pre-tax profit = 295M
  // Tax adjustments: +5M non-deductible penalty - 10M tax-exempt dividend - 40M prior loss = 250M taxable income
  const glCit = calculateGlBackedCit({
    taxYear: 2026,
    periodFrom: '2026-01-01',
    periodTo: '2026-12-31',
    ledgerEntries: glEntries,
    fallbackTaxableRevenue: 980_000_000,
    previousYearRevenue: 10_000_000_000,
    previousYearRevenueSource: 'configured',
    taxAdjustments: {
      nonDeductibleExpenses: 5_000_000,
      taxExemptIncome: 10_000_000,
      priorLossCarryForward: 40_000_000,
    },
  }, policy);

  assert.equal(glCit.calculationMode, 'gl_backed');
  assert.equal(glCit.preTaxAccountingProfit, 295_000_000);
  assert.equal(glCit.taxableIncome, 250_000_000);
  assert.equal(glCit.baseRate, 0.17);
  assert.equal(glCit.grossCit, 42_500_000);
  assert.equal(glCit.reconciliation.reconciled, true);
  assert.equal(glCit.missingAccountingData.length, 0);
});

test('buildHtkkXml & validateHtkkXml enforce official indicators, cross-formulas, appendices, and pending Windows check', () => {
  const policy = defaultTaxPolicy();
  policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';
  policy.companyTaxProfile.taxCode = '0109998887';

  const gtgtXml = buildHtkkXml('01_GTGT', {
    period: 'Q4/2026',
    from: '2026-10-01',
    to: '2026-12-31',
    filingType: 'B',
    supplementCount: 1,
    priorPeriodCarriedVat: 100_000,
    totalPurchaseBase: 5_000_000,
    estimatedInputVat: 500_000,
    deductibleInputVat: 400_000,
    totalSalesBase: 10_000_000,
    totalOutputVat: 800_000,
    outputByRate: [{ rate: 8, base: 10_000_000, vat: 800_000 }],
  }, policy);

  assert.match(gtgtXml, /<loaiTKhai>B<\/loaiTKhai>/);
  assert.match(gtgtXml, /<soLan>1<\/soLan>/);
  assert.match(gtgtXml, /<PL_174_2025_ND_CP>/);
  assert.match(gtgtXml, /<trangThaiKiemDinhHTKK>pending_windows_validation<\/trangThaiKiemDinhHTKK>/);

  const validRes = validateHtkkXml('01_GTGT', gtgtXml);
  assert.equal(validRes.valid, true, JSON.stringify(validRes.errors));
  assert.equal(validRes.indicators.ct36, 400_000);
  assert.equal(validRes.indicators.ct40, 300_000);
  assert.equal(validRes.indicators.ct43, 0);
  assert.equal(validRes.windowsHtkkValidationStatus, 'pending_windows_validation');

  for (const [tag, value] of [['ct24', 0], ['ct34', 0], ['ct35', 0], ['ct42', 1]]) {
    const bad = gtgtXml.replace(new RegExp(`<${tag}>[0-9]+</${tag}>`), `<${tag}>${value}</${tag}>`);
    const check = validateHtkkXml('01_GTGT', bad);
    assert.equal(check.valid, false);
    assert.ok(check.errors.some(e => e.includes(tag)), JSON.stringify(check.errors));
  }

  // Negative self-test: corrupt ct40 and prove validator catches cross-formula mismatch
  const brokenXml = gtgtXml.replace('<ct40>300000</ct40>', '<ct40>999999</ct40>');
  const invalidRes = validateHtkkXml('01_GTGT', brokenXml);
  assert.equal(invalidRes.valid, false);
  assert.ok(invalidRes.errors.some((e) => e.includes('ct40')));

  const tncnXml = buildHtkkXml('05_KK_TNCN', {
    period: '12/2026',
    from: '2026-12-01',
    to: '2026-12-31',
    employeeCount: 12,
    totalTaxableIncome: 240_000_000,
    totalPitWithheld: 12_000_000,
  }, policy);
  assert.equal(validateHtkkXml('05_KK_TNCN', tncnXml).valid, true);

  const ntnnXml = buildHtkkXml('01_NTNN', {
    period: '12/2026',
    items: [{ contractorName: 'Cloudflare', country: 'US', vatRevenue: 20_000_000, vat: 1_000_000, citRevenue: 19_000_000, cit: 950_000 }],
  }, policy);
  assert.equal(validateHtkkXml('01_NTNN', ntnnXml).valid, true);

  const tmdtXml = buildHtkkXml('01_CNKD_TMDT', {
    period: '12/2026',
    items: [{ sellerId: 'S1', sellerName: 'Shop 1', grossAmount: 1_000_000, vatWithheld: 10_000, pitWithheld: 5_000 }],
  }, policy);
  assert.equal(validateHtkkXml('01_CNKD_TMDT', tmdtXml).valid, true);
});

test('Unified E-Invoice API paginates >200 rows without truncation, deduplicates across sources, and computes full-dataset KPIs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiyo-tax-p2-'));
  const dbPath = path.join(tmpDir, 'phase2.sqlite');
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const adminEmail = 'taxp2admin@example.test';
  const adminPassword = 'TaxP2-Admin-26!Secure';
  const env = {
    ...process.env,
    USE_SQLITE: 'true',
    PORT: String(port),
    HOST: '127.0.0.1',
    KIYOVN_DATA_DIR: tmpDir,
    KIYOVN_DB_PATH: dbPath,
    KIYOVN_FILES_DIR: path.join(tmpDir, 'files'),
    SEED_ADMIN_EMAIL: adminEmail,
    SEED_ADMIN_PASSWORD: adminPassword,
    SEED_ADMIN_EMPLOYEE_CODE: 'TAX-P2',
    JWT_SECRET: 'isolated-taxp2-test-secret',
  };
  const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(seed.status, 0, seed.stderr);

  const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const base = `http://127.0.0.1:${port}/api`;
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const h = await fetch(`${base}/health`);
      if (h.ok) { ready = true; break; }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.equal(ready, true, 'API server failed to start');

  try {
    const loginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // Seed 235 Tax Hub e-invoices + 15 internal finance_einvoices (2 duplicates by invoiceSeries+invoiceNumber / CQT)
    const { default: sqliteDb } = await import('node:sqlite');
    const conn = new sqliteDb.DatabaseSync(dbPath);
    const now = new Date().toISOString();
    const insertTh = conn.prepare(`
      INSERT INTO tax_hub_einvoices (
        id, app_code, external_id, reference_code, provider, environment, template_code,
        invoice_series, invoice_number, cqt_code, issued_date, currency,
        subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'sepay', 'sandbox', '1', ?, ?, ?, ?, 'VND', ?, 8, ?, ?, ?, '[]', ?, ?, ?)
    `);

    for (let i = 1; i <= 235; i++) {
      const issued = i <= 5;
      const invNum = issued ? String(i).padStart(7, '0') : '';
      const cqt = issued ? `CQT-2026-${String(i).padStart(5, '0')}` : '';
      insertTh.run(
        `th-inv-${i}`,
        i % 2 === 0 ? 'kiyomc' : 'kishop',
        `EXT-${i}`,
        `REF-${String(i).padStart(4, '0')}`,
        'C26M',
        invNum,
        cqt,
        `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
        100_000,
        8_000,
        108_000,
        JSON.stringify({ name: `Khách hàng ${i}`, taxCode: i <= 5 ? '0101234567' : '' }),
        issued ? 'issued' : 'draft',
        now,
        now
      );
    }

    const adminRow = conn.prepare('SELECT id FROM users LIMIT 1').get();
    const ownerId = adminRow?.id || 'system';
    const insertCol = conn.prepare(`
      INSERT INTO collection_records (scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES ('finance_einvoices', ?, ?, ?, ?, ?)
    `);
    for (let j = 1; j <= 15; j++) {
      // j=1 duplicates th-inv-1 by cqtCode; j=2 duplicates th-inv-2 by series+number
      const payload = j === 1
        ? { invoiceNumber: 'DUP-CQT', symbol: 'C26M', templateCode: '1', cqtCode: 'CQT-2026-00001', buyerName: 'Khách hàng 1', totalAmount: 100_000, vatAmount: 8_000, finalAmount: 108_000, issueDate: '2026-12-02', status: 'Đã phát hành & Ký số', externalStatus: 'CQT đã cấp mã' }
        : j === 2
          ? { invoiceNumber: '0000002', symbol: 'C26M', templateCode: '1', buyerName: 'Khách hàng 2', totalAmount: 100_000, vatAmount: 8_000, finalAmount: 108_000, issueDate: '2026-12-03', status: 'Đã phát hành & Ký số', externalStatus: 'CQT đã cấp mã' }
          : { invoiceNumber: `DRAFT-INT-${j}`, symbol: 'C26M', templateCode: '1', buyerName: `Nội bộ ${j}`, totalAmount: 200_000, vatAmount: 16_000, finalAmount: 216_000, issueDate: '2026-12-08', status: 'Hóa đơn nháp' };
      insertCol.run(`fe-${j}`, ownerId, JSON.stringify(payload), now, now);
    }
    conn.close();

    // 1. Page 1 of unified endpoint: must report full 248 deduplicated rows (NOT capped at 200!)
    const page1Res = await fetch(`${base}/tax-hub/einvoices/unified?page=1&pageSize=25`, { headers });
    assert.equal(page1Res.status, 200);
    const page1 = await page1Res.json();
    assert.equal(page1.data.length, 25);
    assert.equal(page1.pagination.total, 248);
    assert.equal(page1.pagination.totalPages, 10);
    assert.equal(page1.totals.totalCount, 248);
    assert.equal(page1.totals.deduplicatedCount, 2);
    assert.equal(page1.totals.confirmedCqtCount, 5);
    assert.equal(page1.totals.confirmedCqtValue, 540_000);
    assert.equal(page1.totals.apiPendingDraftCount, 230);
    assert.equal(page1.totals.internalDraftCount, 13);

    // 2. Last page (page 10) must be reachable (>200 rows!)
    const page10Res = await fetch(`${base}/tax-hub/einvoices/unified?page=10&pageSize=25`, { headers });
    assert.equal(page10Res.status, 200);
    const page10 = await page10Res.json();
    assert.equal(page10.data.length, 23);
    assert.equal(page10.pagination.page, 10);

    // 3. Search beyond row 200 finds REF-0235 cleanly and carries distinct status dimensions
    const searchRes = await fetch(`${base}/tax-hub/einvoices/unified?search=REF-0235`, { headers });
    const searchData = await searchRes.json();
    assert.equal(searchData.pagination.total, 1);
    assert.equal(searchData.data[0].referenceCode, 'REF-0235');
    assert.equal(searchData.data[0].legalStatus, 'draft');
    assert.equal(searchData.data[0].providerSyncStatus, 'not_sent');
    assert.ok('paymentStatus' in searchData.data[0]);
    assert.ok('postingStatus' in searchData.data[0]);
    assert.ok('links' in searchData.data[0]);

    // 4. XML must use a real configured taxpayer name.
    const { policy } = await (await fetch(`${base}/tax-hub/policy`, { headers })).json();
    policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';
    const saved = await fetch(`${base}/tax-hub/policy`, {
      method: 'PUT', headers, body: JSON.stringify({ policy, note: 'Kiểm tra tên trên tờ khai' }),
    });
    assert.equal(saved.status, 200);
    const htkkJsonRes = await fetch(`${base}/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31&format=json`, { headers });
    assert.equal(htkkJsonRes.status, 200);
    const htkkJson = await htkkJsonRes.json();
    assert.equal(htkkJson.validation.valid, true);
    assert.equal(htkkJson.validation.windowsHtkkValidationStatus, 'pending_windows_validation');
  } finally {
    if (server.exitCode === null) {
      const exited = new Promise((resolve) => server.once('exit', resolve));
      server.kill();
      await exited;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Mixed payments use total supplier purchases but require proof per invoice', () => {
  const cash = { code: 'A', taxCode: '0101234567', documentDate: '2026-11-08',
    amount: 3_300_000, vatAmount: 300_000, paymentMethod: 'cash' };
  const bank = { ...cash, code: 'B', paymentMethod: 'bank_transfer', bankProofVerified: true };
  assert.equal(evaluateInputVatBatch([cash, bank]).eligibleDeductibleInputVat, 300_000);
  assert.equal(evaluateInputVatBatch([cash, { ...bank, status: 'cancelled' }]).eligibleDeductibleInputVat, 300_000);
  assert.equal(evaluateInputVatBatch([cash, { ...bank, bankProofVerified: false, paidAmount: bank.amount }]).eligibleDeductibleInputVat, 0);
});
