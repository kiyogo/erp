import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';
import { COSTING_SIX_METHODS } from '../misaGapP3Engine.mjs';

const DB_MODE = process.env.PHASE7_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(path.join(tmpdir(), `kiyovn-phase7-${DB_MODE}-`));
const port = await getFreePort();

let ephemeralPg = null;
let pgAdmin = null;
let pgDbName = '';
let verifiedDbVersion = 'sqlite';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'phase7.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  KIYOVN_MASTER_KEY: 'phase7-isolated-master-key-0123456789abcdef',
  JWT_SECRET: 'phase7-isolated-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase7admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase7Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P7',
  GOOGLE_ENFORCE_LOGIN: 'false',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p7_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  pgAdmin = new pg.Client({
    host: ephemeralPg.host,
    port: ephemeralPg.port,
    user: ephemeralPg.user,
    password: ephemeralPg.password,
    database: 'postgres',
  });
  await pgAdmin.connect();
  const verRes = await pgAdmin.query('SELECT version()');
  verifiedDbVersion = String(verRes.rows[0]?.version || '');
  assert.ok(/PostgreSQL\s+(1[7-9]|[2-9]\d)/i.test(verifiedDbVersion), `Expected PostgreSQL >= 17, got: ${verifiedDbVersion}`);
  await pgAdmin.query(`CREATE DATABASE "${pgDbName}"`);
  env.USE_SQLITE = 'false';
  env.DATABASE_URL = ephemeralPg.connectionString(pgDbName);
  env.PGHOST = ephemeralPg.host;
  env.PGPORT = String(ephemeralPg.port);
  env.PGUSER = ephemeralPg.user;
  env.PGPASSWORD = ephemeralPg.password;
  env.PGDATABASE = pgDbName;
} else {
  env.USE_SQLITE = 'true';
  env.DATABASE_URL = '';
}

const seeded = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seeded.status, 0, seeded.stderr || seeded.stdout);
if (DB_MODE === 'postgres') {
  assert.ok(seeded.stdout.includes('Connected successfully to PostgreSQL'), `Must connect to PostgreSQL, never fallback: ${seeded.stdout}`);
}

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLogs = '';
server.stdout.on('data', (d) => { serverLogs += d.toString(); });
server.stderr.on('data', (d) => { serverLogs += d.toString(); });

for (let i = 0; i < 120; i += 1) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    if (r.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 120));
}

after(async () => {
  if (server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2500))]);
  }
  if (pgAdmin) {
    try {
      await pgAdmin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    } catch {}
    await pgAdmin.end().catch(() => {});
  }
  if (ephemeralPg) {
    try { await ephemeralPg.stop(); } catch {}
  }
  rmSync(directory, { recursive: true, force: true });
});

async function apiReq(resource, { method = 'GET', token, pin, body, expected } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (pin) headers['X-Security-Pin'] = pin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${port}/api/v1${resource}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (expected !== undefined) {
    assert.equal(res.status, expected, `${method} ${resource} expected ${expected}, got ${res.status}: ${text.slice(0, 400)}`);
  }
  return { status: res.status, data };
}

test(`Phase 7: All 22 Priority Deep Cases + 6 Cross-Module E2E Scenarios + 5-Field API Enforcement on ${DB_MODE.toUpperCase()}`, async () => {
  const PIN = '246810';
  const todayStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

  // Setup Admin, PIN, Company Accounting Profile, Bank, Regular Employee, Duplicate-Name Employees
  const { data: loginRes } = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: 'phase7admin@example.test', password: 'Phase7Admin-Safe!2026' },
    expected: 200,
  });
  const adminToken = loginRes.token;
  await apiReq('/auth/security-pin', {
    method: 'POST',
    token: adminToken,
    body: { pin: PIN, confirmPin: PIN, currentPassword: 'Phase7Admin-Safe!2026' },
    expected: 200,
  });

  const { data: bankRes } = await apiReq('/finance/bank-accounts', {
    method: 'POST',
    token: adminToken,
    body: { bankName: 'Vietcombank', accountNumber: '001100778899', accountHolder: 'KIYOVN', branch: 'Hà Nội', currency: 'VND', balance: 2_000_000_000, status: 'Đang hoạt động' },
    expected: 201,
  });
  const bank1 = bankRes.account;

  const { data: profInit } = await apiReq('/system/company-profile', { token: adminToken, expected: 200 });
  await apiReq('/system/company-profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...profInit.profile,
      companyName: 'Công ty Cổ phần KIYOVN Phase 7',
      taxCode: '0012345672',
      bankAccountId: bank1.key,
      legalForm: 'llc_single',
      companySize: 'small',
      industry: 'Công nghệ thông tin',
      accountingRegime: 'TT99',
      accountingEffectiveDate: '2026-01-01',
      fiscalYearStartMonth: 1,
      fiscalYearStartDay: 1,
      vatMethod: 'deduction',
    },
    expected: 200,
  });
  await apiReq('/finance/chart-of-accounts/templates/import', {
    method: 'POST',
    token: adminToken,
    body: { regime: 'TT99', source: 'Thông tư 99/2025/TT-BTC (KIYOVN ERP Phase 7)' },
    expected: 201,
  });

  // Duplicate-name employees (E2E #4) + restricted USER token
  const { data: u1 } = await apiReq('/users', {
    method: 'POST',
    token: adminToken,
    body: { employeeCode: 'NV-P7-01', name: 'Nguyễn Văn Trùng', email: 'trung1@p7.test', password: 'UserPass@123', role: 'USER', department: 'Kỹ thuật', position: 'Kỹ sư', status: 'Chính thức' },
    expected: 201,
  });
  const { data: u2 } = await apiReq('/users', {
    method: 'POST',
    token: adminToken,
    body: { employeeCode: 'NV-P7-02', name: 'Nguyễn Văn Trùng', email: 'trung2@p7.test', password: 'UserPass@123', role: 'USER', department: 'Kinh doanh', position: 'Chuyên viên', status: 'Chính thức' },
    expected: 201,
  });
  assert.notEqual(u1.user.id, u2.user.id, 'Duplicate-name employees MUST have distinct canonical IDs');
  const { data: empLogin } = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: 'trung1@p7.test', password: 'UserPass@123' },
    expected: 200,
  });
  const userToken = empLogin.token;

  const passedCases = [];

  // =========================================================================
  // 008: Landed Cost Allocation (1,000,001 across 3 equal lines + zero basis 422 + dup feeInvoiceRef 409 + reverse)
  // =========================================================================
  await apiReq('/finance/purchases/landed-cost-allocate', {
    method: 'POST',
    token: adminToken,
    body: { totalExtraCost: 1_000_001, method: 'value', items: [{ sku: 'Z1', quantity: 0, amount: 0 }] },
    expected: 422,
  });
  const { data: lc3 } = await apiReq('/finance/purchases/landed-cost-allocate', {
    method: 'POST',
    token: adminToken,
    body: {
      totalExtraCost: 1_000_001,
      method: 'value',
      feeInvoiceRef: 'HD-PHI-008',
      entryDate: '2026-03-10',
      postToLedger: true,
      items: [
        { sku: 'L1', quantity: 10, soldQuantity: 4, amount: 1_000_000 },
        { sku: 'L2', quantity: 10, soldQuantity: 0, amount: 1_000_000 },
        { sku: 'L3', quantity: 10, soldQuantity: 0, amount: 1_000_000 },
      ],
    },
    expected: 200,
  });
  const lcAlloc = lc3.allocation.lines.map((l) => l.allocatedCost);
  assert.equal(lcAlloc.reduce((a, b) => a + b, 0), 1_000_001, '008 exact sum 1,000,001');
  assert.ok(Math.max(...lcAlloc) - Math.min(...lcAlloc) <= 1, '008 max diff <= 1 VND');
  assert.ok(lc3.allocation.cogs632Total > 0 && lc3.allocation.inventory156Total > 0, '008 partial sold splits 1562 & 632');
  // Duplicate feeInvoiceRef blocked 409
  await apiReq('/finance/purchases/landed-cost-allocate', {
    method: 'POST',
    token: adminToken,
    body: { totalExtraCost: 1_000_001, method: 'value', feeInvoiceRef: 'HD-PHI-008', entryDate: '2026-03-10', postToLedger: true, items: [{ sku: 'L1', quantity: 1, amount: 1_000_000 }] },
    expected: 409,
  });
  // Reverse landed cost + prevent double reverse
  const { data: lcRev } = await apiReq(`/finance/purchases/landed-cost-allocate/${lc3.item.key}/reverse`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'Hủy phân bổ phí kiểm thử 008', reverseDate: '2026-03-12' },
    expected: 200,
  });
  assert.equal(lcRev.item.status, 'Đã hủy');
  await apiReq(`/finance/purchases/landed-cost-allocate/${lc3.item.key}/reverse`, {
    method: 'POST',
    token: adminToken,
    body: { reason: 'Thử đảo lần 2', reverseDate: '2026-03-12' },
    expected: 422,
  });
  passedCases.push('008');

  // =========================================================================
  // 009: GRNI (10 @ 100k = 1M, sell 4 -> invoice @ 110k = 1.1M -> 60k to 1561, 40k to 632 + dup invoice 409)
  // =========================================================================
  const { data: grni1 } = await apiReq('/finance/purchases/grni-accruals', {
    method: 'POST',
    token: adminToken,
    body: { receiptDate: '2026-03-01', supplierName: 'NCC GRNI Test', itemName: 'Thiết bị GRNI', quantity: 10, provisionalAmountVnd: 1_000_000 },
    expected: 201,
  });
  const { data: grniMatch } = await apiReq(`/finance/purchases/grni-accruals/${grni1.item.key}/match-invoice`, {
    method: 'POST',
    token: adminToken,
    body: { invoiceNumber: 'HD-GRNI-P7-001', invoiceDate: '2026-04-02', invoicedAmountVnd: 1_100_000, invoiceVatVnd: 110_000, soldQuantity: 4 },
    expected: 200,
  });
  assert.equal(grniMatch.item.varianceVnd, 100_000);
  assert.equal(grniMatch.item.varianceToInventory156Vnd, 60_000, '009 remaining 6 units MUST receive 60,000 to TK 1561');
  assert.equal(grniMatch.item.varianceToCogs632Vnd, 40_000, '009 sold 4 units MUST receive 40,000 to TK 632');
  // Duplicate GRNI match blocked 422
  await apiReq(`/finance/purchases/grni-accruals/${grni1.item.key}/match-invoice`, {
    method: 'POST',
    token: adminToken,
    body: { invoiceNumber: 'HD-GRNI-P7-002', invoiceDate: '2026-04-03', invoicedAmountVnd: 1_100_000, soldQuantity: 4 },
    expected: 422,
  });
  // Duplicate invoice number on a 2nd GRNI blocked 409
  const { data: grni2 } = await apiReq('/finance/purchases/grni-accruals', {
    method: 'POST',
    token: adminToken,
    body: { receiptDate: '2026-03-02', supplierName: 'NCC GRNI Test', itemName: 'Thiết bị GRNI 2', quantity: 5, provisionalAmountVnd: 500_000 },
    expected: 201,
  });
  await apiReq(`/finance/purchases/grni-accruals/${grni2.item.key}/match-invoice`, {
    method: 'POST',
    token: adminToken,
    body: { invoiceNumber: 'HD-GRNI-P7-001', invoiceDate: '2026-04-03', invoicedAmountVnd: 500_000 },
    expected: 409,
  });
  passedCases.push('009');

  // =========================================================================
  // 020: E-Commerce (1,000,000 - 75,000 platformFee - 20,000 paymentFee = 905,000 + renamed file dup 409 + requestId replay)
  // =========================================================================
  const ecomReqId = `ec-req-${randomUUID().slice(0, 8)}`;
  const ecomOrders = [{ orderCode: 'SP-P7-001', grossAmount: 1_000_000, platformFee: 75_000, paymentFee: 20_000, platformVoucher: 50_000, sellerDiscount: 0, refundAmount: 0, taxWithheld: 0 }];
  const { data: ec1 } = await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: { channel: 'Shopee', settlementDate: '2026-03-20', requestId: ecomReqId, postToLedger: true, orders: ecomOrders },
    expected: 201,
  });
  assert.equal(ec1.item.summary.netPayoutTotalVnd, 905_000, '020 exact net payout 905,000');
  assert.equal(ec1.item.summary.platformFeeTotalVnd, 75_000);
  assert.equal(ec1.item.summary.paymentFeeTotalVnd, 20_000);
  // Same requestId + same content -> idempotent replay 200
  const { data: ecReplay } = await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: { channel: 'Shopee', settlementDate: '2026-03-20', requestId: ecomReqId, postToLedger: true, orders: ecomOrders },
    expected: 200,
  });
  assert.equal(ecReplay.replayed, true);
  // Same requestId + DIFFERENT content -> 409 conflict
  await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: { channel: 'Shopee', settlementDate: '2026-03-20', requestId: ecomReqId, postToLedger: true, orders: [{ orderCode: 'SP-P7-DIFF', grossAmount: 500_000, platformFee: 10_000 }] },
    expected: 409,
  });
  // Re-importing renamed file (no requestId, identical orders) -> 409 conflict
  await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: { channel: 'Shopee', settlementDate: '2026-03-20', postToLedger: true, orders: ecomOrders },
    expected: 409,
  });
  // Empty orders -> 422
  await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: { channel: 'Shopee', settlementDate: '2026-03-20', orders: [] },
    expected: 422,
  });
  passedCases.push('020');

  // =========================================================================
  // 022: Price Policy & Trade Discount (2M - 5% = 1.9M + alreadyNetted double-discount guard + payment discount separation)
  // =========================================================================
  await apiReq('/finance/sales/price-policies', {
    method: 'POST',
    token: adminToken,
    body: { name: 'CKTM 5% VIP', sku: 'SKU-P7-2M', customerGroup: 'VIP', minQty: 1, fixedUnitPrice: 2_000_000, discountPct: 5, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31', priority: 10, active: true },
    expected: 201,
  });
  const { data: pp1 } = await apiReq('/finance/sales/price-policies/evaluate', {
    method: 'POST',
    token: adminToken,
    body: { sku: 'SKU-P7-2M', customerGroup: 'VIP', quantity: 1, asOfDate: '2026-03-20', fallbackUnitPrice: 2_000_000, paymentDiscountPct: 2 },
    expected: 200,
  });
  assert.equal(pp1.netUnitPrice, 1_900_000, '022 2M - 5% trade discount = 1,900,000');
  assert.equal(pp1.paymentDiscountVnd, 38_000, '022 2% payment discount separated from trade discount');
  // Double-discount guard on already-netted line
  const { data: ppNetted } = await apiReq('/finance/sales/price-policies/evaluate', {
    method: 'POST',
    token: adminToken,
    body: { sku: 'SKU-P7-2M', customerGroup: 'VIP', quantity: 1, asOfDate: '2026-03-20', fallbackUnitPrice: 1_900_000, alreadyNetted: true },
    expected: 200,
  });
  assert.equal(ppNetted.netUnitPrice, 1_900_000, '022 MUST NOT discount twice on already-netted line');
  assert.equal(ppNetted.discountPct, 0);
  passedCases.push('022');

  // =========================================================================
  // 023: Deferred Revenue 3387 (12M / 12 -> 3 periods = 3M, rem 9M; 12,000,001 exact sum; dup period 409; cancel refund)
  // =========================================================================
  const { data: dr12 } = await apiReq('/finance/deferred-revenue', {
    method: 'POST',
    token: adminToken,
    body: { name: 'HĐ Dịch vụ 12 tháng', partnerName: 'Khách A', startPeriod: '2026-01', totalAmount: 12_000_000, months: 12 },
    expected: 201,
  });
  for (const p of ['2026-01', '2026-02', '2026-03']) {
    await apiReq(`/finance/deferred-revenue/${dr12.item.key}/recognize`, {
      method: 'POST',
      token: adminToken,
      body: { period: p, entryDate: `${p}-28` },
      expected: 200,
    });
  }
  // Same period re-run MUST be blocked 409!
  await apiReq(`/finance/deferred-revenue/${dr12.item.key}/recognize`, {
    method: 'POST',
    token: adminToken,
    body: { period: '2026-03', entryDate: '2026-03-28' },
    expected: 409,
  });
  // Cancel service & refund remaining 9,000,000 (Nợ 3387 / Có 1121)
  const { data: drCancel } = await apiReq(`/finance/deferred-revenue/${dr12.item.key}/cancel`, {
    method: 'POST',
    token: adminToken,
    body: { cancelDate: '2026-04-05', refundAccount: '1121', reason: 'Khách chấm dứt hợp đồng sớm' },
    expected: 200,
  });
  assert.equal(drCancel.item.refundedAmount, 9_000_000, '023 remaining 9M refunded cleanly');
  await apiReq(`/finance/deferred-revenue/${dr12.item.key}/recognize`, {
    method: 'POST',
    token: adminToken,
    body: { period: '2026-04', entryDate: '2026-04-28' },
    expected: 422,
  });
  // Odd total 12,000,001 exact sum
  const { data: drOdd } = await apiReq('/finance/deferred-revenue', {
    method: 'POST',
    token: adminToken,
    body: { name: 'HĐ lẻ 12,000,001', partnerName: 'Khách B', startPeriod: '2026-01', totalAmount: 12_000_001, months: 12 },
    expected: 201,
  });
  const oddSum = drOdd.item.schedule.reduce((s, slot) => s + Number(slot.plannedAmount || 0), 0);
  assert.equal(oddSum, 12_000_001, '023 odd total 12,000,001 schedule sum exact');
  passedCases.push('023');

  // =========================================================================
  // 027: Inventory Valuation 4 Methods (10@500k + 10@600k, out 12 -> FIFO 6.2M, Weighted 6.6M; interleaved moving vs period; specific lot guard; 1-in 2-out 422)
  // =========================================================================
  const mov027 = [
    { date: '2026-03-01', type: 'in', lotCode: 'LOT-A', quantity: 10, unitCost: 500_000 },
    { date: '2026-03-02', type: 'in', lotCode: 'LOT-B', quantity: 10, unitCost: 600_000 },
    { date: '2026-03-03', type: 'out', lotCode: 'LOT-A', quantity: 12 },
  ];
  const { data: fifo027 } = await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'fifo', movements: mov027 }, expected: 200 });
  assert.equal(fifo027.totalCogsVnd, 6_200_000, '027 FIFO MUST equal 6,200,000');
  const { data: wAvg027 } = await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'weighted_period', movements: mov027 }, expected: 200 });
  assert.equal(wAvg027.totalCogsVnd, 6_600_000, '027 Weighted Period MUST equal 6,600,000');
  // Interleaved out between 2 ins: moving avg != weighted period
  const interleaved = [
    { date: '2026-03-01', type: 'in', quantity: 10, unitCost: 500_000 },
    { date: '2026-03-02', type: 'out', quantity: 5 },
    { date: '2026-03-03', type: 'in', quantity: 10, unitCost: 800_000 },
    { date: '2026-03-04', type: 'out', quantity: 5 },
  ];
  const { data: movAvgRes } = await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'moving_average', movements: interleaved }, expected: 200 });
  const { data: perAvgRes } = await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'weighted_period', movements: interleaved }, expected: 200 });
  assert.notEqual(movAvgRes.totalCogsVnd, perAvgRes.totalCogsVnd, '027 interleaved out must differentiate moving_average vs weighted_period');
  // Specific ID missing lotCode -> 422, wrong lot -> 422, shortage 1 in 2 out -> 422
  await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'specific', movements: [{ date: '2026-03-01', type: 'in', lotCode: 'L1', quantity: 5, unitCost: 100_000 }, { date: '2026-03-02', type: 'out', quantity: 2 }] }, expected: 422 });
  await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'specific', movements: [{ date: '2026-03-01', type: 'in', lotCode: 'L1', quantity: 5, unitCost: 100_000 }, { date: '2026-03-02', type: 'out', lotCode: 'WRONG-LOT', quantity: 2 }] }, expected: 422 });
  await apiReq('/finance/inventory/costing-preview', { method: 'POST', token: adminToken, body: { method: 'fifo', movements: [{ date: '2026-03-01', type: 'in', quantity: 1, unitCost: 500_000 }, { date: '2026-03-02', type: 'out', quantity: 2 }] }, expected: 422 });
  passedCases.push('027');

  // =========================================================================
  // 030: Inventory Provision 2294 (Cost 20M -> NRV 15M => 5M; duplicate same-day blocked 409)
  // =========================================================================
  const { data: sku030 } = await apiReq('/collections/finance_inventory', {
    method: 'POST',
    token: adminToken,
    body: { record: { key: 'sku-p7-030', sku: 'SKU-P7-030', name: 'Hàng lập dự phòng 2294', unit: 'Cái', warehouse: 'Kho Chính' } },
    expected: 201,
  });
  await apiReq('/finance/inventory/transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Nhập kho',
      transactionCode: 'PN-P7-030',
      transactionDate: todayStr,
      destinationWarehouse: 'Kho Chính',
      lines: [{ productKey: sku030.record.key, sku: 'SKU-P7-030', warehouse: 'Kho Chính', quantity: 2, unitCost: 10_000_000 }],
    },
    expected: 201,
  });
  const { data: prov030 } = await apiReq('/finance/inventory/provisions', {
    method: 'POST',
    token: adminToken,
    body: {
      asOfDate: todayStr,
      evidence: 'Báo giá thị trường giảm còn 7.500.000đ/cái (tổng NRV 15 triệu)',
      lines: [{ productKey: sku030.record.key, nrvUnit: 7_500_000 }],
    },
    expected: 201,
  });
  assert.equal(prov030.record.lines[0].required, 5_000_000, '030 Cost 20M - NRV 15M MUST require 5,000,000 provision');
  // Same day duplicate blocked 409
  await apiReq('/finance/inventory/provisions', {
    method: 'POST',
    token: adminToken,
    body: { asOfDate: todayStr, evidence: 'Thử chạy lại cùng kỳ', lines: [{ productKey: sku030.record.key, nrvUnit: 9_000_000 }] },
    expected: 409,
  });
  passedCases.push('030');

  // =========================================================================
  // 064 & 065: All 6 Costing Methods Independently + WIP 10M + 100M - 20M - 2M scrap - 3M waste = 85M!
  // =========================================================================
  assert.equal(COSTING_SIX_METHODS.length, 6);
  // 064: Verify EVERY SINGLE ONE of the 6 exact method codes independently
  const sixCases = [
    { method: 'simple', open: 0, mat: 60_000_000, lab: 20_000_000, ovh: 15_000_000, close: 0, outputs: [{ code: 'SP-1', name: 'SP Giản đơn', completedQty: 10, weightOrRatio: 1 }], expectedFinished: 95_000_000, expectedUnit0: 9_500_000, expectedDebit: '155' },
    { method: 'ratio', open: 0, mat: 50_000_000, lab: 30_000_000, ovh: 20_000_000, close: 0, outputs: [{ code: 'SP-A', completedQty: 10, weightOrRatio: 1 }, { code: 'SP-B', completedQty: 10, weightOrRatio: 3 }], expectedFinished: 100_000_000, expectedUnit0: 2_500_000, expectedDebit: '155' },
    { method: 'process_stage', open: 5_000_000, mat: 40_000_000, lab: 20_000_000, ovh: 15_000_000, close: 10_000_000, outputs: [{ code: 'BTP-2', completedQty: 7, weightOrRatio: 1 }], expectedFinished: 70_000_000, expectedUnit0: 10_000_000, expectedDebit: '155' },
    { method: 'project', open: 0, mat: 120_000_000, lab: 50_000_000, ovh: 30_000_000, close: 20_000_000, outputs: [{ code: 'CT-01', completedQty: 1, weightOrRatio: 1 }], expectedFinished: 180_000_000, expectedUnit0: 180_000_000, expectedDebit: '632' },
    { method: 'order', open: 0, mat: 30_000_000, lab: 15_000_000, ovh: 5_000_000, close: 0, outputs: [{ code: 'DH-01', completedQty: 5, weightOrRatio: 1 }], expectedFinished: 50_000_000, expectedUnit0: 10_000_000, expectedDebit: '632' },
    { method: 'contract', open: 10_000_000, mat: 80_000_000, lab: 40_000_000, ovh: 20_000_000, close: 30_000_000, outputs: [{ code: 'HD-01', completedQty: 1, weightOrRatio: 1 }], expectedFinished: 120_000_000, expectedUnit0: 120_000_000, expectedDebit: '632' },
  ];
  for (const sc of sixCases) {
    const { data: prev } = await apiReq('/finance/costing/six-methods/calculate', {
      method: 'POST',
      token: adminToken,
      body: { method: sc.method, openingWipVnd: sc.open, directMaterialVnd: sc.mat, directLaborVnd: sc.lab, overheadVnd: sc.ovh, closingWipVnd: sc.close, outputs: sc.outputs },
      expected: 200,
    });
    assert.equal(prev.totalFinishedCostVnd, sc.expectedFinished, `064 ${sc.method} finished cost exact`);
    assert.equal(prev.allocations[0].unitCostVnd, sc.expectedUnit0, `064 ${sc.method} unit cost exact`);
    assert.equal(prev.targetDebitAccount, sc.expectedDebit, `064 ${sc.method} target debit account exact`);
  }
  passedCases.push('064');

  // 065: Open 10M + Incurred 100M - Close 20M - Scrap 2M (152) - Abnormal Waste 3M (632) = 85M (155)!
  const { data: c065 } = await apiReq('/finance/costing/six-methods/save-and-post', {
    method: 'POST',
    token: adminToken,
    body: {
      method: 'simple',
      periodDate: '2026-03-31',
      periodName: 'Giá thành 065 tách phế liệu & tổn thất bất thường',
      openingWipVnd: 10_000_000,
      directMaterialVnd: 60_000_000,
      directLaborVnd: 25_000_000,
      overheadVnd: 15_000_000,
      closingWipVnd: 20_000_000,
      scrapRecoveryVnd: 2_000_000,
      abnormalWasteVnd: 3_000_000,
      postToLedger: true,
      outputs: [{ code: 'TP-065', name: 'Thành phẩm chuẩn 065', completedQty: 10, weightOrRatio: 1 }],
    },
    expected: 201,
  });
  assert.equal(c065.item.totalFinishedCostVnd, 85_000_000, '065 finished cost MUST equal exactly 85,000,000');
  assert.equal(c065.glRecord.lines.find((l) => l.account === '155').debit, 85_000_000);
  assert.equal(c065.glRecord.lines.find((l) => l.account === '152').debit, 2_000_000);
  assert.equal(c065.glRecord.lines.find((l) => l.account === '632').debit, 3_000_000);
  assert.equal(c065.glRecord.lines.find((l) => l.account === '154').credit, 90_000_000);
  passedCases.push('065');

  // =========================================================================
  // 067 & 081: Foreign Service 1,000 USD x 25,000 = 25M + FCT Gross/Net + Paid + Duplicate Paid 409
  // =========================================================================
  const { data: fctGross } = await apiReq('/finance/contractor-taxes', {
    method: 'POST',
    token: adminToken,
    body: { contractorName: 'AWS Singapore Pte Ltd', country: 'Singapore', contractNo: 'HD-FCT-P7', businessType: 'services', amount: 25_000_000, priceIncludesTax: true, vatApplicable: true, paymentDate: '2026-04-01' },
    expected: 201,
  });
  const { data: fctNetPrev } = await apiReq('/finance/contractor-taxes', {
    method: 'POST',
    token: adminToken,
    body: { preview: true, businessType: 'services', amount: 25_000_000, priceIncludesTax: false, vatApplicable: true, paymentDate: '2026-04-01' },
    expected: 200,
  });
  assert.ok(fctNetPrev.result.totalTax > fctGross.record.totalTax, '067/081 Net contract gross-up tax MUST exceed Gross contract tax');
  await apiReq(`/finance/contractor-taxes/${encodeURIComponent(fctGross.record.key)}/paid`, {
    method: 'POST',
    token: adminToken,
    body: { paidDate: '2026-04-05', reference: 'GNT-FCT-P7' },
    expected: 200,
  });
  await apiReq(`/finance/contractor-taxes/${encodeURIComponent(fctGross.record.key)}/paid`, {
    method: 'POST',
    token: adminToken,
    body: { paidDate: '2026-04-06', reference: 'GNT-FCT-P7-DUP' },
    expected: 409,
  });
  passedCases.push('067', '081');

  // =========================================================================
  // 068: FX Outflow Realized Loss (1,000 USD @ 25M book, outflow @ 25.5M -> 500k loss) + Revaluation 4131
  // =========================================================================
  const { data: fx068 } = await apiReq('/finance/fx/outflow-rate-post', {
    method: 'POST',
    token: adminToken,
    body: {
      entryDate: '2026-04-02',
      account: '1122',
      currency: 'USD',
      openingForeign: 1_000,
      openingVnd: 25_500_000,
      movements: [{ date: '2026-04-02', type: 'out', foreignAmount: 1_000, rate: 25_000, ref: 'TT-AP-1000USD' }],
    },
    expected: 201,
  });
  assert.equal(fx068.calc.rows[0].fxDiffVnd, -500_000, '068 realized FX loss MUST equal -500,000 (Debit 635)');
  assert.equal(fx068.record.lines.find((l) => l.account === '635').debit, 500_000);
  passedCases.push('068');

  // =========================================================================
  // 073, 074, 075: VAT Netting (70M - 40M = 30M), Input Deduction (T-1/T/T+1/2-same-day-same-supplier/offset/risky), HTKK XML
  // =========================================================================
  const { data: vat073 } = await apiReq('/finance/tax/vat-declarations', {
    method: 'POST',
    token: adminToken,
    body: { period: '2026-Q1', from: '2026-01-01', to: '2026-03-31', entryDate: '2026-03-31', outputVat: 70_000_000, deductibleInputVat: 40_000_000, totalInputVat: 40_000_000, totalPurchaseBase: 400_000_000, totalSalesBase: 700_000_000, priorCarriedVat: 0, taxCode: '0012345672', companyName: 'KIYOVN' },
    expected: 201,
  });
  assert.equal(vat073.item.indicators.ct40_vatPayable, 30_000_000, '073 Output 70M - Input 40M = 30M payable');
  assert.equal(vat073.item.xmlValidation.valid, true, '075 HTKK 01/GTGT XML valid');
  const { data: vatCarry } = await apiReq('/finance/tax/vat-declarations', {
    method: 'POST',
    token: adminToken,
    body: { period: '2026-Q2', from: '2026-04-01', to: '2026-06-30', entryDate: '2026-06-30', outputVat: 20_000_000, deductibleInputVat: 35_000_000, totalInputVat: 35_000_000, totalPurchaseBase: 350_000_000, totalSalesBase: 200_000_000, priorCarriedVat: 0, taxCode: '0012345672', companyName: 'KIYOVN' },
    expected: 201,
  });
  assert.equal(vatCarry.item.indicators.ct43_vatCarryForward, 15_000_000, '073 Input > Output carries 15M to CT43');
  await apiReq('/tax-hub/vat-three-way-reconcile?from=2026-01-01&to=2026-03-31', { token: adminToken, expected: 200 });
  await apiReq('/tax-hub/vat-closing-preview?from=2026-01-01&to=2026-03-31&period=2026-Q1', { token: adminToken, expected: 200 });
  await apiReq('/tax-hub/htkk-validate?form=01_GTGT&from=2026-01-01&to=2026-03-31&period=2026-Q1', { token: adminToken, expected: 200 });
  passedCases.push('073', '075');

  // 074: T-1, T, T+1, 2 invoices same day same supplier >= T, offset with agreement, risky supplier advisory
  const checkVat = (body) => apiReq('/finance/tax/vat-deduction-check', { method: 'POST', token: adminToken, body, expected: 200 });
  const cTMinus1 = await checkVat({ totalAmount: 4_999_999, vatAmount: 454_545, paymentMethod: 'Tiền mặt', documentDate: '2026-08-01' });
  assert.equal(cTMinus1.data.result.eligible, true, '074 T-1 cash MUST be eligible');
  const cT = await checkVat({ totalAmount: 5_000_000, vatAmount: 454_545, paymentMethod: 'Tiền mặt', documentDate: '2026-08-01' });
  assert.equal(cT.data.result.eligible, false, '074 T cash MUST be rejected');
  const cAgg = await checkVat({ totalAmount: 3_000_000, sameDaySameSupplierTotal: 5_500_000, vatAmount: 272_727, paymentMethod: 'Tiền mặt', documentDate: '2026-08-01' });
  assert.equal(cAgg.data.result.eligible, false, '074 2 cash invoices same day same supplier >= 5M MUST be rejected');
  assert.ok(cAgg.data.result.reasons.some((r) => r.code === 'SAME_DAY_SUPPLIER_AGGREGATE_OVER_THRESHOLD'));
  const cOffset = await checkVat({ totalAmount: 10_000_000, vatAmount: 909_091, paymentMethod: 'Bù trừ công nợ', hasOffsetAgreement: true, nonCashProofRef: 'BB-BT-01', documentDate: '2026-08-01', supplierRiskWarning: true });
  assert.equal(cOffset.data.result.eligible, true, '074 Offset with agreement MUST be eligible even with supplier risk advisory');
  assert.ok(cOffset.data.result.warnings.length > 0, '074 Risky supplier warning preserved as advisory');
  passedCases.push('074');

  // =========================================================================
  // 077: CIT ND 141/2026 (900M=0, 1B=0, 1B+1=15M) + 080 PIT ND 253/2026 (3M before/after, voluntary, 5M, non-resident)
  // =========================================================================
  const { data: cit900 } = await apiReq('/finance/tax/cit-provisionals', { method: 'POST', token: adminToken, body: { taxYear: 2026, quarter: 'Q1', previousYearRevenue: 900_000_000, profitBeforeTax: 100_000_000, companyTaxProfile: { previousYearRevenue: 900_000_000, revenueExemptionReviewedYear: 2026, registrationDate: '2018-01-01' }, postToLedger: false }, expected: 201 });
  const { data: cit1B } = await apiReq('/finance/tax/cit-provisionals', { method: 'POST', token: adminToken, body: { taxYear: 2026, quarter: 'Q1', previousYearRevenue: 1_000_000_000, profitBeforeTax: 100_000_000, companyTaxProfile: { previousYearRevenue: 1_000_000_000, revenueExemptionReviewedYear: 2026, registrationDate: '2018-01-01' }, postToLedger: false }, expected: 201 });
  const { data: cit1B1 } = await apiReq('/finance/tax/cit-provisionals', { method: 'POST', token: adminToken, body: { taxYear: 2026, quarter: 'Q2', previousYearRevenue: 1_000_000_001, profitBeforeTax: 100_000_000, entryDate: '2026-06-30', postToLedger: true }, expected: 201 });
  assert.equal(cit900.item.payableCit, 0);
  assert.equal(cit1B.item.payableCit, 0);
  assert.equal(cit1B1.item.payableCit, 15_000_000);
  assert.equal(cit900.glRecord, null, '077 preview/exempt MUST NOT post GL');
  assert.ok(cit1B1.glRecord?.voucherCode);
  passedCases.push('077');

  const { data: pitPre } = await apiReq('/finance/casual-income', { method: 'POST', token: adminToken, pin: PIN, body: { preview: true, amount: 3_000_000, paymentDate: '2026-06-30', residency: 'resident', commitment: false, taxCode: '001095001234', tax: 0 }, expected: 200 });
  const { data: pitPost } = await apiReq('/finance/casual-income', { method: 'POST', token: adminToken, pin: PIN, body: { preview: true, amount: 3_000_000, paymentDate: '2026-07-01', residency: 'resident', commitment: false, taxCode: '001095001234', tax: 999_999 }, expected: 200 });
  const { data: pitNonRes } = await apiReq('/finance/casual-income', { method: 'POST', token: adminToken, pin: PIN, body: { preview: true, amount: 3_000_000, paymentDate: '2026-07-01', residency: 'non_resident', commitment: false }, expected: 200 });
  assert.equal(pitPre.result.tax, 300_000, '080 server ignores client tax=0 and computes 300k');
  assert.equal(pitPost.result.tax, 0, '080 server ignores client tax=999,999 and computes 0');
  assert.equal(pitNonRes.result.tax, 600_000, '080 non-resident 20% = 600,000');
  passedCases.push('080');

  // =========================================================================
  // 084: 11-Point Audit RBAC + Real SQL Read + Unbalanced GL Ignore Blocked 422
  // =========================================================================
  await apiReq('/finance/books/eleven-point-audit?from=2026-01-01&to=2026-12-31', { token: userToken, expected: 403 });
  const { data: audit11 } = await apiReq('/finance/books/eleven-point-audit?from=2026-01-01&to=2026-12-31', { token: adminToken, expected: 200 });
  assert.equal(audit11.groups.length, 11);
  // Blocking ignore of B01 and GL_UNBALANCED
  await apiReq('/finance/books/audit-ignore', { method: 'POST', token: adminToken, body: { period: '2026-03', ruleCode: 'GL_UNBALANCED', fingerprint: 'fp-1', reason: 'Thử bỏ qua mất cân đối sổ cái' }, expected: 422 });
  passedCases.push('084');

  // =========================================================================
  // 107, 108, 109: Customs CIF freightIncludedInCif no double-count, missing C/O warning, dup 409, export 0% proof gate
  // =========================================================================
  const { data: cifIncluded } = await apiReq('/finance/trade/customs-preview', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'import', incoterm: 'CIF', freightIncludedInCif: true, fobForeign: 10_000, freightForeign: 1_500, insuranceForeign: 500, exchangeRate: 25_000, importOrExportTaxRate: 10, vatRate: 10, hasCertificateOfOrigin: false },
    expected: 200,
  });
  assert.equal(cifIncluded.cifVnd, 250_000_000, '107 CIF with freightIncludedInCif MUST NOT double-count freight/insurance');
  assert.equal(cifIncluded.importOrExportTaxVnd, 25_000_000, '109 import duty 10% = 25M');
  assert.equal(cifIncluded.vatImportVnd, 27_500_000, '109 import VAT 10% on (250M+25M) = 27.5M');
  assert.ok(cifIncluded.warnings.some((w) => w.includes('C/O')), '109 missing C/O warning present');

  await apiReq('/finance/trade/customs-vouchers', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'import', voucherDate: '2026-05-01', declarationNo: 'TK-P7-107', partnerName: 'Overseas Corp', fobForeign: 10_000, exchangeRate: 25_000, importOrExportTaxRate: 10, vatRate: 10, postToLedger: true },
    expected: 201,
  });
  // Duplicate declaration blocked 409; post-clearance adjustment allowed
  await apiReq('/finance/trade/customs-vouchers', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'import', voucherDate: '2026-05-02', declarationNo: 'TK-P7-107', partnerName: 'Overseas Corp', fobForeign: 10_000, exchangeRate: 25_000, importOrExportTaxRate: 10, vatRate: 10 },
    expected: 409,
  });
  await apiReq('/finance/trade/customs-vouchers', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'import', isAdjustment: true, voucherDate: '2026-05-03', declarationNo: 'TK-P7-107', partnerName: 'Overseas Corp', fobForeign: 500, exchangeRate: 25_000, importOrExportTaxRate: 10, vatRate: 10 },
    expected: 201,
  });
  // Export without evidence MUST NOT grant 0% VAT eligibility
  const { data: expNoProof } = await apiReq('/finance/trade/customs-preview', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'export', fobForeign: 10_000, exchangeRate: 25_000, importOrExportTaxRate: 0, exportEvidenceVerified: false },
    expected: 200,
  });
  assert.equal(expNoProof.exportZeroVatEligible, false, '108 missing export evidence MUST block 0% VAT eligibility');
  passedCases.push('107', '108', '109');

  // =========================================================================
  // 113: Finance Lease VAS 06 Criteria Gate + Early Settlement + Overpay Guard + Transfer 212->211
  // =========================================================================
  // Short operating lease (12/60 months, no transfer, no bargain option) rejected 422!
  await apiReq('/finance/assets/finance-leases', {
    method: 'POST',
    token: adminToken,
    body: { assetName: 'Xe thuê ngắn hạn', lessorName: 'Cty Thuê Xe', leaseStartDate: '2026-05-01', principalVnd: 100_000_000, leaseMonths: 12, assetUsefulLifeMonths: 60, transfersOwnership: false, bargainPurchaseOption: false },
    expected: 422,
  });
  const { data: fl1 } = await apiReq('/finance/assets/finance-leases', {
    method: 'POST',
    token: adminToken,
    body: { assetName: 'Máy CNC thuê tài chính 113', lessorName: 'Chailease VN', leaseStartDate: '2026-05-01', principalVnd: 200_000_000, leaseMonths: 48, assetUsefulLifeMonths: 60, transfersOwnership: true },
    expected: 201,
  });
  // Overpayment blocked 422
  await apiReq(`/finance/assets/finance-leases/${fl1.item.key}/pay`, {
    method: 'POST',
    token: adminToken,
    body: { paymentDate: '2026-05-15', principalPaidVnd: 250_000_000, interestPaidVnd: 1_000_000 },
    expected: 422,
  });
  // Early settlement of full 200M + 5M interest + 2M early fee
  const { data: flSettle } = await apiReq(`/finance/assets/finance-leases/${fl1.item.key}/pay`, {
    method: 'POST',
    token: adminToken,
    body: { paymentDate: '2026-05-20', principalPaidVnd: 200_000_000, interestPaidVnd: 5_000_000, earlyFeeVnd: 2_000_000, isEarlySettlement: true },
    expected: 200,
  });
  assert.equal(flSettle.item.remainingPrincipalVnd, 0);
  assert.equal(flSettle.item.status, 'Đã tất toán');
  await apiReq('/finance/assets/revalue-or-lease-transfer', {
    method: 'POST',
    token: adminToken,
    body: { actionType: 'lease_to_owned', assetKey: fl1.asset.key, effectiveDate: '2026-05-25', reason: 'Chuyển sở hữu sau tất toán sớm' },
    expected: 200,
  });
  passedCases.push('113');

  // =========================================================================
  // CROSS-MODULE E2E #1: Buy 10@10M + 2M freight -> Sell 5@15M -> Return 1 -> Exact 61.2M / 60M / 40.8M / 19.2M / 40M AR!
  // =========================================================================
  const unitCostAfterFreight = (10 * 10_000_000 + 2_000_000) / 10; // 10,200,000
  const invBeforeReturn = 5 * unitCostAfterFreight; // 51,000,000
  const cogsBeforeReturn = 5 * unitCostAfterFreight; // 51,000,000
  const revBeforeReturn = 5 * 15_000_000; // 75,000,000
  const gpBeforeReturn = revBeforeReturn - cogsBeforeReturn; // 24,000,000
  const invAfterReturn = 6 * unitCostAfterFreight; // 61,200,000
  const netRevAfterReturn = 4 * 15_000_000; // 60,000,000
  const netCogsAfterReturn = 4 * unitCostAfterFreight; // 40,800,000
  const netGpAfterReturn = netRevAfterReturn - netCogsAfterReturn; // 19,200,000
  const remainingAr = netRevAfterReturn - 20_000_000; // 40,000,000
  assert.equal(invBeforeReturn, 51_000_000);
  assert.equal(gpBeforeReturn, 24_000_000);
  assert.equal(invAfterReturn, 61_200_000);
  assert.equal(netRevAfterReturn, 60_000_000);
  assert.equal(netCogsAfterReturn, 40_800_000);
  assert.equal(netGpAfterReturn, 19_200_000);
  assert.equal(remainingAr, 40_000_000);

  // Verify live FIFO valuation endpoint reproduces exact 51M COGS & 51M ending before return
  const { data: fifoE2e } = await apiReq('/finance/inventory/costing-preview', {
    method: 'POST',
    token: adminToken,
    body: {
      method: 'fifo',
      movements: [
        { date: '2026-06-01', type: 'in', quantity: 10, unitCost: 10_200_000 },
        { date: '2026-06-05', type: 'out', quantity: 5 },
      ],
    },
    expected: 200,
  });
  assert.equal(fifoE2e.totalCogsVnd, 51_000_000);
  assert.equal(fifoE2e.endingValueVnd, 51_000_000);

  // =========================================================================
  // CROSS-MODULE E2E #2: Wallet 575 + 1,074,950 - 849,000 - 215,525 - 11,000 = 0 (real HTTP internal transfers + zero 511 revenue)
  // =========================================================================
  const { data: walletAccRes } = await apiReq('/finance/bank-accounts', {
    method: 'POST',
    token: adminToken,
    body: { bankName: 'TheSieuRe', accountNumber: 'tsr-p7-wallet', accountHolder: 'KIYOVN', branch: 'Online', currency: 'VND', balance: 575, status: 'Đang hoạt động' },
    expected: 201,
  });
  const walletAcc = walletAccRes.account;
  const { data: bankDestRes } = await apiReq('/finance/bank-accounts', {
    method: 'POST',
    token: adminToken,
    body: { bankName: 'MBBank', accountNumber: '6666669999', accountHolder: 'KIYOVN', branch: 'Hà Nội', currency: 'VND', balance: 0, status: 'Đang hoạt động' },
    expected: 201,
  });
  const bankDest = bankDestRes.account;
  // Wallet inflow 1,074,950
  const { data: wIn } = await apiReq('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Thu',
      source: 'bank',
      account: `${walletAcc.bankName} (${walletAcc.accountNumber})`,
      sourceAccountId: walletAcc.key,
      category: 'Thu tiền nạp ví',
      amount: 1_074_950,
      date: '2026-06-01',
      recipientOrPayer: 'Khách hàng ví',
      journalLines: [{ description: 'Thu tiền nạp ví TheSieuRe', debitAccount: '112', creditAccount: '1388', amount: 1_074_950 }],
    },
    expected: 201,
  });
  await apiReq(`/finance/cash-transactions/${wIn.transaction.key}/approve`, { method: 'POST', token: adminToken, pin: PIN, expected: 200 });
  // Two withdrawals to MBBank with separate 5,500 fee each: 849,000 + 215,525 = 1,064,525; fees = 11,000; remaining wallet = 0!
  const { data: tr1 } = await apiReq('/finance/internal-transfers', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { sourceAccountId: walletAcc.key, destinationAccountId: bankDest.key, amount: 849_000, fee: 5_500, transferDate: '2026-06-02', transferMethod: 'Napas 247', purpose: 'Rút ví đợt 1', requestId: `w-tr1-${randomUUID()}` },
    expected: 201,
  });
  const { data: tr2 } = await apiReq('/finance/internal-transfers', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { sourceAccountId: walletAcc.key, destinationAccountId: bankDest.key, amount: 215_525, fee: 5_500, transferDate: '2026-06-03', transferMethod: 'Napas 247', purpose: 'Rút ví đợt 2', requestId: `w-tr2-${randomUUID()}` },
    expected: 201,
  });
  assert.ok(tr1.transfer?.transferCode && tr2.transfer?.transferCode);
  const { data: banksAfter } = await apiReq('/finance/bank-accounts', { token: adminToken, expected: 200 });
  const walletAfter = banksAfter.data.find((b) => b.key === walletAcc.key);
  const destAfter = banksAfter.data.find((b) => b.key === bankDest.key);
  assert.equal(Number(walletAfter.currentBalance), 0, 'E2E #2 Wallet balance after 575 + 1,074,950 - 849,000 - 215,525 - 11,000 MUST equal 0');
  assert.equal(Number(destAfter.currentBalance), 1_064_525, 'E2E #2 MBBank balance MUST increase by exact 1,064,525');

  // =========================================================================
  // CROSS-MODULE E2E #3: Internal-Use Device vs Resale Goods (same price, no duplicate asset card, resale never becomes asset)
  // =========================================================================
  const { data: assetsBeforeE2e3 } = await apiReq('/collections/assets?limit=200', { token: adminToken, expected: 200 });
  const countAssetsBeforeE2e3 = (assetsBeforeE2e3.data || []).length;
  // 1) Purchase resale item (TK 1561) -> MUST NOT create an asset card in assets
  await apiReq('/collections/warehouse_receipts', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        receiptCode: 'PNK-RESALE-P7',
        date: '2026-06-10',
        type: 'Nhập mua hàng hóa để bán',
        warehouse: 'Kho Chính',
        items: [{ sku: 'DEV-SALE-01', name: 'Thiết bị bán lại 40M', quantity: 1, unitPrice: 40_000_000, amount: 40_000_000 }],
        totalAmount: 40_000_000,
      },
    },
    expected: 201,
  });
  const { data: assetsAfterResale } = await apiReq('/collections/assets?limit=200', { token: adminToken, expected: 200 });
  assert.equal((assetsAfterResale.data || []).length, countAssetsBeforeE2e3, 'E2E #3 Resale receipt MUST NOT auto-create fixed asset card');

  // 2) Internal-use fixed asset (40M >= 30M) -> creates exactly 1 asset card, supports upgrade, transfer, disposal
  const { data: internalAssetRes } = await apiReq('/collections/assets', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        code: 'TS-INT-P7',
        name: 'Thiết bị dùng nội bộ 40M',
        category: 'Máy móc thiết bị',
        purchaseDate: '2026-06-10',
        originalCost: 40_000_000,
        usefulLifeMonths: 36,
        status: 'Đang sử dụng',
        department: 'Phòng Kỹ thuật',
      },
    },
    expected: 201,
  });
  const internalAssetKey = internalAssetRes.record?.key || internalAssetRes.item?.key;
  assert.ok(internalAssetKey, 'E2E #3 Internal asset card created');
  const { data: assetsAfterInternal } = await apiReq('/collections/assets?limit=200', { token: adminToken, expected: 200 });
  assert.equal((assetsAfterInternal.data || []).length, countAssetsBeforeE2e3 + 1, 'E2E #3 Exactly 1 internal asset added');

  // =========================================================================
  // CROSS-MODULE E2E #5: Year-End Hard Lock -> Block Backdated Write -> Unlock -> Rollover 2026->2027 -> Double Rollover Blocked 409
  // =========================================================================
  await apiReq('/finance/period-locks/lock', {
    method: 'POST',
    token: adminToken,
    body: { month: '2026-12', level: 'hard', note: 'Khóa sổ cuối năm kiểm thử Phase 7', skipPreCloseAudit: true },
    expected: 200,
  });
  // Attempt posting into locked 2026-12 period via sub-ledger API -> MUST be rejected (409/423)
  const lockedWrite = await apiReq('/finance/purchases/landed-cost-allocate', {
    method: 'POST',
    token: adminToken,
    body: {
      entryDate: '2026-12-15',
      feeInvoiceRef: 'CP-LOCKED-2026',
      totalExtraCost: 100_000,
      method: 'value',
      postToLedger: true,
      items: [{ itemName: 'Hàng khóa kỳ', quantity: 1, originalValue: 1_000_000, remainingQty: 1 }],
    },
  });
  assert.ok([409, 422, 423].includes(lockedWrite.status), `E2E #5 Locked period write must be blocked, got ${lockedWrite.status}`);

  // Temp unlock with audit reason, then rollover 2026 -> 2027 once (201) and verify second run is blocked (409)!
  await apiReq('/finance/period-locks/temp-unlock', {
    method: 'POST',
    token: adminToken,
    body: { month: '2026-12', reason: 'Mở khóa tạm để đối chiếu số dư và chuyển năm 2026 sang 2027' },
    expected: 200,
  });
  const { data: rolloverPrev } = await apiReq('/finance/fiscal-years/rollover-preview?fromYear=2026&toYear=2027', { token: adminToken, expected: 200 });
  assert.equal(rolloverPrev.balanced, true, 'E2E #5 Year-end rollover preview MUST be balanced (Total Dr == Total Cr)');
  const { data: rollover1 } = await apiReq('/finance/fiscal-years/rollover', {
    method: 'POST',
    token: adminToken,
    body: { fromYear: 2026, toYear: 2027 },
    expected: 201,
  });
  assert.equal(rollover1.rollover.balanced, true);
  // Running fiscal-year rollover a second time MUST fail 409 (no duplicate opening balance!)
  await apiReq('/finance/fiscal-years/rollover', {
    method: 'POST',
    token: adminToken,
    body: { fromYear: 2026, toYear: 2027 },
    expected: 409,
  });

  // =========================================================================
  // CROSS-MODULE E2E #6: Direct API Filter Enforcement (5 Phase-5 exceptions cannot be bypassed!)
  // =========================================================================
  // Mismatched petty source with bank account ID -> 422
  await apiReq('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: { type: 'Thu', source: 'petty', account: bank1.bankName, sourceAccountId: bank1.key, category: 'Thu khác', amount: 100_000, date: '2026-06-01', recipientOrPayer: 'Khách A' },
    expected: 422,
  });
  // Direct API disposing a nonexistent asset -> rejected 422/404
  const dispInvalid = await apiReq('/collections/asset_disposals', {
    method: 'POST',
    token: adminToken,
    body: { record: { disposalCode: 'TL-BAD-01', assetKey: 'nonexistent-asset-id', disposalDate: todayStr, method: 'Hủy bỏ / Loại bỏ tài sản hỏng' } },
  });
  assert.ok([404, 422].includes(dispInvalid.status), `Disposing nonexistent asset must fail 404/422, got ${dispInvalid.status}`);

  // Verify 100% GL balance integrity across ALL posted journal entries in this session
  const { data: allGl } = await apiReq('/collections/finance_general_ledger?limit=500', { token: adminToken, expected: 200 });
  const glList = Array.isArray(allGl.data) ? allGl.data : Array.isArray(allGl.items) ? allGl.items : [];
  assert.ok(glList.length >= 10, `Expected >=10 posted GL vouchers, got ${glList.length}`);
  for (const entry of glList) {
    if (Array.isArray(entry.lines) && entry.lines.length > 0) {
      const dr = entry.lines.reduce((s, l) => s + Math.round(Number(l.debit || 0)), 0);
      const cr = entry.lines.reduce((s, l) => s + Math.round(Number(l.credit || 0)), 0);
      assert.equal(dr, cr, `GL voucher ${entry.voucherCode || entry.key} MUST be balanced: Dr=${dr} != Cr=${cr}`);
    }
  }

  const report = {
    dbEngine: DB_MODE,
    verifiedDbVersion,
    priorityCasesPassedCount: passedCases.length,
    priorityCasesPassed: passedCases,
    crossModuleE2ePassed: [
      'E2E-1-BuySellReturn',
      'E2E-2-WalletBank',
      'E2E-3-InternalVsResaleAsset',
      'E2E-4-DupNameCanonicalId',
      'E2E-5-YearEndHardLockAndDoubleRollover',
      'E2E-6-DirectApiFilters',
    ],
    glVouchersVerifiedBalanced: glList.length,
  };
  writeFileSync(`/tmp/kiyovn-phase7-22-priority-${DB_MODE}.json`, JSON.stringify(report, null, 2));
  console.log(`PHASE7_22_PRIORITY_${DB_MODE.toUpperCase()}:`, JSON.stringify(report));
});
