import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-finance-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env, USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'finance@example.test', SEED_ADMIN_PASSWORD: 'Finance-Test-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'TEST-FINANCE', JWT_SECRET: 'isolated-finance-test-secret',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk; });
server.stderr.on('data', chunk => { logs += chunk; });
const storage = new DatabaseSync(env.KIYOVN_DB_PATH);
after(async () => {
  storage.close();
  if (server.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  console.log(`Isolated finance evidence: ${directory}`);
});
const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise(resolve => setTimeout(resolve, 100));
}
const loginResponse = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }) });
assert.equal(loginResponse.status, 200);
const session = await loginResponse.json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token || session.token}` };
async function request(route, method = 'GET', payload, expected = 200, headerOverrides = {}) {
  const response = await fetch(`${base}${route}`, { method, headers: { ...headers, ...headerOverrides }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}
const profile = (await request('/system/company-profile')).profile;
await request('/system/company-profile', 'PUT', {
  ...profile, companyName: 'Doanh nghiệp kiểm thử', taxCode: '0012345672', legalForm: 'llc_single',
  companySize: 'small', industry: 'Kiểm thử', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01',
  fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
});
await request('/finance/chart-of-accounts/templates/import', 'POST', {}, 201);
await request('/auth/security-pin', 'POST', { pin: '789012', confirmPin: '789012', currentPassword: env.SEED_ADMIN_PASSWORD });
headers['X-Security-Pin'] = '789012';
async function bank(balance = 100_000, status = 'Đang hoạt động', bankName = `Test ${randomUUID()}`, currency = 'VND') {
  return (await request('/finance/bank-accounts', 'POST', { bankName, accountNumber: randomUUID(), accountHolder: 'Test Company', legalEntity: 'Test Company Ltd.', branch: '', balance, status, currency }, 201)).account;
}
function payload(source, destination, extra = {}) {
  return {
    requestId: randomUUID(), sourceAccountId: source.key, destinationAccountId: destination.key,
    amount: 1000, fee: 0, purpose: 'Test ledger transfer', transferDate: new Date().toISOString().slice(0, 10), transferMethod: 'Ghi sổ nội bộ', ...extra,
  };
}
async function balance(key) {
  return (await request('/finance/internal-transfers')).accounts.find(account => account.key === key).balance;
}

test('bank account creation validates opening balance and account metadata, and rejects duplicate owner accounts', async () => {
  const baseAccount = { bankName: 'Ngân hàng kiểm thử', accountHolder: 'Doanh nghiệp kiểm thử', legalEntity: 'Công ty kiểm thử', status: 'Đang hoạt động' };
  await request('/finance/bank-accounts', 'POST', { ...baseAccount, accountNumber: randomUUID() }, 422);
  await request('/finance/bank-accounts', 'POST', { ...baseAccount, accountNumber: randomUUID(), balance: 1.5 }, 422);
  await request('/finance/bank-accounts', 'POST', { ...baseAccount, accountNumber: randomUUID(), balance: -1 }, 422);
  await request('/finance/bank-accounts', 'POST', { ...baseAccount, accountNumber: randomUUID(), balance: 0, openedAt: '2026-02-30' }, 422);
  const accountNumber = `  ${randomUUID()}  `;
  const zeroBalanceAccount = await request('/finance/bank-accounts', 'POST', {
    ...baseAccount, bankCode: 'TESTBANK', currency: 'USD', ledgerAccountCode: '1122', openedAt: '2026-01-02',
    closedAt: '', manager: 'Kế toán trưởng', notes: 'Tài khoản kiểm thử', accountNumber, balance: 0,
  }, 201);
  assert.equal(zeroBalanceAccount.account.balance, 0);
  assert.equal(zeroBalanceAccount.account.bankCode, 'TESTBANK');
  assert.equal(zeroBalanceAccount.account.legalEntity, 'Công ty kiểm thử');
  assert.equal(zeroBalanceAccount.account.currency, 'USD');
  assert.equal(zeroBalanceAccount.account.openedAt, '2026-01-02');
  assert.equal(zeroBalanceAccount.account.ledgerAccountCode, '1122');
  await request('/finance/bank-accounts', 'POST', {
    ...baseAccount, bankName: ' NGÂN HÀNG KIỂM THỬ ', accountNumber: accountNumber.trim(), balance: 0,
  }, 409);
});

test('only authenticated administrators may read or record transfers', async () => {
  assert.equal((await fetch(`${base}/finance/internal-transfers`)).status, 401);
  assert.equal((await fetch(`${base}/finance/internal-transfers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  const admin = storage.prepare('SELECT * FROM users WHERE id = ?').get(session.user.id);
  storage.prepare("INSERT INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 'USER', ?, 1, ?, ?)")
    .run('finance-user', 'user@example.test', 'Finance User', 'FINANCE-USER', admin.password_hash, admin.created_at, admin.updated_at);
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'user@example.test', password: env.SEED_ADMIN_PASSWORD }) });
  assert.equal(login.status, 200);
  const user = await login.json();
  const userHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${user.access_token || user.token}` };
  for (const method of ['GET', 'POST']) {
    assert.equal((await fetch(`${base}/finance/internal-transfers`, { method, headers: userHeaders, body: method === 'POST' ? '{}' : undefined })).status, 403);
  }
  assert.equal((await fetch(`${base}/collections/finance_internal_transfers`, { method: 'POST', headers: userHeaders, body: '{"record":{"key":"fake"}}' })).status, 403);
});

test('recording and canceling a transfer require the configured security PIN', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const input = payload(source, destination, { amount: 4000 });
  const before = storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n;
  await request('/finance/internal-transfers', 'POST', input, 428, { 'X-Security-Pin': '' });
  await request('/finance/internal-transfers', 'POST', input, 403, { 'X-Security-Pin': '000000' });
  assert.equal(storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n, before);
  assert.equal(await balance(source.key), 10_000);
  const { transfer } = await request('/finance/internal-transfers', 'POST', input, 201);
  const cancelRoute = `/finance/internal-transfers/${encodeURIComponent(transfer.key)}/cancel`;
  await request(cancelRoute, 'POST', { reason: 'PIN challenge' }, 428, { 'X-Security-Pin': '' });
  await request(cancelRoute, 'POST', { reason: 'Invalid PIN' }, 403, { 'X-Security-Pin': '000000' });
  assert.equal((await request('/finance/internal-transfers')).data.find(item => item.key === transfer.key).status, 'Thành công');
  const { transfer: canceled } = await request(cancelRoute, 'POST', { reason: 'Verified PIN' });
  assert.equal(canceled.status, 'Đã hủy');
  assert.equal(await balance(source.key), 10_000);
  assert.equal(await balance(destination.key), 0);
});

test('invalid amounts, accounts, dates and overdrafts leave the ledger unchanged', async () => {
  const source = await bank(5000);
  const destination = await bank(0);
  const inactive = await bank(0, 'Đã khóa');
  const count = storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n;
  for (const patch of [
    { amount: 0 }, { amount: -1 }, { amount: 1.1 }, { amount: 1_000_000_000_001 }, { fee: -1 }, { fee: 0.5 },
    { amount: 5000, fee: 1 }, { sourceAccountId: 'missing' }, { destinationAccountId: source.key },
    { destinationAccountId: inactive.key }, { transferDate: '2026-02-30' }, { transferDate: '9999-12-31' },
    { purpose: '' }, { requestId: 'short' }, { transferMethod: 'made-up' },
  ]) await request('/finance/internal-transfers', 'POST', payload(source, destination, patch), 422);
  assert.equal(storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n, count);
  assert.equal(await balance(source.key), 5000);
  assert.equal(await balance(destination.key), 0);
});

test('transfers reject accounts with different currencies and do not post foreign amounts as VND', async () => {
  const vnd = await bank(5000);
  const usd = await bank(0, 'Đang hoạt động', `USD ${randomUUID()}`, 'USD');
  const before = storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n;
  await request('/finance/internal-transfers', 'POST', payload(vnd, usd), 422);
  await request('/finance/internal-transfers', 'POST', payload(usd, await bank(0)), 422);
  assert.equal(storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n, before);
});

test('a transfer records balanced legs, actual fee, real actor and audit; retries do not duplicate it', async () => {
  const source = await bank(50_000);
  const destination = await bank(10_000);
  const input = payload(source, destination, { amount: 12_000, fee: 500, executor: 'Spoof', approver: 'Spoof', status: 'Đã hủy' });
  const { transfer } = await request('/finance/internal-transfers', 'POST', input, 201);
  assert.equal(transfer.executorId, session.user.id);
  assert.equal(transfer.executor, session.user.name);
  assert.equal(transfer.approver, '');
  assert.equal(transfer.executionStatus, 'posted_to_gl');
  assert.equal(transfer.ledgerRecorded, true);
  assert.equal(transfer.ledgerEntryKeys.length, 2);
  assert.equal(transfer.status, 'Thành công');
  const legs = storage.prepare('SELECT * FROM finance_cash_transactions WHERE code LIKE ? ORDER BY code').all(`${transfer.transferCode}-%`);
  assert.equal(legs.length, 3);
  assert.deepEqual(legs.map(row => [row.transaction_type, row.amount]), [['Chi', 500], ['Thu', 12_000], ['Chi', 12_000]]);
  assert.ok(legs.every(row => row.created_by === session.user.id));
  assert.equal(await balance(source.key), 37_500);
  assert.equal(await balance(destination.key), 22_000);
  const account = (await request('/finance/bank-accounts')).data.find(item => item.key === source.key);
  assert.equal(account.balance, 50_000, 'opening balance remains backward compatible');
  assert.equal(account.currentBalance, 37_500);
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE resource_id = ? AND action = 'record_internal_transfer'").get(transfer.key).n, 1);
  const retry = await request('/finance/internal-transfers', 'POST', input);
  assert.equal(retry.replayed, true);
  assert.equal(retry.transfer.key, transfer.key);
  await request('/finance/internal-transfers', 'POST', { ...input, amount: 12_001 }, 409);
  assert.equal(storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions WHERE code LIKE ?').get(`${transfer.transferCode}-%`).n, 3);
});

test('failure on the credit leg rolls back the debit, metadata and audit', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const before = storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n;
  storage.exec("CREATE TRIGGER transfer_credit_failure BEFORE INSERT ON finance_cash_transactions WHEN NEW.transaction_type = 'Thu' AND NEW.category = 'Chuyển tiền nội bộ' BEGIN SELECT RAISE(ABORT, 'injected credit failure'); END;");
  try {
    await request('/finance/internal-transfers', 'POST', payload(source, destination), 500);
  } finally {
    storage.exec('DROP TRIGGER transfer_credit_failure');
  }
  assert.equal(storage.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n, before);
  assert.equal(await balance(source.key), 10_000);
  assert.equal(await balance(destination.key), 0);
});

test('concurrent transfers cannot spend the same source balance twice', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const responses = await Promise.all(Array.from({ length: 2 }, () => fetch(`${base}/finance/internal-transfers`, { method: 'POST', headers, body: JSON.stringify(payload(source, destination, { amount: 7000 })) })));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 422]);
  assert.equal(await balance(source.key), 3000);
  assert.equal(await balance(destination.key), 7000);
});

test('simultaneous retries of the same request create one transfer', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const input = payload(source, destination, { amount: 7000 });
  const responses = await Promise.all(Array.from({ length: 2 }, () => fetch(`${base}/finance/internal-transfers`, { method: 'POST', headers, body: JSON.stringify(input) })));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
  const results = await Promise.all(responses.map(response => response.json()));
  assert.equal(results[0].transfer.key, results[1].transfer.key);
  assert.equal(await balance(source.key), 3000);
});

test('canceling a transfer restores both balances and fee atomically and cannot cancel one leg', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const { transfer } = await request('/finance/internal-transfers', 'POST', payload(source, destination, { amount: 4000, fee: 100 }), 201);
  await request(`/finance/cash-transactions/${transfer.transactionIds[0]}`, 'PATCH', { status: 'Đã hủy' }, 409);
  const { transfer: canceled } = await request(`/finance/internal-transfers/${encodeURIComponent(transfer.key)}/cancel`, 'POST', { reason: 'Duplicate original bank entry' });
  assert.equal(canceled.status, 'Đã hủy');
  assert.equal(canceled.canceledById, session.user.id);
  assert.ok(canceled.canceledAt);
  assert.equal(await balance(source.key), 10_000);
  assert.equal(await balance(destination.key), 0);
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM finance_cash_transactions WHERE code LIKE ? AND status = 'Đã hủy'").get(`${transfer.transferCode}-%`).n, 3);
  await request(`/finance/internal-transfers/${encodeURIComponent(transfer.key)}/cancel`, 'POST', { reason: 'Retry cancellation' });
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE resource_id = ? AND action = 'cancel_internal_transfer'").get(transfer.key).n, 1);
});

test('canceling after destination funds are spent is rejected without partial changes', async () => {
  const source = await bank(10_000);
  const destination = await bank(0);
  const final = await bank(0);
  const { transfer } = await request('/finance/internal-transfers', 'POST', payload(source, destination, { amount: 4000 }), 201);
  await request('/finance/internal-transfers', 'POST', payload(destination, final, { amount: 4000 }), 201);
  await request(`/finance/internal-transfers/${encodeURIComponent(transfer.key)}/cancel`, 'POST', { reason: 'Attempt after spending' }, 422);
  assert.equal(await balance(source.key), 6000);
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM finance_cash_transactions WHERE code LIKE ? AND status = 'Đã hoàn thành'").get(`${transfer.transferCode}-%`).n, 2);
});

test('bank to cash and cash to bank entries use the existing petty cash ledger', async () => {
  const source = await bank(10_000);
  const petty = { key: 'petty:Quỹ tiền mặt' };
  const before = await balance(petty.key);
  const { transfer } = await request('/finance/internal-transfers', 'POST', payload(source, petty, { amount: 3000 }), 201);
  assert.equal(transfer.destinationType, 'petty');
  assert.equal(await balance(petty.key), before + 3000);
  await request('/finance/internal-transfers', 'POST', payload(petty, source, { amount: 1000 }), 201);
  assert.equal(await balance(petty.key), before + 2000);
  assert.equal(await balance(source.key), 8000);
});

test('historical transfers stay readable; generic mutation cannot forge or erase linked entries', async () => {
  const timestamp = new Date().toISOString();
  storage.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, 'finance_internal_transfers', ?, ?, ?, ?, ?)")
    .run('historical-transfer', 'historical-transfer', session.user.id, JSON.stringify({ key: 'historical-transfer', transferCode: 'OLD', amount: 200, status: 'Thành công' }), timestamp, timestamp);
  const historical = (await request('/finance/internal-transfers')).data.find(item => item.key === 'historical-transfer');
  assert.equal(historical.transferCode, 'OLD');
  assert.equal(historical.ledgerRecorded, undefined);
  await request('/collections/finance_internal_transfers', 'PUT', { records: [] }, 409);
  await request('/collections/finance_internal_transfers', 'POST', { record: { key: 'forged' } }, 409);
  await request('/collections/finance_internal_transfers/historical-transfer', 'PATCH', { patch: { amount: 900 } }, 409);
  await request('/collections/finance_internal_transfers/historical-transfer', 'DELETE', undefined, 409);
  await request('/finance/internal-transfers/historical-transfer/cancel', 'POST', { reason: 'Unlinked historical entry' }, 409);
  assert.equal((await request('/finance/internal-transfers')).data.find(item => item.key === 'historical-transfer').amount, 200);
});

test('Lệnh đã nhận qua người chuyển hộ kiểm tra sao kê, không ghi lại tiền, cho hủy riêng', async () => {
  const source = await bank(0);
  const target = await bank(0);
  const route = '/finance/internal-transfers';
  const input = payload(source, target, {
    transferMethod: 'Đối chiếu sao kê', sourceReference: 'SRC-OUT-1', bankReference: 'BANK-IN-1',
    intermediary: 'Người chuyển hộ kiểm thử', transferDate: '2026-01-15',
  });
  const insert = storage.prepare(`INSERT INTO tax_hub_bank_transactions
    (id, provider, provider_tx_id, bank_account_id, account_number, transaction_date, transfer_type, amount, reference_code, created_at, updated_at)
    VALUES (?, 'bank', ?, ?, ?, ?, ?, ?, ?, '', '')`);
  for (const [ref, direction] of [['BANK-IN-1', 'in'], ['BANK-IN-2', 'in'], ['BANK-OUT', 'out']]) {
    insert.run(ref, ref, target.key, target.accountNumber, input.transferDate + ' 18:02:19', direction, input.amount, ref);
  }
  const counts = () => [
    storage.prepare('SELECT COUNT(*) n FROM finance_cash_transactions').get().n,
    storage.prepare("SELECT COUNT(*) n FROM collection_records WHERE scope = 'finance_general_ledger'").get().n,
    storage.prepare('SELECT COUNT(*) n FROM tax_hub_einvoices').get().n,
  ];
  const before = counts();
  for (const invalid of [{ fee: 1 }, { amount: 1001 }, { transferDate: '2026-01-16' }, { sourceReference: '' },
    { intermediary: '  ' }, { bankReference: 'BANK-OUT' }, { bankReference: 'unknown' },
    { transferMethod: 'Ghi sổ nội bộ' }, { destinationAccountId: (await bank(0)).key }]) {
    await request(route, 'POST', { ...input, ...invalid }, 422);
  }
  await request(route, 'POST', input, 428, { 'X-Security-Pin': '' });
  const { transfer } = await request(route, 'POST', input, 201);
  assert.equal(transfer.status, 'Đã nhận theo sao kê');
  assert.equal(transfer.time, '18:02:19');
  assert.equal(transfer.bankTxId, 'BANK-IN-1');
  assert.equal(transfer.ledgerRecorded, false);
  assert.deepEqual(transfer.transactionIds, []);
  assert.equal((await request(route, 'POST', input)).replayed, true);
  await request(route, 'POST', { ...input, intermediary: 'Thay đổi' }, 409);
  await request(route, 'POST', { ...input, requestId: randomUUID(), sourceReference: 'SRC-OUT-2' }, 409);
  await request(route, 'POST', { ...input, requestId: randomUUID(), bankReference: 'BANK-IN-2' }, 409);
  const cancel = await request(route + '/' + transfer.key + '/cancel', 'POST', { reason: 'Kiểm thử hủy riêng' });
  assert.equal(cancel.transfer.status, 'Đã hủy');
  await request(route, 'POST', { ...input, requestId: randomUUID() }, 201);
  assert.deepEqual(counts(), before);
  assert.equal(await balance(source.key), 0);
  assert.equal(await balance(target.key), 0);
});

test('Xác nhận giờ rút và phí tại nguồn một lần, không ghi đúp sao kê hay sổ quỹ', async () => {
  const source = await bank(0);
  const target = await bank(0);
  const route = '/finance/internal-transfers';
  const input = payload(source, target, {
    transferMethod: 'Đối chiếu sao kê', sourceReference: 'W-FEE-A', bankReference: 'IN-FEE-A',
    intermediary: 'Người chuyển hộ kiểm thử', transferDate: '2026-01-15', amount: 18000,
  });
  const insert = storage.prepare(`INSERT INTO tax_hub_bank_transactions
    (id, provider, provider_tx_id, bank_account_id, account_number, transaction_date, transfer_type, amount, reference_code, created_at, updated_at)
    VALUES (?, 'bank', ?, ?, ?, ?, ?, ?, ?, '', '')`);
  const line = (account, ref, time, amount, type = 'in') =>
    insert.run(randomUUID(), ref, account.key, account.accountNumber, '2026-01-15 ' + time, type, amount, ref);
  line(source, 'FUND-WALLET-A', '09:00:00', 23500);
  line(source, 'FUND-WALLET-B', '13:00:00', 3000);
  line(target, input.bankReference, '12:05:00', input.amount);
  const accounts = async () => (await request('/finance/bank-accounts')).data;
  const wallet = async () => (await accounts()).find(a => a.key === source.key);
  const counts = () => ['finance_cash_transactions', 'tax_hub_bank_transactions', 'tax_hub_einvoices'].map(table =>
    storage.prepare('SELECT COUNT(*) n FROM ' + table).get().n);
  const before = counts();
  const { transfer } = await request(route, 'POST', input, 201);
  const confirm = route + '/' + transfer.key + '/withdrawal';
  const withdrawal = { withdrawnAt: '2026-01-15T10:00', fee: 5500 };
  await request(confirm, 'POST', withdrawal, 428, { 'X-Security-Pin': '' });
  for (const bad of [{ fee: -1 }, { fee: 5501 }, { fee: 0.5 }, { withdrawnAt: '2026-01-15T08:00' },
    { withdrawnAt: '2026-01-15T12:06' }, { withdrawnAt: '2026-01-15T24:00' }, { withdrawnAt: '2026-02-30T11:11' }]) {
    await request(confirm, 'POST', { ...withdrawal, ...bad }, 422);
  }
  assert.equal((await wallet()).currentBalance, 26500);
  const result = await request(confirm, 'POST', withdrawal);
  assert.equal(result.transfer.fee, 5500);
  assert.equal(result.transfer.key, transfer.key);
  assert.equal(result.transfer.withdrawnAt, '2026-01-15 10:00:00');
  await request(confirm, 'POST', withdrawal);
  await request(confirm, 'POST', { ...withdrawal, fee: 100 }, 409);
  await request(confirm, 'PATCH', { ...withdrawal, fee: 6000 }, 422);
  const patched = await request(confirm, 'PATCH', { withdrawnAt: '2026-01-15T10:05', fee: 5000 });
  assert.equal(patched.transfer.fee, 5000);
  assert.equal(patched.transfer.withdrawnAt, '2026-01-15 10:05:00');
  assert.equal((await wallet()).currentBalance, 3500);
  await request(confirm, 'PATCH', withdrawal);
  assert.equal((await wallet()).currentBalance, 3000);
  assert.equal(storage.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'confirm_transfer_withdrawal' AND resource_id = ?").get(transfer.key).n, 1);
  assert.equal(storage.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'update_transfer_withdrawal' AND resource_id = ?").get(transfer.key).n, 2);
  assert.deepEqual(counts(), before);
  assert.equal((await wallet()).currentBalance, 3000);
  assert.equal((await wallet()).statementWithdrawals[0].amount, 23500);
  assert.equal((await request(route)).accounts.find(a => a.key === source.key).currentBalance, 3000);
  assert.equal((await accounts()).find(a => a.key === target.key).currentBalance, input.amount);
  assert.equal(await balance(source.key), 0);
  await request(route + '/' + transfer.key + '/cancel', 'POST', { reason: 'Kiểm thử hoàn tác' });
  await request(confirm, 'POST', withdrawal, 409);
  assert.equal((await wallet()).currentBalance, 26500);
  const direct = { ...input, ...withdrawal, requestId: randomUUID() };
  await request(route, 'POST', direct, 201);
  assert.equal((await request(route, 'POST', direct)).replayed, true);
  assert.equal((await wallet()).currentBalance, 3000);
  line(source, input.sourceReference, '10:00:00', input.amount, 'out');
  assert.equal((await wallet()).statementWithdrawals[0].amount, withdrawal.fee);
  assert.equal((await wallet()).currentBalance, 3000);
  line(source, input.sourceReference + '-FEE', '10:00:00', withdrawal.fee, 'out');
  assert.deepEqual((await wallet()).statementWithdrawals, []);
  assert.equal((await wallet()).currentBalance, 3000);

  // Batch confirm/update withdrawals in a single atomic request
  const batchTarget = await bank(0);
  const b1 = payload(source, batchTarget, {
    transferMethod: 'Đối chiếu sao kê', sourceReference: 'W-BATCH-1', bankReference: 'IN-BATCH-1',
    intermediary: 'Chuyển hộ 1', transferDate: '2026-01-15', amount: 1000,
  });
  const b2 = payload(source, batchTarget, {
    transferMethod: 'Đối chiếu sao kê', sourceReference: 'W-BATCH-2', bankReference: 'IN-BATCH-2',
    intermediary: 'Chuyển hộ 2', transferDate: '2026-01-15', amount: 1200,
  });
  line(batchTarget, b1.bankReference, '14:00:00', b1.amount);
  line(batchTarget, b2.bankReference, '15:00:00', b2.amount);
  const t1 = (await request(route, 'POST', b1, 201)).transfer;
  const t2 = (await request(route, 'POST', b2, 201)).transfer;
  await request(route + '/withdrawals/batch', 'POST', {
    items: [
      { key: t1.key, withdrawnAt: '2026-01-15T13:05', fee: 200 },
      { key: t2.key, withdrawnAt: '2026-01-15T13:10', fee: 99999 },
    ],
  }, 422);
  assert.equal((await wallet()).currentBalance, 3000);
  const batchRes = await request(route + '/withdrawals/batch', 'POST', {
    items: [
      { key: t1.key, withdrawnAt: '2026-01-15T13:05', fee: 100 },
      { key: t2.key, withdrawnAt: '2026-01-15T13:10', fee: 150 },
    ],
  });
  assert.equal(batchRes.transfers.length, 2);
  assert.equal((await wallet()).currentBalance, 550);
  const batchUpdated = await request(route + '/withdrawals/batch', 'POST', {
    items: [
      { key: t1.key, withdrawnAt: '2026-01-15T13:05', fee: 200 },
      { key: t2.key, withdrawnAt: '2026-01-15T13:10', fee: 200 },
    ],
  });
  assert.equal(batchUpdated.transfers[0].fee, 200);
  assert.equal((await wallet()).currentBalance, 400);
  const fullPatched = await request(route + '/' + t1.key, 'PATCH', {
    sourceAccountId: source.key,
    destinationAccountId: batchTarget.key,
    amount: b1.amount,
    fee: 50,
    transferDate: b1.transferDate,
    transferMethod: 'Đối chiếu sao kê',
    sourceReference: 'W-BATCH-1-EDITED',
    bankReference: b1.bankReference,
    intermediary: 'Chuyển hộ cập nhật',
    withdrawnAt: '2026-01-15T13:06',
    purpose: 'Cập nhật toàn bộ lệnh đối chiếu',
  });
  assert.equal(fullPatched.transfer.sourceReference, 'W-BATCH-1-EDITED');
  assert.equal(fullPatched.transfer.fee, 50);
  assert.equal((await wallet()).currentBalance, 550);
  assert.equal(storage.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'update_internal_transfer' AND resource_id = ?").get(t1.key).n, 1);

  // Cashbook summary & Overview must reconcile with bank-accounts when statement withdrawals exist
  const cashSum = (await request('/finance/cash-transactions?page=1&limit=20')).summary;
  const overview = await request('/finance/overview');
  const sumBankBalances = (await accounts()).reduce((sum, a) => sum + Number(a.currentBalance ?? a.balance ?? 0), 0);
  const sumOverviewAccounts = overview.cash.accounts
    .filter(a => a.source === 'bank')
    .reduce((sum, a) => sum + Number(a.closingBalance ?? 0), 0);
  const sumOverviewIncome = overview.cash.accounts.reduce((sum, a) => sum + Number(a.income ?? 0), 0);
  const sumOverviewExpense = overview.cash.accounts.reduce((sum, a) => sum + Number(a.expense ?? 0), 0);
  const sumFlowsIncome = overview.cash.flows.reduce((sum, f) => sum + Number(f.income ?? 0), 0);
  const sumFlowsExpense = overview.cash.flows.reduce((sum, f) => sum + Number(f.expense ?? 0), 0);
  assert.equal(sumOverviewIncome, overview.cash.income, 'Top card income must equal sum of account income');
  assert.equal(sumOverviewExpense, overview.cash.expense, 'Top card expense must equal sum of account expense');
  assert.equal(sumFlowsIncome, overview.cash.income, 'Flow table income must equal top card income');
  assert.equal(sumFlowsExpense, overview.cash.expense, 'Flow table expense must equal top card expense');
  const srcAccRow = overview.cash.accounts.find(a => a.key === source.key);
  assert.equal(srcAccRow.closingBalance, 550);
  assert.equal(srcAccRow.expense, 250, 'Source account expense must include exact withdrawal fees (50 + 200) without double-counting');
  assert.equal(srcAccRow.internalNet, -2200, 'Source account internalNet must exclude fees and show principal transferred out (-1000 - 1200)');
  assert.equal(sumOverviewAccounts, sumBankBalances);
  assert.ok(cashSum.totalExpense >= 250 + 50 + 200, 'statement withdrawal fees must appear in cashbook totalExpense');
  const filteredCashEmpty = (await request('/finance/cash-transactions?page=1&limit=20&dateFrom=2099-01-01&dateTo=2099-12-31')).summary;
  assert.equal(filteredCashEmpty.totalIncome, 0, 'Cashbook KPI summary must respect dateFrom/dateTo filters');
  assert.equal(filteredCashEmpty.totalExpense, 0, 'Cashbook KPI summary must not add out-of-range withdrawal fees');
  assert.ok(Array.isArray(cashSum.accountBreakdown), 'Cashbook KPI summary must expose accountBreakdown array');
});

test('Hóa đơn đầu vào chỉ tự ghép một khoản chi có đủ bằng chứng', async () => {
  const route = '/finance/input-einvoices';
  const seed = { sellerName: 'Nhà cung cấp thử', sellerTaxCode: '0101234567', invoiceDate: '2026-01-15',
    invoiceNumber: '0000805', paymentMethod: 'CK', subtotalAmount: 6000000, vatRate: 10, totalAmount: 6600000 };
  const add = (content, amount = seed.totalAmount, type = 'out') => {
    const id = randomUUID();
    storage.prepare(`INSERT INTO tax_hub_bank_transactions
      (id,provider,provider_tx_id,transaction_date,transfer_type,amount,content,created_at,updated_at)
      VALUES (?, 'bank', ?, '2026-01-15', ?, ?, ?, '', '')`).run(id,id,type,amount,content);
    return id;
  };
  const weak = add('Thanh toán nhà cung cấp');
  add('0101234567 HD 8050');
  const near = add('0101234567 HD 805', seed.totalAmount - 1);
  const incoming = add('0101234567 HD 805', seed.totalAmount, 'in');
  const { invoice } = await request(route, 'POST', seed, 201);
  assert.equal(invoice.bankTxId, '');
  assert.equal(invoice.deductibleVat, false);
  const path = route + '/' + invoice.id;
  for (const bankTxId of [near, incoming, 'invalid']) await request(path, 'PATCH', { bankTxId }, 422);
  await request(path, 'PATCH', { cashTransactionId: 'unknown' }, 422);
  assert.equal((await request(path, 'PATCH', { bankTxId: weak })).invoice.nonCashCompliant, true);
  await request(route, 'POST', { ...seed, invoiceNumber: '806', bankTxId: weak }, 422);
  assert.equal((await request(path, 'PATCH', { bankTxId: '' })).invoice.deductibleVat, false);
  const exact = add('MST 0101234567 HĐ 806');
  assert.equal((await request(route, 'POST', { ...seed, invoiceNumber: '806' }, 201)).invoice.bankTxId, exact);
  add('0101234567 HD 807');
  add('0101234567 HD 807');
  assert.equal((await request(route, 'POST', { ...seed, invoiceNumber: '807' }, 201)).invoice.bankTxId, '');
});

test('kiểm tra từng dòng nhập, phân biệt trùng khớp và xung đột, không sửa hóa đơn cũ', async () => {
  const route = '/finance/input-einvoices';
  const item = { invoiceNumber: '9956', invoiceDate: '2026-11-16', sellerName: 'Nhà cung cấp', sellerTaxCode: '0101234567',
    subtotalAmount: 100000, vatRate: 0, vatAmount: 0, totalAmount: 100000 };
  for (const invalid of [{ vatRate: 'abc' }, { vatRate: '' }, { invoiceDate: '' }, { invoiceDate: '2026-02-30' },
    { totalAmount: 99999 }, { subtotalAmount: -1 }, { vatRate: '10%' }, { buyerTaxCode: '9999999999' }]) {
    await request(route, 'POST', { ...item, ...invalid }, 422);
  }
  const saved = (await request(route, 'POST', item, 201)).invoice;
  assert.equal(saved.vatRate, 0);
  const result = await request(route + '/import-rows', 'POST', { rows: [
    item, { ...item, subtotalAmount: 200000, totalAmount: 200000 }, { ...item, invoiceNumber: '9957', vatRate: '??' },
    { ...item, invoiceNumber: '9958', vatRate: 'KCT' }, { ...item, invoiceNumber: '9959', vatRate: '8%', invoiceDate: '2027-01-01' },
  ] });
  assert.equal(result.createdCount, 1);
  assert.equal(result.skippedCount, 1);
  assert.deepEqual(result.errors.map(e => e.row), [2, 3, 5]);
  assert.match(result.errors[0].error, /khác ngày, tiền hoặc thuế/);
  assert.equal(storage.prepare('SELECT total_amount FROM finance_input_einvoices WHERE id = ?').get(saved.id).total_amount, 100000);
  await request(route + '/import-rows', 'POST', { rows: Array(1001).fill(item) }, 422);
  await request(route + '/import-xml', 'POST', { files: Array(101).fill({}) }, 422);
});

test('Ghi sổ giữ nguyên liên kết, tài khoản và thuế khi sửa ghi chú', async () => {
  const route = '/finance/input-einvoices';
  const { invoice } = await request(route, 'POST', { invoiceNumber: '414112', invoiceDate: '2026-11-11',
    sellerName: 'Nhà cung cấp', sellerTaxCode: '0101234567', subtotalAmount: 110000, vatRate: 10 }, 201);
  const path = route + '/' + invoice.id;
  await request(path + '/post-gl', 'POST', { expenseAccount: '6427', payableAccount: '6427' }, 422);
  await request(path + '/post-gl', 'POST', { expenseAccount: '1331' }, 422);
  const posted = (await request(path + '/post-gl', 'POST', {}, 201)).invoice;
  await request(path + '/post-gl', 'POST', {}, 409);
  await request(path, 'DELETE', {}, 409);
  for (const change of [{ expenseAccount: '1561' }, { payableAccount: '1121' }, { bankTxId: 'other' }, { paymentMethod: 'CK' }]) {
    await request(path, 'PATCH', change, 409);
  }
  const saved = (await request(path, 'PATCH', { notes: 'Đối chiếu' })).invoice;
  assert.deepEqual(saved, { ...posted, notes: 'Đối chiếu', updatedAt: saved.updatedAt });
});

test('Hóa đơn và liên kết mua tài sản phải lưu cùng giao dịch, không tự ghi sổ', async () => {
  const assetId = randomUUID();
  const route = '/finance/input-einvoices';
  const data = { assetId, invoiceNumber: '414155', invoiceDate: '2026-11-11', sellerName: 'Nhà cung cấp',
    sellerTaxCode: '0101234567', subtotalAmount: 20000000, vatRate: 10 };
  await request(route, 'POST', data, 404);
  const owner = storage.prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1").get();
  storage.prepare("INSERT INTO collection_records (id,scope,record_key,owner_id,payload_json,created_at,updated_at) VALUES (?, 'finance_fixed_assets', ?, ?, ?, '', '')")
    .run(assetId, randomUUID(), owner.id, JSON.stringify({ originalCost: 20000000 }));
  const { invoice } = await request(route, 'POST', data, 201);
  assert.equal(invoice.glEntryKey, '');
  assert.equal(invoice.status, 'pending_payment');
  assert.equal(storage.prepare("SELECT source_id FROM document_links WHERE link_type = 'asset_acquisition' AND target_id = ? AND status = 'active'").get(assetId).source_id, invoice.id);
  await request(route, 'POST', { ...data, invoiceNumber: '414156' }, 409);
  assert.equal(storage.prepare("SELECT COUNT(*) AS n FROM finance_input_einvoices WHERE invoice_number = '414156'").get().n, 0);
});

test('XML ba nhóm thuế và chiết khấu chung giữ đúng số liệu khi nhập lại, xuất danh sách và ghi sổ', async () => {
  const route = '/finance/input-einvoices';
  const xml = `<HDon><DLHDon><TTChung><NLap>2026-12-02</NLap><SHDon>711213</SHDon><KHHDon>C26TXT</KHHDon></TTChung>
    <NDHDon><NBan><MST>0101234567</MST><Ten>Nhà cung cấp</Ten></NBan><DSHHDVu>
      <HHDVu><TSuat>8%</TSuat><ThTien>100000</ThTien></HHDVu>
      <HHDVu><TSuat>10%</TSuat><ThTien>200000</ThTien></HHDVu>
      <HHDVu><TSuat>KCT</TSuat><ThTien>50000</ThTien></HHDVu>
      <HHDVu><TChat>3</TChat><ThTien>30000</ThTien></HHDVu>
    </DSHHDVu><TToan><THTTLTSuat>
      <LTSuat><TSuat>8%</TSuat><ThTien>90000</ThTien><TThue>7200</TThue></LTSuat>
      <LTSuat><TSuat>10%</TSuat><ThTien>180000</ThTien><TThue>18000</TThue></LTSuat>
      <LTSuat><TSuat>KCT</TSuat><ThTien>50000</ThTien><TThue>0</TThue></LTSuat>
    </THTTLTSuat><TgTCThue>320000</TgTCThue><TgTThue>25200</TgTThue><TgTTTBSo>345200</TgTTTBSo></TToan>
    </NDHDon></DLHDon></HDon>`;
  const load = (...files) => request(route + '/import-xml', 'POST', { files: files.map(xmlText => ({ xmlText })) });
  const result = await load(xml, xml, xml.replace('30000</ThTien>', '29999</ThTien>'),
    xml.replace('2026-12-02','2027-01-02'), xml.replace('7200','7100').replace('>18000<','>18100<'),
    xml.replace('>50000<','>40000<').replace('>100000<','>110000<'),
    xml.replace('<TTChung>', '<TTChung><DVTTe>USD</DVTTe>'));
  assert.equal(result.createdCount, 1, JSON.stringify(result));
  assert.equal(result.skippedCount, 1);
  assert.equal(result.errors.length, 5);
  assert.match(result.errors[3].error, /không khớp/);
  const { data, summary } = await request(route + '?search=711213');
  assert.equal(data.length, 1);
  const [inv] = data;
  assert.equal(inv.items[3].amount, -30000);
  assert.equal(inv.vatRate, null);
  assert.deepEqual(inv.vatGroups.map(g => [g.vatRate, g.subtotalAmount, g.vatAmount, g.discountAmount]),
    [[-2,50000,0,0],[8,90000,7200,10000],[10,180000,18000,20000]]);
  assert.equal(summary.totalVat, 25200);
  assert.equal(summary.totalAmount, 345200);
  const { ledgerEntry } = await request(route + '/' + inv.id + '/post-gl', 'POST', {}, 201);
  assert.deepEqual(ledgerEntry.lines.map(line => [line.debit, line.credit]), [[320000,0],[25200,0],[0,345200]]);
});

test('Chi 9 triệu cho hai hóa đơn, gỡ riêng và không vượt 1 đồng từ hai đầu', async () => {
  const route = '/finance/input-einvoices';
  const sourceId = randomUUID();
  const seedBank = (id, amount) => storage.prepare(`INSERT INTO tax_hub_bank_transactions
    (id,provider,provider_tx_id,transaction_date,transfer_type,amount,content,created_at,updated_at)
    VALUES (?, 'bank', ?, '2026-11-13', 'out', ?, 'Chi mua', '', '')`).run(id, id, amount);
  seedBank(sourceId, 9000000);
  const add = async (invoiceNumber, totalAmount) => (await request(route, 'POST', {
    invoiceDate: '2026-11-13', invoiceNumber, sellerName: 'Nhà cung cấp', sellerTaxCode: '0101234567',
    subtotalAmount: totalAmount, vatRate: 0, paymentMethod: 'CK',
  }, 201)).invoice.id;
  const left = await add('201141', 4000000);
  const right = await add('201142', 5000000);
  const over = await add('201143', 5000001);
  const link = (targetId, allocatedAmount, status, extra) => request('/document-links/confirm', 'POST', {
    sourceType: 'bank_transaction', sourceId, targetType: 'finance_input_einvoice', targetId, allocatedAmount, ...extra,
  }, status);
  const list = () => request(route + '?search=20114');
  const invoice = async id => (await list()).data.find(item => item.id === id);
  const remaining = async () => (await list()).bankOutCandidates.find(item => item.id === sourceId)?.remainingAmount || 0;
  await link(left, 4000001, 409);
  for (const invalid of [0, 1.1, '4']) await link(left, invalid, 422);
  await link(left, 4000000, 422, { allowOverpaymentCredit: true });
  const first = await link(left, 4000000, 201);
  assert.equal((await link(left, 4000000, 200)).idempotent, true);
  assert.equal(await remaining(), 5000000);
  await link(over, 5000001, 409);
  await request(route + '/' + left, 'DELETE', {}, 409);
  await request(route + '/' + left, 'PATCH', { bankTxId: '' }, 409);
  const second = await link(right, 5000000, 201);
  assert.equal(await remaining(), 0);
  assert.equal((await invoice(right)).nonCashCompliant, true);
  assert.equal((await invoice(left)).allocatedAmount, 4000000);
  const release = linkId => request('/document-links/unlink', 'POST', { linkId, reason: 'Đối chiếu lại' });
  await release(second.link.id);
  assert.equal(await remaining(), 5000000);
  assert.equal((await invoice(left)).allocations[0].id, first.link.id);
  assert.equal((await invoice(right)).nonCashCompliant, false);
  const another = randomUUID();
  seedBank(another, 2000000);
  await link(right, 3000000, 201);
  assert.equal((await invoice(right)).remainingAmount, 2000000);
  assert.equal((await invoice(right)).bankTxId, '');
  await link(right, 2000000, 201, { sourceId: another });
  assert.equal((await invoice(right)).remainingAmount, 0);
  assert.equal((await invoice(right)).nonCashCompliant, true);
  await request(route + '/' + right + '/post-gl', 'POST', {}, 201);
  await request('/document-links/unlink', 'POST', { linkId: (await invoice(right)).allocations[0].id, reason: 'Thử gỡ' }, 409);
  assert.equal(storage.prepare('SELECT amount FROM tax_hub_bank_transactions WHERE id = ?').get(sourceId).amount, 9000000);
});

test('Gắn từ hộp thanh toán, sai tiền hoàn tác cả phương thức và chặn ghép lại trực tiếp', async () => {
  const route = '/finance/input-einvoices';
  const data = { invoiceNumber: '640900', invoiceDate: '2026-08-03', sellerName: 'Nhà cung cấp',
    sellerTaxCode: '0101234567', subtotalAmount: 6000000, vatRate: 10, paymentMethod: 'TM' };
  const { invoice } = await request(route, 'POST', data, 201);
  const bankTxId = randomUUID();
  storage.prepare(`INSERT INTO tax_hub_bank_transactions
    (id,provider,provider_tx_id,transaction_date,transfer_type,amount,content,created_at,updated_at)
    VALUES (?, 'bank', ?, '2026-08-03', 'out', 6600000, 'Chi mua', '', '')`).run(bankTxId,bankTxId);
  const allocate = (allocatedAmount, status) => request(route + '/' + invoice.id, 'PATCH', { bankTxId, paymentMethod: 'CK', allocatedAmount }, status);
  await allocate(6600001, 409);
  assert.equal(storage.prepare('SELECT payment_method FROM finance_input_einvoices WHERE id = ?').get(invoice.id).payment_method, 'TM');
  assert.equal((await allocate(4000000, 200)).invoice.deductibleVat, false);
  await request(route, 'POST', { ...data, invoiceNumber: '640901', paymentMethod: 'CK', bankTxId }, 422);
  const next = await request(route + '?search=640900');
  assert.equal(next.data[0].remainingAmount, 2600000);
  assert.equal(next.bankOutCandidates.find(b => b.id === bankTxId).remainingAmount, 2600000);
});

test('Hai hóa đơn dưới ngưỡng cùng ngày, CK không thay thế bằng chứng, gỡ và xóa tính lại', async () => {
  const route = '/finance/input-einvoices';
  const template = { invoiceDate: '2026-07-14', sellerTaxCode: '0101234567', sellerName: 'Nhà cung cấp',
    invoiceNumber: '801111', vatRate: 10, subtotalAmount: 2636364, paymentMethod: 'CK' };
  const add = async change => (await request(route, 'POST', { ...template, ...change }, 201)).invoice;
  const first = await add({});
  assert.equal(first.totalAmount, 2900000);
  assert.equal(first.deductibleVat, true);
  const second = await add({ invoiceNumber: '801112', subtotalAmount: 2181818 });
  assert.equal(second.totalAmount, 2400000);
  assert.equal(second.deductibleVat, false);
  const getFirst = async () => (await request(route + '?search=801111')).data[0];
  assert.equal((await getFirst()).deductibleVat, false);
  const separate = await add({ invoiceNumber: '801113', sellerTaxCode: '0101234568', subtotalAmount: 2181818 });
  assert.equal(separate.deductibleVat, true);
  const estimate = async () => (await request('/finance/tax/estimate?' + new URLSearchParams({
    taxType: 'Thuế GTGT', filingMethod: 'Tháng', periodStart: '2026-07-01', periodEnd: '2026-07-31',
  }))).data.vat;
  assert.equal((await estimate()).inputVatNeedingProof, 481818);
  const bankTxId = randomUUID();
  storage.prepare(`INSERT INTO tax_hub_bank_transactions
    (id,provider,provider_tx_id,transaction_date,transfer_type,amount,content,created_at,updated_at)
    VALUES (?, 'bank', ?, '2026-07-14', 'out', 2900000, 'Chi mua', '', '')`).run(bankTxId, bankTxId);
  await request(route + '/' + first.id, 'PATCH', { bankTxId, allocatedAmount: 2900000 });
  assert.equal((await getFirst()).deductibleVat, true);
  assert.equal((await estimate()).inputVatNeedingProof, 218182);
  await request('/document-links/unlink', 'POST', { linkId: (await getFirst()).allocations[0].id, reason: 'Kiểm tra' });
  assert.equal((await getFirst()).deductibleVat, false);
  await request(route + '/' + second.id, 'DELETE', {});
  assert.equal((await getFirst()).nonCashRequired, false);
  assert.equal((await estimate()).inputVatNeedingProof, 0);
});
