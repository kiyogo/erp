import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-registers-test-'));
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env, USE_SQLITE: 'true', PORT: String(port), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'), KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'registers@example.test', SEED_ADMIN_PASSWORD: 'Registers-Test-26!Secure', SEED_ADMIN_EMPLOYEE_CODE: 'TEST-REG', JWT_SECRET: 'isolated-registers-test-secret',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
// Bản ghi của sổ tài sản cố định cũ (finance_fixed_assets) có trước khi gộp: lần khởi động sau phải chép sang danh mục tài sản.
{
  const seeded = new DatabaseSync(env.KIYOVN_DB_PATH);
  const legacyAsset = { key: 'old-1', code: 'TSCD-OLD', name: 'Máy chủ cũ', category: 'Máy móc và thiết bị', department: 'Kỹ thuật', originalValue: 36_000_000, depreciationMonths: 36, accumulatedDepreciation: 3_000_000, commissioningDate: '2026-01-01', serialNumber: 'SN-1' };
  seeded.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES ('ffa-row-1', 'finance_fixed_assets', 'old-1', ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')").run(seeded.prepare('SELECT id FROM users LIMIT 1').get().id, JSON.stringify(legacyAsset));
  seeded.prepare("DELETE FROM system_settings WHERE setting_key = 'finance_fixed_assets_merged_v1'").run();
  seeded.close();
}
const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk; });
server.stderr.on('data', chunk => { logs += chunk; });
after(async () => {
  if (server.exitCode === null) {
    const exited = new Promise(resolve => server.once('exit', resolve));
    server.kill();
    await exited;
  }
});
const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 300; i++) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || i === 299) throw new Error(logs);
  await new Promise(resolve => setTimeout(resolve, 100));
}
const login = await (await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }) })).json();
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.access_token || login.token}` };
async function call(route, method = 'GET', payload) {
  const response = await fetch(`${base}${route}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : {} };
}
const create = (scope, record) => call(`/collections/${scope}`, 'POST', { record });
const patch = (scope, key, body) => call(`/collections/${scope}/${key}`, 'PATCH', { patch: body });

test('sổ kế toán cần hồ sơ kế toán đầy đủ trước khi ghi nhận', async () => {
  assert.equal((await create('finance_equity', { shareholderCode: 'CD-1' })).status, 409);
  const initial = (await call('/system/company-profile')).body.profile;
  const bank = (await call('/finance/bank-accounts', 'POST', { bankName: 'Ngân hàng thử', accountNumber: '0012345', accountHolder: 'Công ty thử', balance: 0, status: 'Đang hoạt động' })).body.account;
  const profile = { ...initial, companyName: 'Công ty thử nghiệm', fullName: 'Công ty thử nghiệm đầy đủ', shortName: 'CTTN', companyCode: 'CT-001', taxCode: '0012345672', businessType: 'Công nghệ', establishedDate: '2020-02-29', registrationDate: '2020-03-01', registrationNo: 'DK-001', registrationIssuer: 'Sở thử', representative: 'Người đại diện', representativeTitle: 'Giám đốc', address: 'Địa chỉ thử', phone: '+84900000000', fax: '0100000000', email: 'office@example.test', website: 'https://example.test', domain: 'portal.example.test', timezone: 'UTC', currency: 'VND', bankAccountId: bank.key, legalForm: 'llc_single', companySize: 'small', industry: 'Công nghệ', accountingRegime: 'TT99', accountingEffectiveDate: '2026-01-01', fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction' };
  const saved = await call('/system/company-profile', 'PUT', profile);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
});

test('sổ cổ đông: vốn góp là số cổ phần nhân mệnh giá, không lưu tỷ lệ và cổ tức tự bịa', async () => {
  const created = await create('finance_equity', { shareClass: 'ordinary', holderKind: 'individual', nationality: 'Việt Nam', shareholderCode: 'cd-001', type: 'Cổ đông sáng lập', fullName: 'Nguyễn Văn A', idNumber: '001099000001', address: 'Hà Nội', sharesCount: 1200, parValue: 10000, joinDate: '2026-01-15', ownershipPercentage: 99, pendingDividend: 123456 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.record.shareholderCode, 'CD-001');
  assert.equal(created.body.record.capitalValue, 12_000_000);
  for (const field of ['ownershipPercentage', 'pendingDividend', 'paidDividends']) assert.equal(created.body.record[field], undefined, field);
  assert.equal((await create('finance_equity', { shareholderCode: 'CD-001', type: 'Cổ đông phổ thông', fullName: 'B', idNumber: '1', address: 'x', sharesCount: 1, parValue: 1, joinDate: '2026-01-01' })).status, 409);
  const base = { type: 'Cổ đông phổ thông', fullName: 'B', idNumber: '1', address: 'x', joinDate: '2026-01-01' };
  for (const [index, bad] of [{ sharesCount: 0, parValue: 10000 }, { sharesCount: 10.5, parValue: 10000 }, { sharesCount: 100, parValue: -1 }, { sharesCount: 1e9, parValue: 1e12 }].entries()) {
    assert.equal((await create('finance_equity', { ...base, shareholderCode: `BAD-${index}`, ...bad })).status, 422, JSON.stringify(bad));
  }
});

test('sổ tài sản cố định của Tài chính đã gộp vào danh mục tài sản; chi phí trả trước: số phái sinh do máy chủ tính, tài khoản 242', async () => {
  const items = (await (await fetch(`${base}/collections/asset_items`, { headers })).json()).data;
  const moved = items.find((item) => item.code === 'TSCD-OLD');
  assert.ok(moved, JSON.stringify(items));
  assert.deepEqual([moved.originalPrice, moved.accumulatedDepreciation, moved.netBookValue, moved.depreciationMonths, moved.inUseDate, moved.assetClass, moved.status, moved.mergedFrom], [36_000_000, 3_000_000, 33_000_000, 36, '2026-01-01', 'Tài sản cố định hữu hình', 'Đang sử dụng', 'finance_fixed_assets']);
  assert.equal((await create('finance_fixed_assets', { code: 'tscd-1', name: 'Máy chủ', category: 'Máy móc và thiết bị', department: 'Kỹ thuật', originalValue: 36_000_000, depreciationMonths: 36, commissioningDate: '2026-01-01' })).status, 409);

  const prepaid = await create('finance_prepaid', { code: 'cptt-1', name: 'Thuê văn phòng', category: 'Chi phí thuê địa điểm', department: 'Hành chính', totalAmount: 100_000_000, allocationMonths: 24, allocatedAmount: 0, startDate: '2026-02-01', accountCode: 'TK 2422' });
  assert.equal(prepaid.status, 201, JSON.stringify(prepaid.body));
  assert.equal(prepaid.body.record.accountCode, '242');
  assert.equal(prepaid.body.record.monthlyAmount, 4_166_667);
  assert.equal(prepaid.body.record.remainingAmount, 100_000_000);
  assert.equal(prepaid.body.record.status, 'Đang phân bổ');
  assert.equal((await create('finance_prepaid', { code: 'CPTT-2', name: 'x', category: 'x', department: 'x', totalAmount: 1000, allocationMonths: 0, startDate: '2026-02-01' })).status, 422);
});

test('S09-DN và sổ khấu hao loại công cụ, kể cả thẻ cũ chưa phân loại dưới ngưỡng', async () => {
  for (const [code, assetClass, originalPrice] of [['CC01', 'Công cụ dụng cụ', 35000000], ['CC02', '', 1500000]]) {
    const asset = await create('asset_items', {
      key: code, code, name: code, barcode: 'B' + code, category: 'Thiết bị IT', department: 'Kỹ thuật',
      assetClass, originalPrice, depreciationMonths: 36, accumulatedDepreciation: 0, status: 'Trong kho',
    });
    assert.equal(asset.status, 201, JSON.stringify(asset.body));
    const result = await create('asset_depreciations', { key: 'dep-' + code, assetKey: asset.body.record.key });
    assert.equal(result.status, 422);
    assert.match(result.body.message, /phân loại và nguyên giá/);
  }
  const res = await call('/finance/reports/center-data?reportId=fixed_assets');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rows.map(r => r[0]), ['TSCD-OLD']);
});

test('chứng thư số: không lưu trạng thái, không trùng serial, lịch sử gia hạn chỉ thêm', async () => {
  const cert = { certNumber: '5401ABCD', provider: 'Nhà cung cấp thử', subjectName: 'Công ty thử nghiệm', signType: 'Cloud CA', authorizedSigner: 'Giám đốc', validFrom: '2026-01-01', validTo: '2027-01-01', renewals: [], status: 'Còn hiệu lực' };
  const created = await create('finance_digital_signatures', cert);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.record.status, undefined, 'trạng thái suy ra theo ngày hết hạn, không lưu');
  assert.equal((await create('finance_digital_signatures', cert)).status, 409);
  assert.equal((await create('finance_digital_signatures', { ...cert, certNumber: 'X2', validTo: '2025-12-31' })).status, 422);
  assert.equal((await create('finance_digital_signatures', { ...cert, certNumber: 'X3', signType: 'Khác' })).status, 422);

  const key = created.body.record.key;
  const renewed = await patch('finance_digital_signatures', key, {
    certNumber: '5401EFGH', validFrom: '2027-01-01', validTo: '2029-01-01',
    renewals: [{ previousCertNumber: '5401ABCD', previousValidFrom: '2026-01-01', previousValidTo: '2027-01-01', note: 'Gia hạn 2 năm' }],
  });
  assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
  assert.equal(renewed.body.record.renewals.length, 1);
  assert.equal(renewed.body.record.renewals[0].recordedBy.length > 0, true);
  assert.equal((await patch('finance_digital_signatures', key, { renewals: [] })).status, 422, 'không được xóa lịch sử gia hạn');
});

test('sổ cổ đông theo Luật Doanh nghiệp 2020: loại cổ phần, giấy tờ, ưu đãi biểu quyết và hạn góp vốn', async () => {
  const shareholder = (code, extra = {}) => ({ shareholderCode: code, type: 'Cổ đông phổ thông', fullName: 'Cổ đông luật', idNumber: '001099000777', address: 'Hà Nội', sharesCount: 100, parValue: 10000, joinDate: '2026-01-01', shareClass: 'ordinary', holderKind: 'individual', nationality: 'Việt Nam', ...extra });
  assert.equal((await create('finance_equity', shareholder('LAW-NOCLASS', { shareClass: '' }))).status, 422);
  assert.equal((await create('finance_equity', shareholder('LAW-NONAT', { nationality: '' }))).status, 422);
  assert.equal((await create('finance_equity', shareholder('LAW-BADID', { idNumber: '123' }))).status, 422);
  assert.equal((await create('finance_equity', shareholder('LAW-VOTE', { shareClass: 'voting_preference' }))).status, 422);
  assert.equal((await create('finance_equity', shareholder('LAW-VOTE-OK', { shareClass: 'voting_preference', type: 'Cổ đông sáng lập', idNumber: '001099000778' }))).status, 201);
  assert.equal((await create('finance_equity', shareholder('LAW-ORG-BAD', { holderKind: 'organization', idNumber: '0012345678' }))).status, 422);
  assert.equal((await create('finance_equity', shareholder('LAW-ORG', { holderKind: 'organization', idNumber: '0012345672', nationality: '' }))).status, 201);
  assert.equal((await create('finance_equity', shareholder('LAW-FOREIGN', { nationality: 'Nhật Bản', idNumber: 'TR1234567' }))).status, 201);
  assert.equal((await create('finance_equity', shareholder('LAW-OVERPAID', { idNumber: '001099000779', paidValue: 2_000_000 }))).status, 422);
  const unpaid = await create('finance_equity', shareholder('LAW-UNPAID', { idNumber: '001099000780', paidValue: 500_000 }));
  assert.equal(unpaid.status, 201, JSON.stringify(unpaid.body));
  assert.ok(unpaid.body.record.legalWarnings.some((warning) => /90 ngày/.test(warning)));
});

test('Phân bổ 242 đúng kỳ, đối chiếu riêng từng thẻ và xử lý phần làm tròn kỳ cuối', async () => {
  assert.equal((await call('/finance/chart-of-accounts/templates/import', 'POST', {})).status, 201);
  const result = await create('finance_prepaid', {
    code: 'PB-ROUND', name: 'Thuê thiết bị', category: 'Thuê', department: 'Kỹ thuật',
    totalAmount: 1000000, allocationMonths: 3, allocatedAmount: 0, startDate: '2026-03-30',
  });
  assert.equal(result.status, 201);
  const url = `/finance/prepaid-expenses/${result.body.record.key}/amortize`;
  const post = (period, extra) => call(url, 'POST', { period, ...extra });
  for (const [period, extra] of [['2026-13'], ['2026-02'], ['2026-03', { entryDate: '2026-03-29' }],
    ['2026-03', { entryDate: '2026-04-01' }], ['2026-03', { targetAccount: 'TK 242' }]]) {
    assert.equal((await post(period, extra)).status, 422);
  }
  const due = async () => (await call('/finance/books/audit-check?period=2026-03')).body.rules
    .find(r => r.code === 'R23_PREPAID_ALLOCATION_DUE').samples.map(s => s.ref).sort();
  assert.deepEqual(await due(), ['CPTT-1', 'PB-ROUND']);
  const first = await post('2026-03');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.record.entryDate, '2026-03-31');
  assert.equal(first.body.record.amount, 333333);
  assert.deepEqual(await due(), ['CPTT-1']);
  assert.equal((await post('2026-03')).status, 409);
  assert.equal((await post('2026-04')).body.record.amount, 333333);
  const last = await post('2026-05');
  assert.equal(last.body.record.amount, 333334);
  assert.equal(last.body.item.remainingAmount, 0);
  assert.equal((await post('2026-06')).status, 409);
});

test('01/GTGT dùng đúng hồ sơ, kỳ, chỉ tiêu XML và không ghi trùng với kết chuyển của Thuế', async () => {
  const declaration = '/finance/tax/vat-declarations';
  const closing = '/tax-hub/vat-closing-post';
  assert.equal((await call('/tax-hub/vat-three-way-reconcile?from=2026-04-01&to=2026-06-30&appCode=one')).status, 422);
  const period = { period: '2026-Q2', from: '2026-04-01', to: '2026-06-30' };
  const body = { ...period, outputVat: 120000, deductibleInputVat: 30000, priorCarriedVat: 5000, totalInputVat: 40000, totalPurchaseBase: 400000, totalSalesBase: 1200000 };
  const report = () => call('/finance/reports/center-data?reportId=vat_three_way&from=2026-04-01&to=2026-06-30');
  assert.deepEqual((await report()).body.rows[1].slice(1, 3), [null, null]);
  for (const extra of [{ to: '2026-06-29' }, { entryDate: '2026-07-01' }, { taxCode: '9999999999' }, { outputVat: -5 }, { priorCarriedVat: 'sai' }, { totalInputVat: 0 }, { totalInputVat: undefined }, { totalSalesBase: 0 }]) {
    assert.equal((await call(declaration, 'POST', { ...body, ...extra })).status, 422);
  }
  const results = await Promise.all([call(declaration, 'POST', body), call(declaration, 'POST', body)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409], JSON.stringify(results.map(r => r.body.message)));
  const { item, glRecord } = results.find(r => r.status === 201).body;
  assert.equal(item.companyName, 'Công ty thử nghiệm');
  assert.equal(glRecord.amount, 35000);
  assert.match(item.xml, /<kyKKhai>Q2\/2026<\/kyKKhai>/);
  assert.match(item.xml, /<kyKKhaiTuNgay>2026-04-01</);
  assert.match(item.xml, /<ct24>40000</);
  assert.match(item.xml, /<ct25>30000</);
  assert.match(item.xml, /<ct35>120000</);
  assert.match(item.xml, /<ct40>85000</);
  assert.deepEqual((await report()).body.rows[1].slice(1, 3), [120000, 30000]);
  const preview = await call('/tax-hub/vat-closing-preview?from=2026-04-01&to=2026-06-30');
  assert.equal(preview.body.period, '2026-Q2');
  assert.equal(preview.body.alreadyPosted, true);
  assert.equal((await call(closing, 'POST', { ...period, forceRecreate: true })).status, 409);
  assert.equal((await call(closing, 'POST', { from: '2026-04-01', to: '2026-04-30' })).status, 409);
  assert.equal((await call(closing, 'POST', { ...period, entryDate: '2026-05-32' })).status, 422);
  assert.equal((await call(closing, 'POST', { ...period, appCode: 'single' })).status, 422);
  const db = new DatabaseSync(env.KIYOVN_DB_PATH);
  try {
    db.prepare("INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('finance_period_locks_v1', ?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value")
      .run(JSON.stringify({ '2026-08': { level: 'hard', month: '2026-08' } }), '2026-08-31');
  } finally {
    db.close();
  }
  const blocked = await call(closing, 'POST', { from: '2026-08-01', to: '2026-08-31' });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.message, /khóa cứng/);
});

test('Đối chiếu GTGT truy ngược khoản lệch bảng kê theo giao dịch, không nhân đôi hóa đơn chung nguồn', async () => {
  const db = new DatabaseSync(env.KIYOVN_DB_PATH);
  const date = '2026-09-08';
  try {
    const event = db.prepare(`INSERT INTO tax_hub_events
      (id, app_code, external_id, idempotency_key, event_type, business_nature, vat_amount, occurred_at, created_at, updated_at)
      VALUES (?, 'erp', ?, ?, 'payment', ?, ?, ?, ?, ?)`);
    for (const [id, nature, vat] of [['sale', 'service_sale', 100], ['skip', 'internal_test', 40], ['refund', 'refund', 15], ['real', 'service_consumption', 80]]) {
      event.run(id, id, id, nature, vat, date, date, date);
    }
    const invoice = db.prepare(`INSERT INTO tax_hub_einvoices
      (id, reference_code, invoice_number, invoice_series, event_id, status, vat_amount, issued_date, created_at, updated_at)
      VALUES (?, ?, ?, 'C26', ?, 'issued', ?, ?, ?, ?)`);
    for (const [no, eventId, vat] of [['01', 'sale', 60], ['02', 'sale', 30], ['03', 'skip', 40], ['04', null, 25], ['05', 'real', 80]]) {
      invoice.run(no, no, no, eventId, vat, date, date, date);
    }
  } finally {
    db.close();
  }
  const result = await call('/tax-hub/vat-three-way-reconcile?from=2026-09-01&to=2026-09-30');
  assert.equal(result.status, 200, result.body.message);
  const { output } = result.body;
  assert.equal(output.portal.vatAmount, 235);
  assert.equal(output.register.vatAmount, 190);
  assert.equal(output.registerDiscrepancyCount, 3);
  assert.deepEqual(output.registerDiscrepancySample.map(row => [row.reference, row.invoiceVat, row.registerVat, row.difference]),
    [['skip', 40, 0, 40], ['refund', 0, -15, 15], ['sale', 90, 100, -10]]);
  assert.deepEqual(output.registerDiscrepancySample[2].invoices.sort(), ['C2601', 'C2602']);
  assert.equal(output.registerDiscrepancySample.reduce((sum, row) => sum + row.difference, 0), output.diffs.portalVsRegister);
});

test('Nháp thay thế đã có phiếu thu vẫn chưa ghi sổ, thuế của hai hóa đơn gốc còn đủ cả ba nguồn', async () => {
  const date = '2026-12-08';
  const db = new DatabaseSync(env.KIYOVN_DB_PATH);
  try {
    const owner = db.prepare('SELECT id FROM users LIMIT 1').get().id;
    const invoice = db.prepare(`INSERT INTO tax_hub_einvoices
      (id, reference_code, invoice_number, invoice_series, status, vat_amount, total_amount, issued_date,
       parent_einvoice_id, adjustment_type, cash_transaction_id, created_at, updated_at)
      VALUES (?, ?, ?, 'TEST', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const record = db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    function gl(key, data) {
      record.run('row-' + key, 'finance_general_ledger', key, owner, JSON.stringify({ key, status: 'Đã ghi sổ cái', ...data }), date, date);
    }
    for (const [no, vat, total, proposed] of [['55', 1818, 20000, 7650], ['194', 909, 10000, 3950]]) {
      const id = 'original-' + no;
      const draft = 'draft-' + no;
      db.prepare(`INSERT INTO finance_cash_transactions
        (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, created_by, created_at, updated_at)
        VALUES (?, ?, 'Thu', 'petty', 'Thu', ?, ?, 'Thử', 'Quỹ', 'Đã hoàn thành', ?, ?, ?)`)
        .run('cash-' + no, 'PT-' + no, proposed, date, owner, date, date);
      invoice.run(id, id, no, 'issued', vat, total, date, null, '', '', date, date);
      invoice.run(draft, draft, '', 'draft', 0, proposed, '', id, 'replace', 'cash-' + no, date, date);
      gl('einvoice:' + id + ':vat', { sourceModule: 'einvoice_output_vat', sourceReference: 'einvoice:' + id,
        entryDate: date, debitAccount: '131', creditAccount: '33311', amount: vat });
      gl('einvoice:' + draft + ':vat', { status: 'Nháp' });
      gl('old-' + no, { einvoiceId: draft, reversedByEntryKey: 'contra-' + no });
      gl('contra-' + no, { einvoiceId: draft, reversesEntryKey: 'old-' + no, sourceModule: 'journal_reversal' });
      gl('other-' + no, { description: 'Tham khảo ' + draft });
    }
    const link = db.prepare(`INSERT INTO document_links (id, source_type, source_id, target_type, target_id, link_type, direction, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'gl_posting', 'internal', ?, ?)`);
    link.run('missing', 'tax_hub_einvoice', 'draft-55', 'tax_hub_gl_entry', 'missing-key', date, date);
    link.run('wrong', 'tax_hub_gl_entry', 'einvoice:original-194:vat', 'tax_hub_einvoice', 'draft-194', date, date);
    record.run('internal-row', 'finance_einvoices', 'internal-test', owner,
      JSON.stringify({ invoiceNumber: 'INT123', ledgerEntryKey: 'missing-key', cashTransactionId: 'cash-55' }), date, date);
    gl('manual', { entryDate: date, debitAccount: '131', creditAccount: '511', amount: 100 });
    link.run('manual-link', 'tax_hub_gl_entry', 'row-manual', 'finance_einvoice', 'internal-test', date, date);
  } finally {
    db.close();
  }
  const report = await call('/tax-hub/vat-three-way-reconcile?from=' + date + '&to=' + date);
  assert.equal(report.status, 200, report.body.message);
  const { output } = report.body;
  assert.deepEqual([output.portal.vatAmount, output.register.vatAmount, output.ledger.vatAmount], [2727, 2727, 2727]);
  assert.equal(output.registerDiscrepancyCount, 0);
  const list = await call('/tax-hub/einvoices/unified?pageSize=all');
  assert.equal(list.status, 200, list.body.message);
  for (const no of ['55', '194']) {
    const original = list.body.data.find(row => row.id === 'original-' + no);
    assert.equal(original.postingStatus, 'posted');
    assert.deepEqual(original.links.replacedByIds, []);
    const draft = list.body.data.find(row => row.id === 'draft-' + no);
    assert.equal(draft.cashSyncStatus, 'synced');
    assert.equal(draft.postingStatus, 'pending');
    assert.equal(draft.links.ledgerEntryKey, '');
    assert.deepEqual(draft.links.glEntryKeys, []);
    const detail = await call('/tax-hub/einvoices/' + draft.id + '/links');
    assert.equal(detail.body.summary.isPostedToGl, false);
    assert.deepEqual(detail.body.glEntries, []);
  }
  const internal = list.body.data.find(row => row.internalKey === 'internal-test');
  assert.equal(internal.links.ledgerEntryKey, 'manual');
  assert.deepEqual(internal.links.glEntryKeys, ['manual']);
  const detail = await call('/tax-hub/einvoices/fe:internal-test/links');
  assert.deepEqual(detail.body.glEntries.map(entry => entry.recordKey), ['manual']);
});
