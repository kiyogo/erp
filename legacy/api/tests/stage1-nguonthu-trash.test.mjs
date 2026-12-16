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
    const bankMissingShopAlert = alertsRes.data.alerts.find((a) => a.alertCode === 'BANK_TX_MISSING_REVENUE_SOURCE');
    assert.ok(bankMissingShopAlert, 'Expected BANK_TX_MISSING_REVENUE_SOURCE alert');

    const resolveBankShop = await apiJson(`/alerts/${encodeURIComponent(bankMissingShopAlert.id)}/quick-resolve`, {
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
