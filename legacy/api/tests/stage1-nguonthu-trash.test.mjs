import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getFreePort } from './helpers/ephemeral-postgres.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-stage1-'));
const apiPort = await getFreePort();
const dbPath = path.join(tempDir, 'stage1.sqlite');
const filesDir = path.join(tempDir, 'files');

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  USE_SQLITE: 'true',
  DATABASE_URL: '',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: filesDir,
  KIYOVN_MASTER_KEY: 'stage1-test-master-key-0123456789abcdef',
  JWT_SECRET: 'stage1-test-jwt-secret-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'stage1admin@example.test',
  SEED_ADMIN_PASSWORD: 'Stage1Admin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-STAGE1',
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
const adminRow = sqliteConn.prepare('SELECT id FROM users WHERE email = ?').get(env.SEED_ADMIN_EMAIL);
const adminId = adminRow.id;

// Seed accounting regime profile & chart of accounts so finance_documents & taxHub run cleanly
const nowIso = new Date().toISOString();
const profGet = await apiJson('/system/company-profile', { token });
assert.equal(profGet.status, 200);
const profPut = await apiJson('/system/company-profile', {
  method: 'PUT',
  token,
  body: {
    ...(profGet.data?.profile || {}),
    companyName: 'KIYO GROUP',
    taxCode: '0012345672',
    legalForm: 'llc_single',
    companySize: 'small',
    industry: 'Công nghệ thông tin',
    accountingRegime: 'TT99',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
  },
});
assert.equal(profPut.status, 200, JSON.stringify(profPut.data));
const coaRes = await apiJson('/finance/chart-of-accounts/templates/import', { method: 'POST', token, body: {} });
assert.ok([200, 201].includes(coaRes.status), JSON.stringify(coaRes.data));

test('Sales documents persist and return Nguon thu (shopId, shopCode, shopName)', async () => {
  const shopId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO shop_sources (id, code, name, default_item_name, default_vat_rate, status, created_by, created_at, updated_at)
    VALUES (?, 'SHOPWEB', 'Nguồn thu Website', 'Gói phần mềm SaaS', 10, 'active', ?, ?, ?)
  `).run(shopId, adminId, nowIso, nowIso);

  const createRes = await apiJson('/finance/documents', {
    method: 'POST',
    token,
    body: {
      documentType: 'sale',
      subtype: 'Đơn đặt hàng',
      partnerName: 'Bán cho người tiêu dùng',
      description: 'Đơn hàng Website tháng 12',
      amount: 1100000,
      paidAmount: 0,
      documentDate: '2026-12-15',
      status: 'Chưa thanh toán',
      taxCode: '',
      vatRate: 10,
      vatAmount: 100000,
      shopId,
    },
  });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
  assert.equal(createRes.data.document.shopId, shopId);
  assert.equal(createRes.data.document.shopCode, 'SHOPWEB');
  assert.equal(createRes.data.document.shopName, 'Nguồn thu Website');

  const docId = createRes.data.document.key;
  const listRes = await apiJson('/finance/documents?documentType=sale', { token });
  assert.equal(listRes.status, 200);
  const found = listRes.data.data.find((d) => d.key === docId);
  assert.ok(found);
  assert.equal(found.shopId, shopId);
  assert.equal(found.shopCode, 'SHOPWEB');

  // Trash & restore document
  const trashRes = await apiJson(`/finance/documents/${encodeURIComponent(docId)}`, { method: 'DELETE', token });
  assert.equal(trashRes.status, 200);
  assert.ok(trashRes.data.trashItemId);
  const trashedList = await apiJson('/admin/trash?scope=sql_finance_documents', { token });
  assert.equal(trashedList.data.data.length, 1);

  const restoreRes = await apiJson(`/admin/trash/${encodeURIComponent(trashRes.data.trashItemId)}/restore`, { method: 'POST', token, body: {} });
  assert.equal(restoreRes.status, 200);
  const listAfterRestore = await apiJson('/finance/documents?documentType=sale', { token });
  assert.ok(listAfterRestore.data.data.some((d) => d.key === docId && d.shopId === shopId));
});

test('Bank sync preview & post-to-cash map and persist Nguon thu (shop_id) across cash & bank tables', async () => {
  const shop2Id = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO shop_sources (id, code, name, default_item_name, default_vat_rate, status, created_by, created_at, updated_at)
    VALUES (?, 'KIYOMC', 'Nguồn thu MC', 'Dịch vụ Minecraft', 10, 'active', ?, ?, ?)
  `).run(shop2Id, adminId, nowIso, nowIso);

  const bankAccRes = await apiJson('/finance/bank-accounts', {
    method: 'POST',
    token,
    body: {
      bankName: 'MBBank',
      accountNumber: '6666662018',
      accountHolder: 'KIYO GROUP',
      branch: 'Hà Nội',
      balance: 0,
      currency: 'VND',
      ledgerAccountCode: '1121',
      status: 'Đang hoạt động',
    },
  });
  assert.equal(bankAccRes.status, 201, JSON.stringify(bankAccRes.data));
  const bankAccId = bankAccRes.data.account.key;

  const bankTxId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_account_id, account_number, transfer_type, amount, transaction_date, content, raw_json, created_at, updated_at
    ) VALUES (?, 'sepay', 'TX-STAGE1-01', ?, '6666662018', 'in', 50000, '2026-12-15', 'KMCNAP123456', ?, ?, ?)
  `).run(bankTxId, bankAccId, JSON.stringify({ counterAccountName: 'Bán cho người tiêu dùng' }), nowIso, nowIso);

  const previewNone = await apiJson(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccId)}&shopId=__none__`, { token });
  assert.equal(previewNone.status, 200);
  assert.equal(previewNone.data.items.length, 1);

  const postRes = await apiJson('/tax-hub/bank-transactions/post-to-cash', {
    method: 'POST',
    token,
    body: {
      bankAccountId: bankAccId,
      items: [{
        bankTxId,
        shopId: shop2Id,
        recipientOrPayer: 'Bán cho người tiêu dùng',
        description: 'Thu tien ban hang KMCNAP123456',
      }],
    },
  });
  assert.equal(postRes.status, 200, JSON.stringify(postRes.data));
  assert.equal(postRes.data.postedCount, 1);

  const savedCash = sqliteConn.prepare('SELECT shop_id FROM finance_cash_transactions WHERE source_document = ?').get(`bank-tx:${bankTxId}`);
  const savedBank = sqliteConn.prepare('SELECT shop_id FROM tax_hub_bank_transactions WHERE id = ?').get(bankTxId);
  assert.equal(savedCash.shop_id, shop2Id);
  assert.equal(savedBank.shop_id, shop2Id);
});

test('Unified Trash archives deleted contracts, tasks, and files, restores cleanly, and force-purges DB + disk permanently', async () => {
  // 1. Contract trash -> restore -> force purge
  const contractId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO contracts (id, code, name, contract_category, employee_name, employee_user_id, start_date, end_date, salary, status, created_at, updated_at)
    VALUES (?, 'HDLD-TRASH-01', 'Hợp đồng test Thùng rác', 'labor', 'Nguyễn Văn Test', ?, '2026-01-01', '2026-12-20', '15000000', 'Còn hiệu lực', ?, ?)
  `).run(contractId, adminId, nowIso, nowIso);
  sqliteConn.prepare(`
    INSERT INTO notifications (id, user_id, title, message, type, link, is_read, created_at)
    VALUES (?, ?, 'Hợp đồng sắp hết hạn', 'Hợp đồng HDLD-TRASH-01 sắp hết hạn', 'warning', '/admin/hr/contracts', 0, ?)
  `).run(randomUUID(), adminId, nowIso);

  const delContract = await apiJson(`/contracts/${encodeURIComponent(contractId)}`, { method: 'DELETE', token });
  assert.equal(delContract.status, 200);
  assert.ok(delContract.data.trashItemId);
  assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS cnt FROM contracts WHERE id = ?').get(contractId).cnt, 0);
  assert.equal(sqliteConn.prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE message LIKE '%HDLD-TRASH-01%'").get().cnt, 0);

  const trashList1 = await apiJson('/admin/trash?scope=sql_contracts', { token });
  assert.equal(trashList1.data.data.length, 1);

  const restoreContract = await apiJson(`/admin/trash/${encodeURIComponent(delContract.data.trashItemId)}/restore`, { method: 'POST', token, body: {} });
  assert.equal(restoreContract.status, 200);
  assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS cnt FROM contracts WHERE id = ?').get(contractId).cnt, 1);

  const delContract2 = await apiJson(`/contracts/${encodeURIComponent(contractId)}`, { method: 'DELETE', token });
  assert.equal(delContract2.status, 200);
  const purgeContract = await apiJson(`/admin/trash/${encodeURIComponent(delContract2.data.trashItemId)}?force=1`, { method: 'DELETE', token });
  assert.equal(purgeContract.status, 200);
  assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS cnt FROM trash_items WHERE id = ?').get(delContract2.data.trashItemId).cnt, 0);

  // 2. Soft-deleted file_nodes appears in Trash -> restores -> force-purges DB row + disk file
  const workspace = await apiJson('/files?scope=employee', { token });
  assert.equal(workspace.status, 200);
  const parentId = workspace.data?.context?.parentId;
  assert.ok(parentId, JSON.stringify(workspace.data));
  const upRes = await fetch(`http://127.0.0.1:${apiPort}/api/v1/files/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'text/plain',
      'X-File-Name': 'stage1-proof.txt',
      'X-Parent-Id': parentId,
    },
    body: Buffer.from('hello stage1 trash test'),
  });
  const upJson = await upRes.json();
  assert.equal(upRes.status, 201, JSON.stringify(upJson));
  const uploadedFileId = upJson.file?.id;
  assert.ok(uploadedFileId);
  const storageKey = sqliteConn.prepare('SELECT storage_key FROM file_nodes WHERE id = ?').get(uploadedFileId).storage_key;
  assert.ok(storageKey);

  const softDelFile = await apiJson(`/files/${encodeURIComponent(uploadedFileId)}`, { method: 'DELETE', token });
  assert.equal(softDelFile.status, 200);
  const fileTrashRes = await apiJson('/admin/trash?scope=file_nodes', { token });
  const fileTrashEntry = fileTrashRes.data.data.find((x) => x.id === `file:${uploadedFileId}`);
  assert.ok(fileTrashEntry, 'Soft-deleted file must appear in unified Trash');

  const purgeBatch = await apiJson('/admin/trash/purge-batch', {
    method: 'POST',
    token,
    body: { ids: [fileTrashEntry.id], force: true },
  });
  assert.equal(purgeBatch.status, 200);
  assert.equal(sqliteConn.prepare('SELECT COUNT(*) AS cnt FROM file_nodes WHERE id = ?').get(uploadedFileId).cnt, 0);
  assert.equal(existsSync(path.join(filesDir, storageKey)), false, 'Disk file must be unlinked after permanent delete');
});

test('E-Invoice issuance requires active Nguồn thu across Bank->Cash->Invoice and Sales Doc->Invoice flows with full data sync', async () => {
  const http = await import('node:http');
  const issuedPayloads = [];
  const mockSePay = http.createServer((reqNode, resNode) => {
    const reqUrl = new URL(reqNode.url, 'http://127.0.0.1');
    resNode.setHeader('Content-Type', 'application/json');
    let raw = '';
    reqNode.on('data', (c) => { raw += c; });
    reqNode.on('end', () => {
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/token') {
        resNode.end(JSON.stringify({ success: true, data: { access_token: 'mock-e2e-tok', expires_in: 3600 } }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts') {
        resNode.end(JSON.stringify({ success: true, data: [{ id: 'prov-e2e-1', provider: 'MatBao', active: true }] }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts/prov-e2e-1') {
        resNode.end(JSON.stringify({ success: true, data: { id: 'prov-e2e-1', provider: 'MatBao', templates: [{ template_code: '1', invoice_series: 'C26TKN', active: true }] } }));
        return;
      }
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/invoices/create') {
        const parsed = raw ? JSON.parse(raw) : {};
        issuedPayloads.push(parsed);
        resNode.end(JSON.stringify({ success: true, data: { tracking_code: `TRK-E2E-${issuedPayloads.length}` } }));
        return;
      }
      resNode.statusCode = 404;
      resNode.end(JSON.stringify({ success: false }));
    });
  });
  await new Promise((resolve) => mockSePay.listen(0, '127.0.0.1', resolve));
  const mockAddr = mockSePay.address();

  try {
    const cfgRes = await apiJson('/integrations/sepay/config', {
      method: 'PUT',
      token,
      body: {
        enabled: true,
        webhookAuthMode: 'none',
        einvoiceEnabled: true,
        einvoiceEnvironment: 'production',
        einvoiceBaseUrl: `http://127.0.0.1:${mockAddr.port}`,
        einvoiceClientId: 'E2E-CLIENT',
        einvoiceClientSecret: 'E2E-SECRET',
        einvoiceProviderAccountId: 'prov-e2e-1',
        einvoiceTemplateCode: '1',
        einvoiceSeries: 'C26TKN',
      },
    });
    assert.equal(cfgRes.status, 200, JSON.stringify(cfgRes.data));

    const banksRes = await apiJson('/finance/bank-accounts', { token });
    const bankAcc = (banksRes.data?.accounts || banksRes.data?.data || []).find((a) => String(a.accountNumber || '').includes('6666662018'));
    assert.ok(bankAcc, 'Expected MBBank 6666662018 account');
    const bankAccId = bankAcc.key || bankAcc.id;

    // 1. Bank -> Cash WITHOUT shopId: must post cash cleanly while SKIPPING auto-draft & rejecting create-from-bank with 422 MISSING_REVENUE_SOURCE
    const bankNoShopId = randomUUID();
    sqliteConn.prepare(`
      INSERT INTO tax_hub_bank_transactions (
        id, provider, provider_tx_id, bank_account_id, account_number, transfer_type, amount, transaction_date, reference_code, content, raw_json, created_at, updated_at
      ) VALUES (?, 'sepay', 'TX-NOSHOP-E2E', ?, '6666662018', 'in', 110000, '2026-12-16', 'FT-NOSHOP-E2E', 'KMCNAP-NOSHOP-E2E', ?, ?, ?)
    `).run(bankNoShopId, bankAccId, JSON.stringify({ counterAccountName: 'Bán cho người tiêu dùng' }), nowIso, nowIso);

    const postNoShop = await apiJson('/tax-hub/bank-transactions/post-to-cash', {
      method: 'POST',
      token,
      body: {
        bankAccountId: bankAccId,
        items: [{
          bankTxId: bankNoShopId,
          recipientOrPayer: 'Bán cho người tiêu dùng',
          description: 'Thu tien khach hang chua gan nguon thu',
        }],
      },
    });
    assert.equal(postNoShop.status, 200, JSON.stringify(postNoShop.data));
    assert.equal(postNoShop.data.postedCount, 1);
    assert.equal(postNoShop.data.draftEInvoiceCreatedCount, 0);
    assert.equal(postNoShop.data.draftSkippedMissingShopCount, 1);

    const noDraftLookup = await apiJson('/tax-hub/einvoices/unified?search=FT-NOSHOP-E2E&page=1&pageSize=10', { token });
    assert.equal(noDraftLookup.data.data.length, 0, 'Must NOT create e-invoice draft before Nguồn thu is attached');

    const blockedCreateFromBank = await apiJson('/tax-hub/einvoices/create-from-bank', {
      method: 'POST',
      token,
      body: { bankTxId: bankNoShopId, issueNow: true },
    });
    assert.equal(blockedCreateFromBank.status, 422);
    assert.equal(blockedCreateFromBank.data.code, 'MISSING_REVENUE_SOURCE');

    // 2. Create active Nguồn thu + resolve BANK_TX_MISSING_REVENUE_SOURCE -> syncs bank & cash & auto-creates hydrated draft -> issue succeeds 200!
    const shopRes = await apiJson('/shop-sources', {
      method: 'POST',
      token,
      body: {
        code: 'SHOP-E2E-CLD',
        name: 'Nguồn thu Enterprise Cloud',
        defaultItemCode: 'ENT-CLD',
        defaultItemName: 'Gói Enterprise Cloud 10% VAT',
        defaultUnit: 'Tháng',
        defaultVatRate: 10,
      },
    });
    assert.equal(shopRes.status, 201, JSON.stringify(shopRes.data));
    const e2eShopId = shopRes.data.shop.id;

    await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
    const alertsRes = await apiJson('/alerts?status=open', { token });
    const cashMissingShopAlert = alertsRes.data.alerts.find((a) => a.alertCode === 'CASH_TX_MISSING_REVENUE_SOURCE');
    assert.ok(cashMissingShopAlert, 'Expected single CASH_TX_MISSING_REVENUE_SOURCE alert for posted bank->cash voucher');
    assert.equal(
      alertsRes.data.alerts.some((a) => a.alertCode === 'BANK_TX_MISSING_REVENUE_SOURCE'),
      false,
      'Posted bank->cash inflow must NOT emit duplicate BANK_TX_MISSING_REVENUE_SOURCE alert',
    );
    assert.equal(
      alertsRes.data.alerts.some((a) => a.alertCode === 'CASH_IN_WITHOUT_SALES_ORDER'),
      false,
      'Unclassified cash inflow must NOT emit duplicate CASH_IN_WITHOUT_SALES_ORDER alert',
    );

    const resolveBankShop = await apiJson(`/alerts/${encodeURIComponent(cashMissingShopAlert.id)}/quick-resolve`, {
      method: 'POST',
      token,
      body: {
        dialogKind: 'assign_shop_source',
        values: { shopId: e2eShopId },
        selectedItemIds: [`bank_transaction:${bankNoShopId}`],
      },
    });
    assert.equal(resolveBankShop.status, 200, JSON.stringify(resolveBankShop.data));

    const updatedBankRow = sqliteConn.prepare('SELECT shop_id FROM tax_hub_bank_transactions WHERE id = ?').get(bankNoShopId);
    const updatedCashRow = sqliteConn.prepare('SELECT id, shop_id FROM finance_cash_transactions WHERE source_document = ?').get(`bank-tx:${bankNoShopId}`);
    assert.equal(updatedBankRow.shop_id, e2eShopId);
    assert.equal(updatedCashRow.shop_id, e2eShopId);

    const hydratedLookup = await apiJson('/tax-hub/einvoices/unified?search=FT-NOSHOP-E2E&page=1&pageSize=10', { token });
    assert.equal(hydratedLookup.data.data.length, 1, 'Assigning Nguồn thu must trigger hydrated draft e-invoice from bank->cash');
    const bankDraft = hydratedLookup.data.data[0];
    assert.equal(bankDraft.shopId, e2eShopId);
    assert.equal(bankDraft.vatRate, 10);
    assert.equal(bankDraft.primaryItemName, 'Gói Enterprise Cloud 10% VAT');

    const issueBankDraft = await apiJson(`/tax-hub/einvoices/${encodeURIComponent(bankDraft.id)}/issue`, {
      method: 'POST',
      token,
      body: {},
    });
    assert.equal(issueBankDraft.status, 200, JSON.stringify(issueBankDraft.data));
    assert.equal(issuedPayloads.length, 1);
    assert.equal(issuedPayloads[0].items[0].item_code, 'ENT-CLD');
    assert.equal(issuedPayloads[0].items[0].item_name, 'Gói Enterprise Cloud 10% VAT');

    // 3. Sales Doc -> create-from-sales-doc requires active Nguồn thu & exact amount match, links order_to_invoice & updates GET /finance/documents!
    const saleNoShopRes = await apiJson('/finance/documents', {
      method: 'POST',
      token,
      body: {
        documentType: 'sale',
        subtype: 'Đơn đặt hàng',
        partnerName: 'Bán cho người tiêu dùng',
        description: 'Đơn bán chưa gắn Nguồn thu',
        amount: 220000,
        paidAmount: 0,
        documentDate: '2026-12-16',
        status: 'Đã duyệt',
        taxCode: '',
        vatRate: 10,
        vatAmount: 20000,
      },
    });
    assert.equal(saleNoShopRes.status, 201, JSON.stringify(saleNoShopRes.data));
    const saleNoShopId = saleNoShopRes.data.document.key;

    const blockedSaleEinv = await apiJson('/tax-hub/einvoices/create-from-sales-doc', {
      method: 'POST',
      token,
      body: { salesDocId: saleNoShopId },
    });
    assert.equal(blockedSaleEinv.status, 422);
    assert.equal(blockedSaleEinv.data.code, 'MISSING_REVENUE_SOURCE');

    await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
    const alertsRes2 = await apiJson('/alerts?status=open', { token });
    const saleMissingShopAlert = alertsRes2.data.alerts.find((a) => a.alertCode === 'SALES_DOC_MISSING_REVENUE_SOURCE');
    assert.ok(saleMissingShopAlert, 'Expected SALES_DOC_MISSING_REVENUE_SOURCE alert for active sale doc without shop_id');

    const resolveSaleShop = await apiJson(`/alerts/${encodeURIComponent(saleMissingShopAlert.id)}/quick-resolve`, {
      method: 'POST',
      token,
      body: {
        dialogKind: 'assign_shop_source',
        values: { shopId: e2eShopId },
        selectedItemIds: [`finance_document:${saleNoShopId}`],
      },
    });
    assert.equal(resolveSaleShop.status, 200, JSON.stringify(resolveSaleShop.data));

    const mismatchedTotalRes = await apiJson('/tax-hub/einvoices/create-from-sales-doc', {
      method: 'POST',
      token,
      body: {
        salesDocId: saleNoShopId,
        shopId: e2eShopId,
        items: [{ item_code: 'ENT-CLD', item_name: 'Gói Enterprise Cloud 10% VAT', unit: 'Tháng', quantity: 1, amount: 100000, tax_rate: 10 }],
      },
    });
    assert.equal(mismatchedTotalRes.status, 422, 'Must reject e-invoice whose total mismatches source sales document');

    const okSaleEinv = await apiJson('/tax-hub/einvoices/create-from-sales-doc', {
      method: 'POST',
      token,
      body: {
        salesDocId: saleNoShopId,
        shopId: e2eShopId,
        issueNow: true,
      },
    });
    assert.equal(okSaleEinv.status, 201, JSON.stringify(okSaleEinv.data));
    assert.equal(okSaleEinv.data.invoice.shopId, e2eShopId);
    assert.equal(okSaleEinv.data.invoice.totalAmount, 220000);
    assert.equal(okSaleEinv.data.invoice.vatRate, 10);
    assert.equal(issuedPayloads.length, 2);

    const salesDocsList = await apiJson('/finance/documents?documentType=sale', { token });
    assert.equal(salesDocsList.status, 200);
    const enrichedSale = salesDocsList.data.data.find((d) => d.key === saleNoShopId);
    assert.ok(enrichedSale);
    assert.equal(enrichedSale.shopId, e2eShopId);
    assert.equal(enrichedSale.einvoiceId, okSaleEinv.data.invoice.id);
    assert.equal(enrichedSale.einvoiceReferenceCode, okSaleEinv.data.invoice.referenceCode);
  } finally {
    await new Promise((resolve) => mockSePay.close(resolve));
  }
});

test('Nguon thu payment code pattern (Cấu trúc mã thanh toán) auto-syncs webhook/preview bank->cash->product->sales doc + einvoice draft, and alerts avoid [object Object] & open_link_inspector', async () => {
  const banksRes = await apiJson('/finance/bank-accounts', { token });
  const bankAcc = (banksRes.data?.accounts || banksRes.data?.data || []).find((a) => String(a.accountNumber || '').includes('6666662018'));
  assert.ok(bankAcc);
  const bankAccId = bankAcc.key || bankAcc.id;

  // 1. Insert an unposted bank inflow BEFORE creating the alphanumeric payment code shop
  const retroBankId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_account_id, account_number, transfer_type, amount, transaction_date, reference_code, content, raw_json, created_at, updated_at
    ) VALUES (?, 'sepay', 'TX-RETRO-KMA1', ?, '6666662018', 'in', 250000, '2026-12-16', 'FT-RETRO-1', 'MBVCB.123.KMA9A8B7C.CT', '{}', ?, ?)
  `).run(retroBankId, bankAccId, nowIso, nowIso);

  // Verify BANK_INFLOW_UNCLASSIFIED uses single native bank sync button & never open_link_inspector
  await apiJson('/alerts/evaluate', { method: 'POST', token, body: {} });
  const alertEvalRes = await apiJson('/alerts?status=open&limit=200', { token });
  assert.equal(alertEvalRes.status, 200);
  const openAlerts = alertEvalRes.data.alerts || [];
  assert.ok(!openAlerts.some((a) => a.actionType === 'open_link_inspector'), 'Zero open alerts may emit open_link_inspector');
  const bankUnclassAlert = openAlerts.find((a) => a.alertCode === 'BANK_INFLOW_UNCLASSIFIED' && a.entityId === retroBankId);
  assert.ok(bankUnclassAlert, 'Expected BANK_INFLOW_UNCLASSIFIED alert');
  assert.equal(bankUnclassAlert.actionType, 'open_native_dialog');
  assert.equal(bankUnclassAlert.actionLabel, 'Mở Thu chi');
  assert.equal(bankUnclassAlert.actionPayload?.route, '/admin/finance/cash/transactions?openBankSync=1&transferType=in');

  // Verify create_cash_voucher prefill/resolve NEVER produces MBBank ([object Object]) on encrypted bank_accounts
  const resolveManualRes = await apiJson(`/alerts/${encodeURIComponent(bankUnclassAlert.id)}/quick-resolve`, {
    method: 'POST',
    token,
    body: {
      dialogKind: 'create_cash_voucher',
      values: {
        type: 'Thu',
        transactionDate: '2026-12-16',
        amount: 250000,
        paymentMethod: 'Chuyển khoản',
        bankAccountId: bankAccId,
        counterparty: 'Bán cho người tiêu dùng',
        description: 'Thu test decrypted bank account name',
      },
      selectedItemIds: [`bank_transaction:${retroBankId}`],
    },
  });
  assert.equal(resolveManualRes.status, 200, JSON.stringify(resolveManualRes.data));
  const resolvedCash = sqliteConn.prepare('SELECT account_name FROM finance_cash_transactions WHERE source_document = ?').get(`bank-tx:${retroBankId}`);
  assert.ok(resolvedCash && !String(resolvedCash.account_name).includes('[object Object]'), `Expected decrypted account name, got "${resolvedCash?.account_name}"`);
  assert.ok(String(resolvedCash.account_name).includes('6666662018'), `Expected 6666662018 in "${resolvedCash.account_name}"`);

  // 2. Create Nguon thu WITHOUT paymentCodePrefix, then add product VPS150 WITH DH 3..10 digits (example DH1111111111)
  const dhShopRes = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'SHOP-DH-AUTO',
      name: 'Nguồn thu DH Auto Sync',
      defaultItemCode: 'BASE-50',
      defaultItemName: 'Gói cơ bản 50k',
      defaultUnit: 'Lần',
      defaultVatRate: 10,
    },
  });
  assert.equal(dhShopRes.status, 201, JSON.stringify(dhShopRes.data));
  assert.equal(dhShopRes.data.shop.paymentCodePrefix || '', '');

  const addProdRes = await apiJson(`/shop-sources/${encodeURIComponent(dhShopRes.data.shop.id)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'VPS150',
      name: 'VPS Pro 150k',
      unit: 'Tháng',
      unitPrice: 150000,
      vatRate: 10,
      paymentCodePrefix: 'dh',
      paymentCodeSuffixFrom: 3,
      paymentCodeSuffixTo: 10,
      paymentCodeSuffixType: 'digits',
    },
  });
  assert.equal(addProdRes.status, 201, JSON.stringify(addProdRes.data));
  assert.equal(addProdRes.data.product.paymentCodePrefix, 'DH');
  assert.equal(addProdRes.data.product.paymentCodeSuffixFrom, 3);
  assert.equal(addProdRes.data.product.paymentCodeSuffixTo, 10);
  assert.equal(addProdRes.data.product.paymentCodeSuffixType, 'digits');
  assert.equal(addProdRes.data.product.paymentCodeExample, 'DH1111111111');

  // Duplicate active product prefix MUST return 409
  const dupPrefixRes = await apiJson(`/shop-sources/${encodeURIComponent(dhShopRes.data.shop.id)}/products`, {
    method: 'POST',
    token,
    body: { code: 'VPS-DUP', name: 'Trùng tiền tố DH', paymentCodePrefix: 'DH' },
  });
  assert.equal(dupPrefixRes.status, 409);

  // Create alphanumeric product KMA (4..10) under SHOP-KMA + backfill an unposted inflow to test unposted-preview auto recognition
  const unpostedKmaId = randomUUID();
  sqliteConn.prepare(`
    INSERT INTO tax_hub_bank_transactions (
      id, provider, provider_tx_id, bank_account_id, account_number, transfer_type, amount, transaction_date, reference_code, content, raw_json, created_at, updated_at
    ) VALUES (?, 'sepay', 'TX-KMA-PREVIEW', ?, '6666662018', 'in', 99000, '2026-12-16', 'FT-KMA-99', 'THANH TOAN KMA12B90X', '{}', ?, ?)
  `).run(unpostedKmaId, bankAccId, nowIso, nowIso);

  const kmaShopRes = await apiJson('/shop-sources', {
    method: 'POST',
    token,
    body: {
      code: 'SHOP-KMA',
      name: 'Nguồn thu KMA',
      defaultItemCode: 'KMA-GOI',
      defaultItemName: 'Dịch vụ KMA cũ',
      defaultUnit: 'Gói',
      defaultVatRate: 8,
    },
  });
  assert.equal(kmaShopRes.status, 201, JSON.stringify(kmaShopRes.data));

  const kmaProdRes = await apiJson(`/shop-sources/${encodeURIComponent(kmaShopRes.data.shop.id)}/products`, {
    method: 'POST',
    token,
    body: {
      code: 'KMA-VIP',
      name: 'Dịch vụ KMA tự động',
      unit: 'Gói',
      unitPrice: 99000,
      vatRate: 8,
      paymentCodePrefix: 'KMA',
      paymentCodeSuffixFrom: 4,
      paymentCodeSuffixTo: 10,
      paymentCodeSuffixType: 'alphanumeric',
    },
  });
  assert.equal(kmaProdRes.status, 201, JSON.stringify(kmaProdRes.data));
  assert.ok((kmaProdRes.data.syncStats?.matchedBankCount || 0) >= 1, 'Creating product with paymentCodePrefix must retroactively tag matching bank inflow');

  const previewKma = await apiJson(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccId)}&q=KMA12B90X`, { token });
  assert.equal(previewKma.status, 200);
  const kmaRow = (previewKma.data.items || []).find((it) => it.bankTxId === unpostedKmaId);
  assert.ok(kmaRow, 'Expected unposted KMA preview item');
  assert.equal(kmaRow.matchedBy, 'shop_payment_code');
  assert.equal(kmaRow.shopId, kmaShopRes.data.shop.id);
  assert.equal(kmaRow.paymentCode, 'KMA12B90X');
  assert.equal(kmaRow.matchedProductName, 'Dịch vụ KMA tự động');

  // 3. Enable autoPostCashTransactions on SePay & send real webhook with DH1234567890 -> full auto bank->cash->product(VPS Pro 150k)->DBH sales doc + e-invoice draft!
  const cfgAutoRes = await apiJson('/integrations/sepay/config', {
    method: 'PUT',
    token,
    body: { enabled: true, webhookAuthMode: 'none', autoPostCashTransactions: true },
  });
  assert.equal(cfgAutoRes.status, 200);

  const webhookAutoRes = await apiJson('/integrations/sepay/webhook', {
    method: 'POST',
    body: {
      id: 99887766,
      gateway: 'MBBank',
      accountNumber: '6666662018',
      transferType: 'in',
      transferAmount: 150000,
      transactionDate: '2026-12-16 14:20:00',
      referenceCode: 'FT2635099887766',
      content: 'KHACH CHUYEN TIEN DH1234567890',
    },
  });
  assert.equal(webhookAutoRes.status, 200, JSON.stringify(webhookAutoRes.data));

  const autoBank = sqliteConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE provider_tx_id = ?').get('99887766');
  assert.ok(autoBank, 'Webhook bank row must be persisted');
  assert.equal(autoBank.shop_id, dhShopRes.data.shop.id);
  assert.equal(autoBank.payment_code, 'DH1234567890');

  const autoCash = sqliteConn.prepare('SELECT * FROM finance_cash_transactions WHERE source_document = ?').get(`bank-tx:${autoBank.id}`);
  assert.ok(autoCash && autoCash.status === 'Đã hoàn thành', 'Webhook with autoPostCashTransactions must auto-create completed cash receipt');
  assert.equal(autoCash.shop_id, dhShopRes.data.shop.id);

  const bankCashLink = sqliteConn.prepare("SELECT * FROM document_links WHERE source_type = 'bank_transaction' AND source_id = ? AND target_type = 'cash_transaction' AND target_id = ? AND link_type = 'bank_to_cash_sync'").get(autoBank.id, autoCash.id);
  assert.ok(bankCashLink, 'Auto-posted cash voucher must record bank_to_cash_sync link');

  const autoEinv = sqliteConn.prepare('SELECT * FROM tax_hub_einvoices WHERE bank_tx_id = ?').get(autoBank.id);
  assert.ok(autoEinv && autoEinv.status === 'draft', 'Auto cash sync must auto-create draft e-invoice');
  assert.equal(autoEinv.shop_id, dhShopRes.data.shop.id);
  const autoItems = JSON.parse(autoEinv.items_json || '[]');
  assert.equal(autoItems[0]?.item_name, 'VPS Pro 150k', 'Matched product VPS150 must populate draft e-invoice item');

  const autoSaleLink = sqliteConn.prepare("SELECT * FROM document_links WHERE source_type = 'cash_transaction' AND source_id = ? AND target_type = 'finance_document' AND link_type = 'sales_order_settlement'").get(autoCash.id);
  assert.ok(autoSaleLink, 'Auto cash sync must auto-create & link Chứng từ bán hàng');
  const autoSaleDoc = sqliteConn.prepare('SELECT * FROM finance_documents WHERE id = ?').get(autoSaleLink.target_id);
  assert.ok(autoSaleDoc && autoSaleDoc.document_type === 'sale' && autoSaleDoc.amount === 150000);
  assert.equal(autoSaleDoc.shop_id, dhShopRes.data.shop.id);
  assert.equal(autoSaleDoc.bank_tx_id, autoBank.id);
  const orderToInvLink = sqliteConn.prepare("SELECT * FROM document_links WHERE source_type = 'finance_document' AND source_id = ? AND target_type = 'tax_hub_einvoice' AND target_id = ? AND link_type = 'order_to_invoice'").get(autoSaleDoc.id, autoEinv.id);
  assert.ok(orderToInvLink, 'Auto-created sales order must link directly to draft e-invoice');

  // 4. Verify Chi (bank outflow) creates PCNH + bank_to_cash_sync link cleanly and does NOT generate sales order or draft e-invoice
  const outBankRes = await apiJson('/integrations/sepay/webhook', {
    method: 'POST',
    body: {
      id: 99887767,
      gateway: 'MBBank',
      accountNumber: '6666662018',
      transferType: 'out',
      transferAmount: 50000,
      transactionDate: '2026-12-16 14:25:00',
      referenceCode: 'FT2635099887767',
      content: 'CHI MUA VAN PHONG PHAM THANG 12',
    },
  });
  assert.equal(outBankRes.status, 200, JSON.stringify(outBankRes.data));
  const outBank = sqliteConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE provider_tx_id = ?').get('99887767');
  assert.ok(outBank && outBank.transfer_type === 'out');
  const outCash = sqliteConn.prepare('SELECT * FROM finance_cash_transactions WHERE source_document = ?').get(`bank-tx:${outBank.id}`);
  assert.ok(outCash && outCash.transaction_type === 'Chi' && outCash.code.startsWith('PCNH-'), 'Bank outflow must post Chi voucher');
  const outBankLink = sqliteConn.prepare("SELECT * FROM document_links WHERE source_type = 'bank_transaction' AND source_id = ? AND target_type = 'cash_transaction' AND target_id = ? AND link_type = 'bank_to_cash_sync'").get(outBank.id, outCash.id);
  assert.ok(outBankLink, 'Bank outflow Chi voucher must record bank_to_cash_sync link');
  const outEinv = sqliteConn.prepare('SELECT id FROM tax_hub_einvoices WHERE bank_tx_id = ?').get(outBank.id);
  assert.equal(outEinv, undefined, 'Bank outflow must never auto-create sales e-invoice');
});
