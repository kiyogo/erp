import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getFreePort } from './helpers/ephemeral-postgres.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-stage-d1-'));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'stage-d1.sqlite');

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  USE_SQLITE: 'true',
  DATABASE_URL: '',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'stage-d1-test-master-key-0123456789abcdef',
  JWT_SECRET: 'stage-d1-test-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'staged1admin@example.test',
  SEED_ADMIN_PASSWORD: 'StageD1Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-D1',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

const seeded = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seeded.status, 0, `seed-admin failed:\n${seeded.stdout}\n${seeded.stderr}`);
const sqliteConn = new DatabaseSync(dbPath);

const server = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
for (let i = 0; i < 120; i += 1) {
  try {
    const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1/health`);
    if (res.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}

after(async () => {
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2500);
    server.once('exit', () => { clearTimeout(t); resolve(); });
  });
  try { sqliteConn.close(); } catch {}
  rmSync(tempDir, { recursive: true, force: true });
});

async function apiJson(route, opts = {}) {
  const res = await fetch(`http://127.0.0.1:${apiPort}/api/v1${route}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const loginRes = await apiJson('/auth/login', {
  method: 'POST',
  body: { email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD },
});
assert.equal(loginRes.status, 200);
const token = loginRes.data.token;

test('parseProductItemType infers platform_fee for Phi san even when description is empty', async () => {
  const { parseProductItemType } = await import('../shopSourcesEngine.mjs');
  assert.equal(parseProductItemType('', 'Phí sàn').itemType, 'platform_fee');
  assert.equal(parseProductItemType('', 'Phí giao dịch cổng thanh toán').itemType, 'transaction_fee');
  assert.equal(parseProductItemType('', 'Sản phẩm phần cứng').itemType, 'goods');
});

test('ACCOUNTING_PROFILE_INCOMPLETE raises RED alert and closes cleanly via update_company_profile', async () => {
  const now = new Date().toISOString();
  sqliteConn.prepare("DELETE FROM system_settings WHERE setting_key = 'company_profile'").run();
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list1 = await apiJson('/alerts?status=open', { token });
  const redAlert = list1.data.alerts.find((a) => a.alertCode === 'ACCOUNTING_PROFILE_INCOMPLETE');
  assert.ok(redAlert, 'Expected ACCOUNTING_PROFILE_INCOMPLETE alert when accounting profile is missing');
  assert.equal(redAlert.severity, 'error');
  assert.equal(redAlert.actionType, 'open_quick_resolve');

  const res = await apiJson(`/alerts/${encodeURIComponent(redAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'update_company_profile',
      values: {
        companyName: 'CONG TY CO PHAN TEST KIYOVN',
        taxCode: '0109998887',
        legalForm: 'joint_stock',
        companySize: 'small',
        industry: 'Phan mem cong nghe thong tin',
        accountingRegime: 'TT99',
        accountingEffectiveDate: '2026-01-01',
        fiscalYearStartMonth: '1',
        fiscalYearStartDay: '1',
        vatMethod: 'deduction',
        representative: 'Nguyen Van A',
        address: 'Ha Noi',
      },
    },
  });
  assert.equal(res.status, 200);

  const list2 = await apiJson('/alerts?status=open', { token });
  assert.ok(!list2.data.alerts.some((a) => a.alertCode === 'ACCOUNTING_PROFILE_INCOMPLETE'));

  const profRes = await apiJson('/system/company-profile', { token });
  assert.equal(profRes.status, 200);
  assert.equal(profRes.data.profile.accountingProfileComplete, true);
});

test('EINVOICE_AMOUNT_MISMATCH detects issued invoice vs bank statement 1 VND diff and resolves with replacement draft', async () => {
  const now = new Date().toISOString();
  const bankId = randomUUID();
  const einvId = randomUUID();
  const bankAcctId = randomUUID();
  const userRow = sqliteConn.prepare('SELECT id FROM users LIMIT 1').get();
  const shopId = randomUUID();

  sqliteConn.prepare(`
    INSERT INTO shop_sources (id, code, name, status, created_at, updated_at)
    VALUES (?, 'SHOP-D1', 'Nguon Test D1', 'active', ?, ?)
  `).run(shopId, now, now);

  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', ?, 'FTD100001', '2026-12-16', 'in', 20000, 'KMCNAPTEST01', ?, ?, ?)
  `).run(bankId, `SEPAY-${bankId}`, shopId, now, now);

  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, event_id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series,
      invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, status, tracking_code, bank_tx_id, shop_id, created_at, updated_at
    ) VALUES (?, ?, 'erp', ?, 'REF-D1-1', 'viettel_sinvoice', 'production', '1/001', '1C26T',
      '1999', '001CQT', '2026-12-16', 'VND', 18183, 10, 1818, 20001,
      ?, ?, 'issued', 'TRK-D1-1', ?, ?, ?, ?)
  `).run(
    einvId,
    randomUUID(),
    `EINV-${einvId}`,
    JSON.stringify({ name: 'Bán cho người tiêu dùng', type: 'individual' }),
    JSON.stringify([{ item_name: 'Dich vu may chu', amount: 20001 }]),
    bankId,
    shopId,
    now,
    now,
  );
  void bankAcctId;
  void userRow;

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listRes = await apiJson('/alerts?status=open', { token });
  const mismatchAlert = listRes.data.alerts.find((a) => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH');
  assert.ok(mismatchAlert, 'Expected EINVOICE_AMOUNT_MISMATCH alert for 20001 vs 20000');
  assert.equal(mismatchAlert.severity, 'error');

  const prefillRes = await apiJson(`/alerts/${encodeURIComponent(mismatchAlert.id)}/prefill`, { token });
  assert.equal(prefillRes.status, 200);
  assert.equal(prefillRes.data.dialogKind, 'fix_einvoice_amount_mismatch');
  assert.equal(prefillRes.data.affectedItems.length, 1);

  const submit = () => apiJson(`/alerts/${encodeURIComponent(mismatchAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_einvoice_amount_mismatch',
      selectedItemIds: [`tax_hub_einvoice:${einvId}`],
      values: {
        einvoiceId: einvId,
        correctTotalAmount: 20000,
        actionMode: 'create_replacement_draft',
        note: 'Thay the chenh lech 1d lam tron',
      },
    },
  });
  const concurrent = await Promise.all([submit(), submit()]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
  assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS n FROM tax_hub_einvoices WHERE parent_einvoice_id = ?').get(einvId).n, 1);

  const listAfter = await apiJson('/alerts?status=open', { token });
  assert.ok(!listAfter.data.alerts.some((a) => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH'));
  const pending = listAfter.data.alerts.find(a => a.alertCode === 'EINVOICE_REPLACEMENT_PENDING');
  assert.ok(pending);
  const review = await apiJson('/alerts/' + pending.id + '/prefill', { token });
  assert.equal(review.data.dialogKind, 'navigate_invoice_review');
  const replacementRow = sqliteConn.prepare('SELECT * FROM tax_hub_einvoices WHERE parent_einvoice_id = ?').get(einvId);
  assert.equal(review.data.affectedItems[0].id, replacementRow.id);
  assert.equal(replacementRow.issued_date, '');
  assert.equal(replacementRow.event_id, null);
  assert.equal(replacementRow.environment, 'production');
  assert.equal(sqliteConn.prepare('SELECT total_amount FROM tax_hub_einvoices WHERE id = ?').get(einvId).total_amount, 20001);
  for (const status of ['processing', 'failed', 'issued']) {
    sqliteConn.prepare('UPDATE tax_hub_einvoices SET status = ? WHERE id = ?').run(status, replacementRow.id);
    assert.equal((await submit()).status, 409);
  }
  sqliteConn.prepare("UPDATE tax_hub_einvoices SET status = 'draft' WHERE id = ?").run(replacementRow.id);
  assert.ok(replacementRow);
  assert.equal(Number(replacementRow.total_amount), 20000);
  assert.equal(replacementRow.status, 'draft');
});

test('GET and PUT /system/company-profile normalize legacy Vietnamese citMethod and vatMethod labels', async () => {
  const legacyProfile = {
    companyName: 'CONG TY CO PHAN KIYOVN',
    taxCode: '5901249295',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'Khấu trừ',
    citMethod: 'Theo thu nhập tính thuế',
    accountingRegime: 'TT99',
  };
  sqliteConn.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES ('company_profile', ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
  `).run(JSON.stringify(legacyProfile), new Date().toISOString());

  const getRes = await apiJson('/system/company-profile', { token });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.profile.vatMethod, 'deduction');
  assert.equal(getRes.data.profile.citMethod, 'taxable_income');

  const putRes = await apiJson('/system/company-profile', {
    method: 'PUT',
    token,
    body: {
      ...getRes.data.profile,
      taxCode: '5901249295',
      legalForm: 'joint_stock',
      companySize: 'micro',
      industry: 'Nghien cuu khoa hoc',
      accountingRegime: 'TT99',
      vatMethod: 'Khấu trừ',
      citMethod: 'Theo thu nhập tính thuế',
    },
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.profile.vatMethod, 'deduction');
  assert.equal(putRes.data.profile.citMethod, 'taxable_income');
  assert.equal(putRes.data.profile.accountingProfileComplete, true);
});

test('fix_einvoice_amount_mismatch preserves exact 20,000 VND under 8% VAT using fractional unit_price', async () => {
  const now = new Date().toISOString();
  const bankId = `bank-20k8-${randomUUID()}`;
  const einvId = `einv-20k8-${randomUUID()}`;
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, content, reconcile_status, created_at, updated_at
    ) VALUES (?, 'sepay', ?, 'MBBank', '6666662018', '2026-12-16', 'in', 20000, 'FT261216888', 'TEST 8 PCT ROUNDING', 'matched', ?, ?)
  `).run(bankId, `ptx-${randomUUID()}`, now, now);
  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, event_id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, issued_date,
      currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, bank_tx_id, created_at, updated_at
    ) VALUES (?, ?, 'erp', ?, ?, 'sepay', 'production', '1', 'C26TKN', '9912', '2026-12-16', 'VND', 18519, 8, 1482, 20001, '{}', ?, 'issued', ?, ?, ?)
  `).run(einvId, randomUUID(), `ext-${randomUUID()}`, `ref-8p-${randomUUID()}`, JSON.stringify([{ item_name: 'Cloud Server', quantity: 1, unit_price: 18519, tax_rate: 8 }]), bankId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listRes = await apiJson('/alerts?status=open', { token });
  const mismatchAlert = listRes.data.alerts.find((a) => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH');
  assert.ok(mismatchAlert);

  const execRes = await apiJson(`/alerts/${encodeURIComponent(mismatchAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_einvoice_amount_mismatch',
      selectedItemIds: [`tax_hub_einvoice:${einvId}`],
      values: { einvoiceId: einvId, correctTotalAmount: 20000, actionMode: 'create_replacement_draft' },
    },
  });
  assert.equal(execRes.status, 200);
  const child = sqliteConn.prepare('SELECT subtotal_amount, vat_rate, vat_amount, total_amount, items_json FROM tax_hub_einvoices WHERE parent_einvoice_id = ?').get(einvId);
  assert.equal(Number(child.subtotal_amount), 18519);
  assert.equal(Number(child.vat_amount), 1481);
  assert.equal(Number(child.total_amount), 20000);
  const childItems = JSON.parse(child.items_json);
  assert.equal(Number(childItems[0].unit_price), 18518.52);
});

test('Stage H1: mark_verified_rounding inserts exact alert_evidence_attachments columns and suppresses mismatch alert', async () => {
  const now = new Date().toISOString();
  const bankId = `bank-mark-${randomUUID()}`;
  const einvId = `einv-mark-${randomUUID()}`;
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, content, reconcile_status, created_at, updated_at
    ) VALUES (?, 'sepay', ?, 'MBBank', '6666662018', '2026-12-16', 'in', 20000, 'FT261216999', 'TEST MARK ROUNDING', 'matched', ?, ?)
  `).run(bankId, `ptx-${randomUUID()}`, now, now);
  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, event_id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, issued_date,
      currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, bank_tx_id, created_at, updated_at
    ) VALUES (?, ?, 'erp', ?, ?, 'sepay', 'production', '1', 'C26TKN', '9913', '2026-12-16', 'VND', 18182, 10, 1819, 20001, '{}', ?, 'issued', ?, ?, ?)
  `).run(einvId, randomUUID(), `ext-${randomUUID()}`, `ref-mark-${randomUUID()}`, JSON.stringify([{ item_name: 'Cloud Server', quantity: 1, unit_price: 18182, tax_rate: 10 }]), bankId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listRes = await apiJson('/alerts?status=open', { token });
  const mismatchAlert = listRes.data.alerts.find((a) => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH');
  assert.ok(mismatchAlert);

  const execRes = await apiJson(`/alerts/${encodeURIComponent(mismatchAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_einvoice_amount_mismatch',
      selectedItemIds: [`tax_hub_einvoice:${einvId}`],
      values: { einvoiceId: einvId, actionMode: 'mark_verified_rounding', reasonNote: 'Chênh lệch 1 đ do làm tròn hóa đơn điện tử' },
    },
  });
  assert.equal(execRes.status, 200);
  const evRow = sqliteConn.prepare('SELECT alert_code, evidence_type, document_number, created_by FROM alert_evidence_attachments WHERE entity_id = ?').get(einvId);
  assert.ok(evRow);
  assert.equal(evRow.alert_code, 'EINVOICE_AMOUNT_MISMATCH');
  assert.equal(evRow.evidence_type, 'rounding_note');

});

test('Nhãn siêu nhỏ không tự chứng minh thuế suất 15% khi thiếu doanh thu kỳ trước', async () => {
  const { calculateCitProjection } = await import('../taxPolicyEngine.mjs');
  const microCit = calculateCitProjection({
    taxYear: 2026,
    previousYearRevenue: null,
    currentYearRevenue: 15_400_000,
    companySize: 'micro',
    profitBeforeTax: 13_255_011,
  });
  assert.equal(microCit.baseRate, 0.20);
  assert.equal(microCit.previousYearRevenueUnknown, true);
  assert.match(microCit.warning, /doanh thu/);
  assert.equal(microCit.payableCit, Math.round(13_255_011 * 0.20));
});

test('Cảnh báo không sửa ngày, thuế đã phát hành hoặc nháp có mã, hoàn tác cả lô và giữ thuế suất 0%', async () => {
  const now = new Date().toISOString();
  const add = sqliteConn.prepare(`INSERT INTO tax_hub_einvoices
    (id, reference_code, status, cqt_code, issued_date, subtotal_amount, vat_rate, vat_amount, total_amount, items_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, '2099-05-02', 101, 0, 99, 100, ?, ?, ?)`);
  const read = id => sqliteConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ?').get(id);
  const insert = (id, status, cqt = '') => add.run(id, id, status, cqt, '[{"quantity":1,"amount":101,"tax_amount":99}]', now, now);
  insert('z-issued', 'issued', 'TEST-CQT');
  insert('z-coded', 'draft', 'TEST-CQT-DRAFT');
  const issued = read('z-issued');
  const coded = read('z-coded');
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alerts = (await apiJson('/alerts?status=open', { token })).data.alerts;
  const url = code => '/alerts/' + alerts.find(a => a.alertCode === code).id;
  const future = url('EINVOICE_FUTURE_DATE');
  const vat = url('EINVOICE_VAT_MATH_MISMATCH');
  const prefill = async path => (await apiJson(path + '/prefill', { token })).data;
  const apply = (path, dialogKind, ids, values) => apiJson(path + '/quick-resolve', {
    method: 'POST', token, body: { dialogKind, selectedItemIds: ids, values },
  });
  assert.equal((await prefill(future)).dialogKind, 'navigate_invoice_review');
  assert.equal((await prefill(vat)).dialogKind, 'navigate_invoice_review');
  assert.equal((await apply(future, 'fix_einvoice_future_date', ['z-issued'], { issuedDate: '2026-12-20' })).status, 409);
  insert('a-draft', 'draft');
  const draft = read('a-draft');
  const editable = await prefill(vat);
  assert.deepEqual(editable.affectedItems.map(i => i.id), ['a-draft']);
  assert.equal(editable.initialValues.vatRate, '0');
  const fix = (ids, vatRate) => apply(vat, 'fix_einvoice_vat_math', ids, { vatRate });
  for (const rate of ['', null, '15', '-1']) assert.equal((await fix(['a-draft'], rate)).status, 422);
  assert.equal((await fix(['a-draft', 'z-issued'], '10')).status, 409);
  assert.equal((await fix(['z-coded'], '10')).status, 409);
  assert.deepEqual(read('a-draft'), draft);
  assert.deepEqual(read('z-issued'), issued);
  assert.deepEqual(read('z-coded'), coded);
  assert.equal((await fix(['a-draft'], '0')).status, 200);
  const updated = read('a-draft');
  assert.deepEqual([updated.subtotal_amount, updated.vat_rate, updated.vat_amount, updated.total_amount], [100, 0, 0, 100]);
  assert.equal(JSON.parse(updated.items_json)[0].tax_amount, 0);
  assert.equal((await prefill(vat)).dialogKind, 'navigate_invoice_review');
});

test('Chênh lệch phiếu thu vẫn hiển thị khi sao kê khớp, không thay thế hóa đơn đã điều chỉnh', async () => {
  const now = new Date().toISOString();
  const owner = sqliteConn.prepare('SELECT id FROM users LIMIT 1').get().id;
  const original = sqliteConn.prepare("SELECT * FROM tax_hub_einvoices WHERE reference_code = 'REF-D1-1'").get();
  sqliteConn.prepare(`INSERT INTO finance_cash_transactions
    (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, created_by, created_at, updated_at)
    VALUES ('cash-diff', 'PT-DIFF', 'Thu', 'petty', 'Thu', 19500, '2026-12-16', 'Thử', 'Quỹ', 'Đã hoàn thành', ?, ?, ?)`)
    .run(owner, now, now);
  sqliteConn.prepare(`INSERT INTO tax_hub_einvoices
    (id, reference_code, status, invoice_number, total_amount, bank_tx_id, cash_transaction_id, created_at, updated_at)
    VALUES ('with-diff', 'with-diff', 'issued', '9930', 20000, ?, 'cash-diff', ?, ?)`).run(original.bank_tx_id, now, now);
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alert = (await apiJson('/alerts?status=open', { token })).data.alerts.find(a => a.alertCode === 'EINVOICE_AMOUNT_MISMATCH');
  const url = '/alerts/' + alert.id;
  const prefill = async () => (await apiJson(url + '/prefill', { token })).data;
  const submit = amount => apiJson(url + '/quick-resolve', {
    method: 'POST', token, body: { dialogKind: 'fix_einvoice_amount_mismatch', selectedItemIds: ['tax_hub_einvoice:with-diff'],
      values: { correctTotalAmount: amount, actionMode: 'create_replacement_draft' } },
  });
  const review = await prefill();
  assert.equal(review.dialogKind, 'navigate_invoice_review');
  assert.equal(review.affectedItems[0].values.correctTotalAmount, 19500);
  assert.equal((await submit(19500)).status, 409);
  sqliteConn.prepare("UPDATE tax_hub_einvoices SET bank_tx_id = '' WHERE id = 'with-diff'").run();
  assert.equal((await prefill()).dialogKind, 'fix_einvoice_amount_mismatch');
  assert.equal((await submit(18000)).status, 409);
  sqliteConn.prepare(`INSERT INTO tax_hub_einvoices
    (id, reference_code, status, parent_einvoice_id, adjustment_type, created_at, updated_at)
    VALUES ('adjustment', 'adjustment', 'issued', 'with-diff', 'adjust', ?, ?)`).run(now, now);
  assert.equal((await prefill()).dialogKind, 'navigate_invoice_review');
  assert.equal((await submit(19500)).status, 409);
  assert.equal(sqliteConn.prepare("SELECT COUNT(*) AS n FROM tax_hub_einvoices WHERE parent_einvoice_id = 'with-diff'").get().n, 1);
  sqliteConn.prepare("UPDATE finance_cash_transactions SET status = 'Đã hủy' WHERE id = 'cash-diff'").run();
  assert.equal((await prefill()).affectedItems.length, 0);
});

test('Cảnh báo không đánh dấu đã ghi sổ nếu chưa có bút toán thật', async () => {
  const id = randomUUID();
  const stamp = new Date().toISOString();
  sqliteConn.prepare(`INSERT INTO finance_input_einvoices
    (id,dedup_key,invoice_number,invoice_date,subtotal_amount,vat_amount,total_amount,status,created_at,updated_at)
    VALUES (?,?, '1101','2026-10-12',100000,10000,110000,'posted',?,?)`).run(id, id, stamp, stamp);
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alert = (await apiJson('/alerts?status=open', { token })).data.alerts.find(a => a.alertCode === 'TAX_INPUT_EINVOICE_UNPOSTED');
  assert.ok(alert);
  const path = '/alerts/' + alert.id;
  const review = (await apiJson(path + '/prefill', { token })).data;
  assert.equal(review.dialogKind, 'navigate_invoice_review');
  assert.equal(review.route, '/admin/finance/purchasing/input-invoices');
  assert.ok(review.affectedItems.some(item => item.id === id));
  const attempt = await apiJson(path + '/quick-resolve', { method: 'POST', token,
    body: { dialogKind: 'create_or_post_input_invoice', values: { inputEinvoiceId: id, totalAmount: 1 } } });
  assert.equal(attempt.status, 409);
  assert.equal(sqliteConn.prepare('SELECT total_amount FROM finance_input_einvoices WHERE id = ?').get(id).total_amount, 110000);
});

test('Contract alert lists only pending signatures and reviews, cannot approve and closes after processing', async () => {
  const stamp = new Date().toISOString();
  const ids = ['Chờ ký', 'Chờ duyệt', 'Dự thảo', 'Đã hết hạn'].map(status => {
    const id = randomUUID();
    sqliteConn.prepare('INSERT INTO contracts (id,code,name,status,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run(id, id, 'Kiểm tra ký', status, stamp, stamp);
    return id;
  });
  const refresh = async () => {
    assert.equal((await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} })).status, 200);
    const list = await apiJson('/alerts?moduleKey=documents&status=open', { token });
    return list.data.alerts.find(a => a.alertCode === 'DOCUMENT_PENDING_REVIEW');
  };
  const alert = await refresh();
  assert.equal(alert.title, '2 hợp đồng chờ ký hoặc duyệt');
  const path = '/alerts/' + alert.id;
  const prefill = (await apiJson(path + '/prefill', { token })).data;
  assert.equal(prefill.dialogKind, 'navigate_contract_review');
  assert.equal(prefill.route, '/admin/documents/contracts');
  assert.deepEqual(prefill.affectedItems.map(i => i.id).sort(), ids.slice(0, 2).sort());
  for (const dialogKind of ['approve_pending_documents', 'navigate_contract_review', 'generic_resolve']) {
    const attempt = await apiJson(path + '/quick-resolve', { method: 'POST', token, body: { dialogKind, values: { docId: ids[0] } } });
    assert.equal(attempt.status, 409);
  }
  assert.equal(sqliteConn.prepare('SELECT status FROM contracts WHERE id = ?').get(ids[0]).status, 'Chờ ký');
  for (const id of ids.slice(0, 2)) sqliteConn.prepare("UPDATE contracts SET status = 'Còn hiệu lực' WHERE id = ?").run(id);
  assert.equal(await refresh(), undefined);
});

test('Purchase evidence reuses an existing cash payment and keeps an invoice-less cost under review', async () => {
  const actorId = sqliteConn.prepare('SELECT id FROM users WHERE email = ?').get(env.SEED_ADMIN_EMAIL).id;
  const createdAt = new Date().toISOString();
  for (const disallowed of [false, true]) {
    const linkType = 'payment_settlement';
    const cashId = randomUUID();
    sqliteConn.prepare(`INSERT INTO finance_cash_transactions
      (id, code, source, transaction_type, category, amount, transaction_date, counterparty, note, account_name, status, created_by, created_at, updated_at)
      VALUES (?, ?, 'bank', 'Chi', 'Chi phí dịch vụ', 1200000, '2026-12-15', 'NCC kiểm thử', 'Dịch vụ chưa có hóa đơn', 'Ngân hàng kiểm thử', 'Đã hoàn thành', ?, ?, ?)`)
      .run(cashId, 'PC-TEST-' + cashId.slice(0, 8), actorId, createdAt, createdAt);
    const glId = randomUUID();
    sqliteConn.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
      .run(glId, 'cash-voucher:' + cashId, actorId, JSON.stringify({ status: 'Đã ghi sổ', citNonDeductible: false }), createdAt, createdAt);
    const beforeCash = sqliteConn.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n;
    const beforeGl = sqliteConn.prepare("SELECT COUNT(*) AS n FROM collection_records WHERE scope = 'finance_general_ledger'").get().n;
    const created = await apiJson('/finance/documents', { method: 'POST', token, body: {
      documentType: 'purchase', subtype: 'Đơn mua hàng', partnerName: 'NCC kiểm thử', description: 'Lưu hồ sơ để xét chi phí',
      amount: 1200000, paidAmount: 0, documentDate: '2026-12-15', status: 'Chờ xử lý', vatRate: 0, vatAmount: 0,
      terms: { purchaseMode: 'domestic_non_stock', invoiceMode: 'without_invoice', invoiceAbsenceReason: 'unknown', citNonDeductible: disallowed, nonCashVatEligible: false },
    } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const documentId = created.data.document.key;
    const body = { direction: 'out', sourceType: 'cash_transaction', sourceId: cashId, targetType: 'finance_document', targetId: documentId,
      linkType, allocatedAmount: 1200000, certainty: 'confirmed' };
    const attached = await apiJson('/document-links/confirm', { method: 'POST', token, body });
    assert.equal(attached.status, 201, JSON.stringify(attached.data));
    const repeat = await apiJson('/document-links/confirm', { method: 'POST', token, body });
    assert.equal(repeat.status, 200);
    if (linkType === 'payment_settlement') {
      assert.equal(sqliteConn.prepare('SELECT paid_amount FROM finance_documents WHERE id = ?').get(documentId).paid_amount, 1200000);
      assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS n FROM document_links WHERE target_id = ? AND status = ?').get(documentId, 'active').n, 1);
    }
    const source = sqliteConn.prepare('SELECT purchase_purpose, note FROM finance_cash_transactions WHERE id = ?').get(cashId);
    assert.equal(source.purchase_purpose === 'no_invoice_b4_non_deductible', disallowed);
    assert.equal(source.note.includes('B4'), disallowed);
    const ledger = JSON.parse(sqliteConn.prepare('SELECT payload_json FROM collection_records WHERE id = ?').get(glId).payload_json);
    assert.equal(ledger.citNonDeductible, disallowed);
    assert.equal(ledger.taxAdjustmentTag === 'B4_NON_DEDUCTIBLE', disallowed);
    assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS n FROM finance_cash_transactions').get().n, beforeCash);
    assert.equal(sqliteConn.prepare("SELECT COUNT(*) AS n FROM collection_records WHERE scope = 'finance_general_ledger'").get().n, beforeGl);
    const doc = created.data.document;
    assert.equal(doc.vatAmount, 0);
    assert.equal(doc.terms.nonCashVatEligible, false);
    assert.equal(doc.terms.citNonDeductible, disallowed);
  }
});
