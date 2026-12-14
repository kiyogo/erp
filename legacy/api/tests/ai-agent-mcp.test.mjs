import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import db, { initDatabaseSchema } from '../db.mjs';
import {
  AI_PROVIDER_CATALOG,
  encryptAiSecret,
  decryptAiSecret,
  maskSecretValue,
  startDomainOAuthFlow,
} from '../aiRouter.mjs';
import {
  ERP_MCP_TOOLS,
  executeMcpTool,
  handleMcpJsonRpc,
  createMcpApiKey,
  authenticateMcpBearerKey,
  revokeMcpApiKey,
  selectMcpToolsForPrompt,
  compactToolForLlm,
  compactValueForLlm,
} from '../erpMcp.mjs';
import {
  isNonRevenueBankCashVoucher,
  resolveBankAccountSelector,
} from '../taxHub.mjs';

test('AI_PROVIDER_CATALOG includes Codex (updated GPT-6 models), Claude, Antigravity, GitHub Copilot, OpenRouter, and OpenAI-compatible providers', () => {
  const ids = new Set(AI_PROVIDER_CATALOG.map((p) => p.id));
  for (const expected of ['codex', 'claude', 'antigravity', 'github', 'openai', 'google-ai', 'openrouter', 'deepseek', 'groq', 'xai', 'custom']) {
    assert.ok(ids.has(expected), `Missing provider: ${expected}`);
  }
  const codex = AI_PROVIDER_CATALOG.find((p) => p.id === 'codex');
  assert.equal(codex.defaultModel, 'gpt-6-sol');
  assert.ok(!codex.models.some((m) => m.id === 'gpt-5.3-codex'), 'Deprecated gpt-5.3-codex must not be in Codex catalog');
  assert.equal(codex.oauth.flowType, 'codex_device_code');
});

test('encryptAiSecret and decryptAiSecret round-trip cleanly and maskSecretValue hides middle characters', () => {
  const raw = 'sk-test-1234567890abcdef';
  const enc = encryptAiSecret(raw);
  assert.notEqual(enc, raw);
  assert.equal(decryptAiSecret(enc), raw);
  assert.equal(maskSecretValue(raw), 'sk-te***cdef');
});

test('startDomainOAuthFlow uses the live server domain callback without localhost', async () => {
  const orSess = await startDomainOAuthFlow('user-1', {
    provider: 'openrouter',
    origin: 'https://gp.kiyovn.fun',
  });
  assert.ok(orSess.state);
  assert.equal(orSess.callbackUrl, 'https://gp.kiyovn.fun/api/v1/ai/oauth/callback');
  assert.match(orSess.authUrl, /https%3A%2F%2Fgp\.kiyovn\.fun%2Fapi%2Fv1%2Fai%2Foauth%2Fcallback/);
  assert.doesNotMatch(orSess.authUrl, /localhost:1455/);
});

test('ERP MCP Server implements JSON-RPC 2.0 initialize, ping, tools/list, resources/list, and universal erp_call_api', async () => {
  const initRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' }, {});
  assert.equal(initRes.result.serverInfo.name, 'kiyovn-erp-mcp');
  assert.equal(initRes.result.protocolVersion, '2024-11-05');

  const pingRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, {});
  assert.deepEqual(pingRes.result, {});

  const listRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, {});
  assert.equal(listRes.result.tools.length, ERP_MCP_TOOLS.length);
  assert.ok(ERP_MCP_TOOLS.length >= 40, `Expected full ERP MCP coverage (>=40 tools), got ${ERP_MCP_TOOLS.length}`);
  const categories = new Set(ERP_MCP_TOOLS.map((t) => t.category));
  for (const cat of ['system', 'universal', 'finance', 'hr', 'business', 'social_insurance', 'attendance', 'crm', 'assets', 'workflows', 'services', 'documents', 'tickets', 'tasks', 'notifications', 'admin']) {
    assert.ok(categories.has(cat), `Missing MCP category: ${cat}`);
  }
  assert.ok(listRes.result.tools.some((t) => t.name === 'erp_get_overview'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'erp_call_api'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'finance_create_cash_voucher'));

  const unknownRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 4, method: 'unknown/method' }, {});
  assert.equal(unknownRes.error.code, -32601);
});

test('Every DB-backed ERP MCP tool executes cleanly without SQL column or schema errors', async () => {
  await initDatabaseSchema();
  const dbToolsToVerify = [
    ['erp_get_overview', {}],
    ['erp_list_collections', {}],
    ['erp_query_collection', { scope: 'finance_general_ledger', limit: 5 }],
    ['finance_list_bank_accounts', {}],
    ['finance_audit_unposted_bank', {}],
    ['finance_list_bank_transactions', { limit: 10 }],
    ['finance_list_cash_transactions', { limit: 10 }],
    ['finance_list_documents', { limit: 10 }],
    ['finance_list_general_ledger', { limit: 10 }],
    ['finance_list_einvoices', { limit: 10 }],
    ['finance_inventory_list', { limit: 10 }],
    ['finance_budgets_and_loans', { limit: 10 }],
    ['hr_list_employees', { limit: 10 }],
    ['hr_list_contracts', { limit: 10 }],
    ['hr_list_proposals', {}],
    ['business_list_org_and_travel', { limit: 10 }],
    ['hr_list_recruitment_training_rewards', { limit: 10 }],
    ['social_insurance_list', { limit: 10 }],
    ['crm_list_contacts', { limit: 10 }],
    ['workflows_list', { limit: 10 }],
    ['meeting_rooms_list', {}],
    ['services_list_sla', {}],
    ['tickets_and_incidents_list', { limit: 10 }],
    ['tasks_list_and_create', { action: 'list' }],
    ['plans_list_okr_roadmap', {}],
    ['digital_signature_list', {}],
  ];

  for (const [name, args] of dbToolsToVerify) {
    const res = await executeMcpTool(name, args, { user: { id: 'test', role: 'ADMIN' } });
    assert.equal(res.ok, true, `MCP tool ${name} failed: ${res.error || 'unknown error'}`);
  }
});

test('MCP hr_list_employees, finance_list_bank_accounts, finance_list_einvoices, and MCP API key auth return accurate reconciled data', async () => {
  await initDatabaseSchema();
  const uid = `test-user-${crypto.randomUUID()}`;
  const bankId = `test-bank-${crypto.randomUUID()}`;
  const bankAccNo = `9999${crypto.randomInt(100000, 999999)}`;
  const walletBankId = `test-wallet-${crypto.randomUUID()}`;
  const walletAccNo = `kiyovn${crypto.randomInt(100, 999)}`;
  const cashId = `test-cash-${crypto.randomUUID()}`;
  const bankTxId1 = `test-btx-${crypto.randomUUID()}`;
  const bankTxId2 = `test-btx-${crypto.randomUUID()}`;
  const einvId = `test-einv-${crypto.randomUUID()}`;
  const ts = new Date().toISOString();

  await db.prepare(`
    INSERT INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at, role_code)
    VALUES (?, ?, ?, ?, 'USER', 'hash', 1, ?, ?, '')
  `).run(uid, `${uid}@example.com`, 'Nguyễn Đức Đại Sơn', 'NV-22147-TEST', ts, ts);
  await db.prepare(`
    INSERT INTO employee_profiles (user_id, phone, department, position, employment_status, join_date, salary_base, avatar_url, details_json, created_at, updated_at)
    VALUES (?, '0987654321', 'Ban Điều hành', 'Phó Tổng Giám Đốc', 'Chính thức', '2026-01-01', 0, '', '{}', ?, ?)
  `).run(uid, ts, ts);
  await db.prepare(`
    INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, branch, opening_balance, status, created_by, created_at, updated_at, provider)
    VALUES (?, 'MBBank', ?, 'KIYO GROUP', '', 100000, 'Đang hoạt động', ?, ?, ?, 'sepay')
  `).run(bankId, bankAccNo, uid, ts, ts);
  await db.prepare(`
    INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, branch, opening_balance, status, created_by, created_at, updated_at, provider)
    VALUES (?, 'TheSieuRe', ?, 'kiyovn', '', 0, 'Đang hoạt động', ?, ?, ?, 'manual')
  `).run(walletBankId, walletAccNo, uid, ts, ts);
  await db.prepare(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, created_by, created_at, updated_at, source_account_id)
    VALUES (?, 'PT-TEST-1', 'Thu', 'bank', 'Thu tiền gửi ngân hàng', 50000, '2026-12-10', 'KH Test', 'MBBank', 'Đã hoàn thành', 'Test thu', ?, ?, ?, ?)
  `).run(cashId, uid, ts, ts, bankId);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'sepay', ?, 'MBBank', ?, '2026-12-10 10:00:00', 'in', 50000, 'Test 1', 'matched', '{}', ?, ?)
  `).run(bankTxId1, bankId, bankTxId1, bankAccNo, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'sepay', ?, 'MBBank', ?, '2026-12-11 10:00:00', 'in', 25000, 'Test 2 unposted', 'unmatched', '{}', ?, ?)
  `).run(bankTxId2, bankId, bankTxId2, bankAccNo, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_einvoices (id, app_code, external_id, reference_code, provider, environment, invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, bank_tx_id, cash_transaction_id, created_at, updated_at)
    VALUES (?, 'kiyomc', ?, ?, 'sepay', 'production', '1C26TYY', '999999', 'CQT-TEST', '2026-12-10', 'VND', 45455, 10, 4545, 50000, '{"name":"Khách lẻ"}', '[]', 'issued', '', '', ?, ?)
  `).run(einvId, einvId, einvId, ts, ts);

  let createdKey = null;
  try {
    // 1. Token-based fuzzy Vietnamese search ("nguyên sơn" matches "Nguyễn Đức Đại Sơn")
    const empByFuzzy = await executeMcpTool('hr_list_employees', { search: 'nguyên sơn' }, {});
    assert.equal(empByFuzzy.ok, true);
    assert.ok(empByFuzzy.result.employees.some((e) => e.employeeCode === 'NV-22147-TEST' && e.position === 'Phó Tổng Giám Đốc'));

    const empByCode = await executeMcpTool('hr_list_employees', { search: 'NV-22147-TEST' }, {});
    assert.equal(empByCode.ok, true);
    assert.equal(empByCode.result.employees[0].fullName, 'Nguyễn Đức Đại Sơn');

    // 2. Bank account real balances (cash ledger vs bank statement vs unposted diff)
    const bankRes = await executeMcpTool('finance_list_bank_accounts', {}, {});
    assert.equal(bankRes.ok, true);
    const acc = bankRes.result.accounts.find((a) => a.id === bankId);
    assert.ok(acc, 'Test bank account must be present');
    assert.equal(acc.cashLedger.balanceVnd, 150000);
    assert.equal(acc.bankStatement.balanceVnd, 175000);
    assert.equal(acc.unpostedDifference.netVnd, 25000);

    // 2b. Non-numeric intermediary wallet account (TheSieuRe) must remain strictly isolated (0 transactions, 0 balance)
    const walletAcc = bankRes.result.accounts.find((a) => a.id === walletBankId);
    assert.ok(walletAcc, 'Test wallet account must be present');
    assert.equal(walletAcc.bankStatement.inCount, 0);
    assert.equal(walletAcc.bankStatement.balanceVnd, 0);
    assert.equal(walletAcc.cashLedger.balanceVnd, 0);

    // 3. E-invoice draft filter still surfaces globalSummary & uninvoiced reconciliation
    const einvRes = await executeMcpTool('finance_list_einvoices', { status: 'draft' }, {});
    assert.equal(einvRes.ok, true);
    assert.ok(einvRes.result.globalSummary.issuedCount >= 1);
    assert.ok(einvRes.result.globalSummary.issuedMissingCashCount >= 1);
    assert.ok(einvRes.result.globalSummary.reconciliation.cashRevenueUninvoicedCount >= 1);

    // 4. Interactive ui_ask_user tool builds structured choice menu cleanly
    const askRes = await executeMcpTool('ui_ask_user', {
      summary: 'Tìm thấy 2 người tên Sơn.',
      question: 'Bạn muốn xem hồ sơ ai?',
      allowMultiple: false,
      options: [
        { label: 'Nguyễn Đức Đại Sơn', description: 'Phó Tổng Giám Đốc' },
        { label: 'Nguyễn Thanh Sơn', description: 'Nhân Viên' },
      ],
    }, {});
    assert.equal(askRes.ok, true);
    assert.equal(askRes.result.__uiAskUser, true);
    assert.equal(askRes.result.options.length, 2);
    assert.equal(askRes.result.options[0].value, 'Nguyễn Đức Đại Sơn');

    // 5. MCP Bearer key authenticates against users.name without SQL error
    createdKey = await createMcpApiKey(uid, 'Unit Test Key');
    const authUser = await authenticateMcpBearerKey(`Bearer ${createdKey.apiKey}`);
    assert.ok(authUser);
    assert.equal(authUser.id, uid);
    assert.equal(authUser.name, 'Nguyễn Đức Đại Sơn');
  } finally {
    if (createdKey?.id) await revokeMcpApiKey(uid, createdKey.id);
    await db.prepare('DELETE FROM tax_hub_einvoices WHERE id = ?').run(einvId);
    await db.prepare('DELETE FROM tax_hub_bank_transactions WHERE id IN (?, ?)').run(bankTxId1, bankTxId2);
    await db.prepare('DELETE FROM finance_cash_transactions WHERE id = ?').run(cashId);
    await db.prepare('DELETE FROM finance_bank_accounts WHERE id IN (?, ?)').run(bankId, walletBankId);
    await db.prepare('DELETE FROM employee_profiles WHERE user_id = ?').run(uid);
    await db.prepare('DELETE FROM users WHERE id = ?').run(uid);
  }
});

test('Non-revenue classification, flexible bank selector, and exact amount/date/bankTxId MCP lookups prevent false drafts and missed vouchers', async () => {
  await initDatabaseSchema();

  // 1. Non-revenue bank cash vouchers must never auto-generate sales draft e-invoices
  assert.equal(
    isNonRevenueBankCashVoucher(
      'Thu xác nhận liên kết tài khoản thanh toán',
      '3388',
      'O5CH7K9OKFLC-SOB NHAP SO TIEN VAO ... DE XAC NHAN KY HOP DONG VOI ZALO PAY',
    ),
    true,
  );
  assert.equal(isNonRevenueBankCashVoucher('Thu lãi tiền gửi ngân hàng', '515', 'Tra lai tien gui'), true);
  assert.equal(isNonRevenueBankCashVoucher('Nhận vốn góp của chủ sở hữu', '41111', 'NGUYEN DUC DAI SON gop von cong ty'), true);
  assert.equal(isNonRevenueBankCashVoucher('Rút tiền từ ví trung gian', '1388', 'Rut tien TheSieuRe'), true);
  assert.equal(isNonRevenueBankCashVoucher('Thu tiền gửi ngân hàng', '131', 'KMCNAP123456'), false);

  // 2. Flexible bank selector resolves UUID, bank name, and account number
  const mockBanks = [
    { id: 'bank-mb', bankName: 'MBBank', accountNumber: '6666662018', digits: '6666662018', normalizedKey: '6666662018', displayName: 'MBBank (6666662018)', accountHolder: 'KIYO GROUP', status: 'Đang hoạt động' },
    { id: 'bank-tsr', bankName: 'TheSieuRe', accountNumber: 'kiyovn', digits: '', normalizedKey: 'kiyovn', displayName: 'TheSieuRe (kiyovn)', accountHolder: 'kiyovn', status: 'Đang hoạt động' },
  ];
  assert.equal(resolveBankAccountSelector(mockBanks, 'bank-mb')?.id, 'bank-mb');
  assert.equal(resolveBankAccountSelector(mockBanks, 'MBBank')?.id, 'bank-mb');
  assert.equal(resolveBankAccountSelector(mockBanks, '6666662018')?.id, 'bank-mb');
  assert.equal(resolveBankAccountSelector(mockBanks, 'TheSieuRe')?.id, 'bank-tsr');
  assert.equal(resolveBankAccountSelector(mockBanks, 'kiyovn')?.id, 'bank-tsr');

  // 3. MCP amount/search/bankTxId/sortBy lookups find old-dated transactions reliably
  const uid = `test-amt-user-${crypto.randomUUID()}`;
  const bankId = `test-amt-bank-${crypto.randomUUID()}`;
  const accNo = `7777${crypto.randomInt(100000, 999999)}`;
  const btx450In = `test-450in-${crypto.randomUUID()}`;
  const btx450Out = `test-450out-${crypto.randomUUID()}`;
  const btx2038 = `test-2038-${crypto.randomUUID()}`;
  const cash2038 = `test-cash-2038-${crypto.randomUUID()}`;
  const ts = new Date().toISOString();

  await db.prepare(`
    INSERT INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at, role_code)
    VALUES (?, ?, 'Tester', ?, 'USER', 'hash', 1, ?, ?, '')
  `).run(uid, `${uid}@example.com`, `NV-${crypto.randomInt(10000, 99999)}`, ts, ts);
  await db.prepare(`
    INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, branch, opening_balance, status, created_by, created_at, updated_at, provider)
    VALUES (?, 'TestBankAmt', ?, 'KIYO', '', 0, 'Đang hoạt động', ?, ?, ?, 'manual')
  `).run(bankId, accNo, uid, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'statement_import', ?, 'TestBankAmt', ?, '2026-09-24 21:00:43', 'in', 450000, 'NGUYEN DUC DAI SON gop von cong ty', 'unmatched', '{"counterAccountName":"NGUYEN DUC DAI SON"}', ?, ?)
  `).run(btx450In, bankId, btx450In, accNo, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'statement_import', ?, 'TestBankAmt', ?, '2026-09-24 21:08:08', 'out', 450000, 'MBCT NAP QUY KHACH HANG ID 698456', 'expense', '{"counterAccountName":"CTY TNHH PHAN MEM INET"}', ?, ?)
  `).run(btx450Out, bankId, btx450Out, accNo, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'statement_import', ?, 'TestBankAmt', ?, '2026-08-20 17:34:53', 'in', 2038, 'NHAP SO TIEN VAO DE XAC NHAN KY HOP DONG VOI ZALO PAY', 'unmatched', '{"counterAccountName":"CONG TY CO PHAN ZION"}', ?, ?)
  `).run(btx2038, bankId, btx2038, accNo, ts, ts);
  await db.prepare(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, journal_lines_json, created_by, created_at, updated_at, source_account_id)
    VALUES (?, 'PTNH-20260820-TEST', 'Thu', 'bank', 'Thu xác nhận liên kết tài khoản thanh toán', 2038, '2026-08-20', 'CONG TY CO PHAN ZION', 'TestBankAmt', 'Đã hoàn thành', 'ZALO PAY', ?, '[{"debitAccount":"112","creditAccount":"3388","amount":2038}]', ?, ?, ?, ?)
  `).run(cash2038, `bank-tx:${btx2038}`, uid, ts, ts, bankId);

  try {
    // Bank tx lookup by bank name + formatted VND and "450k" shorthand finds BOTH 450.000đ in & out
    const btxBySearch = await executeMcpTool('finance_list_bank_transactions', { bankAccountId: 'TestBankAmt', search: '450.000đ' }, {});
    assert.equal(btxBySearch.ok, true);
    assert.equal(btxBySearch.result.totalMatched, 2);
    assert.ok(btxBySearch.result.items.some((it) => it.id === btx450In && it.type === 'Thu' && it.counterparty === 'NGUYEN DUC DAI SON'));
    assert.ok(btxBySearch.result.items.some((it) => it.id === btx450Out && it.type === 'Chi' && it.counterparty === 'CTY TNHH PHAN MEM INET'));

    const btxByShort = await executeMcpTool('finance_list_bank_transactions', { bankAccountId: 'TestBankAmt', search: '450k' }, {});
    assert.equal(btxByShort.ok, true);
    assert.equal(btxByShort.result.totalMatched, 2);

    // 1-shot forensic audit spots non-revenue capital inflow AND iNET expense accurately while skipping already-posted 2038đ
    const auditRes = await executeMcpTool('finance_audit_unposted_bank', { bankAccountId: 'TestBankAmt' }, {});
    assert.equal(auditRes.ok, true);
    assert.equal(auditRes.result.totals.totalUnposted, 2);
    assert.equal(auditRes.result.highlights.nonRevenueInflowsCount, 1);
    assert.equal(auditRes.result.highlights.nonRevenueInflows[0].suggestedCreditAccount, '41111');
    assert.equal(auditRes.result.highlights.expensesCount, 1);
    assert.equal(auditRes.result.highlights.expenses[0].counterparty, 'CTY TNHH PHAN MEM INET');

    // Cash tx lookup by exact amount, formatted search, bankTxId, and created_at sort finds old-dated 2026-08-20 voucher
    const cashByAmt = await executeMcpTool('finance_list_cash_transactions', { amount: 2038, bankAccountId: 'TestBankAmt' }, {});
    assert.equal(cashByAmt.ok, true);
    assert.ok(cashByAmt.result.items.some((it) => it.id === cash2038 && it.creditAccount === '3388'));

    const cashByText = await executeMcpTool('finance_list_cash_transactions', { search: '2.038đ', bankTxId: btx2038 }, {});
    assert.equal(cashByText.ok, true);
    assert.equal(cashByText.result.totalMatched, 1);
    assert.equal(cashByText.result.items[0].code, 'PTNH-20260820-TEST');

    const cashByCreated = await executeMcpTool('finance_list_cash_transactions', { sortBy: 'created_at', limit: 5 }, {});
    assert.equal(cashByCreated.ok, true);
    assert.ok(cashByCreated.result.items.some((it) => it.id === cash2038));
  } finally {
    await db.prepare('DELETE FROM finance_cash_transactions WHERE id = ?').run(cash2038);
    await db.prepare('DELETE FROM tax_hub_bank_transactions WHERE id IN (?, ?, ?)').run(btx450In, btx450Out, btx2038);
    await db.prepare('DELETE FROM finance_bank_accounts WHERE id = ?').run(bankId);
    await db.prepare('DELETE FROM users WHERE id = ?').run(uid);
  }
});

test('Zero-default numeric filters (amount=0/minAmount=0/maxAmount=0), asset candidate discovery, asset creation, global search, and persistent Vico memory work end-to-end', async () => {
  await initDatabaseSchema();
  const uid = `test-vico-smart-${crypto.randomUUID()}`;
  const bankId = `test-vico-bank-${crypto.randomUUID()}`;
  const accNo = `8888${crypto.randomInt(100000, 999999)}`;
  const btxOutId = `test-vico-btx-${crypto.randomUUID()}`;
  const cashOutId = `test-vico-cash-${crypto.randomUUID()}`;
  const einvId = `test-vico-einv-${crypto.randomUUID()}`;
  const ts = new Date().toISOString();
  const createdAssetKeys = [];

  await db.prepare(`
    INSERT INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at, role_code)
    VALUES (?, ?, 'Vico Smart Tester', ?, 'ADMIN', 'hash', 1, ?, ?, '')
  `).run(uid, `${uid}@example.com`, `NV-${crypto.randomInt(10000, 99999)}`, ts, ts);
  await db.prepare(`
    INSERT INTO finance_bank_accounts (id, bank_name, account_number, account_holder, branch, opening_balance, status, created_by, created_at, updated_at, provider)
    VALUES (?, 'TestSmartBank', ?, 'KIYOVN', '', 0, 'Đang hoạt động', ?, ?, ?, 'sepay')
  `).run(bankId, accNo, uid, ts, ts);
  await db.prepare(`
    INSERT INTO tax_hub_bank_transactions (id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type, amount, content, reconcile_status, raw_json, created_at, updated_at)
    VALUES (?, ?, 'sepay', ?, 'TestSmartBank', ?, '2026-12-13 18:08:00', 'out', 2300000, 'THANH TOAN LINH KIEN MAY TINH X99 JGINYUE E5 2696v3 x2 NGUON HYPER 750', 'matched', '{}', ?, ?)
  `).run(btxOutId, bankId, btxOutId, accNo, ts, ts);
  await db.prepare(`
    INSERT INTO finance_cash_transactions (id, code, transaction_type, source, category, amount, transaction_date, counterparty, account_name, status, note, source_document, journal_lines_json, created_by, created_at, updated_at, source_account_id)
    VALUES (?, 'PCNH-SMART-X99', 'Chi', 'bank', 'Chi mua công cụ dụng cụ và linh kiện', 2300000, '2026-12-13', 'Shopee Linh Kiện', 'TestSmartBank', 'Đã hoàn thành', 'THANH TOAN LINH KIEN MAY TINH X99 JGINYUE E5 2696v3 x2 NGUON HYPER 750', ?, '[{"debitAccount":"153","creditAccount":"112","amount":2300000}]', ?, ?, ?, ?)
  `).run(cashOutId, `bank-tx:${btxOutId}`, uid, ts, ts, bankId);
  await db.prepare(`
    INSERT INTO tax_hub_einvoices (id, app_code, external_id, reference_code, provider, environment, invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, bank_tx_id, cash_transaction_id, created_at, updated_at)
    VALUES (?, 'kiyovn', ?, ?, 'sepay', 'production', '1C26TYY', '888123', 'CQT-SMART', '2026-12-13', 'VND', 100000, 10, 10000, 110000, '{"name":"Khách Smart"}', '[]', 'issued', '', '', ?, ?)
  `).run(einvId, einvId, einvId, ts, ts);

  const ctx = { user: { id: uid, name: 'Vico Smart Tester', role: 'ADMIN' }, sessionId: 'sess-smart-1' };

  try {
    // 1. Exact Codex zero-default arguments MUST NOT filter out valid transactions!
    const bankOutZero = await executeMcpTool('finance_list_bank_transactions', {
      bankAccountId: 'TestSmartBank',
      search: '',
      transferType: 'out',
      amount: 0,
      minAmount: 0,
      maxAmount: 0,
      dateFrom: '',
      dateTo: '',
      unpostedOnly: false,
      limit: 200,
    }, ctx);
    assert.equal(bankOutZero.ok, true);
    assert.ok(bankOutZero.result.totalMatched >= 1, 'Bank out with amount=0/maxAmount=0 must still return outflows');
    assert.ok(bankOutZero.result.items.some((x) => x.id === btxOutId && x.amount === 2300000));

    const cashOutZero = await executeMcpTool('finance_list_cash_transactions', {
      type: 'Chi',
      bankAccountId: 'TestSmartBank',
      bankTxId: '',
      search: '',
      amount: 0,
      minAmount: 0,
      maxAmount: 0,
      dateFrom: '',
      dateTo: '',
      sortBy: 'created_at',
      limit: 200,
    }, ctx);
    assert.equal(cashOutZero.ok, true);
    assert.ok(cashOutZero.result.totalMatched >= 1, 'Cash Chi with amount=0/maxAmount=0 must still return vouchers');
    assert.ok(cashOutZero.result.items.some((x) => x.code === 'PCNH-SMART-X99'));

    const einvZero = await executeMcpTool('finance_list_einvoices', {
      search: '888123',
      status: '',
      environment: 'all',
      amount: 0,
      minAmount: 0,
      maxAmount: 0,
      dateFrom: '',
      dateTo: '',
      limit: 50,
    }, ctx);
    assert.equal(einvZero.ok, true);
    assert.ok(einvZero.result.totalMatched >= 1, 'E-invoice with amount=0/maxAmount=0 must still return invoices');

    // 2. Asset candidate discovery automatically spots X99 computer hardware purchase
    const candRes = await executeMcpTool('assets_find_candidates_from_finance', { includeAllOutflows: true }, ctx);
    assert.equal(candRes.ok, true);
    const x99Cand = candRes.result.recommendedAssetCandidates.find((c) => c.voucherCode === 'PCNH-SMART-X99');
    assert.ok(x99Cand, 'Must detect PCNH-SMART-X99 hardware purchase as an asset candidate');
    assert.equal(x99Cand.suggestedAssetClass, 'Công cụ dụng cụ');
    assert.equal(x99Cand.suggestedAssetCategory, 'Máy chủ & Hạ tầng IDC');

    // 3. Dedicated assets_create_item creates law-compliant asset and prevents <30M TSCĐ mistake
    const createAssetRes = await executeMcpTool('assets_create_item', {
      name: 'Linh kiện máy tính X99 JGINYUE E5 2696v3 x2 + Nguồn Hyper 750',
      originalPrice: 2300000,
      purchaseDate: '2026-12-13',
      category: 'Máy chủ & Hạ tầng IDC',
      assetClass: 'Tài sản cố định hữu hình', // Intentionally wrong for <30M; tool auto-corrects to CCDC!
      supplier: 'Shopee Linh Kiện',
      ownershipProof: 'PCNH-SMART-X99',
    }, ctx);
    assert.equal(createAssetRes.ok, true, `assets_create_item failed: ${createAssetRes.error}`);
    assert.equal(createAssetRes.result.createdCount, 1);
    assert.equal(createAssetRes.result.items[0].assetClass, 'Công cụ dụng cụ');
    createdAssetKeys.push(createAssetRes.result.items[0].key);

    // 4. Global search finds X99 across bank, cash, and newly created assets in 1 call
    const globalRes = await executeMcpTool('erp_global_search', { query: 'X99 JGINYUE' }, ctx);
    assert.equal(globalRes.ok, true);
    assert.ok(globalRes.result.counts.bankTransactions >= 1);
    assert.ok(globalRes.result.counts.cashTransactions >= 1);
    assert.ok(globalRes.result.counts.assets >= 1);

    // 5. Persistent long-term Vico memory save, upsert dedupe, list, and delete
    const mem1 = await executeMcpTool('vico_memory_save', {
      category: 'business_rule',
      memoryKey: 'x99_server_rule',
      content: 'Các khoản mua linh kiện X99 là máy chủ của Phòng Công nghệ thông tin.',
    }, ctx);
    assert.equal(mem1.ok, true);
    assert.equal(mem1.result.updated, false);

    const mem1Update = await executeMcpTool('vico_memory_save', {
      category: 'business_rule',
      memoryKey: 'x99_server_rule',
      content: 'Các khoản mua linh kiện X99 gộp thành máy chủ IDC của Phòng Công nghệ thông tin.',
    }, ctx);
    assert.equal(mem1Update.ok, true);
    assert.equal(mem1Update.result.updated, true);

    const memList = await executeMcpTool('vico_memory_list', {}, ctx);
    assert.equal(memList.ok, true);
    assert.equal(memList.result.total, 1);
    assert.match(memList.result.memories[0].content, /máy chủ IDC/);

    const memDel = await executeMcpTool('vico_memory_delete', { id: mem1.result.id }, ctx);
    assert.equal(memDel.ok, true);
    assert.equal(memDel.result.deleted, true);
  } finally {
    for (const k of createdAssetKeys) {
      await db.prepare("DELETE FROM collection_records WHERE scope = 'asset_items' AND record_key = ?").run(k);
    }
    await db.prepare('DELETE FROM ai_agent_memories WHERE owner_id = ?').run(uid);
    await db.prepare('DELETE FROM tax_hub_einvoices WHERE id = ?').run(einvId);
    await db.prepare('DELETE FROM finance_cash_transactions WHERE id = ?').run(cashOutId);
    await db.prepare('DELETE FROM tax_hub_bank_transactions WHERE id = ?').run(btxOutId);
    await db.prepare('DELETE FROM finance_bank_accounts WHERE id = ?').run(bankId);
    await db.prepare('DELETE FROM users WHERE id = ?').run(uid);
  }
});

test('Full-web MCP catalog (>=85 tools), live ui_update_settings/navigate actions, and >=75% LLM token optimization work cleanly', async () => {
  await initDatabaseSchema();

  // 1. Full ERP MCP coverage
  assert.ok(ERP_MCP_TOOLS.length >= 85, `Expected >=85 full-web MCP tools, got ${ERP_MCP_TOOLS.length}`);
  const uniqueNames = new Set(ERP_MCP_TOOLS.map((t) => t.name));
  assert.equal(uniqueNames.size, ERP_MCP_TOOLS.length, 'Every MCP tool must have a unique name');
  for (const requiredTool of [
    'ui_update_settings',
    'ui_navigate_or_open_app',
    'erp_load_tools',
    'assets_find_candidates_from_finance',
    'assets_create_item',
    'finance_tax_reports_and_cit',
    'finance_period_locks_manage',
    'hr_manage_contracts',
    'admin_backup_create',
  ]) {
    assert.ok(uniqueNames.has(requiredTool), `Missing expected full-web MCP tool: ${requiredTool}`);
  }

  // 2. Live UI Settings control tool switches OS -> Classic Web & theme immediately
  const uiRes = await executeMcpTool('ui_update_settings', {
    shellMode: 'classic',
    theme: 'light',
    dialogAutoCloseMode: 'on',
  }, {});
  assert.equal(uiRes.ok, true);
  assert.equal(uiRes.result.__uiAction.type, 'update_settings');
  assert.equal(uiRes.result.__uiAction.osPatch.shellMode, 'classic');
  assert.equal(uiRes.result.__uiAction.appearancePatch.theme, 'light');
  assert.equal(uiRes.result.__uiAction.appearancePatch.dialogAutoCloseMode, 'on');

  const navRes = await executeMcpTool('ui_navigate_or_open_app', { path: '/admin/assets', appId: 'assets' }, {});
  assert.equal(navRes.ok, true);
  assert.equal(navRes.result.__uiAction.type, 'navigate');
  assert.equal(navRes.result.__uiAction.path, '/admin/assets');

  // 3. Dynamic tool router + compact serializer slashes LLM schema bytes by >= 75%
  const fullRawBytes = JSON.stringify(ERP_MCP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))).length;
  const routedUi = selectMcpToolsForPrompt(ERP_MCP_TOOLS, { userText: 'chỉnh setting lại thành giao diện web cho tôi nha' });
  assert.ok(routedUi.tools.some((t) => t.name === 'ui_update_settings'));
  assert.ok(routedUi.tools.length <= 20, `Expected <=20 routed tools for UI setting request, got ${routedUi.tools.length}`);
  const compactRoutedBytes = JSON.stringify(routedUi.tools.map((t) => {
    const c = compactToolForLlm(t);
    return { name: c.name, description: c.description, inputSchema: c.inputSchema };
  })).length;
  const reductionRatio = 1 - (compactRoutedBytes / fullRawBytes);
  assert.ok(reductionRatio >= 0.75, `Expected >=75% tool schema token reduction, got ${(reductionRatio * 100).toFixed(1)}%`);

  // 4. Mid-turn dynamic tool loader (erp_load_tools)
  const loadHrRes = await executeMcpTool('erp_load_tools', { categories: ['hr'] }, {});
  assert.equal(loadHrRes.ok, true);
  assert.equal(loadHrRes.result.__loadTools, true);
  assert.ok(loadHrRes.result.toolNames.includes('hr_list_employees'));
  assert.ok(loadHrRes.result.toolNames.includes('hr_manage_contracts'));

  // 5. Smart result pruner slashes empty/null boilerplate while preserving 0 & false
  const bloatedContract = {
    id: 'c-1',
    code: 'HDLD-01',
    salary: 22000000,
    allowance: 0,
    isSigned: false,
    party_b_phone: '',
    party_b_email: '',
    party_b_bank: '',
    party_b_address: '',
    employee_sign_date: null,
    company_cert_name: null,
    note: '',
    tags: [],
  };
  const pruned = compactValueForLlm(bloatedContract);
  assert.equal(pruned.code, 'HDLD-01');
  assert.equal(pruned.allowance, 0);
  assert.equal(pruned.isSigned, false);
  assert.equal('party_b_phone' in pruned, false);
  assert.equal('employee_sign_date' in pruned, false);
  assert.equal('tags' in pruned, false);
  assert.ok(JSON.stringify(pruned).length < JSON.stringify(bloatedContract).length * 0.55);
});
