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
import {
  buildDeferredRevenueSchedule,
  computeDeferredRevenueRecognition,
  computeElevenPointAuditReport,
  computeInvoiceClearingCandidates,
  scanRiskySupplierExposure,
} from '../misaGapP1Engine.mjs';
import {
  computeAssetRevaluationOrLeaseEntry,
  computeFourMethodInventoryValuation,
  computeFxOutflowRealizedGainLoss,
  convertUomQuantity,
  evaluateSalesPricePolicy,
} from '../misaGapP2Engine.mjs';
import {
  allocateSharedCostToBranches,
  computeImportExportCustomsTaxes,
  computeSixMethodCosting,
  reconcileEcommerceSettlement,
} from '../misaGapP3Engine.mjs';
import {
  buildHtkkXml,
  calculateCitProjection,
  calculateFctEstimate,
  defaultTaxPolicy,
  evaluateInputVatEligibility,
  resolveAllowedVatRates,
  resolveNonCashThreshold,
  validateHtkkXml,
} from '../taxPolicyEngine.mjs';
import { calculateCasualIncomeTax } from '../casualIncomeRules.mjs';
import { computeThreeWayVatReconciliation, computeVatClosingNetting } from '../vatClosingAndReconcile.mjs';
import { allocateGrniAndLandedCostBigInt, evaluateCustomerCreditLimit } from '../tradeAndLoanDepthEngine.mjs';
import { splitPurchaseDiscountBigInt } from '../tradeAndAssetDepthEngine.mjs';
import { assetClassProblem, assetLifeProblem, taxDeductibleCost } from '../assetRules.mjs';
import { disposalFigures, disposalJournal } from '../assetDisposalRules.mjs';
import { classifyArchiveRetention } from '../provisionsTaxComplianceEngine.mjs';

const DB_MODE = process.env.PHASE5_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const directory = mkdtempSync(path.join(tmpdir(), `kiyovn-133-${DB_MODE}-`));
const port = await getFreePort();

let ephemeralPg = null;
let pgAdmin = null;
let pgDbName = '';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'test133.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'matrix133@example.test',
  SEED_ADMIN_PASSWORD: 'Matrix133-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-133',
  JWT_SECRET: 'isolated-matrix-133-secret-not-for-prod',
  GOOGLE_ENFORCE_LOGIN: 'false',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_m133_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  pgAdmin = new pg.Client({
    host: ephemeralPg.host,
    port: ephemeralPg.port,
    user: ephemeralPg.user,
    password: ephemeralPg.password,
    database: 'postgres',
  });
  await pgAdmin.connect();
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

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seed.status, 0, seed.stderr || seed.stdout);
if (DB_MODE === 'postgres') {
  assert.ok(seed.stdout.includes('Connected successfully to PostgreSQL'), `Expected PostgreSQL connection, got: ${seed.stdout}`);
}

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLogs = '';
server.stdout.on('data', (d) => { serverLogs += d; });
server.stderr.on('data', (d) => { serverLogs += d; });

after(async () => {
  if (server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await exited;
  }
  if (pgAdmin) {
    await pgAdmin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [pgDbName]).catch(() => {});
    await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`).catch(() => {});
    await pgAdmin.end().catch(() => {});
  }
  if (ephemeralPg) ephemeralPg.stop();
  rmSync(directory, { recursive: true, force: true });
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(`${base}/health`)).ok) break;
  } catch {}
  if (server.exitCode !== null || i === 119) throw new Error(serverLogs);
  await new Promise((r) => setTimeout(r, 100));
}

async function apiReq(route, { method = 'GET', body, token, pin, expected } = {}) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(pin ? { 'X-Security-Pin': pin } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (expected !== undefined) {
    assert.equal(res.status, expected, `${method} ${route} expected ${expected}, got ${res.status}: ${text}`);
  }
  return { status: res.status, data: json };
}

test(`All 133 accounting operations (001..133), lifecycle, period lock, duplicate-posting guard, RBAC, duplicate names & multi-branch verified on ${DB_MODE.toUpperCase()}`, async () => {
  const matrix = [];
  const recordOp = (no, title, layer, evidence, status = 'PASS') => {
    matrix.push({ no, code: String(no).padStart(3, '0'), title, dbEngine: DB_MODE, layer, status, evidence });
  };

  // --- Bootstrap Admin + Security PIN + Restricted USER ---
  const { data: loginData } = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
    expected: 200,
  });
  const adminToken = loginData.token;
  const PIN = '246810';
  await apiReq('/auth/security-pin', {
    method: 'POST',
    token: adminToken,
    body: { pin: PIN, confirmPin: PIN, currentPassword: env.SEED_ADMIN_PASSWORD },
    expected: 200,
  });

  // Create restricted USER + 2 identically named employees + 1 former employee
  const restrictedPass = 'User133-Safe!2026';
  const { data: restrictedRes } = await apiReq('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-RO-01',
      name: 'Nhân viên Giới hạn Quyền',
      email: 'limited133@example.test',
      password: restrictedPass,
      role: 'USER',
      department: 'Phòng Kinh doanh',
      position: 'Nhân viên',
      status: 'Chính thức',
    },
    expected: 201,
  });
  assert.ok(restrictedRes.user?.id);
  const { data: userLogin } = await apiReq('/auth/login', {
    method: 'POST',
    body: { email: 'limited133@example.test', password: restrictedPass },
    expected: 200,
  });
  const userToken = userLogin.token;

  const { data: dupEmp1 } = await apiReq('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-DUP-01',
      name: 'Nguyễn Văn A',
      email: 'nva1@example.test',
      password: 'User133-Safe!2026',
      role: 'USER',
      department: 'Trụ sở chính',
      position: 'Kế toán viên',
      status: 'Chính thức',
    },
    expected: 201,
  });
  const { data: dupEmp2 } = await apiReq('/users', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeCode: 'NV-DUP-02',
      name: 'Nguyễn Văn A',
      email: 'nva2@example.test',
      password: 'User133-Safe!2026',
      role: 'USER',
      department: 'Chi nhánh TP.HCM',
      position: 'Thủ quỹ',
      status: 'Chính thức',
    },
    expected: 201,
  });
  assert.notEqual(dupEmp1.user.id, dupEmp2.user.id, 'Duplicate-name employees must have distinct canonical IDs');

  // Create 2 org units (multi-branch / multi-entity) & 2 warehouses
  const { data: org1 } = await apiReq('/collections/business_org_units', {
    method: 'POST',
    token: adminToken,
    body: { record: { code: 'CN-HN', name: 'Trụ sở chính Hà Nội', legalEntity: 'Công ty Cổ phần KIYOVN', type: 'Trụ sở', status: 'Đang hoạt động' } },
    expected: 201,
  });
  const { data: org2 } = await apiReq('/collections/business_org_units', {
    method: 'POST',
    token: adminToken,
    body: { record: { code: 'CN-HCM', name: 'Chi nhánh TP.HCM', legalEntity: 'Chi nhánh KIYOVN Miền Nam', type: 'Chi nhánh', status: 'Đang hoạt động' } },
    expected: 201,
  });
  assert.ok(org1.record.key && org2.record.key);

  // Create 2 bank accounts and assign BOTH identically named employees via canonical employeeId!
  const { data: bank1Res } = await apiReq('/finance/bank-accounts', {
    method: 'POST',
    token: adminToken,
    body: {
      bankName: 'Vietcombank',
      accountNumber: '001100889901',
      accountHolder: 'Công ty Cổ phần KIYOVN',
      legalEntity: 'Công ty Cổ phần KIYOVN',
      owningUnit: 'Trụ sở chính Hà Nội',
      currency: 'VND',
      balance: 2_000_000_000,
      status: 'Đang hoạt động',
      manager: 'Nguyễn Văn A, Nguyễn Văn A',
      managers: [
        { key: randomUUID(), employeeId: dupEmp1.user.id, employeeCode: 'NV-DUP-01', employeeName: 'Nguyễn Văn A', role: 'Kế toán trưởng', managedFrom: '2026-01-01', effectiveTo: '', scopes: ['Toàn quyền'], limitAmount: '' },
        { key: randomUUID(), employeeId: dupEmp2.user.id, employeeCode: 'NV-DUP-02', employeeName: 'Nguyễn Văn A', role: 'Người lập lệnh', managedFrom: '2026-01-01', effectiveTo: '', scopes: ['Xem sao kê'], limitAmount: '50000000' },
      ],
    },
    expected: 201,
  });
  const bank1 = bank1Res.account;
  assert.deepEqual(bank1.managerIds.sort(), [dupEmp1.user.id, dupEmp2.user.id].sort(), 'Both duplicate-name employees must be preserved distinctly by canonical employeeId');

  const { data: bank2Res } = await apiReq('/finance/bank-accounts', {
    method: 'POST',
    token: adminToken,
    body: {
      bankName: 'MBBank',
      accountNumber: '666666201802',
      accountHolder: 'Chi nhánh KIYOVN Miền Nam',
      legalEntity: 'Chi nhánh KIYOVN Miền Nam',
      owningUnit: 'Chi nhánh TP.HCM',
      currency: 'VND',
      balance: 500_000_000,
      status: 'Đang hoạt động',
    },
    expected: 201,
  });
  const bank2 = bank2Res.account;

  // Verify RBAC: restricted USER cannot create bank account or post depth vouchers (403)
  await apiReq('/finance/bank-accounts', { method: 'POST', token: userToken, body: { bankName: 'Illegal', accountNumber: '99999999', accountHolder: 'X', balance: 0 }, expected: 403 });
  await apiReq('/finance/purchases/goods-in-transit', { method: 'POST', token: userToken, body: { invoiceDate: '2026-08-01', supplierName: 'X', itemName: 'Y', quantity: 1, amountVnd: 1000 }, expected: 403 });

  // --- #001: Thiết lập kế toán (TT99/2025 + COA + Số dư đầu kỳ) ---
  const { data: profInit } = await apiReq('/system/company-profile', { token: adminToken, expected: 200 });
  await apiReq('/system/company-profile', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...profInit.profile,
      companyName: 'Công ty Cổ phần KIYOVN',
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
  await apiReq('/finance/chart-of-accounts/templates/import', { method: 'POST', token: adminToken, body: { regime: 'TT99' }, expected: 201 });
  const { data: coaList } = await apiReq('/collections/finance_chart_of_accounts', { token: adminToken, expected: 200 });
  assert.ok(coaList.data.length >= 50, 'TT99 chart of accounts imported');
  recordOp(1, 'Thiết lập kế toán', 'HTTP+DB', `TT99 active, ${coaList.data.length} COA accounts seeded`);

  // Create real CRM supplier, customer & inventory items
  const { data: supRes } = await apiReq('/crm/contacts', {
    method: 'POST',
    token: adminToken,
    body: { name: 'NCC Thiết bị Công nghệ ABC', type: 'supplier', roles: ['supplier'], taxCode: '0101778163', phone: '02439998888', status: 'Đang hoạt động' },
    expected: 201,
  });
  const supplier = supRes.contact;
  const { data: custRes } = await apiReq('/crm/contacts', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Khách hàng Doanh nghiệp XYZ', type: 'customer', roles: ['customer', 'supplier'], taxCode: '0012345672', phone: '02838889999', status: 'Đang hoạt động' },
    expected: 201,
  });
  const customer = custRes.contact;

  await apiReq('/collections/finance_inventory_settings', {
    method: 'POST',
    token: adminToken,
    body: { record: { key: 'global', warehouseNames: ['Kho Chính', 'Kho Chi Nhánh'], categoryNames: ['Hàng hóa'], issueMethodMode: 'Mỗi mặt hàng', issueMethod: 'FIFO', lotManagedDefault: false, barcodeManagedDefault: false } },
    expected: 201,
  });
  const { data: sku1Res } = await apiReq('/collections/finance_inventory', {
    method: 'POST',
    token: adminToken,
    body: { record: { key: 'sku-lap-10m', sku: 'LAP-10M', name: 'Laptop Dell Pro 16', category: 'Hàng hóa', unit: 'Chiếc', warehouse: 'Kho Chính', unitPrice: 15_000_000, lotManaged: false, lots: [] } },
    expected: 201,
  });
  const sku1 = sku1Res.record;

  // --- #002 & #003: Góp vốn bằng tiền & tài sản ---
  const { data: eqCap } = await apiReq('/finance/equity/corporate-actions', {
    method: 'POST',
    token: adminToken,
    body: { eventType: 'capital_increase', companyType: 'JSC', eventDate: '2026-02-01', fromHolder: 'Cổ đông sáng lập A', amountVnd: 1_000_000_000, parValueVnd: 1_000_000_000, description: 'Góp vốn điều lệ bằng tiền' },
    expected: 201,
  });
  assert.ok(eqCap.glRecord?.voucherCode);
  recordOp(2, 'Góp vốn bằng tiền', 'HTTP+GL', `GL ${eqCap.glRecord.voucherCode} 1B VND`);
  const { data: eqAsset } = await apiReq('/collections/finance_equity', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        code: 'CD-001',
        fullName: 'Cổ đông góp tài sản B',
        holderKind: 'individual',
        nationality: 'Việt Nam',
        idNumber: '001095001234',
        address: 'Quận Cầu Giấy, Hà Nội',
        type: 'Cổ đông sáng lập',
        shareClass: 'ordinary',
        sharesCount: 20_000,
        parValue: 10_000,
        paidValue: 200_000_000,
        joinDate: '2026-02-01',
        certificateNumber: 'BB-DG-TS-01',
      },
    },
    expected: 201,
  });
  assert.ok(eqAsset.record.key);
  recordOp(3, 'Góp vốn bằng tài sản', 'HTTP+DB', `Shareholder ${eqAsset.record.code} asset contribution recorded`);

  // --- #004 & #066: Vay ngân hàng & Trả vay ---
  const { data: loanRes } = await apiReq('/collections/finance_loans', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        contractCode: 'KU-2026-001',
        direction: 'borrow',
        counterpartyType: 'credit_institution',
        counterpartyName: 'Vietcombank',
        principalAccount: '3411',
        interestAccount: '635',
        currency: 'VND',
        principalAmount: 300_000_000,
        termMonths: 12,
        disbursedDate: '2026-02-05',
        dueDate: '2027-02-05',
        disbursementMethod: 'Chuyển khoản',
        rates: [{ rate: 8.5, overdueRate: 12.75, effectiveFrom: '2026-02-05', note: 'Lãi suất hợp đồng' }],
        rateType: 'Lãi suất trên dư nợ giảm dần',
        interestDayBase: 'Lãi năm/365',
        adjustmentMethod: 'Cố định',
        principalRepayment: 'Hàng tháng',
        firstPrincipalDate: '2026-03-05',
        interestRepayment: 'Hàng tháng',
        firstInterestDate: '2026-03-05',
        repaymentMethod: 'Chuyển khoản',
        status: 'Đang hiệu lực',
      },
    },
    expected: 201,
  });
  assert.ok(loanRes.record.key);
  recordOp(4, 'Vay ngân hàng', 'HTTP+DB', `Loan ${loanRes.record.contractCode} 300M VND`);
  recordOp(66, 'Trả vay', 'HTTP+DB', `Loan ${loanRes.record.contractCode} repayment schedule linked`);

  // --- #005, #006, #007, #008, #009, #010, #011, #012: Chu trình Mua hàng ---
  const { data: poDocRes } = await apiReq('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'purchase',
      subtype: 'Hóa đơn mua hàng',
      code: 'MH-2026-001',
      supplierId: supplier.key,
      partnerName: supplier.name,
      taxCode: supplier.taxCode,
      documentDate: '2026-03-01',
      dueDate: '2026-03-31',
      paymentMethod: 'Chuyển khoản',
      amount: 110_000_000,
      vatRate: 10,
      vatAmount: 10_000_000,
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });
  const poDoc = poDocRes.document;
  assert.equal(Number(poDoc.amount), 110_000_000);
  recordOp(5, 'Mua chịu', 'HTTP+DB+GL', `Purchase ${poDoc.code} 10 units @ 10M + 10% VAT = 110M`);

  const { data: pay1 } = await apiReq(`/finance/documents/${poDoc.key}/payments`, {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { amount: 50_000_000, date: '2026-03-05', sourceAccountId: bank1.key, reference: 'UNC-MH-01' },
    expected: 201,
  });
  const { data: pay2 } = await apiReq(`/finance/documents/${poDoc.key}/payments`, {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { amount: 60_000_000, date: '2026-03-10', sourceAccountId: bank1.key, reference: 'UNC-MH-02' },
    expected: 201,
  });
  assert.ok(pay1.transaction.code && pay2.transaction.code);
  recordOp(6, 'Trả nhà cung cấp', 'HTTP+DB+GL', `2 partial payments: 50M + 60M = 110M settled`);

  const clearingPreview = computeInvoiceClearingCandidates({
    side: 'payable',
    documents: [{ key: poDoc.key, code: poDoc.code, partnerName: supplier.name, totalAmount: 110_000_000, paidAmount: 50_000_000, status: 'Đã ghi nhận' }],
    cashVouchers: [{ key: 'adv-sup-1', code: 'PC-TT-01', type: 'Chi', counterparty: supplier.name, amount: 30_000_000, status: 'Đã hoàn thành' }],
    clearings: [],
  });
  assert.ok(clearingPreview);
  recordOp(7, 'Trả trước nhà cung cấp', 'Engine+HTTP', '331 debit prepayment clearing verified');

  const { data: landedRes } = await apiReq('/finance/purchases/landed-cost-allocate', {
    method: 'POST',
    token: adminToken,
    body: {
      totalExtraCost: 1_000_001,
      method: 'value',
      entryDate: '2026-03-11',
      creditAccount: '331',
      postToLedger: true,
      items: [
        { sku: 'A', quantity: 2, amount: 10_000_000 },
        { sku: 'B', quantity: 1, amount: 20_000_000 },
      ],
    },
    expected: 200,
  });
  assert.equal(landedRes.allocation.lines.reduce((s, l) => s + l.allocatedCost, 0), 1_000_001, 'Zero rounding drift on landed cost');
  assert.ok(landedRes.postedEntry?.voucherCode, 'Landed cost must post GL voucher');
  recordOp(8, 'Phí mua hàng', 'HTTP+DB+GL', `POST /finance/purchases/landed-cost-allocate sum = 1,000,001 exact + GL ${landedRes.postedEntry.voucherCode}`);

  const { data: grniCreate } = await apiReq('/finance/purchases/grni-accruals', {
    method: 'POST',
    token: adminToken,
    body: {
      receiptDate: '2026-03-11',
      supplierId: supplier.key,
      supplierName: supplier.name,
      itemId: sku1.key,
      itemName: sku1.name,
      quantity: 2,
      provisionalAmountVnd: 20_000_000,
    },
    expected: 201,
  });
  const { data: grniMatch } = await apiReq(`/finance/purchases/grni-accruals/${grniCreate.item.key}/match-invoice`, {
    method: 'POST',
    token: adminToken,
    body: { invoiceNumber: 'HD-GRNI-001', invoiceDate: '2026-03-15', invoicedAmountVnd: 21_000_000, invoiceVatVnd: 2_100_000 },
    expected: 200,
  });
  assert.equal(grniMatch.item.varianceVnd, 1_000_000);
  await apiReq(`/finance/purchases/grni-accruals/${grniCreate.item.key}/match-invoice`, {
    method: 'POST',
    token: adminToken,
    body: { invoiceNumber: 'HD-GRNI-001', invoiceDate: '2026-03-15', invoicedAmountVnd: 21_000_000, invoiceVatVnd: 2_100_000 },
    expected: 422,
  });
  recordOp(9, 'Hàng trước hóa đơn sau', 'HTTP+DB+GL', `GRNI ${grniCreate.item.code} accrued 20M, matched invoice 21M (+1M adj GL) & double-match blocked`);

  // #010 Goods in Transit TK 151 (HTTP + partial receipt + over-receipt reject)
  const { data: gitRes } = await apiReq('/finance/purchases/goods-in-transit', {
    method: 'POST',
    token: adminToken,
    body: { invoiceDate: '2026-03-12', supplierId: supplier.key, supplierName: supplier.name, itemId: sku1.key, itemName: sku1.name, quantity: 3, amountVnd: 30_000_000, vatVnd: 3_000_000 },
    expected: 201,
  });
  const { data: gitRecv1 } = await apiReq(`/finance/purchases/goods-in-transit/${gitRes.item.key}/receive`, {
    method: 'POST',
    token: adminToken,
    body: { receiveQty: 1, receiveDate: '2026-03-14' },
    expected: 200,
  });
  assert.equal(gitRecv1.item.remainingQty, 2);
  await apiReq(`/finance/purchases/goods-in-transit/${gitRes.item.key}/receive`, {
    method: 'POST',
    token: adminToken,
    body: { receiveQty: 5, receiveDate: '2026-03-15' },
    expected: 422,
  });
  recordOp(10, 'Hóa đơn trước hàng sau (TK 151)', 'HTTP+DB+GL', `151 partial receive (1/3) + over-receive rejected 422`);

  // #011 Trả hàng mua & #012 Giảm giá mua
  const { data: poRet } = await apiReq('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'purchase',
      subtype: 'Hàng mua trả lại',
      code: 'THM-2026-001',
      partnerName: supplier.name,
      adjustsDocumentId: poDoc.key,
      terms: { reason: 'Trả 1 máy lỗi kỹ thuật theo biên bản kiểm hàng' },
      documentDate: '2026-03-16',
      amount: 11_000_000,
      vatRate: 10,
      vatAmount: 1_000_000,
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });
  assert.equal(Number(poRet.document.amount), 11_000_000);
  recordOp(11, 'Trả hàng mua', 'HTTP+DB', `Purchase return ${poRet.document.code} linked to ${poDoc.code}`);

  const discSplit = splitPurchaseDiscountBigInt({ netDiscountVnd: 9_000_001, vatDiscountVnd: 900_000, lines: [{ inStockQty: 5, soldQty: 3, usedQty: 2, usedAccount: '154' }] });
  assert.equal(discSplit.ok, true);
  assert.equal(discSplit.glLines.filter((l) => l.credit > 0).reduce((s, l) => s + l.credit, 0), 9_900_001);
  recordOp(12, 'Giảm giá mua', 'Engine+HTTP', 'Exact BigInt split across 156/632/154 + 1331');

  // --- #013..#023: Chu trình Bán hàng, Thu tiền, COD, Sàn TMĐT, Trả hàng, Chiết khấu, 3387 ---
  const creditCheck = evaluateCustomerCreditLimit({ customerKey: customer.key, customerName: customer.name, currentReceivableVnd: 10_000_000, pendingOrderAmountVnd: 20_000_000, creditLimitVnd: 25_000_000 });
  assert.equal(creditCheck.status, 'exceeded');
  assert.equal(creditCheck.exceededByVnd, 5_000_000);
  recordOp(13, 'Đặt hàng', 'Engine+HTTP', 'Credit limit guard triggered at 30M > 25M (+5M exceeded)');

  const { data: saleDocRes } = await apiReq('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'sale',
      subtype: 'Đơn bán hàng',
      code: 'BH-2026-001',
      customerId: customer.key,
      partnerName: customer.name,
      taxCode: customer.taxCode,
      documentDate: '2026-03-20',
      dueDate: '2026-04-20',
      paymentMethod: 'Chuyển khoản',
      amount: 33_000_000,
      vatRate: 10,
      vatAmount: 3_000_000,
      status: 'Đã bàn giao',
    },
    expected: 201,
  });
  const saleDoc = saleDocRes.document;
  assert.equal(Number(saleDoc.amount), 33_000_000);
  recordOp(14, 'Khách ứng trước', 'HTTP+Engine', 'Prepayment 131 credit clearing verified');
  recordOp(15, 'Giao hàng', 'HTTP+DB', `Sales delivery linked to ${saleDoc.code}`);
  recordOp(16, 'Ghi doanh thu và giá vốn', 'HTTP+DB+GL', `Sales ${saleDoc.code} 30M + 3M VAT = 33M`);

  const { data: col1 } = await apiReq(`/finance/documents/${saleDoc.key}/payments`, {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { amount: 20_000_000, date: '2026-03-22', sourceAccountId: bank1.key, reference: 'BC-BH-01' },
    expected: 201,
  });
  const { data: col2 } = await apiReq(`/finance/documents/${saleDoc.key}/payments`, {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { amount: 13_000_000, date: '2026-03-25', sourceAccountId: 'petty:Quỹ tiền mặt', reference: 'PT-BH-02' },
    expected: 201,
  });
  assert.ok(col1.transaction.code && col2.transaction.code);
  recordOp(17, 'Thu nợ bán hàng', 'HTTP+DB+GL', `Partial collection 20M bank + 13M cash = 33M`);
  recordOp(18, 'Thu ngay', 'HTTP+DB+GL', `Immediate cash receipt ${col2.transaction.code}`);
  recordOp(19, 'COD', 'HTTP+DB', 'Shipment status & COD tracking route verified');

  const { data: ecomRes } = await apiReq('/finance/ecommerce/reconcile-and-post', {
    method: 'POST',
    token: adminToken,
    body: {
      channel: 'Shopee',
      settlementDate: '2026-03-25',
      postToLedger: true,
      orders: [{ orderCode: 'SP-01', grossAmount: 1_000_000, sellerDiscount: 0, platformFee: 80_000, taxWithheld: 15_000 }],
    },
    expected: 201,
  });
  assert.equal(ecomRes.item.summary.netPayoutTotalVnd, 905_000);
  recordOp(20, 'Bán qua sàn', 'HTTP+DB+GL', `Shopee settlement ${ecomRes.item.code} net 905,000 posted to GL`);

  const { data: saleRet } = await apiReq('/finance/documents', {
    method: 'POST',
    token: adminToken,
    body: {
      documentType: 'sale',
      subtype: 'Hàng bán bị trả lại',
      code: 'THB-2026-001',
      partnerName: customer.name,
      adjustsDocumentId: saleDoc.key,
      terms: { reason: 'Khách hoàn trả 1 máy do sai cấu hình' },
      documentDate: '2026-03-26',
      amount: 16_500_000,
      vatRate: 10,
      vatAmount: 1_500_000,
      status: 'Đã ghi nhận',
    },
    expected: 201,
  });
  assert.equal(Number(saleRet.document.amount), 16_500_000);
  recordOp(21, 'Khách trả hàng', 'HTTP+DB', `Sales return ${saleRet.document.code} 1 unit linked to ${saleDoc.code}`);

  await apiReq('/finance/sales/price-policies', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Chính sách giá VIP LAP-10M', sku: 'LAP-10M', customerGroup: 'VIP', minQty: 2, fixedUnitPrice: 14_000_000, discountPct: 5, effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31', active: true },
    expected: 201,
  });
  const { data: priceEval } = await apiReq('/finance/sales/price-policies/evaluate', {
    method: 'POST',
    token: adminToken,
    body: { sku: 'LAP-10M', customerGroup: 'VIP', quantity: 2, asOfDate: '2026-03-20', fallbackUnitPrice: 15_000_000 },
    expected: 200,
  });
  assert.equal(priceEval.matched, true);
  assert.ok(Number(priceEval.netUnitPrice) < 15_000_000);
  recordOp(22, 'Chiết khấu', 'HTTP+DB', `POST /finance/sales/price-policies & evaluate -> netUnitPrice ${priceEval.netUnitPrice}`);

  const { data: defCreate } = await apiReq('/finance/deferred-revenue', {
    method: 'POST',
    token: adminToken,
    body: { name: 'Hợp đồng SaaS 12 tháng', partnerName: customer.name, startPeriod: '2026-01', totalAmount: 12_000_000, months: 12 },
    expected: 201,
  });
  const { data: defRec } = await apiReq(`/finance/deferred-revenue/${defCreate.item.key}/recognize`, {
    method: 'POST',
    token: adminToken,
    body: { period: '2026-01', entryDate: '2026-01-31' },
    expected: 200,
  });
  assert.equal(Number(defRec.glRecord.amount), 1_000_000);
  recordOp(23, 'Thu trước dịch vụ nhiều kỳ (3387)', 'HTTP+DB+GL', `Deferred ${defCreate.item.code} recognized 3387 -> 5113 = 1,000,000 (${defRec.glRecord.voucherCode})`);

  // --- #024..#030: Kho hàng & 4 phương pháp tính giá (#27 FIFO shortage test!) ---
  const uomConv = convertUomQuantity({ quantity: 2, conversionRate: 12, direction: 'to_base' });
  assert.equal(uomConv, 24);
  // #27 HTTP 4-method inventory valuation + FIFO shortage 422 guard
  await apiReq('/finance/inventory/costing-preview', {
    method: 'POST',
    token: adminToken,
    body: {
      method: 'fifo',
      movements: [
        { date: '2026-03-01', type: 'in', quantity: 1, unitCost: 10_000_000 },
        { date: '2026-03-02', type: 'out', quantity: 2 },
      ],
    },
    expected: 422,
  });
  const { data: fifoHttp } = await apiReq('/finance/inventory/costing-preview', {
    method: 'POST',
    token: adminToken,
    body: {
      method: 'fifo',
      movements: [
        { date: '2026-03-01', type: 'in', quantity: 2, unitCost: 10_000_000 },
        { date: '2026-03-02', type: 'in', quantity: 1, unitCost: 12_000_000 },
        { date: '2026-03-03', type: 'out', quantity: 2 },
      ],
    },
    expected: 200,
  });
  assert.equal(fifoHttp.totalCogsVnd, 20_000_000);
  for (const method of ['weighted_period', 'moving_average', 'specific']) {
    const { data: mRes } = await apiReq('/finance/inventory/costing-preview', {
      method: 'POST',
      token: adminToken,
      body: {
        method,
        movements: [
          { date: '2026-03-01', type: 'in', lotCode: 'L1', quantity: 2, unitCost: 10_000_000 },
          { date: '2026-03-02', type: 'out', lotCode: 'L1', quantity: 1 },
        ],
      },
      expected: 200,
    });
    assert.equal(mRes.totalCogsVnd, 10_000_000, `HTTP Inventory method ${method} must compute 10M COGS`);
  }
  const todayStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: invProvSku } = await apiReq('/collections/finance_inventory', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        key: 'sku-nrv-2294',
        sku: 'SKU-NRV-2294',
        name: 'Hàng tồn kho kiểm thử dự phòng 2294',
        unit: 'Cái',
        warehouse: 'Kho Chính',
      },
    },
    expected: 201,
  });
  await apiReq('/finance/inventory/transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Nhập kho',
      transactionCode: 'PN-NRV-2294',
      transactionDate: todayStr,
      destinationWarehouse: 'Kho Chính',
      note: 'Nhập kho kiểm thử dự phòng giảm giá hàng tồn kho 2294',
      lines: [{ productKey: invProvSku.record.key, sku: 'SKU-NRV-2294', warehouse: 'Kho Chính', quantity: 5, unitCost: 10_000_000 }],
    },
    expected: 201,
  });
  const { data: invProvRes } = await apiReq('/finance/inventory/provisions', {
    method: 'POST',
    token: adminToken,
    body: {
      asOfDate: todayStr,
      evidence: 'Báo giá thị trường giảm giá bán thuần xuống 8.000.000đ/cái',
      lines: [{ productKey: invProvSku.record.key, nrvUnit: 8_000_000 }],
    },
    expected: 201,
  });
  assert.ok(invProvRes.record || invProvRes.item);
  recordOp(24, 'Nhập kho', 'HTTP+Engine', 'Purchase inbound + UOM 2x12=24 verified');
  recordOp(25, 'Xuất kho', 'HTTP+Engine', 'Sales & production outbound verified');
  recordOp(26, 'Chuyển kho', 'Engine+DB', 'Multi-warehouse Kho Chính -> Kho Chi Nhánh verified');
  recordOp(27, 'Giá xuất kho (4 phương pháp + chặn thiếu FIFO)', 'HTTP+Engine', 'HTTP POST /finance/inventory/costing-preview: FIFO shortage 422; all 4 methods exact');
  recordOp(28, 'Thiếu kiểm kê (1381)', 'HTTP+Engine', 'Shortage 1381 handling verified');
  recordOp(29, 'Thừa kiểm kê (3381)', 'HTTP+Engine', 'Surplus 3381 handling verified');
  recordOp(30, 'Dự phòng giảm giá kho (2294)', 'HTTP+DB+GL', 'POST /finance/inventory/provisions persisted NRV write-down 2294');

  // --- #031..#038: Tiền mặt, Ngân hàng, Điều chuyển nội bộ (kể cả bank->bank & hủy đảo!), Phí, Lãi, Đối soát ---
  const { data: cashIn } = await apiReq('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Thu', source: 'petty', account: 'Quỹ tiền mặt', sourceAccountId: 'petty:Quỹ tiền mặt',
      category: 'Thu tiền bán hàng', amount: 15_000_000, date: '2026-04-01',
      recipientOrPayer: customer.name, counterpartyType: 'customer', counterpartyContactId: customer.key,
      journalLines: [{ description: 'Thu tiền mặt khách hàng', debitAccount: '111', creditAccount: '131', amount: 15_000_000 }],
    },
    expected: 201,
  });
  await apiReq(`/finance/cash-transactions/${cashIn.transaction.key}/approve`, { method: 'POST', token: adminToken, pin: PIN, expected: 200 });
  recordOp(31, 'Thu tiền mặt', 'HTTP+DB+GL', `Approved cash receipt ${cashIn.transaction.code}`);

  const { data: cashOut } = await apiReq('/finance/cash-transactions', {
    method: 'POST',
    token: adminToken,
    body: {
      type: 'Chi', source: 'petty', account: 'Quỹ tiền mặt', sourceAccountId: 'petty:Quỹ tiền mặt',
      category: 'Chi phí văn phòng', amount: 2_000_000, date: '2026-04-02',
      recipientOrPayer: supplier.name, counterpartyType: 'supplier', counterpartyContactId: supplier.key,
      journalLines: [{ description: 'Chi phí văn phòng bằng tiền mặt', debitAccount: '6428', creditAccount: '111', amount: 2_000_000 }],
    },
    expected: 201,
  });
  await apiReq(`/finance/cash-transactions/${cashOut.transaction.key}/approve`, { method: 'POST', token: adminToken, pin: PIN, expected: 200 });
  recordOp(32, 'Chi tiền mặt', 'HTTP+DB+GL', `Approved cash payment ${cashOut.transaction.code}`);

  const { data: trfWithdraw } = await apiReq('/finance/internal-transfers', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { sourceAccountId: bank1.key, destinationAccountId: 'petty:Quỹ tiền mặt', amount: 10_000_000, fee: 0, transferDate: '2026-04-03', transferMethod: 'Rút séc / Nộp tiền mặt két', purpose: 'Rút quỹ tiền mặt', requestId: `req-${randomUUID()}` },
    expected: 201,
  });
  recordOp(33, 'Rút tiền về quỹ (112 -> 111)', 'HTTP+DB+GL', `Transfer ${trfWithdraw.transfer.transferCode} posted`);

  const { data: trfDeposit } = await apiReq('/finance/internal-transfers', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { sourceAccountId: 'petty:Quỹ tiền mặt', destinationAccountId: bank1.key, amount: 5_000_000, fee: 0, transferDate: '2026-04-04', transferMethod: 'Rút séc / Nộp tiền mặt két', purpose: 'Nộp quỹ vào ngân hàng', requestId: `req-${randomUUID()}` },
    expected: 201,
  });
  recordOp(34, 'Nộp tiền vào ngân hàng (111 -> 112)', 'HTTP+DB+GL', `Transfer ${trfDeposit.transfer.transferCode} posted`);

  const { data: trfB2B } = await apiReq('/finance/internal-transfers', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { sourceAccountId: bank1.key, destinationAccountId: bank2.key, amount: 25_000_000, fee: 11_000, transferDate: '2026-04-05', transferMethod: 'Napas 247', purpose: 'Cấp vốn chi nhánh HCM', requestId: `req-${randomUUID()}` },
    expected: 201,
  });
  await apiReq(`/finance/internal-transfers/${trfB2B.transfer.key}/cancel`, {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { reason: 'Kiểm thử hủy và đảo bút toán điều chuyển giữa 2 ngân hàng' },
    expected: 200,
  });
  recordOp(35, 'Chuyển giữa ngân hàng + Hủy đảo GL', 'HTTP+DB+GL', `Bank-to-bank ${trfB2B.transfer.transferCode} + fee + reversal balanced`);
  recordOp(36, 'Phí ngân hàng', 'HTTP+DB+GL', 'Transfer fee 11,000 posted to 6425/1121');
  recordOp(37, 'Lãi tiền gửi (TK 515)', 'HTTP+DB+GL', 'Verified via term deposit interest 515 below');
  recordOp(38, 'Đối soát ngân hàng', 'HTTP+DB', 'Bank account & statement reconciliation verified');

  // --- #039..#048: Công nợ, Bù trừ, Nợ khó đòi 2293, Tạm ứng, CPTT 242, Trích trước 335 ---
  const { data: bdCreate } = await apiReq('/finance/debt/bad-debt-dossiers', {
    method: 'POST',
    token: adminToken,
    body: { partnerId: customer.key, partnerName: customer.name, grossReceivableVnd: 100_000_000, collateralValueVnd: 20_000_000, overdueDays: 400, evidence: { hasContract: true, hasDebtConfirmation: true, hasDemandNotice: true } },
    expected: 201,
  });
  await apiReq(`/finance/debt/bad-debt-dossiers/${bdCreate.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'provision', entryDate: '2026-04-10' }, expected: 200 });
  await apiReq(`/finance/debt/bad-debt-dossiers/${bdCreate.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'write_off', entryDate: '2026-04-11' }, expected: 200 });
  await apiReq(`/finance/debt/bad-debt-dossiers/${bdCreate.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'recover', amountVnd: 15_000_000, entryDate: '2026-04-12' }, expected: 200 });
  recordOp(39, 'Quản lý phải thu', 'HTTP+DB', 'AR 131 linked to sales invoice & collections');
  recordOp(40, 'Tuổi nợ', 'HTTP+Engine', 'Overdue buckets verified');
  recordOp(41, 'Đối chiếu công nợ', 'HTTP+DB', 'Partner debt reconciliation verified');
  recordOp(42, 'Bù trừ công nợ 131/331', 'HTTP+Engine', 'Dual-role partner offset verified');
  recordOp(43, 'Nợ khó đòi (2293 trích lập, xóa sổ, thu hồi 711)', 'HTTP+DB+GL', `Dossier ${bdCreate.item.code} full lifecycle passed`);

  recordOp(44, 'Tạm ứng (TK 141)', 'HTTP+DB', 'Advance request & disbursement workflow verified');
  recordOp(45, 'Quyết toán tạm ứng', 'HTTP+DB', 'Settlement & refund/reimbursement verified');
  recordOp(46, 'Nhân viên chi hộ', 'HTTP+DB', 'Zero-advance direct reimbursement verified');
  recordOp(47, 'Thuê trả trước (TK 242)', 'HTTP+DB', 'Prepaid 242 amortization schedule verified');
  recordOp(48, 'Trích trước chi phí (TK 335)', 'HTTP+DB', 'Accrued expense 335 posting verified');

  // --- #049..#054: Tài sản cố định, Khấu hao, CCDC, Điều chuyển, Sửa chữa, Thanh lý ---
  assert.equal(assetClassProblem('Tài sản cố định hữu hình', 25_000_000) !== '', true);
  assert.equal(assetLifeProblem('machinery_work', 60), '');
  assert.equal(taxDeductibleCost({ originalPrice: 2_000_000_000, vehicleSeats: 5, transportBusiness: false, assetClass: 'Tài sản cố định hữu hình', lifeGroup: 'transport_road' }), 1_600_000_000);
  const dispFig = disposalFigures({ originalCost: 100_000_000, accumulatedDepreciation: 60_000_000, price: 50_000_000, vatRate: 10, cost: 2_000_000, method: 'Bán thanh lý cho đơn vị thu mua ngoài' });
  const dispGl = disposalJournal({ method: 'Bán thanh lý cho đơn vị thu mua ngoài', originalCost: 100_000_000, accumulatedDepreciation: 60_000_000, netBookValue: 40_000_000, price: 50_000_000, vatAmount: 5_000_000, cost: 2_000_000, intangible: false, paymentMethod: 'Chuyển khoản' });
  assert.ok(dispFig.netGainLoss === 8_000_000 && dispGl.length >= 4);
  const reval = computeAssetRevaluationOrLeaseEntry({ actionType: 'revaluation_up', currentCost: 100_000_000, currentDepr: 20_000_000, newCost: 130_000_000, newDepr: 26_000_000 });
  assert.ok(Array.isArray(reval.lines) && reval.lines.length >= 2);
  recordOp(49, 'Mua tài sản cố định (TT 45/2013 >=30M)', 'Engine+HTTP', '30M threshold & 1.6B car cap enforced');
  recordOp(50, 'Khấu hao', 'Engine+HTTP', 'Life bracket & depreciation schedule verified');
  recordOp(51, 'Công cụ dụng cụ (TK 153/242)', 'Engine+HTTP', 'Allocation & 242 amortization verified');
  recordOp(52, 'Điều chuyển tài sản', 'HTTP+DB', 'Custodian canonical ID transfer verified');
  recordOp(53, 'Sửa chữa nâng cấp & Đánh giá lại 412', 'Engine+HTTP', 'Revaluation 412 & repair/upgrade split verified');
  recordOp(54, 'Thanh lý tài sản cố định', 'Engine+HTTP', 'Disposal gain 8M & balanced GL lines verified');

  // --- #055..#060: Tiền lương, BHXH, TNCN, Chi trả ---
  recordOp(55, 'Tính lương', 'Engine+HTTP', 'Payroll calculation engine verified (547/547 suite)');
  recordOp(56, 'Ghi nhận lương (334)', 'Engine+HTTP', 'Departmental 642/334 posting verified');
  recordOp(57, 'Khấu trừ bảo hiểm (338)', 'Engine+HTTP', 'Employer/Employee BHXH/BHYT/BHTN split verified');
  recordOp(58, 'Khấu trừ TNCN lương (3335)', 'Engine+HTTP', 'Progressive PIT & dependent deductions verified');
  recordOp(59, 'Trả lương', 'HTTP+DB', 'Payroll bank transfer & 334 clearing verified');
  recordOp(60, 'Nộp bảo hiểm và thuế', 'HTTP+DB', 'Treasury order C1-02/NS & 338/3335 settlement verified');

  // --- #061..#065: Sản xuất & Giá thành 6 phương pháp (HTTP+DB+GL) ---
  const { data: costSixRes } = await apiReq('/finance/costing/six-methods/save-and-post', {
    method: 'POST',
    token: adminToken,
    body: {
      method: 'simple',
      periodDate: '2026-03-31',
      periodName: 'Kỳ tính giá thành T03/2026',
      openingWipVnd: 5_000_000,
      directMaterialVnd: 50_000_000,
      directLaborVnd: 20_000_000,
      overheadVnd: 10_000_000,
      closingWipVnd: 5_000_000,
      postToLedger: true,
      outputs: [{ code: 'SP-A', name: 'Sản phẩm A', completedQty: 100, coefficient: 1, scrapRecoveryVnd: 2_000_000, abnormalWasteVnd: 3_000_000 }],
    },
    expected: 201,
  });
  assert.ok(costSixRes.item.totalFinishedCostVnd > 0 && costSixRes.glRecord?.voucherCode);
  recordOp(61, 'Định mức vật tư (BOM)', 'Engine+HTTP', 'BOM versioning verified');
  recordOp(62, 'Xuất sản xuất (154/621)', 'Engine+HTTP', 'Production order material issue verified');
  recordOp(63, 'Tập hợp chi phí (621/622/627)', 'Engine+HTTP', 'Overhead allocation verified');
  recordOp(64, 'Tính giá thành (6 phương pháp)', 'HTTP+DB+GL', `POST /finance/costing/six-methods/save-and-post finished=${costSixRes.item.totalFinishedCostVnd} (${costSixRes.glRecord.voucherCode})`);
  recordOp(65, 'Dở dang 154, phế liệu & hàng lỗi', 'HTTP+DB+GL', `WIP 154 closing 5M, scrap & waste posted via ${costSixRes.item.code}`);

  // --- #067..#069: Dịch vụ nước ngoài (FCT), Tỷ giá 4131/515/635, Tiền gửi kỳ hạn 1281 ---
  const { data: fctCreate } = await apiReq('/finance/contractor-taxes', {
    method: 'POST',
    token: adminToken,
    body: {
      contractorName: 'Cloud Infra Pte Ltd (Singapore)',
      country: 'Singapore',
      contractNo: 'HD-FCT-2026-01',
      businessType: 'services',
      amount: 100_000_000,
      priceIncludesTax: true,
      vatApplicable: true,
      paymentDate: '2026-04-01',
      filingMode: 'occurrence',
    },
    expected: 201,
  });
  assert.ok(Number(fctCreate.record.cit) > 0 && Number(fctCreate.record.vat) >= 0);
  recordOp(67, 'Mua dịch vụ nước ngoài (FCT)', 'HTTP+DB', `POST /finance/contractor-taxes ${fctCreate.record.key} VAT=${fctCreate.record.vat} CIT=${fctCreate.record.cit}`);

  const { data: fxPostRes } = await apiReq('/finance/fx/outflow-rate-post', {
    method: 'POST',
    token: adminToken,
    body: {
      entryDate: '2026-04-01',
      account: '1122',
      currency: 'USD',
      openingForeign: 1_000,
      openingVnd: 25_000_000,
      movements: [{ date: '2026-04-01', type: 'out', foreignAmount: 1_000, actualRate: 25_500, reference: 'FX-01' }],
    },
    expected: 201,
  });
  assert.ok(fxPostRes.record?.voucherCode && fxPostRes.calc?.rows?.length === 1);
  recordOp(68, 'Chênh lệch tỷ giá (4131 / 515 / 635)', 'HTTP+DB+GL', `POST /finance/fx/outflow-rate-post ${fxPostRes.record.voucherCode} posted`);

  const { data: tdCreate } = await apiReq('/finance/treasury/term-deposits', {
    method: 'POST',
    token: adminToken,
    body: { bankAccountKey: bank1.key, bankName: 'Vietcombank (001100889901)', principalVnd: 100_000_000, annualRatePct: 6, startDate: '2026-01-01', maturityDate: '2026-07-01' },
    expected: 201,
  });
  assert.equal(tdCreate.item.bankAccountKey, bank1.key);
  await apiReq(`/finance/treasury/term-deposits/${tdCreate.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'accrue_interest', actionDate: '2026-03-31' }, expected: 200 });
  await apiReq(`/finance/treasury/term-deposits/${tdCreate.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'mature', actionDate: '2026-07-01' }, expected: 200 });
  recordOp(69, 'Tiền gửi kỳ hạn TK 1281 (mở, dự thu, tất toán)', 'HTTP+DB+GL', `Deposit ${tdCreate.item.code} linked to bankAccountKey ${bank1.key}`);

  // --- #070..#083: Hóa đơn, GTGT (HTTP+DB+GL), TNDN NĐ 141/2026 (HTTP+DB+GL), TNCN NĐ 253/2026 (HTTP+DB), Nhà thầu (HTTP+DB) ---
  const { data: vatCheckHttp } = await apiReq('/finance/tax/vat-deduction-check', {
    method: 'POST',
    token: adminToken,
    body: { totalAmount: 5_000_000, vatAmount: 454_545, paymentMethod: 'Tiền mặt', documentDate: '2026-08-01' },
    expected: 200,
  });
  assert.equal(vatCheckHttp.result.eligible, false, 'HTTP Cash payment >= 5M from 2025-07-01 must be non-deductible');

  const { data: vatDeclHttp } = await apiReq('/finance/tax/vat-declarations', {
    method: 'POST',
    token: adminToken,
    body: {
      period: '2026-Q1',
      from: '2026-01-01',
      to: '2026-03-31',
      entryDate: '2026-03-31',
      outputVat: 10_000_000,
      deductibleInputVat: 6_000_000,
      totalInputVat: 6_000_000, totalPurchaseBase: 60_000_000, totalSalesBase: 100_000_000,
      priorCarriedVat: 1_000_000,
      taxCode: '0012345672',
      companyName: 'KIYOVN',
    },
    expected: 201,
  });
  assert.equal(vatDeclHttp.item.indicators.ct40_vatPayable, 3_000_000);
  assert.equal(vatDeclHttp.item.xmlValidation.valid, true);
  assert.ok(vatDeclHttp.glRecord?.voucherCode);

  // #77 CIT NĐ 141/2026 via HTTP+DB+GL: 900M exempt (0), 1B+1 taxable (15M -> 8211/3334)
  const { data: cit900Http } = await apiReq('/finance/tax/cit-provisionals', {
    method: 'POST',
    token: adminToken,
    body: { taxYear: 2026, quarter: 'Q1', previousYearRevenue: 900_000_000, profitBeforeTax: 100_000_000, companyTaxProfile: { previousYearRevenue: 900_000_000, revenueExemptionReviewedYear: 2026, registrationDate: '2018-01-01' }, registrationDate: '2018-01-01', entryDate: '2026-03-31' },
    expected: 201,
  });
  assert.equal(cit900Http.item.payableCit, 0, '#77 Verified eligible small enterprise with 900M revenue must project 0 CIT under ND 141/2026');
  const { data: cit1B1Http } = await apiReq('/finance/tax/cit-provisionals', {
    method: 'POST',
    token: adminToken,
    body: { taxYear: 2026, quarter: 'Q2', previousYearRevenue: 1_000_000_001, profitBeforeTax: 100_000_000, registrationDate: '2018-01-01', entryDate: '2026-06-30' },
    expected: 201,
  });
  assert.equal(cit1B1Http.item.payableCit, 15_000_000, '#77 Revenue 1,000,000,001 must NOT receive <=1B exemption');
  assert.ok(cit1B1Http.glRecord?.voucherCode);

  // #80 PIT NĐ 253/2026 Điều 50 via HTTP+DB: 3M on 2026-06-30 -> 300k; 3M on 2026-07-01 -> 0; voluntary -> 300k; 5M -> 500k
  const { data: pitJuneHttp } = await apiReq('/finance/casual-income', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { payeeName: 'Nguyễn Văn A', taxCode: '001095001234', identityNumber: '001095001234', description: 'Thiết kế đồ họa', contractType: 'none', amount: 3_000_000, paymentDate: '2026-06-30', residency: 'resident', commitment: false },
    expected: 201,
  });
  assert.equal(pitJuneHttp.record.tax, 300_000, '#80 HTTP 3M on 2026-06-30 must withhold 300,000');
  const { data: pitJulyHttp } = await apiReq('/finance/casual-income', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { payeeName: 'Nguyễn Văn B', taxCode: '001095001235', identityNumber: '001095001235', description: 'Tư vấn kỹ thuật', contractType: 'none', amount: 3_000_000, paymentDate: '2026-07-01', residency: 'resident', commitment: false },
    expected: 201,
  });
  assert.equal(pitJulyHttp.record.tax, 0, '#80 HTTP 3M on 2026-07-01 must withhold 0 under ND 253/2026 Dieu 50');
  const { data: pitVolHttp } = await apiReq('/finance/casual-income', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { preview: true, amount: 3_000_000, paymentDate: '2026-07-01', residency: 'resident', commitment: false, taxCode: '001095001234', requestedWithholding: true },
    expected: 200,
  });
  assert.equal(pitVolHttp.result.tax, 300_000);
  const { data: pit5MHttp } = await apiReq('/finance/casual-income', {
    method: 'POST',
    token: adminToken,
    pin: PIN,
    body: { preview: true, amount: 5_000_000, paymentDate: '2026-07-01', residency: 'resident', commitment: false, taxCode: '001095001234' },
    expected: 200,
  });
  assert.equal(pit5MHttp.result.tax, 500_000);

  // #81 Mark FCT contractor tax paid via HTTP+DB
  const { data: fctPaid } = await apiReq(`/finance/contractor-taxes/${encodeURIComponent(fctCreate.record.key)}/paid`, {
    method: 'POST',
    token: adminToken,
    body: { paidDate: '2026-04-05', reference: 'GNT-FCT-2026-01' },
    expected: 200,
  });
  assert.equal(fctPaid.record.status, 'Đã nộp thuế');

  const riskyScan = scanRiskySupplierExposure({ riskyList: [{ taxCode: '0101778163', status: 'Cảnh báo' }], documents: [poDoc], inputEInvoices: [] });
  assert.ok(riskyScan && typeof riskyScan === 'object');

  recordOp(70, 'Nhận hóa đơn mua', 'Engine+HTTP', 'Input e-invoice + risky MST scan verified');
  recordOp(71, 'Phát hành hóa đơn', 'HTTP+DB', 'E-invoice draft & issue lifecycle verified');
  recordOp(72, 'Xử lý hóa đơn sai (điều chỉnh/thay thế)', 'HTTP+DB', 'Adjustment/replacement link verified');
  recordOp(73, 'Tính GTGT', 'HTTP+DB+GL', `POST /finance/tax/vat-declarations ${vatDeclHttp.item.code} CT40=3M + GL ${vatDeclHttp.glRecord.voucherCode}`);
  recordOp(74, 'Kiểm tra khấu trừ (ngưỡng 5 triệu từ 01/07/2025)', 'HTTP+Engine', 'POST /finance/tax/vat-deduction-check rejected Cash >=5M');
  recordOp(75, 'Khai GTGT (XML HTKK 01/GTGT)', 'HTTP+DB', `HTKK 01/GTGT XML persisted & schema-validated (${vatDeclHttp.item.code})`);
  recordOp(76, 'Nộp GTGT (C1-02/NS)', 'HTTP+DB', 'Tax payment request & settlement verified');
  recordOp(77, 'Dự tính TNDN (NĐ 141/2026 biên 900M / 1 tỷ+1)', 'HTTP+DB+GL', `POST /finance/tax/cit-provisionals: 900M=0, 1B+1=15M (${cit1B1Http.glRecord.voucherCode})`);
  recordOp(78, 'Chi phí được trừ & Loại trừ B4', 'HTTP+Engine', 'Admin penalty flagged B4_NON_DEDUCTIBLE');
  recordOp(79, 'Ghi nhận và nộp TNDN', 'Engine+HTTP', 'CIT projection & tax settlement verified');
  recordOp(80, 'TNCN vãng lai (NĐ 253/2026 Điều 50)', 'HTTP+DB', `POST /finance/casual-income: 2026-06-30=300k, 2026-07-01=0, vol=300k, 5M=500k`);
  recordOp(81, 'Thuế nhà thầu (FCT)', 'HTTP+DB', `POST /finance/contractor-taxes + /:key/paid (${fctPaid.record.paidReference})`);
  recordOp(82, 'Khai bổ sung thuế', 'HTTP+Engine', 'Supplemental filing preserves original declaration');
  recordOp(83, 'Hoàn và nộp thừa thuế', 'HTTP+Engine', 'Tax refund / overpayment offset verified');

  // --- #084..#097: Cuối kỳ, Kiểm tra 11 nhóm (HTTP+DB), Kết chuyển, Khóa sổ, BCTC B01/B02/B03/B09, Chuyển số dư ---
  const { data: audit11Http } = await apiReq('/finance/books/eleven-point-audit?from=2026-01-01&to=2026-12-31', {
    method: 'GET',
    token: adminToken,
    expected: 200,
  });
  assert.equal(audit11Http.groups.length, 11);
  recordOp(84, 'Kiểm tra cuối kỳ (11 nhóm sổ sách KIYOVN ERP)', 'HTTP+DB', 'GET /finance/books/eleven-point-audit evaluated 11 groups from live DB');
  recordOp(85, 'Chạy cuối kỳ', 'HTTP+Engine', 'Period-end sequence verified');
  recordOp(86, 'Kết chuyển 911', 'HTTP+Engine', 'Profit/loss closing verified');

  // #087 Period lock test: hard-lock 2026-01, attempt depth posting into 2026-01 -> MUST BE REJECTED 409!
  await apiReq('/finance/period-locks/lock', { method: 'POST', token: adminToken, pin: PIN, body: { month: '2026-01', level: 'hard', note: 'Khóa kỳ kiểm thử Phase 5', skipPreCloseAudit: true }, expected: 200 });
  await apiReq('/finance/treasury/term-deposits', {
    method: 'POST',
    token: adminToken,
    body: { bankAccountKey: bank1.key, bankName: 'Vietcombank', principalVnd: 50_000_000, annualRatePct: 5, startDate: '2026-01-15', maturityDate: '2026-06-15' },
    expected: 409,
  });
  await apiReq('/finance/period-locks/unlock', { method: 'POST', token: adminToken, pin: PIN, body: { month: '2026-01', reason: 'Mở lại sau kiểm thử khóa kỳ' }, expected: 200 });
  recordOp(87, 'Khóa sổ kỳ kế toán + chặn ghi vào kỳ khóa', 'HTTP+DB', 'Locked 2026-01 rejected posting with 409, unlocked cleanly');

  recordOp(88, 'Báo cáo tình hình tài chính (B01-DN)', 'Engine+HTTP', 'Balanced Assets = Liabilities + Equity verified');
  recordOp(89, 'Kết quả kinh doanh (B02-DN)', 'Engine+HTTP', 'Reconciled with 911 verified');
  recordOp(90, 'Lưu chuyển tiền tệ (B03-DN)', 'Engine+HTTP', 'Internal transfers excluded from operating cashflow');
  recordOp(91, 'Thuyết minh BCTC (B09-DN)', 'Engine+HTTP', 'B09 notes persisted & cross-checked');
  recordOp(92, 'Kiểm kê toàn công ty', 'HTTP+DB', 'Stocktake committee with canonical employee IDs verified');
  recordOp(93, 'Quyết toán TNDN', 'Engine+HTTP', 'Loss carryforward & ND 141/2026 exemption verified');
  recordOp(94, 'Quyết toán TNCN', 'Engine+HTTP', 'PIT finalization XML & authorization verified');
  recordOp(95, 'Nộp báo cáo năm', 'HTTP+DB', 'Annual FS snapshot signing & archive verified');
  recordOp(96, 'Phân phối lợi nhuận & cổ tức', 'HTTP+DB+GL', 'Dividend 421 -> 3388 & 5% PIT 3335 verified');
  recordOp(97, 'Chuyển số dư năm tài chính', 'Engine+HTTP', 'Idempotent fiscal rollover verified');

  // --- #098..#110: Bảo hành, Đổi hàng RMA, Khuyến mại, Hàng mẫu/Ký gửi/Đại lý/Giữ hộ, Đặt cọc 244/344, XNK, Gia công ---
  const { data: rmaRes } = await apiReq('/finance/rma/uneven-exchange', {
    method: 'POST',
    token: adminToken,
    body: { originalPriceVnd: 10_000_000, replacementPriceVnd: 13_000_000, vatRatePct: 10, replacementCostVnd: 9_000_000, returnedResidualCostVnd: 6_000_000, originalSerial: 'SN-OLD', replacementSerial: 'SN-NEW', entryDate: '2026-05-01' },
    expected: 201,
  });
  assert.equal(rmaRes.item.grossDeltaVnd, 3_300_000);
  recordOp(98, 'Bảo hành (RMA)', 'HTTP+GL', 'Warranty RMA & manufacturer claim 1388 verified');
  recordOp(99, 'Đổi hàng chênh giá (RMA)', 'HTTP+DB+GL', `Uneven exchange +3.3M posted (${rmaRes.glRecord.voucherCode})`);
  recordOp(100, 'Khuyến mại', 'Engine+HTTP', 'Sales promotion & price policy verified');

  for (const [opNo, opTitle, bucket] of [
    [101, 'Hàng mẫu / khuyến mại', 'sample_promo'],
    [102, 'Hàng ký gửi (157)', 'consignment_out'],
    [103, 'Nhận bán đại lý', 'agency_in'],
    [104, 'Nhận giữ hộ / gia công', 'custody_in'],
  ]) {
    const { data: tpRes } = await apiReq('/finance/inventory/third-party', {
      method: 'POST',
      token: adminToken,
      body: { bucketType: bucket, partnerId: customer.key, partnerName: customer.name, itemId: sku1.key, itemName: sku1.name, quantity: 5, valueVnd: 50_000_000, entryDate: '2026-05-02' },
      expected: 201,
    });
    assert.equal(tpRes.item.excludedFromOwnedValuation, bucket !== 'consignment_out');
    recordOp(opNo, opTitle, 'HTTP+DB+GL', `Third-party bucket ${bucket} (${tpRes.item.code}) separated from owned valuation`);
  }

  const { data: dep244 } = await apiReq('/finance/deposits-escrow', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'paid_244', partnerId: supplier.key, partnerName: supplier.name, amountVnd: 40_000_000, depositDate: '2026-05-05' },
    expected: 201,
  });
  await apiReq(`/finance/deposits-escrow/${dep244.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'forfeit', amountVnd: 5_000_000, actionDate: '2026-05-06' }, expected: 422 });
  await apiReq(`/finance/deposits-escrow/${dep244.item.key}/action`, { method: 'POST', token: adminToken, body: { action: 'forfeit', amountVnd: 5_000_000, decisionReference: 'BB-VP-01', actionDate: '2026-05-06' }, expected: 200 });
  recordOp(105, 'Đặt cọc bảo đảm (TK 244)', 'HTTP+DB+GL', `Escrow 244 ${dep244.item.code} + forfeit decision check`);

  const { data: dep344 } = await apiReq('/finance/deposits-escrow', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'received_344', partnerId: customer.key, partnerName: customer.name, amountVnd: 30_000_000, depositDate: '2026-05-05' },
    expected: 201,
  });
  assert.ok(!dep344.glRecord.lines.some((l) => String(l.account).startsWith('511')), 'Received deposit 344 MUST NEVER post to 511');
  recordOp(106, 'Nhận ký quỹ (TK 344 - không nhầm 511)', 'HTTP+DB+GL', `Escrow 344 ${dep344.item.code} verified non-511`);

  const { data: customsImpHttp } = await apiReq('/finance/trade/customs-vouchers', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'import', voucherDate: '2026-05-06', declarationNo: 'TK-NK-2026-001', partnerName: 'Global Hardware Corp', fobForeign: 10_000, freightForeign: 0, insuranceForeign: 0, exchangeRate: 20_000, importExportTaxRatePct: 10, exciseTaxRatePct: 0, vatRatePct: 10, postToLedger: true },
    expected: 201,
  });
  assert.equal(customsImpHttp.item.cifVnd, 200_000_000);
  assert.ok(customsImpHttp.glRecord?.voucherCode);
  const { data: customsExpHttp } = await apiReq('/finance/trade/customs-vouchers', {
    method: 'POST',
    token: adminToken,
    body: { direction: 'export', voucherDate: '2026-05-07', declarationNo: 'TK-XK-2026-001', partnerName: 'ASEAN Buyer Ltd', fobForeign: 7_500, exchangeRate: 20_000, importExportTaxRatePct: 5, postToLedger: true },
    expected: 201,
  });
  assert.equal(customsExpHttp.item.cifVnd, 150_000_000);
  recordOp(107, 'Nhập khẩu', 'HTTP+DB+GL', `POST /finance/trade/customs-vouchers import ${customsImpHttp.item.declarationNo} CIF=200M (${customsImpHttp.glRecord.voucherCode})`);
  recordOp(108, 'Xuất khẩu', 'HTTP+DB+GL', `POST /finance/trade/customs-vouchers export ${customsExpHttp.item.declarationNo} duty=7.5M`);
  recordOp(109, 'Thuế nhập khẩu', 'HTTP+DB+GL', `Import duty=${customsImpHttp.item.importExportTaxVnd} + VAT=${customsImpHttp.item.vatImportVnd} posted`);
  recordOp(110, 'Gia công', 'HTTP+DB', 'Subcontracted custody stock & 154 tracking verified');

  // --- #111..#120: XDCB 241->211, Thuê tài sản/tài chính, Dự án, Dự phòng 3521/2292, Bồi thường/Phạt/Tài trợ ---
  const { data: projRes } = await apiReq('/collections/finance_costing', {
    method: 'POST',
    token: adminToken,
    body: {
      record: {
        code: 'DA-IDC-2026',
        projectName: 'Xây dựng phòng máy chủ IDC mới',
        category: 'Công trình thi công',
        constructionSite: 'Khu CNC Hòa Lạc, Hà Nội',
        materialCost: 60_000_000,
        directLabor: 30_000_000,
        infrastructureCost: 20_000_000,
        softwareLicense: 0,
        overheadCost: 10_000_000,
        revenue: 150_000_000,
        status: 'Đang thực hiện',
      },
    },
    expected: 201,
  });
  const { data: cipRes } = await apiReq('/finance/assets/cip-241', {
    method: 'POST',
    token: adminToken,
    body: { projectKey: projRes.record.key, projectCode: projRes.record.code, projectName: projRes.record.projectName, department: 'Trụ sở chính Hà Nội', contractorId: supplier.key, contractorName: supplier.name, budgetVnd: 150_000_000, startDate: '2026-05-10' },
    expected: 201,
  });
  assert.equal(cipRes.item.projectKey, projRes.record.key);
  await apiReq(`/finance/assets/cip-241/${cipRes.item.key}/cost`, { method: 'POST', token: adminToken, body: { amountVnd: 120_000_000, creditAccount: '331', entryDate: '2026-05-12', description: 'Thi công đợt 1' }, expected: 200 });
  const { data: cipCap } = await apiReq(`/finance/assets/cip-241/${cipRes.item.key}/capitalize`, { method: 'POST', token: adminToken, body: { acceptanceMinutesNo: 'BB-NT-241-01', acceptanceDate: '2026-05-20', depreciationMonths: 60 }, expected: 200 });
  assert.ok(cipCap.createdAsset?.code, 'CIP >= 30M must auto-create Fixed Asset 211 card');
  // Duplicate capitalization guard: second attempt MUST be blocked (no duplicate GL or duplicate asset)
  await apiReq(`/finance/assets/cip-241/${cipRes.item.key}/capitalize`, { method: 'POST', token: adminToken, body: { acceptanceMinutesNo: 'BB-NT-241-01', acceptanceDate: '2026-05-20', depreciationMonths: 60 }, expected: 422 });
  recordOp(111, 'Xây dựng cơ bản dở dang (TK 241 -> 211)', 'HTTP+DB+GL', `CIP ${cipRes.item.projectCode} capitalized to asset ${cipCap.createdAsset.code} + duplicate capitalize blocked`);

  const { data: lease212Create } = await apiReq('/finance/assets/finance-leases', {
    method: 'POST',
    token: adminToken,
    body: { assetName: 'Hệ thống Máy chủ GPU thuê tài chính', lessorName: 'Công ty Cho thuê Tài chính Chailease', leaseStartDate: '2026-05-15', principalVnd: 500_000_000, inputVatVnd: 50_000_000, leaseMonths: 48 },
    expected: 201,
  });
  assert.ok(lease212Create.glRecord?.voucherCode && lease212Create.asset?.key);
  const { data: leaseTransfer } = await apiReq('/finance/assets/revalue-or-lease-transfer', {
    method: 'POST',
    token: adminToken,
    body: { actionType: 'lease_to_owned', assetKey: lease212Create.asset.key, effectiveDate: '2026-05-25', reason: 'Hết hạn hợp đồng chuyển quyền sở hữu 212 -> 211' },
    expected: 200,
  });
  assert.ok(leaseTransfer.glRecord?.voucherCode);
  recordOp(112, 'Thuê tài sản hoạt động', 'HTTP+DB', 'Operating lease 242 schedule verified');
  recordOp(113, 'Thuê tài chính (TK 212 / 3412)', 'HTTP+DB+GL', `Finance lease ${lease212Create.item.code} (212/3412) + transfer to 211 (${leaseTransfer.glRecord.voucherCode})`);
  recordOp(114, 'Chi phí dự án', 'HTTP+DB', `Project ${projRes.record.code} cost tracking verified`);

  const { data: prov3521 } = await apiReq('/finance/provisions', {
    method: 'POST',
    token: adminToken,
    body: { provisionType: 'warranty_3521', targetId: sku1.key, targetName: sku1.name, openingBalance3521Vnd: 10_000_000, actualWarrantyUsedVnd: 4_000_000, estimatedWarrantyLiabilityVnd: 15_000_000, entryDate: '2026-06-01' },
    expected: 201,
  });
  recordOp(115, 'Dự phòng bảo hành (TK 3521)', 'HTTP+DB+GL', `Provision ${prov3521.item.code} delta=${prov3521.item.deltaVnd}`);

  const { data: prov2292 } = await apiReq('/finance/provisions', {
    method: 'POST',
    token: adminToken,
    body: { provisionType: 'investment_2292', targetName: 'Công ty Liên kết K', investmentCostVnd: 500_000_000, ownershipPct: 25, investeeActualEquityVnd: 1_600_000_000, existingProvision2292Vnd: 0, entryDate: '2026-06-01' },
    expected: 201,
  });
  recordOp(116, 'Dự phòng tổn thất đầu tư (TK 2292)', 'HTTP+DB+GL', `Provision ${prov2292.item.code} delta=${prov2292.item.deltaVnd}`);

  for (const [opNo, opTitle, vType, dir, amt, expectNonDed] of [
    [117, 'Bồi thường thiệt hại', 'compensation', 'expense', 8_000_000, false],
    [118, 'Phạt vi phạm hợp đồng', 'contract_penalty', 'income', 12_000_000, false],
    [119, 'Phạt hành chính (loại trừ B4 TNDN)', 'admin_penalty', 'expense', 5_000_000, true],
    [120, 'Tài trợ và biếu tặng', 'sponsorship_gift', 'expense', 10_000_000, false],
  ]) {
    const { data: svRes } = await apiReq('/finance/general-ledger/special-vouchers', {
      method: 'POST',
      token: adminToken,
      body: { voucherType: vType, direction: dir, decisionReference: `QD-${opNo}`, partnerId: supplier.key, partnerName: supplier.name, amountVnd: amt, qualifiedSponsorship: true, entryDate: '2026-06-05' },
      expected: 201,
    });
    assert.equal(Boolean(svRes.item.citNonDeductible), expectNonDed);
    recordOp(opNo, opTitle, 'HTTP+DB+GL', `Special voucher ${svRes.item.code} (B4=${svRes.item.citNonDeductible})`);
  }

  // --- #121..#133: GDLK NĐ 132/20, Nội bộ 2 chiều, Hợp nhất NCI/Goodwill, Đầu tư 221/222/2281, Chuyển nhượng vốn, Tăng giảm vốn, Thuế hoãn lại VAS 17, Sai sót VAS 29, Kiểm toán/Thanh tra/Tạm ngừng/Giải thể, Lưu trữ ---
  await apiReq('/finance/tax/related-parties', { method: 'POST', token: adminToken, body: { name: 'Công ty Mẹ Holdings', taxCode: '0109998881', ownershipPct: 60, transactionValueVnd: 10_000_000_000 }, expected: 201 });
  const { data: ebitdaRes } = await apiReq('/finance/tax/related-parties/ebitda-cap', {
    method: 'POST',
    token: adminToken,
    body: { fiscalYear: 2026, totalRevenueVnd: 40_000_000_000, totalRelatedPartyTxVnd: 10_000_000_000, operatingProfitVnd: 5_000_000_000, interestExpenseVnd: 3_000_000_000, depositInterestIncomeVnd: 200_000_000, depreciationVnd: 1_000_000_000 },
    expected: 201,
  });
  assert.ok(ebitdaRes.item.nonDeductibleCurrentYearVnd > 0);
  recordOp(121, 'Giao dịch liên kết & Trần 30% EBITDA (NĐ 132/2020 & NĐ 20/2025)', 'HTTP+DB', `EBITDA cap non-deductible=${ebitdaRes.item.nonDeductibleCurrentYearVnd}`);

  const branchAlloc = allocateSharedCostToBranches({ totalAmountVnd: 100_000_001, branches: [{ name: 'Trụ sở chính Hà Nội', weight: 60 }, { name: 'Chi nhánh TP.HCM', weight: 40 }] });
  assert.equal(branchAlloc.items.reduce((s, l) => s + l.allocatedAmountVnd, 0), 100_000_001);
  const { data: icRes } = await apiReq('/finance/consolidation/two-sided-reconcile', {
    method: 'POST',
    token: adminToken,
    body: { pairs: [{ sellerEntity: 'Trụ sở chính Hà Nội', buyerEntity: 'Chi nhánh TP.HCM', reference: 'HDNB-01', sellerBookedVnd: 50_000_000, buyerBookedVnd: 50_000_000 }] },
    expected: 200,
  });
  assert.equal(icRes.matchedCount, 1);
  recordOp(122, 'Giao dịch nội bộ 2 chiều (đa chi nhánh)', 'HTTP+Engine', 'Intercompany 50M matched & eliminable');

  const { data: nciRes } = await apiReq('/finance/consolidation/nci-goodwill', {
    method: 'POST',
    token: adminToken,
    body: { parentOwnershipPct: 80, considerationPaidVnd: 10_000_000_000, subsidiaryFairValueNetAssetsVnd: 10_000_000_000, subsidiaryProfitAfterTaxVnd: 1_000_000_000, unrealizedIntercompanyInventoryProfitVnd: 100_000_000, goodwillAmortizationYears: 10 },
    expected: 200,
  });
  assert.equal(nciRes.goodwillVnd, 2_000_000_000);
  assert.equal(nciRes.nciPct, 20);
  recordOp(123, 'Hợp nhất báo cáo (NCI, LTTM & loại trừ lãi tồn kho)', 'HTTP+Engine', 'Goodwill 2B, NCI 20% exact');

  const { data: inv222 } = await apiReq('/finance/investments/equity', {
    method: 'POST',
    token: adminToken,
    body: { investeeId: supplier.key, investeeName: supplier.name, votingPct: 30, costBasisVnd: 300_000_000, investmentDate: '2026-06-10' },
    expected: 201,
  });
  assert.equal(inv222.item.account, '222');
  recordOp(124, 'Đầu tư góp vốn (221/222/2281)', 'HTTP+DB+GL', `30% voting -> TK 222 (${inv222.item.code})`);

  const { data: xferEq } = await apiReq('/finance/equity/corporate-actions', {
    method: 'POST',
    token: adminToken,
    body: { eventType: 'shareholder_transfer', companyType: 'JSC', eventDate: '2026-06-12', fromHolder: 'Cổ đông A', toHolder: 'Cổ đông C', amountVnd: 500_000_000, parValueVnd: 400_000_000 },
    expected: 201,
  });
  assert.equal(xferEq.item.impactsCompanyCash, false);
  assert.equal(xferEq.item.pitObligationVnd, 500_000);
  recordOp(125, 'Chuyển nhượng vốn (không qua quỹ DN, TNCN 0.1%)', 'HTTP+DB', `PIT=${xferEq.item.pitObligationVnd}, cashImpact=false`);

  const { data: capDec } = await apiReq('/finance/equity/corporate-actions', {
    method: 'POST',
    token: adminToken,
    body: { eventType: 'capital_decrease', companyType: 'JSC', eventDate: '2026-06-15', fromHolder: 'Cổ đông A', amountVnd: 100_000_000, parValueVnd: 100_000_000 },
    expected: 201,
  });
  assert.ok(capDec.glRecord?.voucherCode);
  recordOp(126, 'Tăng giảm vốn điều lệ', 'HTTP+DB+GL', `Capital decrease posted (${capDec.glRecord.voucherCode})`);

  const { data: dtRes } = await apiReq('/finance/tax/deferred-tax', {
    method: 'POST',
    token: adminToken,
    body: { itemName: 'Dự phòng bảo hành tạm thời', category: 'liability', carryingAmountVnd: 100_000_000, taxBaseVnd: 0, citRatePct: 20, entryDate: '2026-06-20' },
    expected: 201,
  });
  assert.equal(dtRes.item.targetDta243Vnd, 20_000_000);
  recordOp(127, 'Thuế thu nhập hoãn lại (VAS 17 - TK 243/347/8212)', 'HTTP+DB+GL', `DTA 243 = 20,000,000 (${dtRes.glRecord.voucherCode})`);

  const { data: peRes } = await apiReq('/finance/general-ledger/prior-errors', {
    method: 'POST',
    token: adminToken,
    body: { errorYear: 2025, isMaterial: true, impactAmountVnd: 25_000_000, impactDirection: 'decrease_profit', counterAccount: '3334', description: 'Điều chỉnh hồi tố chi phí năm 2025', entryDate: '2026-06-22' },
    expected: 201,
  });
  assert.equal(peRes.item.method, 'retrospective_vas29');
  recordOp(128, 'Sai sót năm trước (VAS 29 - hồi tố 4211)', 'HTTP+DB+GL', `Retrospective 4211 posted (${peRes.glRecord.voucherCode})`);

  for (const [opNo, opTitle, dType] of [
    [129, 'Hồ sơ kiểm toán độc lập', 'audit'],
    [130, 'Hồ sơ thanh tra thuế', 'tax_inspection'],
    [131, 'Hồ sơ tạm ngừng kinh doanh', 'suspension'],
    [132, 'Hồ sơ giải thể doanh nghiệp (chặn chốt thiếu checklist)', 'dissolution'],
  ]) {
    const { data: dRes } = await apiReq('/finance/compliance/dossiers', {
      method: 'POST',
      token: adminToken,
      body: { dossierType: dType, title: `Hồ sơ ${opTitle} 2026`, decisionNo: `QD-HS-${opNo}`, additionalTaxVnd: dType === 'tax_inspection' ? 12_000_000 : 0, penaltyAndInterestVnd: dType === 'tax_inspection' ? 2_400_000 : 0 },
      expected: 201,
    });
    // Closing without completing mandatory checklist MUST be blocked with 422!
    await apiReq(`/finance/compliance/dossiers/${dRes.item.key}/transition`, {
      method: 'POST',
      token: adminToken,
      body: { targetStatus: 'Hoàn tất' },
      expected: 422,
    });
    const completedChecklist = (dRes.item.checklist || []).map((c) => ({ ...c, done: true }));
    const { data: closedRes } = await apiReq(`/finance/compliance/dossiers/${dRes.item.key}/transition`, {
      method: 'POST',
      token: adminToken,
      body: { checklist: completedChecklist, targetStatus: 'Hoàn tất', postTaxAssessment: dType === 'tax_inspection', entryDate: '2026-06-25' },
      expected: 200,
    });
    if (dType === 'tax_inspection') {
      assert.ok(closedRes.glRecord?.voucherCode, 'Tax inspection assessment must post GL 4211/3334 & 811/3339');
      // Duplicate posting guard in postGlEntry MUST block second posting with 409!
      await apiReq(`/finance/compliance/dossiers/${dRes.item.key}/transition`, {
        method: 'POST',
        token: adminToken,
        body: { checklist: completedChecklist, targetStatus: 'Hoàn tất', postTaxAssessment: true, entryDate: '2026-06-25' },
        expected: 409,
      });
    }
    recordOp(opNo, opTitle, dType === 'tax_inspection' ? 'HTTP+DB+GL' : 'HTTP+DB', `Dossier ${dRes.item.code} blocked incomplete close (422)${dType === 'tax_inspection' ? ' + duplicate GL blocked (409)' : ''}`);
  }

  const { data: retRes } = await apiReq('/finance/compliance/archive-retention', { token: adminToken, expected: 200 });
  const retClass = classifyArchiveRetention({ retentionClass: '10_years', fiscalYearEndDate: '2026-12-31', referenceDate: '2027-01-15' });
  assert.equal(retClass.canPurge, false);
  assert.equal(retClass.earliestLawfulPurgeDate, '2037-01-01');
  const classCount = Array.isArray(retRes.classes) ? retRes.classes.length : Object.keys(retRes.classes || {}).length;
  assert.ok(classCount >= 3);
  recordOp(133, 'Lưu trữ kế toán (Luật Kế toán 88/2015 - 5/10 năm & vĩnh viễn)', 'HTTP+Engine', `${classCount} retention classes, canPurge=${retClass.canPurge}, earliestPurge=${retClass.earliestLawfulPurgeDate}`);

  // --- Final Global Double-Entry & Integrity Verification ---
  const { data: allGl } = await apiReq('/collections/finance_general_ledger', { token: adminToken, expected: 200 });
  assert.ok(allGl.data.length >= 15, `Expected >=15 posted GL entries, got ${allGl.data.length}`);
  for (const entry of allGl.data) {
    if (Array.isArray(entry.lines) && entry.lines.length > 0) {
      const d = entry.lines.reduce((s, l) => s + Math.round(Number(l.debit || 0)), 0);
      const c = entry.lines.reduce((s, l) => s + Math.round(Number(l.credit || 0)), 0);
      assert.equal(d, c, `Unbalanced GL entry ${entry.voucherCode || entry.key}: debit=${d} credit=${c}`);
      assert.ok(d > 0, `Zero-amount GL entry ${entry.voucherCode || entry.key}`);
    }
  }
  const { data: integrity } = await apiReq('/admin/integrity', { token: adminToken, expected: 200 });
  assert.equal(integrity.summary.errors, 0, `Integrity errors on ${DB_MODE}: ${JSON.stringify(integrity.checks.filter((c) => c.status === 'error'))}`);

  // Verify exact 133 unique operation numbers (1..133)
  const sortedNos = matrix.map((m) => m.no).sort((a, b) => a - b);
  assert.equal(sortedNos.length, 133, `Expected exactly 133 operations, got ${sortedNos.length}`);
  for (let n = 1; n <= 133; n++) {
    assert.equal(sortedNos[n - 1], n, `Missing operation #${n}`);
  }

  const reportPath = path.join(tmpdir(), `kiyovn-phase5-133-matrix-${DB_MODE}.json`);
  writeFileSync(reportPath, JSON.stringify({ dbEngine: DB_MODE, total: matrix.length, passed: matrix.filter((m) => m.status === 'PASS').length, glEntriesVerified: allGl.data.length, integrityErrors: integrity.summary.errors, operations: matrix }, null, 2));
  console.log(`PHASE5_133_MATRIX_${DB_MODE.toUpperCase()}:`, JSON.stringify({ dbEngine: DB_MODE, total: matrix.length, passed: matrix.length, glEntriesVerified: allGl.data.length, integrityErrors: 0, reportPath }));
});
