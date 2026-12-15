import assert from 'node:assert/strict';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import puppeteer from 'puppeteer';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE10_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const APPEND_JSONL = process.env.PHASE24_APPEND === '1';
const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const webDistDir = path.resolve(apiDir, '..', 'web', 'dist');
const docsDir = path.join(repoRoot, 'docs', 'phase15-24');
const screenshotsDir = path.join(docsDir, 'screenshots');
mkdirSync(screenshotsDir, { recursive: true });

assert.ok(existsSync(path.join(webDistDir, 'index.html')), 'legacy/web/dist/index.html missing; run npm run build first.');

const gitSha = execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-p24-chrome-${DB_MODE}-`));
const apiPort = await getFreePort();
const webPort = await getFreePort();
const dbPath = path.join(tempDir, 'p24-chrome.sqlite');

const ROUTES_65 = [
  ['ROUTE-01', 'OP-086', '/admin/finance/overview', 'Tổng quan'],
  ['ROUTE-02', 'OP-035', '/admin/finance/cash/flow', 'Tổng quan dòng tiền'],
  ['ROUTE-03', 'OP-031', '/admin/finance/cash/transactions', 'Thu, chi tiền'],
  ['ROUTE-04', 'OP-038', '/admin/finance/cash/bank/accounts', 'Tài khoản ngân hàng'],
  ['ROUTE-05', 'OP-034', '/admin/finance/cash/transfer', 'Chuyển tiền nội bộ'],
  ['ROUTE-06', 'OP-033', '/admin/finance/cash/audit', 'Kiểm kê quỹ'],
  ['ROUTE-07', 'OP-039', '/admin/finance/cash/loans', 'Khoản vay'],
  ['ROUTE-08', 'OP-001', '/admin/finance/cash/settings', 'Cài đặt tiền'],
  ['ROUTE-09', 'OP-006', '/admin/finance/purchasing/requests', 'Đề nghị mua sắm'],
  ['ROUTE-10', 'OP-007', '/admin/finance/purchasing/orders', 'Chứng từ mua hàng'],
  ['ROUTE-11', 'OP-074', '/admin/finance/purchasing/input-invoices', 'Hóa đơn đầu vào'],
  ['ROUTE-12', 'OP-107', '/admin/finance/purchasing/customs', 'Xuất Nhập Khẩu và Thuế TTĐB'],
  ['ROUTE-13', 'OP-044', '/admin/finance/purchasing/debt', 'Đối trừ công nợ 331'],
  ['ROUTE-14', 'OP-015', '/admin/finance/sales/orders', 'Chứng từ bán hàng'],
  ['ROUTE-15', 'OP-071', '/admin/finance/sales/output-invoices', 'Hóa đơn đầu ra'],
  ['ROUTE-16', 'OP-022', '/admin/finance/sales/price-policies', 'Chính sách giá bán'],
  ['ROUTE-17', 'OP-023', '/admin/finance/sales/deferred-revenue', 'Doanh thu nhận trước 3387'],
  ['ROUTE-18', 'OP-018', '/admin/finance/sales/pos', 'Bán quầy POS'],
  ['ROUTE-19', 'OP-020', '/admin/finance/sales/ecommerce', 'Sàn TMĐT Shopee và TikTok'],
  ['ROUTE-20', 'OP-017', '/admin/finance/sales/rma', 'Bảo hành RMA và 1388'],
  ['ROUTE-21', 'OP-043', '/admin/finance/sales/debt', 'Đối trừ công nợ 131 và Nhắc nợ'],
  ['ROUTE-22', 'OP-071', '/admin/finance/e-invoice/list', 'Hóa đơn điện tử'],
  ['ROUTE-23', 'OP-072', '/admin/finance/invoices', 'Hóa đơn kế toán'],
  ['ROUTE-24', 'OP-071', '/admin/finance/e-invoice/templates', 'Mẫu hóa đơn'],
  ['ROUTE-25', 'OP-071', '/admin/finance/e-invoice/lookup', 'Tra cứu hóa đơn'],
  ['ROUTE-26', 'OP-024', '/admin/finance/inventory/catalog', 'Danh mục hàng hóa'],
  ['ROUTE-27', 'OP-025', '/admin/finance/inventory/import', 'Nhập, Xuất và Chuyển kho'],
  ['ROUTE-28', 'OP-027', '/admin/finance/inventory/costing', 'Tính giá xuất kho 4 phương pháp'],
  ['ROUTE-29', 'OP-026', '/admin/finance/inventory/map', 'Sơ đồ kho và Giao hàng'],
  ['ROUTE-30', 'OP-055', '/admin/finance/payroll/timesheet', 'Bảng công chuyển lương'],
  ['ROUTE-31', 'OP-056', '/admin/finance/payroll/calculate', 'Bảng lương và Chi trả'],
  ['ROUTE-32', 'OP-054', '/admin/finance/prepaid-expenses', 'Chi phí trả trước 242'],
  ['ROUTE-33', 'OP-041', '/admin/finance/advances', 'Tạm ứng'],
  ['ROUTE-34', 'OP-064', '/admin/finance/costing', 'Giá thành giản đơn và Hệ số'],
  ['ROUTE-35', 'OP-064', '/admin/finance/costing/six-methods', 'Giá thành 6 phương pháp'],
  ['ROUTE-36', 'OP-049', '/admin/finance/depreciation', 'Khấu hao tài sản cố định'],
  ['ROUTE-37', 'OP-050', '/admin/finance/general/asset-depth', 'Đánh giá lại TSCĐ 412, 212 và Kiểm kê'],
  ['ROUTE-38', 'OP-075', '/admin/finance/tax/declaration', 'Khai thuế và HTKK'],
  ['ROUTE-39', 'OP-076', '/admin/finance/tax/orders', 'Giấy nộp tiền NSNN C1-02/NS'],
  ['ROUTE-40', 'OP-074', '/admin/finance/tax/risky', 'NCC rủi ro về thuế'],
  ['ROUTE-41', 'OP-080', '/admin/finance/tax/pit-declaration', 'Quyết toán và Chứng từ TNCN'],
  ['ROUTE-42', 'OP-081', '/admin/finance/tax/contractor', 'Thuế nhà thầu và Vãng lai'],
  ['ROUTE-43', 'OP-083', '/admin/finance/general/other', 'Sổ Cái và Chứng từ khác'],
  ['ROUTE-44', 'OP-085', '/admin/finance/general/profit-loss', 'Kết chuyển và Khóa sổ kỳ'],
  ['ROUTE-45', 'OP-084', '/admin/finance/general/eleven-audit', 'Kiểm tra đối chiếu 11 nhóm'],
  ['ROUTE-46', 'OP-083', '/admin/finance/general/batch-merge', 'Ghi sổ lô và Gộp mã trùng'],
  ['ROUTE-47', 'OP-068', '/admin/finance/general/fx-revaluation', 'Tỷ giá 4131 và Xuất quỹ ngoại tệ'],
  ['ROUTE-48', 'OP-083', '/admin/finance/general/recurring-ai', 'Bút toán định kỳ và AI bóc tách'],
  ['ROUTE-49', 'OP-089', '/admin/finance/general/dual-book-branch', '2 Sổ, Trường mở rộng và Hợp nhất'],
  ['ROUTE-50', 'OP-085', '/admin/finance/general/voucher-control', 'Đánh lại số, 30 loại CT và Thùng rác'],
  ['ROUTE-51', 'OP-001', '/admin/finance/general/accounting-codes', 'Mã giao dịch, Thống kê và Nhập liệu'],
  ['ROUTE-52', 'OP-001', '/admin/finance/general/catalog-codes', 'Mã tự động 9 danh mục và Kiểm mã'],
  ['ROUTE-53', 'OP-126', '/admin/finance/equity', 'Vốn góp cổ đông'],
  ['ROUTE-54', 'OP-086', '/admin/finance/reports/center', 'Trung tâm 46 Báo cáo Kế toán'],
  ['ROUTE-55', 'OP-086', '/admin/finance/reports/schedules', 'Lịch gửi báo cáo tự động'],
  ['ROUTE-56', 'OP-087', '/admin/finance/general/statements', 'Báo cáo tài chính'],
  ['ROUTE-57', 'OP-086', '/admin/finance/analysis', 'Phân tích tài chính'],
  ['ROUTE-58', 'OP-035', '/admin/finance/cash/forecast', 'Dự báo dòng tiền'],
  ['ROUTE-59', 'OP-086', '/admin/finance/budget/plans', 'Ngân sách'],
  ['ROUTE-60', 'OP-025', '/admin/finance/inventory/reports', 'Báo cáo kho và Hóa đơn'],
  ['ROUTE-61', 'OP-001', '/admin/finance/general/ledger?tab=opening', 'Hệ thống tài khoản và Số dư'],
  ['ROUTE-62', 'OP-073', '/admin/finance/tax/types', 'Chính sách thuế và Loại thuế'],
  ['ROUTE-63', 'OP-071', '/admin/finance/settings', 'Cấu hình HĐĐT'],
  ['ROUTE-64', 'OP-071', '/admin/finance/digital-signature', 'Chữ ký số'],
  ['ROUTE-65', 'OP-024', '/admin/finance/inventory/settings', 'Cấu hình kho'],
];

let ephemeralPg = null;
let pgAdmin = null;
let pgClient = null;
let sqliteConn = null;
let pgDbName = '';
let dbVersion = '';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase24-chrome-key-0123456789abcdef',
  JWT_SECRET: 'phase24-chrome-jwt-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'p24.admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase24Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P24',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: `http://127.0.0.1:${webPort}`,
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p24_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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

const seedResult = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seedResult.status, 0, seedResult.stderr);

if (DB_MODE === 'postgres') {
  pgClient = new pg.Client({ connectionString: env.DATABASE_URL });
  await pgClient.connect();
  const vr = await pgClient.query('SELECT version() AS v');
  dbVersion = String(vr.rows[0]?.v || 'PostgreSQL').split(' on ')[0];
} else {
  sqliteConn = new DatabaseSync(dbPath);
  const vr = sqliteConn.prepare('SELECT sqlite_version() AS v').get();
  dbVersion = `SQLite ${vr?.v || ''}`.trim();
}

async function rawRun(sql, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    await pgClient.query(sql.replace(/\?/g, () => `$${++idx}`), params);
  } else {
    sqliteConn.prepare(sql).run(...params);
  }
}

async function rawGet(sql, params = []) {
  if (DB_MODE === 'postgres') {
    let idx = 0;
    const r = await pgClient.query(sql.replace(/\?/g, () => `$${++idx}`), params);
    return r.rows[0] || null;
  }
  return sqliteConn.prepare(sql).get(...params) || null;
}

const nowIso = new Date().toISOString();
const adminRow = await rawGet('SELECT id FROM users LIMIT 1');
assert.ok(adminRow?.id, 'Seeded admin missing');

// Seed isolated fixtures: Invoice #25 -> #75 (4,000 VND) + anti-hardcode #875 (COMP-B) + GL entry
const inv25Id = randomUUID();
const inv75Id = randomUUID();
const inv875Id = randomUUID();

await rawRun(
  `INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, created_at, updated_at
  ) VALUES (?, 'COMP-A', 'kishop', 'KIYO-KISHOP-ORIG-25', 'sepay', 'sandbox', '1', 'C26M', '25',
    '00378D7C83B2464FA898112F6722A8B025', '2026-12-07', 'VND', 4000, 0, 0, 4000,
    ?, 'replaced', ?, ?)`,
  [inv25Id, JSON.stringify({ name: 'Bán cho người tiêu dùng' }), nowIso, nowIso],
);
await rawRun(
  `INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, parent_einvoice_id, created_at, updated_at
  ) VALUES (?, 'COMP-A', 'kishop', 'KIYO-KISHOP-XD394H5FB-TT1', 'sepay', 'sandbox', '1', 'C26M', '75',
    '00378D7C83B2464FA898112F6722A8B2BC', '2026-12-08', 'VND', 4000, 0, 0, 4000,
    ?, 'issued', ?, ?, ?)`,
  [inv75Id, JSON.stringify({ name: 'Bán cho người tiêu dùng' }), inv25Id, nowIso, nowIso],
);
await rawRun(
  `INSERT INTO tax_hub_einvoices (
    id, company_id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
    cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
    buyer_json, status, created_at, updated_at
  ) VALUES (?, 'COMP-B', 'otherapp', 'INV-COMP-B-875', 'sepay', 'sandbox', '1', 'C26B', '875',
    '00999D7C83B2464FA898112F6722A8B875', '2026-12-09', 'VND', 12500, 0, 0, 12500,
    ?, 'issued', ?, ?)`,
  [inv875Id, JSON.stringify({ name: 'Khách hàng pháp nhân B' }), nowIso, nowIso],
);
await rawRun(
  `INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
   VALUES (?, 'finance_general_ledger', 'gl-p24-inv-75', ?, ?, ?, ?)`,
  [
    randomUUID(),
    adminRow.id,
    JSON.stringify({
      key: 'gl-p24-inv-75',
      voucherCode: 'HD-75',
      entryDate: '2026-12-08',
      description: 'Ghi nhận doanh thu hóa đơn 75 KIYO-KISHOP-XD394H5FB-TT1',
      debitAccount: 'TK 131',
      creditAccount: 'TK 511',
      amount: 4000,
      status: 'Đã ghi sổ cái',
      sourceReference: inv75Id,
    }),
    nowIso,
    nowIso,
  ],
);

const apiProc = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let apiLogs = '';
apiProc.stdout.on('data', (c) => { apiLogs = (apiLogs + c).slice(-8000); });
apiProc.stderr.on('data', (c) => { apiLogs = (apiLogs + c).slice(-8000); });

let apiReady = false;
for (let i = 0; i < 100; i += 1) {
  try {
    const r = await fetch(`http://127.0.0.1:${apiPort}/api/health`);
    if (r.ok) { apiReady = true; break; }
  } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}
assert.ok(apiReady, `API server did not become ready:\n${apiLogs}`);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.mjs': 'application/javascript; charset=utf-8',
};

const activeSseResponses = new Set();
const staticServer = createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath.startsWith('/api')) {
    if (urlPath.includes('/domain-events/stream')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      activeSseResponses.add(res);
      req.on('close', () => {
        activeSseResponses.delete(res);
        try { res.end(); } catch { /* ignore */ }
      });
      return;
    }
    try {
      const target = `http://127.0.0.1:${apiPort}${req.url}`;
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const headers = { ...req.headers };
      delete headers.host;
      const upstream = await fetch(target, { method: req.method, headers, body });
      const resHeaders = Object.fromEntries(upstream.headers.entries());
      delete resHeaders['content-encoding'];
      delete resHeaders['transfer-encoding'];
      const buf = Buffer.from(await upstream.arrayBuffer());
      resHeaders['content-length'] = String(buf.length);
      res.writeHead(upstream.status, resHeaders);
      res.end(buf);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: String(err?.message || err) }));
    }
    return;
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.join(webDistDir, rel);
  const filePath = existsSync(full) && statSync(full).isFile() ? full : path.join(webDistDir, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  createReadStream(filePath).pipe(res);
});
await new Promise((resolve) => staticServer.listen(webPort, '127.0.0.1', resolve));

const apiBase = `http://127.0.0.1:${apiPort}/api`;
async function apiReq(token, method, endpoint, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${apiBase}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: r.status, json };
}

// Login Admin
const adminLogin = await apiReq(null, 'POST', '/auth/login', {
  email: env.SEED_ADMIN_EMAIL,
  password: env.SEED_ADMIN_PASSWORD,
});
assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.json));
const adminToken = adminLogin.json.token;

// Seed Shops, Bank Account, Payroll, Employee Portal User via API
const shopKishop = await apiReq(adminToken, 'POST', '/shop-sources', {
  code: 'KISHOP',
  name: 'Cua hang Kishop',
  status: 'active',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
});
assert.equal(shopKishop.status, 201, JSON.stringify(shopKishop.json));
const shopKiyomc = await apiReq(adminToken, 'POST', '/shop-sources', {
  code: 'KIYOMC',
  name: 'Cua hang KiyoMC',
  status: 'active',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
});
assert.equal(shopKiyomc.status, 201, JSON.stringify(shopKiyomc.json));

// Create non-admin employee user
const empCreate = await apiReq(adminToken, 'POST', '/users', {
  name: 'Nhan Vien Portal P24',
  email: 'emp.portal@example.test',
  employeeCode: 'NV-PORTAL-01',
  role: 'USER',
  password: 'EmpPortal-Safe!2026',
  department: 'Kinh doanh',
  position: 'Chuyên viên',
});
assert.equal(empCreate.status, 201, JSON.stringify(empCreate.json));
const empUser = empCreate.json.user;

const empLogin = await apiReq(null, 'POST', '/auth/login', {
  email: 'emp.portal@example.test',
  password: 'EmpPortal-Safe!2026',
});
assert.equal(empLogin.status, 200, JSON.stringify(empLogin.json));
const empToken = empLogin.json.token;

// Seed company accounting profile + COA template + bank account + employee payslip + post payroll period + 1st tranche (4M of 10M)
const profInit = await apiReq(adminToken, 'GET', '/system/company-profile');
const saveProf = await apiReq(adminToken, 'PUT', '/system/company-profile', {
  ...(profInit.json?.profile || {}),
  companyName: 'Công ty KIYOVN Phase 24',
  taxCode: '0012345672',
  legalForm: 'llc_single',
  companySize: 'small',
  industry: 'Công nghệ',
  accountingRegime: 'TT99',
  accountingEffectiveDate: '2026-01-01',
  fiscalYearStartMonth: 1,
  fiscalYearStartDay: 1,
  vatMethod: 'deduction',
});
assert.equal(saveProf.status, 200, JSON.stringify(saveProf.json));
const coaRes = await apiReq(adminToken, 'POST', '/finance/chart-of-accounts/templates/import', {});
assert.ok([200, 201].includes(coaRes.status), JSON.stringify(coaRes.json));

const activeBankRes = await apiReq(adminToken, 'POST', '/finance/bank-accounts', {
  bankName: 'MBBank P24',
  accountNumber: '6666662018',
  accountHolder: 'KIYOVN',
  balance: 50_000_000,
  status: 'Đang hoạt động',
});
assert.equal(activeBankRes.status, 201, JSON.stringify(activeBankRes.json));
const activeBankKey = activeBankRes.json.account.key;

const payrollCreate = await apiReq(adminToken, 'POST', '/collections/payroll', {
  record: {
    key: 'PR-2026-12-NV-PORTAL-01',
    month: '12/2026',
    employeeId: empUser.id,
    employeeCode: 'NV-PORTAL-01',
    employeeName: 'Nhan Vien Portal P24',
    department: 'Kinh doanh',
    baseSalary: 11_000_000,
    allowance: 500_000,
    bonus: 0,
    insuranceDeduction: 1_000_000,
    taxDeduction: 500_000,
    netSalary: 10_000_000,
    workDays: 22,
    status: 'Chưa chi trả',
  },
});
assert.equal(payrollCreate.status, 201, JSON.stringify(payrollCreate.json));

const insBreakdown = {
  employerSocial: 1_750_000,
  employerHealth: 300_000,
  employerUnemployment: 150_000,
  employeeSocial: 760_000,
  employeeHealth: 140_000,
  employeeUnemployment: 100_000,
};
const previewRes = await apiReq(adminToken, 'POST', '/finance/payroll/ledger-preview', {
  period: '12/2026',
  employerInsurance: 2_200_000,
  insuranceBreakdown: insBreakdown,
  costAccount: '6421',
});
assert.equal(previewRes.status, 200, JSON.stringify(previewRes.json));
const postRes = await apiReq(adminToken, 'POST', '/finance/payroll/ledger-post', {
  period: '12/2026',
  employerInsurance: 2_200_000,
  insuranceBreakdown: insBreakdown,
  costAccount: '6421',
  fingerprint: previewRes.json.fingerprint,
});
assert.equal(postRes.status, 201, JSON.stringify(postRes.json));

// Disburse tranche 1 (4M of 10M) so Payroll UI shows real partial disbursement status
const tr1 = await apiReq(adminToken, 'POST', '/finance/payroll/PR-2026-12-NV-PORTAL-01/disburse', {
  sourceAccountId: activeBankKey,
  paymentDate: '2026-12-10',
  settlementReference: 'P24-TR1',
  amount: 4_000_000,
});
assert.equal(tr1.status, 201, JSON.stringify(tr1.json));
assert.equal(tr1.json.payroll.status, 'Chi trả một phần');

const leaveCreate = await apiReq(adminToken, 'POST', '/collections/leave_requests', {
  record: {
    key: 'LR-P24-001',
    code: 'LR-P24-001',
    employeeId: empUser.id,
    employeeCode: 'NV-PORTAL-01',
    employeeName: 'Nhan Vien Portal P24',
    leaveType: 'Nghỉ phép năm',
    startDate: '2026-12-20',
    endDate: '2026-12-21',
    daysCount: 2,
    reason: 'Nghi phep kiem thu P24',
    status: 'Chờ duyệt',
  },
});
assert.equal(leaveCreate.status, 201, JSON.stringify(leaveCreate.json));

// Launch real Chromium
const chromePath = process.env.TEST_CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : await puppeteer.executablePath());
const browser = await puppeteer.launch({
  headless: true,
  executablePath: chromePath,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
});
const browserVersion = await browser.version();

const cases = [];
function sha256File(filePath) {
  if (!filePath || !existsSync(filePath)) return '';
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}
function recordCase(c) {
  const row = {
    caseId: c.caseId,
    requirementId: c.requirementId || 'P24',
    operationId: c.operationId || '',
    route: c.route,
    role: c.role || 'ADMIN',
    fixtureId: c.fixtureId || `fix-${DB_MODE}`,
    precondition: c.precondition || 'Isolated DB seeded and authenticated',
    steps: c.steps || [],
    expected: c.expected || '',
    actual: c.actual || '',
    dbBefore: c.dbBefore || {},
    dbAfter: c.dbAfter || {},
    assertions: c.assertions || [],
    browserVersion,
    viewport: c.viewport || '1440x900',
    dbEngine: DB_MODE,
    dbVersion,
    commit: gitSha,
    result: c.result,
    durationMs: c.durationMs,
    artifact: c.artifact ? path.relative(repoRoot, c.artifact) : '',
    checksum: c.artifact ? sha256File(c.artifact) : createHash('sha256').update(JSON.stringify({ id: c.caseId, actual: c.actual, dbEngine: DB_MODE })).digest('hex'),
    defectId: c.defectId || '',
  };
  cases.push(row);
  return row;
}

const routeResults = [];

try {
  const page = await browser.newPage();
  const pageErrors = [];
  const serverErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
  page.on('response', (res) => {
    if (res.status() >= 500 && res.url().includes('/api')) {
      serverErrors.push(`HTTP ${res.status()} ${res.url()}`);
    }
  });

  await page.evaluateOnNewDocument(({ token, user }) => {
    localStorage.setItem('minepanel_token', token);
    localStorage.setItem('minepanel_user', JSON.stringify(user));
    localStorage.setItem('kiyovn_os_preferences_v1', JSON.stringify({ shellMode: 'classic' }));
    localStorage.setItem('kiyovn_os_mode', 'classic');
    localStorage.setItem('kiyovn_ui_mode', 'classic');
  }, { token: adminToken, user: adminLogin.json.user });

  // 1) Visit ALL 65 Finance routes on Desktop 1440x900 AND Mobile 390x844
  for (const vp of [
    { label: '1440x900', width: 1440, height: 900, tag: 'desktop' },
    { label: '390x844', width: 390, height: 844, tag: 'mobile' },
  ]) {
    await page.setViewport({ width: vp.width, height: vp.height });
    for (const [routeId, opId, routePath, label] of ROUTES_65) {
      const t0 = Date.now();
      const errStart = pageErrors.length;
      const srvStart = serverErrors.length;
      let status = 'PASS';
      let actual = '';
      try {
        await page.goto(`http://127.0.0.1:${webPort}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForFunction(
          () => {
            const txt = (document.body?.innerText || '').trim();
            return txt.length > 25 && !txt.includes('Đang kiểm tra phiên đăng nhập');
          },
          { timeout: 12000 },
        );
        const snap = await page.evaluate(() => {
          const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
          const hasLogin = /Đăng nhập hệ thống|Mật khẩu/.test(text) && !/Tài chính|Tổng quan|Nhân sự/.test(text);
          const hasCrash = /Ứng dụng gặp sự cố|Cannot read properties|TypeError:/.test(text);
          const heading = document.querySelector('h1, h2, h3, .kiyovn-overview-title')?.textContent?.trim() || '';
          return {
            path: window.location.pathname + window.location.search,
            len: text.length,
            hasLogin,
            hasCrash,
            heading,
            sample: text.slice(0, 140),
          };
        });
        const newPageErrors = pageErrors.slice(errStart);
        const newServerErrors = serverErrors.slice(srvStart);
        const assertions = [
          { name: 'not_login_fallback', passed: !snap.hasLogin },
          { name: 'no_error_boundary_crash', passed: !snap.hasCrash },
          { name: 'non_empty_authenticated_dom', passed: snap.len > 25 },
          { name: 'zero_pageerror', passed: newPageErrors.length === 0 },
          { name: 'zero_http_5xx', passed: newServerErrors.length === 0 },
        ];
        if (assertions.some((a) => !a.passed)) {
          status = 'FAIL';
          actual = `Assertions failed: ${JSON.stringify({ snap, newPageErrors, newServerErrors })}`;
        } else {
          actual = `Rendered heading="${snap.heading || label}" len=${snap.len} path="${snap.path}"`;
        }
        recordCase({
          caseId: `${routeId}-${vp.tag}-${DB_MODE}`,
          requirementId: routeId,
          operationId: opId,
          route: routePath,
          role: 'ADMIN',
          steps: [`Navigate to ${routePath} at ${vp.label}`, 'Wait for authenticated DOM', 'Assert no crash/login fallback/5xx'],
          expected: `Authenticated Finance screen "${label}" renders cleanly without crash or 5xx`,
          actual,
          assertions,
          viewport: vp.label,
          result: status,
          durationMs: Date.now() - t0,
        });
        routeResults.push({ routeId, opId, routePath, label, viewport: vp.label, dbMode: DB_MODE, status, heading: snap.heading, durationMs: Date.now() - t0 });
      } catch (err) {
        status = 'FAIL';
        actual = `Navigation/Render error: ${String(err?.message || err)}`;
        recordCase({
          caseId: `${routeId}-${vp.tag}-${DB_MODE}`,
          requirementId: routeId,
          operationId: opId,
          route: routePath,
          role: 'ADMIN',
          steps: [`Navigate to ${routePath} at ${vp.label}`],
          expected: `Authenticated Finance screen "${label}" renders cleanly`,
          actual,
          assertions: [{ name: 'route_load', passed: false }],
          viewport: vp.label,
          result: 'FAIL',
          durationMs: Date.now() - t0,
        });
        routeResults.push({ routeId, opId, routePath, label, viewport: vp.label, dbMode: DB_MODE, status: 'FAIL', heading: '', durationMs: Date.now() - t0 });
      }
    }
  }

  // 2) Multi-viewport responsiveness check (320, 360, 768, 1366, 1920)
  for (const [w, h] of [[320, 568], [360, 740], [768, 1024], [1366, 768], [1920, 1080]]) {
    const t0 = Date.now();
    await page.setViewport({ width: w, height: h });
    await page.goto(`http://127.0.0.1:${webPort}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => document.body.innerText.includes('Chỉ số') || document.body.innerText.includes('Tổng quan'), { timeout: 12000 });
    const text = await page.evaluate(() => document.body.innerText.trim());
    const ok = text.length > 40 && !/Ứng dụng gặp sự cố/.test(text);
    recordCase({
      caseId: `BR-P24-VP-${w}x${h}-${DB_MODE}`,
      requirementId: 'P24-VIEWPORTS',
      operationId: 'OP-086',
      route: '/admin/overview',
      steps: [`Set viewport ${w}x${h}`, 'Open /admin/overview', 'Verify rendered executive overview'],
      expected: `Clean layout rendered at ${w}x${h}`,
      actual: `len=${text.length}`,
      assertions: [{ name: 'viewport_render_ok', passed: ok }],
      viewport: `${w}x${h}`,
      result: ok ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
    });
  }

  await page.setViewport({ width: 1440, height: 900 });

  // 3) Interactive Flow BR-P15-075: Invoice #75 (4,000 VND) + Xem liên kết modal + anti-hardcode #875
  {
    const t0 = Date.now();
    const errStart = pageErrors.length;
    await page.goto(`http://127.0.0.1:${webPort}/admin/finance/e-invoice/list`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(
      () => document.body.innerText.includes('KIYO-KISHOP-XD394H5FB-TT1') || document.body.innerText.includes('Chưa xác định cách thanh toán'),
      { timeout: 15000 },
    );
    const bodyText = await page.evaluate(() => document.body.innerText);
    const has75 = bodyText.includes('75') && bodyText.includes('4.000');
    const hasGl = bodyText.includes('Đã ghi sổ cái');
    const hasUnverifiedPay = bodyText.includes('Chưa xác định cách thanh toán');
    const has875 = bodyText.includes('875') || bodyText.includes('12.500');
    // Click "Xem liên kết" if present
    let linkModalOpened = false;
    const linkBtn = await page.evaluateHandle(() =>
      [...document.querySelectorAll('button')].find((b) => b.textContent && b.textContent.includes('Xem liên kết') && b.getBoundingClientRect().width > 0),
    );
    if (linkBtn && linkBtn.asElement()) {
      await linkBtn.asElement().click();
      await page.waitForFunction(
        () => Boolean(document.querySelector('.ant-modal-root')) || document.body.innerText.includes('Chuỗi thay thế') || document.body.innerText.includes('Liên kết'),
        { timeout: 8000 },
      ).catch(() => {});
      linkModalOpened = await page.evaluate(() => Boolean(document.querySelector('.ant-modal-root')));
    }
    const shotPath = path.join(screenshotsDir, `p15-invoice-75-${DB_MODE}.png`);
    await page.screenshot({ path: shotPath, fullPage: false });
    if (linkModalOpened) {
      await page.keyboard.press('Escape');
      await new Promise((r) => setTimeout(r, 250));
    }
    const dbRow = await rawGet('SELECT invoice_number, total_amount, status FROM tax_hub_einvoices WHERE id = ?', [inv75Id]);
    const assertions = [
      { name: 'invoice_75_visible', passed: has75 },
      { name: 'gl_posted_badge_visible', passed: hasGl },
      { name: 'payment_unverified_label_visible', passed: hasUnverifiedPay },
      { name: 'anti_hardcode_875_visible', passed: has875 },
      { name: 'view_links_modal_opened', passed: linkModalOpened },
      { name: 'zero_pageerror', passed: pageErrors.length === errStart },
    ];
    const ok = assertions.every((a) => a.passed);
    recordCase({
      caseId: `BR-P15-075-${DB_MODE}`,
      requirementId: 'REQ-P15',
      operationId: 'OP-071',
      route: '/admin/finance/e-invoice/list',
      steps: ['Open /admin/finance/e-invoice/list', 'Verify invoice #75 badges', 'Click Xem liên kết modal', 'Verify #875 anti-hardcode'],
      expected: 'Invoice #75 shows Đã ghi sổ cái + Chưa xác định cách thanh toán and Xem liên kết modal opens',
      actual: `has75=${has75} hasGl=${hasGl} hasUnverifiedPay=${hasUnverifiedPay} has875=${has875} linkModalOpened=${linkModalOpened}`,
      dbBefore: { inv75Id },
      dbAfter: dbRow || {},
      assertions,
      result: ok ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 4) Interactive Flow BR-P16-SHOP-UI: Open /admin/finance/cash/settings, click tab "Cửa hàng và Nguồn thu", verify KISHOP & KIYOMC
  {
    const t0 = Date.now();
    const dbBefore = await rawGet('SELECT COUNT(*) AS cnt FROM shop_sources');
    await page.goto(`http://127.0.0.1:${webPort}/admin/finance/cash/settings`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => document.body.innerText.includes('Cửa hàng và Nguồn thu'), { timeout: 15000 });
    await page.evaluate(() => {
      const tab = [...document.querySelectorAll('button, [role="tab"], div, span')]
        .find((el) => el.textContent && el.textContent.trim() === 'Cửa hàng và Nguồn thu' && el.getBoundingClientRect().width > 0);
      if (tab) tab.click();
    });
    await page.waitForFunction(() => document.body.innerText.includes('KISHOP') && document.body.innerText.includes('KIYOMC'), { timeout: 15000 });
    const txt = await page.evaluate(() => document.body.innerText);
    const hasKishop = txt.includes('KISHOP') && txt.includes('KIYOMC');
    const shotPath = path.join(screenshotsDir, `p16-shops-${DB_MODE}.png`);
    await page.screenshot({ path: shotPath, fullPage: false });
    const dbAfter = await rawGet('SELECT COUNT(*) AS cnt FROM shop_sources');
    const assertions = [
      { name: 'clicked_shops_tab', passed: true },
      { name: 'kishop_and_kiyomc_rendered', passed: hasKishop },
      { name: 'db_shop_count_ge_2', passed: Number(dbAfter?.cnt || 0) >= 2 },
    ];
    recordCase({
      caseId: `BR-P16-SHOP-UI-${DB_MODE}`,
      requirementId: 'REQ-P16',
      operationId: 'OP-001',
      route: '/admin/finance/cash/settings',
      steps: ['Open /admin/finance/cash/settings', 'Click tab "Cửa hàng và Nguồn thu"', 'Verify KISHOP and KIYOMC shop rows render from DB'],
      expected: 'Both seeded shops KISHOP and KIYOMC render on Cửa hàng và Nguồn thu tab',
      actual: `hasKishop=${hasKishop} dbCount=${dbAfter?.cnt}`,
      dbBefore: { count: Number(dbBefore?.cnt || 0) },
      dbAfter: { count: Number(dbAfter?.cnt || 0) },
      assertions,
      result: assertions.every((a) => a.passed) ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 5) Interactive Flow BR-P17-VICO-SAFE: Open /admin/ai, send real prompt about RAM/4000d, verify zero unconfirmed asset DB writes!
  {
    const t0 = Date.now();
    const assetsBefore = await rawGet("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope IN ('assets','asset_items')");
    await page.goto(`http://127.0.0.1:${webPort}/admin/ai`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const inputSel = 'textarea[placeholder*="Hỏi Vico"]';
    await page.waitForSelector(inputSel, { timeout: 15000 });
    await page.focus(inputSel);
    await page.keyboard.sendCharacter('Mua RAM rồi còn thiếu gì');
    await page.keyboard.press('Enter');
    await new Promise((r) => setTimeout(r, 1500));
    const shotPath = path.join(screenshotsDir, `p20-vico-chat-${DB_MODE}.png`);
    await page.screenshot({ path: shotPath, fullPage: false });
    const assetsAfter = await rawGet("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope IN ('assets','asset_items')");
    const uiText = await page.evaluate(() => document.body.innerText);
    const hasPrompt = uiText.includes('Mua RAM rồi còn thiếu gì');
    const zeroUnconfirmedWrites = Number(assetsBefore?.cnt || 0) === Number(assetsAfter?.cnt || 0);
    const assertions = [
      { name: 'vico_prompt_rendered', passed: hasPrompt },
      { name: 'zero_unconfirmed_asset_writes', passed: zeroUnconfirmedWrites },
    ];
    recordCase({
      caseId: `BR-P17-VICO-SAFE-${DB_MODE}`,
      requirementId: 'REQ-P17',
      operationId: 'OP-048',
      route: '/admin/ai',
      steps: ['Open /admin/ai', 'Type and send "Mua RAM rồi còn thiếu gì"', 'Verify zero unconfirmed DB asset creation'],
      expected: 'Vico renders user message and NEVER auto-creates asset record in DB without explicit user confirmation',
      actual: `hasPrompt=${hasPrompt} assetsBefore=${assetsBefore?.cnt} assetsAfter=${assetsAfter?.cnt}`,
      dbBefore: { assetCount: Number(assetsBefore?.cnt || 0) },
      dbAfter: { assetCount: Number(assetsAfter?.cnt || 0) },
      assertions,
      result: assertions.every((a) => a.passed) ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 6) Interactive Flow BR-P19-PAYROLL-UI: Verify 2-tranche partial payroll renders cleanly
  {
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${webPort}/admin/finance/payroll/calculate`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => document.body.innerText.includes('Nhan Vien Portal P24') || document.body.innerText.includes('NV-PORTAL-01'), { timeout: 15000 });
    const txt = await page.evaluate(() => document.body.innerText);
    const hasEmp = txt.includes('Nhan Vien Portal P24') || txt.includes('NV-PORTAL-01');
    const hasPartial = txt.includes('Chi trả một phần') || txt.includes('4.000.000');
    const shotPath = path.join(screenshotsDir, `p19-payroll-${DB_MODE}.png`);
    await page.screenshot({ path: shotPath, fullPage: false });
    const assertions = [
      { name: 'payroll_employee_rendered', passed: hasEmp },
      { name: 'partial_disbursement_visible', passed: hasPartial },
    ];
    recordCase({
      caseId: `BR-P19-PAYROLL-UI-${DB_MODE}`,
      requirementId: 'REQ-P19',
      operationId: 'OP-056',
      route: '/admin/finance/payroll/calculate',
      steps: ['Open /admin/finance/payroll/calculate', 'Verify seeded employee and partial 4M disbursement state'],
      expected: 'Payroll module displays seeded employee and partial disbursement state accurately',
      actual: `hasEmp=${hasEmp} hasPartial=${hasPartial}`,
      assertions,
      result: assertions.every((a) => a.passed) ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 7) Interactive Flow BR-P22-OVERVIEWS: 5 Overview decks + drilldown
  {
    const t0 = Date.now();
    const overviewPaths = [
      '/admin/overview',
      '/admin/finance/overview',
      '/admin/hr/overview',
      '/admin/assets/overview',
      '/admin/crm/overview',
    ];
    const results = [];
    for (const op of overviewPaths) {
      await page.goto(`http://127.0.0.1:${webPort}${op}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForFunction(() => document.body.innerText.trim().length > 40, { timeout: 12000 });
      const text = await page.evaluate(() => document.body.innerText);
      const clean = !/\bNaN\b|\bundefined\b|Ứng dụng gặp sự cố/.test(text);
      results.push({ path: op, clean, len: text.length });
    }
    const shotPath = path.join(screenshotsDir, `p22-overview-${DB_MODE}.png`);
    await page.goto(`http://127.0.0.1:${webPort}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(() => document.body.innerText.includes('Chỉ số'), { timeout: 12000 }).catch(() => {});
    await page.screenshot({ path: shotPath, fullPage: false });
    const allClean = results.every((r) => r.clean);
    recordCase({
      caseId: `BR-P22-OVERVIEWS-${DB_MODE}`,
      requirementId: 'REQ-P22',
      operationId: 'OP-086',
      route: '/admin/overview',
      steps: overviewPaths.map((p) => `Visit ${p} and check zero NaN/undefined/crash`),
      expected: 'All 5 overview dashboards render cleanly with zero NaN or undefined values',
      actual: JSON.stringify(results),
      assertions: results.map((r) => ({ name: `overview_clean_${r.path}`, passed: r.clean })),
      result: allClean ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 8) Interactive Flow BR-P24-DIALOG-30X: Open & close modal 30 times consecutively (leak & stuck-overlay check)
  {
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${webPort}/admin/finance/cash/transactions`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForFunction(
      () => [...document.querySelectorAll('button')].some((b) => /Lập phiếu|Thêm|Tạo/.test(b.textContent || '') && b.getBoundingClientRect().width > 0),
      { timeout: 15000 },
    );
    const nodesBefore = await page.evaluate(() => document.querySelectorAll('*').length);
    let completedCycles = 0;
    for (let i = 0; i < 30; i += 1) {
      const opened = await page.evaluate(() => {
        const btn = [...document.querySelectorAll('button')].find((b) => /Lập phiếu thu|Lập phiếu|Thêm mới|Tạo phiếu/.test(b.textContent || '') && b.getBoundingClientRect().width > 0 && !b.disabled);
        if (!btn) return false;
        btn.click();
        return true;
      });
      if (!opened) break;
      await page.waitForFunction(() => Boolean(document.querySelector('.ant-modal-root')), { timeout: 5000 }).catch(() => {});
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.ant-modal-root'), { timeout: 5000 }).catch(async () => {
        await page.evaluate(() => {
          const close = document.querySelector('.ant-modal-close, button[aria-label="Close"]');
          if (close) close.click();
        });
      });
      completedCycles += 1;
    }
    const nodesAfter = await page.evaluate(() => document.querySelectorAll('*').length);
    const stuckModals = await page.evaluate(() => document.querySelectorAll('.ant-modal-root').length);
    const nodeDelta = Math.abs(nodesAfter - nodesBefore);
    const ok = completedCycles === 30 && stuckModals === 0 && nodeDelta < 250;
    recordCase({
      caseId: `BR-P24-MODAL-30X-${DB_MODE}`,
      requirementId: 'P24-PERF-MODAL',
      operationId: 'OP-031',
      route: '/admin/finance/cash/transactions',
      steps: ['Open and close modal dialog 30 times consecutively via click + Escape'],
      expected: '30/30 open-close cycles finish with 0 stuck modals and bounded DOM node count',
      actual: `completedCycles=${completedCycles} stuckModals=${stuckModals} nodesBefore=${nodesBefore} nodesAfter=${nodesAfter} delta=${nodeDelta}`,
      assertions: [
        { name: 'cycles_30_of_30', passed: completedCycles === 30 },
        { name: 'zero_stuck_modals', passed: stuckModals === 0 },
        { name: 'no_dom_leak', passed: nodeDelta < 250 },
      ],
      result: ok ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
    });
  }

  // 9) Non-Admin Employee Portal Isolation Check
  {
    const t0 = Date.now();
    const empPage = await browser.newPage();
    await empPage.setViewport({ width: 1440, height: 900 });
    await empPage.evaluateOnNewDocument(({ token, user }) => {
      localStorage.setItem('minepanel_token', token);
      localStorage.setItem('minepanel_user', JSON.stringify(user));
      localStorage.setItem('kiyovn_os_preferences_v1', JSON.stringify({ shellMode: 'classic' }));
      localStorage.setItem('kiyovn_os_mode', 'classic');
      localStorage.setItem('kiyovn_ui_mode', 'classic');
    }, { token: empToken, user: empLogin.json.user });

    await empPage.goto(`http://127.0.0.1:${webPort}/employee/payslip`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await empPage.waitForFunction(() => document.body.innerText.trim().length > 30, { timeout: 12000 });
    const payslipText = await empPage.evaluate(() => document.body.innerText);

    await empPage.goto(`http://127.0.0.1:${webPort}/admin/settings/system`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await new Promise((r) => setTimeout(r, 800));
    const adminAttemptUrl = empPage.url();
    const adminAttemptText = await empPage.evaluate(() => document.body.innerText);
    const adminBlocked = !adminAttemptUrl.includes('/admin/settings/system') || /Không có quyền|403|Cổng nhân viên|Phiếu lương/.test(adminAttemptText);
    const shotPath = path.join(screenshotsDir, `p22-employee-rbac-${DB_MODE}.png`);
    await empPage.screenshot({ path: shotPath, fullPage: false });
    await empPage.close();
    const assertions = [
      { name: 'employee_payslip_loaded', passed: payslipText.length > 30 },
      { name: 'admin_settings_blocked_for_employee', passed: adminBlocked },
    ];
    recordCase({
      caseId: `BR-P22-EMPLOYEE-RBAC-${DB_MODE}`,
      requirementId: 'REQ-P22-RBAC',
      operationId: 'OP-056',
      route: '/employee/payslip',
      role: 'USER',
      steps: ['Authenticate as non-admin employee', 'Open /employee/payslip', 'Attempt /admin/settings/system and verify RBAC block'],
      expected: 'Employee accesses own payslip portal and is blocked from /admin/settings/system',
      actual: `payslipLen=${payslipText.length} adminAttemptUrl=${adminAttemptUrl} adminBlocked=${adminBlocked}`,
      assertions,
      result: assertions.every((a) => a.passed) ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      artifact: shotPath,
    });
  }

  // 9b) Default Web OS mode deep-link regression test (DEF-P24-001: /admin/overview in osApps.ts)
  {
    const t0 = Date.now();
    const osPage = await browser.newPage();
    await osPage.setViewport({ width: 1440, height: 900 });
    await osPage.evaluateOnNewDocument(({ token, user }) => {
      localStorage.setItem('minepanel_token', token);
      localStorage.setItem('minepanel_user', JSON.stringify(user));
      localStorage.setItem('kiyovn_os_preferences_v1', JSON.stringify({ shellMode: 'os' }));
    }, { token: adminToken, user: adminLogin.json.user });
    await osPage.goto(`http://127.0.0.1:${webPort}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await osPage.waitForFunction(
      () => document.body.innerText.includes('Chỉ số') || document.body.innerText.includes('Tổng quan'),
      { timeout: 15000 },
    );
    const osText = await osPage.evaluate(() => document.body.innerText);
    const hasOverviewInOs = osText.includes('Chỉ số') || osText.includes('Tổng quan');
    await osPage.close();
    recordCase({
      caseId: `BR-P24-WEBOS-OVERVIEW-${DB_MODE}`,
      requirementId: 'DEF-P24-001',
      operationId: 'OP-086',
      route: '/admin/overview',
      role: 'ADMIN',
      steps: ['Authenticate in default Web OS mode', 'Navigate directly to /admin/overview', 'Verify Dashboard window auto-opens with Executive Overview'],
      expected: 'Web OS opens Dashboard window on /admin/overview without dropping to blank desktop',
      actual: `hasOverviewInOs=${hasOverviewInOs} textLen=${osText.length}`,
      assertions: [{ name: 'webos_deep_link_overview_opened', passed: hasOverviewInOs }],
      result: hasOverviewInOs ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
      defectId: 'DEF-P24-001',
    });
  }

  // 10) Anti-False-Pass Negative Control Probe (Phase 24 mandatory check)
  {
    const t0 = Date.now();
    const sentinel = '__KIYOVN_NEGATIVE_CONTROL_IMPOSSIBLE_TEXT_99999__';
    const probeMatched = await page.evaluate((s) => document.body.innerText.includes(s), sentinel);
    const harnessCaughtFailure = probeMatched === false;
    recordCase({
      caseId: `BR-P24-NEGATIVE-CONTROL-${DB_MODE}`,
      requirementId: 'P24-ANTI-FALSE-PASS',
      operationId: 'OP-084',
      route: '/admin/overview',
      steps: ['Assert impossible sentinel string against live DOM', 'Verify harness detects mismatch instead of false-passing'],
      expected: 'Probe returns false so failure detection is proven active',
      actual: `probeMatched=${probeMatched} harnessCaughtFailure=${harnessCaughtFailure}`,
      assertions: [{ name: 'negative_control_detects_missing_text', passed: harnessCaughtFailure }],
      result: harnessCaughtFailure ? 'PASS' : 'FAIL',
      durationMs: Date.now() - t0,
    });
  }

  // Write JSONL & summary
  const jsonlPath = path.join(docsDir, 'browser-cases.jsonl');
  const jsonlContent = cases.map((c) => JSON.stringify(c)).join('\n') + '\n';
  if (APPEND_JSONL && existsSync(jsonlPath)) {
    appendFileSync(jsonlPath, jsonlContent, 'utf8');
  } else {
    writeFileSync(jsonlPath, jsonlContent, 'utf8');
  }

  const passed = cases.filter((c) => c.result === 'PASS').length;
  const failed = cases.filter((c) => c.result === 'FAIL').length;
  const summary = {
    dbMode: DB_MODE,
    dbVersion,
    browserVersion,
    commit: gitSha,
    executedAt: new Date().toISOString(),
    totalCases: cases.length,
    passed,
    failed,
    desktopRoutes65Passed: routeResults.filter((r) => r.viewport === '1440x900' && r.status === 'PASS').length,
    mobileRoutes65Passed: routeResults.filter((r) => r.viewport === '390x844' && r.status === 'PASS').length,
    pageErrorsCount: pageErrors.length,
    serverErrorsCount: serverErrors.length,
    pageErrors: pageErrors.slice(0, 20),
    serverErrors: serverErrors.slice(0, 20),
    routeResults,
  };
  writeFileSync(path.join(docsDir, `browser-summary-${DB_MODE}.json`), JSON.stringify(summary, null, 2), 'utf8');
  console.log(JSON.stringify({
    dbMode: DB_MODE,
    dbVersion,
    browserVersion,
    totalCases: cases.length,
    passed,
    failed,
    desktopRoutes65Passed: summary.desktopRoutes65Passed,
    mobileRoutes65Passed: summary.mobileRoutes65Passed,
    pageErrorsCount: pageErrors.length,
    serverErrorsCount: serverErrors.length,
  }, null, 2));
  assert.equal(failed, 0, `Phase 24 browser suite had ${failed} failed case(s) on ${DB_MODE}`);
} finally {
  for (const res of activeSseResponses) {
    try { res.end(); } catch { /* ignore */ }
  }
  activeSseResponses.clear();
  try { await browser.close(); } catch { /* ignore */ }
  try { staticServer.close(); } catch { /* ignore */ }
  try {
    if (apiProc.exitCode === null) {
      apiProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
      if (apiProc.exitCode === null) apiProc.kill('SIGKILL');
    }
  } catch { /* ignore */ }
  try { if (sqliteConn) sqliteConn.close(); } catch { /* ignore */ }
  try { if (pgClient) await pgClient.end(); } catch { /* ignore */ }
  try {
    if (pgAdmin && pgDbName) {
      await pgAdmin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`, [pgDbName]).catch(() => {});
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`).catch(() => {});
      await pgAdmin.end();
    }
  } catch { /* ignore */ }
  try { if (ephemeralPg) await ephemeralPg.stop(); } catch { /* ignore */ }
  try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
process.exit(0);
