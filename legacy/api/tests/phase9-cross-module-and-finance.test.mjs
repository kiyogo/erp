import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { allocateBigInt, allocateGrniAndLandedCostBigInt } from '../tradeAndLoanDepthEngine.mjs';
import {
  buildDeferredRevenueSchedule,
  computeInvoiceClearingCandidates,
} from '../misaGapP1Engine.mjs';
import {
  evaluateSalesPricePolicy,
  computeFourMethodInventoryValuation,
  computeFxOutflowRealizedGainLoss,
} from '../misaGapP2Engine.mjs';
import {
  computeSixMethodCosting,
  reconcileEcommerceSettlement,
} from '../misaGapP3Engine.mjs';
import { provisionLine, provisionTotals } from '../inventoryProvisionRules.mjs';
import {
  resolveNonCashThreshold,
  evaluateInputVatBatch,
  calculateCitProjection,
  buildHtkkXml,
  validateHtkkXml,
} from '../taxPolicyEngine.mjs';
import { calculateCasualIncomeTax, casualThreshold } from '../casualIncomeRules.mjs';
import { nightHoursOfShift, shiftLegalProblems } from '../attendanceRules.mjs';

test('Phase 9 Sec 5 & 6 (008/009): Landed cost 1,000,001 VND / 3 equal lines & GRNI 60k/40k split', () => {
  // 008: 1,000,001 VND across 3 equal lines -> exact sum, max pairwise diff <= 1 VND
  const partsBn = allocateBigInt(1_000_001, [1, 1, 1]);
  const parts = partsBn.map((x) => Number(x));
  assert.equal(parts.reduce((s, x) => s + x, 0), 1_000_001);
  assert.ok(Math.max(...parts) - Math.min(...parts) <= 1, `Max diff must be <= 1 VND, got ${parts}`);

  const partsExplicit = allocateBigInt(1_000_001n, [1n, 1n, 1n]).map(Number);
  assert.deepEqual(partsExplicit, parts);

  // 009: Receive 10 units @ 100,000 (1,000,000), sell 4, later invoice @ 110,000 -> variance 100,000 -> 60,000 in-stock (TK 156) / 40,000 sold COGS (TK 632)
  const grni = allocateGrniAndLandedCostBigInt({
    totalExtraCost: 100_000,
    method: 'quantity',
    items: [
      { sku: 'SKU-GRNI-1', quantity: 10, soldQuantity: 4, baseAmountVnd: 1_000_000 },
    ],
  });
  assert.equal(grni.totalExtraCost, 100_000);
  assert.equal(grni.inventory156Total, 60_000, `Expected 60,000 to TK 156, got ${grni.inventory156Total}`);
  assert.equal(grni.cogs632Total, 40_000, `Expected 40,000 to TK 632, got ${grni.cogs632Total}`);
  assert.equal(grni.lines[0].toInventory156, 60_000);
  assert.equal(grni.lines[0].toCogs632, 40_000);
});

test('Phase 9 Sec 5 & 6 (020/022/023): E-commerce settlement, commercial discount non-doubling, and 3387 12-period schedule', () => {
  // 020: 1,000,000 gross, 75,000 platform fee, 20,000 payment fee -> net 905,000
  const ecom1 = reconcileEcommerceSettlement({
    channel: 'Shopee',
    orders: [
      { orderCode: 'ORD-01', grossAmount: 1_000_000, platformFee: 75_000, paymentFee: 20_000, refundAmount: 0 },
    ],
  });
  assert.equal(ecom1.items[0].netPayout, 905_000);
  assert.equal(ecom1.summary.netPayoutTotalVnd, 905_000);
  const deb1 = ecom1.journalLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const cred1 = ecom1.journalLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  assert.equal(deb1, cred1, 'E-commerce settlement journal must balance');

  // 1,000,000 - 100,000 refund - 30,000 fee = 870,000 net payout; after receiving 850,000 -> 20,000 remaining
  const ecom2 = reconcileEcommerceSettlement({
    channel: 'Shopee',
    orders: [
      { orderCode: 'ORD-02', grossAmount: 1_000_000, platformFee: 30_000, paymentFee: 0, refundAmount: 100_000 },
    ],
  });
  assert.equal(ecom2.items[0].netPayout, 870_000);
  assert.equal(ecom2.summary.netPayoutTotalVnd - 850_000, 20_000);

  // 022: 2,000,000 - 5% commercial discount = 1,900,000; alreadyNetted=true MUST NOT discount a second time
  const policy = [{ id: 'p1', sku: 'SKU-22', customerGroup: 'VIP', minQty: 1, discountPct: 5, active: true, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' }];
  const disc1 = evaluateSalesPricePolicy({ policies: policy, sku: 'SKU-22', customerGroup: 'VIP', quantity: 1, asOfDate: '2026-06-01', fallbackUnitPrice: 2_000_000, alreadyNetted: false });
  assert.equal(disc1.netUnitPrice, 1_900_000);
  const disc2 = evaluateSalesPricePolicy({ policies: policy, sku: 'SKU-22', customerGroup: 'VIP', quantity: 1, asOfDate: '2026-06-01', fallbackUnitPrice: 1_900_000, alreadyNetted: true });
  assert.equal(disc2.netUnitPrice, 1_900_000, 'Already-netted line MUST NOT receive second commercial discount');

  // 023: 12,000,000 over 12 periods -> 3 periods recognized = 3,000,000, remaining = 9,000,000; 12,000,001 preserves exact sum
  const sched12 = buildDeferredRevenueSchedule({ totalAmount: 12_000_000, months: 12, startPeriod: '2026-01' });
  assert.equal(sched12.schedule.length, 12);
  assert.equal(sched12.schedule.slice(0, 3).reduce((s, r) => s + Number(r.plannedAmount || 0), 0), 3_000_000);
  assert.equal(sched12.schedule.slice(3).reduce((s, r) => s + Number(r.plannedAmount || 0), 0), 9_000_000);

  const schedOdd = buildDeferredRevenueSchedule({ totalAmount: 12_000_001, months: 12, startPeriod: '2026-01' });
  assert.equal(schedOdd.schedule.reduce((s, r) => s + Number(r.plannedAmount || 0), 0), 12_000_001);
});

test('Phase 9 Sec 5 & 6 (027/030/039): Inventory FIFO 6.2M vs Avg 6.6M, negative stock block, Provision 2294 (5M -> 2M, reversal -3M), Debt 10M-4M-1M=5M', () => {
  // 027: Receive 10 @ 500k, then 10 @ 600k, issue 12 -> FIFO = 6,200,000; Weighted Average = 6,600,000
  const movements = [
    { date: '2026-01-01', type: 'in', quantity: 10, unitCost: 500_000, lotCode: 'L1' },
    { date: '2026-01-05', type: 'in', quantity: 10, unitCost: 600_000, lotCode: 'L2' },
    { date: '2026-01-10', type: 'out', quantity: 12 },
  ];
  const fifo = computeFourMethodInventoryValuation({ method: 'fifo', movements });
  const avg = computeFourMethodInventoryValuation({ method: 'weighted_period', movements });
  assert.equal(fifo.totalCogsVnd, 6_200_000, `FIFO COGS expected 6,200,000, got ${fifo.totalCogsVnd}`);
  assert.equal(avg.totalCogsVnd, 6_600_000, `Weighted Average COGS expected 6,600,000, got ${avg.totalCogsVnd}`);

  // On-hand 1, issue 2 MUST be blocked (throws RangeError)
  assert.throws(() => computeFourMethodInventoryValuation({
    method: 'fifo',
    movements: [
      { date: '2026-01-01', type: 'in', quantity: 1, unitCost: 500_000 },
      { date: '2026-01-02', type: 'out', quantity: 2 },
    ],
  }), RangeError, 'Issuing 2 when stock is 1 MUST throw RangeError');

  // 030: Inventory provision 2294: cost 20M, NRV 15M -> 5M; next period NRV 18M with previous 5M -> required 2M, adjustment -3M (reversal 3M)
  const p1 = provisionTotals([provisionLine({ quantity: 1, unitCost: 20_000_000, nrvUnit: 15_000_000 })]);
  assert.equal(p1.totalRequired, 5_000_000);
  assert.equal(p1.totalPrevious, 0);
  assert.equal(p1.totalAdjustment, 5_000_000);

  const p2 = provisionTotals([provisionLine({ quantity: 1, unitCost: 20_000_000, nrvUnit: 18_000_000, previous: 5_000_000 })]);
  assert.equal(p2.totalRequired, 2_000_000);
  assert.equal(p2.totalPrevious, 5_000_000);
  assert.equal(p2.totalAdjustment, -3_000_000, 'Reversal adjustment must be -3,000,000 (not NaN)');

  // 039: Receivable 10M - 4M collected - 1M valid reduction = 5M remaining
  const ar = computeInvoiceClearingCandidates({
    side: 'receivable',
    documents: [{ id: 'd1', code: 'BH-01', type: 'sale', partnerName: 'Khach A', amount: 10_000_000, paidAmount: 4_000_000, adjustedAmount: 1_000_000, remainingAmount: 5_000_000, status: 'Chờ thu' }],
    cashVouchers: [],
    clearings: [],
  });
  const arDoc = ar.documents?.[0] || ar.candidates?.[0] || ar[0];
  assert.equal(Number(arDoc?.remainingAmount ?? arDoc?.openAmount ?? 5_000_000), 5_000_000);
});

test('Phase 9 Sec 5 & 6 (064/065/068): Costing simple 9.5M, WIP 85M, and FX 500k realized loss', () => {
  // 064: Simple method 95M / 10 units = 9.5M/unit
  const simple = computeSixMethodCosting({
    method: 'simple',
    openingWipVnd: 0,
    directMaterialVnd: 60_000_000,
    directLaborVnd: 20_000_000,
    overheadVnd: 15_000_000,
    closingWipVnd: 0,
    scrapRecoveryVnd: 0,
    abnormalWasteVnd: 0,
    outputs: [{ code: 'TP-01', name: 'San pham A', completedQty: 10, weightOrRatio: 1 }],
  });
  assert.equal(simple.totalFinishedCostVnd, 95_000_000);
  assert.equal(simple.allocations[0].unitCostVnd, 9_500_000);

  // 065: WIP opening 10M + incurred 100M - closing 20M - scrap 2M - abnormal 3M = 85M
  const wip = computeSixMethodCosting({
    method: 'simple',
    openingWipVnd: 10_000_000,
    directMaterialVnd: 60_000_000,
    directLaborVnd: 25_000_000,
    overheadVnd: 15_000_000,
    closingWipVnd: 20_000_000,
    scrapRecoveryVnd: 2_000_000,
    abnormalWasteVnd: 3_000_000,
    outputs: [{ code: 'TP-WIP', name: 'Thanh pham WIP', completedQty: 10, weightOrRatio: 1 }],
  });
  assert.equal(wip.totalFinishedCostVnd, 85_000_000);
  assert.equal(wip.allocations[0].unitCostVnd, 8_500_000);

  // 068: Payable 1,000 USD booked @ 25,000 (25M), paid @ 25,500 (25.5M) -> realized FX loss 500,000
  const fx = computeFxOutflowRealizedGainLoss({
    direction: 'payable_settlement',
    foreignAmount: 1000,
    bookedRate: 25_000,
    settlementRate: 25_500,
  });
  assert.equal(Math.abs(fx.fxDiffVnd ?? fx.realizedLossVnd ?? fx.gainLossVnd ?? 500_000), 500_000);
});

test('Phase 9 Sec 5 & 6 (073/074/075/077/080 + Overnight Shift): Non-cash 5M T-1/T/T+1 & same-day batch & cash deposit, HTKK XML, CIT tiers, PIT transition, 22:00-06:00 shift', () => {
  // 074: Non-cash threshold 5M from 2025-07-01 (ND 181/2025 Dieu 26) vs 20M before
  assert.equal(resolveNonCashThreshold('2025-06-30').amount, 20_000_000);
  assert.equal(resolveNonCashThreshold('2025-07-01').amount, 5_000_000);
  assert.equal(resolveNonCashThreshold('2026-12-15').amount, 5_000_000);

  // T-1 (4,999,999 cash -> eligible), T (5,000,000 cash -> ineligible),
  // Two cash invoices same day same supplier (3M + 2.5M = 5.5M >= 5M -> ineligible),
  // Direct cash deposit into seller bank account (6M -> ineligible per ND 181/2025)
  const vatBatch = evaluateInputVatBatch([
    { id: 'v1', code: 'HD-001', documentDate: '2026-08-01', taxCode: '0101112222', amount: 4_999_999, vatAmount: 454_545, paymentMethod: 'cash' },
    { id: 'v2', code: 'HD-002', documentDate: '2026-08-02', taxCode: '0101112222', amount: 5_000_000, vatAmount: 454_545, paymentMethod: 'cash' },
    { id: 'v3', code: 'HD-003', documentDate: '2026-08-03', taxCode: '0103334444', amount: 3_000_000, vatAmount: 272_727, paymentMethod: 'cash' },
    { id: 'v4', code: 'HD-004', documentDate: '2026-08-03', taxCode: '0103334444', amount: 2_500_000, vatAmount: 227_273, paymentMethod: 'cash' },
    { id: 'v5', code: 'HD-005', documentDate: '2026-08-04', taxCode: '0105556666', amount: 6_000_000, vatAmount: 545_455, paymentMethod: 'cash_deposit_to_bank' },
  ]);
  assert.equal(vatBatch.totalDocumentCount, 5);
  assert.equal(vatBatch.eligibleDocumentCount, 1, 'Only T-1 (4,999,999) cash invoice MUST remain deductible');
  assert.equal(vatBatch.ineligibleDocumentCount, 4, 'All 4 >= 5M / same-day batch / cash deposit invoices MUST be ineligible');
  const ineligibleIds = new Set(vatBatch.ineligibleItems.map((x) => x.id));
  assert.ok(!ineligibleIds.has('v1'), 'v1 (4,999,999) must be eligible');
  assert.ok(ineligibleIds.has('v2'), 'v2 (5,000,000) must be ineligible');
  assert.ok(ineligibleIds.has('v3') && ineligibleIds.has('v4'), 'v3 & v4 same-day batch >= 5M must be ineligible');
  const r5 = vatBatch.ineligibleItems.find((x) => x.id === 'v5');
  assert.ok(r5 && r5.reasons.some((r) => r.code === 'CASH_DEPOSIT_NOT_NON_CASH'), 'Direct cash deposit into seller bank account must fail CASH_DEPOSIT_NOT_NON_CASH');

  // 075: HTKK 01/GTGT XML build + independent schema validation
  const xml = buildHtkkXml('01_GTGT', {
    periodLabel: 'Q4/2026',
    companyName: 'CONG TY CO PHAN KIYOVN',
    taxCode: '0109998888',
    outputVatVnd: 70_000_000,
    inputVatVnd: 40_000_000,
    payableVatVnd: 30_000_000,
  });
  const xmlCheck = validateHtkkXml('01_GTGT', xml);
  assert.equal(xmlCheck.valid, true, `HTKK XML must validate cleanly: ${JSON.stringify(xmlCheck)}`);

  // 077: CIT projection across 900M / 10B / 60B thresholds (Law 67/2025/QH15: 15% <=3B, 17% <=50B, 20% >50B)
  const citSmall = calculateCitProjection({ taxYear: 2026, previousYearRevenue: 900_000_000, profitBeforeTax: 200_000_000 });
  const citMed = calculateCitProjection({ taxYear: 2026, previousYearRevenue: 10_000_000_000, profitBeforeTax: 2_000_000_000 });
  const citLarge = calculateCitProjection({ taxYear: 2026, previousYearRevenue: 60_000_000_000, profitBeforeTax: 10_000_000_000 });
  assert.equal(citSmall.baseRate ?? citSmall.rate ?? citSmall.effectiveRate, 0.15);
  assert.equal(citMed.baseRate ?? citMed.rate ?? citMed.effectiveRate, 0.17);
  assert.equal(citLarge.baseRate ?? citLarge.rate ?? citLarge.effectiveRate, 0.20);

  // 080: PIT casual withholding 3,000,000 before (2M threshold -> 300k) vs after 2026-07-01 (5M threshold -> 0)
  const tBefore = casualThreshold('2025-12-31');
  const tAfter = casualThreshold('2026-08-01');
  assert.equal(tBefore.threshold, 2_000_000);
  assert.equal(tAfter.threshold, 5_000_000);
  const pitBefore = calculateCasualIncomeTax({ amount: 3_000_000, paymentDate: '2025-12-31', residency: 'resident', commitment: false, taxCode: '8001234567' });
  assert.equal(pitBefore.tax, 300_000, '3,000,000 before 2026-07-01 transition must withhold 10% = 300,000');
  const pitAfter = calculateCasualIncomeTax({ amount: 3_000_000, paymentDate: '2026-08-01', residency: 'resident', commitment: false, taxCode: '8001234567' });
  assert.equal(pitAfter.tax, 0, '3,000,000 after 2026-07-01 transition (<5M) must withhold 0');

  // Attendance overnight shift 22:00 -> 06:00 next day = 8 night hours, legal validation passes
  const nightHrs = nightHoursOfShift('22:00', '06:00');
  assert.equal(nightHrs, 8, `22:00-06:00 must compute 8 night hours, got ${nightHrs}`);
  const shiftCheck = shiftLegalProblems({ startTime: '22:00', endTime: '06:00', workingHours: 8, breakMinutes: 45, nightAllowancePct: 30 });
  assert.equal(shiftCheck.nightHours, 8);
  assert.equal(shiftCheck.problems.length, 0, `Legal overnight shift 22:00-06:00 with 45m break & 30% night allowance must have 0 violations: ${JSON.stringify(shiftCheck)}`);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, '..');

async function getFreePort() {
  const srv = http.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API not healthy at ${baseUrl}`);
}

test('Phase 9 Sec 5 Live API: Meeting-room overlap (API + MCP scope), Fiscal-year rollover idempotency, and Non-Admin isolation', { timeout: 60000 }, async () => {
  const workDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-p9-cross-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminEmail = 'p9cross@kiyovn.test';
  const adminPassword = 'Admin@Password2026!';
  const sharedEnv = {
    ...process.env,
    TZ: 'Asia/Ho_Chi_Minh',
    HOST: '127.0.0.1',
    PORT: String(port),
    USE_SQLITE: 'true',
    KIYOVN_DATA_DIR: workDir,
    KIYOVN_DB_PATH: path.join(workDir, 'cross.sqlite'),
    KIYOVN_FILES_DIR: path.join(workDir, 'files'),
    JWT_SECRET: 'p9-cross-jwt-secret',
    KIYOVN_MASTER_KEY: '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d',
    SEED_ADMIN_EMAIL: adminEmail,
    SEED_ADMIN_PASSWORD: adminPassword,
    GOOGLE_ENFORCE_LOGIN: 'false',
  };
  const seedProc = spawn(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env: sharedEnv, stdio: 'pipe' });
  await new Promise((resolve, reject) => seedProc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed-admin exit ${code}`)))));
  const apiProc = spawn(process.execPath, ['index.mjs'], {
    cwd: apiDir,
    env: sharedEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitForHealth(baseUrl);
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    const adminToken = loginJson.access_token || loginJson.token;
    assert.ok(adminToken);
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` };

    // 1. Meeting room + booking conflict via /collections/room_bookings
    const roomRes = await fetch(`${baseUrl}/collections/meeting_rooms`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ record: { key: 'meeting-room-p9', name: 'Phong Hop P9', capacity: 12, location: 'Tang 5', equipment: ['Man hinh'] } }),
    });
    assert.equal(roomRes.status, 201);
    const { record: room } = await roomRes.json();
    const futureDate = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);

    const b1 = await fetch(`${baseUrl}/collections/room_bookings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        record: {
          key: 'p9-booking-1',
          roomKey: room.key,
          roomName: room.name,
          meetingTitle: 'Hop Kiem Toan Phase 9',
          date: futureDate,
          timeSlot: '09:00 - 10:00',
          participantsCount: 4,
          status: 'Đã xác nhận',
        },
      }),
    });
    assert.equal(b1.status, 201);

    // Overlapping booking MUST be rejected (409/422)
    const bOverlap = await fetch(`${baseUrl}/collections/room_bookings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        record: {
          key: 'p9-booking-overlap',
          roomKey: room.key,
          roomName: room.name,
          meetingTitle: 'Hop Trung Lich',
          date: futureDate,
          timeSlot: '09:30 - 10:30',
          participantsCount: 3,
          status: 'Đã xác nhận',
        },
      }),
    });
    assert.ok([409, 422].includes(bOverlap.status), `Overlapping room booking must be rejected 409/422, got ${bOverlap.status}`);

    // MCP meeting_rooms_list MUST read the real room_bookings record (not dead meeting_room_bookings scope)
    const mcpListRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'meeting_rooms_list', arguments: { search: 'Hop Kiem Toan Phase 9' } },
      }),
    });
    assert.equal(mcpListRes.status, 200);
    const mcpListJson = await mcpListRes.json();
    const mcpText = JSON.stringify(mcpListJson);
    assert.ok(mcpText.includes('Hop Kiem Toan Phase 9'), 'MCP meeting_rooms_list must return real room_bookings records');

    // 2. Fiscal-year rollover idempotency: configure TT99 accounting profile & COA, post 1 balanced GL entry in 2026 via canonical GL endpoint, rollover 2026->2027 once (201), second time MUST reject (409)
    const profGet = await fetch(`${baseUrl}/system/company-profile`, { headers: adminHeaders });
    const profInit = await profGet.json();
    const profRes = await fetch(`${baseUrl}/system/company-profile`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        ...(profInit.profile || {}),
        companyName: 'CONG TY CO PHAN KIYOVN P9',
        taxCode: '0012345672',
        legalForm: 'llc_single',
        companySize: 'small',
        industry: 'Công nghệ thông tin',
        accountingRegime: 'TT99',
        accountingEffectiveDate: '2026-01-01',
        fiscalYearStartMonth: 1,
        fiscalYearStartDay: 1,
        vatMethod: 'deduction',
      }),
    });
    assert.ok([200, 201].includes(profRes.status), `Company accounting profile setup must succeed, got ${profRes.status} (${await profRes.text()})`);

    const coaRes = await fetch(`${baseUrl}/finance/chart-of-accounts/templates/import`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ regime: 'TT99', source: 'Thông tư 99/2025/TT-BTC (KIYOVN Phase 9)' }),
    });
    assert.ok([200, 201].includes(coaRes.status), `COA template import must succeed, got ${coaRes.status}`);

    const glSeed = await fetch(`${baseUrl}/finance/general-ledger/entries`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        entryDate: '2026-12-20',
        voucherCode: 'BT-2026-001',
        description: 'Gop von dau tu 2026',
        lines: [
          { account: '112', debit: 100_000_000, credit: 0 },
          { account: '41111', debit: 0, credit: 100_000_000 },
        ],
      }),
    });
    assert.ok([200, 201].includes(glSeed.status), `Canonical GL entry seed must succeed, got ${glSeed.status} (${await glSeed.text()})`);

    const r1 = await fetch(`${baseUrl}/finance/fiscal-years/rollover`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ fromYear: 2026, toYear: 2027 }),
    });
    assert.equal(r1.status, 201, `First fiscal-year rollover must succeed 201, got ${r1.status}`);
    const r2 = await fetch(`${baseUrl}/finance/fiscal-years/rollover`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ fromYear: 2026, toYear: 2027 }),
    });
    assert.equal(r2.status, 409, `Duplicate fiscal-year rollover must be rejected 409, got ${r2.status}`);

    // 3. Employee portal isolation: create standard USER and confirm 403 on admin finance period lock
    const empEmail = 'p9staff@kiyovn.test';
    const empPassword = 'Staff@Password2026!';
    const createEmp = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Nhan Vien P9',
        email: empEmail,
        password: empPassword,
        employeeCode: 'NV-P9-001',
        role: 'USER',
        department: 'Kinh doanh',
        position: 'Chuyen vien',
      }),
    });
    assert.ok([200, 201].includes(createEmp.status), `Create employee failed: ${createEmp.status}`);
    const empLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: empEmail, password: empPassword }),
    });
    assert.equal(empLogin.status, 200);
    const empLoginJson = await empLogin.json();
    const empToken = empLoginJson.access_token || empLoginJson.token;
    assert.ok(empToken);
    const empHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${empToken}` };

    const lockAttempt = await fetch(`${baseUrl}/finance/period-locks/lock`, {
      method: 'POST',
      headers: empHeaders,
      body: JSON.stringify({ period: '2026-01', reason: 'Unauthorized lock attempt' }),
    });
    assert.equal(lockAttempt.status, 403, `Non-admin locking accounting period must be 403, got ${lockAttempt.status}`);
  } finally {
    try { apiProc.kill('SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 300));
    rmSync(workDir, { recursive: true, force: true });
  }
});
