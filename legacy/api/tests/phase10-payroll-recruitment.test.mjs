import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { getFreePort, startEphemeralPostgres } from './helpers/ephemeral-postgres.mjs';

const DB_MODE = process.env.PHASE10_DB_MODE === 'postgres' ? 'postgres' : 'sqlite';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), `kiyovn-phase10-w5-${DB_MODE}-`));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-w5.sqlite');

let ephemeralPg = null;
let pgAdmin = null;
let pgDbName = '';

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase10-w5-isolated-test-key-0123456789abcdef',
  JWT_SECRET: 'phase10-w5-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'phase10w5admin@example.test',
  SEED_ADMIN_PASSWORD: 'Phase10W5Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-P10W5',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

if (DB_MODE === 'postgres') {
  ephemeralPg = await startEphemeralPostgres();
  pgDbName = `kiyovn_p10w5_${randomUUID().replaceAll('-', '').slice(0, 14)}`;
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
  delete env.DATABASE_URL;
  delete env.PGHOST;
  delete env.PGPORT;
  delete env.PGUSER;
  delete env.PGPASSWORD;
  delete env.PGDATABASE;
}

const seedResult = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seedResult.status, 0, `seed failed:\n${seedResult.stdout}\n${seedResult.stderr}`);

const apiProc = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let apiLogs = '';
apiProc.stdout.on('data', (chunk) => { apiLogs += chunk.toString(); });
apiProc.stderr.on('data', (chunk) => { apiLogs += chunk.toString(); });

const baseUrl = `http://127.0.0.1:${apiPort}/api`;

async function waitForApi() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API failed to start:\n${apiLogs}`);
}
await waitForApi();

after(async () => {
  apiProc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 250));
  if (pgAdmin) {
    try {
      await pgAdmin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1`, [pgDbName]);
      await pgAdmin.query(`DROP DATABASE IF EXISTS "${pgDbName}"`);
    } catch { /* ignore */ }
    await pgAdmin.end();
  }
  if (ephemeralPg) await ephemeralPg.stop();
  rmSync(tempDir, { recursive: true, force: true });
});

async function api(route, { method = 'GET', token = '', body = null, headers = {} } = {}) {
  const reqHeaders = { 'Content-Type': 'application/json', ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

test(`Phase 10 Wave 5 (${DB_MODE}): Independent spreadsheet payroll & BHXH legal verification`, async () => {
  const { calculatePayslip, payrollParameters, workdayPay, validatePayrollReadiness } = await import('../payrollRules.mjs');
  const { validateInsuranceIntervals } = await import('../insuranceRules.mjs');

  const params2026 = payrollParameters('2026-07', 'I');
  assert.equal(params2026.baseSalaryReference, 2_530_000);
  assert.equal(params2026.socialHealthCap, 50_600_000);
  assert.equal(params2026.regionalMinimumWage, 5_310_000);
  assert.equal(params2026.pit.personalDeduction, 15_500_000);
  assert.ok(Array.isArray(params2026.legalReferences) && params2026.legalReferences.length >= 4);
  assert.ok(params2026.legalReferences.every((r) => r.officialUrl && r.clause && r.scope));

  const slipVN = calculatePayslip({
    period: '2026-07',
    region: 'I',
    baseSalary: 30_000_000,
    allowance: 2_000_000,
    bonus: 0,
    overtimePay: 0,
    exemptIncome: 0,
    insuranceSalary: 30_000_000,
    dependents: 1,
    includeUnionFee: true,
  });
  assert.equal(slipVN.gross, 32_000_000);
  assert.equal(slipVN.employeeInsurance.total, 3_150_000);
  assert.equal(slipVN.employerInsurance.unionFee, 600_000);
  assert.equal(slipVN.employerTotalCost, 32_000_000 + 6_450_000 + 600_000);
  assert.equal(slipVN.taxableIncome, 7_150_000);
  assert.equal(slipVN.tax, 357_500);
  assert.equal(slipVN.netSalary, 28_492_500);
  assert.ok(slipVN.formulaLines.some((l) => l.code === 'COMP_KPCD' && l.amount === 600_000));

  const slipForeign = calculatePayslip({
    period: '2026-07',
    region: 'I',
    baseSalary: 60_000_000,
    insuranceSalary: 60_000_000,
    unemploymentInsured: false,
    residency: 'non_resident',
  });
  assert.equal(slipForeign.socialHealthBase, 50_600_000);
  assert.equal(slipForeign.unemploymentBase, 0);
  assert.equal(slipForeign.employeeInsurance.unemployment, 0);
  assert.equal(slipForeign.tax, 12_000_000);

  const p2025 = payrollParameters('2025-12', 'I');
  const p2026Jan = payrollParameters('2026-01', 'I');
  assert.equal(p2025.pit.personalDeduction, 11_000_000);
  assert.equal(p2026Jan.pit.personalDeduction, 15_500_000);

  const work = workdayPay({ baseSalary: 22_000_000, standardDays: 22, payDays: 11, otNightHoursWeekday: 4 });
  assert.equal(work.proratedBase, 11_000_000);
  assert.equal(work.hourlyWage, 125_000);
  assert.equal(work.overtime.pay, 1_000_000);
  assert.equal(work.overtime.exempt, 500_000);

  const notReady = validatePayrollReadiness({ period: '2026-07', region: 'I', employee: { id: 'e1', salaryBase: 0 }, basis: 'attendance', timesheet: null });
  assert.equal(notReady.ready, false);
  assert.ok(notReady.missingFields.includes('baseSalary'));
  assert.ok(notReady.missingFields.includes('lockedTimesheet'));

  const existing = [{ key: 'i1', employeeId: 'emp-1', startDate: '2026-01-01', endDate: '2026-06-30', status: 'Đang tham gia' }];
  assert.equal(validateInsuranceIntervals(existing, { key: 'i2', employeeId: 'emp-1', startDate: '2026-07-01', endDate: '' }).valid, true);
  assert.equal(validateInsuranceIntervals(existing, { key: 'i3', employeeId: 'emp-1', startDate: '2026-06-15', endDate: '' }).valid, false);
});

test(`Phase 10 Wave 5 (${DB_MODE}): API Payroll legal params, BHXH interval guard & Recruitment/ATS flows`, async () => {
  const login = await api('/auth/login', {
    method: 'POST',
    body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const token = login.data.token;
  assert.ok(token);

  // 1. Legal parameters API
  const legalRes = await api('/finance/payroll/legal-parameters?period=2026-07&region=I', { token });
  assert.equal(legalRes.status, 200);
  assert.equal(legalRes.data.data.socialHealthCap, 50_600_000);
  assert.ok(legalRes.data.data.legalReferences.length >= 4);

  // 2. Insurance interval overlap guard via API
  const ins1 = await api('/collections/insurance_labor', {
    method: 'POST',
    token,
    body: { record: { key: 'ins-emp1-a', employeeId: 'emp-overlap-test', empCode: 'NV-OV1', fullName: 'Nguyễn Văn A', startDate: '2026-01-01', endDate: '2026-06-30', salaryBase: 10_000_000, status: 'Đang tham gia' } },
  });
  assert.ok([200, 201].includes(ins1.status), `ins1 failed: ${JSON.stringify(ins1.data)}`);
  const insOverlap = await api('/collections/insurance_labor', {
    method: 'POST',
    token,
    body: { record: { key: 'ins-emp1-b', employeeId: 'emp-overlap-test', empCode: 'NV-OV1', fullName: 'Nguyễn Văn A', startDate: '2026-06-15', endDate: '', salaryBase: 12_000_000, status: 'Đang tham gia' } },
  });
  assert.equal(insOverlap.status, 409, `Expected 409 on overlap, got ${insOverlap.status}: ${JSON.stringify(insOverlap.data)}`);

  // 3. Recruitment: 2 jobs, same applicant applies to both, interview conflict, mock ATS sync, idempotent transfer-to-employee
  const job1 = await api('/collections/hr_job_openings', {
    method: 'POST',
    token,
    body: { record: { key: 'job-dev-1', jobCode: 'TD-DEV-01', title: 'Kỹ sư Phần mềm', department: 'Phòng CNTT', level: 'Senior', headcountNeeded: 2, deadline: '2027-12-31', status: 'Đang tuyển dụng' } },
  });
  assert.ok([200, 201].includes(job1.status));
  const job2 = await api('/collections/hr_job_openings', {
    method: 'POST',
    token,
    body: { record: { key: 'job-qa-1', jobCode: 'TD-QA-01', title: 'Kỹ sư Kiểm thử', department: 'Phòng CNTT', level: 'Junior', headcountNeeded: 1, deadline: '2027-12-31', status: 'Đang tuyển dụng' } },
  });
  assert.ok([200, 201].includes(job2.status));

  const cand1 = await api('/collections/hr_recruitment_candidates', {
    method: 'POST',
    token,
    body: {
      record: {
        key: 'cand-multi-1', jobKey: 'job-dev-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test',
        phone: '0912345678', source: 'Website', appliedAt: '2026-12-01', status: 'applied', dataConsent: true,
      },
    },
  });
  assert.ok([200, 201].includes(cand1.status), `cand1 failed: ${JSON.stringify(cand1.data)}`);
  const cand2 = await api('/collections/hr_recruitment_candidates', {
    method: 'POST',
    token,
    body: {
      record: {
        key: 'cand-multi-2', jobKey: 'job-qa-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test',
        phone: '0912345678', source: 'Website', appliedAt: '2026-12-02', status: 'applied', dataConsent: true,
      },
    },
  });
  assert.ok([200, 201].includes(cand2.status), `cand2 failed: ${JSON.stringify(cand2.data)}`);

  const applicantsRes = await api('/hr/recruitment/applicants', { token });
  assert.equal(applicantsRes.status, 200);
  const master = applicantsRes.data.data.find((a) => a.email === 'khoi.tran@example.test');
  assert.ok(master);

  await api('/collections/hr_recruitment_candidates/cand-multi-1', {
    method: 'PATCH',
    token,
    body: { patch: { key: 'cand-multi-1', jobKey: 'job-dev-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test', phone: '0912345678', appliedAt: '2026-12-01', status: 'screening', dataConsent: true } },
  });
  const iv1 = await api('/collections/hr_recruitment_candidates/cand-multi-1', {
    method: 'PATCH',
    token,
    body: {
      patch: {
        key: 'cand-multi-1', jobKey: 'job-dev-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test', phone: '0912345678',
        appliedAt: '2026-12-01', status: 'interview', interviewAt: '2026-12-20T09:00', interviewer: 'Lê Trưởng Phòng', interviewRoom: 'Phòng họp A1', dataConsent: true,
      },
    },
  });
  assert.equal(iv1.status, 200, `iv1 failed: ${JSON.stringify(iv1.data)}`);

  const conflictRes = await api('/hr/recruitment/interviews/check-conflict', {
    method: 'POST',
    token,
    body: { interviewAt: '2026-12-20T09:30', roomName: 'Phòng họp A1', interviewer: 'Người khác', excludeCandidateKey: 'cand-multi-2' },
  });
  assert.equal(conflictRes.status, 200);
  assert.equal(conflictRes.data.data.hasConflict, true);

  const connRes = await api('/hr/recruitment/ats-connections', {
    method: 'POST',
    token,
    body: { providerCode: 'mock_ats', providerName: 'Mock ATS Local', mode: 'mock', defaultJobKey: 'job-dev-1' },
  });
  assert.equal(connRes.status, 201);
  const connId = connRes.data.data.id;
  const sync1 = await api(`/hr/recruitment/ats-connections/${connId}/sync`, {
    method: 'POST',
    token,
    body: {
      mockItems: [{
        externalApplicationId: 'EXT-APP-100', externalCandidateId: 'EXT-C-100', externalJobId: 'job-dev-1',
        name: 'Phạm Thảo Vy', email: 'vy.pham@example.test', phone: '0988777666',
      }],
    },
  });
  assert.equal(sync1.status, 200);
  assert.equal(sync1.data.data.mode, 'mock');
  assert.equal(sync1.data.data.importedCount, 1);

  const sync2 = await api(`/hr/recruitment/ats-connections/${connId}/sync`, {
    method: 'POST',
    token,
    body: {
      mockItems: [{
        externalApplicationId: 'EXT-APP-100', externalCandidateId: 'EXT-C-100', externalJobId: 'job-dev-1',
        name: 'Phạm Thảo Vy', email: 'vy.pham@example.test', phone: '0988777666',
      }],
    },
  });
  assert.equal(sync2.status, 200);
  assert.equal(sync2.data.data.importedCount, 0);
  assert.equal(sync2.data.data.duplicateCount, 1);

  const logsRes = await api(`/hr/recruitment/ats-connections/${connId}/logs`, { token });
  assert.equal(logsRes.status, 200);
  assert.equal(logsRes.data.data.length, 2);

  await api('/collections/hr_recruitment_candidates/cand-multi-1', {
    method: 'PATCH',
    token,
    body: {
      patch: {
        key: 'cand-multi-1', jobKey: 'job-dev-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test', phone: '0912345678',
        appliedAt: '2026-12-01', status: 'offer', interviewAt: '2026-12-20T09:00', interviewer: 'Lê Trưởng Phòng',
        offerDate: '2026-12-21', offerSalary: 25_000_000, workRegion: 'I', dataConsent: true,
      },
    },
  });
  const hiredRes = await api('/collections/hr_recruitment_candidates/cand-multi-1', {
    method: 'PATCH',
    token,
    body: {
      patch: {
        key: 'cand-multi-1', jobKey: 'job-dev-1', name: 'Trần Minh Khôi', email: 'khoi.tran@example.test', phone: '0912345678',
        appliedAt: '2026-12-01', status: 'hired', interviewAt: '2026-12-20T09:00', interviewer: 'Lê Trưởng Phòng',
        offerDate: '2026-12-21', hiredDate: '2027-02-01', offerSalary: 25_000_000, workRegion: 'I', dataConsent: true,
      },
    },
  });
  assert.equal(hiredRes.status, 200, `hired failed: ${JSON.stringify(hiredRes.data)}`);

  const transfer1 = await api('/hr/recruitment/candidates/cand-multi-1/transfer-to-employee', {
    method: 'POST',
    token,
    body: { joinDate: '2027-02-01', department: 'Phòng CNTT', position: 'Kỹ sư Phần mềm', salaryBase: 25_000_000 },
  });
  assert.equal(transfer1.status, 201, `transfer1 failed: ${JSON.stringify(transfer1.data)}`);
  assert.equal(transfer1.data.data.isActive, false);
  assert.equal(transfer1.data.data.employmentStatus, 'Chờ nhận việc');
  assert.equal(transfer1.data.data.effectiveAccessDeferred, true);

  const transfer2 = await api('/hr/recruitment/candidates/cand-multi-1/transfer-to-employee', {
    method: 'POST',
    token,
    body: { joinDate: '2027-02-01' },
  });
  assert.equal(transfer2.status, 409);

  const purgeRes = await api(`/hr/recruitment/applicants/${master.id}/purge`, {
    method: 'POST',
    token,
    body: { reason: 'Yêu cầu xóa dữ liệu cá nhân theo chính sách' },
  });
  assert.equal(purgeRes.status, 200);
  const applicantsAfter = await api('/hr/recruitment/applicants', { token });
  assert.equal(applicantsAfter.data.data.some((a) => a.id === master.id), false);
});
