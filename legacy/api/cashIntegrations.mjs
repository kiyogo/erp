// API Tich hop Web ngoai cho Tien va Ngan hang, Quy tac tu dong dien dien giai va Canh bao sao ke.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import db from './db.mjs';
import { tryDecryptSecret } from './crypto.mjs';
import {
  DEFAULT_STARTER_CASH_AUTO_RULES,
  ensureCashAutoRulesInitialized,
  getCashDraftDefaultSettings,
  saveCashDraftDefaultSettings,
  resetCashDraftDefaultSettings,
  normalizeVoucherDefaults,
  normalizePlainVi,
  reconcileExternalTransactions,
  computeCashBankReconciliationAlerts,
} from './cashIntegrationsEngine.mjs';
import {
  getDecryptedBankAccounts,
  postBankTransactionToCashLedger,
} from './taxHub.mjs';

function nowIso() {
  return new Date().toISOString();
}

function sha256Hex(value) {
  return createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function readRawBody(request, maxBytes = 5 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Nội dung gửi lên vượt quá giới hạn cho phép.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJsonOrThrow(raw) {
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Dữ liệu JSON không hợp lệ.');
    err.status = 400;
    throw err;
  }
}

function sanitizeCode(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function sanitizePrefixes(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[,;\n|]+/);
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    if (clean.length >= 2 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.slice(0, 20);
}

function validateExternalPullUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, url: '' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Đường dẫn API đọc giao dịch (Pull URL) không hợp lệ.' };
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    return { ok: false, error: 'Đường dẫn API đọc giao dịch chỉ hỗ trợ giao thức http hoặc https.' };
  }
  if (process.env.ALLOW_PRIVATE_INTEGRATION_PULL !== '1') {
    const host = parsed.hostname.toLowerCase();
    const isPrivate = host === 'localhost'
      || host === '127.0.0.1'
      || host === '::1'
      || host === '0.0.0.0'
      || host.endsWith('.local')
      || host.startsWith('10.')
      || host.startsWith('192.168.')
      || host.startsWith('169.254.')
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (isPrivate) {
      return { ok: false, error: 'Không cho phép gọi API tới địa chỉ mạng nội bộ hoặc localhost.' };
    }
  }
  return { ok: true, url: parsed.toString() };
}

function normalizeExternalTxInput(raw, integration) {
  if (!raw || typeof raw !== 'object') return null;
  const externalTxId = String(
    raw.externalTxId ?? raw.external_tx_id ?? raw.id ?? raw.txId ?? raw.tx_id ?? raw.orderCode ?? raw.order_code ?? raw.code ?? '',
  ).trim().slice(0, 140);
  if (!externalTxId) return null;

  const orderCode = String(
    raw.orderCode ?? raw.order_code ?? raw.paymentCode ?? raw.payment_code ?? raw.code ?? externalTxId,
  ).trim().slice(0, 120);

  const rawDir = String(raw.direction ?? raw.transferType ?? raw.transfer_type ?? raw.type ?? 'in').trim().toLowerCase();
  const direction = ['out', 'chi', 'expense', 'debit', 'payout', 'withdraw'].includes(rawDir) ? 'out' : 'in';

  const amount = Math.round(Math.abs(Number(raw.amount ?? raw.totalAmount ?? raw.total_amount ?? raw.total ?? raw.grossAmount ?? raw.gross_amount ?? 0)));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const feeAmount = Math.max(0, Math.round(Number(raw.feeAmount ?? raw.fee_amount ?? raw.fee ?? raw.gatewayFee ?? 0) || 0));
  const rawNet = Number(raw.netAmount ?? raw.net_amount ?? 0);
  const netAmount = Number.isFinite(rawNet) && rawNet > 0 ? Math.round(rawNet) : Math.max(0, amount - feeAmount);

  const rawStatus = String(raw.status ?? 'paid').trim().toLowerCase();
  let status = 'paid';
  if (['pending', 'unpaid', 'processing', 'waiting'].includes(rawStatus)) status = 'pending';
  else if (['cancelled', 'canceled', 'failed', 'void'].includes(rawStatus)) status = 'cancelled';
  else if (['refunded', 'refund'].includes(rawStatus)) status = 'refunded';

  const occurredAt = String(
    raw.occurredAt ?? raw.occurred_at ?? raw.paidAt ?? raw.paid_at ?? raw.createdAt ?? raw.created_at ?? raw.date ?? nowIso(),
  ).trim().slice(0, 40);

  const customerName = String(
    raw.customerName ?? raw.customer_name ?? raw.buyerName ?? raw.buyer_name ?? raw.customer?.name ?? raw.payerName ?? '',
  ).trim().slice(0, 200);
  const customerContact = String(
    raw.customerContact ?? raw.customer_contact ?? raw.customerEmail ?? raw.customer_email ?? raw.customerPhone ?? raw.customer_phone ?? raw.customer?.email ?? raw.customer?.phone ?? '',
  ).trim().slice(0, 200);
  const serviceName = String(
    raw.serviceName ?? raw.service_name ?? raw.productName ?? raw.product_name ?? raw.itemName ?? raw.planName ?? '',
  ).trim().slice(0, 240);
  const description = String(
    raw.description ?? raw.note ?? raw.memo ?? raw.content ?? '',
  ).trim().slice(0, 500);
  const suggestedCategory = String(
    raw.suggestedCategory ?? raw.suggested_category ?? raw.category ?? '',
  ).trim().slice(0, 200);
  const bankAccountNumber = String(
    raw.bankAccountNumber ?? raw.bank_account_number ?? raw.accountNumber ?? raw.account_number ?? '',
  ).trim().slice(0, 64);

  return {
    integrationId: integration.id,
    integrationCode: integration.code,
    externalTxId,
    orderCode,
    direction,
    amount,
    feeAmount,
    netAmount,
    currency: String(raw.currency || 'VND').trim().toUpperCase().slice(0, 8) || 'VND',
    occurredAt,
    customerName,
    customerContact,
    serviceName,
    description,
    suggestedCategory,
    bankAccountNumber,
    status,
    rawJson: JSON.stringify(raw).slice(0, 12000),
  };
}

async function upsertExternalTransactions(integration, rawList) {
  const ts = nowIso();
  let imported = 0;
  let updated = 0;
  let skippedInvalid = 0;
  const processedIds = [];

  for (const raw of rawList.slice(0, 500)) {
    const item = normalizeExternalTxInput(raw, integration);
    if (!item) {
      skippedInvalid += 1;
      continue;
    }

    const existing = await db.prepare(
      'SELECT id, reconcile_status, bank_tx_id, cash_transaction_id FROM finance_cash_external_transactions WHERE integration_id = ? AND external_tx_id = ?',
    ).get(integration.id, item.externalTxId);

    if (existing) {
      await db.prepare(`
        UPDATE finance_cash_external_transactions
        SET order_code = ?, direction = ?, amount = ?, fee_amount = ?, net_amount = ?, currency = ?,
            occurred_at = ?, customer_name = ?, customer_contact = ?, service_name = ?, description = ?,
            suggested_category = ?, bank_account_number = ?, status = ?, raw_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        item.orderCode, item.direction, item.amount, item.feeAmount, item.netAmount, item.currency,
        item.occurredAt, item.customerName, item.customerContact, item.serviceName, item.description,
        item.suggestedCategory, item.bankAccountNumber, item.status, item.rawJson, ts, existing.id,
      );
      updated += 1;
      processedIds.push(existing.id);
    } else {
      const id = randomUUID();
      await db.prepare(`
        INSERT INTO finance_cash_external_transactions (
          id, integration_id, integration_code, external_tx_id, order_code, direction,
          amount, fee_amount, net_amount, currency, occurred_at, customer_name, customer_contact,
          service_name, description, suggested_category, bank_account_number, status,
          reconcile_status, bank_tx_id, cash_transaction_id, raw_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unmatched', NULL, NULL, ?, ?, ?)
      `).run(
        id, item.integrationId, item.integrationCode, item.externalTxId, item.orderCode, item.direction,
        item.amount, item.feeAmount, item.netAmount, item.currency, item.occurredAt, item.customerName, item.customerContact,
        item.serviceName, item.description, item.suggestedCategory, item.bankAccountNumber, item.status,
        item.rawJson, ts, ts,
      );
      imported += 1;
      processedIds.push(id);
    }
  }

  await db.prepare('UPDATE finance_cash_web_integrations SET last_sync_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
    .run(ts, '', ts, integration.id);

  return { imported, updated, skippedInvalid, processedIds };
}

async function authenticateCashWebIntegration(request) {
  const authHeader = String(request.headers.authorization || '').trim();
  const xApiKey = String(request.headers['x-api-key'] || '').trim();
  const rawKey = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : xApiKey;
  if (!rawKey) {
    const err = new Error('Thiếu API Key tích hợp (Authorization: Bearer <API_KEY> hoặc X-API-Key).');
    err.status = 401;
    throw err;
  }
  const hash = sha256Hex(rawKey);
  const row = await db.prepare(
    'SELECT * FROM finance_cash_web_integrations WHERE api_key_hash = ? AND is_active = 1 LIMIT 1',
  ).get(hash);
  if (!row) {
    const err = new Error('API Key tích hợp không hợp lệ hoặc đã bị khóa.');
    err.status = 401;
    throw err;
  }
  return row;
}

function serializeIntegration(row, bankMap = new Map(), statsMap = new Map()) {
  const bank = row.default_bank_account_id ? bankMap.get(row.default_bank_account_id) : null;
  const stats = statsMap.get(row.id) || {
    totalTxCount: 0,
    unmatchedCount: 0,
    matchedBankCount: 0,
    postedCashCount: 0,
    mismatchCount: 0,
  };
  const pullAuthHeader = tryDecryptSecret(row.pull_auth_header_enc || '', 'finance').value || '';
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    websiteUrl: row.website_url || '',
    apiKey: row.api_key_plain || '',
    apiKeyPrefix: row.api_key_prefix || '',
    pullUrl: row.pull_url || '',
    pullAuthHeader,
    hasPullAuthHeader: Boolean(pullAuthHeader),
    paymentCodePrefixes: safeJsonParse(row.payment_code_prefixes_json, []),
    defaultBankAccountId: row.default_bank_account_id || '',
    defaultBankAccountName: bank?.displayName || '',
    defaultIncomeCategory: row.default_income_category || 'Thu tiền gửi ngân hàng',
    defaultExpenseCategory: row.default_expense_category || 'Chi tiền gửi ngân hàng',
    defaultIncomeCreditAccount: row.default_income_credit_account || '131',
    defaultExpenseDebitAccount: row.default_expense_debit_account || '331',
    descriptionTemplate: row.description_template || '{{category}} - {{customerName}} ({{orderCode}})',
    voucherDefaults: normalizeVoucherDefaults(safeJsonParse(row.voucher_defaults_json, {})),
    autoPostToCash: Number(row.auto_post_to_cash) === 1,
    skipEinvoiceDraft: Number(row.skip_einvoice_draft) === 1,
    isActive: Number(row.is_active) === 1,
    lastSyncAt: row.last_sync_at || null,
    lastError: row.last_error || '',
    stats,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeAutoRule(row, bankMap = new Map(), integrationMap = new Map()) {
  const bank = row.bank_account_id ? bankMap.get(row.bank_account_id) : null;
  const integ = row.integration_id ? integrationMap.get(row.integration_id) : null;
  return {
    id: row.id,
    name: row.name,
    transferType: row.transfer_type || 'in',
    bankAccountId: row.bank_account_id || '',
    bankAccountName: bank?.displayName || '',
    integrationId: row.integration_id || '',
    integrationName: integ?.name || '',
    matchField: row.match_field || 'content',
    matchMode: row.match_mode || 'contains',
    keywords: row.keywords || '',
    category: row.category || '',
    counterAccountCode: row.counter_account_code || '',
    counterpartyTemplate: row.counterparty_template || '',
    descriptionTemplate: row.description_template || '{{category}} - {{counterparty}}',
    voucherDefaults: normalizeVoucherDefaults(safeJsonParse(row.voucher_defaults_json, {})),
    skipEinvoiceDraft: Number(row.skip_einvoice_draft) === 1,
    autoPostToCash: Number(row.auto_post_to_cash) === 1,
    priority: Number(row.priority || 100),
    isActive: Number(row.is_active) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function handleCashIntegrationsRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireAdmin,
  recordAuditEvent,
}) {
  const method = request.method;
  const isExternalRoute = resource.startsWith('/cash-integrations/external');
  const isAdminRoute = resource.startsWith('/finance/cash/integrations')
    || resource.startsWith('/finance/cash/external-transactions')
    || resource === '/finance/cash/reconciliation-alerts'
    || resource.startsWith('/finance/cash/auto-rules')
    || resource.startsWith('/finance/cash/draft-defaults');

  if (!isExternalRoute && !isAdminRoute) {
    return false;
  }

  try {
    // =========================================================================
    // 1. EXTERNAL WEBSITE INTEGRATION API (Bearer kwb_live_... or X-API-Key)
    // =========================================================================
    if (isExternalRoute) {
      const integration = await authenticateCashWebIntegration(request);

      if (method === 'GET' && resource === '/cash-integrations/external/health') {
        const counts = await db.prepare(`
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN reconcile_status = 'unmatched' THEN 1 ELSE 0 END) AS unmatched,
            SUM(CASE WHEN reconcile_status = 'matched_bank' THEN 1 ELSE 0 END) AS matched_bank,
            SUM(CASE WHEN reconcile_status = 'posted_cash' THEN 1 ELSE 0 END) AS posted_cash,
            SUM(CASE WHEN reconcile_status = 'amount_mismatch' THEN 1 ELSE 0 END) AS amount_mismatch
          FROM finance_cash_external_transactions
          WHERE integration_id = ?
        `).get(integration.id);
        sendJson(response, 200, {
          ok: true,
          integration: {
            id: integration.id,
            code: integration.code,
            name: integration.name,
            autoPostToCash: Number(integration.auto_post_to_cash) === 1,
            lastSyncAt: integration.last_sync_at || null,
          },
          stats: {
            total: Number(counts?.total || 0),
            unmatched: Number(counts?.unmatched || 0),
            matchedBank: Number(counts?.matched_bank || 0),
            postedCash: Number(counts?.posted_cash || 0),
            amountMismatch: Number(counts?.amount_mismatch || 0),
          },
        });
        return true;
      }

      if (method === 'POST' && resource === '/cash-integrations/external/transactions') {
        const body = parseJsonOrThrow(await readRawBody(request));
        const rawList = Array.isArray(body)
          ? body
          : Array.isArray(body.transactions)
            ? body.transactions
            : Array.isArray(body.items)
              ? body.items
              : body.transaction && typeof body.transaction === 'object'
                ? [body.transaction]
                : (body.externalTxId || body.external_tx_id || body.orderCode || body.order_code || body.id)
                  ? [body]
                  : [];

        if (!rawList.length) {
          sendJson(response, 400, { message: 'Cần gửi danh sách transactions hoặc một giao dịch hợp lệ (có mã giao dịch và số tiền > 0).' });
          return true;
        }

        const upsertRes = await upsertExternalTransactions(integration, rawList);
        const reconcileRes = await reconcileExternalTransactions({
          integrationId: integration.id,
          postBankTxFn: postBankTransactionToCashLedger,
          actorName: `Tích hợp web: ${integration.name}`,
        });

        const updatedItems = upsertRes.processedIds.length > 0
          ? await db.prepare(`
              SELECT id, external_tx_id, order_code, direction, amount, net_amount, status,
                     reconcile_status, bank_tx_id, cash_transaction_id, occurred_at
              FROM finance_cash_external_transactions
              WHERE id IN (${upsertRes.processedIds.map(() => '?').join(',')})
            `).all(...upsertRes.processedIds)
          : [];

        sendJson(response, 200, {
          ok: true,
          imported: upsertRes.imported,
          updated: upsertRes.updated,
          skippedInvalid: upsertRes.skippedInvalid,
          reconciliation: reconcileRes,
          items: updatedItems.map((r) => ({
            id: r.id,
            externalTxId: r.external_tx_id,
            orderCode: r.order_code,
            direction: r.direction,
            amount: Number(r.amount || 0),
            netAmount: Number(r.net_amount || 0),
            status: r.status,
            reconcileStatus: r.reconcile_status,
            bankTxId: r.bank_tx_id || null,
            cashTransactionId: r.cash_transaction_id || null,
            occurredAt: r.occurred_at,
          })),
        });
        return true;
      }

      if (method === 'GET' && resource === '/cash-integrations/external/transactions') {
        const reconcileStatus = String(url.searchParams.get('reconcileStatus') || '').trim();
        const status = String(url.searchParams.get('status') || '').trim();
        const q = normalizePlainVi(url.searchParams.get('q') || '');
        const rawLimit = String(url.searchParams.get('limit') || '100').trim().toLowerCase();
        const limit = rawLimit === 'all' ? 100_000 : Math.min(100_000, Math.max(1, Number(rawLimit) || 100));

        const where = ['integration_id = ?'];
        const params = [integration.id];
        if (reconcileStatus) {
          where.push('reconcile_status = ?');
          params.push(reconcileStatus);
        }
        if (status) {
          where.push('status = ?');
          params.push(status);
        }
        const rows = await db.prepare(`
          SELECT * FROM finance_cash_external_transactions
          WHERE ${where.join(' AND ')}
          ORDER BY occurred_at DESC, created_at DESC
          LIMIT 100000
        `).all(...params);

        const filtered = q
          ? rows.filter((r) => normalizePlainVi(`${r.external_tx_id} ${r.order_code} ${r.customer_name} ${r.service_name} ${r.description}`).includes(q))
          : rows;

        sendJson(response, 200, {
          total: filtered.length,
          items: filtered.slice(0, limit).map((r) => ({
            id: r.id,
            externalTxId: r.external_tx_id,
            orderCode: r.order_code,
            direction: r.direction,
            amount: Number(r.amount || 0),
            feeAmount: Number(r.fee_amount || 0),
            netAmount: Number(r.net_amount || 0),
            currency: r.currency,
            occurredAt: r.occurred_at,
            customerName: r.customer_name,
            customerContact: r.customer_contact,
            serviceName: r.service_name,
            description: r.description,
            suggestedCategory: r.suggested_category,
            bankAccountNumber: r.bank_account_number,
            status: r.status,
            reconcileStatus: r.reconcile_status,
            bankTxId: r.bank_tx_id || null,
            cashTransactionId: r.cash_transaction_id || null,
          })),
        });
        return true;
      }

      sendJson(response, 404, { message: 'Không tìm thấy endpoint tích hợp web thu chi.' });
      return true;
    }

    // =========================================================================
    // 2. ADMIN ROUTES (Require ADMIN role)
    // =========================================================================
    const actor = await requireAdmin(request);

    // 2.1 Integrations CRUD
    if (method === 'GET' && resource === '/finance/cash/integrations') {
      const [rows, bankAccounts, statsRows] = await Promise.all([
        db.prepare('SELECT * FROM finance_cash_web_integrations ORDER BY created_at DESC').all(),
        getDecryptedBankAccounts().catch(() => []),
        db.prepare(`
          SELECT integration_id,
                 COUNT(*) AS total,
                 SUM(CASE WHEN status = 'paid' AND reconcile_status = 'unmatched' THEN 1 ELSE 0 END) AS unmatched,
                 SUM(CASE WHEN reconcile_status = 'matched_bank' THEN 1 ELSE 0 END) AS matched_bank,
                 SUM(CASE WHEN reconcile_status = 'posted_cash' THEN 1 ELSE 0 END) AS posted_cash,
                 SUM(CASE WHEN reconcile_status = 'amount_mismatch' THEN 1 ELSE 0 END) AS mismatch
          FROM finance_cash_external_transactions
          GROUP BY integration_id
        `).all().catch(() => []),
      ]);
      const bankMap = new Map(bankAccounts.map((b) => [b.id, b]));
      const statsMap = new Map(statsRows.map((s) => [s.integration_id, {
        totalTxCount: Number(s.total || 0),
        unmatchedCount: Number(s.unmatched || 0),
        matchedBankCount: Number(s.matched_bank || 0),
        postedCashCount: Number(s.posted_cash || 0),
        mismatchCount: Number(s.mismatch || 0),
      }]));
      sendJson(response, 200, {
        items: rows.map((r) => serializeIntegration(r, bankMap, statsMap)),
      });
      return true;
    }

    if (method === 'POST' && resource === '/finance/cash/integrations') {
      const body = parseJsonOrThrow(await readRawBody(request));
      const name = String(body.name || '').trim().slice(0, 160);
      const code = sanitizeCode(body.code || name);
      if (!name || !code) {
        sendJson(response, 400, { message: 'Cần nhập Tên website tích hợp và Mã kết nối hợp lệ.' });
        return true;
      }
      const existing = await db.prepare('SELECT id FROM finance_cash_web_integrations WHERE LOWER(code) = LOWER(?)').get(code);
      if (existing) {
        sendJson(response, 409, { message: `Mã kết nối "${code}" đã tồn tại.` });
        return true;
      }

      const pullCheck = validateExternalPullUrl(body.pullUrl || '');
      if (!pullCheck.ok) {
        sendJson(response, 400, { message: pullCheck.error });
        return true;
      }

      const rawApiKey = String(body.apiKey || '').trim() || `kwb_live_${randomBytes(24).toString('hex')}`;
      const apiKeyHash = sha256Hex(rawApiKey);
      const apiKeyPrefix = rawApiKey.length > 20 ? `${rawApiKey.slice(0, 14)}...${rawApiKey.slice(-4)}` : rawApiKey;
      const pullAuthHeaderPlain = String(body.pullAuthHeader || '').trim();

      const id = randomUUID();
      const ts = nowIso();
      const prefixes = sanitizePrefixes(body.paymentCodePrefixes);
      const voucherDefaultsJson = JSON.stringify(normalizeVoucherDefaults(body.voucherDefaults || {}));
      await db.prepare(`
        INSERT INTO finance_cash_web_integrations (
          id, code, name, website_url, api_key_hash, api_key_prefix, api_key_plain, webhook_secret_enc,
          pull_url, pull_auth_header_enc, payment_code_prefixes_json, default_bank_account_id,
          default_income_category, default_expense_category, default_income_credit_account,
          default_expense_debit_account, description_template, voucher_defaults_json, auto_post_to_cash,
          skip_einvoice_draft, is_active, last_sync_at, last_error, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', ?, ?, ?)
      `).run(
        id,
        code,
        name,
        String(body.websiteUrl || '').trim().slice(0, 300),
        apiKeyHash,
        apiKeyPrefix,
        rawApiKey,
        pullCheck.url,
        pullAuthHeaderPlain,
        JSON.stringify(prefixes),
        String(body.defaultBankAccountId || '').trim().slice(0, 120),
        String(body.defaultIncomeCategory || 'Thu tiền gửi ngân hàng').trim().slice(0, 200),
        String(body.defaultExpenseCategory || 'Chi tiền gửi ngân hàng').trim().slice(0, 200),
        String(body.defaultIncomeCreditAccount || '131').trim().slice(0, 20),
        String(body.defaultExpenseDebitAccount || '331').trim().slice(0, 20),
        String(body.descriptionTemplate || '{{category}} - {{customerName}} ({{orderCode}})').trim().slice(0, 300),
        voucherDefaultsJson,
        body.autoPostToCash ? 1 : 0,
        body.skipEinvoiceDraft ? 1 : 0,
        body.isActive === false ? 0 : 1,
        actor.id,
        ts,
        ts,
      );

      const created = await db.prepare('SELECT * FROM finance_cash_web_integrations WHERE id = ?').get(id);
      const bankAccounts = await getDecryptedBankAccounts().catch(() => []);
      const bankMap = new Map(bankAccounts.map((b) => [b.id, b]));
      await recordAuditEvent(actor.id, 'finance.cash_integration.create', 'finance_cash_web_integrations', id, { code, name });
      sendJson(response, 201, {
        integration: serializeIntegration(created, bankMap),
        apiKey: rawApiKey,
      });
      return true;
    }

    const intRotateMatch = /^\/finance\/cash\/integrations\/([^/]+)\/rotate-key$/.exec(resource);
    if (method === 'POST' && intRotateMatch) {
      const id = decodeURIComponent(intRotateMatch[1]);
      const existing = await db.prepare('SELECT * FROM finance_cash_web_integrations WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy kết nối web tích hợp.' });
        return true;
      }
      const rawApiKey = `kwb_live_${randomBytes(24).toString('hex')}`;
      const apiKeyHash = sha256Hex(rawApiKey);
      const apiKeyPrefix = `${rawApiKey.slice(0, 14)}...${rawApiKey.slice(-4)}`;
      const ts = nowIso();
      await db.prepare('UPDATE finance_cash_web_integrations SET api_key_hash = ?, api_key_prefix = ?, api_key_plain = ?, updated_at = ? WHERE id = ?')
        .run(apiKeyHash, apiKeyPrefix, rawApiKey, ts, id);
      await recordAuditEvent(actor.id, 'finance.cash_integration.rotate_key', 'finance_cash_web_integrations', id, { code: existing.code });
      sendJson(response, 200, { apiKey: rawApiKey, apiKeyPrefix });
      return true;
    }

    const intPullMatch = /^\/finance\/cash\/integrations\/([^/]+)\/pull$/.exec(resource);
    if (method === 'POST' && intPullMatch) {
      const id = decodeURIComponent(intPullMatch[1]);
      const integration = await db.prepare('SELECT * FROM finance_cash_web_integrations WHERE id = ?').get(id);
      if (!integration) {
        sendJson(response, 404, { message: 'Không tìm thấy kết nối web tích hợp.' });
        return true;
      }
      if (!integration.pull_url) {
        sendJson(response, 400, { message: 'Kết nối này chưa cấu hình đường dẫn API đọc giao dịch (Pull URL).' });
        return true;
      }
      const pullCheck = validateExternalPullUrl(integration.pull_url);
      if (!pullCheck.ok) {
        sendJson(response, 400, { message: pullCheck.error });
        return true;
      }

      const headers = { Accept: 'application/json' };
      if (integration.pull_auth_header_enc) {
        const authRaw = tryDecryptSecret(integration.pull_auth_header_enc, 'finance').value || '';
        if (authRaw) {
          const colonIdx = authRaw.indexOf(':');
          if (colonIdx > 0 && /^[A-Za-z0-9-]+$/.test(authRaw.slice(0, colonIdx).trim())) {
            headers[authRaw.slice(0, colonIdx).trim()] = authRaw.slice(colonIdx + 1).trim();
          } else {
            headers.Authorization = authRaw;
          }
        }
      }

      let rawPayload;
      try {
        const resp = await fetch(pullCheck.url, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(20000),
        });
        const text = await resp.text();
        if (!resp.ok) {
          const errMsg = `API web tích hợp trả lỗi HTTP ${resp.status}: ${text.slice(0, 200)}`;
          await db.prepare('UPDATE finance_cash_web_integrations SET last_error = ?, updated_at = ? WHERE id = ?')
            .run(errMsg, nowIso(), id);
          sendJson(response, 502, { message: errMsg });
          return true;
        }
        rawPayload = JSON.parse(text);
      } catch (err) {
        const errMsg = `Không thể đọc danh sách giao dịch từ web tích hợp: ${err instanceof Error ? err.message : String(err)}`;
        await db.prepare('UPDATE finance_cash_web_integrations SET last_error = ?, updated_at = ? WHERE id = ?')
          .run(errMsg.slice(0, 500), nowIso(), id);
        sendJson(response, 502, { message: errMsg });
        return true;
      }

      const rawList = Array.isArray(rawPayload)
        ? rawPayload
        : Array.isArray(rawPayload?.transactions)
          ? rawPayload.transactions
          : Array.isArray(rawPayload?.data)
            ? rawPayload.data
            : Array.isArray(rawPayload?.items)
              ? rawPayload.items
              : Array.isArray(rawPayload?.records)
                ? rawPayload.records
                : [];

      const upsertRes = await upsertExternalTransactions(integration, rawList);
      const reconcileRes = await reconcileExternalTransactions({
        integrationId: integration.id,
        postBankTxFn: postBankTransactionToCashLedger,
        actorId: actor.id,
        actorName: actor.name || actor.email || `Tích hợp web: ${integration.name}`,
      });

      await recordAuditEvent(actor.id, 'finance.cash_integration.pull', 'finance_cash_web_integrations', id, {
        code: integration.code,
        imported: upsertRes.imported,
        updated: upsertRes.updated,
        reconcileRes,
      });

      sendJson(response, 200, {
        ok: true,
        fetchedCount: rawList.length,
        imported: upsertRes.imported,
        updated: upsertRes.updated,
        skippedInvalid: upsertRes.skippedInvalid,
        reconciliation: reconcileRes,
      });
      return true;
    }

    const intItemMatch = /^\/finance\/cash\/integrations\/([^/]+)$/.exec(resource);
    if (method === 'PUT' && intItemMatch) {
      const id = decodeURIComponent(intItemMatch[1]);
      const existing = await db.prepare('SELECT * FROM finance_cash_web_integrations WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy kết nối web tích hợp.' });
        return true;
      }
      const body = parseJsonOrThrow(await readRawBody(request));
      const nextPullUrl = body.pullUrl !== undefined ? String(body.pullUrl || '').trim() : existing.pull_url;
      const pullCheck = validateExternalPullUrl(nextPullUrl);
      if (!pullCheck.ok) {
        sendJson(response, 400, { message: pullCheck.error });
        return true;
      }

      let nextPullAuthPlain = tryDecryptSecret(existing.pull_auth_header_enc || '', 'finance').value || '';
      if (body.clearPullAuthHeader === true) {
        nextPullAuthPlain = '';
      } else if (body.pullAuthHeader !== undefined) {
        nextPullAuthPlain = String(body.pullAuthHeader || '').trim();
      }

      let nextApiKeyHash = existing.api_key_hash;
      let nextApiKeyPrefix = existing.api_key_prefix;
      let nextApiKeyPlain = existing.api_key_plain || '';
      if (body.apiKey !== undefined && String(body.apiKey || '').trim()) {
        const customKey = String(body.apiKey).trim();
        nextApiKeyPlain = customKey;
        nextApiKeyHash = sha256Hex(customKey);
        nextApiKeyPrefix = customKey.length > 20 ? `${customKey.slice(0, 14)}...${customKey.slice(-4)}` : customKey;
      }

      const ts = nowIso();
      const nextVoucherDefaultsJson = body.voucherDefaults !== undefined
        ? JSON.stringify(normalizeVoucherDefaults(body.voucherDefaults))
        : (existing.voucher_defaults_json || '{}');
      await db.prepare(`
        UPDATE finance_cash_web_integrations
        SET name = ?, website_url = ?, api_key_hash = ?, api_key_prefix = ?, api_key_plain = ?,
            pull_url = ?, pull_auth_header_enc = ?,
            payment_code_prefixes_json = ?, default_bank_account_id = ?,
            default_income_category = ?, default_expense_category = ?,
            default_income_credit_account = ?, default_expense_debit_account = ?,
            description_template = ?, voucher_defaults_json = ?, auto_post_to_cash = ?, skip_einvoice_draft = ?,
            is_active = ?, updated_at = ?
        WHERE id = ?
      `).run(
        body.name !== undefined ? String(body.name || '').trim().slice(0, 160) || existing.name : existing.name,
        body.websiteUrl !== undefined ? String(body.websiteUrl || '').trim().slice(0, 300) : existing.website_url,
        nextApiKeyHash,
        nextApiKeyPrefix,
        nextApiKeyPlain,
        pullCheck.url,
        nextPullAuthPlain,
        body.paymentCodePrefixes !== undefined ? JSON.stringify(sanitizePrefixes(body.paymentCodePrefixes)) : existing.payment_code_prefixes_json,
        body.defaultBankAccountId !== undefined ? String(body.defaultBankAccountId || '').trim().slice(0, 120) : existing.default_bank_account_id,
        body.defaultIncomeCategory !== undefined ? String(body.defaultIncomeCategory || '').trim().slice(0, 200) || existing.default_income_category : existing.default_income_category,
        body.defaultExpenseCategory !== undefined ? String(body.defaultExpenseCategory || '').trim().slice(0, 200) || existing.default_expense_category : existing.default_expense_category,
        body.defaultIncomeCreditAccount !== undefined ? String(body.defaultIncomeCreditAccount || '').trim().slice(0, 20) || existing.default_income_credit_account : existing.default_income_credit_account,
        body.defaultExpenseDebitAccount !== undefined ? String(body.defaultExpenseDebitAccount || '').trim().slice(0, 20) || existing.default_expense_debit_account : existing.default_expense_debit_account,
        body.descriptionTemplate !== undefined ? String(body.descriptionTemplate || '').trim().slice(0, 300) || existing.description_template : existing.description_template,
        nextVoucherDefaultsJson,
        body.autoPostToCash !== undefined ? (body.autoPostToCash ? 1 : 0) : existing.auto_post_to_cash,
        body.skipEinvoiceDraft !== undefined ? (body.skipEinvoiceDraft ? 1 : 0) : existing.skip_einvoice_draft,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active,
        ts,
        id,
      );

      const updated = await db.prepare('SELECT * FROM finance_cash_web_integrations WHERE id = ?').get(id);
      const bankAccounts = await getDecryptedBankAccounts().catch(() => []);
      const bankMap = new Map(bankAccounts.map((b) => [b.id, b]));
      await recordAuditEvent(actor.id, 'finance.cash_integration.update', 'finance_cash_web_integrations', id, { code: existing.code });
      sendJson(response, 200, { integration: serializeIntegration(updated, bankMap) });
      return true;
    }

    if (method === 'DELETE' && intItemMatch) {
      const id = decodeURIComponent(intItemMatch[1]);
      const existing = await db.prepare('SELECT id, code, name FROM finance_cash_web_integrations WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy kết nối web tích hợp.' });
        return true;
      }
      await db.prepare('DELETE FROM finance_cash_external_transactions WHERE integration_id = ?').run(id);
      await db.prepare('DELETE FROM finance_cash_web_integrations WHERE id = ?').run(id);
      await recordAuditEvent(actor.id, 'finance.cash_integration.delete', 'finance_cash_web_integrations', id, { code: existing.code, name: existing.name });
      sendJson(response, 200, { ok: true, id });
      return true;
    }

    // 2.2 External Transactions List, Reconcile & Delete
    if (method === 'GET' && resource === '/finance/cash/external-transactions') {
      const integrationId = String(url.searchParams.get('integrationId') || '').trim();
      const reconcileStatus = String(url.searchParams.get('reconcileStatus') || '').trim();
      const direction = String(url.searchParams.get('direction') || '').trim();
      const q = normalizePlainVi(url.searchParams.get('q') || '');
      const hasPageParam = url.searchParams.has('page');
      const page = Math.max(1, Math.floor(Number(url.searchParams.get('page') || 1)) || 1);
      const defaultLimit = hasPageParam ? 20 : 200;
      const rawExtLimit = String(url.searchParams.get('limit') || defaultLimit).trim().toLowerCase();
      const limit = rawExtLimit === 'all' ? 100_000 : Math.min(100_000, Math.max(1, Math.floor(Number(rawExtLimit) || defaultLimit)) || defaultLimit);

      const where = [];
      const params = [];
      if (integrationId) {
        where.push('integration_id = ?');
        params.push(integrationId);
      }
      if (reconcileStatus && reconcileStatus !== 'all') {
        where.push('reconcile_status = ?');
        params.push(reconcileStatus);
      }
      if (direction === 'in' || direction === 'out') {
        where.push('direction = ?');
        params.push(direction);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const [rows, integrations, bankRows, cashRows] = await Promise.all([
        db.prepare(`SELECT * FROM finance_cash_external_transactions ${whereSql} ORDER BY occurred_at DESC, created_at DESC LIMIT 100000`).all(...params),
        db.prepare('SELECT id, code, name FROM finance_cash_web_integrations').all().catch(() => []),
        db.prepare('SELECT id, bank_brand, account_number, transaction_date, amount, content, reference_code FROM tax_hub_bank_transactions').all().catch(() => []),
        db.prepare('SELECT id, code, transaction_date, status, amount FROM finance_cash_transactions').all().catch(() => []),
      ]);

      const intMap = new Map(integrations.map((i) => [i.id, i]));
      const bankMap = new Map(bankRows.map((b) => [b.id, b]));
      const cashMap = new Map(cashRows.map((c) => [c.id, c]));

      const filtered = q
        ? rows.filter((r) => normalizePlainVi(`${r.external_tx_id} ${r.order_code} ${r.customer_name} ${r.customer_contact} ${r.service_name} ${r.description} ${r.integration_code}`).includes(q))
        : rows;

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = hasPageParam ? Math.min(page, totalPages) : 1;
      const offset = hasPageParam ? (safePage - 1) * limit : 0;

      sendJson(response, 200, {
        total,
        pagination: { page: safePage, pageSize: limit, total, totalPages },
        items: filtered.slice(offset, offset + limit).map((r) => {
          const integ = intMap.get(r.integration_id);
          const bank = r.bank_tx_id ? bankMap.get(r.bank_tx_id) : null;
          const cash = r.cash_transaction_id ? cashMap.get(r.cash_transaction_id) : null;
          return {
            id: r.id,
            integrationId: r.integration_id,
            integrationCode: r.integration_code || integ?.code || '',
            integrationName: integ?.name || r.integration_code || 'Web tích hợp',
            externalTxId: r.external_tx_id,
            orderCode: r.order_code,
            direction: r.direction,
            amount: Number(r.amount || 0),
            feeAmount: Number(r.fee_amount || 0),
            netAmount: Number(r.net_amount || 0),
            currency: r.currency,
            occurredAt: r.occurred_at,
            customerName: r.customer_name,
            customerContact: r.customer_contact,
            serviceName: r.service_name,
            description: r.description,
            suggestedCategory: r.suggested_category,
            bankAccountNumber: r.bank_account_number,
            status: r.status,
            reconcileStatus: r.reconcile_status,
            bankTxId: r.bank_tx_id || null,
            bankSummary: bank ? {
              id: bank.id,
              bankBrand: bank.bank_brand,
              accountNumber: bank.account_number,
              transactionDate: bank.transaction_date,
              amount: Number(bank.amount || 0),
              referenceCode: bank.reference_code,
              content: bank.content,
            } : null,
            cashTransactionId: r.cash_transaction_id || null,
            cashSummary: cash ? {
              id: cash.id,
              code: cash.code,
              transactionDate: cash.transaction_date,
              status: cash.status,
              amount: Number(cash.amount || 0),
            } : null,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          };
        }),
      });
      return true;
    }

    if (method === 'POST' && resource === '/finance/cash/external-transactions/reconcile') {
      const body = parseJsonOrThrow(await readRawBody(request));
      const integrationId = String(body.integrationId || '').trim();
      const autoPostOverride = typeof body.autoPostToCash === 'boolean' ? body.autoPostToCash : null;
      const result = await reconcileExternalTransactions({
        integrationId,
        postBankTxFn: postBankTransactionToCashLedger,
        autoPostOverride,
        actorId: actor.id,
        actorName: actor.name || actor.email || 'Đối chiếu tích hợp Web',
      });
      await recordAuditEvent(actor.id, 'finance.cash_external_tx.reconcile', 'finance_cash_external_transactions', integrationId || 'all', result);
      sendJson(response, 200, { ok: true, ...result });
      return true;
    }

    const extTxDeleteMatch = /^\/finance\/cash\/external-transactions\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && extTxDeleteMatch) {
      const id = decodeURIComponent(extTxDeleteMatch[1]);
      const existing = await db.prepare('SELECT id, external_tx_id, order_code FROM finance_cash_external_transactions WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy giao dịch web tích hợp.' });
        return true;
      }
      await db.prepare('DELETE FROM finance_cash_external_transactions WHERE id = ?').run(id);
      await recordAuditEvent(actor.id, 'finance.cash_external_tx.delete', 'finance_cash_external_transactions', id, existing);
      sendJson(response, 200, { ok: true, id });
      return true;
    }

    // 2.3 Bi-directional Bank Statement Reconciliation Alerts (supports summaryOnly and per-section page/limit)
    if (method === 'GET' && resource === '/finance/cash/reconciliation-alerts') {
      const alerts = await computeCashBankReconciliationAlerts();
      const summaryOnly = url.searchParams.get('summaryOnly') === '1' || url.searchParams.get('summaryOnly') === 'true';
      if (summaryOnly) {
        sendJson(response, 200, {
          summary: alerts.summary,
          cashWithoutBankStatement: [],
          externalWithoutBankStatement: [],
          amountMismatches: [],
          bankMatchedPendingCash: [],
        });
        return true;
      }
      const section = String(url.searchParams.get('section') || '').trim();
      if (section === 'cash' || section === 'external' || section === 'mismatch') {
        const sourceList = section === 'cash'
          ? (alerts.cashWithoutBankStatement || [])
          : section === 'external'
            ? (alerts.externalWithoutBankStatement || [])
            : (alerts.amountMismatches || []);
        const page = Math.max(1, Math.floor(Number(url.searchParams.get('page') || 1)) || 1);
        const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') || 10)) || 10));
        const total = sourceList.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const safePage = Math.min(page, totalPages);
        const offset = (safePage - 1) * limit;
        sendJson(response, 200, {
          summary: alerts.summary,
          section,
          items: sourceList.slice(offset, offset + limit),
          pagination: { page: safePage, pageSize: limit, total, totalPages },
        });
        return true;
      }
      sendJson(response, 200, alerts);
      return true;
    }

    // 2.4 Editable Default Fallback Settings for Bank-to-Cash Auto-Fill
    if (method === 'GET' && resource === '/finance/cash/draft-defaults') {
      const defaults = await getCashDraftDefaultSettings();
      sendJson(response, 200, { defaults });
      return true;
    }

    if (method === 'PUT' && resource === '/finance/cash/draft-defaults') {
      const body = parseJsonOrThrow(await readRawBody(request));
      const defaults = await saveCashDraftDefaultSettings(body);
      await recordAuditEvent(actor.id, 'finance.cash_draft_defaults.update', 'system_settings', 'finance_cash_draft_defaults_v1', defaults);
      sendJson(response, 200, { defaults });
      return true;
    }

    if (method === 'POST' && resource === '/finance/cash/draft-defaults/reset') {
      const defaults = await resetCashDraftDefaultSettings();
      await recordAuditEvent(actor.id, 'finance.cash_draft_defaults.reset', 'system_settings', 'finance_cash_draft_defaults_v1', defaults);
      sendJson(response, 200, { defaults });
      return true;
    }

    // 2.5 Auto-Classification Rules CRUD
    if (method === 'GET' && resource === '/finance/cash/auto-rules') {
      await ensureCashAutoRulesInitialized(actor.id);
      const [rows, bankAccounts, integrations, defaults] = await Promise.all([
        db.prepare('SELECT * FROM finance_cash_auto_rules ORDER BY priority ASC, created_at ASC').all(),
        getDecryptedBankAccounts().catch(() => []),
        db.prepare('SELECT id, name FROM finance_cash_web_integrations').all().catch(() => []),
        getCashDraftDefaultSettings(),
      ]);
      const bankMap = new Map(bankAccounts.map((b) => [b.id, b]));
      const intMap = new Map(integrations.map((i) => [i.id, i]));
      sendJson(response, 200, {
        usingBuiltInFallback: false,
        starterTemplatesCount: DEFAULT_STARTER_CASH_AUTO_RULES.length,
        defaults,
        items: rows.map((r) => serializeAutoRule(r, bankMap, intMap)),
      });
      return true;
    }

    if (method === 'POST' && resource === '/finance/cash/auto-rules/seed-defaults') {
      const ts = nowIso();
      const existingRows = await db.prepare('SELECT name FROM finance_cash_auto_rules').all();
      const existingNames = new Set(existingRows.map((r) => normalizePlainVi(r.name)));
      let createdCount = 0;
      for (const tpl of DEFAULT_STARTER_CASH_AUTO_RULES) {
        if (existingNames.has(normalizePlainVi(tpl.name))) continue;
        await db.prepare(`
          INSERT INTO finance_cash_auto_rules (
            id, name, transfer_type, bank_account_id, integration_id, match_field, match_mode,
            keywords, category, counter_account_code, counterparty_template, description_template,
            skip_einvoice_draft, auto_post_to_cash, priority, is_active, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(
          randomUUID(),
          tpl.name,
          tpl.transferType,
          tpl.matchField,
          tpl.matchMode,
          tpl.keywords,
          tpl.category,
          tpl.counterAccountCode,
          tpl.counterpartyTemplate || '',
          tpl.descriptionTemplate,
          tpl.skipEinvoiceDraft ? 1 : 0,
          tpl.autoPostToCash ? 1 : 0,
          tpl.priority,
          actor.id,
          ts,
          ts,
        );
        createdCount += 1;
      }
      await recordAuditEvent(actor.id, 'finance.cash_auto_rules.seed_defaults', 'finance_cash_auto_rules', 'seed', { createdCount });
      sendJson(response, 200, { ok: true, createdCount });
      return true;
    }

    if (method === 'POST' && resource === '/finance/cash/auto-rules') {
      const body = parseJsonOrThrow(await readRawBody(request));
      const name = String(body.name || '').trim().slice(0, 180);
      const category = String(body.category || '').trim().slice(0, 200);
      if (!name || !category) {
        sendJson(response, 400, { message: 'Cần nhập Tên quy tắc và Loại phiếu / Nội dung thu chi.' });
        return true;
      }
      const transferType = ['in', 'out', 'all'].includes(body.transferType) ? body.transferType : 'in';
      const matchField = ['content', 'counterparty', 'reference', 'any'].includes(body.matchField) ? body.matchField : 'content';
      const matchMode = ['contains', 'starts_with', 'exact', 'regex'].includes(body.matchMode) ? body.matchMode : 'contains';
      const keywords = String(body.keywords || '').trim().slice(0, 1000);
      if (matchMode === 'regex' && keywords) {
        try {
          new RegExp(keywords, 'i');
        } catch {
          sendJson(response, 400, { message: 'Biểu thức chính quy (Regex) không hợp lệ.' });
          return true;
        }
      }

      const id = randomUUID();
      const ts = nowIso();
      const voucherDefaultsJson = JSON.stringify(normalizeVoucherDefaults(body.voucherDefaults || {}));
      await db.prepare(`
        INSERT INTO finance_cash_auto_rules (
          id, name, transfer_type, bank_account_id, integration_id, match_field, match_mode,
          keywords, category, counter_account_code, counterparty_template, description_template,
          voucher_defaults_json, skip_einvoice_draft, auto_post_to_cash, priority, is_active, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        name,
        transferType,
        String(body.bankAccountId || '').trim().slice(0, 120),
        String(body.integrationId || '').trim().slice(0, 120),
        matchField,
        matchMode,
        keywords,
        category,
        String(body.counterAccountCode || '').trim().slice(0, 20),
        String(body.counterpartyTemplate || '').trim().slice(0, 200),
        String(body.descriptionTemplate || '{{category}} - {{counterparty}}').trim().slice(0, 300),
        voucherDefaultsJson,
        body.skipEinvoiceDraft ? 1 : 0,
        body.autoPostToCash ? 1 : 0,
        Math.max(1, Math.min(9999, Number(body.priority || 100) || 100)),
        body.isActive === false ? 0 : 1,
        actor.id,
        ts,
        ts,
      );
      const created = await db.prepare('SELECT * FROM finance_cash_auto_rules WHERE id = ?').get(id);
      await recordAuditEvent(actor.id, 'finance.cash_auto_rules.create', 'finance_cash_auto_rules', id, { name, category });
      sendJson(response, 201, { rule: serializeAutoRule(created) });
      return true;
    }

    const ruleItemMatch = /^\/finance\/cash\/auto-rules\/([^/]+)$/.exec(resource);
    if (method === 'PUT' && ruleItemMatch) {
      const id = decodeURIComponent(ruleItemMatch[1]);
      const existing = await db.prepare('SELECT * FROM finance_cash_auto_rules WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy quy tắc tự động.' });
        return true;
      }
      const body = parseJsonOrThrow(await readRawBody(request));
      const nextMode = body.matchMode !== undefined && ['contains', 'starts_with', 'exact', 'regex'].includes(body.matchMode)
        ? body.matchMode
        : existing.match_mode;
      const nextKeywords = body.keywords !== undefined ? String(body.keywords || '').trim().slice(0, 1000) : existing.keywords;
      if (nextMode === 'regex' && nextKeywords) {
        try {
          new RegExp(nextKeywords, 'i');
        } catch {
          sendJson(response, 400, { message: 'Biểu thức chính quy (Regex) không hợp lệ.' });
          return true;
        }
      }

      const ts = nowIso();
      const nextVoucherDefaultsJson = body.voucherDefaults !== undefined
        ? JSON.stringify(normalizeVoucherDefaults(body.voucherDefaults))
        : (existing.voucher_defaults_json || '{}');
      await db.prepare(`
        UPDATE finance_cash_auto_rules
        SET name = ?, transfer_type = ?, bank_account_id = ?, integration_id = ?,
            match_field = ?, match_mode = ?, keywords = ?, category = ?,
            counter_account_code = ?, counterparty_template = ?, description_template = ?,
            voucher_defaults_json = ?, skip_einvoice_draft = ?, auto_post_to_cash = ?, priority = ?, is_active = ?, updated_at = ?
        WHERE id = ?
      `).run(
        body.name !== undefined ? String(body.name || '').trim().slice(0, 180) || existing.name : existing.name,
        body.transferType !== undefined && ['in', 'out', 'all'].includes(body.transferType) ? body.transferType : existing.transfer_type,
        body.bankAccountId !== undefined ? String(body.bankAccountId || '').trim().slice(0, 120) : existing.bank_account_id,
        body.integrationId !== undefined ? String(body.integrationId || '').trim().slice(0, 120) : existing.integration_id,
        body.matchField !== undefined && ['content', 'counterparty', 'reference', 'any'].includes(body.matchField) ? body.matchField : existing.match_field,
        nextMode,
        nextKeywords,
        body.category !== undefined ? String(body.category || '').trim().slice(0, 200) || existing.category : existing.category,
        body.counterAccountCode !== undefined ? String(body.counterAccountCode || '').trim().slice(0, 20) : existing.counter_account_code,
        body.counterpartyTemplate !== undefined ? String(body.counterpartyTemplate || '').trim().slice(0, 200) : (existing.counterparty_template || ''),
        body.descriptionTemplate !== undefined ? String(body.descriptionTemplate || '').trim().slice(0, 300) || existing.description_template : existing.description_template,
        nextVoucherDefaultsJson,
        body.skipEinvoiceDraft !== undefined ? (body.skipEinvoiceDraft ? 1 : 0) : existing.skip_einvoice_draft,
        body.autoPostToCash !== undefined ? (body.autoPostToCash ? 1 : 0) : existing.auto_post_to_cash,
        body.priority !== undefined ? Math.max(1, Math.min(9999, Number(body.priority) || 100)) : existing.priority,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active,
        ts,
        id,
      );
      const updated = await db.prepare('SELECT * FROM finance_cash_auto_rules WHERE id = ?').get(id);
      await recordAuditEvent(actor.id, 'finance.cash_auto_rules.update', 'finance_cash_auto_rules', id, { name: updated.name });
      sendJson(response, 200, { rule: serializeAutoRule(updated) });
      return true;
    }

    if (method === 'DELETE' && ruleItemMatch) {
      const id = decodeURIComponent(ruleItemMatch[1]);
      const existing = await db.prepare('SELECT id, name FROM finance_cash_auto_rules WHERE id = ?').get(id);
      if (!existing) {
        sendJson(response, 404, { message: 'Không tìm thấy quy tắc tự động.' });
        return true;
      }
      await db.prepare('DELETE FROM finance_cash_auto_rules WHERE id = ?').run(id);
      await recordAuditEvent(actor.id, 'finance.cash_auto_rules.delete', 'finance_cash_auto_rules', id, { name: existing.name });
      sendJson(response, 200, { ok: true, id });
      return true;
    }

    sendJson(response, 404, { message: 'Không tìm thấy endpoint cài đặt Tiền và Ngân hàng.' });
    return true;
  } catch (err) {
    const status = Number(err?.status) || 500;
    sendJson(response, status, { message: err instanceof Error ? err.message : 'Lỗi xử lý tích hợp Tiền và Ngân hàng.' });
    return true;
  }
}
