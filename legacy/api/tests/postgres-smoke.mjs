import assert from 'node:assert/strict';
import pg from 'pg';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createHmac, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

// Opt-in integration run: creates and drops only its own randomly named database.
const database = `kiyovn_codex_test_${randomUUID().replaceAll('-', '')}`;
assert.match(database, /^kiyovn_codex_test_[a-f0-9]{32}$/);
const config = { host: process.env.PGHOST || '127.0.0.1', port: Number(process.env.PGPORT || 5432), user: process.env.PGUSER || 'postgres', password: process.env.PGPASSWORD || 'postgres', connectionTimeoutMillis: 3000 };
const admin = new pg.Client({ ...config, database: 'postgres' });
await admin.connect();
const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-pg-test-'));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const env = { ...process.env, DATABASE_URL: '', USE_SQLITE: 'false', PGHOST: config.host, PGPORT: String(config.port), PGUSER: config.user, PGPASSWORD: config.password, PGDATABASE: database, HOST: '127.0.0.1', PORT: String(port), WORKFLOW_ESCALATION_INTERVAL_MS: '100', KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'fallback.sqlite'), KIYOVN_FILES_DIR: path.join(directory, 'files'), SEED_ADMIN_EMAIL: 'pg@example.test', SEED_ADMIN_PASSWORD: 'Postgres-Test-26!Secure', SEED_ADMIN_EMPLOYEE_CODE: 'PG-ADMIN', GOOGLE_ENFORCE_LOGIN: 'false' };
let server;
let testDatabase;
let created = false;
let logs = '';
let completed = 0;
function totpCode(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) bytes.push(parseInt(bits.slice(offset, offset + 8), 2));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
try {
  await admin.query(`CREATE DATABASE "${database}"`);
  created = true;
  testDatabase = new pg.Client({ ...config, database });
  await testDatabase.connect();
  const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(seed.status, 0, seed.stderr);
  assert.ok(seed.stdout.includes('Connected successfully to PostgreSQL'), 'SQLite fallback is not a PostgreSQL test');
  server = spawn(process.execPath, ['index.mjs'], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', chunk => { logs += chunk; });
  server.stderr.on('data', chunk => { logs += chunk; });
  const base = `http://127.0.0.1:${port}/api/v1`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
    if (server.exitCode !== null || i === 99) throw new Error(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  let token = '';
  let securityPin = '';
  let workflowOtp = '';
  async function request(route, method = 'GET', payload, expected = 200) {
    const response = await fetch(`${base}${route}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(securityPin ? { 'X-Security-Pin': securityPin } : {}), ...(workflowOtp ? { 'X-Workflow-Otp': workflowOtp } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  const login = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD });
  token = login.token;
  await request('/auth/profile'); completed++;
  assert.deepEqual(await request('/auth/security-pin'), { configured: false, updatedAt: '' });
  await request('/auth/security-pin', 'POST', { pin: '123456', confirmPin: '123456', currentPassword: 'incorrect-password' }, 422);
  const pinCreated = await request('/auth/security-pin', 'POST', { pin: '123456', confirmPin: '123456', currentPassword: env.SEED_ADMIN_PASSWORD });
  assert.equal(pinCreated.configured, true);
  await request('/auth/security-pin', 'POST', { pin: '654321', confirmPin: '654321', currentPin: '000000' }, 422);
  const pinUpdated = await request('/auth/security-pin', 'POST', { pin: '654321', confirmPin: '654321', currentPin: '123456' });
  assert.equal(pinUpdated.configured, true);
  assert.notEqual(pinUpdated.updatedAt, pinCreated.updatedAt);
  const payrollPinChallenge = await request('/collections/payroll', 'GET', undefined, 428);
  assert.equal(payrollPinChallenge.code, 'SECURITY_PIN_REQUIRED');
  securityPin = '654321';
  await request('/collections/payroll');
  completed += 7;
  const accountingBank = (await request('/finance/bank-accounts', 'POST', {
    bankName: 'PG company bank', accountNumber: `PG${randomUUID().replaceAll('-', '').slice(0, 16)}`, accountHolder: 'PG', balance: 0, status: 'Đang hoạt động',
  }, 201)).account;
  const blankCompanyProfile = (await request('/system/company-profile')).profile;
  const configuredCompanyProfile = (await request('/system/company-profile', 'PUT', {
    ...blankCompanyProfile, companyName: 'PG company', taxCode: '0012345672', bankAccountId: accountingBank.key,
    legalForm: 'llc_single', companySize: 'small', industry: 'PostgreSQL tests', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  })).profile;
  assert.equal(configuredCompanyProfile.accountingProfileComplete, true);
  await request('/finance/chart-of-accounts/templates/import', 'POST', {}, 201);
  completed++;
  const inputRoute = '/finance/input-einvoices';
  const postingInvoice = (await request(inputRoute, 'POST', {
    invoiceNumber: '610031', invoiceDate: '2026-03-10', sellerName: 'Nhà cung cấp thử', sellerTaxCode: '0101234567',
    subtotalAmount: 200000, vatRate: 10, totalAmount: 220000,
  }, 201)).invoice;
  const postInput = () => fetch(base + inputRoute + '/' + postingInvoice.id + '/post-gl', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Security-Pin': securityPin },
    body: '{}',
  });
  const concurrent = await Promise.all([postInput(), postInput()]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409]);
  const posted = (await concurrent.find(r => r.status === 201).json()).invoice;
  assert.equal(posted.status, 'posted');
  assert.equal((await testDatabase.query("SELECT id FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = $1", [posted.glEntryKey])).rowCount, 1);
  completed++;
  const settlementBank = randomUUID();
  await testDatabase.query(`INSERT INTO tax_hub_bank_transactions
    (id,provider,provider_tx_id,transaction_date,transfer_type,amount,content,created_at,updated_at)
    VALUES ($1, 'bank', $1, '2026-11-11', 'out', 9000000, 'Chi mua', '', '')`, [settlementBank]);
  const allocate = async (invoiceNumber) => {
    const { invoice } = await request(inputRoute, 'POST', { invoiceNumber, invoiceDate: '2026-11-11',
      sellerName: 'Nhà cung cấp', sellerTaxCode: '0101234567', subtotalAmount: 5000000, vatRate: 0 }, 201);
    return invoice.id;
  };
  const targets = [await allocate('610034'), await allocate('610035')];
  const attempts = await Promise.all(targets.map(targetId => fetch(base + '/document-links/confirm', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Security-Pin': securityPin },
    body: JSON.stringify({ sourceType: 'bank_transaction', sourceId: settlementBank, targetType: 'finance_input_einvoice',
      targetId, allocatedAmount: 5000000 }),
  })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
  const remainingBank = (await request(inputRoute)).bankOutCandidates.find(b => b.id === settlementBank);
  assert.equal(remainingBank.remainingAmount, 4000000);
  completed++;
  const journal = (await request('/finance/general-ledger/entries', 'POST', {
    voucherCode: `PG-JOURNAL-${randomUUID().slice(0, 8)}`, entryDate: '2026-10-10', description: 'Bút toán nhiều dòng PostgreSQL',
    lines: [
      { account: 'TK 6411', debit: 125.5, credit: 0 },
      { account: 'TK 6421', debit: 74.5, credit: 0 },
      { account: 'TK 112', debit: 0, credit: 200 },
    ],
  }, 201)).record;
  assert.equal(journal.lines.length, 3);
  assert.equal(journal.amount, 200);
  assert.equal((await request('/collections/finance_general_ledger')).data.find(item => item.key === journal.key).lines.length, 3);
  completed++;
  const initialUsage = await request('/admin/usage?application=all&period=this_week');
  assert.ok(initialUsage.data.some(item => item.userId === login.user.id && item.loginCount === 1));
  const trackedUsage = await request('/admin/usage/activity', 'POST', { application: 'finance' }, 201);
  assert.equal(trackedUsage.recorded, true);
  const duplicateUsage = await request('/admin/usage/activity', 'POST', { application: 'finance' }, 201);
  assert.equal(duplicateUsage.recorded, false);
  const financeUsage = await request('/admin/usage?application=finance&period=this_week');
  const financeUse = financeUsage.data.find(item => item.userId === login.user.id);
  assert.ok(financeUse?.operationCount > 0 && financeUse.lastUsedAt);
  completed += 4;
  const auditMarker = `pg-audit-${randomUUID()}`;
  await request('/audit-events', 'POST', { action: 'create_audit_probe', module: 'audit_test', detail: auditMarker, details: { marker: auditMarker } }, 201);
  await request('/audit-events', 'POST', { action: 'update_audit_probe', module: 'audit_test', detail: `${auditMarker}-updated`, details: { marker: auditMarker, changed: true } }, 201);
  const createdAudit = await request(`/admin/audit-logs?q=${auditMarker}&category=create&page=1&limit=1`);
  assert.equal(createdAudit.pagination.total, 1);
  assert.equal(createdAudit.data[0].role, 'ADMIN');
  assert.deepEqual(createdAudit.data[0].details, { marker: auditMarker, source: 'client' });
  const sensitiveAudit = await request(`/admin/audit-logs?q=${auditMarker}&category=sensitive`);
  assert.equal(sensitiveAudit.pagination.total, 1);
  assert.equal(sensitiveAudit.data[0].action, 'update_audit_probe');
  await request('/audit-events', 'POST', { action: 'Cấu hình 2FA', module: 'Bảo mật', detail: `${auditMarker}-security` }, 201);
  const securityAudit = await request(`/admin/audit-logs?q=${auditMarker}-security&category=auth`);
  assert.equal(securityAudit.pagination.total, 1);
  assert.equal(securityAudit.data[0].module, 'Bảo mật');
  await request('/admin/audit-logs?category=unknown', 'GET', undefined, 422);
  completed += 9;
  const trashKey = `pg-trash-${randomUUID()}`;
  const trashRecord = (await request('/collections/pg_trash_probe', 'POST', { record: { key: trashKey, name: 'PostgreSQL trash record' } }, 201)).record;
  const trashDeletion = await request(`/collections/pg_trash_probe/${encodeURIComponent(trashKey)}`, 'DELETE');
  const trashList = await request(`/admin/trash?q=${trashKey}`);
  assert.equal(trashList.pagination.total, 1);
  assert.equal(trashList.data[0].label, trashRecord.name);
  const trashRestoration = await request(`/admin/trash/${encodeURIComponent(trashDeletion.trashItemId)}/restore`, 'POST', {});
  assert.equal(trashRestoration.record.key, trashKey);
  assert.equal((await request('/collections/pg_trash_probe')).data.some(item => item.key === trashKey), true);
  await request(`/collections/pg_trash_probe/${encodeURIComponent(trashKey)}`, 'DELETE');
  const trashToPurge = (await request(`/admin/trash?q=${trashKey}`)).data[0];
  await request(`/admin/trash/${encodeURIComponent(trashToPurge.id)}`, 'DELETE');
  assert.equal((await request(`/admin/trash?q=${trashKey}`)).pagination.total, 0); completed += 9;
  const noteAdminToken = token;
  const noteDepartment = 'PG directive operations';
  await request('/collections/business_org_units', 'POST', { record: { key: 'pg-directive-department', name: noteDepartment, status: 'Hoạt động' } }, 201);
  const noteEmployee = (await request('/users', 'POST', {
    email: 'pg-directive-user@example.test', name: 'PG directive employee', employeeCode: 'PG-DIRECTIVE-USER',
    password: 'PG-Directive-User-26!Secure', role: 'USER', department: noteDepartment, position: 'PG Operator',
  }, 201)).user;
  const noteCode = 'CD-PG-LIFECYCLE';
  const noteDeadlineDate = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00.000Z`);
  noteDeadlineDate.setUTCDate(noteDeadlineDate.getUTCDate() + 7);
  const directive = (await request('/collections/doc_notes', 'POST', { record: {
    key: 'forged-pg-directive-key', noteCode, title: 'PG directive lifecycle', category: 'Ý kiến chỉ đạo BGĐ', priority: 'Khẩn cấp P1',
    author: 'PG director', authorRole: 'Giám đốc', assignedToDept: noteDepartment, deadline: noteDeadlineDate.toISOString().slice(0, 10),
    content: 'PG directive persistence, progress and reminder test', isPinned: false, completionRate: 100, status: 'Đã hoàn thành',
    createdBy: 'forged actor', createdById: 'forged actor', actionItems: [{ id: 50, text: 'Inspect device', done: true }, { id: 60, text: 'Record result', done: true }],
  } }, 201)).record;
  assert.equal(directive.key, noteCode);
  assert.equal(directive.createdById, login.user.id);
  assert.equal(directive.completionRate, 0);
  assert.equal(directive.status, 'Đang thực hiện');
  assert.deepEqual(directive.actionItems.map(item => item.done), [false, false]);
  assert.equal(directive.history[0].actorId, login.user.id);
  await request('/collections/doc_notes', 'POST', { record: { ...directive, key: 'duplicate-pg-key', noteCode: noteCode.toLowerCase() } }, 409);
  const noteEmployeeSession = await request('/auth/login', 'POST', { email: noteEmployee.email, password: 'PG-Directive-User-26!Secure' });
  token = noteAdminToken;
  const pgPosition = (await request('/collections/dropdown_positions', 'POST', { record: {
    id: 'pg-job-position', code: 'POS-PG-01', name: 'PG QA engineer', department: noteDepartment,
    positionGroup: 'Engineering', title: 'QA engineer',
  } }, 201)).record;
  assert.equal(pgPosition.code, 'POS-PG-01');
  await request('/collections/dropdown_positions', 'POST', { record: {
    id: 'pg-job-position-duplicate', code: 'pos-pg-01', name: 'Duplicate code',
  } }, 409);
  const pgPositionUpdate = (await request(`/collections/dropdown_positions/${pgPosition.key}`, 'PATCH', { patch: { title: 'QA lead' } })).record;
  assert.equal(pgPositionUpdate.title, 'QA lead');
  token = noteEmployeeSession.token;
  await request('/collections/dropdown_positions', 'GET');
  await request('/collections/dropdown_positions', 'POST', { record: { id: 'pg-forbidden-position', name: 'Forbidden' } }, 403);
  token = noteAdminToken;
  await request(`/collections/dropdown_positions/${pgPosition.key}`, 'DELETE');
  completed += 6;
  token = noteEmployeeSession.token;
  await request('/collections/doc_notes', 'POST', { record: {} }, 403);
  token = noteAdminToken;
  let patchedDirective = (await request(`/collections/doc_notes/${encodeURIComponent(noteCode)}`, 'PATCH', { patch: { isPinned: true } })).record;
  assert.equal(patchedDirective.isPinned, true);
  assert.equal(patchedDirective.history.at(-1).actorId, login.user.id);
  patchedDirective = (await request(`/collections/doc_notes/${encodeURIComponent(noteCode)}`, 'PATCH', { patch: { actionItems: [
    { ...patchedDirective.actionItems[0], done: true }, patchedDirective.actionItems[1],
  ] } })).record;
  assert.equal(patchedDirective.completionRate, 50);
  assert.equal(patchedDirective.history.at(-1).action, 'Cập nhật tiến độ 1/2 đầu việc');
  const remindedDirective = await request(`/document-notes/${encodeURIComponent(noteCode)}/remind`, 'POST', {});
  assert.equal(remindedDirective.recipientCount, 1);
  assert.equal(remindedDirective.record.reminderHistory.length, 1);
  assert.equal(remindedDirective.record.reminderHistory[0].actorId, login.user.id);
  token = noteEmployeeSession.token;
  const noteNotifications = (await request('/notifications')).data;
  assert.ok(noteNotifications.some(item => item.type === 'document_note' && item.title === `Nhắc việc: ${noteCode}`));
  token = noteAdminToken;
  patchedDirective = (await request(`/collections/doc_notes/${encodeURIComponent(noteCode)}`, 'PATCH', { patch: { actionItems: patchedDirective.actionItems.map(item => ({ ...item, done: true })) } })).record;
  assert.equal(patchedDirective.completionRate, 100);
  assert.ok(patchedDirective.completedAt);
  await request(`/document-notes/${encodeURIComponent(noteCode)}/remind`, 'POST', {}, 409);
  completed++;
  token = noteAdminToken;
  const inventoryDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await request('/collections/finance_inventory_settings', 'POST', { record: {
    key: 'global', warehouseNames: ['Kho A'], categoryNames: ['Test'], issueMethodMode: 'Mỗi mặt hàng', issueMethod: 'FIFO',
    lotManagedDefault: false, barcodeManagedDefault: false,
  } }, 201);
  const pgLocation = (await request('/collections/finance_inventory_locations', 'POST', { record: {
    key: 'pg-inventory-location-a1', warehouse: 'Kho A', code: 'pg-a1', capacityItems: 4, pickOrder: 1,
  } }, 201)).record;
  assert.equal(pgLocation.code, 'PG-A1');
  await request('/collections/finance_inventory_locations', 'POST', { record: {
    key: 'pg-inventory-location-duplicate', warehouse: 'Kho A', code: 'PG-A1', capacityItems: 2, pickOrder: 2,
  } }, 409);
  await request('/collections/finance_inventory', 'POST', { record: {
    key: 'pg-inventory-return', sku: 'PG-RETURN-01', name: 'PostgreSQL return test', category: 'Test', unit: 'Cái', warehouse: 'Kho A',
    unitPrice: 1000, lotManaged: true, lots: [],
  } }, 201);
  const pgAssignedItem = (await request('/collections/finance_inventory/pg-inventory-return', 'PATCH', { patch: {
    storageLocation: 'PG-A1', storageAssignments: [{ warehouse: 'Kho A', locationCode: 'PG-A1' }],
  } }, 200)).record;
  assert.equal(pgAssignedItem.storageAssignments[0].locationCode, 'PG-A1');
  completed++;
  await request('/finance/inventory/transactions', 'POST', { type: 'Nhập kho', transactionCode: 'NK-PG-RETURN-01', transactionDate: inventoryDate,
    destinationWarehouse: 'Kho A', lines: [{ productKey: 'pg-inventory-return', quantity: 2, unitCost: 1000, lotCode: 'PG-LOT-01', expiryDate: '2032-01-01' }] }, 201);
  const failedInventoryShipment = (await request('/finance/inventory/transactions', 'POST', { type: 'Giao hàng', transactionCode: 'GH-PG-RETURN-01', transactionDate: inventoryDate,
    sourceWarehouse: 'Kho A', recipient: 'PG recipient', deliveryAddress: 'PostgreSQL test', lines: [{ productKey: 'pg-inventory-return', quantity: 2 }] }, 201)).transaction;
  await request('/finance/inventory/transactions/GH-PG-RETURN-01/shipment-status', 'POST', { status: 'Đang giao' });
  await request('/finance/inventory/transactions/GH-PG-RETURN-01/shipment-status', 'POST', { status: 'Giao thất bại', reason: 'PG return test' });
  const pgReturnPayload = { returnCode: 'TH-PG-RETURN-01', receivedDate: inventoryDate, lines: [{ lineIndex: 0, quantity: 1 }] };
  const pgReturnRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/finance/inventory/transactions/GH-PG-RETURN-01/returns`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(pgReturnPayload),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(pgReturnRace.map(item => item.status).sort((a, b) => a - b), [200, 201]);
  assert.equal(pgReturnRace.filter(item => item.body.replayed).length, 1);
  assert.equal((await request('/collections/finance_inventory/pg-inventory-return')).record.stockQty, 1);
  await request('/finance/inventory/transactions/GH-PG-RETURN-01/returns', 'POST', { ...pgReturnPayload, returnCode: 'TH-PG-RETURN-02' }, 201);
  const pgReturnedShipment = (await request('/collections/finance_inventory_transactions/GH-PG-RETURN-01')).record;
  const pgReturnedProduct = (await request('/collections/finance_inventory/pg-inventory-return')).record;
  assert.equal(pgReturnedShipment.shipmentReturns.length, 2);
  assert.equal(pgReturnedProduct.stockQty, 2);
  assert.equal(pgReturnedProduct.lots.find(item => item.lotCode === 'PG-LOT-01').quantity, 2);
  assert.equal(pgReturnedProduct.lots.find(item => item.lotCode === 'PG-LOT-01').unitCost, 1000); completed++;
  await request('/collections/asset_items', 'POST', { record: { key: 'pg-transfer-asset', code: 'PG-TRANSFER-ASSET', name: 'PG asset', status: 'Đang sử dụng', location: 'PG A', department: 'IT', assignedTo: 'PG A', originalPrice: 1000, netBookValue: 700, history: [] } }, 201);
  const pgAssetTransfer = (await request('/assets/transfers', 'POST', { transferCode: 'PG-TRANSFER-01', assetCode: 'PG-TRANSFER-ASSET', toLocation: 'PG B', toDepartment: 'Sales', toCustodian: 'PG B', carrierName: 'Carrier', shippingCost: 0, transferDate: '2030-01-01', expectedDeliveryDate: '2030-01-02', reason: 'PG transfer' }, 201)).transfer;
  await request(`/assets/transfers/${pgAssetTransfer.key}/approve`, 'POST', {});
  const pgAssetTransferRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/assets/transfers/${pgAssetTransfer.key}/receive`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ receiveCondition: 'Tốt' }) });
    return response.status;
  }));
  assert.deepEqual(pgAssetTransferRace.sort((a, b) => a - b), [200, 409]);
  const pgMovedAsset = (await request('/collections/asset_items/pg-transfer-asset')).record;
  assert.equal(pgMovedAsset.location, 'PG B');
  assert.equal(pgMovedAsset.history.filter((item) => item.action === 'Điều chuyển tài sản').length, 1);
  assert.equal((await request(`/collections/asset_transfers/${pgAssetTransfer.key}`)).record.status, 'Đã điều chuyển hoàn tất'); completed++;
  const allocationEmployee = (await request('/users', 'POST', {
    email: 'pg-allocation-user@example.test', name: 'PG allocation user', employeeCode: 'PG-ALLOCATION-USER',
    password: 'PG-Allocation-User-26!Secure', role: 'USER', department: 'PG Operations', position: 'PG Engineer',
  }, 201)).user;
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-allocation-asset', code: 'PG-ALLOCATION-ASSET', name: 'PG allocation device', status: 'Trong kho', history: [],
  } }, 201);
  const allocation = (await request('/assets/allocations', 'POST', {
    ticketCode: 'PG-CP-01', type: 'Cấp phát', assetCode: 'PG-ALLOCATION-ASSET', employeeCode: allocationEmployee.employeeCode,
    handoverPerson: 'PG storekeeper', allocatedDate: '2031-01-01', expectedReturnDate: 'Vô thời hạn',
    purpose: 'Cấp phát chính thức cho nhân viên mới', condition: 'Tốt', accessories: 'Sạc', compensationAmount: 0,
  }, 201)).record;
  assert.equal(allocation.status, 'Chờ nhân viên ký xác nhận');
  const allocationRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/assets/allocations/${allocation.key}/confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Security-Pin': securityPin },
      body: JSON.stringify({ receiverName: allocation.employeeName }),
    });
    return response.status;
  }));
  assert.deepEqual(allocationRace.sort((a, b) => a - b), [200, 409]);
  const allocatedAsset = (await request('/collections/asset_items/pg-allocation-asset')).record;
  assert.equal(allocatedAsset.status, 'Đang sử dụng');
  assert.equal(allocatedAsset.assignedTo, allocation.employeeName);
  const pgReturn = (await request('/assets/allocations', 'POST', {
    ticketCode: 'PG-TH-01', type: 'Thu hồi', assetCode: 'PG-ALLOCATION-ASSET', employeeCode: allocationEmployee.employeeCode,
    handoverPerson: 'PG storekeeper', allocatedDate: '2031-02-01', purpose: 'Thu hồi định kỳ nâng cấp', condition: 'Đã kiểm tra',
  }, 201)).record;
  assert.equal(pgReturn.status, 'Đã thu hồi về kho');
  assert.equal((await request('/collections/asset_items/pg-allocation-asset')).record.status, 'Trong kho'); completed++;
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-repair-asset', code: 'PG-REPAIR-ASSET', name: 'PG repair device', status: 'Đang sử dụng',
    location: 'PG office', department: 'Operations', assignedTo: 'PG staff', history: [],
  } }, 201);
  const pgRepair = (await request('/assets/repairs', 'POST', {
    repairCode: 'PG-REPAIR-01', assetCode: 'PG-REPAIR-ASSET', requester: 'PG staff', department: 'Operations',
    severity: 'Cao (P2)', repairUnit: 'Trung tâm bảo hành chính hãng', vendor: 'PG service', issueDescription: 'PG repair integration',
    estimatedCost: 0, costBearing: 'Bảo hành miễn phí hãng', startDate: '2031-03-01', expectedEndDate: '2031-03-05',
  }, 201)).record;
  assert.equal((await request('/collections/asset_items/pg-repair-asset')).record.status, 'Đang sửa chữa');
  const pgRepairApproval = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/assets/repairs/${pgRepair.key}/approve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({}),
    });
    return response.status;
  }));
  assert.deepEqual(pgRepairApproval.sort((a, b) => a - b), [200, 409]);
  await request(`/assets/repairs/${pgRepair.key}/transition`, 'POST', { status: 'Chờ linh kiện thay thế' });
  await request(`/assets/repairs/${pgRepair.key}/transition`, 'POST', { status: 'Đang sửa chữa tại hãng' });
  const pgCompletedRepair = (await request(`/assets/repairs/${pgRepair.key}/complete`, 'POST', { actualCost: 0, completionNotes: 'PG completed' })).record;
  assert.equal(pgCompletedRepair.status, 'Đã sửa xong & Bàn giao');
  assert.equal(pgCompletedRepair.completedById, login.user.id);
  const pgRestoredAsset = (await request('/collections/asset_items/pg-repair-asset')).record;
  assert.equal(pgRestoredAsset.status, 'Đang sử dụng');
  assert.equal(pgRestoredAsset.assignedTo, 'PG staff'); completed++;
  await request('/collections/payroll', 'POST', { record: { key: 'pg-payroll-post', employeeCode: 'PG-PAY-1', employeeName: 'PG employee', month: '2031-08', status: 'Chưa chi trả', baseSalary: 1000, allowance: 100, bonus: 0, insuranceDeduction: 100, taxDeduction: 50, netSalary: 950 } }, 201);
  const pgPayroll = { period: '08/2031', employerInsurance: 200, costAccount: '6422', insuranceBreakdown: { employerSocial: 100, employerHealth: 50, employerUnemployment: 50, employeeSocial: 50, employeeHealth: 25, employeeUnemployment: 25 } };
  const pgPayrollPreview = await request('/finance/payroll/ledger-preview', 'POST', pgPayroll);
  const pgPayrollRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/finance/payroll/ledger-post`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Security-Pin': securityPin }, body: JSON.stringify({ ...pgPayroll, fingerprint: pgPayrollPreview.fingerprint }) });
    return response.status;
  }));
  assert.deepEqual(pgPayrollRace.sort((a, b) => a - b), [201, 409]);
  const pgPayrollEntries = (await request('/collections/finance_general_ledger')).data.filter((item) => item.sourceReference === 'payroll:08/2031');
  assert.equal(pgPayrollEntries.length, 8);
  await request(`/collections/finance_general_ledger/${encodeURIComponent(pgPayrollEntries[0].key)}`, 'DELETE', undefined, 409); completed++;
  const payrollBank = (await request('/finance/bank-accounts', 'POST', {
    bankName: 'PG payroll bank', accountNumber: `PGPAY${randomUUID().replaceAll('-', '').slice(0, 16)}`, accountHolder: 'PG', balance: 5000, status: 'Đang hoạt động',
  }, 201)).account;
  await request('/collections/payroll/pg-payroll-post', 'PATCH', { patch: { status: 'Đã chi trả' } }, 409);
  const payrollPayouts = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/finance/payroll/pg-payroll-post/disburse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Security-Pin': securityPin },
      body: JSON.stringify({ sourceAccountId: payrollBank.key, paymentDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()), settlementReference: 'PG-PAYROLL-TXN-01' }),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(payrollPayouts.map((item) => item.status).sort((a, b) => a - b), [201, 409], JSON.stringify(payrollPayouts.map((item) => item.body)));
  const payrollPayout = payrollPayouts.find((item) => item.status === 201).body;
  assert.equal(payrollPayout.payroll.status, 'Đã chi trả');
  assert.equal(Number(payrollPayout.transaction.amount), 950);
  assert.equal(payrollPayout.ledgerEntry.sourceModule, 'payroll_payment');
  assert.equal((await request('/finance/payment-accounts')).accounts.find((item) => item.key === payrollBank.key).balance, 4050);
  await request('/finance/payroll/adjustment-preview', 'POST', pgPayroll, 422); completed += 5;
  const pgLicense = (await request('/assets/licenses', 'POST', { licenseCode: 'PG-LIC-01', softwareName: 'PG license', vendor: 'PG vendor', category: 'Văn phòng & Cộng tác', licenseType: 'Theo người dùng', productKey: 'PG-SECRET-123', seatsTotal: 1, seatsAllocated: 0, annualCost: 0, billingCycle: 'Hàng năm', purchaseDate: '2026-01-01', expireDate: '2028-01-01', assignedDepartment: 'IT', assignedAdmin: 'PG admin' }, 201)).record;
  const pgLicenseRace = await Promise.all(['one@example.test', 'two@example.test'].map(async (email) => {
    const response = await fetch(`${base}/assets/licenses/${pgLicense.key}/allocate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ name: 'PG user', email }) });
    return response.status;
  }));
  assert.deepEqual(pgLicenseRace.sort((a, b) => a - b), [200, 409]);
  assert.equal((await request('/assets/licenses')).data.find((item) => item.key === pgLicense.key).seatsAllocated, 1);
  assert.equal((await request(`/assets/licenses/${pgLicense.key}/renew`, 'POST', { expireDate: '2029-01-01', annualCost: 0 })).record.renewals.length, 1);
  await request('/collections/asset_licenses', 'GET', undefined, 409); completed++;

  const meetingToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const meetingDate = new Date(Date.parse(`${meetingToday}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  const meetingRoom = (await request('/collections/meeting_rooms', 'POST', { record: {
    key: 'pg-meeting-room', name: 'PG Meeting Room', capacity: 10, location: 'PG office', equipment: ['Screen'], status: 'Bảo trì',
  } }, 201)).record;
  assert.equal(meetingRoom.status, 'Trống');
  await request('/collections/meeting_room_settings', 'POST', { record: { key: 'spoofed', maxDuration: 60, maxAdvanceDays: 9 } }, 201);
  const pgBookingInput = (key, timeSlot) => ({ key, roomKey: meetingRoom.key, meetingTitle: 'PG meeting', date: meetingDate, timeSlot, participantsCount: 4, booker: 'Forged', status: 'Đã hủy' });
  const pgBookingRace = await Promise.all(['pg-meeting-race-a', 'pg-meeting-race-b'].map(async (key, index) => {
    const response = await fetch(`${base}/collections/room_bookings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ record: pgBookingInput(key, index ? '10:30 - 11:30' : '10:00 - 11:00') }),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(pgBookingRace.map(item => item.status).sort(), [201, 409]);
  const pgBooking = pgBookingRace.find(item => item.status === 201).body.record;
  assert.equal(pgBooking.bookerId, login.user.id);
  assert.equal(pgBooking.status, 'Đã xác nhận');
  await request('/collections/room_bookings', 'POST', { record: pgBookingInput('pg-meeting-too-long', '12:00 - 14:00') }, 422);
  const canceledPgBooking = (await request(`/collections/room_bookings/${pgBooking.key}`, 'PATCH', { patch: { status: 'Đã hủy' } })).record;
  assert.equal(canceledPgBooking.history.at(-1).actorId, login.user.id);
  const unavailablePgRoom = (await request(`/collections/meeting_rooms/${meetingRoom.key}`, 'PATCH', { patch: { status: 'Bảo trì' } })).record;
  assert.equal(unavailablePgRoom.status, 'Bảo trì');
  await request('/collections/room_bookings', 'POST', { record: pgBookingInput('pg-meeting-on-maintenance', '15:00 - 16:00') }, 422); completed++;
  await request('/collections/pg_rows', 'PUT', { records: [{ key: 'a', title: 'Alpha' }, { key: 'b', title: 'Beta' }] });
  assert.equal((await request('/collections/pg_rows?sort=title&order=asc')).data[0].title, 'Alpha'); completed++;
  const { task } = await request('/tasks', 'POST', { taskTitle: 'PG task', priority: 'Trung bình', dueDate: '2026-12-31', assigneeId: login.user.id, checklist: ['First', 'Second'] }, 201);
  assert.equal(task.createdById, login.user.id);
  assert.equal((await request(`/tasks/${task.key}`)).task.subtasks.length, 2);
  const pgPostponedTask = (await request(`/tasks/${task.key}`, 'PATCH', { dueDate: '2027-01-07' })).task;
  assert.equal(pgPostponedTask.dueDatePostponementCount, 1, JSON.stringify(pgPostponedTask));
  assert.deepEqual(pgPostponedTask.dueDateHistory.map(change => [change.previousDueDate, change.newDueDate, change.isPostponement]), [
    ['2026-12-31', '2027-01-07', true],
  ]);
  assert.equal(pgPostponedTask.dueDateHistory[0].actor, login.user.name);
  const pgEarlierTask = (await request(`/tasks/${task.key}`, 'PATCH', { dueDate: '2026-12-01' })).task;
  assert.equal(pgEarlierTask.dueDatePostponementCount, 1);
  assert.equal(pgEarlierTask.dueDateHistory.length, 2);
  assert.equal(pgEarlierTask.dueDateHistory[1].isPostponement, false);
  const pgListedTask = (await request('/tasks')).data.find(item => item.key === task.key);
  assert.equal(pgListedTask.dueDatePostponementCount, 1);
  assert.equal(pgListedTask.dueDateHistory.length, 2); completed += 9;
  const pgCollaborator = (await request('/users', 'POST', {
    email: 'pg-task-assignee@example.test', name: 'PG Task Assignee', password: 'Pg-Task-26!Secure',
    employeeCode: 'PG-TASK-ASSIGNEE', role: 'USER',
  }, 201)).user;
  const pgSharedTask = (await request('/tasks', 'POST', {
    taskTitle: 'PG shared task', priority: 'Trung bình', dueDate: '2026-12-31',
    assigneeId: pgCollaborator.id, collaboratorIds: [login.user.id],
  }, 201)).task;
  assert.deepEqual(pgSharedTask.collaborators.map(person => person.id), [login.user.id]);
  assert.equal((await request(`/tasks/${pgSharedTask.key}`)).task.collaborators[0].employeeCode, login.user.employeeCode);
  assert.ok((await request('/tasks')).data.some(item => item.key === pgSharedTask.key)); completed += 3;
  const feedbackInput = { key: 'pg-feedback-lifecycle', feedbackCode: 'FB-PG-LIFECYCLE', clientName: 'PG customer', contactPerson: 'PG contact', phone: '0900000000', serviceName: 'PG service', rating: null, content: 'PostgreSQL feedback lifecycle', priority: 'Khẩn cấp', assignedStaffId: login.user.id };
  const feedback = (await request('/collections/crm_feedback', 'POST', { record: feedbackInput }, 201)).record;
  assert.equal(feedback.status, 'Đang xử lý');
  assert.equal(feedback.assignedStaff, login.user.name);
  await request('/collections/crm_feedback', 'POST', { record: { ...feedbackInput, key: 'pg-feedback-duplicate-code' } }, 409);
  const feedbackRace = await Promise.all(['pg-feedback-race-a', 'pg-feedback-race-b'].map(async (key) => {
    const response = await fetch(`${base}/collections/crm_feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ record: { ...feedbackInput, key, feedbackCode: 'FB-PG-RACE' } }),
    });
    return response.status;
  }));
  assert.deepEqual(feedbackRace.sort(), [201, 409]);
  await request('/collections/crm_feedback', 'POST', { record: { ...feedbackInput, key: 'pg-feedback-bad-rating', feedbackCode: 'FB-PG-BAD-RATING', rating: 6 } }, 422);
  const resolvedFeedback = (await request('/collections/crm_feedback/pg-feedback-lifecycle', 'PATCH', { patch: { status: 'Đã giải quyết thỏa đáng', resolutionAction: 'Đã kiểm tra và xác nhận hoàn tất.' } })).record;
  assert.equal(resolvedFeedback.resolvedById, login.user.id);
  await request('/collections/crm_feedback/pg-feedback-lifecycle', 'PATCH', { patch: { status: 'Đã giải quyết thỏa đáng', resolutionAction: 'Không cho đóng lặp.' } }, 422);
  await request('/collections/crm_feedback/pg-feedback-lifecycle', 'DELETE', undefined, 422); completed++;
  const supplier = (await request('/crm/contacts', 'POST', { name: 'PG supplier', type: 'supplier', industry: 'PG infrastructure', status: 'Đang hoạt động' }, 201)).contact;
  const updatedSupplier = (await request(`/crm/contacts/${supplier.key}`, 'PATCH', { patch: { name: 'PG supplier updated', phone: '0900000200' } })).contact;
  assert.equal(updatedSupplier.code, supplier.code);
  assert.equal(updatedSupplier.name, 'PG supplier updated');
  assert.equal(updatedSupplier.phone, '0900000200'); completed++;
  const promotionCustomer = (await request('/crm/contacts', 'POST', { name: 'PG promotion customer', type: 'customer' }, 201)).contact;
  const promotionRecord = (key, code) => ({
    key, code, name: 'PG promotion test', startDate: meetingToday, endDate: '2099-12-31', promotionType: 'Chiết khấu',
    target: 'PG test customers', enabled: true, allowConcurrent: false, eligibleItemCodes: ['PG-SKU-1'],
    amountBasis: 'Thành tiền trước thuế', orgUnitKeys: [], employeeIds: [], applyOnce: true,
    combinablePromotionKeys: [], taxCondition: 'Bất kỳ', minimumSubtotal: 1000, unitPrice: 0,
    unit: 'đơn hàng', customerKeys: [promotionCustomer.key], discountKind: 'Phần trăm', discountValue: 10,
    owner: 'Forged', ownerId: 'forged',
  });
  const pgPromotion = (await request('/collections/crm_promotions', 'POST', { record: promotionRecord('pg-promotion-1', 'PG-KM-1') }, 201)).record;
  assert.equal(pgPromotion.ownerId, login.user.id);
  assert.equal(pgPromotion.status, 'Đang hoạt động');
  assert.equal(pgPromotion.customerKeys[0], promotionCustomer.key);
  const promotionRace = await Promise.all(['pg-promotion-race-a', 'pg-promotion-race-b'].map(async (key) => {
    const response = await fetch(`${base}/collections/crm_promotions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ record: promotionRecord(key, 'PG-KM-RACE') }),
    });
    return response.status;
  }));
  assert.deepEqual(promotionRace.sort((a, b) => a - b), [201, 409]);
  const invalidPromotion = promotionRecord('pg-promotion-invalid', 'PG-KM-BAD');
  invalidPromotion.endDate = '2020-01-01';
  await request('/collections/crm_promotions', 'POST', { record: invalidPromotion }, 422);
  const pausedPromotion = (await request('/collections/crm_promotions/pg-promotion-1', 'PATCH', { patch: { enabled: false } })).record;
  assert.equal(pausedPromotion.status, 'Tạm dừng');
  assert.equal(pausedPromotion.history.length, 2);
  await request('/collections/crm_promotions/pg-promotion-1', 'DELETE', undefined, 409); completed++;
  const pgPoints = { requestId: 'pg-loyalty-earn', type: 'earn', customerId: promotionCustomer.key, points: 100, reference: 'PG-SALE-1', note: '' };
  assert.equal((await request('/crm/loyalty/entries', 'POST', pgPoints, 201)).balance, 100);
  assert.equal((await request('/crm/loyalty/entries', 'POST', pgPoints)).replayed, true);
  const redemptionRace = await Promise.all(['pg-redemption-a', 'pg-redemption-b'].map(async (requestId) => {
    const response = await fetch(`${base}/crm/loyalty/entries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ requestId, type: 'redeem', customerId: promotionCustomer.key, points: 70, reference: requestId, rewardName: 'PG gift' }),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(redemptionRace.map((item) => item.status).sort((a, b) => a - b), [201, 422]);
  const pgRedemption = redemptionRace.find((item) => item.status === 201).body.entry;
  assert.equal((await request(`/crm/loyalty/entries/${pgRedemption.key}/cancel`, 'POST', { reason: 'PG cancellation' })).balance, 100);
  await request(`/crm/loyalty/entries/${pgRedemption.key}/cancel`, 'POST', { reason: 'duplicate' }, 409);
  const earnRace = await Promise.all(['pg-loyalty-race-a', 'pg-loyalty-race-b'].map(async (requestId) => {
    const response = await fetch(`${base}/crm/loyalty/entries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...pgPoints, requestId, points: 5, reference: 'PG-SALE-RACE' }),
    });
    return response.status;
  }));
  assert.deepEqual(earnRace.sort((a, b) => a - b), [201, 409]);
  const pendingReward = (await request('/crm/loyalty/entries', 'POST', { requestId: 'pg-loyalty-pending', type: 'redeem', customerId: promotionCustomer.key, points: 10, reference: 'PG-REDEEM-RACE', rewardName: 'PG reward' }, 201)).entry;
  const decisionRace = await Promise.all(['fulfill', 'cancel'].map(async (action) => {
    const response = await fetch(`${base}/crm/loyalty/entries/${pendingReward.key}/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(action === 'fulfill' ? { reference: 'PG-GIFT' } : { reason: 'PG cancellation' }),
    });
    return { action, status: response.status };
  }));
  assert.deepEqual(decisionRace.map((item) => item.status).sort((a, b) => a - b), [200, 409]);
  const expectedBalance = decisionRace.find((item) => item.status === 200).action === 'fulfill' ? 95 : 105;
  assert.equal((await request('/crm/loyalty')).customers.find((item) => item.key === promotionCustomer.key).balance, expectedBalance); completed++;
  const pgSaleInput = { documentType: 'sale', subtype: 'Đơn bán hàng', partnerName: 'Forged', amount: 500000, paidAmount: 0, documentDate: meetingToday, dueDate: '', status: 'Đã bàn giao', taxCode: '', vatRate: 0, vatAmount: 0 };
  const pgLinkedSale = (await request('/finance/documents', 'POST', { ...pgSaleInput, customerId: promotionCustomer.key }, 201)).document;
  assert.equal(pgLinkedSale.partnerName, promotionCustomer.name);
  assert.equal((await request('/finance/documents?documentType=sale')).data.find((item) => item.key === pgLinkedSale.key).customerId, promotionCustomer.key);
  const pgLegacySale = (await request('/finance/documents', 'POST', { ...pgSaleInput, partnerName: promotionCustomer.name }, 201)).document;
  const linkRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/finance/sales/${pgLegacySale.key}/customer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ customerId: promotionCustomer.key }),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(linkRace.map((item) => item.status), [200, 200]);
  assert.deepEqual(linkRace.map((item) => item.body.replayed).sort(), [false, true]);
  const linkedEarnRace = await Promise.all(['pg-linked-earn-a', 'pg-linked-earn-b'].map(async (requestId) => {
    const response = await fetch(`${base}/crm/loyalty/entries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ requestId, type: 'earn', customerId: promotionCustomer.key, saleId: pgLinkedSale.key, points: 10, reference: 'Forged' }),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(linkedEarnRace.map((item) => item.status).sort((a, b) => a - b), [201, 409]);
  assert.equal(linkedEarnRace.find((item) => item.status === 201).body.entry.reference, pgLinkedSale.code);
  assert.equal((await request('/crm/loyalty')).customers.find((item) => item.key === promotionCustomer.key).balance, expectedBalance + 10); completed++;
  await request('/collections/crm_promotions', 'POST', { record: {
    ...promotionRecord('pg-order-promotion', 'PG-KM-ORDER'), target: 'Tất cả khách hàng', eligibleItemCodes: [],
    unit: 'đơn hàng', applyOnce: true, customerKeys: [promotionCustomer.key],
  } }, 201);
  const pgDiscountSale = { ...pgSaleInput, customerId: promotionCustomer.key, amount: 1000, promotionKeys: ['pg-order-promotion'] };
  const pgPreview = await request('/finance/sales/promotion-preview', 'POST', pgDiscountSale);
  assert.equal(pgPreview.netAmount, 900);
  const pgDiscountRace = await Promise.all(['pg-discount-sale-a', 'pg-discount-sale-b'].map(async (requestId) => {
    const response = await fetch(`${base}/finance/documents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...pgDiscountSale, promotionFingerprint: pgPreview.fingerprint, requestId }),
    });
    return { requestId, status: response.status, body: await response.json() };
  }));
  assert.deepEqual(pgDiscountRace.map((item) => item.status).sort((a, b) => a - b), [201, 409]);
  const pgDiscountSaved = pgDiscountRace.find((item) => item.status === 201);
  assert.equal(pgDiscountSaved.body.document.amount, 900);
  assert.equal(typeof pgDiscountSaved.body.document.paidAmount, 'number');
  assert.equal(typeof pgDiscountSaved.body.document.vatAmount, 'number');
  assert.equal((await request('/finance/documents', 'POST', { ...pgDiscountSale, promotionFingerprint: pgPreview.fingerprint, requestId: pgDiscountSaved.requestId })).replayed, true);
  assert.equal((await request('/finance/documents?documentType=sale')).data.find((item) => item.key === pgDiscountSaved.body.document.key).discountAmount, 100);
  await request('/collections/finance_sale_promotions', 'PUT', { records: [] }, 409); completed++;
  const supplierEvaluationInput = { key: 'pg-supplier-evaluation', evalCode: 'PG-NCC-DG-1', supplierId: supplier.key, evalPeriod: 'Quý IV / 2026', qualityScore: 35, deliveryScore: 25, priceScore: 18, serviceScore: 8, evaluator: 'Forged', evaluatorId: 'forged', totalScore: 0, tier: 'Hạng C' };
  const supplierEvaluation = (await request('/collections/crm_supplier_evaluations', 'POST', { record: supplierEvaluationInput }, 201)).record;
  assert.equal(supplierEvaluation.supplierName, updatedSupplier.name);
  assert.equal(supplierEvaluation.totalScore, 86);
  assert.equal(supplierEvaluation.tier, 'Hạng B');
  assert.equal(supplierEvaluation.evaluatorId, login.user.id);
  await request('/collections/crm_supplier_evaluations', 'POST', { record: { ...supplierEvaluationInput, key: 'pg-supplier-evaluation-duplicate', evalCode: 'pg-ncc-dg-1' } }, 409);
  await request('/collections/crm_supplier_evaluations/pg-supplier-evaluation', 'PATCH', { patch: { evaluator: 'Forgery' } }, 422);
  await request('/collections/crm_supplier_evaluations/pg-supplier-evaluation', 'DELETE', undefined, 422); completed++;
  const documents = await Promise.all(Array.from({ length: 5 }, (_, i) => request('/documents', 'POST', { title: `PG document ${i}` }, 201)));
  assert.equal(new Set(documents.map(result => result.document.id)).size, 5); completed++;
  const route = `/documents/${documents[0].document.id}`;
  const operation = { operations: [{ transactionId: 'pg-retry', clientId: 'pg', data: 'operation' }], snapshot: { data: { blocks: [] } } };
  assert.equal((await request(`${route}/operations`, 'POST', operation)).revision, 2);
  assert.equal((await request(`${route}/operations`, 'POST', operation)).revision, 2);
  await request(`${route}/snapshots`, 'POST', { revision: 2, data: { blocks: [], updated: true } }); completed++;
  const pgRecruitmentJobKey = `pg-recruitment-${randomUUID()}`;
  const pgRecruitmentJobCode = `PG-TD-${randomUUID()}`;
  await request('/collections/hr_job_openings', 'POST', { record: {
    key: pgRecruitmentJobKey, jobCode: pgRecruitmentJobCode, title: 'PG Recruitment Candidate', department: 'QA', level: 'Junior',
    headcountNeeded: 1, deadline: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), status: 'Đang tuyển dụng',
  } }, 201);
  const pgCandidateKey = `pg-candidate-${randomUUID()}`;
  const pgCandidateEmail = `${randomUUID()}@example.test`;
  const pgCandidate = (await request('/collections/hr_recruitment_candidates', 'POST', { record: {
    key: pgCandidateKey, jobKey: pgRecruitmentJobKey, name: 'PostgreSQL Candidate', email: pgCandidateEmail, appliedAt: new Date().toISOString().slice(0, 10), status: 'applied',
    region: 'Miền Bắc', country: 'Việt Nam', province: 'Hà Nội', ward: 'Phường Dịch Vọng', personalAccount: 'https://example.test/pg-candidate', source: 'Website tuyển dụng', talentPool: true, dataConsent: true, talentPoolConsent: true,
  } }, 201)).record;
  assert.deepEqual([pgCandidate.region, pgCandidate.country, pgCandidate.province, pgCandidate.ward, pgCandidate.personalAccount, pgCandidate.source], ['Miền Bắc', 'Việt Nam', 'Hà Nội', 'Phường Dịch Vọng', 'https://example.test/pg-candidate', 'Website tuyển dụng']);
  assert.equal(pgCandidate.talentPool, true);
  const publicJobs = await fetch(`${base}/public/recruitment/jobs`);
  assert.equal(publicJobs.status, 200);
  assert.equal((await publicJobs.json()).data.some(item => item.key === pgRecruitmentJobKey), true);
  const publicCv = Buffer.from('%PDF-1.4\nPostgreSQL public recruitment CV\n%%EOF\n');
  const publicApplicationResponse = await fetch(`${base}/public/recruitment/jobs/${encodeURIComponent(pgRecruitmentJobKey)}/applications`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      name: 'PostgreSQL Public Applicant', email: `${randomUUID()}@example.test`, phone: '0900000000', dataConsent: true,
      cv: { name: 'pg-public-cv.pdf', contentBase64: publicCv.toString('base64') },
    }),
  });
  assert.equal(publicApplicationResponse.status, 201);
  const publicApplication = await publicApplicationResponse.json();
  const persistedPublicCandidate = (await request('/collections/hr_recruitment_candidates')).data.find(item => item.key === publicApplication.applicationCode);
  assert.equal(persistedPublicCandidate.source, 'Website tuyển dụng');
  assert.ok(persistedPublicCandidate.cvFileId);
  const publicCvDownload = await fetch(`${base}/files/${persistedPublicCandidate.cvFileId}/download`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(publicCvDownload.status, 200);
  assert.deepEqual(Buffer.from(await publicCvDownload.arrayBuffer()), publicCv);
  await request(`/collections/hr_recruitment_candidates/${pgCandidateKey}`, 'DELETE', undefined, 409);
  await request(`/collections/hr_recruitment_candidates/${pgCandidateKey}`, 'PATCH', { patch: { status: 'rejected' } });
  const pgCandidateDeletion = await request(`/collections/hr_recruitment_candidates/${pgCandidateKey}`, 'DELETE');
  assert.equal(pgCandidateDeletion.deleted, true);
  assert.ok(pgCandidateDeletion.trashItemId);
  assert.equal((await request('/collections/hr_recruitment_candidates')).data.some(item => item.key === pgCandidateKey), false);
  const pgCandidateRestore = await request(`/admin/trash/${pgCandidateDeletion.trashItemId}/restore`, 'POST', {});
  assert.equal(pgCandidateRestore.restored, true);
  assert.equal(pgCandidateRestore.record.status, 'rejected');
  assert.equal(pgCandidateRestore.record.talentPool, true);
  assert.deepEqual([pgCandidateRestore.record.region, pgCandidateRestore.record.country, pgCandidateRestore.record.province, pgCandidateRestore.record.ward, pgCandidateRestore.record.personalAccount, pgCandidateRestore.record.source], ['Miền Bắc', 'Việt Nam', 'Hà Nội', 'Phường Dịch Vọng', 'https://example.test/pg-candidate', 'Website tuyển dụng']);
  const pgCandidateSecondDeletion = await request(`/collections/hr_recruitment_candidates/${pgCandidateKey}`, 'DELETE');
  assert.equal(pgCandidateSecondDeletion.deleted, true);
  assert.equal((await request('/collections/hr_recruitment_candidates')).data.some(item => item.key === pgCandidateKey), false); completed++;
  async function bank(balance, bankName = 'PG bank') {
    return (await request('/finance/bank-accounts', 'POST', { bankName, accountNumber: `PGBANK${randomUUID().replaceAll('-', '').slice(0, 16)}`, accountHolder: 'PG', balance, status: 'Đang hoạt động' }, 201)).account;
  }
  const source = await bank(100000);
  const destination = await bank(0);
  const transferInput = { requestId: randomUUID(), sourceAccountId: source.key, destinationAccountId: destination.key, amount: 1000, fee: 0, purpose: 'PG transfer', transferDate: new Date().toISOString().slice(0, 10), transferMethod: 'Ghi sổ nội bộ' };
  const missingTransferPin = await fetch(`${base}/finance/internal-transfers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(transferInput) });
  assert.equal(missingTransferPin.status, 428);
  assert.equal((await missingTransferPin.json()).code, 'SECURITY_PIN_REQUIRED');
  const invalidTransferPin = await fetch(`${base}/finance/internal-transfers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Security-Pin': '000000' }, body: JSON.stringify(transferInput) });
  assert.equal(invalidTransferPin.status, 403);
  const receiptInput = { ...transferInput, requestId: randomUUID(), transferMethod: 'Đối chiếu sao kê',
    sourceReference: 'SOURCE-PG-1', bankReference: 'BANK-PG-1', intermediary: 'Người chuyển hộ kiểm thử' };
  await testDatabase.query(`INSERT INTO tax_hub_bank_transactions
    (id, provider, provider_tx_id, bank_account_id, account_number, transaction_date, transfer_type, amount, reference_code, created_at, updated_at)
    VALUES ($1, 'bank', $1, $2, $3, $4, 'in', $5, $6, '', '')`,
    [randomUUID(), destination.key, destination.accountNumber, receiptInput.transferDate + ' 09:10:21', receiptInput.amount, receiptInput.bankReference]);
  const receiptRequests = await Promise.all([1, 2].map(() => fetch(base + '/finance/internal-transfers', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Security-Pin': securityPin },
    body: JSON.stringify({ ...receiptInput, requestId: randomUUID() }),
  })));
  assert.deepEqual(receiptRequests.map(r => r.status).sort(), [201, 409]);
  const receiptOrder = (await receiptRequests.find(r => r.ok).json()).transfer;
  assert.equal(receiptOrder.ledgerRecorded, false);
  const withdrawalRoute = '/finance/internal-transfers/' + receiptOrder.key + '/withdrawal';
  const withdrawal = { withdrawnAt: receiptInput.transferDate + 'T08:30', fee: 500 };
  await Promise.all([request(withdrawalRoute, 'POST', withdrawal), request(withdrawalRoute, 'POST', withdrawal)]);
  const sourceStatement = (await request('/finance/bank-accounts')).data.find(a => a.key === source.key);
  assert.equal(sourceStatement.currentBalance, 98500);
  assert.equal(sourceStatement.statementWithdrawals.length, 1);
  assert.equal((await testDatabase.query("SELECT COUNT(*) AS n FROM audit_events WHERE action='confirm_transfer_withdrawal' AND resource_id=$1", [receiptOrder.key])).rows[0].n.toString(), '1');
  await request('/finance/internal-transfers/' + receiptOrder.key + '/cancel', 'POST', { reason: 'Kiểm thử đối chiếu' });
  assert.equal((await request('/finance/bank-accounts')).data.find(a => a.key === source.key).currentBalance, 100000);
  completed++;
  const transfer = await request('/finance/internal-transfers', 'POST', transferInput, 201);
  assert.equal((await request('/finance/internal-transfers', 'POST', transferInput)).replayed, true);
  const cancelRoute = `/finance/internal-transfers/${transfer.transfer.key}/cancel`;
  const missingCancelPin = await fetch(`${base}${cancelRoute}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ reason: 'PG cancellation' }) });
  assert.equal(missingCancelPin.status, 428);
  assert.equal((await missingCancelPin.json()).code, 'SECURITY_PIN_REQUIRED');
  await request(cancelRoute, 'POST', { reason: 'PG cancellation' }); completed++;
  const paymentSource = await bank(200000, 'Vietcombank');
  await request(`/users/${login.user.id}`, 'PATCH', { role: 'USER' }, 422);
  await request('/users', 'POST', { email: `pg-requester-${randomUUID()}@example.test`, name: 'PG payment requester', password: 'PG-Requester-26!Secure', employeeCode: `PG-REQ-${randomUUID().slice(0, 8)}`, role: 'USER' }, 201);
  const requesterEmail = (await testDatabase.query("SELECT email FROM users WHERE name = 'PG payment requester' ORDER BY created_at DESC LIMIT 1")).rows[0].email;
  const requesterLoginResponse = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: requesterEmail, password: 'PG-Requester-26!Secure' }) });
  assert.equal(requesterLoginResponse.status, 200);
  const requesterLogin = await requesterLoginResponse.json();
  const paymentAdminToken = token;
  token = requesterLogin.access_token || requesterLogin.token;
  const payment = (await request('/finance/payments', 'POST', {
    beneficiary: 'PG supplier payment', bankAccountInfo: 'PG account reference', category: 'PostgreSQL payment workflow',
    amount: 125000, paymentMethod: 'Chuyển khoản VCB', debitAccount: 'TK 6428',
  }, 201)).payment;
  token = paymentAdminToken;
  const paymentApprovals = await Promise.all([1, 2].map(() => fetch(`${base}/finance/payments/${payment.key}/approve`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Security-Pin': securityPin }, body: '{}',
  })));
  assert.deepEqual(paymentApprovals.map(response => response.status).sort((a, b) => a - b), [200, 409]);
  const approvedPayment = (await request('/finance/payments')).data.find(item => item.key === payment.key);
  assert.equal(approvedPayment.status, 'Đã phê duyệt');
  assert.equal(approvedPayment.approverId, login.user.id);
  const posterEmail = `pg-poster-${randomUUID()}@example.test`;
  const posterPassword = 'PG-Poster-26!Secure';
  await request('/users', 'POST', { email: posterEmail, name: 'PG payment poster', password: posterPassword, employeeCode: `PG-POST-${randomUUID().slice(0, 8)}`, role: 'ADMIN' }, 201);
  const posterLoginResponse = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: posterEmail, password: posterPassword }) });
  assert.equal(posterLoginResponse.status, 200);
  const posterLogin = await posterLoginResponse.json();
  const posterPinResponse = await fetch(`${base}/auth/security-pin`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${posterLogin.access_token || posterLogin.token}` }, body: JSON.stringify({ pin: '135790', confirmPin: '135790', currentPassword: posterPassword }) });
  assert.equal(posterPinResponse.status, 200);
  token = posterLogin.access_token || posterLogin.token;
  securityPin = '135790';
  const recordedPayment = (await request(`/finance/payments/${payment.key}/execute`, 'POST', { sourceAccountId: paymentSource.key, settlementReference: 'PG-TXN-2026-01' })).payment;
  token = paymentAdminToken;
  securityPin = '654321';
  assert.equal(recordedPayment.status, 'Đã thanh toán');
  assert.equal(recordedPayment.settlementRecordedInternally, true);
  assert.equal(recordedPayment.ledgerRecorded, true);
  assert.equal(recordedPayment.history.length, 3);
  const paymentLedger = (await request('/collections/finance_general_ledger')).data.find(item => item.key === recordedPayment.ledgerEntryKey);
  assert.equal(paymentLedger.sourceModule, 'finance_payment');
  assert.equal(paymentLedger.amount, 125000);
  const pgTaxKey = `pg-tax-${randomUUID()}`;
  const pgTax = (await request('/collections/finance_tax', 'POST', { record: {
    key: pgTaxKey, code: pgTaxKey.toUpperCase(), taxType: 'Thuế GTGT', period: 'Tháng 10/2026', taxAuthority: 'Cơ quan thuế PostgreSQL',
    deadline: '2026-11-20', amountPayable: 2000,
  } }, 201)).record;
  assert.equal(pgTax.amountPaid, 0);
  token = requesterLogin.access_token || requesterLogin.token;
  await request('/finance/payments', 'POST', {
    beneficiary: 'Cơ quan thuế PostgreSQL', bankAccountInfo: 'Nộp ngân sách theo hồ sơ nội bộ', category: 'Nộp Thuế GTGT kỳ Tháng 10/2026',
    amount: 2000, paymentMethod: 'Nộp ngân sách nhà nước', debitAccount: '33311', sourceModule: 'finance_tax', sourceReference: pgTaxKey,
  }, 403);
  token = paymentAdminToken;
  const taxPreparerEmail = `pg-tax-preparer-${randomUUID()}@example.test`;
  const taxPreparerPassword = 'PG-Tax-Preparer-26!Secure';
  await request('/users', 'POST', { email: taxPreparerEmail, name: 'PG tax payment preparer', password: taxPreparerPassword, employeeCode: `PG-TAX-${randomUUID().slice(0, 8)}`, role: 'ADMIN' }, 201);
  const taxPreparerLoginResponse = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: taxPreparerEmail, password: taxPreparerPassword }) });
  assert.equal(taxPreparerLoginResponse.status, 200);
  const taxPreparerLogin = await taxPreparerLoginResponse.json();
  token = taxPreparerLogin.access_token || taxPreparerLogin.token;
  const pgTaxPayment = (await request('/finance/payments', 'POST', {
    beneficiary: 'Cơ quan thuế PostgreSQL', bankAccountInfo: 'Nộp ngân sách theo hồ sơ nội bộ', category: 'Nộp Thuế GTGT kỳ Tháng 10/2026',
    amount: 2000, paymentMethod: 'Nộp ngân sách nhà nước', debitAccount: '33311', sourceModule: 'finance_tax', sourceReference: pgTaxKey,
  }, 201)).payment;
  token = paymentAdminToken;
  await request(`/finance/payments/${pgTaxPayment.key}/approve`, 'POST', {});
  token = posterLogin.access_token || posterLogin.token;
  securityPin = '135790';
  const pgRecordedTaxPayment = (await request(`/finance/payments/${pgTaxPayment.key}/execute`, 'POST', {
    sourceAccountId: paymentSource.key, settlementReference: 'PG-TAX-TXN-2026-01',
  })).payment;
  token = paymentAdminToken;
  securityPin = '654321';
  assert.equal(pgRecordedTaxPayment.status, 'Đã ghi nhận nội bộ');
  const updatedPgTax = (await request('/collections/finance_tax')).data.find(item => item.key === pgTaxKey);
  assert.equal(updatedPgTax.amountPaid, 2000);
  assert.equal(updatedPgTax.status, 'Đã ghi nhận đủ theo chứng từ nội bộ');
  assert.equal(updatedPgTax.externalStatus, 'Chưa xác minh với cơ quan thuế');
  assert.equal(updatedPgTax.paymentEvidence[0].settlementReference, 'PG-TAX-TXN-2026-01');
  const pgTaxLedger = (await request('/collections/finance_general_ledger')).data.find(item => item.key === pgRecordedTaxPayment.ledgerEntryKey);
  assert.equal(pgTaxLedger.sourceModule, 'finance_payment');
  assert.equal(pgTaxLedger.amount, 2000); completed++;
  await request('/attendance/check-in', 'POST', { type: 'in' });
  await request('/attendance/check-in', 'POST', { type: 'out' }); completed++;
  const archive = { dispatchType: 'Văn bản đến', docType: 'Công văn', subject: 'PG archive', partner: 'PG office', docDate: '2026-10-20', dateReceivedOrIssued: '2026-10-26', urgency: 'Bình thường', securityLevel: 'Nội bộ' };
  const archives = await Promise.all(Array.from({ length: 4 }, (_, i) => request('/collections/doc_archives', 'POST', { record: { ...archive, key: `pg-archive-${i}` } }, 201)));
  assert.equal(new Set(archives.map(item => item.record.bookNumber)).size, 4); completed++;
  const docRecord = { key: 'pg-doc-register', docCode: 'PG-VB-01', title: 'PG enterprise register', docCategory: 'Công văn điều hành', direction: 'Nội bộ ban hành', issuingAuthority: 'PG office', issuedDate: '2026-10-26', effectiveDate: '2026-10-26', securityLevel: 'Nội bộ công ty', status: 'Dự thảo thẩm định' };
  await request('/collections/enterprise_documents', 'POST', { record: docRecord }, 201);
  await request('/collections/enterprise_documents/pg-doc-register', 'PATCH', { patch: { status: 'Mới ban hành' } }); completed++;
  await request('/collections/hr_rewards', 'POST', { record: { key: 'pg-reward', rewardCode: 'PG-KT-1', employeeId: login.user.id, department: 'PG', title: 'PG award', rewardType: 'Bằng khen Ban Giám Đốc', rewardValue: 0, decisionNo: 'PG-QD-1', date: '2026-10-26', status: 'Chờ duyệt' } }, 201);
  await request('/collections/hr_rewards/pg-reward', 'PATCH', { patch: { status: 'Đã ký quyết định' } });
  const awarded = await request('/collections/hr_rewards/pg-reward', 'PATCH', { patch: { status: 'Đã trao giải' } });
  assert.equal(awarded.record.awardedById, login.user.id); completed++;
  assert.equal((await request('/admin/backups')).capabilities.database, true); completed++;
  const pgDbBackup = (await request('/admin/backups', 'POST', { name: 'PG database dump', type: 'Database' }, 201)).backup;
  assert.equal(pgDbBackup.restorable, true);
  const company = (await request('/system/company-profile')).profile;
  const companySaved = (await request('/system/company-profile', 'PUT', { ...company, companyName: 'PG company', fullName: 'Pháp nhân PostgreSQL', taxCode: '0012345672' })).profile;
  assert.equal(companySaved.revision, 2);
  assert.equal((await request('/system/company-profile')).profile.fullName, 'Pháp nhân PostgreSQL');
  await request('/system/company-profile', 'PUT', { ...company, companyName: 'Stale' }, 409); completed++;
  const contract = (await request('/contracts', 'POST', { code: 'PG-CONTRACT', name: 'Hợp đồng PostgreSQL', contractTemplate: 'PG template', employeeCode: login.user.employeeCode, employeeName: login.user.name }, 201)).contract;
  assert.ok(contract.fileNodeId);
  const word = await fetch(`${base}/files/${contract.fileNodeId}/download`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(word.status, 200);
  assert.equal(Buffer.from(await word.arrayBuffer()).readUInt32LE(0), 0x04034b50); completed++;
  await request('/collections/hr_performance_reviews', 'POST', { record: { key: 'pg-review', code: 'PG-DG-1', employeeId: login.user.id, evaluatorId: login.user.id, department: 'PG', period: 'PG period', selfScore: 0, managerScore: 100, productivityScore: 0, disciplineScore: 0, innovationScore: 0, kpiBonus: 0 } }, 201);
  const review = (await request('/collections/hr_performance_reviews/pg-review', 'PATCH', { patch: { status: 'Đã hoàn tất đánh giá' } })).record;
  assert.equal(review.managerScore, 0); assert.equal(review.grade, 'C (Cần cải thiện)'); assert.equal(review.approvedById, login.user.id);
  await request('/collections/hr_performance_reviews/pg-review', 'DELETE', undefined, 422); completed++;
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-disposal-asset', code: 'PG-AST-DSP', name: 'Bàn làm việc', category: 'Nội thất', model: 'PG-SN',
    originalPrice: 3000, accumulatedDepreciation: 2500, status: 'Đang sử dụng', history: [],
  } }, 201);
  const disposal = (await request('/collections/asset_disposals', 'POST', { record: {
    key: 'pg-disposal', disposalCode: 'PG-TL-01', assetKey: 'pg-disposal-asset', disposalMethod: 'Bán thanh lý cho đơn vị thu mua ngoài',
    reason: 'PostgreSQL disposal integration', disposalDate: '2026-10-27', startingAuctionPrice: 0,
    councilLeader: 'PG lead', councilMembers: 'PG members', status: 'Đã thanh lý & Hoàn tất sổ sách', actualDisposalPrice: 9000,
  } }, 201)).record;
  assert.equal(disposal.status, 'Chờ hội đồng phê duyệt');
  await request('/collections/asset_disposals/pg-disposal', 'PATCH', { patch: { status: 'Đang thực hiện xử lý' } });
  const completedDisposal = (await request('/collections/asset_disposals/pg-disposal', 'PATCH', { patch: {
    status: 'Đã thanh lý & Hoàn tất sổ sách', actualDisposalPrice: 800, disposalCost: 100,
    disposalDate: '2026-10-27', buyerName: 'PG buyer', buyerPhone: '', invoiceNo: 'HD-PG-TL-01', vatRate: 10, securityDataWipeCertified: false, dataWipeOfficer: '',
  } })).record;
  assert.equal(completedDisposal.netGainLoss, 200);
  assert.equal((await request('/collections/asset_items/pg-disposal-asset')).record.status, 'Đã thanh lý'); completed++;
  const todoAssignee = (await request('/users', 'POST', {
    email: 'pg-asset-operator@example.test', name: 'PG asset operator', employeeCode: 'PG-ASSET-OPERATOR',
    password: 'PG-Asset-Operator-26!Secure', role: 'USER',
  }, 201)).user;
  const todo = (await request('/collections/asset_todos', 'POST', { record: {
    key: 'pg-asset-todo', taskCode: 'PG-CV-TS-01', taskTitle: 'Đối chiếu tài sản', taskCategory: 'Kiểm kê đối soát',
    priority: 'Trung bình (P3)', deadline: '2026-10-29', assignedStaffId: todoAssignee.id, requester: 'PG operations',
    relatedAssetCode: 'PG-AST-01', location: 'PG office', estimatedHours: 2,
    checklist: [{ item: 'Đối chiếu mã tài sản', done: false }],
  } }, 201)).record;
  assert.equal(todo.status, 'Chờ xử lý');
  await request('/collections/asset_todos/pg-asset-todo', 'PATCH', { patch: { status: 'Đang thực hiện' } });
  await request('/collections/asset_todos/pg-asset-todo', 'PATCH', { patch: { checklist: [{ item: 'Đối chiếu mã tài sản', done: true }] } });
  await request('/collections/asset_todos/pg-asset-todo', 'PATCH', { patch: { status: 'Chờ phê duyệt cấp trên' } });
  const completedTodo = (await request('/collections/asset_todos/pg-asset-todo', 'PATCH', { patch: {
    status: 'Đã hoàn thành', actualHours: 1.5, resolutionResult: 'Đã lưu biên bản kiểm kê.',
  } })).record;
  assert.equal(completedTodo.completedById, login.user.id);
  assert.equal(completedTodo.actualHours, 1.5); completed++;
  const maintenanceAssignee = (await request('/users', 'POST', {
    email: 'pg-maintenance-operator@example.test', name: 'PG maintenance operator', employeeCode: 'PG-MAINTENANCE-OPERATOR',
    password: 'PG-Maintenance-Operator-26!Secure', role: 'USER',
  }, 201)).user;
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-maintenance-asset', code: 'PG-AST-MNT', name: 'PG server', category: 'Máy chủ', model: 'PG-MNT-SN',
    status: 'Đang sử dụng', location: 'PG server room', history: [],
  } }, 201);
  const today = new Date().toISOString().slice(0, 10);
  const nextDue = new Date(Date.parse(`${today}T00:00:00Z`) + 40 * 86_400_000).toISOString().slice(0, 10);
  const plan = (await request('/collections/asset_maintenances', 'POST', { record: {
    key: 'pg-maintenance', maintCode: 'PG-BD-01', assetKey: 'pg-maintenance-asset', responsibleEngineerId: maintenanceAssignee.id,
    frequency: 'Hàng quý (3 tháng)', maintenanceType: 'Phòng ngừa định kỳ', slaLevel: 'SLA Standard (24h)', nextDate: nextDue,
    estimatedBudget: 2500,
  } }, 201)).record;
  assert.equal(plan.status, 'Đã lên lịch');
  await request('/collections/asset_maintenances/pg-maintenance', 'PATCH', { patch: { status: 'Đang tiến hành bảo dưỡng' } });
  const checklist = plan.checklist.map(entry => ({ ...entry, done: true }));
  await request('/collections/asset_maintenances/pg-maintenance', 'PATCH', { patch: { checklist } });
  const completedMaintenance = (await request('/collections/asset_maintenances/pg-maintenance', 'PATCH', { patch: {
    status: 'Đã hoàn thành đúng lịch', performedDate: today, actualCost: 1200, healthScore: 92,
    checklist, notes: 'PG maintenance completed', certificateCode: '',
  } })).record;
  assert.equal(completedMaintenance.maintenanceHistory[0].completedById, login.user.id);
  assert.equal((await request('/collections/asset_items/pg-maintenance-asset')).record.history.at(-1).action, 'Hoàn tất bảo dưỡng định kỳ'); completed++;
  const systemConfig = (await request('/collections/asset_systems', 'POST', { record: {
    key: 'pg-asset-system-config', code: 'PG-AS-CFG-01', name: 'PG asset config', category: 'Quy tắc sinh mã tự động',
    details: 'PG configuration persistence', scope: 'PG inventory', allocatedRole: 'IT', standardPackage: '',
    budgetLimit: 0, depreciationMonthsDefault: 0, prefixPattern: 'PG-{YYYY}-{####}', responsiblePersonId: maintenanceAssignee.id,
  } }, 201)).record;
  assert.equal(systemConfig.responsiblePerson, maintenanceAssignee.name);
  await request('/collections/asset_systems', 'POST', { record: {
    key: 'pg-asset-system-invalid-pattern', code: 'PG-AS-CFG-BAD', name: 'PG bad pattern', category: 'Quy tắc sinh mã tự động',
    details: 'Invalid code pattern', scope: 'PG inventory', allocatedRole: 'IT', standardPackage: '',
    budgetLimit: 0, depreciationMonthsDefault: 0, prefixPattern: 'PG-{YYYY}-{YYYY}-{####}', responsiblePersonId: maintenanceAssignee.id,
  } }, 422);
  assert.equal((await request('/collections/asset_systems/pg-asset-system-config', 'PATCH', { patch: { status: 'Tạm ngưng' } })).record.status, 'Tạm ngưng'); completed++;
  await request('/collections/asset_items', 'POST', { record: { key: 'pg-asset-unique-1', code: 'PG-AST-UNIQUE', barcode: 'PG BC 1', name: 'PG unique asset' } }, 201);
  await request('/collections/asset_items', 'POST', { record: { key: 'pg-asset-unique-2', code: 'pg-ast-unique', barcode: 'PG-BC-2', name: 'PG duplicate code' } }, 409);
  await request('/collections/asset_items', 'POST', { record: { key: 'pg-asset-unique-3', code: 'PG-AST-UNIQUE-3', barcode: 'PGBC1', name: 'PG duplicate barcode' } }, 409);
  completed++;
  const concurrentAssetCreates = await Promise.all(['pg-asset-unique-race-a', 'pg-asset-unique-race-b'].map((key) => fetch(`${base}/collections/asset_items`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ record: { key, code: 'PG-AST-UNIQUE-RACE', barcode: key, name: 'PG concurrent asset' } }),
  })));
  assert.deepEqual(concurrentAssetCreates.map((response) => response.status).sort((a, b) => a - b), [201, 409]);
  completed++;
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-depreciation-asset', code: 'PG-AST-DEP', name: 'PG depreciation asset', category: 'Máy chủ',
    department: 'PG', originalPrice: 60000000, depreciationMonths: 36, accumulatedDepreciation: 0, status: 'Trong kho',
  } }, 201);
  const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const depreciationPeriod = businessDate.slice(0, 7);
  const depreciationInput = {
    assetKey: 'pg-depreciation-asset', assetCode: 'forged', originalCost: 1, lifeMonths: 1, residualValue: 6000000,
    startDate: `${depreciationPeriod}-01`, depreciationMethod: 'Đường thẳng', costAccount: 'Nợ 6421 (CP Quản lý CNTT)',
    assetAccount: 'Có 2141 (Hao mòn TSCĐ hữu hình)',
  };
  const depreciationResponses = await Promise.all(['pg-depreciation-race-a', 'pg-depreciation-race-b'].map((key) => fetch(`${base}/collections/asset_depreciations`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ record: { ...depreciationInput, key } }),
  })));
  assert.deepEqual(depreciationResponses.map((response) => response.status).sort((a, b) => a - b), [201, 409]);
  const depreciationRecords = (await request('/collections/asset_depreciations')).data;
  const depreciationRecord = depreciationRecords.find((item) => item.key === 'pg-depreciation-race-a' || item.key === 'pg-depreciation-race-b');
  assert.equal(depreciationRecord.assetKey, 'pg-depreciation-asset');
  assert.equal(depreciationRecord.assetCode, 'PG-AST-DEP');
  assert.equal(depreciationRecord.originalCost, 60000000);
  assert.equal(depreciationRecord.lifeMonths, 36);
  const runPayload = { period: depreciationPeriod, entries: [{ depreciationKey: depreciationRecord.key, amount: 1500000 }] };
  const depreciationRuns = await Promise.all([runPayload, runPayload].map((body) => fetch(`${base}/assets/depreciation-runs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  })));
  assert.deepEqual(depreciationRuns.map((response) => response.status).sort((a, b) => a - b), [200, 409]);
  const postedDepreciation = (await request(`/collections/asset_depreciations/${depreciationRecord.key}`)).record;
  const postedAsset = (await request('/collections/asset_items/pg-depreciation-asset')).record;
  assert.equal(postedDepreciation.depreciatedMonths, 1);
  assert.equal(postedAsset.accumulatedDepreciation, 1500000);
  assert.equal(postedAsset.netBookValue, 58500000);
  assert.equal((await request('/collections/finance_general_ledger')).data.filter((entry) => entry.sourceReference === `asset-depreciation:${depreciationPeriod}:${depreciationRecord.key}`).length, 1); completed++;
  const shiftPeriod = (value, offset) => {
    const date = new Date(`${value}-01T00:00:00.000Z`);
    date.setUTCMonth(date.getUTCMonth() + offset);
    return date.toISOString().slice(0, 7);
  };
  await request('/collections/asset_items', 'POST', { record: {
    key: 'pg-depreciation-opening-asset', code: 'PG-AST-DEP-OPEN', name: 'PG opening balance asset',
    originalPrice: 60000000, accumulatedDepreciation: 3000000, netBookValue: 57000000,
    depreciationMonths: 36, status: 'Trong kho',
  } }, 201);
  const openingSetup = {
    key: 'pg-depreciation-opening-record', assetKey: 'pg-depreciation-opening-asset',
    residualValue: 6000000, startDate: `${shiftPeriod(depreciationPeriod, -2)}-01`, depreciationMethod: 'Đường thẳng',
    costAccount: 'Nợ 6421 (CP Quản lý CNTT)', assetAccount: 'Có 2141 (Hao mòn TSCĐ hữu hình)', openingDepreciatedMonths: 2,
  };
  await request('/collections/asset_depreciations', 'POST', { record: { ...openingSetup, openingDepreciatedMonths: 1 } }, 422);
  const openingRecord = (await request('/collections/asset_depreciations', 'POST', { record: openingSetup }, 201)).record;
  assert.equal(openingRecord.depreciatedMonths, 2);
  assert.equal(openingRecord.openingBalanceImport.throughPeriod, shiftPeriod(depreciationPeriod, -1));
  assert.equal((await request('/collections/finance_general_ledger')).data.filter((entry) => entry.sourceReference?.endsWith(`:${openingRecord.key}`)).length, 0);
  await request('/assets/depreciation-runs', 'POST', { period: depreciationPeriod, entries: [{ depreciationKey: openingRecord.key, amount: 1500000 }] });
  const postedOpening = (await request(`/collections/asset_depreciations/${openingRecord.key}`)).record;
  const postedOpeningAsset = (await request('/collections/asset_items/pg-depreciation-opening-asset')).record;
  assert.equal(postedOpening.depreciatedMonths, 3);
  assert.equal(postedOpening.accumulatedDeprec, 4500000);
  assert.equal(postedOpeningAsset.netBookValue, 55500000);
  assert.equal((await request('/collections/finance_general_ledger')).data.filter((entry) => entry.sourceReference === `asset-depreciation:${depreciationPeriod}:${openingRecord.key}`).length, 1); completed++;
  const adminToken = token;
  const requester = (await request('/users', 'POST', { email: 'pg-workflow-requester@example.test', name: 'PG workflow requester', employeeCode: 'PG-WF-REQUESTER', password: 'PG-Workflow-Requester-26!Secure', role: 'USER' }, 201)).user;
  const firstApprover = (await request('/users', 'POST', { email: 'pg-workflow-first@example.test', name: 'PG workflow first', employeeCode: 'PG-WF-FIRST', password: 'PG-Workflow-First-26!Secure', role: 'USER' }, 201)).user;
  const finalApprover = (await request('/users', 'POST', { email: 'pg-workflow-final@example.test', name: 'PG workflow final', employeeCode: 'PG-WF-FINAL', password: 'PG-Workflow-Final-26!Secure', role: 'USER' }, 201)).user;
  const workflowCode = 'PG-WF-ASSIGNED';
  await request('/collections/workflow_blueprints', 'POST', { record: {
    key: workflowCode, workflowCode, workflowName: 'PG assigned workflow', category: 'Tài chính & Thanh toán',
    description: 'PostgreSQL per-level approval', scope: 'PostgreSQL', totalSteps: 2, slaTargetHours: 8,
    applicableBudgetLimit: 1000000, status: 'Đang áp dụng', version: 'v1.0', formFields: [],
    approvalFlow: [
      { roleName: 'First approver', defaultApprover: 'First', approverId: firstApprover.id, slaHours: 3, canReject: true, requireTokenPKI: false },
      { roleName: 'Final approver', defaultApprover: 'Final', approverId: finalApprover.id, slaHours: 2, canReject: false, requireTokenPKI: false },
    ],
  } }, 201);
  async function loginAs(email, password) {
    const session = await request('/auth/login', 'POST', { email, password });
    token = session.token;
  }
  await loginAs(requester.email, 'PG-Workflow-Requester-26!Secure');
  const workflow = (await request('/collections/workflow_requests', 'POST', { record: {
    key: 'pg-assigned-request', code: 'PG-REQ-WF-01', workflowCode, workflowName: 'PG approval request',
    category: 'Tài chính & Thanh toán', department: 'PG', summaryDetails: 'Check PostgreSQL workflow assignment.',
    budgetAmount: 0, priority: 'Bình thường (P3)', totalLevels: 2, attachments: [], formData: {},
  } }, 201)).record;
  assert.equal(workflow.currentApproverId, firstApprover.id);
  await loginAs(firstApprover.email, 'PG-Workflow-First-26!Secure');
  assert.equal((await request('/collections/workflow_requests')).data[0].canDecide, true);
  const firstDecision = (await request('/collections/workflow_requests/pg-assigned-request', 'PATCH', { patch: { decision: 'Đã phê duyệt', approvalNote: 'PG first level' } })).record;
  assert.equal(firstDecision.currentApproverId, finalApprover.id);
  assert.equal(firstDecision.slaHoursTarget, 2);
  await loginAs(finalApprover.email, 'PG-Workflow-Final-26!Secure');
  await request('/collections/workflow_requests/pg-assigned-request', 'PATCH', { patch: { decision: 'Từ chối', approvalNote: 'Not permitted at this level' } }, 422);
  const finalDecision = (await request('/collections/workflow_requests/pg-assigned-request', 'PATCH', { patch: { decision: 'Đã phê duyệt', approvalNote: 'PG final level' } })).record;
  assert.equal(finalDecision.status, 'Đã phê duyệt');
  assert.equal(finalDecision.approvalHistory[1].approverId, finalApprover.id); completed++;
  token = adminToken;
  const adminMfa = await request('/auth/2fa/enrollment', 'POST', {});
  await request('/auth/2fa/enrollment/verify', 'POST', { code: totpCode(adminMfa.secret) });
  await request('/collections/workflow_security_settings', 'POST', { record: {
    caProvider: 'not_configured', encryptionStandard: 'rsa_2048', sessionTimeout: 15,
    autoEscalate: 'no', requireOtpForLargeBudget: 'yes', dailyDigestTime: '08:00',
  } }, 201);
  const otpWorkflowCode = 'PG-WF-OTP';
  await request('/collections/workflow_blueprints', 'POST', { record: {
    key: otpWorkflowCode, workflowCode: otpWorkflowCode, workflowName: 'PG high budget OTP', category: 'Tài chính & Thanh toán',
    description: 'PostgreSQL high budget OTP', scope: 'PostgreSQL', totalSteps: 1, slaTargetHours: 2,
    applicableBudgetLimit: 1000000000, status: 'Đang áp dụng', version: 'v1.0', formFields: [],
    approvalFlow: [{ roleName: 'Finance approver', defaultApprover: login.user.name, approverId: login.user.id, slaHours: 2, canReject: true, requireTokenPKI: false }],
  } }, 201);
  await request('/collections/workflow_requests', 'POST', { record: {
    key: 'pg-large-budget-otp', code: 'PG-REQ-OTP', workflowCode: otpWorkflowCode, workflowName: 'PG large budget approval',
    category: 'Tài chính & Thanh toán', department: 'PG', summaryDetails: 'Verify OTP for high budget approvals.',
    budgetAmount: 600000000, priority: 'Bình thường (P3)', totalLevels: 1, attachments: [], formData: {},
  } }, 201);
  const missingOtp = await request('/collections/workflow_requests/pg-large-budget-otp', 'PATCH', { patch: { decision: 'Đã phê duyệt' } }, 428);
  assert.equal(missingOtp.code, 'WORKFLOW_OTP_REQUIRED');
  workflowOtp = totpCode(adminMfa.secret);
  const otpDecision = (await request('/collections/workflow_requests/pg-large-budget-otp', 'PATCH', { patch: { decision: 'Đã phê duyệt' } })).record;
  workflowOtp = '';
  assert.equal(otpDecision.status, 'Đã phê duyệt'); completed++;
  await request('/auth/2fa/disable', 'POST', { code: totpCode(adminMfa.secret) });
  await request('/collections/workflow_security_settings/security', 'PATCH', { patch: {
    autoEscalate: 'yes', requireOtpForLargeBudget: 'no',
  } });
  const overdueWorkflow = (await request('/collections/workflow_requests', 'POST', { record: {
    key: 'pg-overdue-escalation', code: 'PG-REQ-OVERDUE', workflowCode: otpWorkflowCode,
    workflowName: 'PG overdue escalation', category: 'Tài chính & Thanh toán', department: 'PG',
    summaryDetails: 'Verify overdue escalation notifications on PostgreSQL.', budgetAmount: 0,
    priority: 'Bình thường (P3)', totalLevels: 1, attachments: [], formData: {},
  } }, 201)).record;
  assert.equal(overdueWorkflow.status, 'Chờ bạn ký duyệt');
  const overdueRow = await testDatabase.query("SELECT id, payload_json FROM collection_records WHERE scope = 'workflow_requests' AND record_key = $1", ['pg-overdue-escalation']);
  assert.equal(overdueRow.rowCount, 1);
  const overduePayload = JSON.parse(overdueRow.rows[0].payload_json);
  const overdueAt = new Date(Date.now() - 60_000).toISOString();
  overduePayload.autoEscalateAt = overdueAt;
  overduePayload.slaDeadlineAt = overdueAt;
  await testDatabase.query('UPDATE collection_records SET payload_json = $1, updated_at = $2 WHERE id = $3', [JSON.stringify(overduePayload), overdueAt, overdueRow.rows[0].id]);
  let overdueAlerts = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    overdueAlerts = (await request('/notifications')).data.filter(notification => notification.type === 'workflow_escalation' && notification.message.includes('PG-REQ-OVERDUE'));
    if (overdueAlerts.length) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(overdueAlerts.length, 1);
  await new Promise(resolve => setTimeout(resolve, 300));
  overdueAlerts = (await request('/notifications')).data.filter(notification => notification.type === 'workflow_escalation' && notification.message.includes('PG-REQ-OVERDUE'));
  assert.equal(overdueAlerts.length, 1);
  const savedOverdueWorkflow = (await request('/collections/workflow_requests/pg-overdue-escalation')).record;
  assert.equal(savedOverdueWorkflow.status, 'Chờ bạn ký duyệt');
  assert.equal(savedOverdueWorkflow.currentLevel, 1);
  assert.equal(savedOverdueWorkflow.currentApproverId, overdueWorkflow.currentApproverId);
  assert.equal(savedOverdueWorkflow.autoEscalationHistory.length, 1); completed += 5;
  const costing = (await request('/collections/finance_costing', 'POST', { record: {
    key: 'pg-costing-contract', code: 'PG-COST-001', projectName: 'PG contract costing', category: 'Hợp đồng kinh tế B2B',
    materialCost: 1, directLabor: 2, infrastructureCost: 3, softwareLicense: 4, overheadCost: 5, totalCost: 999999,
    revenue: 25, profitMargin: 99, status: 'Đang thực hiện', createdBy: 'forged actor', createdById: 'forged-id',
  } }, 201)).record;
  assert.equal(costing.key, costing.code);
  assert.equal(costing.totalCost, 15);
  assert.equal(costing.profitMargin, 40);
  assert.equal(costing.createdById, login.user.id);
  await request('/collections/finance_costing', 'POST', { record: {
    code: 'pg-cost-001', projectName: 'Duplicate code', category: 'Hợp đồng kinh tế B2B',
    materialCost: 0, directLabor: 0, infrastructureCost: 0, softwareLicense: 0, overheadCost: 0, revenue: 0, status: 'Hoàn thành',
  } }, 409);
  await request('/collections/finance_costing/PG-COST-001', 'PATCH', { patch: { status: 'Hoàn thành' } }, 405);
  await loginAs(noteEmployee.email, 'PG-Directive-User-26!Secure');
  await request('/collections/finance_costing', 'GET', undefined, 403);
  await request('/collections/finance_costing', 'POST', { record: {} }, 403);
  await request('/collections/finance_purchase_requests', 'GET', undefined, 403);
  await request('/collections/finance_purchase_requests', 'POST', { record: {} }, 403);
  token = adminToken; completed++;
  await request('/collections/business_org_units', 'POST', { record: {
    key: 'pg-purchase-department', name: 'PG purchasing department', status: 'Hoạt động', isActive: true,
  } }, 201);
  const pgPurchaseSupplier = (await request('/crm/contacts', 'POST', {
    name: 'PG purchase supplier', type: 'supplier', status: 'Đang hợp tác',
  }, 201)).contact;
  const pgPurchaseRequest = (await request('/collections/finance_purchase_requests', 'POST', { record: {
    requestNumber: 'FORGED', status: 'Đã xác định nhà cung cấp', requester: 'Forged', requesterId: 'forged',
    departmentKey: 'pg-purchase-department', deliveryDeadline: '2031-01-01', purpose: 'PostgreSQL purchase request',
    items: [{ itemName: 'PG device', unit: 'Cái', quantity: 2, estimatedUnitPrice: 125 }, { itemName: 'PG cable', unit: 'Sợi', quantity: 3, estimatedUnitPrice: 50 }],
  } }, 201)).record;
  assert.match(pgPurchaseRequest.requestNumber, /^YCMS-\d{4}-\d{4}$/);
  assert.equal(pgPurchaseRequest.requesterId, login.user.id);
  assert.equal(pgPurchaseRequest.status, 'Chờ xác định nhà cung cấp');
  assert.equal(pgPurchaseRequest.estimatedTotal, 400);
  await request('/collections/finance_purchase_requests', 'POST', { record: {
    departmentKey: 'pg-missing-department', deliveryDeadline: '2031-01-01', purpose: 'Missing unit',
    items: [{ itemName: 'Item', unit: 'Cái', quantity: 1, estimatedUnitPrice: 0 }],
  } }, 422);
  await request(`/collections/finance_purchase_requests/${pgPurchaseRequest.key}`, 'PATCH', { patch: { status: 'Đã xác định nhà cung cấp' } }, 422);
  const pgAssignedPurchaseRequest = (await request(`/collections/finance_purchase_requests/${pgPurchaseRequest.key}`, 'PATCH', {
    patch: { supplierKey: pgPurchaseSupplier.key },
  })).record;
  assert.equal(pgAssignedPurchaseRequest.supplierName, pgPurchaseSupplier.name);
  assert.equal(pgAssignedPurchaseRequest.status, 'Đã xác định nhà cung cấp');
  assert.equal(pgAssignedPurchaseRequest.history.at(-1).actorId, login.user.id);
  await request(`/collections/finance_purchase_requests/${pgPurchaseRequest.key}`, 'PATCH', { patch: { supplierKey: pgPurchaseSupplier.key } }, 409);
  await request('/collections/finance_purchase_requests', 'PUT', { records: [] }, 405);
  await request(`/collections/finance_purchase_requests/${pgPurchaseRequest.key}`, 'DELETE', undefined, 409); completed++;
  const pgPurchaseRaceRequest = (await request('/collections/finance_purchase_requests', 'POST', { record: {
    departmentKey: 'pg-purchase-department', deliveryDeadline: '2031-01-01', purpose: 'PostgreSQL concurrent supplier choice',
    items: [{ itemName: 'PG keyboard', unit: 'Cái', quantity: 1, estimatedUnitPrice: 25 }],
  } }, 201)).record;
  const purchaseAssignmentRace = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/collections/finance_purchase_requests/${pgPurchaseRaceRequest.key}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ patch: { supplierKey: pgPurchaseSupplier.key } }),
    });
    return response.status;
  }));
  assert.deepEqual(purchaseAssignmentRace.sort((a, b) => a - b), [200, 409]);
  const pgPurchaseRaceSaved = (await request(`/collections/finance_purchase_requests/${pgPurchaseRaceRequest.key}`)).record;
  assert.equal(pgPurchaseRaceSaved.status, 'Đã xác định nhà cung cấp');
  assert.equal(pgPurchaseRaceSaved.history.length, 2); completed++;
  const totpSetup = await request('/auth/2fa/enrollment', 'POST', {});
  const totpEnabled = await request('/auth/2fa/enrollment/verify', 'POST', { code: totpCode(totpSetup.secret) });
  assert.equal(totpEnabled.backupCodes.length, 10);
  const pgMfaChallenge = await request('/auth/login', 'POST', { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }, 200);
  assert.equal(pgMfaChallenge.mfaRequired, true);
  const pgMfaSession = await request('/auth/2fa/login', 'POST', { challengeToken: pgMfaChallenge.challengeToken, code: totpCode(totpSetup.secret) }, 200);
  token = pgMfaSession.access_token;
  assert.equal((await request('/admin/sessions')).data.find(item => item.key === JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sid).mfaVerified, true);
  await request('/auth/2fa/disable', 'POST', { code: totpCode(totpSetup.secret) });
  completed += 5;
  const pgBackupCaps = await request('/admin/backups');
  assert.equal(pgBackupCaps.capabilities.engine, 'PostgreSQL');
  assert.equal(pgBackupCaps.capabilities.database, true);
  assert.equal(pgBackupCaps.capabilities.fullSystem, true);
  assert.equal(pgBackupCaps.capabilities.restore, true);
  await request('/collections/hr_training_courses', 'POST', { record: { key: 'pg-backup-before', courseCode: 'PG-BK-1', courseName: 'Before PG Backup' } }, 201);
  const pgBackup = (await request('/admin/backups', 'POST', { name: 'PG full backup', type: 'Full System' }, 201)).backup;
  assert.equal(pgBackup.restorable, true);
  await request('/collections/hr_training_courses/pg-backup-before', 'DELETE');
  await request('/collections/hr_training_courses', 'POST', { record: { key: 'pg-backup-after', courseCode: 'PG-BK-2', courseName: 'After PG Backup' } }, 201);
  const pgRestored = await request(`/admin/backups/${pgBackup.key}/restore`, 'POST', { confirmation: pgBackup.code });
  assert.equal(pgRestored.restore.backup, pgBackup.code);
  assert.equal(pgRestored.integrity.summary.errors, 0, JSON.stringify(pgRestored.integrity.checks.filter(item => item.status === 'error')));
  const pgCoursesAfterRestore = (await request('/collections/hr_training_courses')).data.map(item => item.key);
  assert.ok(pgCoursesAfterRestore.includes('pg-backup-before'));
  assert.ok(!pgCoursesAfterRestore.includes('pg-backup-after'));
  completed += 4;
  // Tax Hub + SePay + Pay2S PostgreSQL smoke checks
  const pgTaxPolicy = (await request('/tax-hub/policy')).policy;
  assert.equal(pgTaxPolicy.version, 1);
  const pgApp = await request('/tax-hub/apps', 'POST', { appCode: 'pg-app', name: 'PG App', scopes: ['commerce:write', 'tax:quote', 'tax:read', 'einvoice:read'] }, 201);
  assert.ok(pgApp.apiKey.startsWith('kyk_live_'));
  const pgEventRes = await fetch(`${base}/tax-hub/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pgApp.apiKey}`, 'X-Kiyo-App-Id': 'pg-app', 'Idempotency-Key': 'pg-ev-1' },
    body: JSON.stringify({ eventType: 'wallet.topup', externalId: 'PG-TOP-1', occurredAt: '2026-12-08T01:00:00+07:00', serviceCode: 'WALLET_TOPUP', paymentChannel: 'pay2s', paymentCode: 'KMCNAP999999', grossAmount: 108000 }),
  });
  assert.equal(pgEventRes.status, 201);
  await request('/integrations/pay2s/config', 'PUT', { enabled: true, webhookSecret: 'pg_p2s_token', webhookAuthMode: 'bearer' });
  const pgP2sWh = await fetch(`${base}/integrations/pay2s/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer pg_p2s_token' },
    body: JSON.stringify({ transactions: [{ id: 'pg-p2s-1', gateway: 'MBBank', transactionDate: '2026-12-08 01:00:05', accountNumber: '6666662018', content: 'KMCNAP999999 nap vi', transferType: 'IN', transferAmount: 108000 }] }),
  });
  assert.equal(pgP2sWh.status, 200);
  const pgP2sJson = await pgP2sWh.json();
  assert.equal(pgP2sJson.success, true);
  assert.equal(pgP2sJson.matched, 1);
  const pgSummary = await request('/tax-hub/reports/summary');
  assert.equal(pgSummary.totals.bankMatchedCount, 1);
  completed += 4;
  const quarterLock = { formCode: '01_GTGT', period: '2036-Q1' };
  const competingLocks = await Promise.all([1, 2].map(async () => {
    const response = await fetch(`${base}/tax-hub/return-locks/lock`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(quarterLock),
    });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(competingLocks.map(r => r.status).sort(), [200, 409], JSON.stringify(competingLocks));
  assert.equal(competingLocks.find(r => r.status === 200).body.lock.to, '2036-03-31');
  await request('/tax-hub/return-locks/lock', 'POST', { ...quarterLock, period: '2036-02' }, 409);
  const quarterlyXml = await request('/tax-hub/htkk-export?form=01_GTGT&period=2036-Q1&format=json');
  assert.match(quarterlyXml.xml, /<kyKKhai>Q1\/2036<\/kyKKhai>/);
  await request('/tax-hub/return-locks/unlock', 'POST', { ...quarterLock, reason: 'Đối chiếu trong kỳ' });
  completed += 3;
  const sessions = await request('/admin/sessions');
  const current = sessions.data.find(item => item.current);
  assert.ok(current);
  await request(`/admin/sessions/${current.key}/revoke`, 'POST', { reason: 'PG revocation' });
  await request('/auth/profile', 'GET', undefined, 401); completed++;
  console.log(JSON.stringify({ databaseEngine: 'PostgreSQL', checksPassed: completed, evidence: directory }));
} finally {
  if (server && server.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  if (testDatabase) await testDatabase.end();
  if (created) {
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [database]);
    await admin.query(`DROP DATABASE "${database}"`);
  }
  await admin.end();
}
