import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getFreePort } from './helpers/ephemeral-postgres.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
  renderInvoiceTemplate,
} from '../invoiceComplianceRules.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '../..');
const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-alerts-batch-'));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'alerts-batch.sqlite');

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
  KIYOVN_MASTER_KEY: 'alerts-batch-test-master-key-0123456789abcdef',
  JWT_SECRET: 'alerts-batch-test-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'alertsbatchadmin@example.test',
  SEED_ADMIN_PASSWORD: 'AlertsBatchAdmin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-BATCH',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
};

const seeded = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seeded.status, 0, `seed-admin failed:\n${seeded.stdout}\n${seeded.stderr}`);
const sqliteConn = new DatabaseSync(dbPath);

const server = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLogs = '';
server.stdout.on('data', (d) => { serverLogs += d.toString(); });
server.stderr.on('data', (d) => { serverLogs += d.toString(); });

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
const adminRow = sqliteConn.prepare('SELECT id FROM users WHERE email = ?').get(env.SEED_ADMIN_EMAIL);
const adminId = adminRow.id;

test('All alert routes in backend engines resolve to real frontend routes in GenericModulePage (zero 404)', () => {
  const gmp = readFileSync(path.join(repoRoot, 'legacy/web/src/components/generic/GenericModulePage.tsx'), 'utf8');
  const routeFiles = [
    path.join(apiDir, 'contextualAlertsEngine.mjs'),
    path.join(apiDir, 'alertQuickResolveEngine.mjs'),
    path.join(apiDir, 'vicoInteractiveCards.mjs'),
  ];
  const prefixMatches = [
    '/business/travel', '/hr/surveys', '/hr/certificates', '/hr/rewards', '/hr/history',
    '/attendance/shifts', '/attendance/timesheet', '/attendance/overtime', '/attendance/requests',
    '/finance/cash/loans', '/finance/cash/transactions', '/finance/cash/bank',
    '/finance/payroll', '/finance/e-invoice', '/digital-signature/', '/finance/digital-signature/',
    '/finance/tax', '/finance/budget', '/finance/costing', '/finance/fixed-assets', '/finance/depreciation',
    '/finance/prepaid-expenses', '/finance/equity', '/finance/advances', '/finance/general',
    '/finance/purchasing', '/finance/sales', '/finance/inventory', '/crm', '/assets', '/plans',
    '/documents', '/files', '/workflows', '/meeting-rooms', '/services', '/reports/', '/notifications',
  ];

  const badRoutes = [];
  for (const f of routeFiles) {
    const txt = readFileSync(f, 'utf8');
    for (const m of txt.matchAll(/route:\s*['"`](\/admin\/[a-zA-Z0-9_/?=&-]+)['"`]/g)) {
      const fullRoute = m[1];
      const pathOnly = fullRoute.split('?')[0].split('#')[0];
      const sub = pathOnly.replace(/^\/admin/, '');
      const exactHit = gmp.includes(`'${sub}'`) || gmp.includes(`'${pathOnly}'`);
      const prefixHit = prefixMatches.some((px) => sub === px || sub.startsWith(`${px}/`) || sub.startsWith(px));
      const insuranceHit = /^\/insurance\/(overview|labor|adjustments|regimes|card|voluntary|contributions|expenses)$/.test(sub);
      if (!exactHit && !prefixHit && !insuranceHit) {
        badRoutes.push(`${path.basename(f)} -> ${fullRoute}`);
      }
    }
  }
  assert.deepEqual(badRoutes, [], `Found 404 alert routes: ${badRoutes.join(', ')}`);
});

test('Alert banner and modal UI contain zero underline decorations', () => {
  const bannerSrc = readFileSync(path.join(repoRoot, 'legacy/web/src/components/ContextualAlertBanner.tsx'), 'utf8');
  const modalSrc = readFileSync(path.join(repoRoot, 'legacy/web/src/components/AlertQuickResolveModal.tsx'), 'utf8');
  const taskbarSrc = readFileSync(path.join(repoRoot, 'legacy/web/src/os/OsTaskbar.tsx'), 'utf8');
  const notifSrc = readFileSync(path.join(repoRoot, 'legacy/web/src/components/notification/NotificationDropdown.tsx'), 'utf8');
  for (const [name, src] of [['ContextualAlertBanner', bannerSrc], ['AlertQuickResolveModal', modalSrc], ['OsTaskbar', taskbarSrc], ['NotificationDropdown', notifSrc]]) {
    assert.ok(!/textDecoration:\s*['"]underline['"]/i.test(src), `${name} must not apply underline styling`);
    assert.ok(!src.includes('\u00B7'), `${name} must not contain middle-dot (U+00B7)`);
  }
  for (const f of ['contextualAlertsEngine.mjs', 'alertQuickResolveEngine.mjs', 'alertComplianceGuide.mjs']) {
    const src = readFileSync(path.join(apiDir, f), 'utf8');
    assert.ok(!src.includes('\u00B7'), `${f} must not contain middle-dot (U+00B7)`);
  }
});

test('Deleting a contract immediately purges stale notifications and closes contract alerts', async () => {
  const now = new Date().toISOString();
  const soonDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const contractId = randomUUID();
  const contractCode = 'HDDV-TEST-DEL-99';

  sqliteConn.prepare(`
    INSERT INTO contracts (
      id, code, name, contract_category, party_b_type, party_b_name, employee_code, employee_name,
      employee_user_id, contract_type, position, department, start_date, end_date, salary, contract_value, status, created_at, updated_at
    ) VALUES (?, ?, 'Hop dong sap het han test', 'service', 'organization', 'Doi tac Test', 'DT-99', 'Doi tac Test', ?, 'Dich vu', '', '', '2026-01-01', ?, '0', '50000000', 'Còn hiệu lực', ?, ?)
  `).run(contractId, contractCode, adminId, soonDate, now, now);

  sqliteConn.prepare(`
    INSERT INTO notifications (id, user_id, title, message, type, link, is_read, created_at)
    VALUES (?, ?, 'Hợp đồng sắp hết hạn', ?, 'contract', '/admin/hr/contracts', 0, ?)
  `).run(randomUUID(), adminId, `Hợp đồng ${contractCode} của Doi tac Test hết hạn ngày ${soonDate}.`, now);

  const evalBefore = await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  assert.equal(evalBefore.status, 200);
  const openBefore = await apiJson('/alerts?status=open', { token });
  assert.ok(openBefore.data.alerts.some((a) => a.entityId === contractId && a.alertCode === 'CONTRACT_EXPIRING_SOON'));

  const delRes = await apiJson(`/contracts/${encodeURIComponent(contractId)}`, { method: 'DELETE', token });
  assert.equal(delRes.status, 200);

  const notifAfter = sqliteConn.prepare("SELECT * FROM notifications WHERE link = '/admin/hr/contracts' AND message LIKE ?").all(`%${contractCode}%`);
  assert.equal(notifAfter.length, 0, 'Deleted contract notifications must be pruned immediately');

  const openAfter = await apiJson('/alerts?status=open', { token });
  assert.ok(!openAfter.data.alerts.some((a) => a.entityId === contractId), 'Deleted contract alert must auto-close immediately');
});

test('Company profile alert reads system_settings and clears when updated via quick-resolve', async () => {
  const now = new Date().toISOString();
  sqliteConn.prepare("DELETE FROM system_settings WHERE setting_key = 'company_profile'").run();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PT-COMP-CHECK', 'Thu', 'bank', 'Thu ban hang', 100000, '2026-12-15', 'Khach Test', 'MBBank', 'Đã hoàn thành', 'Check company profile', ?, ?, ?)
  `).run(randomUUID(), adminId, now, now);

  const eval1 = await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  assert.equal(eval1.status, 200);
  const list1 = await apiJson('/alerts?status=open', { token });
  const compAlert = list1.data.alerts.find((a) => a.alertCode === 'COMPANY_PROFILE_INCOMPLETE');
  assert.ok(compAlert, 'Expected COMPANY_PROFILE_INCOMPLETE when system_settings has no company_profile');
  assert.equal(compAlert.actionPayload.route, '/admin/settings/system');

  const res = await apiJson(`/alerts/${encodeURIComponent(compAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'update_company_profile',
      values: {
        companyName: 'CONG TY CO PHAN TEST KIYOVN',
        taxCode: '0109998887',
        representative: 'Nguyen Van A',
        address: 'Ha Noi',
      },
    },
  });
  assert.equal(res.status, 200);

  const list2 = await apiJson('/alerts?status=open', { token });
  assert.ok(!list2.data.alerts.some((a) => a.alertCode === 'COMPANY_PROFILE_INCOMPLETE'), 'COMPANY_PROFILE_INCOMPLETE must close after updating system_settings');
});

test('Deep business checks detect pending/duplicate cash vouchers and batch selectedItemIds resolves all in one dialog', async () => {
  const now = new Date().toISOString();
  const c1 = randomUUID();
  const c2 = randomUUID();
  const c3 = randomUUID();
  for (const [id, code] of [[c1, 'PT-PEND-01'], [c2, 'PT-PEND-02'], [c3, 'PT-PEND-03']]) {
    sqliteConn.prepare(`
      INSERT INTO finance_cash_transactions (
        id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
      ) VALUES (?, ?, 'Thu', 'bank', 'Thu ban hang', 250000, '2026-12-15', 'Khach Test Batch', 'MBBank', 'Chờ duyệt', 'Thu test', ?, ?, ?)
    `).run(id, code, adminId, now, now);
  }

  const eval1 = await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  assert.equal(eval1.status, 200);
  const list1 = await apiJson('/alerts?status=open', { token });
  const pendingAlert = list1.data.alerts.find((a) => a.alertCode === 'CASH_VOUCHER_PENDING_APPROVAL');
  const dupAlert = list1.data.alerts.find((a) => a.alertCode === 'CASH_DUPLICATE_VOUCHER_SUSPECT');
  assert.ok(pendingAlert, 'Expected CASH_VOUCHER_PENDING_APPROVAL alert');
  assert.ok(dupAlert, 'Expected CASH_DUPLICATE_VOUCHER_SUSPECT alert');

  const prefillRes = await apiJson(`/alerts/${encodeURIComponent(pendingAlert.id)}/prefill`, { token });
  assert.equal(prefillRes.status, 200);
  assert.equal(prefillRes.data.dialogKind, 'approve_cash_vouchers');
  assert.equal(prefillRes.data.affectedItems.length, 3);

  const batchRes = await apiJson(`/alerts/${encodeURIComponent(pendingAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'approve_cash_vouchers',
      values: { decision: 'Đã hoàn thành', note: 'Duyet hang loat 3 phieu' },
      selectedItemIds: [c1, c2, c3],
    },
  });
  assert.equal(batchRes.status, 200);

  const stillPending = sqliteConn.prepare("SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE status = 'Chờ duyệt'").get();
  assert.equal(Number(stillPending.cnt), 0, 'All 3 checked vouchers must be approved in 1 batch request');

  const list2 = await apiJson('/alerts?status=open', { token });
  assert.ok(!list2.data.alerts.some((a) => a.alertCode === 'CASH_VOUCHER_PENDING_APPROVAL'));
});

test('Invoice compliance rules detect all payment intermediaries and render {{...}} API templates cleanly', () => {
  for (const badName of [
    'Ví MoMo',
    'CONG TY CO PHAN DICH VU DI DONG TRUC TUYEN',
    'CONG TY CO PHAN SHOPEEPAY',
    'CONG TY CO PHAN ZION',
    'ZaloPay',
    'VNPay',
    'TheSieuRe',
  ]) {
    const det = detectPaymentIntermediaryBuyer(badName);
    assert.ok(det.isIntermediary, `Expected intermediary match for "${badName}"`);
  }
  assert.equal(detectPaymentIntermediaryBuyer(DEFAULT_CONSUMER_BUYER_NAME).isIntermediary, false);
  assert.equal(detectPaymentIntermediaryBuyer('Công ty TNHH Công nghệ An Phát').isIntermediary, false);
  assert.equal(isCustomNonDefaultBuyerName(DEFAULT_CONSUMER_BUYER_NAME), false);
  assert.equal(isCustomNonDefaultBuyerName('{{buyer_name}}'), false);
  assert.equal(isCustomNonDefaultBuyerName('Nguyen Van A'), true);
  assert.equal(
    renderInvoiceTemplate('{{buyer_name}}', { buyer_name: 'Trần Văn B' }),
    'Trần Văn B',
  );
  assert.equal(
    renderInvoiceTemplate('{{product_name}} - {{order_code}}', { product_name: 'Gói Cloud', order_code: 'ORD-01' }),
    'Gói Cloud - ORD-01',
  );
  assert.equal(renderInvoiceTemplate('{{buyer_name}}', {}), '');
});

test('EINVOICE_PAYMENT_INTERMEDIARY_BUYER raises RED alert and pre-issue check flags Ví MoMo / Zion buyers', async () => {
  const now = new Date().toISOString();
  const invDraftId = randomUUID();
  const invIssuedId = randomUUID();

  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, reference_code, invoice_number, cqt_code, status, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, issued_date, created_at, updated_at
    ) VALUES (?, 'TESTAPP', 'REF-MOMO-DRAFT', '', '', 'draft', 10000, 10, 1000, 11000, ?, ?, '2026-12-16', ?, ?)
  `).run(
    invDraftId,
    JSON.stringify({ type: 'individual', name: 'Ví MoMo', taxCode: '' }),
    JSON.stringify([{ item_code: 'SP1', item_name: 'Gói dịch vụ máy chủ', unit: 'Lần', quantity: 1, unit_price: 10000, tax_rate: 10 }]),
    now,
    now,
  );

  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, reference_code, invoice_number, cqt_code, status, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, issued_date, created_at, updated_at
    ) VALUES (?, 'TESTAPP', 'REF-ZION-ISSUED', '1599', 'CQT-TEST-1599', 'issued', 20000, 10, 2000, 22000, ?, ?, '2026-12-16', ?, ?)
  `).run(
    invIssuedId,
    JSON.stringify({ type: 'individual', name: 'CONG TY CO PHAN ZION', taxCode: '' }),
    JSON.stringify([{ item_code: 'SP1', item_name: 'Gói dịch vụ máy chủ', unit: 'Lần', quantity: 1, unit_price: 20000, tax_rate: 10 }]),
    now,
    now,
  );

  const evalRes = await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  assert.equal(evalRes.status, 200);
  const alertsRes = await apiJson('/alerts?status=open', { token });
  const redAlert = alertsRes.data.alerts.find((a) => a.alertCode === 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER');
  assert.ok(redAlert, 'Expected RED alert EINVOICE_PAYMENT_INTERMEDIARY_BUYER');
  assert.equal(redAlert.severity, 'error', 'Intermediary buyer alert must have RED severity=error');

  const prefillRes = await apiJson(`/alerts/${encodeURIComponent(redAlert.id)}/prefill`, { token });
  assert.equal(prefillRes.status, 200);
  assert.ok(prefillRes.data.affectedItems.length >= 2, 'Prefill must list both Ví MoMo draft and Zion issued invoice');

  const preCheck = await apiJson('/tax-hub/einvoices/pre-issue-check', {
    method: 'POST',
    token,
    body: { ids: [invDraftId] },
  });
  assert.equal(preCheck.status, 200);
  assert.equal(preCheck.data.intermediaryBuyerCount, 1);
  assert.equal(preCheck.data.requiresConfirmation, true);

  const unifiedRes = await apiJson('/tax-hub/einvoices/unified?legalStatus=intermediary_buyer', { token });
  assert.equal(unifiedRes.status, 200);
  assert.ok(unifiedRes.data.warningSummary.intermediaryBuyerDraftCount >= 1);
  assert.ok(unifiedRes.data.warningSummary.intermediaryBuyerIssuedCount >= 1);
  assert.ok(unifiedRes.data.data.some((row) => row.referenceCode === 'REF-MOMO-DRAFT' && row.hasIntermediaryBuyer === true));

  const fixRes = await apiJson(`/alerts/${encodeURIComponent(redAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_einvoice_buyer_name',
      values: { buyerName: DEFAULT_CONSUMER_BUYER_NAME },
      selectedItemIds: [invDraftId],
    },
  });
  assert.equal(fixRes.status, 200);
  const afterRow = sqliteConn.prepare('SELECT buyer_json FROM tax_hub_einvoices WHERE id = ?').get(invDraftId);
  assert.equal(JSON.parse(afterRow.buyer_json).name, DEFAULT_CONSUMER_BUYER_NAME);
});

test('Shop sources block intermediary buyers and support multi-product CRUD with product images', async () => {
  const badShop = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'BADSHOP',
      name: 'Shop sai người mua',
      defaultBuyerName: 'Ví MoMo',
      defaultItemName: 'Gói sản phẩm A',
    },
  });
  assert.equal(badShop.status, 422, 'Creating a revenue source with intermediary buyer name must be rejected');

  const createShop = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'WEBMAIN',
      name: 'Website bán hàng chính',
      defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME,
      buyerNameTemplate: '{{buyer_name}}',
      itemNameTemplate: '{{product_name}}',
      defaultItemName: 'Gói Cloud Cơ Bản',
      defaultItemCode: 'CLD-01',
      defaultUnit: 'Gói',
      defaultVatRate: 10,
    },
  });
  assert.equal(createShop.status, 201);
  const shopId = createShop.data.shop.id;
  assert.equal(createShop.data.shop.defaultBuyerName, DEFAULT_CONSUMER_BUYER_NAME);
  assert.equal(createShop.data.shop.buyerNameTemplate, '{{buyer_name}}');

  const sampleImg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const createProd1 = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'PRD-01',
      name: 'Máy chủ đám mây Pro',
      unit: 'Tháng',
      unitPrice: 250000,
      vatRate: 10,
      imageUrl: sampleImg,
      apiSku: 'cloud-pro',
      isDefault: true,
    },
  });
  assert.equal(createProd1.status, 201);
  const prod1Id = createProd1.data.product.id;
  assert.equal(createProd1.data.product.imageUrl, sampleImg);
  assert.equal(createProd1.data.product.isDefault, true);

  const createProd2 = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'PRD-02',
      name: 'Tên miền .vn',
      unit: 'Năm',
      unitPrice: 550000,
      vatRate: 10,
      imageUrl: 'https://example.com/domain.png',
      apiSku: 'domain-vn',
      isDefault: false,
    },
  });
  assert.equal(createProd2.status, 201);

  const listProds = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products`, { token });
  assert.equal(listProds.status, 200);
  assert.equal(listProds.data.products.length, 3, '1 auto-seeded default product + 2 newly created products = 3');
  assert.equal(listProds.data.shop.defaultItemName, 'Máy chủ đám mây Pro');

  const updateProd2 = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products/${encodeURIComponent(createProd2.data.product.id)}`, {
    method: 'PUT',
    token,
    body: {
      name: 'Tên miền .vn cao cấp',
      unitPrice: 600000,
    },
  });
  assert.equal(updateProd2.status, 200);
  assert.equal(updateProd2.data.product.name, 'Tên miền .vn cao cấp');

  const delProd1 = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products/${encodeURIComponent(prod1Id)}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(delProd1.status, 200);

  const listAfterDel = await apiJson(`/shop-sources/${encodeURIComponent(shopId)}/products`, { token });
  assert.equal(listAfterDel.data.products.length, 2);

  const shopsList = await apiJson('/shop-sources', { token });
  const refreshedShop = shopsList.data.shops.find((s) => s.id === shopId);
  assert.equal(refreshedShop.productCount, 2);
});

test('Vietnamese accounting law evidence enforcement: rejects unbacked cash-out resolution (422) and accepts real uploaded PDF evidence', async () => {
  const now = new Date().toISOString();
  const cashOutId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PC-5M5-TEST', 'Chi', 'bank', 'Chi mua linh kien', 5500000, '2026-12-16', 'Shopee Linh Kien', 'MBBank', 'Đã hoàn thành', 'Mua linh kien may chu 5.5tr', ?, ?, ?)
  `).run(cashOutId, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list1 = await apiJson('/alerts?status=open', { token });
  const cashOutAlert = list1.data.alerts.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.ok(cashOutAlert, 'Expected CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.equal(cashOutAlert.severity, 'error', 'Cash-out >= 5M must be RED severity=error per VAT Law 48/2024');

  const prefill = await apiJson(`/alerts/${encodeURIComponent(cashOutAlert.id)}/prefill`, { token });
  assert.equal(prefill.status, 200);
  assert.equal(prefill.data.complianceGuide.requiresEvidence, true);
  assert.ok(prefill.data.affectedItems.some((it) => it.code === 'PC-5M5-TEST' && Array.isArray(it.details) && it.details.length >= 4));

  // Attempting to fabricate Purchase Order WITHOUT evidence must fail 422!
  const blocked = await apiJson(`/alerts/${encodeURIComponent(cashOutAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'create_purchase_order',
      values: { code: 'DMH-NO-EV', docDate: '2026-12-16', partnerName: 'Shopee Linh Kien', amount: 5500000, purpose: 'fixed_asset', description: 'Test' },
      selectedItemIds: [`cash_transaction:${cashOutId}`],
    },
  });
  assert.equal(blocked.status, 422, 'Must block creating purchase doc without real legal evidence');

  // Upload real PDF evidence file
  const pdfBytes = Buffer.from('%PDF-1.4\n%Test Invoice Evidence\n', 'utf8');
  const upRes = await apiJson('/alerts/evidence/upload', {
    method: 'POST',
    token,
    body: {
      alertId: cashOutAlert.id,
      alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
      fileName: 'hoa-don-dau-vao-5m5.pdf',
      mimeType: 'application/pdf',
      contentBase64: pdfBytes.toString('base64'),
      documentNumber: 'HD-NCC-001',
      note: 'Hoa don GTGT dau vao kem UNC',
    },
  });
  assert.equal(upRes.status, 201);
  const attId = upRes.data.attachment.id;

  // Verify evidence download serves the exact file
  const dlResp = await fetch(`http://127.0.0.1:${apiPort}/api/v1/alerts/evidence/${encodeURIComponent(attId)}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(dlResp.status, 200);
  const dlBuf = Buffer.from(await dlResp.arrayBuffer());
  assert.equal(dlBuf.toString('utf8'), pdfBytes.toString('utf8'));

  // Now resolve WITH uploaded evidence -> succeeds & closes alert!
  const okRes = await apiJson(`/alerts/${encodeURIComponent(cashOutAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'create_purchase_order',
      values: { code: 'DMH-WITH-EV', docDate: '2026-12-16', partnerName: 'Shopee Linh Kien', amount: 5500000, purpose: 'fixed_asset', description: 'Mua linh kien may chu' },
      selectedItemIds: [`cash_transaction:${cashOutId}`],
      evidenceAttachmentIds: [attId],
      evidenceDocumentNumber: 'HD-NCC-001',
    },
  });
  assert.equal(okRes.status, 200);

  const list2 = await apiJson('/alerts?status=open', { token });
  assert.ok(!list2.data.alerts.some((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC'), 'Alert must close after real evidence attached');
});

test('Cross-module buyer validation detects & fixes intermediary buyers in Sales Docs, Cash Receipts, and Cross-Doc mismatches, and skips false B2C Sales Order alerts', async () => {
  const now = new Date().toISOString();
  const saleBadId = randomUUID();
  const cashBadId = randomUUID();
  const b2cInvId = randomUUID();
  const saleMismatchId = randomUUID();
  const einvMismatchId = randomUUID();

  // 1. Small B2C consumer e-invoice (10k, no taxCode) -> should NOT trigger EINVOICE_WITHOUT_SALES_ORDER
  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, reference_code, invoice_number, cqt_code, status, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, issued_date, shop_id, created_at, updated_at
    ) VALUES (?, 'WEB', 'REF-B2C-10K', '1601', 'CQT-B2C-1601', 'issued', 9091, 10, 909, 10000, ?, ?, '2026-12-16', '', ?, ?)
  `).run(
    b2cInvId,
    JSON.stringify({ type: 'individual', name: DEFAULT_CONSUMER_BUYER_NAME, taxCode: '' }),
    JSON.stringify([{ item_code: 'SP1', item_name: 'Gói Cloud', unit: 'Lần', quantity: 1, unit_price: 9091, tax_rate: 10 }]),
    now,
    now,
  );

  // 2. Sales Order with CONG TY CO PHAN ZION
  sqliteConn.prepare(`
    INSERT INTO finance_documents (
      id, document_type, code, subtype, partner_name, description, amount, paid_amount, document_date, due_date, status, created_by, created_at, updated_at
    ) VALUES (?, 'sale', 'DBH-ZION-01', 'Đơn đặt hàng', 'CONG TY CO PHAN ZION', 'Don ban hang sai KH', 10000, 10000, '2026-12-16', '2026-12-16', 'Đã duyệt', ?, ?, ?)
  `).run(saleBadId, adminId, now, now);

  // 3. Cash receipt with Ví MoMo
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PT-MOMO-01', 'Thu', 'bank', 'Thu ban hang', 15000, '2026-12-16', 'Ví MoMo', 'MBBank', 'Đã hoàn thành', 'MOMO nap dich vu', ?, ?, ?)
  `).run(cashBadId, adminId, now, now);

  // 4. Cross-doc mismatch: Sales Order says "Nguyen Van X" linked to CQT E-Invoice saying "Công ty TNHH Sao Mai"
  sqliteConn.prepare(`
    INSERT INTO finance_documents (
      id, document_type, code, subtype, partner_name, description, amount, paid_amount, document_date, due_date, status, created_by, created_at, updated_at
    ) VALUES (?, 'sale', 'DBH-MISMATCH-01', 'Đơn đặt hàng', 'Nguyen Van X', 'Dich vu', 500000, 500000, '2026-12-16', '2026-12-16', 'Đã duyệt', ?, ?, ?)
  `).run(saleMismatchId, adminId, now, now);
  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, reference_code, invoice_number, cqt_code, status, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, issued_date, shop_id, created_at, updated_at
    ) VALUES (?, 'WEB', 'REF-MISMATCH-01', '1602', 'CQT-MM-1602', 'issued', 454545, 10, 45455, 500000, ?, ?, '2026-12-16', 'shop-1', ?, ?)
  `).run(
    einvMismatchId,
    JSON.stringify({ type: 'organization', name: 'Công ty TNHH Sao Mai', taxCode: '0101234567' }),
    JSON.stringify([{ item_code: 'SP1', item_name: 'Gói Cloud', unit: 'Lần', quantity: 1, unit_price: 454545, tax_rate: 10 }]),
    now,
    now,
  );
  sqliteConn.prepare(`
    INSERT INTO document_links (
      id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
      link_type, allocated_amount, currency, exchange_rate, certainty, status,
      match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
    ) VALUES (?, '', '', 'in', 'finance_document', ?, 'tax_hub_einvoice', ?, 'sales_order_settlement', 500000, 'VND', 1, 'confirmed', 'active', 'test', 1, '', '{}', ?, ?, ?, ?)
  `).run(randomUUID(), saleMismatchId, einvMismatchId, adminId, now, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list1 = await apiJson('/alerts?status=open', { token });

  // Small B2C invoice must NOT trigger EINVOICE_WITHOUT_SALES_ORDER
  assert.ok(!list1.data.alerts.some((a) => a.alertCode === 'EINVOICE_WITHOUT_SALES_ORDER'), 'Small B2C consumer e-invoice must NOT trigger false EINVOICE_WITHOUT_SALES_ORDER');

  // Unassigned shop invoice MUST show exact invoice in prefill (fixing Screenshot 2!)
  const noShopAlert = list1.data.alerts.find((a) => a.alertCode === 'EINVOICE_MISSING_REVENUE_SOURCE');
  assert.ok(noShopAlert, 'Expected EINVOICE_MISSING_REVENUE_SOURCE for b2cInvId');
  const noShopPrefill = await apiJson(`/alerts/${encodeURIComponent(noShopAlert.id)}/prefill`, { token });
  assert.equal(noShopPrefill.status, 200);
  assert.ok(noShopPrefill.data.affectedItems.some((it) => it.entityId === b2cInvId && it.code.includes('1601')), 'Unassigned shop prefill must list the exact invoice #1601');

  // Cross-module intermediary & mismatch RED alerts must all fire
  const saleInterAlert = list1.data.alerts.find((a) => a.alertCode === 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER');
  const cashInterAlert = list1.data.alerts.find((a) => a.alertCode === 'CASH_PAYMENT_INTERMEDIARY_BUYER');
  const mismatchAlert = list1.data.alerts.find((a) => a.alertCode === 'CROSS_DOC_BUYER_MISMATCH');
  assert.ok(saleInterAlert && saleInterAlert.severity === 'error', 'Expected RED SALES_DOC_PAYMENT_INTERMEDIARY_BUYER');
  assert.ok(cashInterAlert && cashInterAlert.severity === 'error', 'Expected RED CASH_PAYMENT_INTERMEDIARY_BUYER');
  assert.ok(mismatchAlert && mismatchAlert.severity === 'error', 'Expected RED CROSS_DOC_BUYER_MISMATCH');

  // Fix Sales Doc intermediary buyer (no file upload required)
  const fixSale = await apiJson(`/alerts/${encodeURIComponent(saleInterAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'fix_sales_doc_buyer', values: { actionMode: 'reset_buyer', partnerName: DEFAULT_CONSUMER_BUYER_NAME }, selectedItemIds: [saleBadId] },
  });
  assert.equal(fixSale.status, 200);
  assert.equal(sqliteConn.prepare('SELECT partner_name FROM finance_documents WHERE id = ?').get(saleBadId).partner_name, DEFAULT_CONSUMER_BUYER_NAME);

  // Fix Cash Receipt intermediary buyer
  const fixCash = await apiJson(`/alerts/${encodeURIComponent(cashInterAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'fix_cash_intermediary_buyer', values: { counterparty: DEFAULT_CONSUMER_BUYER_NAME }, selectedItemIds: [cashBadId] },
  });
  assert.equal(fixCash.status, 200);
  assert.equal(sqliteConn.prepare('SELECT counterparty FROM finance_cash_transactions WHERE id = ?').get(cashBadId).counterparty, DEFAULT_CONSUMER_BUYER_NAME);

  // Fix Cross-Doc mismatch -> syncs Sales Doc to CQT E-Invoice buyer "Công ty TNHH Sao Mai"
  const fixMm = await apiJson(`/alerts/${encodeURIComponent(mismatchAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'fix_cross_doc_buyer_mismatch', values: { syncStrategy: 'from_einvoice_or_consumer' }, selectedItemIds: [`fd_ei:${saleMismatchId}:${einvMismatchId}`] },
  });
  assert.equal(fixMm.status, 200);
  assert.equal(sqliteConn.prepare('SELECT partner_name FROM finance_documents WHERE id = ?').get(saleMismatchId).partner_name, 'Công ty TNHH Sao Mai');
});

test('Detects ALL unlinked business Chi vouchers including < 500k and auto-uses existing DB bank/invoice without forcing file upload', async () => {
  const now = new Date().toISOString();
  const smallChiId = randomUUID();
  const bankInId = randomUUID();

  // 1. Business Chi voucher of 150,000 VND (under 500k) MUST be flagged by CASH_OUT_WITHOUT_PURCHASE_DOC
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PC-150K-TEST', 'Chi', 'bank', 'Chi tien gui ngan hang', 150000, '2026-12-16', 'CTY TNHH PHAN MEM INET', 'MBBank', 'Đã hoàn thành', 'Gia han ten mien', ?, ?, ?)
  `).run(smallChiId, adminId, now, now);

  // 2. Synced bank inflow already in DB -> BANK_INFLOW_UNCLASSIFIED must NOT require file upload!
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, created_at, updated_at
    ) VALUES (?, 'bank-1', 'sepay', 'SEPAY-TEST-99', 'FT-AUTO-PROOF-99', '2026-12-16', 'in', 50000, 'Khach chuyen tien dich vu', ?, ?)
  `).run(bankInId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list1 = await apiJson('/alerts?status=open', { token });

  const smallChiAlert = list1.data.alerts.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.ok(smallChiAlert, 'Chi voucher under 500k (150,000 đ) MUST trigger CASH_OUT_WITHOUT_PURCHASE_DOC');
  const chiPrefill = await apiJson(`/alerts/${encodeURIComponent(smallChiAlert.id)}/prefill`, { token });
  assert.equal(chiPrefill.status, 200);
  assert.equal(chiPrefill.data.resolveMode, 'per_item', 'Chi purchase order resolution must step per item');
  const smallChiRow = chiPrefill.data.affectedItems.find((it) => it.code === 'PC-150K-TEST');
  assert.ok(smallChiRow, 'Prefill must include PC-150K-TEST (< 500k)');
  assert.equal(smallChiRow.status, '', 'Must not duplicate warningTag into status');
  assert.equal(chiPrefill.data.complianceGuide.requiresEvidence, true, 'Purchase expense still requires input invoice (bank statement alone is not an input invoice)');

  const bankAlert = list1.data.alerts.find((a) => a.alertCode === 'BANK_INFLOW_UNCLASSIFIED' && a.entityId === bankInId);
  assert.ok(bankAlert, 'Expected BANK_INFLOW_UNCLASSIFIED for synced bank inflow');
  const bankPrefill = await apiJson(`/alerts/${encodeURIComponent(bankAlert.id)}/prefill`, { token });
  assert.equal(bankPrefill.status, 200);
  assert.equal(bankPrefill.data.complianceGuide.requiresEvidence, false, 'Synced bank statement already in DB must NOT force file upload');

  const resolveBank = await apiJson(`/alerts/${encodeURIComponent(bankAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'create_cash_voucher',
      values: {
        type: 'Thu',
        transactionDate: '2026-12-16',
        amount: 50000,
        paymentMethod: 'Chuyển khoản',
        counterparty: DEFAULT_CONSUMER_BUYER_NAME,
        description: 'Thu tien tu sao ke co san',
      },
      selectedItemIds: [`bank_transaction:${bankInId}`],
    },
  });
  assert.equal(resolveBank.status, 200, `Expected 200 using built-in bank statement proof, got ${resolveBank.status}: ${JSON.stringify(resolveBank.data)}`);
});

test('CASH_BANK_VOUCHER_MISSING_STATEMENT banner and modal counts match identically even when >550 bank rows exist', async () => {
  const now = new Date().toISOString();
  const olderBankId = randomUUID();
  const olderLinkedCashId = randomUUID();
  const missingBankCashId = randomUUID();

  // Insert an older matched bank transaction (beyond 500 newer rows)
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-OLD-01', 'FT-OLD-550', '2026-12-01', 'in', 16100, 'Nap the old row', ?, ?)
  `).run(olderBankId, now, now);

  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PTNH-OLD-MATCHED', 'Thu', 'bank', 'Thu tiền bán hàng', 16100, '2026-12-01', 'VIETTEL', 'TheSieuRe (kiyovn)', 'Đã hoàn thành', 'Da gan sao ke cu', ?, ?, ?, ?)
  `).run(olderLinkedCashId, `bank-tx:${olderBankId}`, adminId, now, now);

  // Insert 550 newer bank transactions (and match each to cash so only missingBankCashId stays unlinked)
  const insBank = sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', ?, ?, '2026-12-16', 'in', 2000, 'Fill 550 rows', ?, ?)
  `);
  const insCash = sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, ?, 'Thu', 'bank', 'Thu tiền bán hàng', 2000, '2026-12-16', 'Khach', 'MBBank (6666662018)', 'Đã hoàn thành', 'Bulk fill', ?, ?, ?, ?)
  `);
  for (let i = 0; i < 550; i++) {
    const bId = randomUUID();
    const cId = randomUUID();
    insBank.run(bId, `SEPAY-FILL-${i}`, `FT-FILL-${i}`, now, now);
    insCash.run(cId, `PTNH-FILL-${i}`, `bank-tx:${bId}`, adminId, now, now);
  }

  // Insert 1 truly unlinked bank cash voucher (4.000 d)
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PTNH-MISSING-4K', 'Thu', 'bank', 'Thu tiền bán hàng', 4000, '2026-12-08', 'Bán cho người tiêu dùng', 'MBBank (6666662018)', 'Đã hoàn thành', 'Thu tiền hóa đơn 75', '', ?, ?, ?)
  `).run(missingBankCashId, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listRes = await apiJson('/alerts?status=open', { token });
  const missingAlert = listRes.data.alerts.find((a) => a.alertCode === 'CASH_BANK_VOUCHER_MISSING_STATEMENT');
  assert.ok(missingAlert, 'Expected CASH_BANK_VOUCHER_MISSING_STATEMENT banner alert');
  const mCount = missingAlert.title.match(/^(\d+)\s+phiếu thu chi ngân hàng chưa có sao kê/);
  assert.ok(mCount, `Unexpected title format: ${missingAlert.title}`);
  const bannerCount = Number(mCount[1]);
  assert.ok(bannerCount >= 1);

  const prefillRes = await apiJson(`/alerts/${encodeURIComponent(missingAlert.id)}/prefill`, { token });
  assert.equal(prefillRes.status, 200);
  assert.equal(prefillRes.data.affectedItems.length, bannerCount, `Modal count (${prefillRes.data.affectedItems.length}) MUST equal Banner count (${bannerCount})`);
  assert.equal(prefillRes.data.affectedItems.some((it) => it.code === 'PTNH-OLD-MATCHED'), false, 'Older >500 bank-linked voucher must NEVER leak into missing-statement modal');
  assert.equal(prefillRes.data.affectedItems.some((it) => it.code === 'PTNH-MISSING-4K'), true, 'Truly unlinked PTNH-MISSING-4K must appear in modal');
});

test('Non-bank platform fees and intermediary wallets never raise false statement/purchase alerts, fix_cash_missing_statement marks 1388, and productId without payment prefix is honored', async () => {
  const now = new Date().toISOString();
  const feeOutId = randomUUID();
  const cardInId = randomUUID();
  const resolveTargetId = randomUUID();

  // 1) Platform fee out voucher (Phí sàn Shopee) — should NOT trigger CASH_BANK_VOUCHER_MISSING_STATEMENT or CASH_OUT_WITHOUT_PURCHASE_DOC
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PC-PHISAN-01', 'Chi', 'bank', 'Phí sàn thương mại điện tử', 45000, '2026-12-16', 'Shopee', 'Ví sàn Shopee', 'Đã hoàn thành', 'Phí sàn cố định và phí thanh toán tháng 12', '', ?, ?, ?)
  `).run(feeOutId, adminId, now, now);

  // 2) Card topup intermediary voucher (TheSieuRe) — should NOT trigger CASH_BANK_VOUCHER_MISSING_STATEMENT
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PT-THESIEURE-01', 'Thu', 'bank', 'Thu nạp thẻ chiết khấu', 16100, '2026-12-16', 'VIETTEL', 'TheSieuRe (kiyovn)', 'Đã hoàn thành', 'Nạp thẻ VIETTEL - Phí 19.5%', '', ?, ?, ?)
  `).run(cardInId, adminId, now, now);

  // 3) Truly unlinked MBBank voucher to test mark_platform_or_intermediary resolution (112 -> 1388)
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, journal_lines_json, created_by, created_at, updated_at
    ) VALUES (?, 'PTNH-RESOLVE-1388', 'Thu', 'bank', 'Thu tiền bán hàng', 12000, '2026-12-16', 'Bán cho người tiêu dùng', 'MBBank (6666662018)', 'Đã hoàn thành', 'Thu tiền hóa đơn bán hàng số 88', '', ?, ?, ?, ?)
  `).run(
    resolveTargetId,
    JSON.stringify([
      { debitAccount: '112', creditAccount: '511', amount: 12000, description: 'Thu tiền bán hàng' },
    ]),
    adminId,
    now,
    now,
  );

  // 4) Revenue source with empty default_item_name BUT active product WITHOUT paymentCodePrefix
  const noPrefixShopRes = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'NOPREFIXSHOP',
      name: 'Kênh bán chọn tay sản phẩm',
      defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME,
      defaultItemName: 'Gói tạm',
      defaultVatRate: 10,
    },
  });
  assert.equal(noPrefixShopRes.status, 201);
  const noPrefixShopId = noPrefixShopRes.data.shop.id;
  // Clear default_item_name in DB to simulate shop whose items live strictly in shop_source_products
  sqliteConn.prepare(`UPDATE shop_sources SET default_item_name = '' WHERE id = ?`).run(noPrefixShopId);

  const manualProdRes = await apiJson(`/shop-sources/${encodeURIComponent(noPrefixShopId)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'SP-TAY-01',
      name: 'Gói Thiết Kế Logo Chuyên Nghiệp',
      unit: 'Gói',
      unitPrice: 500000,
      vatRate: 8,
      paymentCodePrefix: '',
      isDefault: false,
    },
  });
  assert.equal(manualProdRes.status, 201);
  const manualProdId = manualProdRes.data.product.id;

  // Evaluate alerts
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listRes = await apiJson('/alerts?status=open', { token });

  // Check REVENUE_SOURCE_MISSING_ITEM does NOT falsely flag NOPREFIXSHOP
  const missingItemAlert = listRes.data.alerts.find((a) => a.alertCode === 'REVENUE_SOURCE_MISSING_ITEM');
  if (missingItemAlert) {
    const pf = await apiJson(`/alerts/${encodeURIComponent(missingItemAlert.id)}/prefill`, { token });
    assert.equal(
      (pf.data.affectedItems || []).some((it) => it.id === noPrefixShopId || it.code === 'NOPREFIXSHOP'),
      false,
      'Shop with active shop_source_products must NOT trigger REVENUE_SOURCE_MISSING_ITEM',
    );
  }

  // Check CASH_BANK_VOUCHER_MISSING_STATEMENT excludes PC-PHISAN-01 and PT-THESIEURE-01
  const stmtAlert = listRes.data.alerts.find((a) => a.alertCode === 'CASH_BANK_VOUCHER_MISSING_STATEMENT');
  assert.ok(stmtAlert, 'Expected CASH_BANK_VOUCHER_MISSING_STATEMENT for PTNH-RESOLVE-1388');
  const stmtPrefill = await apiJson(`/alerts/${encodeURIComponent(stmtAlert.id)}/prefill`, { token });
  const stmtCodes = (stmtPrefill.data.affectedItems || []).map((it) => it.code);
  assert.equal(stmtCodes.includes('PC-PHISAN-01'), false, 'Platform fee voucher must NOT require bank statement');
  assert.equal(stmtCodes.includes('PT-THESIEURE-01'), false, 'Intermediary wallet voucher must NOT require bank statement');
  assert.equal(stmtCodes.includes('PTNH-RESOLVE-1388'), true, 'Truly unlinked MBBank voucher must appear');

  // Check CASH_OUT_WITHOUT_PURCHASE_DOC excludes PC-PHISAN-01
  const outNoDocAlert = listRes.data.alerts.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  if (outNoDocAlert) {
    const outPf = await apiJson(`/alerts/${encodeURIComponent(outNoDocAlert.id)}/prefill`, { token });
    assert.equal(
      (outPf.data.affectedItems || []).some((it) => it.code === 'PC-PHISAN-01'),
      false,
      'Platform fee voucher must NOT require supplier purchase invoice',
    );
  }

  // Verify prefill does NOT expose link_bank_tx when no unused exact-amount matching bank statement exists,
  // and does NOT default to hardcoded platform fee option
  const modeField = (stmtPrefill.data.fields || []).find((f) => f.name === 'actionMode');
  assert.ok(modeField, 'actionMode field must exist');
  assert.equal(
    (modeField.options || []).some((o) => o.value === 'link_bank_tx'),
    false,
    'link_bank_tx must be hidden when no unused exact-amount matching bank tx exists',
  );
  assert.equal(
    (modeField.options || []).some((o) => o.value === 'mark_platform_or_intermediary'),
    false,
    'Hardcoded Phí sàn option must not appear in universal enterprise prefill',
  );

  // Verify backend strictly rejects linking to a wrong-amount bank statement (422)
  const wrongAmtBankId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-WRONG-AMT-1', 'FT-WRONGAMT-1', '2026-12-16', 'in', 99000, 'Khac so tien', ?, ?)
  `).run(wrongAmtBankId, now, now);
  const badBankLinkRes = await apiJson(`/alerts/${encodeURIComponent(stmtAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_cash_missing_statement',
      values: { actionMode: 'link_bank_tx', bankTxId: wrongAmtBankId },
      selectedItemIds: [resolveTargetId],
    },
  });
  assert.equal(badBankLinkRes.status, 422, 'Must reject linking bank statement with mismatched amount');

  // Verify mark_debt_offset rejects empty debtOffsetId (must create/select real debt offset voucher first)
  const badOffsetRes = await apiJson(`/alerts/${encodeURIComponent(stmtAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_cash_missing_statement',
      values: { actionMode: 'mark_debt_offset', debtOffsetId: '' },
      selectedItemIds: [resolveTargetId],
    },
  });
  assert.equal(badOffsetRes.status, 422, 'mark_debt_offset must require a real debt offset voucher');

  // Create a Vietnamese legal fee product (transaction_fee) under noPrefixShopId and resolve via verify_source_and_product
  const feeProdRes = await apiJson(`/shop-sources/${encodeURIComponent(noPrefixShopId)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'PHI-GD-01',
      name: 'Phí giao dịch thanh toán',
      itemType: 'transaction_fee',
      unit: 'Lần',
      unitPrice: 12000,
      vatRate: 10,
      paymentCodePrefix: '',
    },
  });
  assert.equal(feeProdRes.status, 201);
  assert.equal(feeProdRes.data.product.itemType, 'transaction_fee');
  const feeProdId = feeProdRes.data.product.id;

  const fixStmtRes = await apiJson(`/alerts/${encodeURIComponent(stmtAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_cash_missing_statement',
      values: { actionMode: 'verify_source_and_product', shopId: noPrefixShopId, productId: feeProdId, note: 'Đối chiếu phí giao dịch hợp lệ' },
      selectedItemIds: [resolveTargetId],
    },
  });
  assert.equal(fixStmtRes.status, 200);
  const fixedRow = sqliteConn.prepare('SELECT shop_id, source_document, account_name, journal_lines_json FROM finance_cash_transactions WHERE id = ?').get(resolveTargetId);
  assert.equal(fixedRow.shop_id, noPrefixShopId, 'shop_id must be linked to chosen revenue source');
  assert.equal(fixedRow.source_document, `non-bank-settlement:product:${feeProdId}`, 'source_document should record product settlement');
  assert.ok(String(fixedRow.journal_lines_json || '').includes('"1388"'), 'Journal lines should reclassify 112 -> 1388');

  // Test assign_shop_source with explicit productId (product without payment code prefix)
  const bankForShopId = randomUUID();
  const cashForShopId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-MANUAL-PROD-1', 'FT-MANPROD-1', '2026-12-16', 'in', 540000, 'Chuyen khoan khong co ma thanh toan', ?, ?)
  `).run(bankForShopId, now, now);
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, shop_id, created_by, created_at, updated_at
    ) VALUES (?, 'PTNH-MANPROD-1', 'Thu', 'bank', 'Thu tiền bán hàng', 540000, '2026-12-16', 'Bán cho người tiêu dùng', 'MBBank (6666662018)', 'Đã hoàn thành', 'Chuyen khoan khong co ma thanh toan', ?, '', ?, ?, ?)
  `).run(cashForShopId, `bank-tx:${bankForShopId}`, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const listAfter = await apiJson('/alerts?status=open', { token });
  const noShopAlert = listAfter.data.alerts.find((a) => a.alertCode === 'CASH_TX_MISSING_REVENUE_SOURCE');
  assert.ok(noShopAlert, 'Expected CASH_TX_MISSING_REVENUE_SOURCE alert');
  const noShopPf = await apiJson(`/alerts/${encodeURIComponent(noShopAlert.id)}/prefill`, { token });
  assert.ok(
    (noShopPf.data.fields || []).some((f) => f.name === 'productId' && f.type === 'product_select'),
    'assign_shop_source prefill must expose productId product_select field',
  );

  const assignRes = await apiJson(`/alerts/${encodeURIComponent(noShopAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: { shopId: noPrefixShopId, productId: manualProdId },
      selectedItemIds: [`cash_transaction:${cashForShopId}`],
    },
  });
  assert.equal(assignRes.status, 200);
  const updatedCash = sqliteConn.prepare('SELECT shop_id FROM finance_cash_transactions WHERE id = ?').get(cashForShopId);
  assert.equal(updatedCash.shop_id, noPrefixShopId, 'Cash voucher shop_id must be updated');
  const byBankInv = sqliteConn.prepare('SELECT id, status, shop_id, items_json, vat_rate FROM tax_hub_einvoices WHERE bank_tx_id = ? OR cash_transaction_id = ?').all(bankForShopId, cashForShopId);
  const createdInv = byBankInv.find((r) => String(r.items_json || '').includes('Gói Thiết Kế Logo Chuyên Nghiệp'));
  assert.ok(createdInv, `Draft e-invoice must be generated using explicitly chosen productId. Found=${JSON.stringify(byBankInv)}, logs=${serverLogs.slice(-1000)}`);
});

test('assign_shop_source auto-matches rows by product payment code pattern (including 6+ letter prefixes like KMCNAP), leaves unmatched blank, and saves perItemAssignments', async () => {
  const now = new Date().toISOString();
  const kmcShopRes = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'KIYOMC_TEST',
      name: 'Cloud Server KiyoMC',
      defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME,
      defaultItemName: 'Cloud Server',
      defaultVatRate: 10,
    },
  });
  assert.equal(kmcShopRes.status, 201);
  const kmcShopId = kmcShopRes.data.shop.id;

  const altShopRes = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'ALT_SHOP_TEST',
      name: 'Kênh Bán Lẻ Riêng',
      defaultBuyerName: DEFAULT_CONSUMER_BUYER_NAME,
      defaultItemName: 'Dịch vụ tư vấn',
      defaultVatRate: 8,
    },
  });
  assert.equal(altShopRes.status, 201);
  const altShopId = altShopRes.data.shop.id;

  // 6-letter prefix KMCNAP with alphanumeric suffix
  const kmcProdRes = await apiJson(`/shop-sources/${encodeURIComponent(kmcShopId)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'KMC-NAP',
      name: 'Dịch vụ máy chủ đám mây KiyoMC',
      unit: 'Lần',
      unitPrice: 20000,
      vatRate: 10,
      paymentCodePrefix: 'KMCNAP',
      paymentCodeSuffixFrom: 4,
      paymentCodeSuffixTo: 10,
      paymentCodeSuffixType: 'alphanumeric',
    },
  });
  assert.equal(kmcProdRes.status, 201);
  const kmcProdId = kmcProdRes.data.product.id;

  // Insert 1 matching bank tx (KMCNAPCGSQEG) and 1 unmatched bank tx (plain transfer) with empty shop_id
  const matchedBankId = randomUUID();
  const unmatchedBankId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, matched_event_id, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-KMC-1', 'FT-KMC-01', '2026-12-17', 'in', 20000, 'QR KMCNAPCGSQEG- Ma GD ACSP/ KN653118', '', 'evt-kmc-1', ?, ?)
  `).run(matchedBankId, now, now);
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, matched_event_id, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-UNM-1', 'FT-UNM-01', '2026-12-17', 'in', 35000, 'Khach chuyen khoan dich vu tu van', '', 'evt-unm-1', ?, ?)
  `).run(unmatchedBankId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const openRes = await apiJson('/alerts?status=open', { token });
  const bankShopAlert = openRes.data.alerts.find((a) => a.alertCode === 'BANK_TX_MISSING_REVENUE_SOURCE');
  assert.ok(bankShopAlert, 'Expected BANK_TX_MISSING_REVENUE_SOURCE alert');

  const pf = await apiJson(`/alerts/${encodeURIComponent(bankShopAlert.id)}/prefill`, { token });
  const matchedItem = (pf.data.affectedItems || []).find((it) => it.entityId === matchedBankId);
  const unmatchedItem = (pf.data.affectedItems || []).find((it) => it.entityId === unmatchedBankId);
  assert.ok(matchedItem, 'Matched bank tx must appear in prefill');
  assert.ok(unmatchedItem, 'Unmatched bank tx must appear in prefill');
  assert.equal(matchedItem.values.shopId, kmcShopId, 'Matched bank tx must auto-select KiyoMC shopId from KMCNAP pattern');
  assert.equal(matchedItem.values.productId, kmcProdId, 'Matched bank tx must auto-select productId from KMCNAP pattern');
  assert.equal(unmatchedItem.values.shopId, '', 'Unmatched bank tx must stay empty (never blindly default to shops[0])');

  // Reject perItemAssignments when any selected row is missing shopId
  const missingShopRes = await apiJson(`/alerts/${encodeURIComponent(bankShopAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: {
        perItemAssignments: {
          [`bank_transaction:${matchedBankId}`]: { shopId: kmcShopId, productId: kmcProdId },
          [`bank_transaction:${unmatchedBankId}`]: { shopId: '', productId: '' },
        },
      },
      selectedItemIds: [`bank_transaction:${matchedBankId}`, `bank_transaction:${unmatchedBankId}`],
    },
  });
  assert.equal(missingShopRes.status, 422, 'Must reject saving when any selected row lacks shopId');

  // Save distinct shopIds per row via perItemAssignments
  const saveRes = await apiJson(`/alerts/${encodeURIComponent(bankShopAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: {
        perItemAssignments: {
          [`bank_transaction:${matchedBankId}`]: { shopId: kmcShopId, productId: kmcProdId },
          [`bank_transaction:${unmatchedBankId}`]: { shopId: altShopId, productId: '' },
        },
      },
      selectedItemIds: [`bank_transaction:${matchedBankId}`, `bank_transaction:${unmatchedBankId}`],
    },
  });
  assert.equal(saveRes.status, 200);
  const b1 = sqliteConn.prepare('SELECT shop_id FROM tax_hub_bank_transactions WHERE id = ?').get(matchedBankId);
  const b2 = sqliteConn.prepare('SELECT shop_id FROM tax_hub_bank_transactions WHERE id = ?').get(unmatchedBankId);
  assert.equal(b1.shop_id, kmcShopId, 'Matched row must get kmcShopId');
  assert.equal(b2.shop_id, altShopId, 'Unmatched row must get its own manually selected altShopId');

  // Verify Phiếu Chi & outgoing bank transactions NEVER trigger CASH_TX_MISSING_REVENUE_SOURCE and NEVER accept Nguồn thu
  const chiCashId = randomUUID();
  const outBankId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, bank_account_id, bank_brand, account_number, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, created_at, updated_at
    ) VALUES (?, 'bank-1', 'MBBank', '6666662018', 'sepay', 'SEPAY-OUT-CHI-1', 'FT-OUT-CHI-1', '2026-12-17', 'out', 2475000, 'THANH TOAN RAM ECC', '', ?, ?)
  `).run(outBankId, now, now);
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, shop_id, created_by, created_at, updated_at
    ) VALUES (?, 'PCNH-NO-SHOP-1', 'Chi', 'bank', 'Chi mua hàng', 2475000, '2026-12-17', 'NCC Linh kiện', 'MBBank (6666662018)', 'Đã hoàn thành', 'THANH TOAN RAM ECC', ?, '', ?, ?, ?)
  `).run(chiCashId, `bank-tx:${outBankId}`, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const afterChiAlerts = await apiJson('/alerts?status=open', { token });
  const cashShopAlert = (afterChiAlerts.data.alerts || []).find((a) => a.alertCode === 'CASH_TX_MISSING_REVENUE_SOURCE');
  if (cashShopAlert) {
    const cashPf = await apiJson(`/alerts/${encodeURIComponent(cashShopAlert.id)}/prefill`, { token });
    assert.ok(
      !(cashPf.data.affectedItems || []).some((it) => it.entityId === chiCashId),
      'Phiếu Chi must NEVER appear under CASH_TX_MISSING_REVENUE_SOURCE prefill',
    );
  }
  const rejectChiShop = await apiJson(`/alerts/${encodeURIComponent(bankShopAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: { shopId: kmcShopId },
      selectedItemIds: [`cash_transaction:${chiCashId}`],
    },
  });
  assert.equal(rejectChiShop.status, 422, 'Assigning Nguồn thu to a Phiếu Chi must be rejected with 422');
  const rejectOutBankShop = await apiJson(`/alerts/${encodeURIComponent(bankShopAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: { shopId: kmcShopId },
      selectedItemIds: [`bank_transaction:${outBankId}`],
    },
  });
  assert.equal(rejectOutBankShop.status, 422, 'Assigning Nguồn thu to an outgoing (Chi) bank transaction must be rejected with 422');

  // Verify CASH_OUT_HAS_REVENUE_SOURCE detects & clears old Chi vouchers/bank txs erroneously holding a shop_id
  const dirtyChiId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, shop_id, created_by, created_at, updated_at
    ) VALUES (?, 'PCNH-DIRTY-SHOP-1', 'Chi', 'bank', 'Chi mua hàng', 1200000, '2026-12-17', 'NCC Test', 'MBBank (6666662018)', 'Đã hoàn thành', 'Chi nham nguon thu', '', ?, ?, ?, ?)
  `).run(dirtyChiId, kmcShopId, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const dirtyAlertsRes = await apiJson('/alerts?status=open', { token });
  const dirtyChiAlert = (dirtyAlertsRes.data.alerts || []).find((a) => a.alertCode === 'CASH_OUT_HAS_REVENUE_SOURCE');
  assert.ok(dirtyChiAlert, 'Phiếu Chi holding a shop_id must trigger CASH_OUT_HAS_REVENUE_SOURCE red alert');
  assert.equal(dirtyChiAlert.severity, 'error');
  const dirtyPf = await apiJson(`/alerts/${encodeURIComponent(dirtyChiAlert.id)}/prefill`, { token });
  assert.equal(dirtyPf.data.dialogKind, 'clear_invalid_out_shop_source');
  assert.ok((dirtyPf.data.affectedItems || []).some((it) => it.entityId === dirtyChiId));

  // Verify GET /finance/cash-transactions?page=1&limit=500 works (> 100) and returns shopWarning on dirty Chi row
  const cashPageRes = await apiJson('/finance/cash-transactions?page=1&limit=500', { token });
  assert.equal(cashPageRes.status, 200, 'Pagination limit=500 must succeed without 422 1-100 cap');
  const dirtyRow = (cashPageRes.data.data || []).find((r) => r.id === dirtyChiId);
  assert.ok(dirtyRow && dirtyRow.shopWarningLevel === 'error', 'Dirty Chi row must expose error shopWarning in cash list API');

  // Clear erroneous shop_id via quick-resolve
  const clearRes = await apiJson(`/alerts/${encodeURIComponent(dirtyChiAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'clear_invalid_out_shop_source',
      values: { confirmClear: 'yes' },
      selectedItemIds: [`cash_transaction:${dirtyChiId}`],
    },
  });
  assert.equal(clearRes.status, 200);
  const cleanedChi = sqliteConn.prepare('SELECT shop_id FROM finance_cash_transactions WHERE id = ?').get(dirtyChiId);
  assert.equal(cleanedChi.shop_id, '', 'clear_invalid_out_shop_source must wipe shop_id from Chi voucher');
});

test('PURCHASE_PURPOSE_MISSING and INPUT_VAT_NONCASH_RISK open distinct legal dialogs (TT 45/2013 & Luat Thue GTGT 48/2024)', async () => {
  const now = new Date().toISOString();
  const equipChiId = randomUUID();
  const petty5mId = randomUUID();

  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PCNH-EQUIP-2M', 'Chi', 'bank', 'Chi mua sắm', 2500000, '2026-12-16', 'NCC May In', 'MBBank (6666662018)', 'Đã hoàn thành', 'Mua máy in hóa đơn văn phòng', 'bank-tx:demo-equip', ?, ?, ?)
  `).run(equipChiId, adminId, now, now);

  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, created_by, created_at, updated_at
    ) VALUES (?, 'PCTM-OVER5M', 'Chi', 'petty', 'Chi mua hàng', 6500000, '2026-12-16', 'NCC Vat Tu', 'Quỹ tiền mặt', 'Đã hoàn thành', 'Mua hàng hóa thanh toán tiền mặt', '', ?, ?, ?)
  `).run(petty5mId, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alertsRes = await apiJson('/alerts?status=open', { token });
  const purposeAlert = (alertsRes.data.alerts || []).find((a) => a.alertCode === 'PURCHASE_PURPOSE_MISSING' && a.entityId === equipChiId);
  const noncashAlert = (alertsRes.data.alerts || []).find((a) => a.alertCode === 'INPUT_VAT_NONCASH_RISK' && a.entityId === petty5mId);
  assert.ok(purposeAlert, 'Expected PURCHASE_PURPOSE_MISSING alert for equipment purchase');
  assert.ok(noncashAlert, 'Expected INPUT_VAT_NONCASH_RISK alert for >=5M petty cash purchase');

  // 1. PURCHASE_PURPOSE_MISSING must open classify_purchase_purpose (NOT create_purchase_order!)
  const purposePf = await apiJson(`/alerts/${encodeURIComponent(purposeAlert.id)}/prefill`, { token });
  assert.equal(purposePf.status, 200);
  assert.equal(purposePf.data.dialogKind, 'classify_purchase_purpose');
  assert.notEqual(purposePf.data.dialogKind, 'create_purchase_order');
  assert.ok((purposePf.data.affectedItems || []).some((it) => it.entityId === equipChiId));

  // TT 45/2013/TT-BTC: rejecting fixed_asset for < 30M
  const rejectFixedAsset = await apiJson(`/alerts/${encodeURIComponent(purposeAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'classify_purchase_purpose',
      values: { purpose: 'fixed_asset' },
      selectedItemIds: [`cash_transaction:${equipChiId}`],
    },
  });
  assert.equal(rejectFixedAsset.status, 422, 'Fixed asset < 30M must be rejected per TT 45/2013/TT-BTC');

  // Accepting tool_supply (CCDC TK 153/242) persists purchase_purpose and closes alert
  const acceptTool = await apiJson(`/alerts/${encodeURIComponent(purposeAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'classify_purchase_purpose',
      values: { purpose: 'tool_supply', note: 'Máy in lễ tân' },
      selectedItemIds: [`cash_transaction:${equipChiId}`],
    },
  });
  assert.equal(acceptTool.status, 200);
  const savedEquip = sqliteConn.prepare('SELECT purchase_purpose FROM finance_cash_transactions WHERE id = ?').get(equipChiId);
  assert.equal(savedEquip.purchase_purpose, 'tool_supply');

  // 2. INPUT_VAT_NONCASH_RISK must open fix_noncash_threshold_risk (NOT create_or_post_input_invoice!)
  const noncashPf = await apiJson(`/alerts/${encodeURIComponent(noncashAlert.id)}/prefill`, { token });
  assert.equal(noncashPf.status, 200);
  assert.equal(noncashPf.data.dialogKind, 'fix_noncash_threshold_risk');
  assert.ok((noncashPf.data.affectedItems || []).some((it) => it.entityId === petty5mId));

  const markNonDed = await apiJson(`/alerts/${encodeURIComponent(noncashAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'fix_noncash_threshold_risk',
      values: { actionMode: 'mark_non_deductible', note: 'NCC không nhận CK' },
      selectedItemIds: [`cash_transaction:${petty5mId}`],
    },
  });
  assert.equal(markNonDed.status, 200);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const afterRes = await apiJson('/alerts?status=open', { token });
  assert.ok(!(afterRes.data.alerts || []).some((a) => a.alertCode === 'PURCHASE_PURPOSE_MISSING' && a.entityId === equipChiId));
  assert.ok(!(afterRes.data.alerts || []).some((a) => a.alertCode === 'INPUT_VAT_NONCASH_RISK' && a.entityId === petty5mId));
});

test('Phiếu chi thuê dịch vụ không bị nhầm với nộp thuế, ngưỡng GTGT tính theo ngày chứng từ', async () => {
  const now = new Date().toISOString();
  const insert = sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, ?, 'Chi', 'petty', 'Chi hoạt động', ?, ?, 'Đối tác', 'Quỹ', 'Đã hoàn thành', ?, ?, ?, ?)
  `);
  const cases = [
    ['PC-RENT-OLD', '2025-06-30', 5000000, 'Thuê máy chủ', 'warning'],
    ['PC-RENT-20', '2025-06-30', 20000000, 'Thuê văn phòng', 'error'],
    ['PC-RENT-NEW', '2025-07-01', 5000000, 'Tiền thuê máy chủ'.normalize('NFD'), 'error'],
    ['PC-RENT-ASCII', '2025-07-01', 5000000, 'Thue may chu', 'error'],
    ['PC-RENT-FEE', '2025-07-01', 5000000, 'Nộp tiền thuê văn phòng', 'error'],
    ['PC-TAX-RENT', '2025-07-01', 5000000, 'Đóng thuế cho thuê nhà', null],
    ['PC-TAX', '2025-07-01', 5000000, 'Nộp thuế GTGT', null],
    ['PC-TAX-ASCII', '2025-07-01', 5000000, 'Nop thue TNDN', null],
    ['PC-SALARY', '2025-07-01', 5000000, 'Chi lương tháng 6', null],
  ];
  const ids = new Map();
  for (const [code, transactionDate, amount, note, expected] of cases) {
    const id = randomUUID();
    ids.set(code, id);
    insert.run(id, code, amount, transactionDate, note, adminId, now, now);
    const inline = await apiJson('/alerts/validate-inline', {
      method: 'POST', token, body: { contextType: 'cash', draft: { transactionType: 'Chi', source: 'petty', amount, transactionDate, note } },
    });
    assert.equal(inline.status, 200);
    for (const key of ['NON_CASH_VAT_THRESHOLD', 'CASH_OUT_WITHOUT_PURCHASE_DOC']) {
      const warning = inline.data.warnings.find(w => w.alertCode === key);
      assert.equal(Boolean(warning), expected === 'error', code + ' ' + key);
      if (warning) assert.match(warning.title, transactionDate < '2025-07-01' ? /20( triệu|\.000\.000)/ : /5( triệu|\.000\.000)/);
    }
  }
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alerts = (await apiJson('/alerts?status=open', { token })).data.alerts;
  const missing = alerts.find(a => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  const purchase = (await apiJson(`/alerts/${missing.id}/prefill`, { token })).data;
  const risks = alerts.filter(a => a.alertCode === 'INPUT_VAT_NONCASH_RISK');
  const cash = (await apiJson(`/alerts/${risks.find(a => a.entityId === ids.get('PC-RENT-20')).id}/prefill`, { token })).data;
  for (const [code, , , , expected] of cases) {
    const row = purchase.affectedItems.find(it => it.code === code);
    assert.equal(row?.severity ?? null, expected, code);
    assert.equal(risks.some(a => a.entityId === ids.get(code)), expected === 'error', code);
    assert.equal(cash.affectedItems.some(it => it.code === code), expected === 'error', code);
  }
  assert.match(cash.affectedItems.find(it => it.code === 'PC-RENT-20').issueText, /20\.000\.000/);
  assert.match(cash.affectedItems.find(it => it.code === 'PC-RENT-NEW').issueText, /5\.000\.000/);
  assert.equal(purchase.totalAffectedCount, purchase.affectedItems.length);
  assert.equal(missing.varianceAmount, purchase.affectedItems.reduce((sum, it) => sum + it.amount, 0));
});

test('Xử lý cảnh báo tiền mặt tôn trọng khóa kỳ, trạng thái, định khoản và hoàn tác cả lô', async () => {
  const now = new Date().toISOString();
  const bankId = randomUUID();
  sqliteConn.prepare(`INSERT INTO finance_bank_accounts (
    id, bank_name, account_number, account_holder, ledger_account_code, created_by, created_at, updated_at
  ) VALUES (?, 'Ngân hàng kiểm thử', '0934056789', 'Đơn vị thử', '1121', ?, ?, ?)`).run(bankId, adminId, now, now);
  const insert = sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
    status, note, purchase_purpose, journal_lines_json, created_by, created_at, updated_at
  ) VALUES (?, ?, 'Chi', 'petty', 'Mua hàng', 6500000, '2026-07-01', 'Đối tác', 'Quỹ', ?, 'Mua hàng', 'resale', ?, ?, ?, ?)`);
  const journal = JSON.stringify([{ debitAccount: '156', creditAccount: '1111', amount: 6500000 }]);
  const pending = 'a-' + randomUUID();
  const posted = 'b-' + randomUUID();
  const cancel = 'c-' + randomUUID();
  insert.run(pending, 'PC-CHO-NH', 'Chờ duyệt', journal, adminId, now, now);
  insert.run(posted, 'PC-HOAN-TAT', 'Đã hoàn thành', journal, adminId, now, now);
  insert.run(cancel, 'PC-CHO-HUY', 'Chờ duyệt', journal, adminId, now, now);
  const get = id => sqliteConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ?').get(id);
  const alerts = (await apiJson('/alerts?status=open&refresh=1', { token })).data.alerts;
  const alert = alerts.find(a => a.alertCode === 'INPUT_VAT_NONCASH_RISK' && a.entityId === posted);
  assert.ok(alert);
  const prefill = (await apiJson(`/alerts/${alert.id}/prefill`, { token })).data;
  assert.equal(prefill.initialValues.actionMode, '');
  assert.equal(prefill.initialValues.bankAccountId, '');
  assert.ok(prefill.fields.find(f => f.name === 'bankAccountId').options.some(o => o.value === bankId));
  const apply = (actionMode, ids, bankAccountId) => apiJson(`/alerts/${alert.id}/quick-resolve`, {
    method: 'POST', token, body: { dialogKind: 'fix_noncash_threshold_risk', values: { actionMode, bankAccountId },
      selectedItemIds: ids.map(id => 'cash_transaction:' + id) },
  });
  const before = get(pending);
  assert.equal((await apply('', [pending])).status, 422);
  assert.equal((await apply('switch_to_bank', [pending])).status, 422);
  assert.equal((await apply('switch_to_bank', [pending], randomUUID())).status, 422);
  assert.equal((await apply('cancel_voucher', [pending, posted])).status, 409);
  assert.equal((await apply('switch_to_bank', [pending, posted], bankId)).status, 409);
  assert.equal((await apply('mark_non_deductible', [pending, 'z-missing'])).status, 409);
  assert.deepEqual(get(pending), before);
  assert.equal(get(posted).status, 'Đã hoàn thành');
  sqliteConn.prepare(`INSERT INTO system_settings(setting_key,setting_value,updated_at)
    VALUES ('finance_period_locks_v1',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value`)
    .run(JSON.stringify({ '2026-07': { level: 'hard' } }), now);
  try {
    const locked = await apply('mark_non_deductible', [pending]);
    assert.equal(locked.status, 409);
    assert.match(locked.data.message, /khóa cứng/);
    assert.deepEqual(get(pending), before);
  } finally {
    sqliteConn.prepare("DELETE FROM system_settings WHERE setting_key = 'finance_period_locks_v1'").run();
  }
  assert.equal((await apply('switch_to_bank', [pending], bankId)).status, 200);
  assert.equal(get(pending).source_account_id, bankId);
  assert.equal(get(pending).status, 'Chờ duyệt');
  assert.equal(JSON.parse(get(pending).journal_lines_json)[0].creditAccount, '1121');
  assert.equal((await apply('cancel_voucher', [pending])).status, 409);
  assert.equal((await apply('cancel_voucher', [cancel])).status, 200);
  assert.equal(get(cancel).status, 'Đã hủy');
  assert.equal((await apply('mark_non_deductible', [posted])).status, 200);
  assert.match(get(posted).note, /Không khấu trừ GTGT/);
  assert.equal(get(posted).purchase_purpose, 'resale');
  assert.equal((await apply('mark_non_deductible', [posted])).status, 409);
});

test('E-invoice tied to internal transfer triggers EINVOICE_NON_SALES_INTERNAL instead of EINVOICE_WITHOUT_SALES_ORDER, and input_einvoice excludes Chi from CASH_OUT_WITHOUT_PURCHASE_DOC', async () => {
  const now = new Date().toISOString();
  const internalCashId = randomUUID();
  const internalInvId = randomUUID();
  sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
    status, note, created_by, created_at, updated_at
  ) VALUES (?, 'PT-NOIBO-INV', 'Thu', 'bank', 'Chuyển tiền nội bộ', 214950, '2026-12-14', 'TheSieuRe', 'MBBank', 'Đã hoàn thành', 'Rút nội bộ', ?, ?, ?)`).run(internalCashId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO tax_hub_einvoices (
    id, app_code, external_id, reference_code, invoice_series, invoice_number, cqt_code, issued_date,
    subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, cash_transaction_id, created_at, updated_at
  ) VALUES (?, 'erp', 'FT-INTERNAL-01', 'KIYO-ERP-FT-INTERNAL-01', 'C26TKN', '9999', 'CQT-TEST-9999', '2026-12-15',
    195409, 10, 19541, 214950, '{"name":"Bán cho người tiêu dùng"}', '[{"item_name":"Cloud Server"}]', 'issued', ?, ?, ?)`).run(internalInvId, internalCashId, now, now);

  const chiLinkedId = randomUUID();
  const chiSePayId = randomUUID();
  const inputInvId = randomUUID();
  sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
    status, note, created_by, created_at, updated_at
  ) VALUES (?, 'PC-CKS-LINKED', 'Chi', 'bank', 'Chi mua chữ ký số phân bổ nhiều kỳ', 1370880, '2026-12-02', 'Công ty Cổ phần Mắt Bão', 'MBBank', 'Đã hoàn thành', 'HĐ Mắt Bão', ?, ?, ?)`).run(chiLinkedId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
    status, note, created_by, created_at, updated_at
  ) VALUES (?, 'PC-SEPAY-SAAS', 'Chi', 'bank', 'Chi phí dịch vụ phần mềm và viễn thông', 777600, '2026-12-01', 'Công ty Cổ phần SePay', 'MBBank', 'Đã hoàn thành', 'Thanh toán hóa đơn SePay #64100', ?, ?, ?)`).run(chiSePayId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO finance_input_einvoices (
    id, dedup_key, invoice_series, invoice_number, invoice_date, seller_tax_code, seller_name,
    subtotal_amount, vat_rate, vat_amount, total_amount, cash_transaction_id, status, created_at, updated_at
  ) VALUES (?, '0302712571:1C26TAA:121917-T', '1C26TAA', '121917-T', '2026-12-03', '0302712571', 'Công ty Cổ phần Mắt Bão',
    1236000, 8, 98880, 1370880, ?, 'Đã hạch toán', ?, ?)`).run(inputInvId, chiLinkedId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alerts = (await apiJson('/alerts?status=open', { token })).data.alerts;

  const wrongInternalAlert = alerts.find((a) => a.alertCode === 'EINVOICE_NON_SALES_INTERNAL');
  assert.ok(wrongInternalAlert, 'Expected EINVOICE_NON_SALES_INTERNAL alert for issued e-invoice on internal transfer');
  assert.equal(wrongInternalAlert.severity, 'blocker');
  const salesAlert = alerts.find((a) => a.alertCode === 'EINVOICE_WITHOUT_SALES_ORDER');
  if (salesAlert) {
    const salesPrefill = (await apiJson(`/alerts/${salesAlert.id}/prefill`, { token })).data;
    assert.ok(!salesPrefill.affectedItems.some((it) => it.entityId === internalInvId), 'Must NOT offer Lập Đơn bán for internal-transfer e-invoice');
  }
  const wrongPrefill = (await apiJson(`/alerts/${wrongInternalAlert.id}/prefill`, { token })).data;
  assert.equal(wrongPrefill.dialogKind, 'record_einvoice_04ss_evidence');
  assert.equal(wrongPrefill.complianceGuide?.requiresEvidence, true);
  assert.ok(!wrongPrefill.fields.some((f) => f.name === 'linkedAdjustmentInvoiceId'), 'Unrelated adjusted/replaced invoices must NOT appear as options');
  const wrongItem = wrongPrefill.affectedItems.find((it) => it.entityId === internalInvId);
  assert.ok(wrongItem);
  assert.match(wrongItem.directRoute || '', /\/admin\/finance\/e-invoice\/list\?search=9999/);

  // Linking an unrelated invoice must be rejected 422 even if sent directly via API
  const unrelatedInvId = randomUUID();
  sqliteConn.prepare(`INSERT INTO tax_hub_einvoices (
    id, app_code, external_id, reference_code, invoice_series, invoice_number, issued_date,
    subtotal_amount, vat_rate, vat_amount, total_amount, status, created_at, updated_at
  ) VALUES (?, 'erp', 'FT-UNRELATED', 'KIYO-ERP-FT-UNRELATED', 'C26TKN', '8888', '2026-12-20',
    10000, 0, 0, 10000, 'adjusted', ?, ?)`).run(unrelatedInvId, now, now);
  const wrongLinkRes = await apiJson(`/alerts/${wrongInternalAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'record_einvoice_04ss_evidence',
      selectedItemIds: [wrongItem.id],
      linkedEvidenceId: `tax_hub_einvoice:${unrelatedInvId}`,
      values: { resolutionType: 'einvoice_adjust_zero', linkedAdjustmentInvoiceId: unrelatedInvId, resolutionDate: '2026-12-28' },
    },
  });
  assert.equal(wrongLinkRes.status, 422, 'Must reject linking unrelated adjusted invoice');

  // Verify stored invoice PDF/XML proxy paths and Drive file_nodes auto-exposure in prefill
  sqliteConn.prepare("UPDATE tax_hub_einvoices SET pdf_url = 'https://vendor.example/pdf?token=secret', xml_url = 'https://vendor.example/xml?token=secret' WHERE id = ?").run(internalInvId);
  const driveFileId = randomUUID();
  const folderId = randomUUID();
  const junkDocId = randomUUID();
  const junkTxtId = randomUUID();
  sqliteConn.prepare(`INSERT INTO file_nodes (id, name, node_type, mime_type, size, owner_id, created_at, updated_at)
    VALUES (?, 'Thong-bao-04SS-test.pdf', 'file', 'application/pdf', 1234, ?, ?, ?)`).run(driveFileId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO file_nodes (id, name, node_type, mime_type, size, owner_id, created_at, updated_at)
    VALUES (?, 'Folder-04SS', 'dir', '', 0, ?, ?, ?)`).run(folderId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO file_nodes (id, name, node_type, mime_type, size, owner_id, created_at, updated_at)
    VALUES (?, 'HDCV-2026-08-TECH_Hop-dong.docx', 'file', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 4500, ?, ?, ?)`).run(junkDocId, adminId, now, now);
  sqliteConn.prepare(`INSERT INTO file_nodes (id, name, node_type, mime_type, size, owner_id, created_at, updated_at)
    VALUES (?, 'Van_ban_moi.txt', 'file', 'text/plain', 100, ?, ?, ?)`).run(junkTxtId, adminId, now, now);
  const refreshedPrefill = (await apiJson(`/alerts/${wrongInternalAlert.id}/prefill`, { token })).data;
  const refreshedItem = refreshedPrefill.affectedItems.find((it) => it.entityId === internalInvId);
  assert.equal(refreshedItem.pdfApiPath, `/tax-hub/einvoices/${internalInvId}/file/pdf`);
  assert.equal(refreshedItem.xmlApiPath, `/tax-hub/einvoices/${internalInvId}/file/xml`);
  assert.ok(!JSON.stringify(refreshedPrefill).includes('token=secret'), 'Raw vendor token URLs must never leak into prefill JSON');
  assert.ok(refreshedPrefill.existingEvidenceOptions.some((o) => o.value === `file_node:${driveFileId}`), 'Real relevant 04SS PDF must appear in existingEvidenceOptions');
  assert.ok(!refreshedPrefill.existingEvidenceOptions.some((o) => o.value === `file_node:${folderId}`), 'Directories must never appear as selectable evidence');
  assert.ok(!refreshedPrefill.existingEvidenceOptions.some((o) => o.value === `file_node:${junkDocId}`), 'Unrelated contracts must never appear in 04SS evidence dropdown');
  assert.ok(!refreshedPrefill.existingEvidenceOptions.some((o) => o.value === `file_node:${junkTxtId}`), 'Unrelated txt files must never appear in 04SS evidence dropdown');
  assert.ok(!refreshedPrefill.existingEvidenceOptions.some((o) => String(o.value).startsWith('tax_hub_einvoice:')), 'Unrelated output e-invoices must never appear in 04/SS existingEvidenceOptions');

  // Binding a Drive contract DOCX or folder must fail 422
  const junkBindRes = await apiJson(`/alerts/${wrongInternalAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'record_einvoice_04ss_evidence',
      selectedItemIds: [wrongItem.id],
      linkedEvidenceId: `file_node:${junkDocId}`,
      values: { resolutionType: 'einvoice_04ss_notice', resolutionDate: '2026-12-28' },
    },
  });
  assert.equal(junkBindRes.status, 422, 'Must reject unrelated DOCX contract as 04/SS evidence');

  // Binding a Drive folder must fail 422
  const folderBindRes = await apiJson(`/alerts/${wrongInternalAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'record_einvoice_04ss_evidence',
      selectedItemIds: [wrongItem.id],
      linkedEvidenceId: `file_node:${folderId}`,
      values: { resolutionType: 'einvoice_04ss_notice', resolutionDate: '2026-12-28' },
    },
  });
  assert.equal(folderBindRes.status, 422, 'Must reject folder as evidence');

  const unbackedRes = await apiJson(`/alerts/${wrongInternalAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'record_einvoice_04ss_evidence',
      selectedItemIds: [wrongItem.id],
      values: { resolutionType: 'einvoice_04ss_notice', documentNumber: 'TB-04SS-9999', resolutionDate: '2026-12-28' },
    },
  });
  assert.equal(unbackedRes.status, 422, '04/SS resolution must require uploaded PDF/XML proof');

  const upload04ss = await apiJson('/alerts/evidence/upload', {
    method: 'POST',
    token,
    body: {
      alertId: wrongInternalAlert.id,
      alertCode: 'EINVOICE_NON_SALES_INTERNAL',
      fileName: 'TB-04SS-9999.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4 test 04ss proof').toString('base64'),
    },
  });
  assert.equal(upload04ss.status, 201);
  const backedRes = await apiJson(`/alerts/${wrongInternalAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'record_einvoice_04ss_evidence',
      selectedItemIds: [wrongItem.id],
      evidenceAttachmentIds: [upload04ss.data.attachment.id],
      values: {
        resolutionType: 'einvoice_04ss_notice',
        documentNumber: '',
        resolutionDate: '2026-12-28',
        note: 'Da gui CQT Mau 04/SS-HDDT',
      },
    },
  });
  assert.equal(backedRes.status, 200);
  const stillIssued = sqliteConn.prepare('SELECT status, total_amount FROM tax_hub_einvoices WHERE id = ?').get(internalInvId);
  assert.equal(stillIssued.status, 'issued', 'Issued CQT invoice status must remain untouched');
  assert.equal(stillIssued.total_amount, 214950, 'Issued CQT invoice total must remain untouched');
  const savedEv = sqliteConn.prepare('SELECT evidence_type, document_number, entity_type, entity_id FROM alert_evidence_attachments WHERE id = ?').get(upload04ss.data.attachment.id);
  assert.equal(savedEv.evidence_type, 'einvoice_04ss_notice');
  assert.equal(savedEv.document_number, 'TB-04SS-9999.pdf', 'Blank documentNumber should truthfully fall back to uploaded filename');
  assert.equal(savedEv.entity_type, 'tax_hub_einvoice');
  assert.equal(savedEv.entity_id, internalInvId);
  const alertsAfter04ss = (await apiJson('/alerts?status=open', { token })).data.alerts;
  assert.ok(!alertsAfter04ss.some((a) => a.alertCode === 'EINVOICE_NON_SALES_INTERNAL'), 'EINVOICE_NON_SALES_INTERNAL must auto-close after 04/SS proof is bound');
  const docNumField = wrongPrefill.fields.find((f) => f.name === 'documentNumber');
  assert.ok(docNumField && !docNumField.required, 'documentNumber in 04/SS modal must be optional');

  // Upload XML evidence returns parsedDocument automatically (both TT78 HDon and 04/SS TBao)
  const sampleXml04ss = `<TBao><DLTBao><SoTBao>TB-04SS-AUTO-1</SoTBao><NLap>2026-12-28</NLap><KHHDon>C26TKN</KHHDon><SHDon>1609</SHDon><LDo>Phat hanh nham noi bo</LDo></DLTBao></TBao>`;
  const xmlUpRes = await apiJson('/alerts/evidence/upload', {
    method: 'POST',
    token,
    body: {
      alertId: wrongInternalAlert.id,
      alertCode: 'EINVOICE_NON_SALES_INTERNAL',
      fileName: '04ss-1609.xml',
      mimeType: 'application/xml',
      contentBase64: Buffer.from(sampleXml04ss, 'utf8').toString('base64'),
    },
  });
  assert.equal(xmlUpRes.status, 201);
  assert.equal(xmlUpRes.data.parsedDocument?.kind, '04ss');
  assert.equal(xmlUpRes.data.parsedDocument?.documentNumber, 'TB-04SS-AUTO-1');
  assert.equal(xmlUpRes.data.parsedDocument?.resolutionDate, '2026-12-28');

  const sampleXmlHDon = `<HDon><DLHDon><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>1C26TAA</KHHDon><SHDon>00001234</SHDon><NLap>2026-12-10</NLap></TTChung><NDHDon><NBan><Ten>Cong ty ABC</Ten><MST>0301234567</MST></NBan><DSHHDVu><HHDVu><THHDVu>May chu ao</THHDVu><SLuong>1</SLuong><DGia>1000000</DGia><ThTien>1000000</ThTien><TSuat>10%</TSuat><TThue>100000</TThue></HHDVu></DSHHDVu><TToan><TgTCThue>1000000</TgTCThue><TgTThue>100000</TgTThue><TgTTTBSo>1100000</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>`;
  const hdonUpRes = await apiJson('/alerts/evidence/upload', {
    method: 'POST',
    token,
    body: {
      fileName: 'hd-1234.xml',
      mimeType: 'application/xml',
      contentBase64: Buffer.from(sampleXmlHDon, 'utf8').toString('base64'),
    },
  });
  assert.equal(hdonUpRes.status, 201);
  assert.equal(hdonUpRes.data.parsedDocument?.kind, 'einvoice');
  assert.equal(hdonUpRes.data.parsedDocument?.documentNumber, '1C26TAA00001234');
  assert.equal(hdonUpRes.data.parsedDocument?.sellerTaxCode, '0301234567');
  assert.equal(hdonUpRes.data.parsedDocument?.totalAmount, 1100000);

  // Strict write-path gates: block intermediary wallet on sales cash-in & sales docs
  const prevCompSetting = sqliteConn.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'company_profile'").get();
  const fullProfile = {
    companyName: 'Cong ty TNHH Kiem thu ERP',
    taxCode: '0319999999',
    address: 'TP HCM',
    legalForm: 'llc_single',
    companySize: 'micro',
    industry: 'Phan mem',
    accountingRegime: 'TT133',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
    vatFilingPeriod: 'quarter',
  };
  sqliteConn.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, updated_at)
    VALUES ('company_profile', ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
  `).run(JSON.stringify(fullProfile), now);
  try {
    const badCashIn = await apiJson('/finance/cash-transactions', {
      method: 'POST',
      token,
      body: {
        type: 'Thu',
        source: 'bank',
        category: 'Thu tiền bán hàng',
        amount: 50000,
        date: '2026-12-20',
        recipientOrPayer: 'Ví MoMo',
        account: 'MBBank',
        status: 'Chờ duyệt',
      },
    });
    assert.equal(badCashIn.status, 422, `Must block intermediary wallet counterparty on sales cash-in (got ${badCashIn.status}: ${JSON.stringify(badCashIn.data)})`);

    const badSaleDoc = await apiJson('/finance/documents', {
      method: 'POST',
      token,
      body: {
        documentType: 'sale',
        subtype: 'Bán hàng hóa',
        partnerName: 'CONG TY CO PHAN ZION',
        description: 'Test sale',
        amount: 50000,
        documentDate: '2026-12-20',
        status: 'Nháp',
      },
    });
    assert.equal(badSaleDoc.status, 422, `Must block intermediary wallet partner on sales doc (got ${badSaleDoc.status}: ${JSON.stringify(badSaleDoc.data)})`);
  } finally {
    if (prevCompSetting) {
      sqliteConn.prepare("UPDATE system_settings SET setting_value = ? WHERE setting_key = 'company_profile'").run(prevCompSetting.setting_value);
    } else {
      sqliteConn.prepare("DELETE FROM system_settings WHERE setting_key = 'company_profile'").run();
    }
  }

  const cashOutAlert = alerts.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.ok(cashOutAlert);
  const cashOutPrefill = (await apiJson(`/alerts/${cashOutAlert.id}/prefill`, { token })).data;
  assert.ok(!cashOutPrefill.affectedItems.some((it) => it.entityId === chiLinkedId), 'Cash-out directly linked to finance_input_einvoices must be excluded from prefill');
  const sepayItem = cashOutPrefill.affectedItems.find((it) => it.entityId === chiSePayId);
  assert.ok(sepayItem, 'Expected unlinked SePay SaaS invoice Chi voucher in prefill');
  assert.doesNotMatch(sepayItem.warningTag || '', /Ghi nhầm|ví thanh toán/i, 'Genuine SePay SaaS vendor Chi must NOT warn about wallet name');

  // Balanced multi-line p.lines GL entry must NOT trigger false UNBALANCED_GL
  const glKey = `input-einv:${inputInvId}`;
  sqliteConn.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`).run(
    randomUUID(),
    glKey,
    adminId,
    JSON.stringify({
      key: glKey,
      voucherCode: 'HDMV-TEST-01',
      entryDate: '2026-12-03',
      description: 'Tách VAT đầu vào',
      amount: 98880,
      lines: [
        { account: '1331', debit: 98880, credit: 0 },
        { account: '242', debit: 0, credit: 98880 },
      ],
      status: 'Đã ghi sổ cái',
      sourceModule: 'input_einvoice',
      sourceReference: `input_einvoice:${inputInvId}`,
    }),
    now,
    now,
  );
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const afterGlAlerts = (await apiJson('/alerts?status=open', { token })).data.alerts;
  assert.equal(afterGlAlerts.some((a) => a.alertCode === 'UNBALANCED_GL'), false, 'Balanced multi-line p.lines GL entry must NOT trigger UNBALANCED_GL');
});

test('Repeat bank transfers reusing the same payment code create distinct draft e-invoices without hijacking, and fix_purchase_purpose syncs GL', async () => {
  const now = new Date().toISOString();
  const shopId = randomUUID();
  const prodId = randomUUID();
  const bank1Id = randomUUID();
  const bank2Id = randomUUID();
  const cash1Id = randomUUID();
  const cash2Id = randomUUID();
  const payCode = 'KMCNAPREPEAT99';

  sqliteConn.prepare(`INSERT INTO shop_sources (
    id, code, name, status, default_buyer_name, default_item_code, default_item_name, default_unit, default_vat_rate, created_at, updated_at
  ) VALUES (?, 'SHOP-REP', 'Nguồn thu lặp mã', 'active', 'Bán cho người tiêu dùng', 'DV-REP', 'Dịch vụ máy chủ', 'Lần', 10, ?, ?)`).run(shopId, now, now);
  sqliteConn.prepare(`INSERT INTO shop_source_products (
    id, shop_id, code, name, unit, vat_rate, payment_code_prefix, is_default, status, created_at, updated_at
  ) VALUES (?, ?, 'DV-REP', 'Dịch vụ máy chủ', 'Lần', 10, 'KMCNAP', 1, 'active', ?, ?)`).run(prodId, shopId, now, now);

  for (const [bId, cId, ftRef, dt] of [
    [bank1Id, cash1Id, 'FT26362111111111', '2026-12-20 10:00:00'],
    [bank2Id, cash2Id, 'FT26362222222222', '2026-12-20 10:05:00'],
  ]) {
    sqliteConn.prepare(`INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount,
      reference_code, payment_code, content, reconcile_status, shop_id, created_at, updated_at
    ) VALUES (?, 'sepay', ?, 'MBBank', '6666662018', ?, 'in', 10000, ?, ?, ?, 'unmatched', ?, ?, ?)`).run(
      bId, `tx-${ftRef}`, dt, ftRef, payCode, payCode, shopId, now, now,
    );
    sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
      status, note, reference, source_document, shop_id, journal_lines_json, created_by, created_at, updated_at
    ) VALUES (?, ?, 'Thu', 'bank', 'Thu tiền bán hàng', 10000, '2026-12-20', 'Bán cho người tiêu dùng', 'MBBank (6666662018)',
      'Đã hoàn thành', ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      cId, `PT-${ftRef.slice(-6)}`, payCode, payCode, `bank-tx:${bId}`, shopId,
      JSON.stringify([{ debitAccount: '112', creditAccount: '131', amount: 10000 }]), adminId, now, now,
    );
  }

  const syncRes = await apiJson('/tax-hub/einvoices/sync-drafts-from-cash', { method: 'POST', token, body: { dateFrom: '2026-12-20', dateTo: '2026-12-20' } });
  assert.equal(syncRes.status, 200);
  const createdDrafts = sqliteConn.prepare("SELECT id, bank_tx_id, cash_transaction_id, external_id, reference_code FROM tax_hub_einvoices WHERE bank_tx_id IN (?, ?) AND status <> 'cancelled'")
    .all(bank1Id, bank2Id);
  assert.equal(createdDrafts.length, 2, 'Both repeat transfers reusing the same payment code must receive distinct draft e-invoices');
  assert.notEqual(createdDrafts[0].reference_code, createdDrafts[1].reference_code, 'Each repeat draft must have a unique reference_code');

  // Re-running sync must be idempotent (zero duplicates)
  const syncRes2 = await apiJson('/tax-hub/einvoices/sync-drafts-from-cash', { method: 'POST', token, body: { dateFrom: '2026-12-20', dateTo: '2026-12-20' } });
  assert.equal(syncRes2.status, 200);
  const afterResync = sqliteConn.prepare("SELECT id FROM tax_hub_einvoices WHERE bank_tx_id IN (?, ?) AND status <> 'cancelled'").all(bank1Id, bank2Id);
  assert.equal(afterResync.length, 2);

  // fix_purchase_purpose on a completed Chi voucher must sync matching GL entry
  const chiId = randomUUID();
  sqliteConn.prepare(`INSERT INTO finance_cash_transactions (
    id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
    status, note, journal_lines_json, created_by, created_at, updated_at
  ) VALUES (?, 'PC-PURPOSE-GL', 'Chi', 'bank', 'Chi mua hàng hóa', 1500000, '2026-12-21', 'NCC Test', 'MBBank',
    'Đã hoàn thành', 'Mua thiết bị kiểm thử', ?, ?, ?, ?)`).run(
    chiId, JSON.stringify([{ debitAccount: '331', creditAccount: '112', amount: 1500000 }]), adminId, now, now,
  );
  const glId = randomUUID();
  sqliteConn.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`).run(
    glId, `cash-voucher:${chiId}:1`, adminId,
    JSON.stringify({ key: `cash-voucher:${chiId}:1`, entryDate: '2026-12-21', debitAccount: '331', creditAccount: '112', amount: 1500000 }),
    now, now,
  );
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const purposeAlert = (await apiJson('/alerts?status=open', { token })).data.alerts.find(a => a.alertCode === 'PURCHASE_PURPOSE_MISSING');
  assert.ok(purposeAlert, 'Expected PURCHASE_PURPOSE_MISSING alert');
  const fixRes = await apiJson(`/alerts/${purposeAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'classify_purchase_purpose', values: { purpose: 'tool_supply' }, selectedItemIds: [`cash_transaction:${chiId}`] },
  });
  assert.equal(fixRes.status, 200);
  const glAfter = JSON.parse(sqliteConn.prepare('SELECT payload_json FROM collection_records WHERE id = ?').get(glId).payload_json);
  assert.equal(glAfter.debitAccount, '153', 'classify_purchase_purpose must sync debitAccount in finance_general_ledger');
});

test('HR_ACTIVE_NO_CONTRACT prefill works, foreign outflows separate to CASH_OUT_FOREIGN_FCT_REQUIRED, EINVOICE_DRAFT_PENDING_ISSUE fires, and zero provider hardcoding exists', async () => {
  const now = new Date().toISOString();

  // 1. No hardcoded company-specific e-invoice provider in alert engines
  for (const fname of ['contextualAlertsEngine.mjs', 'alertQuickResolveEngine.mjs']) {
    const content = readFileSync(path.join(apiDir, fname), 'utf8');
    assert.ok(!/Mắt Bão/i.test(content), `${fname} must not hardcode company-specific provider Mắt Bão`);
  }

  // 2. HR_ACTIVE_NO_CONTRACT must return create_or_update_contract (NEVER generic_resolve) with real affectedItems
  const empId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO users (id, employee_code, name, email, password_hash, role, is_active, created_at, updated_at)
    VALUES (?, 'NV-NOHD-1', 'Tran Van Hop Dong', 'nohd1@example.test', 'hash', 'USER', 1, ?, ?)
  `).run(empId, now, now);

  // 3. Foreign contractor outflow (Apple Inc USD) separates from domestic CASH_OUT_WITHOUT_PURCHASE_DOC -> CASH_OUT_FOREIGN_FCT_REQUIRED
  const foreignCashId = randomUUID();
  const domesticFptId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PC-APPLE-USD', 'Chi', 'bank', 'Chi phí phần mềm dịch vụ nước ngoài', 2577957, '2026-12-25', 'Apple Inc', 'MBBank', 'Đã hoàn thành',
      'RetailVISADN-889299-99-USD-635957712253-APPLE.COM/US-The 1161889290 (Apple Invoice #MD43844699)', ?, ?, ?)
  `).run(foreignCashId, adminId, now, now);
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PC-FPT-PAREN', 'Chi', 'bank', 'Chi phí dịch vụ phần mềm và viễn thông', 5500000, '2026-12-24', 'FPT Telecom', 'MBBank', 'Đã hoàn thành',
      'MBCT Thanh toan mang fpt DLC1ZUF5/727894 (TK nhan: FPT TELECOM Z68682633781234567890)', ?, ?, ?)
  `).run(domesticFptId, adminId, now, now);

  // 4. HR_MID_MONTH_PRORATION prefill must return confirm_payroll_proration (NEVER generic_resolve)
  const prKey = `PR-MID-${randomUUID().slice(0, 8)}`;
  sqliteConn.prepare(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'payroll', ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    prKey,
    adminId,
    JSON.stringify({ employeeName: 'Tran Van Hop Dong', period: '2026-12', joinDate: '2026-12-15', actualWorkDays: 26, standardWorkDays: 26, netSalary: 12000000 }),
    now,
    now,
  );

  // 5. Paid ready-to-issue draft e-invoice must trigger EINVOICE_DRAFT_PENDING_ISSUE
  const shopRow = sqliteConn.prepare("SELECT id FROM shop_sources WHERE status = 'active' LIMIT 1").get();
  const paidBankId = randomUUID();
  const readyDraftId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, created_at, updated_at
    ) VALUES (?, 'sepay', 'SEPAY-DR-1', 'FT-READY-DRAFT-1', '2026-12-28', 'in', 50000, 'Thanh toan dich vu', ?, ?, ?)
  `).run(paidBankId, shopRow.id, now, now);
  sqliteConn.prepare(`
    INSERT INTO tax_hub_einvoices (
      id, app_code, reference_code, status, subtotal_amount, vat_rate, vat_amount, total_amount,
      buyer_json, items_json, issued_date, shop_id, bank_tx_id, created_at, updated_at
    ) VALUES (?, 'erp', 'REF-READY-DRAFT-1', 'draft', 45455, 10, 4545, 50000, ?, ?, '2026-12-28', ?, ?, ?, ?)
  `).run(
    readyDraftId,
    JSON.stringify({ name: DEFAULT_CONSUMER_BUYER_NAME, type: 'individual', taxCode: '' }),
    JSON.stringify([{ item_code: 'SV1', item_name: 'Dịch vụ máy chủ tiêu chuẩn', unit: 'Lần', quantity: 1, unit_price: 45455, tax_rate: 10 }]),
    shopRow.id,
    paidBankId,
    now,
    now,
  );

  // 6. Bank inflow without shop must have non-empty message & varianceAmount
  const noShopBankId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, matched_event_id, created_at, updated_at
    ) VALUES (?, 'sepay', 'SEPAY-NS-MSG', 'FT-NOSHOP-MSG-1', '2026-12-21', 'in', 200000, 'NGUYEN VAN TEST chuyen tien', '', 'evt-ns-msg', ?, ?)
  `).run(noShopBankId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const openAlerts = (await apiJson('/alerts?status=open', { token })).data.alerts;

  // Verify HR_ACTIVE_NO_CONTRACT prefill & quick-resolve
  const hrNoContract = openAlerts.find((a) => a.alertCode === 'HR_ACTIVE_NO_CONTRACT');
  assert.ok(hrNoContract, 'Expected HR_ACTIVE_NO_CONTRACT alert');
  const hrPf = (await apiJson(`/alerts/${hrNoContract.id}/prefill`, { token })).data;
  assert.equal(hrPf.dialogKind, 'create_or_update_contract', 'HR_ACTIVE_NO_CONTRACT must NEVER fall back to generic_resolve');
  assert.ok(hrPf.affectedItems.some((it) => it.id === empId), 'Prefill must list the contract-less employee');
  const createContractRes = await apiJson(`/alerts/${hrNoContract.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'create_or_update_contract',
      values: { mode: 'create', userId: empId, code: 'HDLD-2026-NOHD1', name: 'HĐLĐ xác định thời hạn', employeeName: 'Tran Van Hop Dong', startDate: '2026-12-01', endDate: '2027-12-01', salary: 10000000, status: 'Còn hiệu lực' },
      selectedItemIds: [empId],
    },
  });
  assert.equal(createContractRes.status, 200);

  // Verify foreign contractor separation & quick-resolve
  const fctAlert = openAlerts.find((a) => a.alertCode === 'CASH_OUT_FOREIGN_FCT_REQUIRED');
  assert.ok(fctAlert, 'Expected CASH_OUT_FOREIGN_FCT_REQUIRED for Apple Inc USD payment');
  const fctPf = (await apiJson(`/alerts/${fctAlert.id}/prefill`, { token })).data;
  assert.equal(fctPf.dialogKind, 'declare_foreign_contractor_tax');
  const foreignPrefill = fctPf.affectedItems.find(item => item.entityId === foreignCashId).values;
  for (const key of ['country', 'businessType', 'priceIncludesTax', 'vatApplicable']) assert.equal(foreignPrefill[key], '', key);
  const incompleteFct = { ...foreignPrefill, contractorName: 'Apple Inc', country: 'US', businessType: 'services', priceIncludesTax: 'no', vatApplicable: 'yes' };
  const beforeIncomplete = sqliteConn.prepare("SELECT COUNT(*) AS n FROM collection_records WHERE scope = 'finance_contractor_taxes'").get().n;
  for (const key of ['country', 'businessType', 'priceIncludesTax', 'vatApplicable', 'actionMode']) {
    const rejected = await apiJson(`/alerts/${fctAlert.id}/quick-resolve`, {
      method: 'POST', token, body: { dialogKind: 'declare_foreign_contractor_tax', selectedItemIds: [`cash_transaction:${foreignCashId}`], values: { ...incompleteFct, [key]: '' } },
    });
    assert.equal(rejected.status, 422, key);
    assert.equal(sqliteConn.prepare("SELECT COUNT(*) AS n FROM collection_records WHERE scope = 'finance_contractor_taxes'").get().n, beforeIncomplete);
  }
  assert.ok(fctPf.affectedItems.some((it) => it.entityId === foreignCashId));
  const domAlert = openAlerts.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.ok(domAlert, 'Expected domestic CASH_OUT_WITHOUT_PURCHASE_DOC for FPT');
  const openParens = (domAlert.message.match(/\(/g) || []).length;
  const closeParens = (domAlert.message.match(/\)/g) || []).length;
  assert.equal(openParens, closeParens, `Banner message must have balanced parentheses: ${domAlert.message}`);
  const domPf = (await apiJson(`/alerts/${domAlert.id}/prefill`, { token })).data;
  assert.equal(domPf.affectedItems.some((it) => it.entityId === foreignCashId), false, 'Foreign vendor must NOT mix into domestic purchase alert');

  const fctRes = await apiJson(`/alerts/${fctAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'declare_foreign_contractor_tax',
      values: {
        actionMode: 'create_fct_record',
        cashTransactionId: foreignCashId,
        contractorName: 'Apple Inc',
        country: 'US',
        contractNo: 'MD43844699',
        businessType: 'royalty',
        amount: 2577957,
        priceIncludesTax: 'no',
        vatApplicable: 'no',
        paymentDate: '2026-12-25',
        filingMode: 'occurrence',
      },
      selectedItemIds: [`cash_transaction:${foreignCashId}`],
    },
  });
  assert.equal(fctRes.status, 200);
  const fctCount = sqliteConn.prepare("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = 'finance_contractor_taxes'").get();
  assert.ok(Number(fctCount.cnt) >= 1, 'declare_foreign_contractor_tax must persist record into finance_contractor_taxes');

  // Verify EINVOICE_DRAFT_PENDING_ISSUE
  const draftAlert = openAlerts.find((a) => a.alertCode === 'EINVOICE_DRAFT_PENDING_ISSUE');
  assert.ok(draftAlert, 'Expected EINVOICE_DRAFT_PENDING_ISSUE for paid ready draft');
  const draftPf = (await apiJson(`/alerts/${draftAlert.id}/prefill`, { token })).data;
  assert.ok(draftPf.affectedItems.some((it) => it.entityId === readyDraftId));

  // Verify HR_MID_MONTH_PRORATION prefill & quick-resolve
  const midAlert = openAlerts.find((a) => a.alertCode === 'HR_MID_MONTH_PRORATION');
  assert.ok(midAlert, 'Expected HR_MID_MONTH_PRORATION');
  const midPf = (await apiJson(`/alerts/${midAlert.id}/prefill`, { token })).data;
  assert.equal(midPf.dialogKind, 'confirm_payroll_proration');
  const midRes = await apiJson(`/alerts/${midAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'confirm_payroll_proration', values: { actualWorkDays: 14, note: 'Đã tính theo ngày vào làm' }, selectedItemIds: [midPf.affectedItems[0].id] },
  });
  assert.equal(midRes.status, 200);

  // Verify BANK_TX_MISSING_REVENUE_SOURCE has non-empty message & varianceAmount
  const bankNoShopAlert = openAlerts.find((a) => a.alertCode === 'BANK_TX_MISSING_REVENUE_SOURCE');
  assert.ok(bankNoShopAlert);
  assert.ok(bankNoShopAlert.message.length > 0, 'BANK_TX_MISSING_REVENUE_SOURCE must have descriptive non-empty message');
  assert.ok(bankNoShopAlert.varianceAmount >= 200000, 'BANK_TX_MISSING_REVENUE_SOURCE must report total VND varianceAmount');
});

test('Universal multi-case classification handles wrong transfers, refunds, deposits, shareholders, and non-FCT items cleanly', async () => {
  const now = new Date().toISOString();

  // 1. Unmatched bank+cash inflow -> assign_shop_source prefill exposes classificationOptions & wrong_transfer reclassifies to CR 3388 + closes ALL 3 alerts!
  const bWrongId = randomUUID();
  const cWrongId = randomUUID();
  const glWrongId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, reference_code, transaction_date, transfer_type, amount, content, shop_id, created_at, updated_at
    ) VALUES (?, 'sepay', 'SEPAY-WRONG-TR-1', 'FT-WRONG-TR-1', '2026-12-21', 'in', 200000, 'KHACH A chuyen tien', '', ?, ?)
  `).run(bWrongId, now, now);
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
      status, note, source_document, shop_id, journal_lines_json, created_by, created_at, updated_at
    ) VALUES (?, 'PT-WRONG-TR-1', 'Thu', 'bank', 'Thu tiền gửi ngân hàng', 200000, '2026-12-21', 'Khách A', 'MBBank',
      'Đã hoàn thành', 'KHACH A chuyen tien', ?, '', ?, ?, ?, ?)
  `).run(cWrongId, `bank-tx:${bWrongId}`, JSON.stringify([{ debitAccount: '112', creditAccount: '131', amount: 200000 }]), adminId, now, now);
  sqliteConn.prepare(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
  `).run(glWrongId, `cash-voucher:${cWrongId}:1`, adminId, JSON.stringify({ debitAccount: '112', creditAccount: '131', amount: 200000 }), now, now);

  // 2. Outgoing refund of wrong transfer -> CASH_OUT_WITHOUT_PURCHASE_DOC exposes OUTFLOW_CLASSIFICATION_OPTIONS & reclassify_cash_flow updates DR 3388 + GL!
  const cRefundOutId = randomUUID();
  const glRefundOutId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
      status, note, journal_lines_json, created_by, created_at, updated_at
    ) VALUES (?, 'PC-TRA-LAI-1', 'Chi', 'bank', 'Chi tiền gửi ngân hàng', 200000, '2026-12-22', 'Khách A', 'MBBank',
      'Đã hoàn thành', 'Gui tra Khach A 200k', ?, ?, ?, ?)
  `).run(cRefundOutId, JSON.stringify([{ debitAccount: '331', creditAccount: '112', amount: 200000 }]), adminId, now, now);
  sqliteConn.prepare(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)
  `).run(glRefundOutId, `cash-voucher:${cRefundOutId}:1`, adminId, JSON.stringify({ debitAccount: '331', creditAccount: '112', amount: 200000 }), now, now);

  // 3. Shareholder without labor contract -> HR_ACTIVE_NO_CONTRACT supports mark_shareholder
  const shId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO users (id, employee_code, name, email, password_hash, role, is_active, created_at, updated_at)
    VALUES (?, 'CD-01', 'Co Dong Khong HDLD', 'codong1@example.test', 'hash', 'USER', 1, ?, ?)
  `).run(shId, now, now);

  // 4. Foreign card charge flagged FCT -> not_foreign_fct closes cleanly without fake 01/NTNN
  const nonFctChiId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO finance_cash_transactions (
      id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name,
      status, note, created_by, created_at, updated_at
    ) VALUES (?, 'PC-NON-FCT-1', 'Chi', 'bank', 'Chi phí phần mềm dịch vụ nước ngoài', 99000, '2026-12-26', 'Layer Test', 'MBBank',
      'Đã hoàn thành', 'RetailVISADN-0001-4-USD-LAYER', ?, ?, ?)
  `).run(nonFctChiId, adminId, now, now);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list1 = (await apiJson('/alerts?status=open', { token })).data.alerts;

  // Test inflow reclassification via assign_shop_source (wrong_transfer) — AND verify single 200k linked bank+cash fires ONLY 1 alert!
  const cashShopAlert = list1.find((a) => a.alertCode === 'CASH_TX_MISSING_REVENUE_SOURCE');
  assert.ok(cashShopAlert, 'Expected CASH_TX_MISSING_REVENUE_SOURCE');
  const bankDupAlert = list1.find((a) => a.alertCode === 'BANK_TX_MISSING_REVENUE_SOURCE');
  if (bankDupAlert) {
    const bankDupPf = (await apiJson(`/alerts/${bankDupAlert.id}/prefill`, { token })).data;
    assert.equal(bankDupPf.affectedItems.some((it) => it.entityId === bWrongId), false, 'Bank tx linked to cash voucher must NOT duplicate under BANK_TX_MISSING_REVENUE_SOURCE');
  }
  const cashInDupAlert = list1.find((a) => a.alertCode === 'CASH_IN_WITHOUT_SALES_ORDER');
  if (cashInDupAlert) {
    const cashInDupPf = (await apiJson(`/alerts/${cashInDupAlert.id}/prefill`, { token })).data;
    assert.equal(cashInDupPf.affectedItems.some((it) => it.entityId === cWrongId), false, 'Unclassified cash inflow must NOT duplicate under CASH_IN_WITHOUT_SALES_ORDER');
  }
  const cashShopPf = (await apiJson(`/alerts/${cashShopAlert.id}/prefill`, { token })).data;
  assert.ok(Array.isArray(cashShopPf.classificationOptions) && cashShopPf.classificationOptions.some((o) => o.value === 'wrong_transfer'), 'Cash prefill must expose wrong_transfer classification');
  const wrongItem = cashShopPf.affectedItems.find((it) => it.entityId === cWrongId);
  assert.ok(wrongItem && wrongItem.values.classification === '', 'Unmatched cash inflow must NOT default to sale');
  const reclassInRes = await apiJson(`/alerts/${cashShopAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'assign_shop_source',
      values: { perItemAssignments: { [`cash_transaction:${cWrongId}`]: { classification: 'wrong_transfer', shopId: '', productId: '' } } },
      selectedItemIds: [`cash_transaction:${cWrongId}`],
    },
  });
  assert.equal(reclassInRes.status, 200);
  const cWrongAfter = sqliteConn.prepare('SELECT category, shop_id, journal_lines_json FROM finance_cash_transactions WHERE id = ?').get(cWrongId);
  assert.equal(cWrongAfter.category, 'Thu chuyển nhầm chờ hoàn trả');
  assert.equal(cWrongAfter.shop_id, '');
  assert.equal(JSON.parse(cWrongAfter.journal_lines_json)[0].creditAccount, '3388');
  const glWrongAfter = JSON.parse(sqliteConn.prepare('SELECT payload_json FROM collection_records WHERE id = ?').get(glWrongId).payload_json);
  assert.equal(glWrongAfter.creditAccount, '3388', 'GL creditAccount must sync to 3388');

  // Test outflow reclassification via reclassify_cash_flow (wrong_transfer_refund)
  const outAlert = list1.find((a) => a.alertCode === 'CASH_OUT_WITHOUT_PURCHASE_DOC');
  assert.ok(outAlert);
  const outPf = (await apiJson(`/alerts/${outAlert.id}/prefill`, { token })).data;
  assert.ok(Array.isArray(outPf.classificationOptions) && outPf.classificationOptions.some((o) => o.value === 'wrong_transfer_refund'));
  const reclassOutRes = await apiJson(`/alerts/${outAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'reclassify_cash_flow',
      values: { perItemAssignments: { [`cash_transaction:${cRefundOutId}`]: { classification: 'wrong_transfer_refund' } } },
      selectedItemIds: [`cash_transaction:${cRefundOutId}`],
    },
  });
  assert.equal(reclassOutRes.status, 200);
  const glRefundAfter = JSON.parse(sqliteConn.prepare('SELECT payload_json FROM collection_records WHERE id = ?').get(glRefundOutId).payload_json);
  assert.equal(glRefundAfter.debitAccount, '3388', 'GL debitAccount must sync to 3388 for wrong-transfer refund');

  // Test HR_ACTIVE_NO_CONTRACT mark_shareholder
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list2 = (await apiJson('/alerts?status=open', { token })).data.alerts;
  const hrAlert = list2.find((a) => a.alertCode === 'HR_ACTIVE_NO_CONTRACT');
  assert.ok(hrAlert);
  const shRes = await apiJson(`/alerts/${hrAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: { dialogKind: 'create_or_update_contract', values: { actionMode: 'mark_shareholder' }, selectedItemIds: [shId] },
  });
  assert.equal(shRes.status, 200);

  // Test CASH_OUT_FOREIGN_FCT_REQUIRED not_foreign_fct
  const fctAlert = list2.find((a) => a.alertCode === 'CASH_OUT_FOREIGN_FCT_REQUIRED');
  assert.ok(fctAlert);
  const nonFctRes = await apiJson(`/alerts/${fctAlert.id}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'declare_foreign_contractor_tax',
      values: { actionMode: 'not_foreign_fct', cashTransactionId: nonFctChiId, contractorName: 'Layer Test', contractNo: 'REF-1', note: 'Giao dịch hoàn hủy thẻ' },
      selectedItemIds: [`cash_transaction:${nonFctChiId}`],
    },
  });
  assert.equal(nonFctRes.status, 200);

  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const list3 = (await apiJson('/alerts?status=open', { token })).data.alerts;
  const cashShopAfter = list3.find((a) => a.alertCode === 'CASH_TX_MISSING_REVENUE_SOURCE');
  if (cashShopAfter) {
    const pfAfter = (await apiJson(`/alerts/${cashShopAfter.id}/prefill`, { token })).data;
    assert.equal(pfAfter.affectedItems.some((it) => it.entityId === cWrongId), false, 'Reclassified wrong transfer must leave CASH_TX_MISSING_REVENUE_SOURCE');
  }
  const hrAfter = list3.find((a) => a.alertCode === 'HR_ACTIVE_NO_CONTRACT');
  if (hrAfter) {
    const pfAfter = (await apiJson(`/alerts/${hrAfter.id}/prefill`, { token })).data;
    assert.equal(pfAfter.affectedItems.some((it) => it.id === shId), false, 'Shareholder marked non-HĐLĐ must leave HR_ACTIVE_NO_CONTRACT');
  }
  const fctAfter = list3.find((a) => a.alertCode === 'CASH_OUT_FOREIGN_FCT_REQUIRED');
  if (fctAfter) {
    const pfAfter = (await apiJson(`/alerts/${fctAfter.id}/prefill`, { token })).data;
    assert.equal(pfAfter.affectedItems.some((it) => it.entityId === nonFctChiId), false, 'Confirmed non-FCT charge must leave CASH_OUT_FOREIGN_FCT_REQUIRED');
  }
});
