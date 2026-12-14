/**
 * KIYOVN ERP - 23-Year Demo Enterprise Seeder (2003 - 2026)
 *
 * Company: Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO
 * Tax Code: 0101389452 | Established: 2003-05-15 (23 năm hoạt động) | Charter Capital: 120,000,000,000 VND
 *
 * Seeds EVERY module, SQL table, and collection scope so there are ZERO empty screens across the entire ERP,
 * while maintaining 100% balanced double-entry GL and 0 /admin/integrity errors.
 *
 * Usage:
 *   node scripts/demo-erp/seedDemoCompany23Years.mjs --sqlite=/path/to/demo_template_23y.sqlite --files=/path/to/files
 *   node scripts/demo-erp/seedDemoCompany23Years.mjs --postgres=postgresql://user:pass@127.0.0.1:5432/demo_erp_23y --files=/path/to/files
 */

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const apiDir = path.join(repoRoot, 'legacy', 'api');

const args = process.argv.slice(2);
const getArg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

const SQLITE_PATH = getArg('sqlite', '');
const PG_URL = getArg('postgres', '');
const FILES_DIR = getArg('files', '/tmp/kiyovn-demo-23y-files');
const ADMIN_EMAIL = getArg('admin-email', 'demo@kiyo.vn');
const ADMIN_PASSWORD = getArg('admin-password', 'Demo@2026!');
const USER_EMAIL = getArg('user-email', 'nhanvien@kiyo.vn');
const USER_PASSWORD = getArg('user-password', 'Demo@2026!');

if (!SQLITE_PATH && !PG_URL) {
  console.error('Provide either --sqlite=/path/to/db.sqlite or --postgres=postgresql://...');
  process.exit(1);
}

const USE_PG = Boolean(PG_URL);

async function getFreePort() {
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

async function apiReq(apiBase, resource, { method = 'GET', token, body, okStatuses = [200, 201] } = {}) {
  const headers = { Connection: 'close' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${apiBase}${resource}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!okStatuses.includes(res.status)) {
    throw new Error(`${method} ${resource} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return { status: res.status, data };
}

async function main() {
  if (!USE_PG) {
    mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
    for (const ext of ['', '-wal', '-shm']) {
      if (existsSync(`${SQLITE_PATH}${ext}`)) rmSync(`${SQLITE_PATH}${ext}`, { force: true });
    }
  }
  mkdirSync(FILES_DIR, { recursive: true });

  const port = await getFreePort();
  const apiBase = `http://127.0.0.1:${port}/api/v1`;
  const env = {
    ...process.env,
    USE_SQLITE: USE_PG ? 'false' : 'true',
    DATABASE_URL: USE_PG ? PG_URL : '',
    PGHOST: USE_PG ? '' : '',
    PORT: String(port),
    HOST: '127.0.0.1',
    KIYOVN_DATA_DIR: path.dirname(SQLITE_PATH || FILES_DIR),
    KIYOVN_DB_PATH: SQLITE_PATH || '',
    KIYOVN_FILES_DIR: FILES_DIR,
    KIYOVN_MASTER_KEY: process.env.KIYOVN_MASTER_KEY || '5f8e2c9a1b4d7e0f3a6c9b2e5d8f1a4c7b0e3d6a9c2f5b8e1d4a7c0f3b6e9a2d',
    SEED_ADMIN_EMAIL: ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: ADMIN_PASSWORD,
    SEED_ADMIN_NAME: 'Nguyễn Hoàng Minh (TGĐ Demo)',
    SEED_ADMIN_EMPLOYEE_CODE: 'DV-0001',
    JWT_SECRET: 'kiyovn-demo-23y-ephemeral-jwt-secret-2026',
    CORS_ORIGIN: 'https://demo.kiyo.vn',
  };

  console.log(`[seed-23y] Initializing schema & seeding Admin (${USE_PG ? 'PostgreSQL' : 'SQLite'})...`);
  const seedAdmin = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], {
    cwd: apiDir,
    env,
    encoding: 'utf8',
    timeout: 60000,
  });
  if (seedAdmin.status !== 0) {
    throw new Error(`seed-admin failed: ${seedAdmin.stderr || seedAdmin.stdout}`);
  }

  let apiLog = '';
  const apiProc = spawn(process.execPath, ['index.mjs'], {
    cwd: apiDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  apiProc.stdout.on('data', (d) => { apiLog = (apiLog + d).slice(-12000); });
  apiProc.stderr.on('data', (d) => { apiLog = (apiLog + d).slice(-12000); });

  try {
    for (let i = 0; i < 200; i++) {
      try {
        const r = await fetch(`${apiBase}/health`);
        if (r.ok) break;
      } catch {}
      if (apiProc.exitCode !== null || i === 199) throw new Error(`API failed to start:\n${apiLog}`);
      await delay(100);
    }

    const { data: loginData } = await apiReq(apiBase, '/auth/login', {
      method: 'POST',
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    const token = loginData.token;
    const adminId = loginData.user.id;
    const adminName = loginData.user.name;

    // 1. Org Units (6 branches/units reflecting 23 years of growth 2003-2026) & Positions (14)
    console.log('[seed-23y] Seeding Org Units, Positions & 26 Employees (2003-2026)...');
    const orgUnits = [
      { code: 'TS-HN', name: 'Trụ sở chính Hà Nội', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Trụ sở', address: 'Tầng 18 Tòa nhà Đại Việt, 125 Trần Duy Hưng, Cầu Giấy, Hà Nội', status: 'Đang hoạt động' },
      { code: 'CN-HCM', name: 'Chi nhánh TP. Hồ Chí Minh', legalEntity: 'Chi nhánh Đại Việt KIYO Miền Nam', type: 'Chi nhánh', address: 'Số 88 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh', status: 'Đang hoạt động' },
      { code: 'CN-DN', name: 'Chi nhánh Đà Nẵng', legalEntity: 'Chi nhánh Đại Việt KIYO Miền Trung', type: 'Chi nhánh', address: 'Số 42 Bạch Đằng, Hải Châu, Đà Nẵng', status: 'Đang hoạt động' },
      { code: 'NM-BN', name: 'Nhà máy Thiết bị Bắc Ninh', legalEntity: 'Nhà máy Sản xuất Đại Việt KIYO', type: 'Nhà máy', address: 'KCN VSIP Bắc Ninh, Từ Sơn, Bắc Ninh', status: 'Đang hoạt động' },
      { code: 'PB-TCKT', name: 'Phòng Tài chính Kế toán', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Phòng ban', status: 'Đang hoạt động' },
      { code: 'PB-CNTT', name: 'Trung tâm Công nghệ và R&D', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Phòng ban', status: 'Đang hoạt động' },
      { code: 'PB-KD', name: 'Khối Kinh doanh Doanh nghiệp', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Phòng ban', status: 'Đang hoạt động' },
      { code: 'PB-HCNS', name: 'Phòng Hành chính Nhân sự', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Phòng ban', status: 'Đang hoạt động' },
      { code: 'PB-KHO', name: 'Trung tâm Kho vận và Chuỗi cung ứng', legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', type: 'Phòng ban', status: 'Đang hoạt động' },
    ];
    for (const u of orgUnits) {
      await apiReq(apiBase, '/collections/business_org_units', { method: 'POST', token, body: { record: { key: randomUUID(), ...u } } });
    }

    const positions = [
      { code: 'TGD', name: 'Tổng Giám đốc', department: 'Trụ sở chính Hà Nội', positionGroup: 'Ban Điều hành', title: 'Tổng Giám đốc' },
      { code: 'PTGD', name: 'Phó Tổng Giám đốc', department: 'Trụ sở chính Hà Nội', positionGroup: 'Ban Điều hành', title: 'Phó Tổng Giám đốc' },
      { code: 'KTT', name: 'Kế toán trưởng', department: 'Phòng Tài chính Kế toán', positionGroup: 'Quản lý', title: 'Kế toán trưởng' },
      { code: 'KTTH', name: 'Kế toán tổng hợp', department: 'Phòng Tài chính Kế toán', positionGroup: 'Chuyên viên', title: 'Kế toán tổng hợp' },
      { code: 'KTTHUE', name: 'Kế toán thuế', department: 'Phòng Tài chính Kế toán', positionGroup: 'Chuyên viên', title: 'Kế toán thuế' },
      { code: 'TQ', name: 'Thủ quỹ', department: 'Phòng Tài chính Kế toán', positionGroup: 'Nhân viên', title: 'Thủ quỹ' },
      { code: 'GDCN', name: 'Giám đốc Chi nhánh', department: 'Chi nhánh TP. Hồ Chí Minh', positionGroup: 'Quản lý', title: 'Giám đốc Chi nhánh' },
      { code: 'TPKD', name: 'Trưởng phòng Kinh doanh', department: 'Khối Kinh doanh Doanh nghiệp', positionGroup: 'Quản lý', title: 'Trưởng phòng' },
      { code: 'CVKD', name: 'Chuyên viên Kinh doanh B2B', department: 'Khối Kinh doanh Doanh nghiệp', positionGroup: 'Chuyên viên', title: 'Chuyên viên' },
      { code: 'TPRD', name: 'Giám đốc Công nghệ (CTO)', department: 'Trung tâm Công nghệ và R&D', positionGroup: 'Ban Điều hành', title: 'CTO' },
      { code: 'KSPM', name: 'Kỹ sư Phần mềm Senior', department: 'Trung tâm Công nghệ và R&D', positionGroup: 'Chuyên viên', title: 'Kỹ sư' },
      { code: 'TPHCNS', name: 'Trưởng phòng Hành chính Nhân sự', department: 'Phòng Hành chính Nhân sự', positionGroup: 'Quản lý', title: 'Trưởng phòng' },
      { code: 'QLKHO', name: 'Quản lý Kho vận', department: 'Trung tâm Kho vận và Chuỗi cung ứng', positionGroup: 'Quản lý', title: 'Quản lý Kho' },
      { code: 'QDNM', name: 'Quản đốc Nhà máy', department: 'Nhà máy Thiết bị Bắc Ninh', positionGroup: 'Quản lý', title: 'Quản đốc' },
    ];
    for (const pos of positions) {
      await apiReq(apiBase, '/collections/dropdown_positions', { method: 'POST', token, body: { record: { key: randomUUID(), ...pos, isActive: true } } });
    }

    // 2. Employees (25 realistic staff spanning 2003-2026 including demo employee account nhanvien@kiyo.vn)
    const employeeSpecs = [
      { code: 'DV-0002', name: 'Trần Thị Thu Hà', email: 'ha.tran@daivietkiyo.vn', dept: 'Phòng Tài chính Kế toán', pos: 'Kế toán trưởng', join: '2003-06-01', salary: 42_000_000, phone: '0903210002', status: 'Chính thức' },
      { code: 'DV-0003', name: 'Lê Quốc Hưng', email: 'hung.le@daivietkiyo.vn', dept: 'Trụ sở chính Hà Nội', pos: 'Phó Tổng Giám đốc', join: '2004-02-15', salary: 58_000_000, phone: '0903210003', status: 'Chính thức' },
      { code: 'DV-0004', name: 'Phạm Minh Tuấn', email: 'tuan.pham@daivietkiyo.vn', dept: 'Chi nhánh TP. Hồ Chí Minh', pos: 'Giám đốc Chi nhánh', join: '2006-08-10', salary: 48_000_000, phone: '0903210004', status: 'Chính thức' },
      { code: 'DV-0005', name: 'Nguyễn Thị Lan Anh', email: 'lananh.nguyen@daivietkiyo.vn', dept: 'Phòng Hành chính Nhân sự', pos: 'Trưởng phòng Hành chính Nhân sự', join: '2008-03-20', salary: 34_000_000, phone: '0903210005', status: 'Chính thức' },
      { code: 'DV-0006', name: 'Đỗ Thành Đạt', email: 'dat.do@daivietkiyo.vn', dept: 'Trung tâm Công nghệ và R&D', pos: 'Giám đốc Công nghệ (CTO)', join: '2010-09-01', salary: 55_000_000, phone: '0903210006', status: 'Chính thức' },
      { code: 'DV-0007', name: 'Vũ Quang Vinh', email: 'vinh.vu@daivietkiyo.vn', dept: 'Nhà máy Thiết bị Bắc Ninh', pos: 'Quản đốc Nhà máy', join: '2012-04-12', salary: 36_000_000, phone: '0903210007', status: 'Chính thức' },
      { code: 'DV-0008', name: 'Bùi Thị Thanh Tâm', email: 'tam.bui@daivietkiyo.vn', dept: 'Phòng Tài chính Kế toán', pos: 'Kế toán tổng hợp', join: '2014-07-01', salary: 24_000_000, phone: '0903210008', status: 'Chính thức' },
      { code: 'DV-0009', name: 'Hoàng Văn Khải', email: 'khai.hoang@daivietkiyo.vn', dept: 'Khối Kinh doanh Doanh nghiệp', pos: 'Trưởng phòng Kinh doanh', join: '2015-11-05', salary: 38_000_000, phone: '0903210009', status: 'Chính thức' },
      { code: 'DV-0010', name: 'Đặng Ngọc Mai', email: 'mai.dang@daivietkiyo.vn', dept: 'Phòng Tài chính Kế toán', pos: 'Kế toán thuế', join: '2016-05-18', salary: 23_000_000, phone: '0903210010', status: 'Chính thức' },
      { code: 'DV-0011', name: 'Ngô Minh Đức', email: 'duc.ngo@daivietkiyo.vn', dept: 'Trung tâm Kho vận và Chuỗi cung ứng', pos: 'Quản lý Kho vận', join: '2017-01-10', salary: 26_000_000, phone: '0903210011', status: 'Chính thức' },
      { code: 'DV-0012', name: 'Trịnh Bảo Ngọc', email: 'ngoc.trinh@daivietkiyo.vn', dept: 'Phòng Tài chính Kế toán', pos: 'Thủ quỹ', join: '2018-06-22', salary: 18_000_000, phone: '0903210012', status: 'Chính thức' },
      { code: 'DV-0013', name: 'Nguyễn Văn Sơn', email: USER_EMAIL, dept: 'Trung tâm Công nghệ và R&D', pos: 'Kỹ sư Phần mềm Senior', join: '2019-03-01', salary: 32_000_000, phone: '0903210013', status: 'Chính thức' },
      { code: 'DV-0014', name: 'Phan Hải Yến', email: 'yen.phan@daivietkiyo.vn', dept: 'Khối Kinh doanh Doanh nghiệp', pos: 'Chuyên viên Kinh doanh B2B', join: '2020-08-15', salary: 22_000_000, phone: '0903210014', status: 'Chính thức' },
      { code: 'DV-0015', name: 'Lý Gia Bảo', email: 'bao.ly@daivietkiyo.vn', dept: 'Chi nhánh Đà Nẵng', pos: 'Giám đốc Chi nhánh', join: '2021-01-04', salary: 40_000_000, phone: '0903210015', status: 'Chính thức' },
      { code: 'DV-0016', name: 'Tạ Hồng Nhung', email: 'nhung.ta@daivietkiyo.vn', dept: 'Khối Kinh doanh Doanh nghiệp', pos: 'Chuyên viên Kinh doanh B2B', join: '2022-04-01', salary: 20_000_000, phone: '0903210016', status: 'Chính thức' },
      { code: 'DV-0017', name: 'Dương Tấn Phát', email: 'phat.duong@daivietkiyo.vn', dept: 'Trung tâm Công nghệ và R&D', pos: 'Kỹ sư Phần mềm Senior', join: '2023-02-14', salary: 29_000_000, phone: '0903210017', status: 'Chính thức' },
      { code: 'DV-0018', name: 'Mai Phương Thảo', email: 'thao.mai@daivietkiyo.vn', dept: 'Phòng Hành chính Nhân sự', pos: 'Chuyên viên Kinh doanh B2B', join: '2024-06-03', salary: 17_500_000, phone: '0903210018', status: 'Chính thức' },
      { code: 'DV-0019', name: 'Võ Hoàng Nam', email: 'nam.vo@daivietkiyo.vn', dept: 'Trung tâm Kho vận và Chuỗi cung ứng', pos: 'Quản lý Kho vận', join: '2025-01-06', salary: 19_000_000, phone: '0903210019', status: 'Chính thức' },
      { code: 'DV-0020', name: 'Lương Khánh Linh', email: 'linh.luong@daivietkiyo.vn', dept: 'Trung tâm Công nghệ và R&D', pos: 'Kỹ sư Phần mềm Senior', join: '2026-02-15', salary: 25_000_000, phone: '0903210020', status: 'Thử việc' },
      { code: 'DV-0021', name: 'Nguyễn Văn Bình', email: 'binh.nguyen.hcm@daivietkiyo.vn', dept: 'Chi nhánh TP. Hồ Chí Minh', pos: 'Chuyên viên Kinh doanh B2B', join: '2023-09-01', salary: 21_000_000, phone: '0903210021', status: 'Chính thức' },
      { code: 'DV-0022', name: 'Nguyễn Văn Bình', email: 'binh.nguyen.hn@daivietkiyo.vn', dept: 'Trụ sở chính Hà Nội', pos: 'Kỹ sư Phần mềm Senior', join: '2024-03-11', salary: 27_000_000, phone: '0903210022', status: 'Chính thức' },
    ];
    const employees = [];
    for (const s of employeeSpecs) {
      const { data: uRes } = await apiReq(apiBase, '/users', {
        method: 'POST',
        token,
        body: {
          employeeCode: s.code,
          name: s.name,
          email: s.email,
          password: s.email === USER_EMAIL ? USER_PASSWORD : 'DemoStaff@2026!',
          role: 'USER',
          department: s.dept,
          position: s.pos,
          status: s.status,
          phone: s.phone,
          joinDate: s.join,
          salaryBase: s.salary,
        },
      });
      employees.push({ ...s, id: uRes.user.id });
      await apiReq(apiBase, `/employees/${uRes.user.id}`, {
        method: 'PATCH',
        token,
        body: {
          department: s.dept,
          position: s.pos,
          status: s.status,
          joinDate: s.join,
          salaryBase: s.salary,
          phone: s.phone,
        },
      });
    }
    await apiReq(apiBase, `/employees/${adminId}`, {
      method: 'PATCH',
      token,
      body: {
        department: 'Trụ sở chính Hà Nội',
        position: 'Tổng Giám đốc',
        status: 'Chính thức',
        joinDate: '2003-05-15',
        salaryBase: 78_000_000,
        phone: '0903210001',
      },
    });
    const chiefAccountant = employees[0];
    const demoUserEmp = employees.find((e) => e.email === USER_EMAIL);
    const salesLead = employees[7];
    const warehouseLead = employees[9];

    // 3. Bank Accounts (5 real VN banks)
    console.log('[seed-23y] Seeding 5 Bank Accounts & Company Accounting Profile (TT99/2025)...');
    const bankSpecs = [
      { bankName: 'Vietcombank', accountNumber: '0011002389452', branch: 'Sở giao dịch Hà Nội', owningUnit: 'Trụ sở chính Hà Nội', balance: 18_450_000_000, ledgerAccountCode: '112' },
      { bankName: 'MBBank', accountNumber: '6688200320268', branch: 'Chi nhánh Cầu Giấy', owningUnit: 'Trụ sở chính Hà Nội', balance: 9_620_000_000, ledgerAccountCode: '112' },
      { bankName: 'Techcombank', accountNumber: '19032003889901', branch: 'Chi nhánh Sài Gòn', owningUnit: 'Chi nhánh TP. Hồ Chí Minh', balance: 6_180_000_000, ledgerAccountCode: '112' },
      { bankName: 'BIDV', accountNumber: '122100023052003', branch: 'Chi nhánh Hà Thành', owningUnit: 'Nhà máy Thiết bị Bắc Ninh', balance: 4_350_000_000, ledgerAccountCode: '112' },
      { bankName: 'ACB', accountNumber: '200320268888', branch: 'Chi nhánh Đà Nẵng', owningUnit: 'Chi nhánh Đà Nẵng', balance: 2_840_000_000, ledgerAccountCode: '112' },
    ];
    const banks = [];
    for (const b of bankSpecs) {
      const { data: bRes } = await apiReq(apiBase, '/finance/bank-accounts', {
        method: 'POST',
        token,
        body: {
          ...b,
          accountHolder: 'CONG TY CP TAP DOAN DAI VIET KIYO',
          legalEntity: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO',
          currency: 'VND',
          status: 'Đang hoạt động',
          openedAt: '2003-05-20',
          manager: `${chiefAccountant.name}, ${employees[10].name}`,
          managers: [
            { key: randomUUID(), employeeId: chiefAccountant.id, employeeCode: chiefAccountant.code, employeeName: chiefAccountant.name, role: 'Kế toán trưởng', managedFrom: '2003-06-01', effectiveTo: '', scopes: ['Toàn quyền'], limitAmount: '' },
            { key: randomUUID(), employeeId: employees[10].id, employeeCode: employees[10].code, employeeName: employees[10].name, role: 'Theo dõi & Đối soát', managedFrom: '2018-06-22', effectiveTo: '', scopes: ['Xem sao kê', 'Đối soát & Ghi sổ'], limitAmount: '500000000' },
          ],
        },
      });
      banks.push(bRes.account);
    }

    // Complete Company Profile & Import TT99/2025 COA
    const { data: profInit } = await apiReq(apiBase, '/system/company-profile', { token });
    await apiReq(apiBase, '/system/company-profile', {
      method: 'PUT',
      token,
      body: {
        ...(profInit?.profile || {}),
        companyName: 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO',
        shortName: 'Đại Việt KIYO Group',
        taxCode: '0101389456',
        bankAccountId: banks[0].key,
        legalForm: 'joint_stock',
        companySize: 'large',
        industry: 'Công nghệ thông tin, Hạ tầng máy chủ & Phân phối thiết bị công nghiệp',
        address: 'Tầng 18 Tòa nhà Đại Việt, 125 Trần Duy Hưng, Cầu Giấy, Hà Nội',
        phone: '02437892003',
        email: 'contact@daivietkiyo.vn',
        website: 'https://demo.kiyo.vn/erp/',
        representative: 'Nguyễn Hoàng Minh',
        establishedDate: '2003-05-15',
        accountingRegime: 'TT99',
        accountingEffectiveDate: '2026-01-01',
        fiscalYearStartMonth: 1,
        fiscalYearStartDay: 1,
        vatMethod: 'deduction',
        vatFilingPeriod: 'quarter',
      },
    });
    await apiReq(apiBase, '/finance/chart-of-accounts/templates/import', { method: 'POST', token });

    // 4. CRM Contacts (12 Customers, 8 Suppliers, 4 Strategic Partners)
    console.log('[seed-23y] Seeding CRM Customers, Suppliers & Partners...');
    const customerSpecs = [
      { code: 'KH-0001', name: 'Tập đoàn Viễn thông Quân đội Viettel IDC', taxCode: '0100109106', phone: '02462559911', email: 'procurement@viettelidc.demo.vn', address: 'Hà Nội', debtLimit: 5_000_000_000 },
      { code: 'KH-0002', name: 'Công ty Cổ phần Hệ thống Thông tin FPT', taxCode: '0104128565', phone: '02435626000', email: 'finance@fis.demo.vn', address: 'Cầu Giấy, Hà Nội', debtLimit: 4_000_000_000 },
      { code: 'KH-0003', name: 'Ngân hàng TMCP Kỹ Thương Việt Nam (Khối Hạ tầng)', taxCode: '0100230800', phone: '02439446368', email: 'it-buy@tcb.demo.vn', address: 'Ba Đình, Hà Nội', debtLimit: 6_000_000_000 },
      { code: 'KH-0004', name: 'Công ty TNHH Điện tử SamSung Việt Nam (Bắc Ninh)', taxCode: '2300325764', phone: '02223696888', email: 'vendor@sev.demo.vn', address: 'Yên Phong, Bắc Ninh', debtLimit: 8_000_000_000 },
      { code: 'KH-0005', name: 'Tổng Công ty Hàng không Việt Nam (Ban CNTT)', taxCode: '0100107518', phone: '02438272289', email: 'cntt@vna.demo.vn', address: 'Long Biên, Hà Nội', debtLimit: 3_500_000_000 },
      { code: 'KH-0006', name: 'Công ty Cổ phần Sữa Việt Nam Vinamilk', taxCode: '0300588569', phone: '02854155555', email: 'erp@vinamilk.demo.vn', address: 'Quận 7, TP.HCM', debtLimit: 4_500_000_000 },
      { code: 'KH-0007', name: 'Công ty Cổ phần Tập đoàn Hòa Phát', taxCode: '0900189284', phone: '02462848666', email: 'muasam@hoaphat.demo.vn', address: 'Hai Bà Trưng, Hà Nội', debtLimit: 5_000_000_000 },
      { code: 'KH-0008', name: 'Công ty Cổ phần Thế Giới Di Động', taxCode: '0306731335', phone: '02838125960', email: 'ketoan@mwg.demo.vn', address: 'TP. Thủ Đức, TP.HCM', debtLimit: 3_000_000_000 },
      { code: 'KH-0009', name: 'Công ty Cổ phần VNG Cloud', taxCode: '0303490096', phone: '02839623888', email: 'billing@vng.demo.vn', address: 'Quận 7, TP.HCM', debtLimit: 2_500_000_000 },
      { code: 'KH-0010', name: 'Bệnh viện Đa khoa Quốc tế Vinmec', taxCode: '0106050554', phone: '02439743556', email: 'vattu@vinmec.demo.vn', address: 'Hai Bà Trưng, Hà Nội', debtLimit: 2_000_000_000 },
    ];
    const customers = [];
    for (const c of customerSpecs) {
      const { data } = await apiReq(apiBase, '/crm/contacts', {
        method: 'POST',
        token,
        body: { type: 'customer', roles: ['customer'], ...c, status: 'Đang hoạt động', group: 'Khách hàng Doanh nghiệp lớn' },
      });
      customers.push(data.contact || data.record || data);
    }

    const supplierSpecs = [
      { code: 'NCC-0001', name: 'Công ty TNHH Phân phối Công nghệ Synnex FPT', taxCode: '0108857840', phone: '02473006666', email: 'sales@synnexfpt.demo.vn', address: 'Hà Nội' },
      { code: 'NCC-0002', name: 'Công ty TNHH Máy tính Dell Việt Nam', taxCode: '0305295090', phone: '02838248222', email: 'channel@dellvn.demo.vn', address: 'Quận 1, TP.HCM' },
      { code: 'NCC-0003', name: 'Công ty Cổ phần Thế Giới Số Digiworld', taxCode: '0302861742', phone: '02839290059', email: 'b2b@dgw.demo.vn', address: 'Quận 3, TP.HCM' },
      { code: 'NCC-0004', name: 'Công ty TNHH Thiết bị Mạng Cisco Đông Dương', taxCode: '0101248141', phone: '02439350600', email: 'partner@cisco.demo.vn', address: 'Hoàn Kiếm, Hà Nội' },
      { code: 'NCC-0005', name: 'Công ty Cổ phần Xây lắp Công nghiệp Bắc Ninh', taxCode: '2300419821', phone: '02223821999', email: 'duan@xaylapbn.demo.vn', address: 'TP. Bắc Ninh' },
      { code: 'NCC-0006', name: 'Công ty Cổ phần Logistics Tân Cảng Sài Gòn', taxCode: '0300514849', phone: '02837423929', email: 'ops@tancang.demo.vn', address: 'TP. Thủ Đức, TP.HCM' },
      { code: 'NCC-0007', name: 'Công ty TNHH Kiểm toán và Tư vấn Big4 Việt Nam', taxCode: '0100112500', phone: '02438315100', email: 'audit@big4vn.demo.vn', address: 'Ba Đình, Hà Nội' },
    ];
    const suppliers = [];
    for (const s of supplierSpecs) {
      const { data } = await apiReq(apiBase, '/crm/contacts', {
        method: 'POST',
        token,
        body: { type: 'supplier', roles: ['supplier'], ...s, status: 'Đang hoạt động', group: 'Nhà cung cấp chiến lược' },
      });
      suppliers.push(data.contact || data.record || data);
    }

    const partnerSpecs = [
      { code: 'DT-0001', name: 'Công ty Cổ phần Chứng khoán SSI (Tư vấn cổ đông)', taxCode: '0301955155', phone: '02838242897', email: 'ib@ssi.demo.vn', address: 'Quận 1, TP.HCM' },
      { code: 'DT-0002', name: 'Công ty Cổ phần Thanh toán Quốc gia NAPAS', taxCode: '0101532635', phone: '02439361818', email: 'merchant@napas.demo.vn', address: 'Hà Nội' },
      { code: 'DT-0003', name: 'Công ty TNHH Liên kết Giải pháp AI Việt Nam', taxCode: '0109245618', phone: '02473099988', email: 'alliance@aivn.demo.vn', address: 'Cầu Giấy, Hà Nội' },
    ];
    for (const p of partnerSpecs) {
      await apiReq(apiBase, '/crm/contacts', {
        method: 'POST',
        token,
        body: { type: 'partner', roles: ['partner'], ...p, status: 'Đang hoạt động', group: 'Đối tác chiến lược' },
      });
    }

    // 5. Inventory Warehouses, Locations & 16 SKUs
    console.log('[seed-23y] Seeding Warehouses, Inventory SKUs & Stock Movements...');
    const warehouses = [
      { key: 'WH-HN', code: 'KHO-HN', name: 'Kho Trung tâm Hà Nội', address: 'KCN Quang Minh, Mê Linh, Hà Nội', manager: warehouseLead.name, status: 'Đang hoạt động' },
      { key: 'WH-HCM', code: 'KHO-HCM', name: 'Kho Miền Nam TP.HCM', address: 'KCN Tân Bình, TP.HCM', manager: employees[18].name, status: 'Đang hoạt động' },
      { key: 'WH-BN', code: 'KHO-BN', name: 'Kho Nhà máy Bắc Ninh', address: 'KCN VSIP Bắc Ninh', manager: employees[5].name, status: 'Đang hoạt động' },
    ];
    for (const w of warehouses) {
      await apiReq(apiBase, '/collections/finance_inventory_warehouses', { method: 'POST', token, body: { record: w } });
    }

    const skuSpecs = [
      { sku: 'SRV-DELL-R760', name: 'Máy chủ Dell PowerEdge R760 Xeon Gold 6430', category: 'Máy chủ & Hạ tầng', unit: 'Bộ', unitPrice: 145_000_000, minQty: 5, maxQty: 50, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'SRV-HPE-DL380', name: 'Máy chủ HPE ProLiant DL380 Gen11 2U', category: 'Máy chủ & Hạ tầng', unit: 'Bộ', unitPrice: 132_000_000, minQty: 5, maxQty: 40, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'NET-CISCO-9300', name: 'Switch Core Cisco Catalyst 9300 48-Port PoE+', category: 'Thiết bị mạng', unit: 'Chiếc', unitPrice: 88_000_000, minQty: 4, maxQty: 30, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'FW-FORTI-200F', name: 'Tường lửa FortiGate 200F Enterprise Bundle', category: 'An ninh mạng', unit: 'Chiếc', unitPrice: 112_000_000, minQty: 3, maxQty: 25, warehouse: 'Kho Miền Nam TP.HCM' },
      { sku: 'STO-NETAPP-A250', name: 'Hệ thống lưu trữ SAN NetApp AFF A250 48TB', category: 'Lưu trữ dữ liệu', unit: 'Hệ thống', unitPrice: 420_000_000, minQty: 1, maxQty: 10, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'UPS-APC-10KVA', name: 'Bộ lưu điện Online APC Smart-UPS SRT 10kVA', category: 'Nguồn & Tủ Rack', unit: 'Bộ', unitPrice: 64_000_000, minQty: 6, maxQty: 40, warehouse: 'Kho Nhà máy Bắc Ninh' },
      { sku: 'RACK-42U-PRO', name: 'Tủ Rack 42U D1100 Đại Việt Standard', category: 'Nguồn & Tủ Rack', unit: 'Tủ', unitPrice: 18_500_000, minQty: 10, maxQty: 80, warehouse: 'Kho Nhà máy Bắc Ninh' },
      { sku: 'GPU-H100-NVL', name: 'Card tăng tốc AI NVIDIA H100 NVL 94GB', category: 'Hạ tầng AI', unit: 'Chiếc', unitPrice: 780_000_000, minQty: 2, maxQty: 12, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'LAP-THINK-X1', name: 'Laptop Doanh nghiệp ThinkPad X1 Carbon Gen 12', category: 'Thiết bị đầu cuối', unit: 'Chiếc', unitPrice: 42_000_000, minQty: 10, maxQty: 100, warehouse: 'Kho Miền Nam TP.HCM' },
      { sku: 'SVC-CLOUD-ENT', name: 'Gói dịch vụ Hạ tầng Cloud Private Enterprise (Năm)', category: 'Dịch vụ', unit: 'Gói', unitPrice: 240_000_000, minQty: 0, maxQty: 0, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'SVC-SLA-247', name: 'Dịch vụ Vận hành và Bảo trì Hạ tầng SLA 99.99%', category: 'Dịch vụ', unit: 'Tháng', unitPrice: 45_000_000, minQty: 0, maxQty: 0, warehouse: 'Kho Trung tâm Hà Nội' },
      { sku: 'MAT-FIBER-OM4', name: 'Cáp quang Multi-mode OM4 12 Core (Cuộn 500m)', category: 'Nguyên vật liệu', unit: 'Cuộn', unitPrice: 9_800_000, minQty: 20, maxQty: 200, warehouse: 'Kho Nhà máy Bắc Ninh' },
    ];
    const skus = [];
    for (const s of skuSpecs) {
      const key = randomUUID();
      const { data } = await apiReq(apiBase, '/collections/finance_inventory', {
        method: 'POST',
        token,
        body: { record: { key, ...s, stockQty: 0 } },
      });
      skus.push(data.record);
    }

    // 6. Purchase & Sales Documents (2026 active invoices + partial payments + overdue aging buckets)
    console.log('[seed-23y] Seeding Purchase/Sales Documents, Payments, Cash Vouchers & Internal Transfers...');
    const purchaseDocs = [
      { sup: suppliers[0], sku: skus[0], qty: 12, price: 145_000_000, date: '2026-01-18', due: '2026-02-18', pay: 1_914_000_000, desc: 'Nhập lô 12 máy chủ Dell R760 quý I/2026' },
      { sup: suppliers[1], sku: skus[7], qty: 4, price: 780_000_000, date: '2026-03-10', due: '2026-04-25', pay: 2_000_000_000, desc: 'Nhập 4 GPU AI NVIDIA H100 phục vụ cụm R&D' },
      { sup: suppliers[3], sku: skus[2], qty: 15, price: 88_000_000, date: '2026-06-05', due: '2026-07-05', pay: 1_000_000_000, desc: 'Nhập 15 Switch Core Cisco 9300 cho dự án ngân hàng' },
      { sup: suppliers[2], sku: skus[8], qty: 30, price: 42_000_000, date: '2026-09-12', due: '2026-10-12', pay: 500_000_000, desc: 'Nhập 30 laptop ThinkPad X1 cho khách hàng khối tài chính' },
      { sup: suppliers[0], sku: skus[5], qty: 20, price: 64_000_000, date: '2026-11-20', due: '2026-12-30', pay: 0, desc: 'Nhập 20 bộ lưu điện APC 10kVA tồn kho quý IV' },
    ];
    for (let i = 0; i < purchaseDocs.length; i++) {
      const p = purchaseDocs[i];
      const sub = p.qty * p.price;
      const vat = Math.round(sub * 0.1);
      const total = sub + vat;
      const { data: docRes } = await apiReq(apiBase, '/finance/documents', {
        method: 'POST',
        token,
        body: {
          documentType: 'purchase',
          subtype: 'Hóa đơn mua hàng',
          supplierId: p.sup.key,
          partnerName: p.sup.name,
          taxCode: p.sup.taxCode,
          documentDate: p.date,
          dueDate: p.due,
          paymentMethod: 'Chuyển khoản',
          invoiceNumber: `00023${String(i + 1).padStart(3, '0')}`,
          description: p.desc,
          amount: total,
          vatRate: 10,
          vatAmount: vat,
          status: 'Đã ghi nhận',
          lines: [{ itemKey: p.sku.key, sku: p.sku.sku, name: p.sku.name, unit: p.sku.unit, quantity: p.qty, unitPrice: p.price, vatRate: 10 }],
        },
      });
      const doc = docRes.document || docRes.record;
      if (p.pay > 0 && doc?.key) {
        await apiReq(apiBase, `/finance/documents/${doc.key}/payments`, {
          method: 'POST',
          token,
          body: { date: p.date, amount: p.pay, sourceAccountId: banks[i % 3].key, reference: `UNC-MH-2026-0${i + 1}`, note: `Thanh toán NCC ${p.sup.name}` },
        });
      }
    }

    const salesDocs = [
      { cus: customers[0], sku: skus[0], qty: 10, price: 185_000_000, date: '2026-02-05', due: '2026-03-05', pay: 2_035_000_000, desc: 'Cung cấp 10 máy chủ Dell R760 cho Viettel IDC' },
      { cus: customers[2], sku: skus[2], qty: 12, price: 118_000_000, date: '2026-04-18', due: '2026-05-18', pay: 1_557_600_000, desc: 'Triển khai hệ thống Switch Core Cisco 9300 cho Techcombank' },
      { cus: customers[3], sku: skus[7], qty: 3, price: 960_000_000, date: '2026-07-08', due: '2026-08-08', pay: 2_000_000_000, desc: 'Cung cấp cụm AI NVIDIA H100 cho nhà máy Samsung Bắc Ninh' },
      { cus: customers[1], sku: skus[9], qty: 4, price: 295_000_000, date: '2026-09-22', due: '2026-10-22', pay: 600_000_000, desc: 'Hợp đồng hạ tầng Cloud Private Enterprise năm 2026' },
      { cus: customers[5], sku: skus[8], qty: 20, price: 52_000_000, date: '2026-11-10', due: '2026-12-25', pay: 400_000_000, desc: 'Cung cấp 20 máy tính trạm lãnh đạo Vinamilk' },
      { cus: customers[6], sku: skus[5], qty: 14, price: 82_000_000, date: '2026-12-02', due: '2027-01-15', pay: 0, desc: 'Cung cấp 14 hệ thống lưu điện phòng điều hành Hòa Phát' },
    ];
    for (let i = 0; i < salesDocs.length; i++) {
      const s = salesDocs[i];
      const sub = s.qty * s.price;
      const vat = Math.round(sub * 0.1);
      const total = sub + vat;
      const { data: docRes } = await apiReq(apiBase, '/finance/documents', {
        method: 'POST',
        token,
        body: {
          documentType: 'sale',
          subtype: 'Hóa đơn bán hàng',
          customerId: s.cus.key,
          partnerName: s.cus.name,
          taxCode: s.cus.taxCode,
          documentDate: s.date,
          dueDate: s.due,
          paymentMethod: 'Chuyển khoản',
          invoiceNumber: `00089${String(i + 1).padStart(3, '0')}`,
          description: s.desc,
          amount: total,
          vatRate: 10,
          vatAmount: vat,
          status: 'Đã ghi nhận',
          lines: [{ itemKey: s.sku.key, sku: s.sku.sku, name: s.sku.name, unit: s.sku.unit, quantity: s.qty, unitPrice: s.price, vatRate: 10 }],
        },
      });
      const doc = docRes.document || docRes.record;
      if (s.pay > 0 && doc?.key) {
        await apiReq(apiBase, `/finance/documents/${doc.key}/payments`, {
          method: 'POST',
          token,
          body: { date: s.date, amount: s.pay, sourceAccountId: banks[i % 3].key, reference: `PT-BH-2026-0${i + 1}`, note: `Thu tiền khách hàng ${s.cus.name}` },
        });
      }
    }

    // Cash receipts, payments & internal transfers (including current month 2026-12 for Cash Overview)
    const cashVouchers = [
      { type: 'Thu', date: '2026-01-15', amount: 450_000_000, cp: customers[4], cpType: 'customer', note: 'Thu phí bảo trì hệ thống định kỳ quý I/2026', debit: '112', credit: '511', source: 'bank', acc: banks[0] },
      { type: 'Thu', date: '2026-05-15', amount: 680_000_000, cp: customers[7], cpType: 'customer', note: 'Thu phí tư vấn chuyển đổi số ERP kỷ niệm 23 năm thành lập', debit: '112', credit: '511', source: 'bank', acc: banks[1] },
      { type: 'Thu', date: '2026-08-20', amount: 95_000_000, cp: customers[8], cpType: 'customer', note: 'Thu tiền dịch vụ kiểm định an toàn thông tin bằng tiền mặt', debit: '111', credit: '511', source: 'petty', acc: null },
      { type: 'Thu', date: '2026-12-04', amount: 1_250_000_000, cp: customers[0], cpType: 'customer', note: 'Thu tiền đợt 2 hợp đồng vận hành trung tâm dữ liệu tháng 12/2026', debit: '112', credit: '511', source: 'bank', acc: banks[0] },
      { type: 'Thu', date: '2026-12-10', amount: 640_000_000, cp: customers[2], cpType: 'customer', note: 'Thu phí bảo trì hạ tầng mạng lõi quý IV/2026', debit: '112', credit: '511', source: 'bank', acc: banks[1] },
      { type: 'Thu', date: '2026-12-12', amount: 85_000_000, cp: customers[6], cpType: 'customer', note: 'Thu tiền mặt gói đào tạo vận hành ERP tại chỗ', debit: '111', credit: '511', source: 'petty', acc: null },
      { type: 'Chi', date: '2026-02-28', amount: 185_000_000, cp: suppliers[5], cpType: 'supplier', note: 'Chi phí vận chuyển thiết bị Bắc Nam quý I/2026', debit: '6417', credit: '112', source: 'bank', acc: banks[0] },
      { type: 'Chi', date: '2026-06-15', amount: 320_000_000, cp: suppliers[6], cpType: 'supplier', note: 'Chi phí kiểm toán báo cáo tài chính hợp nhất năm tài chính 2025', debit: '6427', credit: '112', source: 'bank', acc: banks[1] },
      { type: 'Chi', date: '2026-10-05', amount: 28_500_000, cp: suppliers[0], cpType: 'supplier', note: 'Chi văn phòng phẩm và thiết bị hội nghị khách hàng', debit: '6428', credit: '111', source: 'petty', acc: null },
      { type: 'Chi', date: '2026-12-06', amount: 420_000_000, cp: suppliers[4], cpType: 'supplier', note: 'Thanh toán chi phí thuê mặt bằng và vận hành trung tâm dữ liệu tháng 12/2026', debit: '6427', credit: '112', source: 'bank', acc: banks[0] },
      { type: 'Chi', date: '2026-12-11', amount: 36_000_000, cp: suppliers[5], cpType: 'supplier', note: 'Chi tiền mặt cước vận chuyển nhanh linh kiện bảo hành tháng 12/2026', debit: '6417', credit: '111', source: 'petty', acc: null },
    ];
    for (const cv of cashVouchers) {
      const { data: cvRes } = await apiReq(apiBase, '/finance/cash-transactions', {
        method: 'POST',
        token,
        body: {
          type: cv.type,
          source: cv.source,
          sourceAccountId: cv.acc ? cv.acc.key : 'petty:Quỹ tiền mặt',
          account: cv.acc ? `${cv.acc.bankName} (${cv.acc.accountNumber})` : 'Quỹ tiền mặt',
          recipientOrPayer: cv.cp.name,
          counterpartyType: cv.cpType,
          counterpartyContactId: cv.cp.key,
          amount: cv.amount,
          date: cv.date,
          category: cv.type === 'Thu' ? 'Doanh thu cung cấp dịch vụ' : 'Chi phí quản lý doanh nghiệp',
          note: cv.note,
          journalLines: [{ description: cv.note, debitAccount: cv.debit, creditAccount: cv.credit, amount: cv.amount }],
        },
      });
      if (cvRes?.transaction?.key) {
        await apiReq(apiBase, `/finance/cash-transactions/${cvRes.transaction.key}/approve`, { method: 'POST', token });
      }
    }

    await apiReq(apiBase, '/finance/internal-transfers', {
      method: 'POST',
      token,
      body: {
        transferDate: '2026-04-10',
        transferMethod: 'CITAD Liên Ngân Hàng',
        sourceAccountId: banks[0].key,
        destinationAccountId: banks[2].key,
        amount: 1_500_000_000,
        fee: 22_000,
        purpose: 'Điều chuyển vốn lưu động sang Chi nhánh TP.HCM quý II/2026',
        requestId: `demo-trf-${randomUUID()}`,
      },
    });
    await apiReq(apiBase, '/finance/internal-transfers', {
      method: 'POST',
      token,
      body: {
        transferDate: '2026-07-02',
        transferMethod: 'Rút séc / Nộp tiền mặt két',
        sourceAccountId: banks[0].key,
        destinationAccountId: 'petty:Quỹ tiền mặt',
        amount: 250_000_000,
        fee: 0,
        purpose: 'Rút tiền gửi ngân hàng bổ sung quỹ tiền mặt chi công tác phí',
        requestId: `demo-trf-${randomUUID()}`,
      },
    });

    // 7. Accounting Depth Modules (151, 1281, 2293, 244/344, 241->211, 221/222, 3521/2292, B4, RPT EBITDA, VAS 17, VAS 29, Compliance, Third-party stock, RMA)
    console.log('[seed-23y] Seeding Accounting Depth Operations (151, 1281, 2293, 244/344, 241, 221/222, 3521, B4, EBITDA, VAS 17/29, Compliance)...');
    await apiReq(apiBase, '/finance/purchases/goods-in-transit', {
      method: 'POST',
      token,
      body: { invoiceDate: '2026-11-28', invoiceNumber: 'HD-151-2026-08', supplierId: suppliers[1].key, supplierName: suppliers[1].name, itemId: skus[4].key, itemName: skus[4].name, quantity: 3, amountVnd: 1_260_000_000, vatAmountVnd: 126_000_000, expectedArrivalDate: '2026-12-22', note: 'Lô lưu trữ SAN NetApp đang vận chuyển đường biển từ Singapore' },
    });

    await apiReq(apiBase, '/finance/treasury/term-deposits', {
      method: 'POST',
      token,
      body: { bankAccountKey: banks[0].key, bankName: 'Vietcombank (0011002389452)', contractNo: 'TG1281-VCB-2026-01', principalVnd: 12_000_000_000, annualRatePct: 5.8, startDate: '2026-01-15', maturityDate: '2027-01-15' },
    });
    await apiReq(apiBase, '/finance/treasury/term-deposits', {
      method: 'POST',
      token,
      body: { bankAccountKey: banks[1].key, bankName: 'MBBank (6688200320268)', contractNo: 'TG1281-MB-2026-02', principalVnd: 8_500_000_000, annualRatePct: 6.1, startDate: '2026-06-01', maturityDate: '2026-12-31' },
    });

    await apiReq(apiBase, '/finance/debt/bad-debt-dossiers', {
      method: 'POST',
      token,
      body: { partnerId: customers[9].key, partnerName: customers[9].name, invoiceReference: 'HD-2024-0891', dueDate: '2024-09-30', overdueDays: 780, grossReceivableVnd: 480_000_000, collateralValueVnd: 80_000_000, evidence: { hasContract: true, hasDebtConfirmation: true }, evidenceNote: 'Đã gửi 3 công văn đối chiếu và biên bản xác nhận công nợ quá hạn > 2 năm' },
    });

    await apiReq(apiBase, '/finance/deposits-escrow', {
      method: 'POST',
      token,
      body: { direction: 'paid_244', partnerId: suppliers[4].key, partnerName: suppliers[4].name, amountVnd: 1_200_000_000, depositDate: '2026-03-01', note: 'Đặt cọc thuê mặt bằng Tầng 18 Tòa nhà Đại Việt (HĐ 5 năm)' },
    });
    await apiReq(apiBase, '/finance/deposits-escrow', {
      method: 'POST',
      token,
      body: { direction: 'received_344', partnerId: customers[1].key, partnerName: customers[1].name, amountVnd: 850_000_000, depositDate: '2026-05-10', note: 'Nhận ký quỹ bảo đảm thực hiện hợp đồng phân phối đại lý cấp 1' },
    });

    // Costing projects (5 major projects) + CIP 241
    const costingProjects = [
      { code: 'DA-2026-IDC', projectName: 'Xây dựng Trung tâm Dữ liệu Tier-3 Hòa Lạc', category: 'Công trình thi công', constructionSite: 'Khu CNC Hòa Lạc, Hà Nội', materialCost: 4_200_000_000, directLabor: 1_850_000_000, infrastructureCost: 2_600_000_000, softwareLicense: 650_000_000, overheadCost: 480_000_000, revenue: 13_500_000_000, status: 'Đang thực hiện' },
      { code: 'DA-2026-ERP', projectName: 'Triển khai Hệ thống ERP Tài chính - Tập đoàn Hòa Phát', category: 'Hợp đồng kinh tế B2B', materialCost: 450_000_000, directLabor: 2_100_000_000, infrastructureCost: 380_000_000, softwareLicense: 920_000_000, overheadCost: 240_000_000, revenue: 6_200_000_000, status: 'Đang thực hiện' },
      { code: 'DA-2025-NET', projectName: 'Nâng cấp Hạ tầng Mạng Lõi Ngân hàng 24 Chi nhánh', category: 'Đơn đặt hàng (Job-Order)', materialCost: 3_100_000_000, directLabor: 980_000_000, infrastructureCost: 420_000_000, softwareLicense: 300_000_000, overheadCost: 190_000_000, revenue: 6_850_000_000, status: 'Hoàn thành' },
      { code: 'DA-2026-SLA', projectName: 'Hợp đồng Vận hành Trung tâm SOC 24/7 Viettel IDC', category: 'Dịch vụ duy trì SLA', materialCost: 120_000_000, directLabor: 1_450_000_000, infrastructureCost: 620_000_000, softwareLicense: 410_000_000, overheadCost: 160_000_000, revenue: 4_200_000_000, status: 'Đang thực hiện' },
    ];
    const projRecords = [];
    for (const cp of costingProjects) {
      const { data } = await apiReq(apiBase, '/collections/finance_costing', { method: 'POST', token, body: { record: cp } });
      projRecords.push(data.record);
    }

    const { data: cip1 } = await apiReq(apiBase, '/finance/assets/cip-241', {
      method: 'POST',
      token,
      body: { projectKey: projRecords[0].key, projectCode: projRecords[0].code, projectName: projRecords[0].projectName, department: 'Trung tâm Công nghệ và R&D', contractorId: suppliers[4].key, contractorName: suppliers[4].name, budgetVnd: 18_000_000_000, startDate: '2026-02-01' },
    });
    await apiReq(apiBase, `/finance/assets/cip-241/${cip1.item.key}/cost`, {
      method: 'POST',
      token,
      body: { amountVnd: 4_500_000_000, creditAccount: '331', entryDate: '2026-05-15', description: 'Nghiệm thu giai đoạn 1 hạ tầng điện lạnh phòng máy chủ' },
    });

    await apiReq(apiBase, '/finance/inventory/third-party', {
      method: 'POST',
      token,
      body: { bucketType: 'consignment_out', partnerId: customers[7].key, partnerName: customers[7].name, itemId: skus[8].key, itemName: skus[8].name, quantity: 15, valueVnd: 630_000_000, entryDate: '2026-10-15' },
    });
    await apiReq(apiBase, '/finance/inventory/third-party', {
      method: 'POST',
      token,
      body: { bucketType: 'custody_in', partnerId: customers[0].key, partnerName: customers[0].name, itemId: skus[0].key, itemName: skus[0].name, quantity: 4, valueVnd: 580_000_000, entryDate: '2026-11-05' },
    });

    await apiReq(apiBase, '/finance/rma/uneven-exchange', {
      method: 'POST',
      token,
      body: { customerName: customers[1].name, originalProduct: skus[1].name, originalSerial: 'SN-HPE-2025-8812', replacementProduct: skus[0].name, replacementSerial: 'SN-DELL-2026-9901', originalPriceVnd: 132_000_000, replacementPriceVnd: 145_000_000, vatRatePct: 10, replacementCostVnd: 112_000_000, returnedResidualCostVnd: 96_000_000, entryDate: '2026-09-18' },
    });

    await apiReq(apiBase, '/finance/investments/equity', {
      method: 'POST',
      token,
      body: { investeeId: suppliers[4].key, investeeName: 'Công ty Cổ phần Hạ tầng Công nghệ Đại Việt Miền Nam', votingPct: 65, costBasisVnd: 15_000_000_000, investmentDate: '2018-04-10' },
    });
    await apiReq(apiBase, '/finance/investments/equity', {
      method: 'POST',
      token,
      body: { investeeId: suppliers[5].key, investeeName: 'Công ty Cổ phần Giải pháp AI Đông Dương', votingPct: 30, costBasisVnd: 6_500_000_000, investmentDate: '2022-09-01' },
    });
    await apiReq(apiBase, '/finance/equity/corporate-actions', {
      method: 'POST',
      token,
      body: { eventType: 'capital_increase', companyType: 'JSC', eventDate: '2026-01-10', toHolder: 'Nguyễn Hoàng Minh & Cổ đông sáng lập', amountVnd: 20_000_000_000, parValueVnd: 20_000_000_000, note: 'Tăng vốn điều lệ đợt 5 lên 120 tỷ VND' },
    });
    await apiReq(apiBase, '/finance/provisions', {
      method: 'POST',
      token,
      body: { provisionType: 'warranty_3521', targetId: skus[0].key, targetName: skus[0].name, openingBalance3521Vnd: 320_000_000, actualWarrantyUsedVnd: 110_000_000, estimatedWarrantyLiabilityVnd: 450_000_000, entryDate: '2026-06-30' },
    });
    await apiReq(apiBase, '/finance/general-ledger/special-vouchers', {
      method: 'POST',
      token,
      body: { voucherType: 'sponsorship_gift', direction: 'expense', decisionReference: 'QD-TT-2026/05', partnerId: customers[9].key, partnerName: 'Quỹ Học bổng Công nghệ Đại Việt 23 năm', amountVnd: 250_000_000, qualifiedSponsorship: true, entryDate: '2026-05-15' },
    });
    await apiReq(apiBase, '/finance/general-ledger/special-vouchers', {
      method: 'POST',
      token,
      body: { voucherType: 'admin_penalty', direction: 'expense', decisionReference: 'QD-XP-2026/11', partnerName: 'Kho bạc Nhà nước Hà Nội', amountVnd: 12_500_000, entryDate: '2026-08-12' },
    });
    await apiReq(apiBase, '/finance/tax/related-parties', {
      method: 'POST',
      token,
      body: { name: 'Công ty CP Hạ tầng Công nghệ Đại Việt Miền Nam', taxCode: '0315023411', ownershipPct: 65, transactionValueVnd: 18_500_000_000 },
    });
    await apiReq(apiBase, '/finance/tax/related-parties/ebitda-cap', {
      method: 'POST',
      token,
      body: { fiscalYear: 2026, totalRevenueVnd: 248_000_000_000, totalRelatedPartyTxVnd: 18_500_000_000, operatingProfitVnd: 34_200_000_000, interestExpenseVnd: 6_400_000_000, depositInterestIncomeVnd: 1_150_000_000, depreciationVnd: 8_900_000_000 },
    });
    await apiReq(apiBase, '/finance/tax/deferred-tax', {
      method: 'POST',
      token,
      body: { itemName: 'Dự phòng bảo hành sản phẩm máy chủ 24 tháng', category: 'liability', carryingAmountVnd: 450_000_000, taxBaseVnd: 0, citRatePct: 20, entryDate: '2026-06-30' },
    });
    await apiReq(apiBase, '/finance/general-ledger/prior-errors', {
      method: 'POST',
      token,
      body: { errorYear: 2025, isMaterial: true, impactAmountVnd: 85_000_000, impactDirection: 'decrease_profit', counterAccount: '3334', description: 'Điều chỉnh hồi tố chi phí kiểm toán trích bổ sung niên độ 2025 theo VAS 29', entryDate: '2026-03-25' },
    });
    await apiReq(apiBase, '/finance/compliance/dossiers', {
      method: 'POST',
      token,
      body: { dossierType: 'audit', title: 'Hồ sơ Kiểm toán Độc lập Báo cáo Tài chính Hợp nhất 2025', decisionNo: 'HDKT-2026/01-BIG4' },
    });
    await apiReq(apiBase, '/finance/compliance/dossiers', {
      method: 'POST',
      token,
      body: { dossierType: 'tax_inspection', title: 'Hồ sơ Chuẩn bị Thanh tra Thuế định kỳ 2023-2025', decisionNo: 'QD-TT-2026/09' },
    });

    // 8. Direct rich SQL + collection_records seeding for EVERY remaining module so ZERO screens are empty!
    console.log('[seed-23y] Seeding all remaining ERP modules (HR, Contracts, Attendance, Payroll, Assets, CRM, Plans, Docs, Tickets, Workflows, E-Invoices, Bank Statements, Files)...');
    process.env.USE_SQLITE = USE_PG ? 'false' : 'true';
    process.env.DATABASE_URL = USE_PG ? PG_URL : '';
    process.env.KIYOVN_DB_PATH = SQLITE_PATH || '';
    process.env.KIYOVN_DATA_DIR = path.dirname(SQLITE_PATH || FILES_DIR);
    const dbMod = await import(pathToFileURL(path.join(apiDir, 'db.mjs')).href);
    const db = dbMod.default;
    const nowIso = new Date().toISOString();

    const insertCol = async (scope, key, payload, ownerId = adminId, createdAt = nowIso) => {
      const rec = { key, ...payload };
      await db.prepare(
        'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(randomUUID(), scope, String(key), ownerId, JSON.stringify(rec), createdAt, createdAt);
    };

    // 8a. 23-Year Historical Financial Ledger (Balanced opening balance & multi-year summary 2003-2025)
    await insertCol('finance_general_ledger', 'OB-2026-23Y', {
      voucherCode: 'SDDK-2026-23Y',
      entryDate: '2026-01-01',
      description: 'Kết chuyển số dư đầu kỳ 01/01/2026 tích lũy 23 năm hoạt động (2003-2025)',
      debitAccount: '1121',
      creditAccount: '4111',
      amount: 165_000_000_000,
      author: chiefAccountant.name,
      status: 'Đã ghi sổ cái',
      sourceModule: 'opening_balance',
      sourceReference: '2026-01-01',
      lines: [
        { account: '111', debit: 2_850_000_000, credit: 0, note: 'Số dư quỹ tiền mặt đầu năm 2026' },
        { account: '1121', debit: 41_440_000_000, credit: 0, note: 'Số dư 5 tài khoản ngân hàng đầu năm 2026' },
        { account: '131', debit: 28_600_000_000, credit: 0, note: 'Phải thu khách hàng đầu năm 2026' },
        { account: '1561', debit: 34_210_000_000, credit: 0, note: 'Tồn kho hàng hóa thiết bị đầu năm 2026' },
        { account: '211', debit: 57_900_000_000, credit: 0, note: 'Nguyên giá TSCĐ hữu hình đầu năm 2026' },
        { account: '2141', debit: 0, credit: 18_400_000_000, note: 'Hao mòn lũy kế TSCĐ 2003-2025' },
        { account: '331', debit: 0, credit: 14_200_000_000, note: 'Phải trả nhà cung cấp đầu năm 2026' },
        { account: '3411', debit: 0, credit: 12_000_000_000, note: 'Vay dài hạn đầu tư nhà máy Bắc Ninh' },
        { account: '4111', debit: 0, credit: 100_000_000_000, note: 'Vốn góp của chủ sở hữu đầu năm 2026' },
        { account: '4211', debit: 0, credit: 20_400_000_000, note: 'Lợi nhuận sau thuế chưa phân phối lũy kế đến 31/12/2025' },
      ],
    });

    // 8b. Bank Statements (tax_hub_bank_transactions) & E-Invoices (tax_hub_einvoices, finance_einvoices, finance_input_einvoices)
    const bankTxSamples = [
      { d: '2026-12-12 09:15:00', dir: 'in', amt: 2_035_000_000, content: 'VIETTEL IDC THANH TOAN HD 00089001 LO MAY CHU DELL R760', bank: banks[0], ref: 'FT2634600192' },
      { d: '2026-12-10 14:22:00', dir: 'in', amt: 1_557_600_000, content: 'TECHCOMBANK THANH TOAN HD 00089002 SWITCH CISCO 9300', bank: banks[1], ref: 'FT2634408812' },
      { d: '2026-12-08 11:05:00', dir: 'out', amt: 1_914_000_000, content: 'CTY DAI VIET KIYO TT NCC SYNNEX FPT HD 00023001', bank: banks[0], ref: 'FT2634205541' },
      { d: '2026-12-05 16:40:00', dir: 'in', amt: 680_000_000, content: 'THE GIOI DI DONG THANH TOAN DICH VU TU VAN ERP 2026', bank: banks[1], ref: 'FT2633907723' },
      { d: '2026-12-03 08:50:00', dir: 'out', amt: 320_000_000, content: 'THANH TOAN PHI KIEM TOAN BCTC HOP NHAT BIG4 VN', bank: banks[1], ref: 'FT2633701120' },
      { d: '2026-11-28 15:10:00', dir: 'in', amt: 450_000_000, content: 'VIETNAM AIRLINES TT DICH VU BAO TRI HA TANG Q4', bank: banks[2], ref: 'FT2633204419' },
      { d: '2026-11-25 10:00:00', dir: 'out', amt: 642_000_000, content: 'CHI LUONG THANG 11/2026 TOAN CONG TY DAI VIET KIYO', bank: banks[0], ref: 'FT2632909911' },
      { d: '2026-11-20 09:30:00', dir: 'in', amt: 400_000_000, content: 'VINAMILK TAM UNG HOP DONG CUNG CAP THIET BI Q4', bank: banks[2], ref: 'FT2632403318' },
    ];
    for (const tx of bankTxSamples) {
      await db.prepare(
        `INSERT INTO tax_hub_bank_transactions (
          id, provider, provider_tx_id, bank_account_id, bank_brand, account_number,
          transaction_date, transfer_type, amount, reference_code, content, reconcile_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(), 'sepay', `DEMO-TX-${tx.ref}`, tx.bank.key, tx.bank.bankName, tx.bank.accountNumber,
        tx.d, tx.dir, tx.amt, tx.ref, tx.content, 'matched', nowIso, nowIso
      );
    }

    for (let i = 0; i < salesDocs.length; i++) {
      const s = salesDocs[i];
      const sub = s.qty * s.price;
      const vat = Math.round(sub * 0.1);
      const total = sub + vat;
      const invNo = `00089${String(i + 1).padStart(3, '0')}`;
      await db.prepare(
        `INSERT INTO tax_hub_einvoices (
          id, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number,
          cqt_code, issued_date, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(), `SE-INV-${invNo}`, `REF-INV-${invNo}`, 'sepay', 'production', '1', '1C26TDV', invNo,
        `M1-26-DVKIYO-${invNo}`, s.date, sub, 10, vat, total,
        JSON.stringify({ name: s.cus.name, taxCode: s.cus.taxCode, address: s.cus.address }),
        JSON.stringify([{ name: s.sku.name, unit: s.sku.unit, quantity: s.qty, unitPrice: s.price, vatRate: 10, total }]),
        'issued', nowIso, nowIso
      );
      await insertCol('finance_einvoices', `HD-${invNo}`, {
        invoiceNumber: invNo,
        series: '1C26TDV',
        issueDate: s.date,
        buyerName: s.cus.name,
        buyerTaxCode: s.cus.taxCode,
        subtotal: sub,
        vatRate: 10,
        vatAmount: vat,
        totalAmount: total,
        status: 'Đã phát hành có mã CQT',
        taxAuthorityCode: `M1-26-DVKIYO-${invNo}`,
        description: s.desc,
      });
    }

    for (let i = 0; i < purchaseDocs.length; i++) {
      const p = purchaseDocs[i];
      const sub = p.qty * p.price;
      const vat = Math.round(sub * 0.1);
      const total = sub + vat;
      const invNo = `00023${String(i + 1).padStart(3, '0')}`;
      await db.prepare(
        `INSERT INTO finance_input_einvoices (
          id, dedup_key, template_code, invoice_series, invoice_number, invoice_date, cqt_code,
          seller_tax_code, seller_name, buyer_tax_code, buyer_name, payment_method,
          subtotal_amount, vat_rate, vat_amount, total_amount, source, has_digital_signature,
          non_cash_required, non_cash_compliant, deductible_vat, status, expense_account, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(), `${p.sup.taxCode}|1C26TNCC|${invNo}`, '1', '1C26TNCC', invNo, p.date, `M2-26-NCC-${invNo}`,
        p.sup.taxCode, p.sup.name, '0101389456', 'Công ty Cổ phần Tập đoàn Công nghệ và Thương mại Đại Việt KIYO', 'CK',
        sub, 10, vat, total, 'xml_upload', 1,
        1, 1, 1, 'verified', '1561', nowIso, nowIso
      );
    }

    // 8c. Finance Loans, Advances, Prepaid, Budgets, Tax, Equity, Payroll, Cash Counts, Purchase Requests, E-Invoice Templates
    const loanKey = 'KU-2023-BIDV-01';
    await insertCol('finance_loans', loanKey, {
      code: loanKey,
      lender: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV)',
      purpose: 'Đầu tư dây chuyền lắp ráp Nhà máy Thiết bị Bắc Ninh giai đoạn 2',
      principal: 12_000_000_000,
      remainingPrincipal: 7_500_000_000,
      interestRate: 7.8,
      startDate: '2023-07-01',
      maturityDate: '2028-07-01',
      sourceAccountId: banks[3].key,
      principalAccount: '3411',
      interestAccount: '635',
      status: 'Đang vay',
    });
    await insertCol('finance_loan_events', 'LE-2026-06', {
      loanKey,
      code: 'TL-2026-06',
      date: '2026-06-30',
      principalPaid: 1_200_000_000,
      interestPaid: 292_500_000,
      status: 'Đã thanh toán',
    });

    await insertCol('finance_advances', 'TU-2026-001', {
      code: 'TU-2026-001',
      employeeId: salesLead.id,
      employeeName: salesLead.name,
      department: salesLead.dept,
      amount: 45_000_000,
      settledAmount: 42_500_000,
      requestDate: '2026-10-02',
      purpose: 'Tạm ứng công tác triển khai hội thảo khách hàng tại TP.HCM và Đà Nẵng',
      status: 'Đã quyết toán',
    });
    await insertCol('finance_advances', 'TU-2026-002', {
      code: 'TU-2026-002',
      employeeId: demoUserEmp.id,
      employeeName: demoUserEmp.name,
      department: demoUserEmp.dept,
      amount: 18_000_000,
      settledAmount: 0,
      requestDate: '2026-12-05',
      purpose: 'Tạm ứng mua linh kiện thử nghiệm cụm máy chủ AI tại Hòa Lạc',
      status: 'Đã cấp tạm ứng',
    });

    await insertCol('finance_prepaid', 'CPTT-2026-01', {
      code: 'CPTT-2026-01',
      name: 'Tiền thuê văn phòng Tầng 18 Tòa nhà Đại Việt (12 tháng)',
      totalAmount: 2_400_000_000,
      months: 12,
      allocatedMonths: 11,
      monthlyAmount: 200_000_000,
      remainingAmount: 200_000_000,
      startDate: '2026-01-01',
      expenseAccount: '6427',
      status: 'Đang phân bổ',
    });
    await insertCol('finance_prepaid', 'CPTT-2026-02', {
      code: 'CPTT-2026-02',
      name: 'Bản quyền phần mềm Microsoft 365 Enterprise & GitHub (24 tháng)',
      totalAmount: 720_000_000,
      months: 24,
      allocatedMonths: 11,
      monthlyAmount: 30_000_000,
      remainingAmount: 390_000_000,
      startDate: '2026-01-01',
      expenseAccount: '6427',
      status: 'Đang phân bổ',
    });

    for (const [idx, dept, planned, actual] of [
      [1, 'Trung tâm Công nghệ và R&D', 18_000_000_000, 15_400_000_000],
      [2, 'Khối Kinh doanh Doanh nghiệp', 12_500_000_000, 10_950_000_000],
      [3, 'Nhà máy Thiết bị Bắc Ninh', 22_000_000_000, 19_800_000_000],
      [4, 'Phòng Hành chính Nhân sự', 4_800_000_000, 4_120_000_000],
    ]) {
      await insertCol('finance_budgets', `NS-2026-0${idx}`, {
        code: `NS-2026-0${idx}`,
        fiscalYear: 2026,
        department: dept,
        plannedAmount: planned,
        actualAmount: actual,
        status: 'Đang thực hiện',
      });
    }

    await insertCol('finance_tax_types', 'TAX-GTGT', { code: 'GTGT', name: 'Thuế Giá trị gia tăng (01/GTGT)', period: 'Quý', status: 'Đang áp dụng' });
    await insertCol('finance_tax_types', 'TAX-TNDN', { code: 'TNDN', name: 'Thuế Thu nhập doanh nghiệp (03/TNDN)', period: 'Năm', status: 'Đang áp dụng' });
    await insertCol('finance_tax_types', 'TAX-TNCN', { code: 'TNCN', name: 'Thuế Thu nhập cá nhân (05/KK-TNCN)', period: 'Quý', status: 'Đang áp dụng' });

    for (const [code, name, period, amt, st] of [
      ['TK-GTGT-Q1-2026', 'Tờ khai thuế GTGT Quý I/2026', '2026-Q1', 385_000_000, 'Đã nộp'],
      ['TK-GTGT-Q2-2026', 'Tờ khai thuế GTGT Quý II/2026', '2026-Q2', 412_000_000, 'Đã nộp'],
      ['TK-GTGT-Q3-2026', 'Tờ khai thuế GTGT Quý III/2026', '2026-Q3', 468_500_000, 'Đã nộp'],
      ['TK-TNDN-Q3-2026', 'Tạm nộp thuế TNDN Quý III/2026', '2026-Q3', 1_240_000_000, 'Đã nộp'],
      ['TK-TNCN-Q3-2026', 'Tờ khai khấu trừ thuế TNCN Quý III/2026', '2026-Q3', 196_400_000, 'Đã nộp'],
      ['TK-GTGT-Q4-2026', 'Tờ khai thuế GTGT Quý IV/2026', '2026-Q4', 520_000_000, 'Chờ nộp'],
    ]) {
      await insertCol('finance_tax', code, { code, name, taxType: code.split('-')[1], period, amount: amt, deadline: '2027-01-30', status: st });
    }

    await insertCol('finance_equity', 'CD-001', { code: 'CD-001', shareholderName: 'Nguyễn Hoàng Minh', role: 'Chủ tịch HĐQT kiêm TGĐ', shares: 5_400_000, ownershipPct: 45, contributedCapital: 54_000_000_000, joinedDate: '2003-05-15', status: 'Cổ đông sáng lập' });
    await insertCol('finance_equity', 'CD-002', { code: 'CD-002', shareholderName: 'Lê Quốc Hưng', role: 'Phó Tổng Giám đốc', shares: 3_000_000, ownershipPct: 25, contributedCapital: 30_000_000_000, joinedDate: '2003-05-15', status: 'Cổ đông sáng lập' });
    await insertCol('finance_equity', 'CD-003', { code: 'CD-003', shareholderName: 'Quỹ Đầu tư Công nghệ Đông Dương (Indochina Tech Fund)', role: 'Cổ đông chiến lược', shares: 2_400_000, ownershipPct: 20, contributedCapital: 24_000_000_000, joinedDate: '2016-09-01', status: 'Cổ đông tổ chức' });
    await insertCol('finance_equity', 'CD-004', { code: 'CD-004', shareholderName: 'Quỹ Cổ phiếu Ưu đãi Nhân sự ESOP Đại Việt', role: 'Cổ đông nội bộ', shares: 1_200_000, ownershipPct: 10, contributedCapital: 12_000_000_000, joinedDate: '2021-05-15', status: 'ESOP' });

    await insertCol('finance_cash_counts', 'KKQ-2026-11', { code: 'KKQ-2026-11', countDate: '2026-11-30', bookBalance: 2_916_500_000, actualBalance: 2_916_500_000, variance: 0, counterName: employees[10].name, checkerName: chiefAccountant.name, status: 'Khớp số liệu' });
    await insertCol('finance_purchase_requests', 'PR-2026-014', {
      requestNumber: 'YCMS-2026-014',
      requestDate: '2026-12-04',
      deliveryDeadline: '2026-12-28',
      departmentKey: 'PB-CNTT',
      departmentName: 'Trung tâm Công nghệ và R&D',
      requesterId: demoUserEmp.id,
      requesterName: demoUserEmp.name,
      supplierKey: suppliers[0].key,
      supplierName: suppliers[0].name,
      purpose: 'Mua bổ sung 10 tủ Rack 42U và hệ thống làm mát phòng Lab AI Hòa Lạc',
      notes: 'Ưu tiên giao hàng trước kỳ kiểm kê cuối năm 2026',
      estimatedTotal: 285_000_000,
      status: 'Đã xác định nhà cung cấp',
      items: [
        { itemName: 'Tủ Rack 42U chuẩn Data Center kèm PDU', unit: 'Tủ', quantity: 10, estimatedUnitPrice: 22_500_000 },
        { itemName: 'Bộ cảm biến nhiệt độ & độ ẩm thông minh phòng máy chủ', unit: 'Bộ', quantity: 6, estimatedUnitPrice: 10_000_000 },
      ],
    });
    await insertCol('finance_purchase_requests', 'PR-2026-015', {
      requestNumber: 'YCMS-2026-015',
      requestDate: '2026-12-10',
      deliveryDeadline: '2027-01-10',
      departmentKey: 'NM-BN',
      departmentName: 'Nhà máy Thiết bị Bắc Ninh',
      requesterId: employees[5].id,
      requesterName: employees[5].name,
      supplierKey: '',
      supplierName: '',
      purpose: 'Bổ sung vật tư cảm biến quang học và bộ nguồn dự phòng dây chuyền SMT',
      notes: 'Đang lấy báo giá cạnh tranh từ 3 nhà cung cấp',
      estimatedTotal: 164_000_000,
      status: 'Chờ xác định nhà cung cấp',
      items: [
        { itemName: 'Cảm biến quang học công nghiệp Omron', unit: 'Bộ', quantity: 20, estimatedUnitPrice: 4_200_000 },
        { itemName: 'Bộ nguồn công nghiệp 24V-40A dự phòng', unit: 'Bộ', quantity: 16, estimatedUnitPrice: 5_000_000 },
      ],
    });
    await insertCol('finance_einvoice_templates', 'TPL-1C26TDV', { code: 'TPL-1C26TDV', name: 'Hóa đơn GTGT chuẩn NĐ 70/2025 - Đại Việt KIYO', series: '1C26TDV', formNo: '1', status: 'Đang sử dụng' });

    // Payroll sheets & employee payslips (2026-10, 2026-11)
    for (const month of ['2026-10', '2026-11']) {
      const totalGross = employees.reduce((s, e) => s + e.salary, 0);
      const totalNet = Math.round(totalGross * 0.87);
      await insertCol('finance_payroll_sheets', `BL-${month}`, {
        code: `BL-${month}`,
        period: month,
        title: `Bảng lương toàn Công ty tháng ${month.slice(5)}/${month.slice(0, 4)}`,
        employeeCount: employees.length,
        totalGross,
        totalInsurance: Math.round(totalGross * 0.105),
        totalPit: Math.round(totalGross * 0.025),
        totalNet,
        status: 'Đã chi trả và hạch toán',
      });
      await insertCol('payroll', `PR-${month}`, { period: month, employeeCount: employees.length, totalGross, totalNet, status: 'Đã chốt' });
      for (const emp of employees.slice(0, 14)) {
        await insertCol('employee_payslips', `PS-${month}-${emp.code}`, {
          period: month,
          employeeId: emp.id,
          employeeCode: emp.code,
          employeeName: emp.name,
          department: emp.dept,
          baseSalary: emp.salary,
          allowance: 2_500_000,
          insuranceDeduction: Math.round(emp.salary * 0.105),
          pitDeduction: Math.round(Math.max(0, emp.salary - 15_500_000) * 0.1),
          netSalary: Math.round(emp.salary * 0.88 + 2_500_000),
          status: 'Đã chuyển khoản',
        }, emp.id);
      }
    }

    // 8d. Assets (10 Fixed Assets & CCDC + Depreciation + Allocations + Repairs + Maintenances + Audits + Licenses + Consumables)
    const assetList = [
      { code: 'TSCD-001', name: 'Dây chuyền lắp ráp thiết bị tự động SMT Nhà máy Bắc Ninh', category: 'Máy móc thiết bị', department: 'Nhà máy Thiết bị Bắc Ninh', originalPrice: 14_500_000_000, accumulatedDepreciation: 5_800_000_000, depreciationMonths: 120, status: 'Đang sử dụng', assignedToId: employees[5].id, assignedTo: employees[5].name },
      { code: 'TSCD-002', name: 'Cụm máy chủ AI NVIDIA DGX H100 Trung tâm R&D', category: 'Thiết bị CNTT', department: 'Trung tâm Công nghệ và R&D', originalPrice: 6_800_000_000, accumulatedDepreciation: 1_133_000_000, depreciationMonths: 60, status: 'Đang sử dụng', assignedToId: employees[4].id, assignedTo: employees[4].name },
      { code: 'TSCD-003', name: 'Xe ô tô Mercedes-Benz V250 đưa đón đối tác', category: 'Phương tiện vận tải', department: 'Trụ sở chính Hà Nội', originalPrice: 2_950_000_000, accumulatedDepreciation: 1_180_000_000, depreciationMonths: 96, status: 'Đang sử dụng', assignedToId: employees[1].id, assignedTo: employees[1].name },
      { code: 'TSCD-004', name: 'Hệ thống điều hòa trung tâm VRV văn phòng Hà Nội', category: 'Thiết bị văn phòng', department: 'Trụ sở chính Hà Nội', originalPrice: 1_450_000_000, accumulatedDepreciation: 483_000_000, depreciationMonths: 72, status: 'Đang sử dụng', assignedToId: employees[3].id, assignedTo: employees[3].name },
      { code: 'TSCD-005', name: 'Xe nâng điện Toyota 2.5 tấn kho Trung tâm', category: 'Phương tiện vận tải', department: 'Trung tâm Kho vận và Chuỗi cung ứng', originalPrice: 820_000_000, accumulatedDepreciation: 273_000_000, depreciationMonths: 72, status: 'Đang sử dụng', assignedToId: warehouseLead.id, assignedTo: warehouseLead.name },
      { code: 'TS-IT-006', name: 'MacBook Pro 16 M4 Max - Kỹ sư trưởng', category: 'Thiết bị CNTT', department: 'Trung tâm Công nghệ và R&D', originalPrice: 98_000_000, accumulatedDepreciation: 16_300_000, depreciationMonths: 36, status: 'Đang sử dụng', assignedToId: demoUserEmp.id, assignedTo: demoUserEmp.name },
      { code: 'TS-IT-007', name: 'Hệ thống hội nghị truyền hình Cisco Room Kit Pro', category: 'Thiết bị văn phòng', department: 'Chi nhánh TP. Hồ Chí Minh', originalPrice: 360_000_000, accumulatedDepreciation: 90_000_000, depreciationMonths: 48, status: 'Đang sử dụng', assignedToId: employees[2].id, assignedTo: employees[2].name },
      { code: 'TS-IT-008', name: 'Laptop ThinkPad X1 Carbon Gen 12 (Dự phòng kho IT)', category: 'Thiết bị CNTT', department: 'Trung tâm Kho vận và Chuỗi cung ứng', originalPrice: 42_000_000, accumulatedDepreciation: 0, depreciationMonths: 36, status: 'Trong kho' },
    ];
    for (const a of assetList) {
      const key = randomUUID();
      const netVal = a.originalPrice - a.accumulatedDepreciation;
      const monthlyDeprec = Math.round(a.originalPrice / Math.max(1, a.depreciationMonths));
      await insertCol('asset_items', key, { ...a, netBookValue: netVal, purchaseDate: '2024-01-15' });
      await insertCol('asset_depreciations', `KH-${a.code}`, {
        assetKey: key,
        assetCode: a.code,
        assetName: a.name,
        category: a.category,
        department: a.department,
        originalCost: a.originalPrice,
        accumulatedDepreciation: a.accumulatedDepreciation,
        monthlyDeprec,
        netBookValue: netVal,
        lifeMonths: a.depreciationMonths,
        depreciatedMonths: Math.min(a.depreciationMonths, Math.round(a.accumulatedDepreciation / Math.max(1, monthlyDeprec))),
        lastDepreciatedPeriod: '2026-11',
        depreciationMethod: 'Đường thẳng',
        costAccount: 'Nợ 6421 (CP Quản lý CNTT)',
        assetAccount: 'Có 2141 (Hao mòn TSCĐ hữu hình)',
        startDate: '2024-02-01',
        status: 'Đang trích khấu hao',
        scheduleList: [],
      });
    }
    await insertCol('asset_allocations', 'CP-TS-2026-01', { code: 'CP-TS-2026-01', assetCode: 'TS-IT-006', assetName: 'MacBook Pro 16 M4 Max - Kỹ sư trưởng', employeeId: demoUserEmp.id, employeeName: demoUserEmp.name, department: demoUserEmp.dept, allocatedDate: '2026-03-01', status: 'Đang sử dụng' });
    await insertCol('asset_transfers', 'DC-TS-2026-01', { code: 'DC-TS-2026-01', assetCode: 'TS-IT-007', assetName: 'Hệ thống hội nghị truyền hình Cisco Room Kit Pro', fromDepartment: 'Trụ sở chính Hà Nội', toDepartment: 'Chi nhánh TP. Hồ Chí Minh', transferDate: '2026-05-10', status: 'Đã bàn giao' });
    await insertCol('asset_maintenances', 'BD-TS-2026-01', { code: 'BD-TS-2026-01', assetCode: 'TSCD-001', assetName: 'Dây chuyền lắp ráp thiết bị tự động SMT', scheduledDate: '2026-12-20', cost: 45_000_000, status: 'Đã lên lịch' });
    await insertCol('asset_repairs', 'SC-TS-2026-01', { code: 'SC-TS-2026-01', assetCode: 'TSCD-004', assetName: 'Hệ thống điều hòa trung tâm VRV', requesterId: employees[3].id, requester: employees[3].name, department: 'Trụ sở chính Hà Nội', cost: 18_500_000, status: 'Hoàn tất' });
    await insertCol('asset_audits', 'KK-TS-2026-01', { code: 'KK-TS-2026-01', title: 'Kiểm kê tài sản cố định cuối năm 2026', department: 'Toàn công ty', auditDate: '2026-12-10', matchedCount: 8, missingCount: 0, status: 'Đã hoàn thành' });
    await insertCol('asset_systems', 'LIC-M365-2026', { softwareName: 'Microsoft 365 Enterprise E3', vendor: 'Microsoft Corporation', productKey: 'M365-DVKIYO-2026-ENT', seatsAllocated: 21, seatsTotal: 30, billingCycle: 'Hàng năm', cost: 280_000_000, expiryDate: '2027-05-15', status: 'Còn hiệu lực' });
    await insertCol('asset_consumables', 'TH-2026-01', { code: 'TH-2026-01', name: 'Mực in Laser HP 89A chính hãng', unit: 'Hộp', quantity: 24, unitPrice: 1_850_000, minQuantity: 5, department: 'Phòng Hành chính Nhân sự', status: 'Còn hàng' });
    await insertCol('asset_materials', 'VT-2026-01', { code: 'VT-2026-01', name: 'Ổ cứng NVMe Enterprise 3.84TB dự phòng bảo hành', unit: 'Chiếc', quantity: 12, unitPrice: 18_500_000, status: 'Sẵn sàng' });
    await insertCol('asset_todos', 'CV-TS-01', { title: 'Hiệu chuẩn định kỳ cảm biến nhiệt phòng Server Hòa Lạc', assignee: demoUserEmp.name, dueDate: '2026-12-28', status: 'Đang thực hiện' });

    // 8e. Contracts (SQL table `contracts`)
    const contractRows = [
      { code: 'HDLD-2003/0002-CT', name: 'Hợp đồng lao động không xác định thời hạn - Kế toán trưởng', cat: 'labor', partyB: chiefAccountant.name, empCode: chiefAccountant.code, uid: chiefAccountant.id, pos: chiefAccountant.pos, dept: chiefAccountant.dept, start: '2003-06-01', end: 'Không thời hạn', salary: chiefAccountant.salary, val: 0, status: 'Còn hiệu lực' },
      { code: 'HDLD-2019/0013-CT', name: 'Hợp đồng lao động chính thức - Kỹ sư Phần mềm Senior', cat: 'labor', partyB: demoUserEmp.name, empCode: demoUserEmp.code, uid: demoUserEmp.id, pos: demoUserEmp.pos, dept: demoUserEmp.dept, start: '2019-03-01', end: 'Không thời hạn', salary: demoUserEmp.salary, val: 0, status: 'Còn hiệu lực' },
      { code: 'HDCP-2021/0006-ESOP', name: 'Hợp đồng quyền chọn cổ phần ESOP - CTO', cat: 'equity', partyB: employees[4].name, empCode: employees[4].code, uid: employees[4].id, pos: employees[4].pos, dept: employees[4].dept, start: '2021-05-15', end: '2028-05-15', salary: employees[4].salary, val: 0, status: 'Còn hiệu lực' },
      { code: 'HDDV-2026/01-IDC', name: 'Hợp đồng cung cấp hạ tầng máy chủ Viettel IDC', cat: 'service', partyB: customers[0].name, empCode: customers[0].code, uid: adminId, pos: 'Đối tác dịch vụ', dept: 'Khối Kinh doanh Doanh nghiệp', start: '2026-01-01', end: '2027-01-01', salary: 0, val: 13_500_000_000, status: 'Còn hiệu lực' },
      { code: 'HDDV-2026/02-HP', name: 'Hợp đồng triển khai hệ thống ERP Tập đoàn Hòa Phát', cat: 'service', partyB: customers[6].name, empCode: customers[6].code, uid: adminId, pos: 'Khách hàng B2B', dept: 'Khối Kinh doanh Doanh nghiệp', start: '2026-03-01', end: '2027-03-01', salary: 0, val: 6_200_000_000, status: 'Còn hiệu lực' },
      { code: 'NDA-2026/0020-TV', name: 'Hợp đồng thử việc và thỏa thuận bảo mật thông tin', cat: 'labor', partyB: employees[18].name, empCode: employees[18].code, uid: employees[18].id, pos: employees[18].pos, dept: employees[18].dept, start: '2026-11-01', end: '2027-01-01', salary: employees[18].salary, val: 0, status: 'Chờ ký' },
    ];
    for (const c of contractRows) {
      await db.prepare(
        `INSERT INTO contracts (
          id, code, name, contract_category, party_b_type, party_b_name, employee_code, employee_name, employee_user_id,
          contract_type, position, department, start_date, end_date, contract_value, salary, status,
          employee_sign_status, company_sign_status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(), c.code, c.name, c.cat, c.cat === 'service' ? 'organization' : 'employee', c.partyB, c.empCode, c.partyB, c.uid,
        c.name, c.pos, c.dept, c.start, c.end, String(c.val), String(c.salary), c.status,
        c.status === 'Còn hiệu lực' ? 'Đã ký' : 'Chưa ký', 'Đã ký', adminId, nowIso, nowIso
      );
    }

    // 8f. Attendance, Shifts, Leave, Overtime, HR History, Onboarding, Headcount, KPI, Insurance, Recruitment, Training
    await insertCol('attendance_shifts', 'CA-HC', { code: 'CA-HC', name: 'Ca Hành chính (08:00 - 17:30)', timeRange: '08:00 - 17:30', breakRange: '12:00 - 13:30', workUnits: 1, status: 'Đang áp dụng' });
    await insertCol('attendance_shifts', 'CA-NM1', { code: 'CA-NM1', name: 'Ca Sản xuất 1 Nhà máy Bắc Ninh (06:00 - 14:00)', timeRange: '06:00 - 14:00', breakRange: '10:30 - 11:00', workUnits: 1, status: 'Đang áp dụng' });
    await insertCol('attendance_shifts', 'CA-SOC', { code: 'CA-SOC', name: 'Ca Trực SOC 24/7 (14:00 - 22:00)', timeRange: '14:00 - 22:00', breakRange: '18:00 - 18:30', workUnits: 1, status: 'Đang áp dụng' });
    await insertCol('attendance_shift_assignments', 'PC-2026-12', { code: 'PC-2026-12', title: 'Phân ca Hành chính Tháng 12/2026', shiftCode: 'CA-HC', department: 'Toàn công ty', startDate: '2026-12-01', endDate: '2026-12-31', employeeCount: employees.length, status: 'Đang áp dụng' });
    await insertCol('attendance_leave_summary', `PN-2026-${demoUserEmp.code}`, { employeeId: demoUserEmp.id, employeeCode: demoUserEmp.code, employeeName: demoUserEmp.name, department: demoUserEmp.dept, year: 2026, entitlement: 14, used: 6, remaining: 8 });
    await insertCol('leave_requests', 'NP-2026-042', { code: 'NP-2026-042', employeeId: demoUserEmp.id, employeeName: demoUserEmp.name, department: demoUserEmp.dept, leaveType: 'Nghỉ phép năm', fromDate: '2026-12-24', toDate: '2026-12-25', days: 2, reason: 'Giải quyết việc gia đình cuối năm', status: 'Chờ duyệt' }, demoUserEmp.id);
    await insertCol('attendance_overtime', 'OT-2026-019', { code: 'OT-2026-019', employeeId: demoUserEmp.id, employeeName: demoUserEmp.name, department: demoUserEmp.dept, date: '2026-12-06', hours: 4, totalHours: 4, baseHourlyRate: 185_000, multiplier: 2, estimatedPay: 1_480_000, reason: 'Nâng cấp chuyển đổi hệ thống máy chủ khách hàng cuối tuần', status: 'Đã duyệt' }, demoUserEmp.id);
    await insertCol('attendance_timesheet_summary', `BCC-2026-11-${demoUserEmp.code}`, { period: '2026-11', employeeId: demoUserEmp.id, employeeCode: demoUserEmp.code, employeeName: demoUserEmp.name, department: demoUserEmp.dept, standardDays: 22, workedDays: 22, otHours: 8, leaveDays: 0, status: 'Đã khóa công' });
    await insertCol('hr_employee_history', 'BD-2023-001', { code: 'BD-2023-001', employeeId: chiefAccountant.id, employeeName: chiefAccountant.name, eventType: 'Kỷ niệm 20 năm cống hiến & Điều chỉnh bậc lương', effectiveDate: '2023-06-01', department: chiefAccountant.dept, position: chiefAccountant.pos, signer: adminName, status: 'Đã ban hành' });
    await insertCol('hr_onboarding_tasks', 'OB-2026-01', { code: 'OB-2026-01', employeeId: employees[18].id, employeeName: employees[18].name, department: employees[18].dept, progress: 75, mentorName: demoUserEmp.name, status: 'Đang hội nhập' });
    await insertCol('hr_headcount_quotas', 'DB-2026-RD', { department: 'Trung tâm Công nghệ và R&D', position: 'Kỹ sư Phần mềm Senior', year: 2026, quota: 12, current: 9, status: 'Đang tuyển thêm' });
    await insertCol('hr_performance_reviews', 'KPI-2026-Q3-01', { code: 'KPI-2026-Q3-01', period: '2026-Q3', employeeId: demoUserEmp.id, empCode: demoUserEmp.code, employeeName: demoUserEmp.name, department: demoUserEmp.dept, position: demoUserEmp.pos, evaluatorId: employees[4].id, evaluator: employees[4].name, managerScore: 94, grade: 'A (Tốt)', kpiBonus: 8_000_000, status: 'Đã hoàn tất đánh giá' });
    await insertCol('hr_job_openings', 'TD-2026-01', { code: 'TD-2026-01', title: 'Kiến trúc sư Hệ thống Cloud & Kubernetes', department: 'Trung tâm Công nghệ và R&D', quantity: 2, salaryRange: '45 - 65 triệu', deadline: '2027-01-31', status: 'Đang tuyển dụng' });
    await insertCol('hr_recruitment_candidates', 'UV-2026-01', { code: 'UV-2026-01', fullName: 'Nguyễn Minh Quân', email: 'quan.uv@demo.vn', phone: '0988112233', jobTitle: 'Kiến trúc sư Hệ thống Cloud & Kubernetes', stage: 'Phỏng vấn vòng 2', score: 88, status: 'Tiềm năng' });
    await insertCol('hr_training_courses', 'DT-2026-01', { code: 'DT-2026-01', title: 'Cập nhật Thông tư 99/2025/TT-BTC và Luật Thuế GTGT 48/2024', trainer: 'Big4 Việt Nam Academy', department: 'Phòng Tài chính Kế toán', participants: 8, startDate: '2026-02-15', status: 'Đã hoàn thành' });
    await insertCol('hr_rewards', 'KT-2026-23Y', { code: 'KT-2026-23Y', title: 'Giải thưởng Cống hiến 23 năm Thành lập Tập đoàn Đại Việt KIYO', employeeId: chiefAccountant.id, employeeName: chiefAccountant.name, amount: 30_000_000, date: '2026-05-15', status: 'Đã trao thưởng' });
    await insertCol('insurance_regimes', 'BH-2026-01', { code: 'BH-2026-01', employeeId: demoUserEmp.id, employeeName: demoUserEmp.name, socialInsuranceNo: '0119002389', salaryBasis: 28_000_000, rateCompany: 21.5, rateEmployee: 10.5, status: 'Đang tham gia' });
    await insertCol('business_travels', 'CT-2026-08', { code: 'CT-2026-08', employeeId: salesLead.id, employeeName: salesLead.name, department: salesLead.dept, destination: 'TP. Hồ Chí Minh & Đà Nẵng', fromDate: '2026-12-16', toDate: '2026-12-19', budget: 18_000_000, budgetEstimated: 18_000_000, advanceAmount: 10_000_000, purpose: 'Ký kết phụ lục gia hạn hợp đồng năm 2027 với khách hàng Miền Nam', status: 'Đã duyệt' });

    // 8g. Plans/OKRs, Tasks (SQL `tasks`), Documents (SQL `documents` + `doc_archives` + `doc_notes`), Workflows, Tickets, CRM Loyalty/Promotions
    await insertCol('plan_okrs', 'OKR-2026-01', { code: 'OKR-2026-01', title: 'Đạt doanh thu hợp nhất 250 tỷ VND cột mốc 23 năm thành lập', pillar: 'Tài chính', owner: adminName, progress: 92, startDate: '2026-01-01', endDate: '2026-12-31', status: 'Đang tiến triển tốt' });
    await insertCol('plan_okrs', 'OKR-2026-02', { code: 'OKR-2026-02', title: 'Chuyển đổi 100% hệ thống kế toán sang Thông tư 99/2025/TT-BTC', pillar: 'Vận hành', owner: chiefAccountant.name, progress: 100, startDate: '2026-01-01', endDate: '2026-06-30', status: 'Hoàn thành' });
    await insertCol('plan_items', 'KH-2026-Q4', { code: 'KH-2026-Q4', title: 'Kế hoạch quyết toán tài chính & kiểm kê toàn Tập đoàn Quý IV/2026', department: 'Phòng Tài chính Kế toán', progress: 80, status: 'Đang thực hiện' });

    const taskSpecs = [
      { code: 'CV-2026-001', proj: 'Trung tâm Dữ liệu Hòa Lạc', title: 'Hoàn thiện hồ sơ nghiệm thu GĐ1 Trung tâm Dữ liệu Hòa Lạc', status: 'Đang thực hiện', prio: 'Cao', assignee: demoUserEmp, due: '2026-12-25', prog: 75 },
      { code: 'CV-2026-002', proj: 'Khóa sổ tài chính 2026', title: 'Đối chiếu công nợ 3 bên với 10 khách hàng chiến lược trước khóa sổ 2026', status: 'Đang thực hiện', prio: 'Khẩn cấp', assignee: chiefAccountant, due: '2026-12-20', prog: 60 },
      { code: 'CV-2026-003', proj: 'Kiểm kê tài sản 2026', title: 'Kiểm tra danh mục tài sản cố định & khấu hao tháng 12/2026', status: 'Chưa bắt đầu', prio: 'Trung bình', assignee: employees[6], due: '2026-12-28', prog: 20 },
      { code: 'CV-2026-004', proj: 'Dự án Tập đoàn Hòa Phát', title: 'Bàn giao 14 bộ lưu điện APC 10kVA cho Tập đoàn Hòa Phát', status: 'Hoàn thành', prio: 'Cao', assignee: warehouseLead, due: '2026-12-10', prog: 100 },
    ];
    for (const t of taskSpecs) {
      await db.prepare(
        `INSERT INTO tasks (
          id, code, title, description, project_name, assignee_id, created_by, priority, due_date, progress, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(randomUUID(), t.code, t.title, t.title, t.proj, t.assignee.id, adminId, t.prio, t.due, t.prog, t.status, nowIso, nowIso);
    }

    await insertCol('doc_archives', 'CV-2026/23-BGĐ', { code: 'CV-2026/23-BGĐ', docType: 'Quyết định nội bộ', subject: 'Quyết định ban hành Quy chế Tài chính theo Thông tư 99/2025/TT-BTC', issuer: 'Hội đồng Quản trị Đại Việt KIYO', signer: adminName, signerPosition: 'Chủ tịch HĐQT kiêm TGĐ', issueDate: '2026-01-05', receiverOrAuthor: 'Phòng Tài chính Kế toán', pageCount: 28, status: 'Đang hiệu lực' });
    await insertCol('doc_notes', 'CD-2026-01', { code: 'CD-2026-01', title: 'Chỉ đạo chuẩn bị lễ tổng kết 23 năm và kế hoạch ngân sách 2027', assignedToDept: 'Phòng Hành chính Nhân sự', deadline: '2026-12-26', status: 'Đang triển khai' });

    await insertCol('workflow_requests', 'DX-2026-018', { code: 'DX-2026-018', title: 'Đề xuất phê duyệt hạn mức tín dụng 2027 tại Vietcombank', type: 'Tài chính', requesterId: chiefAccountant.id, requester: chiefAccountant.name, department: chiefAccountant.dept, amount: 30_000_000_000, submittedDate: '2026-12-08', status: 'Chờ phê duyệt' });
    await insertCol('workflow_requests', 'DX-2026-019', { code: 'DX-2026-019', title: 'Đề xuất thưởng Tết Dương lịch 2027 toàn Tập đoàn', type: 'Nhân sự', requesterId: employees[3].id, requester: employees[3].name, department: employees[3].dept, amount: 850_000_000, submittedDate: '2026-12-11', status: 'Chờ phê duyệt' });

    await insertCol('tickets', 'TK-2026-102', { code: 'TK-2026-102', title: 'Cấp quyền truy cập VPN cho kỹ sư triển khai tại Nhà máy Bắc Ninh', category: 'Hạ tầng IT', priority: 'Cao', requesterId: demoUserEmp.id, requesterName: demoUserEmp.name, department: demoUserEmp.dept, status: 'Đang xử lý', createdAt: nowIso }, demoUserEmp.id);
    await insertCol('crm_sales_targets', 'MT-2026-KD', { code: 'MT-2026-KD', period: '2026', department: 'Khối Kinh doanh Doanh nghiệp', targetAmount: 250_000_000_000, achievedAmount: 231_400_000_000, status: 'Đang chạy nước rút' });
    await insertCol('crm_supplier_evaluations', 'DG-NCC-2026-01', { code: 'DG-NCC-2026-01', supplierId: suppliers[0].key, supplierName: suppliers[0].name, period: '2026-Q3', qualityScore: 95, deliveryScore: 92, priceScore: 88, totalScore: 92, tier: 'Hạng A (Xuất sắc)' });
    await insertCol('crm_commission_policies', 'CS-HH-2026', { code: 'CS-HH-2026', name: 'Chính sách hoa hồng Kinh doanh B2B & Dự án Hạ tầng 2026', ratePct: 2.5, status: 'Đang áp dụng' });
    await insertCol('crm_payment_terms', 'DK-TT-30', { code: 'NET30', name: 'Thanh toán trong 30 ngày kể từ ngày xuất hóa đơn GTGT', days: 30, status: 'Đang áp dụng' });

    // 8h. Sample Files in `file_nodes` + real disk files (strict <uuid>.bin storage_key format)
    const sampleDocName = 'Ho_so_nang_luc_DaiViet_KIYO_23nam.txt';
    const sampleStorageKey = `${randomUUID()}.bin`;
    const sampleDocPath = path.join(FILES_DIR, sampleStorageKey);
    const sampleDocContent = 'CÔNG TY CỔ PHẦN TẬP ĐOÀN CÔNG NGHỆ VÀ THƯƠNG MẠI ĐẠI VIỆT KIYO\nThành lập: 15/05/2003 (23 năm phát triển)\nMST: 0101389456 | Vốn điều lệ: 120 tỷ VND\nChế độ kế toán: Thông tư 99/2025/TT-BTC\n';
    writeFileSync(sampleDocPath, sampleDocContent, 'utf8');
    const rootFolderId = randomUUID();
    await db.prepare(
      'INSERT INTO file_nodes (id, parent_id, employee_id, owner_id, name, node_type, mime_type, size, storage_key, origin_module, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(rootFolderId, null, adminId, adminId, 'Hồ sơ Tập đoàn Đại Việt KIYO (2003-2026)', 'dir', '', 0, null, 'files', nowIso, nowIso);
    await db.prepare(
      'INSERT INTO file_nodes (id, parent_id, employee_id, owner_id, name, node_type, mime_type, size, storage_key, origin_module, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(randomUUID(), rootFolderId, adminId, adminId, sampleDocName, 'file', 'text/plain', Buffer.byteLength(sampleDocContent, 'utf8'), sampleStorageKey, 'files', nowIso, nowIso);

    // 9. Verify global ledger integrity === 0 errors!
    const { data: integrity } = await apiReq(apiBase, '/admin/integrity', { token });
    const errCount = Number(integrity?.summary?.errors || 0);
    console.log(`[seed-23y] Integrity check (${USE_PG ? 'PostgreSQL' : 'SQLite'}): errors=${errCount}, warnings=${integrity?.summary?.warnings || 0}`);
    if (errCount > 0) {
      console.error('[seed-23y] Integrity errors:', JSON.stringify(integrity.checks.filter((c) => c.status === 'error'), null, 2));
      process.exitCode = 1;
    } else {
      console.log(`[seed-23y] SUCCESS: 23-year demo company seeded cleanly (${employees.length + 1} users, ${banks.length} banks, ${customers.length} customers, ${suppliers.length} suppliers, ${skus.length} SKUs, 0 integrity errors).`);
    }
  } finally {
    try { apiProc.kill('SIGTERM'); } catch {}
    await delay(300);
  }
}

main().catch((err) => {
  console.error('[seed-23y] FATAL:', err);
  process.exit(1);
});
