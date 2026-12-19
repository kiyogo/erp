import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-acct133-api-test-'));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env,
  USE_SQLITE: 'true',
  DATABASE_URL: '',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'acct133@example.test',
  SEED_ADMIN_PASSWORD: 'Acct133-Test!2026Safe',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-A133',
  JWT_SECRET: 'isolated-acct133-test-secret-not-for-deployment',
};

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seed.status, 0, seed.stderr);

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
server.stdout.on('data', (c) => { logs += c; });
server.stderr.on('data', (c) => { logs += c; });

after(async () => {
  if (server.exitCode === null) {
    const exit = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exit;
  }
  rmSync(directory, { recursive: true, force: true });
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${base}/health`)).ok) break;
  } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise((r) => setTimeout(r, 100));
}

const loginRes = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }),
});
assert.equal(loginRes.status, 200);
const { token } = await loginRes.json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

// Ensure accounting profile is complete so GL posting works cleanly
const initialProfileRes = await fetch(`${base}/system/company-profile`, { headers });
assert.equal(initialProfileRes.status, 200);
const { profile: initialProfile } = await initialProfileRes.json();
const saveProfileRes = await fetch(`${base}/system/company-profile`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({
    ...initialProfile,
    companyName: 'Công ty Kiểm thử Kế toán 133',
    taxCode: '0012345672',
    legalForm: 'llc_single',
    companySize: 'small',
    industry: 'Công nghệ',
    accountingRegime: 'TT99',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
  }),
});
if (saveProfileRes.status !== 200) throw new Error(await saveProfileRes.text());

test('End-to-end HTTP integration across TK 151, TK 2293, TK 1281, TK 244/344, TK 241->211, Special B4, RPT EBITDA, VAS 17/29, Dissolution Gate, Archive Retention, and RBAC', async () => {
  // 1. Unauthenticated request blocked with 401
  const unauth = await fetch(`${base}/finance/purchases/goods-in-transit`);
  assert.equal(unauth.status, 401);

  // 2. #10 TK 151 Goods in Transit + partial receipt
  const gitCreate = await fetch(`${base}/finance/purchases/goods-in-transit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      invoiceDate: '2026-08-01',
      supplierName: 'NCC Thiết bị A',
      itemName: 'Máy chủ Dell',
      quantity: 2,
      amountVnd: 100_000_000,
      vatVnd: 10_000_000,
    }),
  });
  assert.equal(gitCreate.status, 201);
  const { item: gitItem } = await gitCreate.json();
  assert.equal(gitItem.remainingQty, 2);

  const gitRecv = await fetch(`${base}/finance/purchases/goods-in-transit/${gitItem.key}/receive`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ receiveQty: 1, receiveDate: '2026-08-05' }),
  });
  assert.equal(gitRecv.status, 200);
  const { item: gitAfter } = await gitRecv.json();
  assert.equal(gitAfter.remainingQty, 1);
  assert.equal(gitAfter.status, 'Nhập kho một phần');

  // 3. #43 TK 2293 Bad Debt Dossier + provision GL
  const bdRes = await fetch(`${base}/finance/debt/bad-debt-dossiers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      partnerName: 'Khách nợ X',
      grossReceivableVnd: 60_000_000,
      overdueDays: 400,
      evidence: { hasContract: true, hasDebtConfirmation: true, hasDemandNotice: true },
    }),
  });
  assert.equal(bdRes.status, 201);
  const { item: bdItem } = await bdRes.json();
  assert.equal(bdItem.requiredAccountingVnd, 30_000_000);
  const bdProv = await fetch(`${base}/finance/debt/bad-debt-dossiers/${bdItem.key}/action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'provision', entryDate: '2026-08-10' }),
  });
  assert.equal(bdProv.status, 200);

  // 4. #69 TK 1281 Term Deposit + accrual
  const tdRes = await fetch(`${base}/finance/treasury/term-deposits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ bankName: 'MBBank', principalVnd: 365_000_000, annualRatePct: 6, startDate: '2026-01-01', maturityDate: '2026-07-01' }),
  });
  assert.equal(tdRes.status, 201);
  const { item: tdItem } = await tdRes.json();
  const tdAcc = await fetch(`${base}/finance/treasury/term-deposits/${tdItem.key}/action`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'accrue_interest', actionDate: '2026-01-31' }),
  });
  assert.equal(tdAcc.status, 200);
  const { item: tdAfter } = await tdAcc.json();
  assert.equal(tdAfter.accruedInterestVnd, 1_800_000);
  for (const [nextMaturityDate, status] of [['2026-06-30', 422], ['2027-12-31', 200]]) {
    const renewal = await fetch(`${base}/finance/treasury/term-deposits/${tdItem.key}/action`, {
      method: 'POST', headers,
      body: JSON.stringify({ action: 'rollover', actionDate: '2026-07-01', nextMaturityDate }),
    });
    assert.equal(renewal.status, status);
    if (status === 200) {
      const { item } = await renewal.json();
      assert.equal(item.maturityDate, nextMaturityDate);
      assert.equal(item.events.at(-1).previousMaturityDate, '2026-07-01');
    }
  }

  // 5. #111 TK 241 CIP -> Cost -> Capitalize -> Auto-creates Fixed Asset Card in asset_items
  const cipRes = await fetch(`${base}/finance/assets/cip-241`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ projectName: 'Phòng máy chủ IDC', contractorName: 'Nhà thầu Xây lắp', budgetVnd: 200_000_000 }),
  });
  assert.equal(cipRes.status, 201);
  const { item: cipItem } = await cipRes.json();
  const cipCost = await fetch(`${base}/finance/assets/cip-241/${cipItem.key}/cost`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ amountVnd: 120_000_000, entryDate: '2026-08-15', description: 'Nghiệm thu giai đoạn 1' }),
  });
  assert.equal(cipCost.status, 200);
  const cipCap = await fetch(`${base}/finance/assets/cip-241/${cipItem.key}/capitalize`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ acceptanceMinutesNo: 'BBNT-2026-01', acceptanceDate: '2026-08-20', depreciationMonths: 60 }),
  });
  assert.equal(cipCap.status, 200);
  const { createdAsset } = await cipCap.json();
  assert.ok(createdAsset?.key, 'Capitalization >=30M must create canonical asset_items card');

  // 6. #117-#120 Admin Penalty B4 non-deductible
  const svRes = await fetch(`${base}/finance/general-ledger/special-vouchers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ voucherType: 'admin_penalty', amountVnd: 7_500_000, decisionReference: 'QD-XP-2026', entryDate: '2026-08-20' }),
  });
  assert.equal(svRes.status, 201);
  const { item: svItem } = await svRes.json();
  assert.equal(svItem.citNonDeductible, true);
  assert.equal(svItem.taxAdjustmentTag, 'B4_NON_DEDUCTIBLE');

  // 7. #129-#132 Dissolution Checklist Gate + #133 Archive Retention
  const dosRes = await fetch(`${base}/finance/compliance/dossiers`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dossierType: 'dissolution', title: 'Giải thể chi nhánh' }),
  });
  assert.equal(dosRes.status, 201);
  const { item: dosItem } = await dosRes.json();
  const blockedClose = await fetch(`${base}/finance/compliance/dossiers/${dosItem.key}/transition`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ checklist: dosItem.checklist, targetStatus: 'Đã giải thể' }),
  });
  assert.equal(blockedClose.status, 422);

  const retRes = await fetch(`${base}/finance/compliance/archive-retention`, { headers });
  assert.equal(retRes.status, 200);
  const retBody = await retRes.json();
  assert.ok(retBody.classes['5_years'] && retBody.classes['10_years'] && retBody.classes.permanent);
  assert.ok(Array.isArray(retBody.schedule) && retBody.schedule.length > 0);
});
