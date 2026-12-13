import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-cash-int-test-'));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));

// Local mock external web API to test pull sync
const mockWebServer = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer mock-ext-pull-token') {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Unauthorized' }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    transactions: [
      {
        externalTxId: 'PULL-TX-9001',
        orderCode: 'ORDPULL9001',
        direction: 'in',
        amount: 330000,
        occurredAt: '2026-12-12T09:15:00+07:00',
        customerName: 'Phạm Quốc Huy',
        serviceName: 'Dịch vụ lưu trữ tháng 12',
        status: 'paid',
      },
    ],
  }));
});
await new Promise((resolve) => mockWebServer.listen(0, '127.0.0.1', resolve));
const mockPort = mockWebServer.address().port;

const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env,
  USE_SQLITE: 'true',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'cash-int.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'cashadmin@example.test',
  SEED_ADMIN_PASSWORD: 'Cash-Admin-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'CASH-ADMIN',
  JWT_SECRET: 'isolated-cash-int-test-secret',
  ALLOW_PRIVATE_INTEGRATION_PULL: '1',
};

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });
after(async () => {
  await new Promise((resolve) => mockWebServer.close(resolve));
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i += 1) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

const loginRes = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }),
});
assert.equal(loginRes.status, 200);
const loginBody = await loginRes.json();
const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${loginBody.access_token || loginBody.token}` };

async function req(route, method = 'GET', payload, expected = 200, headers = adminHeaders) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  assert.equal(res.status, expected, `${method} ${route} -> ${res.status}: ${text}`);
  return json;
}

let bankAccountId = '';
let integrationId = '';
let integrationApiKey = '';

test('1. Setup bank account and create web integration with 1-time API key', async () => {
  const existingProfile = (await req('/system/company-profile')).profile || {};
  await req('/system/company-profile', 'PUT', {
    ...existingProfile,
    companyName: 'Công ty TNHH Kiểm thử Thu chi',
    taxCode: '0012345672',
    legalForm: 'llc_single',
    companySize: 'small',
    industry: 'Công nghệ thông tin',
    accountingRegime: 'TT99',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
  });
  await req('/finance/chart-of-accounts/templates/import', 'POST', {}, 201);

  const bankCreated = await req('/finance/bank-accounts', 'POST', {
    bankName: 'MBBank',
    accountNumber: '6666888899',
    accountHolder: 'CONG TY TEST',
    legalEntity: 'CONG TY TEST',
    currency: 'VND',
    balance: 1000000,
    ledgerAccountCode: '112',
    status: 'Đang hoạt động',
    provider: 'manual',
  }, 201);
  bankAccountId = bankCreated.account?.key || bankCreated.account?.id || bankCreated.data?.id || bankCreated.id;
  assert.ok(bankAccountId, 'Expected created bank account id');

  const created = await req('/finance/cash/integrations', 'POST', {
    code: 'shop-ban-hang',
    name: 'Web bán hàng mẫu',
    websiteUrl: 'https://shop.example.com',
    pullUrl: `http://127.0.0.1:${mockPort}/transactions`,
    pullAuthHeader: 'Bearer mock-ext-pull-token',
    paymentCodePrefixes: ['ORDSHOP', 'ORDPULL'],
    defaultBankAccountId: bankAccountId,
    defaultIncomeCategory: 'Thu bán hàng qua web tích hợp',
    defaultIncomeCreditAccount: '131',
    descriptionTemplate: '{{category}} - {{customerName}} ({{orderCode}})',
    autoPostToCash: false,
    skipEinvoiceDraft: false,
  }, 201);

  integrationId = created.integration.id;
  integrationApiKey = created.apiKey;
  assert.ok(integrationId);
  assert.ok(integrationApiKey.startsWith('kwb_live_'));

  // Reject unauthenticated and invalid key on external API
  await req('/cash-integrations/external/health', 'GET', undefined, 401, {});
  await req('/cash-integrations/external/health', 'GET', undefined, 401, { Authorization: 'Bearer wrong-key' });

  // Accept valid Bearer API key
  const health = await req('/cash-integrations/external/health', 'GET', undefined, 200, {
    Authorization: `Bearer ${integrationApiKey}`,
  });
  assert.equal(health.ok, true);
  assert.equal(health.integration.code, 'shop-ban-hang');
});

test('2. External web pushes transactions and missing bank statement alerts flag both web and manual bank cash vouchers', async () => {
  const extHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${integrationApiKey}` };
  const pushed = await req('/cash-integrations/external/transactions', 'POST', {
    transactions: [
      {
        externalTxId: 'EXT-1001',
        orderCode: 'ORDSHOP1001',
        direction: 'in',
        amount: 250000,
        occurredAt: '2026-12-10T10:00:00+07:00',
        customerName: 'Trần Minh Tuấn',
        customerContact: 'tuan@example.com',
        serviceName: 'Gói Cloud Pro',
        bankAccountNumber: '6666888899',
        status: 'paid',
      },
      {
        externalTxId: 'EXT-1002',
        orderCode: 'ORDSHOP1002',
        direction: 'in',
        amount: 120000,
        occurredAt: '2026-12-11T14:30:00+07:00',
        customerName: 'Lê Thị Mai',
        serviceName: 'Gia hạn dịch vụ',
        bankAccountNumber: '6666888899',
        status: 'paid',
      },
    ],
  }, 200, extHeaders);
  assert.equal(pushed.imported, 2);
  assert.equal(pushed.updated, 0);

  // Idempotent re-push updates existing instead of duplicating
  const repushed = await req('/cash-integrations/external/transactions', 'POST', {
    transactions: [
      {
        externalTxId: 'EXT-1001',
        orderCode: 'ORDSHOP1001',
        direction: 'in',
        amount: 250000,
        occurredAt: '2026-12-10T10:00:00+07:00',
        customerName: 'Trần Minh Tuấn',
        serviceName: 'Gói Cloud Pro',
        bankAccountNumber: '6666888899',
        status: 'paid',
      },
    ],
  }, 200, extHeaders);
  assert.equal(repushed.imported, 0);
  assert.equal(repushed.updated, 1);

  // External web can read back its synced transactions
  const extList = await req('/cash-integrations/external/transactions', 'GET', undefined, 200, extHeaders);
  assert.equal(extList.total, 2);

  // Create a manual bank cash voucher with NO bank statement entry
  await req('/finance/cash-transactions', 'POST', {
    type: 'Thu',
    source: 'bank',
    sourceAccountId: bankAccountId,
    account: 'MBBank (6666888899)',
    category: 'Thu tiền gửi ngân hàng',
    amount: 500000,
    date: '2026-12-10',
    voucherDate: '2026-12-10',
    recipientOrPayer: 'Công ty ABC',
    payerName: 'Công ty ABC',
    status: 'Đã hoàn thành',
    reference: 'MANUAL-NO-STMT-01',
    journalLines: [
      { description: 'Thu tay không có sao kê', debitAccount: '112', creditAccount: '131', amount: 500000 },
    ],
  }, 201);

  const alerts = await req('/finance/cash/reconciliation-alerts', 'GET');
  assert.equal(alerts.summary.externalWithoutBankCount, 2);
  assert.equal(alerts.summary.cashWithoutBankCount, 1);
  assert.equal(alerts.summary.cashWithoutBankTotalVnd, 500000);
  assert.equal(alerts.cashWithoutBankStatement[0].reference, 'MANUAL-NO-STMT-01');
});

test('3. Auto-rules auto-initialize, editable draft-defaults work live, and unposted preview uses both', async () => {
  // Auto-rules auto-initialize with all 8 standard rules without needing manual seed
  const initialRules = await req('/finance/cash/auto-rules', 'GET');
  assert.ok(initialRules.items.length >= 8, `Expected >= 8 auto-initialized rules, got ${initialRules.items.length}`);
  assert.equal(initialRules.usingBuiltInFallback, false);
  assert.equal(initialRules.defaults.incomeCategory, 'Thu tiền gửi ngân hàng');

  // Update editable draft defaults and confirm persistence
  const updatedDefaults = await req('/finance/cash/draft-defaults', 'PUT', {
    incomeCategory: 'Thu chuyển khoản khách hàng',
    incomeCounterparty: 'Khách hàng vãng lai',
    incomeDescriptionTemplate: '{{category}} - {{counterparty}} [Mặc định]',
  });
  assert.equal(updatedDefaults.defaults.incomeCategory, 'Thu chuyển khoản khách hàng');

  const customRule = await req('/finance/cash/auto-rules', 'POST', {
    name: 'Thu hoa hồng đại lý',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'hoa hong, chiet khau dai ly',
    category: 'Thu hoa hồng đại lý',
    counterAccountCode: '5113',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    skipEinvoiceDraft: false,
    autoPostToCash: false,
    priority: 5,
    isActive: true,
  }, 201);
  assert.ok(customRule.rule.id);

  // Import bank statement rows: 1 matching ORDSHOP1001, 1 matching custom rule "hoa hong"
  const imp = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId,
    lines: [
      {
        key: 'stmt-1',
        rowNumber: 1,
        transactionDate: '2026-12-10',
        transactionDateTime: '2026-12-10 10:05:00',
        direction: 'Thu',
        amount: 250000,
        reference: 'FT2612100001',
        description: 'KHACH CHUYEN KHOAN ORDSHOP1001',
      },
      {
        key: 'stmt-2',
        rowNumber: 2,
        transactionDate: '2026-12-10',
        transactionDateTime: '2026-12-10 11:00:00',
        direction: 'Thu',
        amount: 80000,
        reference: 'FT2612100002',
        description: 'CTY X TRA HOA HONG THANG 12',
      },
      {
        key: 'stmt-2b',
        rowNumber: 3,
        transactionDate: '2026-12-10',
        transactionDateTime: '2026-12-10 11:30:00',
        direction: 'Thu',
        amount: 55000,
        reference: 'FT2612100003',
        description: 'CHUYEN TIEN BINH THUONG KHONG KHOP QUY TAC',
      },
    ],
  });
  assert.equal(imp.insertedBankCount, 3);

  const preview = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccountId)}`, 'GET');
  assert.equal(preview.totalUnposted, 3);
  assert.equal(preview.automationSummary.usingBuiltInFallback, false);
  assert.equal(preview.automationSummary.matchedWebCount, 1);
  assert.equal(preview.automationSummary.matchedRuleCount, 1);

  const defaultRow = preview.items.find((it) => it.amount === 55000);
  assert.ok(defaultRow);
  assert.equal(defaultRow.matchedBy, 'default');
  assert.equal(defaultRow.category, 'Thu chuyển khoản khách hàng');
  assert.equal(defaultRow.recipientOrPayer, 'Khách hàng vãng lai');
  assert.equal(defaultRow.description, 'Thu chuyển khoản khách hàng - Khách hàng vãng lai [Mặc định]');

  const webRow = preview.items.find((it) => it.amount === 250000);
  assert.ok(webRow);
  assert.equal(webRow.matchedBy, 'external_web');
  assert.equal(webRow.recipientOrPayer, 'Trần Minh Tuấn');
  assert.equal(webRow.category, 'Thu bán hàng qua web tích hợp');
  assert.equal(webRow.description, 'Thu bán hàng qua web tích hợp - Trần Minh Tuấn (ORDSHOP1001)');
  assert.equal(webRow.externalIntegrationName, 'Web bán hàng mẫu');

  const ruleRow = preview.items.find((it) => it.amount === 80000);
  assert.ok(ruleRow);
  assert.equal(ruleRow.matchedBy, 'auto_rule');
  assert.equal(ruleRow.category, 'Thu hoa hồng đại lý');
  assert.ok(String(ruleRow.creditAccount || '').startsWith('511'), `Expected 511* credit account, got ${ruleRow.creditAccount}`);
  assert.equal(ruleRow.matchedRuleName, 'Thu hoa hồng đại lý');

  // External unmatched alert should drop from 2 to 1
  const alertsAfter = await req('/finance/cash/reconciliation-alerts', 'GET');
  assert.equal(alertsAfter.summary.externalWithoutBankCount, 1);
  assert.equal(alertsAfter.summary.bankMatchedPendingCashCount, 1);
});

test('4. Enabling autoPostToCash auto-posts matched transactions to Cash Ledger and pull API imports from external web', async () => {
  await req(`/finance/cash/integrations/${encodeURIComponent(integrationId)}`, 'PUT', {
    autoPostToCash: true,
  });

  // Import bank statement for ORDSHOP1002 -> should auto-match AND auto-post to Sổ Thu chi immediately
  const imp2 = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId,
    lines: [
      {
        key: 'stmt-3',
        rowNumber: 3,
        transactionDate: '2026-12-11',
        transactionDateTime: '2026-12-11 14:35:00',
        direction: 'Thu',
        amount: 120000,
        reference: 'FT2612110002',
        description: 'THANH TOAN ORDSHOP1002',
      },
    ],
  });
  assert.equal(imp2.insertedBankCount, 1);

  const extAdminList = await req(`/finance/cash/external-transactions?integrationId=${encodeURIComponent(integrationId)}`, 'GET');
  const tx1002 = extAdminList.items.find((it) => it.orderCode === 'ORDSHOP1002');
  assert.ok(tx1002);
  assert.equal(tx1002.reconcileStatus, 'posted_cash');
  assert.ok(tx1002.cashTransactionId);
  assert.ok(tx1002.cashSummary?.code?.startsWith('PTNH-'));

  // Pull from external mock HTTP API
  const pullRes = await req(`/finance/cash/integrations/${encodeURIComponent(integrationId)}/pull`, 'POST', {});
  assert.equal(pullRes.ok, true);
  assert.equal(pullRes.fetchedCount, 1);
  assert.equal(pullRes.imported, 1);

  const extAfterPull = await req(`/finance/cash/external-transactions?integrationId=${encodeURIComponent(integrationId)}`, 'GET');
  const pulledRow = extAfterPull.items.find((it) => it.orderCode === 'ORDPULL9001');
  assert.ok(pulledRow);
  assert.equal(pulledRow.customerName, 'Phạm Quốc Huy');
  assert.equal(pulledRow.reconcileStatus, 'unmatched');

  // Verify rotate-key works
  const rotated = await req(`/finance/cash/integrations/${encodeURIComponent(integrationId)}/rotate-key`, 'POST', {});
  assert.ok(rotated.apiKey.startsWith('kwb_live_'));
  assert.notEqual(rotated.apiKey, integrationApiKey);
});

test('5. Full voucherDefaults on rules, integrations and draft-defaults apply to preview and persist on posting', async () => {
  const defRes = await req('/finance/cash/draft-defaults', 'PUT', {
    defaultStatus: 'Đã hoàn thành',
    currency: 'VND',
    department: 'Phòng Kế toán',
    attachmentCount: 1,
    counterpartyAddress: 'Hà Nội',
    noteTemplate: 'Lý do mặc định: {{category}}',
  });
  assert.equal(defRes.defaults.department, 'Phòng Kế toán');
  assert.equal(defRes.defaults.attachmentCount, 1);

  const ruleCreated = await req('/finance/cash/auto-rules', 'POST', {
    name: 'Mẫu phiếu thu đào tạo',
    transferType: 'in',
    matchField: 'content',
    matchMode: 'contains',
    keywords: 'hoc phi, dao tao',
    category: 'Thu học phí đào tạo',
    counterAccountCode: '5113',
    descriptionTemplate: '{{category}} - {{counterparty}}',
    priority: 4,
    isActive: true,
    voucherDefaults: {
      counterpartyType: 'customer',
      counterpartyName: 'Học viên chuyển khoản',
      payerNameTemplate: 'Người nộp: {{counterparty}}',
      counterpartyAddress: 'TP. Hồ Chí Minh',
      staffEmployeeCode: 'CASH-ADMIN',
      department: 'Phòng Đào tạo',
      defaultStatus: 'Chờ duyệt',
      attachmentCount: 2,
      currency: 'VND',
      referenceTemplate: 'DT-{{orderCode}}',
      sourceDocumentNote: 'Biên lai ngân hàng',
      noteTemplate: 'Thu phí khóa học {{category}}',
      businessTemplate: 'Nghiệp vụ đào tạo trực tuyến',
    },
  }, 201);
  assert.equal(ruleCreated.rule.voucherDefaults.department, 'Phòng Đào tạo');
  assert.equal(ruleCreated.rule.voucherDefaults.attachmentCount, 2);
  assert.equal(ruleCreated.rule.voucherDefaults.staffEmployeeCode, 'CASH-ADMIN');

  const imp = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId,
    lines: [
      {
        key: 'stmt-vd-1',
        rowNumber: 1,
        transactionDate: '2026-12-12',
        transactionDateTime: '2026-12-12 08:30:00',
        direction: 'Thu',
        amount: 990000,
        reference: 'FT2612129901',
        description: 'CHUYEN KHOAN HOC PHI KHOA 01',
      },
    ],
  });
  assert.equal(imp.insertedBankCount, 1);

  const preview = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccountId)}`, 'GET');
  const vdRow = preview.items.find((it) => it.amount === 990000);
  assert.ok(vdRow, 'Expected preview item for 990000');
  assert.equal(vdRow.matchedBy, 'auto_rule');
  assert.equal(vdRow.recipientOrPayer, 'Học viên chuyển khoản');
  assert.equal(vdRow.payerName, 'Người nộp: Học viên chuyển khoản');
  assert.equal(vdRow.counterpartyAddress, 'TP. Hồ Chí Minh');
  assert.equal(vdRow.staffEmployeeCode, 'CASH-ADMIN');
  assert.equal(vdRow.department, 'Phòng Đào tạo');
  assert.equal(vdRow.status, 'Chờ duyệt');
  assert.equal(vdRow.attachmentCount, 2);
  assert.equal(vdRow.business, 'Nghiệp vụ đào tạo trực tuyến');
  assert.equal(vdRow.note, 'Thu phí khóa học Thu học phí đào tạo');
});

test('6. Server-side page-1 pagination on unposted-preview, reconciliation-alerts, and external-transactions returns only requested page slice', async () => {
  const page1 = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccountId)}&page=1&limit=2&sortBy=amount_desc`, 'GET');
  assert.equal(page1.items.length, 2);
  assert.equal(page1.pagination.page, 1);
  assert.equal(page1.pagination.pageSize, 2);
  assert.ok(page1.pagination.total >= 3, `Expected >= 3 total unposted, got ${page1.pagination.total}`);
  assert.ok(page1.items[0].amount >= page1.items[1].amount);

  const page2 = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccountId)}&page=2&limit=2&sortBy=amount_desc`, 'GET');
  assert.ok(page2.items.length >= 1 && page2.items.length <= 2);
  assert.equal(page2.pagination.page, 2);
  assert.notEqual(page2.items[0].bankTxId, page1.items[0].bankTxId);

  const alertSummaryOnly = await req('/finance/cash/reconciliation-alerts?summaryOnly=1', 'GET');
  assert.equal(alertSummaryOnly.cashWithoutBankStatement.length, 0);
  assert.ok(alertSummaryOnly.summary.cashWithoutBankCount >= 1);

  const alertPage = await req('/finance/cash/reconciliation-alerts?section=cash&page=1&limit=1', 'GET');
  assert.equal(alertPage.items.length, 1);
  assert.equal(alertPage.pagination.page, 1);
  assert.equal(alertPage.pagination.pageSize, 1);

  const extPage = await req(`/finance/cash/external-transactions?integrationId=${encodeURIComponent(integrationId)}&page=1&limit=1`, 'GET');
  assert.equal(extPage.items.length, 1);
  assert.equal(extPage.pagination.page, 1);
  assert.equal(extPage.pagination.pageSize, 1);
  assert.ok(extPage.pagination.total >= 2);
});
