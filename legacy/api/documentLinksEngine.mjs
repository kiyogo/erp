import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import { startPersistentStream } from './persistentStreams.mjs';
import { evaluateInputEInvoiceCompliance, refreshSupplierDay } from './inputEInvoiceRules.mjs';
import { hasIssuedInvoiceStatus } from './invoiceLifecycle.mjs';

export const ENTITY_TYPES = Object.freeze([
  'tax_hub_einvoice',
  'finance_einvoice',
  'finance_input_einvoice',
  'cash_transaction',
  'bank_transaction',
  'finance_document',
  'tax_hub_event',
  'tax_hub_gl_entry',
  'payroll_run',
  'insurance_claim',
  'inventory_voucher',
  'fixed_asset',
  'purchase_order',
  'sales_order',
  'crm_contact',
  'contract',
  'shop_source',
]);

export const LINK_TYPES = Object.freeze([
  'payment_settlement',
  'gl_posting',
  'invoice_replacement',
  'invoice_adjustment',
  'bank_to_cash_sync',
  'marketplace_netting',
  'order_to_invoice',
  'asset_acquisition',
  'payroll_settlement',
  'source_to_target',
]);

const ENTITY_TYPE_SET = new Set(ENTITY_TYPES);
const LINK_TYPE_SET = new Set(LINK_TYPES);

// SSE live invalidation hub (per-process subscribers with company/shop RBAC scoping)
const sseSubscribers = new Set();

export function toVndInt(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

export function computeVndEquivalent({ amount, currency = 'VND', exchangeRate = 1 }) {
  const cleanCurrency = String(currency || 'VND').trim().toUpperCase() || 'VND';
  const rawAmt = Number(amount);
  const rawRate = Number(exchangeRate);
  if (!Number.isFinite(rawAmt)) {
    return { status: 'unknown', currency: cleanCurrency, originalAmount: null, exchangeRate: null, vndAmount: null };
  }
  if (cleanCurrency === 'VND') {
    return { status: 'exact', currency: 'VND', originalAmount: Math.round(rawAmt), exchangeRate: 1, vndAmount: Math.round(rawAmt) };
  }
  if (!Number.isFinite(rawRate) || rawRate <= 0) {
    return { status: 'unknown', currency: cleanCurrency, originalAmount: rawAmt, exchangeRate: null, vndAmount: null };
  }
  return {
    status: 'converted',
    currency: cleanCurrency,
    originalAmount: rawAmt,
    exchangeRate: rawRate,
    vndAmount: Math.round(rawAmt * rawRate),
  };
}

/**
 * Largest Remainder Method for integer VND multi-shop / multi-target splits.
 * Guarantees sum of allocated amounts equals totalInt to the exact 1 VND.
 */
export function allocateProportionalVnd(totalInt, weights) {
  const total = toVndInt(totalInt);
  if (!Array.isArray(weights) || weights.length === 0) return [];
  const cleanWeights = weights.map((w) => Math.max(0, Number(w) || 0));
  const weightSum = cleanWeights.reduce((acc, w) => acc + w, 0);
  if (weightSum <= 0) {
    return cleanWeights.map(() => 0);
  }
  const exacts = cleanWeights.map((w) => (total * w) / weightSum);
  const floors = exacts.map((x) => Math.floor(x));
  let remainder = total - floors.reduce((acc, v) => acc + v, 0);
  const remainders = exacts
    .map((x, idx) => ({ idx, frac: x - floors[idx] }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
  let i = 0;
  while (remainder > 0 && remainders.length > 0) {
    floors[remainders[i % remainders.length].idx] += 1;
    remainder -= 1;
    i += 1;
  }
  return floors;
}

export function safeJsonParse(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function createLinkError(statusCode, message, code = 'DOCUMENT_LINK_ERROR', details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

/**
 * Compute deduplicated settled VND across active settlement links,
 * collapsing (bank_transaction <-> cash_transaction) pairs linked via bank_to_cash_sync
 * or cash.source_document = 'bank-tx:<bankId>' so one real payment is never double-counted.
 */
export function computeDeduplicatedSettledVnd(settlementLinks = [], { cashToBankMap = new Map() } = {}) {
  if (!Array.isArray(settlementLinks)) {
    return { status: 'unknown', settledVnd: null, linkCount: 0, deduplicatedBankCashPairs: 0 };
  }
  const active = settlementLinks.filter((l) => l && l.status === 'active' && l.link_type === 'payment_settlement');
  const bankIdsLinked = new Set();
  const bankLinkRows = active.filter((l) => l.source_type === 'bank_transaction');
  for (const b of bankLinkRows) {
    bankIdsLinked.add(b.source_id);
  }

  let total = 0;
  let deduplicatedPairs = 0;
  const seenKeys = new Set();

  for (const link of active) {
    const uniq = `${link.source_type}:${link.source_id}->${link.target_type}:${link.target_id}`;
    if (seenKeys.has(uniq)) continue;
    seenKeys.add(uniq);

    if (link.source_type === 'cash_transaction') {
      const pairedBankId = cashToBankMap.get(link.source_id) || link.metadata?.pairedBankTxId || '';
      if (pairedBankId && bankIdsLinked.has(pairedBankId)) {
        deduplicatedPairs += 1;
        continue;
      }
    }
    total += toVndInt(link.allocated_amount);
  }

  return {
    status: 'ok',
    settledVnd: total,
    linkCount: active.length,
    deduplicatedBankCashPairs: deduplicatedPairs,
  };
}

function normalizeLinkRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    direction: row.direction || 'internal',
    sourceType: row.source_type,
    sourceId: row.source_id,
    targetType: row.target_type,
    targetId: row.target_id,
    linkType: row.link_type,
    allocatedAmount: toVndInt(row.allocated_amount),
    currency: row.currency || 'VND',
    exchangeRate: Number(row.exchange_rate || 1),
    certainty: row.certainty || 'confirmed',
    status: row.status || 'active',
    matchRule: row.match_rule || '',
    version: Number(row.version || 1),
    note: row.note || '',
    metadata: safeJsonParse(row.metadata_json, {}),
    confirmedBy: row.confirmed_by || '',
    confirmedAt: row.confirmed_at || '',
    unlinkedBy: row.unlinked_by || '',
    unlinkedAt: row.unlinked_at || '',
    unlinkReason: row.unlink_reason || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}

function normalizeDomainEventRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    cursorSeq: Number(row.cursor_seq || 0),
    eventType: row.event_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    affectedModules: safeJsonParse(row.affected_modules_json, []),
    payload: safeJsonParse(row.payload_json, {}),
    idempotencyKey: row.idempotency_key || '',
    status: row.status || 'pending',
    retryCount: Number(row.retry_count || 0),
    lastError: row.last_error || '',
    actorId: row.actor_id || '',
    createdAt: row.created_at || '',
    processedAt: row.processed_at || '',
  };
}

export async function emitDomainEvent(dbConn = db, {
  eventType,
  entityType,
  entityId,
  companyId = '',
  shopId = '',
  affectedModules = [],
  payload = {},
  idempotencyKey = '',
  actorId = '',
} = {}) {
  if (!eventType || !entityType || !entityId) {
    throw createLinkError(400, 'eventType, entityType va entityId la bat buoc cho domain_events');
  }
  const cleanIdem = String(idempotencyKey || '').trim();
  const now = new Date().toISOString();

  const insertInTx = async () => {
    if (cleanIdem) {
      const existing = await dbConn.prepare('SELECT * FROM domain_events WHERE idempotency_key = ? LIMIT 1').get(cleanIdem);
      if (existing) return normalizeDomainEventRow(existing);
    }
    const maxRow = await dbConn.prepare('SELECT COALESCE(MAX(cursor_seq), 0) AS max_seq FROM domain_events').get();
    const cursorSeq = Number(maxRow?.max_seq || 0) + 1;
    const id = randomUUID();
    await dbConn.prepare(`
      INSERT INTO domain_events (
        id, cursor_seq, event_type, entity_type, entity_id, company_id, shop_id,
        affected_modules_json, payload_json, idempotency_key, status, retry_count,
        last_error, actor_id, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cursorSeq,
      String(eventType),
      String(entityType),
      String(entityId),
      String(companyId || ''),
      String(shopId || ''),
      JSON.stringify(Array.isArray(affectedModules) ? affectedModules : []),
      JSON.stringify(payload || {}),
      cleanIdem,
      'dispatched',
      0,
      '',
      String(actorId || ''),
      now,
      now,
    );
    const saved = await dbConn.prepare('SELECT * FROM domain_events WHERE id = ?').get(id);
    return normalizeDomainEventRow(saved);
  };

  let emitted = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      emitted = await insertInTx();
      break;
    } catch (err) {
      const msg = String(err?.message || '');
      if (attempt < 2 && (msg.includes('UNIQUE') || msg.includes('duplicate key'))) {
        if (cleanIdem) {
          const existing = await dbConn.prepare('SELECT * FROM domain_events WHERE idempotency_key = ? LIMIT 1').get(cleanIdem);
          if (existing) {
            emitted = normalizeDomainEventRow(existing);
            break;
          }
        }
        continue;
      }
      throw err;
    }
  }

  if (emitted) {
    broadcastDomainEventToSse(emitted);
  }
  return emitted;
}

export function canSubscriberReceiveEvent(sub, evt) {
  if (!sub || !evt) return false;
  if (evt.companyId && sub.companyId && sub.companyId !== evt.companyId) return false;
  if (evt.shopId && sub.shopId && sub.shopId !== evt.shopId) return false;
  if (evt.companyId && sub.allowedCompanyIds && !sub.allowedCompanyIds.has(evt.companyId)) return false;
  if (evt.shopId && sub.allowedShopIds && !sub.allowedShopIds.has(evt.shopId)) return false;
  return true;
}

function formatSseFrame(eventName, data, id = null) {
  const lines = [];
  if (id !== null && id !== undefined && id !== '') lines.push(`id: ${id}`);
  if (eventName) lines.push(`event: ${eventName}`);
  lines.push(`data: ${JSON.stringify(data)}`);
  return `${lines.join('\n')}\n\n`;
}

export function broadcastDomainEventToSse(evt) {
  for (const sub of Array.from(sseSubscribers)) {
    try {
      // Reconnect with current permissions before delivering further shop data.
      if (sub.allowedShopIds && ['shop_source.created', 'shop_source.updated'].includes(evt.eventType)) {
        sseSubscribers.delete(sub);
        sub.response.end();
        continue;
      }
      if (!canSubscriberReceiveEvent(sub, evt)) continue;
      if (sub.response.destroyed || sub.response.writableEnded) {
        sseSubscribers.delete(sub);
        continue;
      }
      sub.response.write(formatSseFrame('domain_event', evt, String(evt.cursorSeq)));
    } catch {
      sseSubscribers.delete(sub);
    }
  }
}

export async function getLatestEventCursor(dbConn = db) {
  const row = await dbConn.prepare('SELECT COALESCE(MAX(cursor_seq), 0) AS max_seq FROM domain_events').get();
  return Number(row?.max_seq || 0);
}

export async function getEventsSince(dbConn = db, {
  sinceCursor = 0,
  companyId = '',
  shopId = '',
  allowedCompanyIds = null,
  allowedShopIds = null,
  limit = 200,
} = {}) {
  const cursorNum = Math.max(0, Number(sinceCursor) || 0);
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
  const conds = ['cursor_seq > ?'];
  const params = [cursorNum];
  if (companyId) {
    conds.push("(company_id = ? OR company_id = '')");
    params.push(String(companyId));
  }
  if (shopId) {
    conds.push("(shop_id = ? OR shop_id = '')");
    params.push(String(shopId));
  }
  // Apply access restrictions before LIMIT so other shops cannot hide the next visible event.
  for (const [column, allowed] of [['company_id', allowedCompanyIds], ['shop_id', allowedShopIds]]) {
    if (!(allowed instanceof Set)) continue;
    conds.push(allowed.size ? `(${column} = '' OR ${column} IN (${Array(allowed.size).fill('?').join(', ')}))` : `${column} = ''`);
    params.push(...allowed);
  }
  const rows = await dbConn.prepare(
    `SELECT * FROM domain_events WHERE ${conds.join(' AND ')} ORDER BY cursor_seq ASC LIMIT ?`,
  ).all(...params, safeLimit);
  return rows.map(normalizeDomainEventRow);
}

export async function registerSseClient(request, response, actor, dbConn = db, {
  sinceCursor = 0,
  allowedCompanyIds = null,
  allowedShopIds = null,
  companyId = '',
  shopId = '',
} = {}) {
  const lastEventHeader = request?.headers?.['last-event-id'];
  const effectiveCursor = Math.max(0, Number(lastEventHeader ?? sinceCursor) || 0);

  const latestCursor = await getLatestEventCursor(dbConn);
  if (!startPersistentStream(response)) return;
  const sub = {
    response, companyId, shopId,
    userId: actor?.id || '',
    role: actor?.role || 'USER',
    allowedCompanyIds: allowedCompanyIds instanceof Set ? allowedCompanyIds : null,
    allowedShopIds: allowedShopIds instanceof Set ? allowedShopIds : null,
  };
  sseSubscribers.add(sub);
  const cleanup = () => sseSubscribers.delete(sub);
  response.once('close', cleanup);

  response.write(formatSseFrame('connected', {
    latestCursor,
    sinceCursor: effectiveCursor,
    userId: sub.userId,
    serverTime: new Date().toISOString(),
  }, String(latestCursor)));

  if (effectiveCursor >= 0) {
    try {
      const missed = await getEventsSince(dbConn, {
        sinceCursor: effectiveCursor,
        companyId,
        shopId,
        allowedCompanyIds: sub.allowedCompanyIds,
        allowedShopIds: sub.allowedShopIds,
        limit: 200,
      });
      for (const evt of missed) {
        if (!response.destroyed && !response.writableEnded) {
          response.write(formatSseFrame('domain_event', evt, String(evt.cursorSeq)));
        }
      }
    } catch {
      // ignore initial catchup error cleanly without breaking stream
    }
  }

  return cleanup;
}

export async function loadEntitySnapshot(dbConn = db, entityType, entityId) {
  const id = String(entityId || '').trim();
  if (!entityType || !id) return null;

  if (entityType === 'tax_hub_einvoice') {
    const row = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? OR reference_code = ? LIMIT 1').get(id, id);
    if (!row) return null;
    const buyer = safeJsonParse(row.buyer_json, {});
    return {
      exists: true,
      entityType: 'tax_hub_einvoice',
      entityId: row.id,
      code: row.invoice_number ? `${row.invoice_series || ''}${row.invoice_number}` : row.reference_code,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: 'in',
      amount: toVndInt(row.total_amount),
      currency: row.currency || 'VND',
      partnerName: buyer.name || '',
      partnerTaxCode: buyer.taxCode || '',
      invoiceSeries: row.invoice_series || '',
      invoiceNumber: row.invoice_number || '',
      referenceCode: row.reference_code || '',
      externalId: row.external_id || '',
      bankTxId: row.bank_tx_id || '',
      cashTransactionId: row.cash_transaction_id || '',
      parentId: row.parent_einvoice_id || '',
      status: row.status || 'draft',
      date: String(row.issued_date || row.created_at || '').slice(0, 10),
    };
  }

  if (entityType === 'finance_einvoice') {
    const row = await dbConn.prepare("SELECT record_key, payload_json, created_at FROM collection_records WHERE scope = 'finance_einvoices' AND (record_key = ? OR id = ?) LIMIT 1").get(id, id);
    if (!row) return null;
    const p = safeJsonParse(row.payload_json, {});
    return {
      exists: true,
      entityType: 'finance_einvoice',
      entityId: row.record_key,
      code: p.invoiceNumber || row.record_key,
      companyId: p.companyId || p.company_id || '',
      shopId: p.shopId || p.shop_id || '',
      direction: 'in',
      amount: toVndInt(p.finalAmount ?? ((Number(p.totalAmount) || 0) + (Number(p.vatAmount) || 0))),
      currency: 'VND',
      partnerName: p.buyerName || '',
      partnerTaxCode: p.buyerTaxCode || '',
      invoiceSeries: p.symbol || '',
      invoiceNumber: p.invoiceNumber || '',
      referenceCode: p.referenceCode || p.sourceDocumentCode || '',
      externalId: p.invoiceNumber || row.record_key,
      bankTxId: p.bankTxId || '',
      cashTransactionId: p.cashTransactionId || '',
      parentId: p.parentInvoiceKey || '',
      ledgerEntryKey: p.ledgerEntryKey || '',
      status: p.status || 'Nháp',
      date: String(p.issueDate || row.created_at || '').slice(0, 10),
    };
  }

  if (entityType === 'finance_input_einvoice') {
    const row = await dbConn.prepare('SELECT * FROM finance_input_einvoices WHERE id = ? OR dedup_key = ? LIMIT 1').get(id, id);
    if (!row) return null;
    return {
      exists: true,
      entityType: 'finance_input_einvoice',
      entityId: row.id,
      code: row.invoice_number ? `${row.invoice_series || ''}${row.invoice_number}` : row.dedup_key,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: 'out',
      amount: toVndInt(row.total_amount),
      currency: row.currency || 'VND',
      partnerName: row.seller_name || '',
      partnerTaxCode: row.seller_tax_code || '',
      invoiceSeries: row.invoice_series || '',
      invoiceNumber: row.invoice_number || '',
      referenceCode: row.lookup_code || row.cqt_code || '',
      externalId: row.dedup_key || '',
      bankTxId: row.bank_tx_id || '',
      cashTransactionId: row.cash_transaction_id || '',
      parentId: '',
      status: row.status || 'verified',
      date: String(row.invoice_date || row.created_at || '').slice(0, 10),
    };
  }

  if (entityType === 'cash_transaction') {
    const row = await dbConn.prepare('SELECT * FROM finance_cash_transactions WHERE id = ? OR code = ? LIMIT 1').get(id, id);
    if (!row) return null;
    return {
      exists: true,
      entityType: 'cash_transaction',
      entityId: row.id,
      code: row.code,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: row.transaction_type === 'Chi' ? 'out' : 'in',
      amount: toVndInt(row.amount),
      currency: row.currency || 'VND',
      partnerName: row.counterparty || '',
      partnerTaxCode: '',
      referenceCode: row.reference || '',
      sourceDocument: row.source_document || '',
      status: row.status || 'Đã hoàn thành',
      date: String(row.transaction_date || row.created_at || '').slice(0, 10),
      allocations: safeJsonParse(row.allocations_json, []),
    };
  }

  if (entityType === 'bank_transaction') {
    const row = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? OR provider_tx_id = ? LIMIT 1').get(id, id);
    if (!row) return null;
    return {
      exists: true,
      entityType: 'bank_transaction',
      entityId: row.id,
      code: row.reference_code || row.provider_tx_id || row.id,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: row.transfer_type === 'out' ? 'out' : 'in',
      amount: toVndInt(row.amount),
      currency: 'VND',
      partnerName: '',
      partnerTaxCode: '',
      referenceCode: row.reference_code || '',
      paymentCode: row.payment_code || '',
      bankAccountId: row.bank_account_id || '',
      content: row.content || '',
      status: row.reconcile_status || 'unmatched',
      date: String(row.transaction_date || row.created_at || '').slice(0, 10),
    };
  }

  if (entityType === 'finance_document') {
    const row = await dbConn.prepare('SELECT * FROM finance_documents WHERE id = ? OR code = ? LIMIT 1').get(id, id);
    if (!row) return null;
    return {
      exists: true,
      entityType: 'finance_document',
      entityId: row.id,
      code: row.code,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: row.document_type === 'purchase' ? 'out' : 'in',
      amount: toVndInt(row.amount),
      paidAmount: toVndInt(row.paid_amount),
      currency: 'VND',
      partnerName: row.partner_name || '',
      partnerTaxCode: row.tax_code || '',
      referenceCode: row.code,
      bankTxId: row.bank_tx_id || '',
      status: row.status || '',
      date: String(row.document_date || row.created_at || '').slice(0, 10),
    };
  }

  if (entityType === 'tax_hub_event') {
    const row = await dbConn.prepare('SELECT * FROM tax_hub_events WHERE id = ? LIMIT 1').get(id);
    if (!row) return null;
    const buyer = safeJsonParse(row.buyer_json, {});
    return {
      exists: true,
      entityType: 'tax_hub_event',
      entityId: row.id,
      code: row.external_id || row.payment_code || row.id,
      companyId: row.company_id || '',
      shopId: row.shop_id || '',
      direction: row.event_type === 'refund' ? 'out' : 'in',
      amount: toVndInt(row.gross_amount),
      currency: row.currency || 'VND',
      partnerName: buyer.name || '',
      partnerTaxCode: buyer.taxCode || '',
      referenceCode: row.external_id || '',
      paymentCode: row.payment_code || '',
      bankTxId: row.bank_tx_id || '',
      einvoiceId: row.einvoice_id || '',
      status: row.reconcile_status || 'unmatched',
      date: String(row.occurred_at || '').slice(0, 10),
    };
  }

  if (entityType === 'tax_hub_gl_entry') {
    const row = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND (record_key = ? OR id = ?) LIMIT 1").get(id, id);
    if (!row) return null;
    const p = safeJsonParse(row.payload_json, {});
    return {
      exists: true,
      entityType: 'tax_hub_gl_entry',
      entityId: row.record_key,
      code: p.documentCode || row.record_key,
      companyId: p.companyId || p.company_id || '',
      shopId: p.shopId || p.shop_id || '',
      direction: 'internal',
      amount: toVndInt(p.amount),
      currency: 'VND',
      status: activePosting(p) ? 'posted' : p.reversed || p.reversedByEntryKey ? 'reversed' : p.reversesEntryKey || p.sourceModule === 'journal_reversal' ? 'reversal' : p.status || 'pending',
      date: String(p.postingDate || p.documentDate || '').slice(0, 10),
    };
  }

  // Generic collection/logical entity (orders, payroll, fixed_asset, etc.)
  return {
    exists: true,
    entityType,
    entityId: id,
    code: id,
    companyId: '',
    shopId: '',
    direction: 'internal',
    amount: 0,
    currency: 'VND',
    status: 'active',
  };
}

// Một phiếu chờ duyệt vẫn giữ chỗ cho giao dịch. Phiếu đã hủy không giữ chỗ.
export function indexBankCashVouchers(cashRows, links) {
  const cashById = new Map(cashRows.filter(c => c.status !== 'Đã hủy').map(c => [c.id, c]));
  const cashByBankTxId = new Map();
  const cashToBankMap = new Map();
  function add(bankId, cashId) {
    const cash = cashById.get(cashId);
    if (!bankId || !cash) return;
    const previous = cashByBankTxId.get(bankId);
    if (!previous || (previous.status !== 'Đã hoàn thành' && cash.status === 'Đã hoàn thành')) {
      cashByBankTxId.set(bankId, cash);
    }
    if (!cashToBankMap.has(cashId)) cashToBankMap.set(cashId, bankId);
  }
  for (const c of cashById.values()) {
    const source = String(c.source_document || '').trim();
    if (source.startsWith('bank-tx:')) add(source.slice('bank-tx:'.length), c.id);
  }
  for (const link of links) {
    if (link.link_type !== 'bank_to_cash_sync' || link.status !== 'active' || link.certainty !== 'confirmed') continue;
    if (link.source_type === 'bank_transaction' && link.target_type === 'cash_transaction') add(link.source_id, link.target_id);
    if (link.target_type === 'bank_transaction' && link.source_type === 'cash_transaction') add(link.target_id, link.source_id);
  }
  return { cashByBankTxId, cashToBankMap };
}

export async function loadBankCashVouchers(dbConn, bankId = '') {
  const links = await dbConn.prepare(`
    SELECT source_type, source_id, target_type, target_id, link_type, status, certainty
    FROM document_links WHERE link_type = 'bank_to_cash_sync' AND status = 'active' AND certainty = 'confirmed'
    ${bankId ? "AND ((source_type = 'bank_transaction' AND source_id = ?) OR (target_type = 'bank_transaction' AND target_id = ?))" : ''}
  `).all(...(bankId ? [bankId, bankId] : []));
  const cashIds = bankId ? links.map(l => l.source_type === 'cash_transaction' ? l.source_id : l.target_id) : [];
  const linked = cashIds.length ? ` OR id IN (${cashIds.map(() => '?').join(', ')})` : '';
  const rows = await dbConn.prepare(`
    SELECT id, code, status, source_document, transaction_type, amount, transaction_date, category, counterparty
    FROM finance_cash_transactions WHERE status <> 'Đã hủy'
    ${bankId ? `AND (TRIM(source_document) = ?${linked})` : ''}
  `).all(...(bankId ? [`bank-tx:${bankId}`, ...cashIds] : []));
  return indexBankCashVouchers(rows, links).cashByBankTxId;
}

async function loadCashToBankMap(dbConn = db, cashIds = []) {
  const cleanIds = Array.from(new Set(cashIds.filter(Boolean)));
  if (!cleanIds.length) return new Map();
  const placeholders = cleanIds.map(() => '?').join(', ');
  const cashRows = await dbConn.prepare(
    `SELECT id, status, source_document FROM finance_cash_transactions WHERE id IN (${placeholders})`,
  ).all(...cleanIds);
  const syncLinks = await dbConn.prepare(
    `SELECT source_type, source_id, target_type, target_id, status, link_type, certainty FROM document_links
     WHERE status = 'active' AND link_type = 'bank_to_cash_sync'
       AND ((source_type = 'bank_transaction' AND target_type = 'cash_transaction' AND target_id IN (${placeholders}))
         OR (source_type = 'cash_transaction' AND target_type = 'bank_transaction' AND source_id IN (${placeholders})))`,
  ).all(...cleanIds, ...cleanIds);
  return indexBankCashVouchers(cashRows, syncLinks).cashToBankMap;
}

export async function lockInputInvoices(dbConn) {
  if (dbConn.pool) await dbConn.exec('LOCK TABLE finance_input_einvoices IN SHARE ROW EXCLUSIVE MODE');
}

async function editableInputInvoice(dbConn, id) {
  const invoice = await dbConn.prepare('SELECT * FROM finance_input_einvoices WHERE id = ?').get(id);
  if (!invoice) throw createLinkError(404, 'Không tìm thấy hóa đơn đầu vào.');
  if (invoice.gl_entry_key || invoice.status === 'cancelled') throw createLinkError(409, 'Không thể phân bổ khi hóa đơn đã ghi sổ hoặc đã hủy.');
  return invoice;
}

// Only fully covered bank payments provide a reference for the older, single-reference reports.
async function refreshInputSettlement(dbConn, invoice, now) {
  const links = await dbConn.prepare(`SELECT source_type, source_id, allocated_amount FROM document_links
    WHERE target_type = 'finance_input_einvoice' AND target_id = ? AND link_type = 'payment_settlement'
      AND status = 'active' AND certainty = 'confirmed' ORDER BY created_at, id`).all(invoice.id);
  const bank = links.filter(link => link.source_type === 'bank_transaction');
  const covered = bank.reduce((sum, link) => sum + Number(link.allocated_amount), 0) === Number(invoice.total_amount);
  const proof = covered ? bank[0]?.source_id || '' : '';
  const comp = evaluateInputEInvoiceCompliance(invoice, { hasBankPayment: Boolean(proof) });
  await dbConn.prepare(`UPDATE finance_input_einvoices SET bank_tx_id = ?, cash_transaction_id = '',
    non_cash_required = ?, non_cash_compliant = ?, deductible_vat = ?, compliance_note = ?, status = ?, updated_at = ? WHERE id = ?`)
    .run(proof, Number(comp.nonCashRequired), Number(comp.nonCashCompliant), Number(comp.deductibleVat),
      comp.complianceNote, comp.nonCashCompliant ? 'verified' : 'pending_payment', now, invoice.id);
  await refreshSupplierDay(dbConn, invoice);
}

export async function hasInputAllocations(dbConn, invoiceId) {
  return Boolean(await dbConn.prepare(`SELECT id FROM document_links WHERE target_type = 'finance_input_einvoice'
    AND target_id = ? AND link_type = 'payment_settlement' AND status = 'active' LIMIT 1`).get(invoiceId));
}

async function validatePaymentSource(dbConn, source, target, requested) {
  const bankId = source.entityType === 'bank_transaction' ? source.entityId
    : (await loadCashToBankMap(dbConn, [source.entityId])).get(source.entityId);
  const isInput = target.entityType === 'finance_input_einvoice';
  if (bankId) {
    const legacy = await dbConn.prepare(`SELECT i.id FROM finance_input_einvoices i WHERE i.bank_tx_id = ?
      AND i.status <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM document_links l
        WHERE l.target_type = 'finance_input_einvoice' AND l.target_id = i.id AND l.link_type = 'payment_settlement'
          AND l.status = 'active' AND l.source_type = 'bank_transaction' AND l.source_id = i.bank_tx_id) LIMIT 1`).get(bankId);
    if (legacy) throw createLinkError(409, 'Khoản chi đã được gắn trực tiếp với hóa đơn khác.');
    if (isInput && source.entityType === 'cash_transaction') throw createLinkError(409, 'Phiếu chi đã có sao kê. Hãy phân bổ từ giao dịch ngân hàng tương ứng.');
    if (isInput) {
      const bank = await dbConn.prepare(`SELECT id FROM tax_hub_bank_transactions WHERE id = ? AND transfer_type = 'out'
        AND COALESCE(reconcile_status, '') <> 'ignored' AND COALESCE(matched_event_id, '') = ''`).get(bankId);
      if (!bank) throw createLinkError(409, 'Khoản chi không còn khả dụng.');
    }
    const paired = await dbConn.prepare(`SELECT id FROM finance_cash_transactions c WHERE c.status <> 'Đã hủy'
      AND (c.source_document = ? OR EXISTS (SELECT 1 FROM document_links p WHERE p.link_type = 'bank_to_cash_sync'
        AND p.status = 'active' AND p.certainty = 'confirmed' AND ((p.source_id = ? AND p.target_id = c.id)
          OR (p.target_id = ? AND p.source_id = c.id))))`).all('bank-tx:' + bankId, bankId, bankId);
    const ids = paired.map(row => row.id);
    const used = await dbConn.prepare(`SELECT source_type, target_type, target_id FROM document_links
      WHERE status = 'active' AND link_type = 'payment_settlement' AND (
        (source_type = 'bank_transaction' AND source_id = ?)
        ${ids.length ? "OR (source_type = 'cash_transaction' AND source_id IN (" + ids.map(() => '?').join(',') + '))' : ''})`).all(bankId, ...ids);
    if (used.some(row => (isInput || row.target_type === 'finance_input_einvoice') && row.source_type !== source.entityType)) {
      throw createLinkError(409, 'Phiếu chi và sao kê cùng một khoản tiền. Gỡ liên kết cũ trước khi phân bổ.');
    }
  }
  if (!isInput) return null;
  const invoice = await editableInputInvoice(dbConn, target.entityId);
  if ((invoice.bank_tx_id || invoice.cash_transaction_id) && !await hasInputAllocations(dbConn, invoice.id)) {
    throw createLinkError(409, 'Hóa đơn đã gắn chứng từ trực tiếp. Gỡ liên kết cũ trước khi phân bổ.');
  }
  if (source.direction !== 'out' || source.companyId !== target.companyId || source.currency !== 'VND' || target.currency !== 'VND'
    || (source.entityType === 'cash_transaction' && source.status !== 'Đã hoàn thành')
    || (bankId && /^(tm|tiền mặt)$/i.test(invoice.payment_method))) {
    throw createLinkError(422, 'Kiểm tra đơn vị, hình thức thanh toán và khoản chi VND.');
  }
  if (requested > source.amount || requested > target.amount || source.amount <= 0 || target.amount <= 0) {
    throw createLinkError(409, 'Số tiền vượt khoản chi hoặc giá trị hóa đơn.');
  }
  return invoice;
}

export async function confirmLink(dbConn = db, {
  companyId = '',
  shopId = '',
  direction = '',
  sourceType,
  sourceId,
  targetType,
  targetId,
  linkType = 'payment_settlement',
  allocatedAmount = 0,
  currency = 'VND',
  exchangeRate = 1,
  certainty = 'confirmed',
  matchRule = 'manual_confirm',
  note = '',
  metadata = {},
  actorId = 'system',
  idempotencyKey = '',
  allowOverpaymentCredit = false,
} = {}) {
  if (!ENTITY_TYPE_SET.has(sourceType)) {
    throw createLinkError(400, `sourceType khong hop le: ${sourceType}`, 'INVALID_SOURCE_TYPE');
  }
  if (!ENTITY_TYPE_SET.has(targetType)) {
    throw createLinkError(400, `targetType khong hop le: ${targetType}`, 'INVALID_TARGET_TYPE');
  }
  if (!LINK_TYPE_SET.has(linkType)) {
    throw createLinkError(400, `linkType khong hop le: ${linkType}`, 'INVALID_LINK_TYPE');
  }
  const cleanSrcId = String(sourceId || '').trim();
  const cleanTgtId = String(targetId || '').trim();
  if (!cleanSrcId || !cleanTgtId) {
    throw createLinkError(400, 'Thieu sourceId hoac targetId khi tao lien ket', 'MISSING_ENTITY_ID');
  }
  if (sourceType === targetType && cleanSrcId === cleanTgtId) {
    throw createLinkError(400, 'Khong the lien ket chung tu voi chinh no', 'SELF_LINK_FORBIDDEN');
  }

  const amtInt = toVndInt(allocatedAmount);
  if (amtInt < 0) {
    throw createLinkError(400, 'So tien phan bo khong duoc am', 'NEGATIVE_ALLOCATION');
  }

  return dbConn.transaction(async () => {
    const settlement = linkType === 'payment_settlement';
    const input = settlement && targetType === 'finance_input_einvoice';
    const paymentSource = ['bank_transaction', 'cash_transaction'].includes(sourceType);
    if (input && (!paymentSource || !Number.isSafeInteger(allocatedAmount) || allocatedAmount <= 0
      || currency !== 'VND' || Number(exchangeRate) !== 1 || certainty !== 'confirmed' || allowOverpaymentCredit
      || metadata?.isRefund || metadata?.allowCrossShopConsolidated || (direction && direction !== 'out'))) {
      throw createLinkError(422, 'Chọn khoản chi đã xác nhận và số tiền nguyên dương bằng đồng Việt Nam.');
    }
    if (settlement && paymentSource) await lockInputInvoices(dbConn);
    const srcSnap = await loadEntitySnapshot(dbConn, sourceType, cleanSrcId);
    const tgtSnap = await loadEntitySnapshot(dbConn, targetType, cleanTgtId);
    if (!srcSnap) throw createLinkError(404, `Khong tim thay chung tu nguon ${sourceType}:${cleanSrcId}`, 'SOURCE_NOT_FOUND');
    if (!tgtSnap) throw createLinkError(404, `Khong tim thay chung tu dich ${targetType}:${cleanTgtId}`, 'TARGET_NOT_FOUND');

    if (settlement && paymentSource && (srcSnap.entityId !== cleanSrcId || (input && tgtSnap.entityId !== cleanTgtId))) {
      throw createLinkError(422, 'Vui lòng chọn đúng mã định danh của chứng từ.');
    }
    const inputInvoice = settlement && paymentSource && srcSnap.direction === 'out'
      ? await validatePaymentSource(dbConn, srcSnap, tgtSnap, amtInt) : null;
    if (input && !inputInvoice) throw createLinkError(422, 'Chỉ chọn khoản chi.');
    const resolvedCompanyId = String(companyId || srcSnap.companyId || tgtSnap.companyId || '').trim();
    if (srcSnap.companyId && tgtSnap.companyId && srcSnap.companyId !== tgtSnap.companyId) {
      throw createLinkError(409, 'Khong the lien ket chung tu thuoc hai phap nhan / cong ty khac nhau', 'CROSS_COMPANY_FORBIDDEN', {
        sourceCompanyId: srcSnap.companyId,
        targetCompanyId: tgtSnap.companyId,
      });
    }
    if (companyId && ((srcSnap.companyId && srcSnap.companyId !== companyId) || (tgtSnap.companyId && tgtSnap.companyId !== companyId))) {
      throw createLinkError(409, 'Chung tu khong thuoc phap nhan dang thao tac', 'COMPANY_SCOPE_MISMATCH');
    }

    const allowMultiShopNetting = ['marketplace_netting', 'bank_to_cash_sync', 'gl_posting'].includes(linkType) || Boolean(metadata?.allowCrossShopConsolidated);
    if (!allowMultiShopNetting && srcSnap.shopId && tgtSnap.shopId && srcSnap.shopId !== tgtSnap.shopId) {
      throw createLinkError(409, 'Khong the lien ket chung tu thuoc hai shop khac nhau (chong chon nham shop)', 'CROSS_SHOP_FORBIDDEN', {
        sourceShopId: srcSnap.shopId,
        targetShopId: tgtSnap.shopId,
      });
    }
    const resolvedShopId = String(shopId || tgtSnap.shopId || srcSnap.shopId || '').trim();

    if (['payment_settlement', 'order_to_invoice'].includes(linkType) && !metadata?.isRefund) {
      if (srcSnap.direction !== 'internal' && tgtSnap.direction !== 'internal' && srcSnap.direction !== tgtSnap.direction) {
        throw createLinkError(409, 'Chieu chung tu Thu/Chi khong khop voi chieu Hoa don/Chung tu dich', 'DIRECTION_MISMATCH', {
          sourceDirection: srcSnap.direction,
          targetDirection: tgtSnap.direction,
        });
      }
    }

    // Check existing active link for idempotency
    const existingActive = await dbConn.prepare(`
      SELECT * FROM document_links
      WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ? AND link_type = ? AND status = 'active'
      LIMIT 1
    `).get(sourceType, cleanSrcId, targetType, cleanTgtId, linkType);

    if (existingActive) {
      if (toVndInt(existingActive.allocated_amount) === amtInt) {
        return { created: false, idempotent: true, link: normalizeLinkRow(existingActive) };
      }
    }

    if (input && existingActive) throw createLinkError(409, 'Đã phân bổ khoản chi này. Gỡ liên kết trước khi thay đổi số tiền.');

    // Double-count & over-allocation guards for payment_settlement
    if (linkType === 'payment_settlement') {
      const targetLinks = await dbConn.prepare(`
        SELECT * FROM document_links
        WHERE target_type = ? AND target_id = ? AND link_type = 'payment_settlement' AND status = 'active'
      `).all(targetType, cleanTgtId);

      const cashIdsOnTarget = targetLinks.filter((l) => l.source_type === 'cash_transaction').map((l) => l.source_id);
      if (sourceType === 'cash_transaction') cashIdsOnTarget.push(cleanSrcId);
      const cashToBankMap = await loadCashToBankMap(dbConn, cashIdsOnTarget);

      if (sourceType === 'cash_transaction') {
        const pairedBank = cashToBankMap.get(cleanSrcId);
        if (pairedBank && targetLinks.some((l) => l.source_type === 'bank_transaction' && l.source_id === pairedBank)) {
          throw createLinkError(409, 'Giao dich ngan hang doi ung cua phieu thu/chi nay da duoc gan cho hoa don, chan cong trung so tien', 'DOUBLE_COUNT_BANK_CASH');
        }
      } else if (sourceType === 'bank_transaction') {
        const conflictingCash = targetLinks.find(
          (l) => l.source_type === 'cash_transaction' && cashToBankMap.get(l.source_id) === cleanSrcId,
        );
        if (conflictingCash) {
          throw createLinkError(409, 'Phieu thu/chi doi ung cua giao dich ngan hang nay da duoc gan cho hoa don, chan cong trung so tien', 'DOUBLE_COUNT_BANK_CASH');
        }
      }

      const otherTargetLinks = existingActive
        ? targetLinks.filter((l) => l.id !== existingActive.id)
        : targetLinks;
      const existingAllDedup = computeDeduplicatedSettledVnd(targetLinks, { cashToBankMap });
      const legacyUnlinkedPaid = targetType === 'finance_document'
        ? Math.max(0, toVndInt(tgtSnap.paidAmount) - existingAllDedup.settledVnd)
        : 0;
      const dedup = computeDeduplicatedSettledVnd(otherTargetLinks, { cashToBankMap });
      if (tgtSnap.amount > 0 && !allowOverpaymentCredit && (legacyUnlinkedPaid + dedup.settledVnd + amtInt) > tgtSnap.amount) {
        throw createLinkError(409, input ? 'Số tiền vượt phần còn lại của hóa đơn.' : `Tong tien phan bo (${legacyUnlinkedPaid + dedup.settledVnd + amtInt}) vuot qua gia tri chung tu dich (${tgtSnap.amount})`, 'TARGET_OVER_ALLOCATION', {
          targetAmount: tgtSnap.amount,
          alreadySettled: legacyUnlinkedPaid + dedup.settledVnd,
          requestedAmount: amtInt,
        });
      }

      if (srcSnap.amount > 0) {
        const srcLinks = await dbConn.prepare(`
          SELECT * FROM document_links
          WHERE source_type = ? AND source_id = ? AND link_type = 'payment_settlement' AND status = 'active'
        `).all(sourceType, cleanSrcId);
        const otherSrcLinks = existingActive ? srcLinks.filter((l) => l.id !== existingActive.id) : srcLinks;
        const usedFromSrc = otherSrcLinks.reduce((s, r) => s + toVndInt(r.allocated_amount), 0);
        if ((usedFromSrc + amtInt) > srcSnap.amount) {
          throw createLinkError(409, input ? 'Số tiền vượt phần còn lại của khoản chi.' : `Tong tien phan bo tu nguon (${usedFromSrc + amtInt}) vuot qua so tien chung tu nguon (${srcSnap.amount})`, 'SOURCE_OVER_ALLOCATION', {
            sourceAmount: srcSnap.amount,
            alreadyAllocated: usedFromSrc,
            requestedAmount: amtInt,
          });
        }
      }
    }

    const now = new Date().toISOString();
    const resolvedDir = direction || (srcSnap.direction === 'out' || tgtSnap.direction === 'out' ? 'out' : srcSnap.direction === 'in' || tgtSnap.direction === 'in' ? 'in' : 'internal');
    let savedId = existingActive?.id || randomUUID();
    let version = existingActive ? Number(existingActive.version || 1) + 1 : 1;

    if (existingActive) {
      await dbConn.prepare(`
        UPDATE document_links
        SET company_id = ?, shop_id = ?, direction = ?, allocated_amount = ?, currency = ?,
            exchange_rate = ?, certainty = ?, match_rule = ?, version = ?, note = ?,
            metadata_json = ?, confirmed_by = ?, confirmed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        resolvedCompanyId,
        resolvedShopId,
        resolvedDir,
        amtInt,
        String(currency || 'VND').toUpperCase(),
        Number(exchangeRate || 1),
        certainty || 'confirmed',
        String(matchRule || 'manual_confirm'),
        version,
        String(note || ''),
        JSON.stringify(metadata || {}),
        String(actorId || 'system'),
        now,
        now,
        savedId,
      );
    } else {
      await dbConn.prepare(`
        INSERT INTO document_links (
          id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
          link_type, allocated_amount, currency, exchange_rate, certainty, status, match_rule,
          version, note, metadata_json, confirmed_by, confirmed_at, unlinked_by, unlinked_at,
          unlink_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, '', '', '', ?, ?)
      `).run(
        savedId,
        resolvedCompanyId,
        resolvedShopId,
        resolvedDir,
        sourceType,
        cleanSrcId,
        targetType,
        cleanTgtId,
        linkType,
        amtInt,
        String(currency || 'VND').toUpperCase(),
        Number(exchangeRate || 1),
        certainty || 'confirmed',
        String(matchRule || 'manual_confirm'),
        version,
        String(note || ''),
        JSON.stringify(metadata || {}),
        String(actorId || 'system'),
        now,
        now,
        now,
      );
    }

    if (inputInvoice) await refreshInputSettlement(dbConn, inputInvoice, now);
    // Sync B4 no-invoice flag from linked purchase doc onto cash voucher & GL so UI direct links never drop CIT B4 status
    if (linkType === 'purchase_order_settlement' && ((sourceType === 'cash_transaction' && targetType === 'finance_document') || (sourceType === 'finance_document' && targetType === 'cash_transaction'))) {
      const cashId = sourceType === 'cash_transaction' ? cleanSrcId : cleanTgtId;
      const docId = sourceType === 'finance_document' ? cleanSrcId : cleanTgtId;
      const metaRow = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_document_terms' AND record_key = ? LIMIT 1").get(docId).catch(() => null);
      const docTerms = metaRow ? safeJsonParse(metaRow.payload_json, {})?.terms : null;
      if (docTerms && (docTerms.citNonDeductible === true || String(docTerms.invoiceMode || '') === 'without_invoice')) {
        const cashRow = await dbConn.prepare('SELECT id, note, purchase_purpose, status FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(cashId).catch(() => null);
        if (cashRow && cashRow.status !== 'Đã hủy') {
          const b4Tag = '[Không có HĐĐT / CCCD - Loại trừ thuế TNDN B4, không khấu trừ GTGT]';
          const curNote = String(cashRow.note || '').trim();
          const nextNote = curNote.includes('B4') ? curNote : `${curNote ? `${curNote} - ` : ''}${b4Tag}`;
          await dbConn.prepare("UPDATE finance_cash_transactions SET purchase_purpose = 'no_invoice_b4_non_deductible', note = ?, updated_at = ? WHERE id = ?")
            .run(nextNote, now, cashId).catch(() => {});
          const cashGls = await dbConn.prepare("SELECT id, payload_json FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key LIKE ?")
            .all(`cash-voucher:${cashId}%`).catch(() => []);
          for (const cg of cashGls) {
            const gp = safeJsonParse(cg.payload_json, null);
            if (!gp || gp.status === 'Đã hủy') continue;
            gp.citNonDeductible = true;
            gp.taxAdjustmentTag = 'B4_NON_DEDUCTIBLE';
            await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
              .run(JSON.stringify(gp), now, cg.id).catch(() => {});
          }
        }
      }
    }
    // Keep cached direct columns in sync when settling an e-invoice or updating bank_to_cash_sync
    if (targetType === 'tax_hub_einvoice' && linkType === 'payment_settlement') {
      if (sourceType === 'bank_transaction') {
        await dbConn.prepare("UPDATE tax_hub_einvoices SET bank_tx_id = ?, updated_at = ? WHERE id = ? AND (bank_tx_id IS NULL OR bank_tx_id = '')")
          .run(cleanSrcId, now, cleanTgtId);
      } else if (sourceType === 'cash_transaction') {
        await dbConn.prepare("UPDATE tax_hub_einvoices SET cash_transaction_id = ?, updated_at = ? WHERE id = ? AND (cash_transaction_id IS NULL OR cash_transaction_id = '')")
          .run(cleanSrcId, now, cleanTgtId);
      }
    }
    if (targetType === 'finance_document' && linkType === 'payment_settlement') {
      const targetLinksBefore = await dbConn.prepare(
        "SELECT * FROM document_links WHERE target_type = 'finance_document' AND target_id = ? AND link_type = 'payment_settlement' AND status = 'active'",
      ).all(cleanTgtId);
      const cashIdsAll = targetLinksBefore.filter((l) => l.source_type === 'cash_transaction').map((l) => l.source_id);
      const cashToBankNow = await loadCashToBankMap(dbConn, cashIdsAll);
      const dedupNow = computeDeduplicatedSettledVnd(targetLinksBefore, { cashToBankMap: cashToBankNow });
      // Preserve any unlinked legacy paid_amount that existed prior to this confirmLink call
      const prevPaid = toVndInt(tgtSnap.paidAmount);
      const addedDelta = existingActive ? Math.max(0, amtInt - toVndInt(existingActive.allocated_amount)) : amtInt;
      const candidatePaid = prevPaid > dedupNow.settledVnd ? (prevPaid + addedDelta) : dedupNow.settledVnd;
      const newPaid = Math.min(tgtSnap.amount, Math.max(0, Math.max(dedupNow.settledVnd, candidatePaid)));
      const newStatus = newPaid >= tgtSnap.amount && tgtSnap.amount > 0 ? 'Đã thanh toán' : newPaid > 0 ? 'Thanh toán một phần' : 'Chờ thanh toán';
      await dbConn.prepare('UPDATE finance_documents SET paid_amount = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(newPaid, newStatus, now, cleanTgtId);
    }

    const safeActorId = actorId && actorId !== 'system' ? String(actorId) : null;
    await dbConn.prepare(
      'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      randomUUID(),
      safeActorId,
      'document_link.confirmed',
      targetType,
      cleanTgtId,
      JSON.stringify({ linkId: savedId, sourceType, sourceId: cleanSrcId, linkType, allocatedAmount: amtInt, matchRule }),
      now,
    );

    const saved = await dbConn.prepare('SELECT * FROM document_links WHERE id = ?').get(savedId);
    const normalized = normalizeLinkRow(saved);

    await emitDomainEvent(dbConn, {
      eventType: 'document_link.confirmed',
      entityType: targetType,
      entityId: cleanTgtId,
      companyId: resolvedCompanyId,
      shopId: resolvedShopId,
      affectedModules: ['einvoices', 'cash', 'bank', 'receivables', 'payables', 'ledger', 'overviews', 'alerts'],
      payload: {
        linkId: savedId,
        sourceType,
        sourceId: cleanSrcId,
        targetType,
        targetId: cleanTgtId,
        linkType,
        allocatedAmount: amtInt,
      },
      idempotencyKey: idempotencyKey ? `${idempotencyKey}:v${version}` : '',
      actorId,
    });

    return { created: !existingActive, idempotent: false, link: normalized };
  });
}

export async function unlinkWithAudit(dbConn = db, { linkId, reason, actorId = 'system' } = {}) {
  const cleanId = String(linkId || '').trim();
  const cleanReason = String(reason || '').trim();
  if (!cleanId) throw createLinkError(400, 'Thieu ma lien ket can go', 'MISSING_LINK_ID');
  if (cleanReason.length < 3) {
    throw createLinkError(400, 'Bat buoc nhap ly do go lien ket (toi thieu 3 ky tu)', 'UNLINK_REASON_REQUIRED');
  }

  return dbConn.transaction(async () => {
    await lockInputInvoices(dbConn);
    const existing = await dbConn.prepare('SELECT * FROM document_links WHERE id = ? LIMIT 1').get(cleanId);
    if (!existing) throw createLinkError(404, 'Khong tim thay lien ket', 'LINK_NOT_FOUND');
    if (existing.status !== 'active') {
      return { unlinked: false, alreadyUnlinked: true, link: normalizeLinkRow(existing) };
    }

    const inputInvoice = existing.target_type === 'finance_input_einvoice' && existing.link_type === 'payment_settlement'
      ? await editableInputInvoice(dbConn, existing.target_id) : null;
    const now = new Date().toISOString();
    const nextVersion = Number(existing.version || 1) + 1;
    await dbConn.prepare(`
      UPDATE document_links
      SET status = 'unlinked', unlinked_by = ?, unlinked_at = ?, unlink_reason = ?, version = ?, updated_at = ?
      WHERE id = ?
    `).run(String(actorId || 'system'), now, cleanReason, nextVersion, now, cleanId);

    if (inputInvoice) await refreshInputSettlement(dbConn, inputInvoice, now);
    if (existing.target_type === 'tax_hub_einvoice' && existing.link_type === 'payment_settlement') {
      if (existing.source_type === 'bank_transaction') {
        await dbConn.prepare("UPDATE tax_hub_einvoices SET bank_tx_id = '', updated_at = ? WHERE id = ? AND bank_tx_id = ?")
          .run(now, existing.target_id, existing.source_id);
      } else if (existing.source_type === 'cash_transaction') {
        await dbConn.prepare("UPDATE tax_hub_einvoices SET cash_transaction_id = '', updated_at = ? WHERE id = ? AND cash_transaction_id = ?")
          .run(now, existing.target_id, existing.source_id);
      }
    }

    if (existing.target_type === 'finance_document' && existing.link_type === 'payment_settlement') {
      const docRow = await dbConn.prepare('SELECT amount, paid_amount FROM finance_documents WHERE id = ?').get(existing.target_id);
      if (docRow) {
        const remainingLinks = await dbConn.prepare(
          "SELECT * FROM document_links WHERE target_type = 'finance_document' AND target_id = ? AND link_type = 'payment_settlement' AND status = 'active'",
        ).all(existing.target_id);
        const beforeLinks = [...remainingLinks, { ...existing, status: 'active' }];
        const cashIdsBefore = beforeLinks.filter((l) => l.source_type === 'cash_transaction').map((l) => l.source_id);
        const cashToBankNow = await loadCashToBankMap(dbConn, cashIdsBefore);
        const dedupBefore = computeDeduplicatedSettledVnd(beforeLinks, { cashToBankMap: cashToBankNow });
        const dedupAfter = computeDeduplicatedSettledVnd(remainingLinks, { cashToBankMap: cashToBankNow });
        const releasedVnd = Math.max(0, dedupBefore.settledVnd - dedupAfter.settledVnd);
        const docAmt = toVndInt(docRow.amount);
        const newPaid = Math.min(docAmt, Math.max(dedupAfter.settledVnd, Math.max(0, toVndInt(docRow.paid_amount) - releasedVnd)));
        const newStatus = newPaid >= docAmt && docAmt > 0 ? 'Đã thanh toán' : newPaid > 0 ? 'Thanh toán một phần' : 'Chờ thanh toán';
        await dbConn.prepare('UPDATE finance_documents SET paid_amount = ?, status = ?, updated_at = ? WHERE id = ?')
          .run(newPaid, newStatus, now, existing.target_id);
      }
    }

    const safeUnlinkActorId = actorId && actorId !== 'system' ? String(actorId) : null;
    await dbConn.prepare(
      'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      randomUUID(),
      safeUnlinkActorId,
      'document_link.unlinked',
      existing.target_type,
      existing.target_id,
      JSON.stringify({ linkId: cleanId, reason: cleanReason, sourceType: existing.source_type, sourceId: existing.source_id }),
      now,
    );

    const updated = await dbConn.prepare('SELECT * FROM document_links WHERE id = ?').get(cleanId);
    const normalized = normalizeLinkRow(updated);

    await emitDomainEvent(dbConn, {
      eventType: 'document_link.unlinked',
      entityType: existing.target_type,
      entityId: existing.target_id,
      companyId: existing.company_id || '',
      shopId: existing.shop_id || '',
      affectedModules: ['einvoices', 'cash', 'bank', 'receivables', 'payables', 'ledger', 'overviews', 'alerts'],
      payload: {
        linkId: cleanId,
        reason: cleanReason,
        sourceType: existing.source_type,
        sourceId: existing.source_id,
        targetType: existing.target_type,
        targetId: existing.target_id,
      },
      actorId,
    });

    return { unlinked: true, link: normalized };
  });
}

function activePosting(entry) {
  return entry && typeof entry === 'object' && !Array.isArray(entry) && Object.keys(entry).length > 0
    && (!entry.status || ['Đã ghi sổ cái', 'posted'].includes(entry.status))
    && !entry.reversed && !entry.reversedByEntryKey && !entry.reversesEntryKey
    && entry.sourceModule !== 'journal_reversal';
}

export function invoicePostingReferences(type, id, links, ledgerKey) {
  const refs = new Set(ledgerKey ? [ledgerKey] : []);
  for (const link of links) {
    if (link.link_type !== 'gl_posting' || link.status !== 'active') continue;
    if (link.source_type === type && link.source_id === id && link.target_type === 'tax_hub_gl_entry') refs.add(link.target_id);
    if (link.target_type === type && link.target_id === id && link.source_type === 'tax_hub_gl_entry') refs.add(link.source_id);
  }
  return [...refs];
}

export function eventPostingKey(id, status, event) {
  if (!event || !hasIssuedInvoiceStatus(status) || (event.einvoice_id && event.einvoice_id !== id)) return '';
  return event.ledger_entry_key || '';
}

// Cùng tiêu chí cho danh sách và chi tiết. Chỉ dùng mã chứng từ khi không có định danh nguồn.
export function indexInvoicePostings(rows) {
  const byKey = new Map();
  const byId = new Map();
  const byCode = new Map();
  function append(index, key, row) {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row);
  }
  for (const row of rows) {
    const entry = safeJsonParse(row.payload_json, null);
    if (!row.record_key || !activePosting(entry)) continue;
    const owners = new Set();
    for (const value of [row.record_key, entry.sourceKey, entry.sourceReference]) {
      const match = /^(?:einvoice|tax_hub_einvoice|finance_einvoice):([^:]+)(?::|$)/i.exec(String(value || '').trim());
      if (match) owners.add(match[1]);
    }
    if (entry.einvoiceId) owners.add(String(entry.einvoiceId).trim());
    if (owners.size > 1) continue;
    const owner = [...owners][0];
    const ref = String(entry.sourceReference || '').trim();
    const code = String(entry.documentCode || entry.voucherCode || '').trim().toLowerCase();
    const item = { row, entry, owner };
    byKey.set(row.record_key, item);
    if (row.id) byKey.set(row.id, item);
    if (owner || ref) append(byId, owner || ref, item);
    else if (code && entry.status && !entry.sourceKey) append(byCode, code, item);
  }
  return (id, refs = [], code = '') => {
    const matches = new Set();
    for (const key of refs) {
      const item = byKey.get(key);
      if (item && (!item.owner || item.owner === id)) matches.add(item);
    }
    for (const item of byId.get(id) || []) matches.add(item);
    return matches.size ? [...matches] : byCode.get(code.toLowerCase()) || [];
  };
}

export async function getEntityLinks(dbConn = db, {
  entityType,
  entityId,
  includeUnlinked = false,
  includeChain = true,
} = {}) {
  const cleanType = String(entityType || '').trim();
  let cleanId = String(entityId || '').trim();
  if (!cleanType || !cleanId) {
    throw createLinkError(400, 'Thieu entityType hoac entityId');
  }

  const rootSnapshot = await loadEntitySnapshot(dbConn, cleanType, cleanId);
  if (!rootSnapshot) {
    return {
      exists: false,
      entity: null,
      links: [],
      inboundLinks: [],
      outboundLinks: [],
      glEntries: [],
      replacementChain: [],
      summary: {
        status: 'missing_source',
        paymentDetermination: 'unknown',
        paymentDeterminationLabel: 'Chua tim thay chung tu goc',
        totalAmountVnd: null,
        settledAmountVnd: null,
        remainingOpenVnd: null,
        isPostedToGl: false,
      },
    };
  }

  const isInvoice = ['tax_hub_einvoice', 'finance_einvoice'].includes(cleanType);
  if (isInvoice) cleanId = rootSnapshot.entityId;
  const statusCond = includeUnlinked ? '' : "AND status = 'active'";
  const rawLinks = await dbConn.prepare(`
    SELECT * FROM document_links
    WHERE ((source_type = ? AND source_id = ?) OR (target_type = ? AND target_id = ?))
    ${statusCond}
    ORDER BY created_at DESC
  `).all(cleanType, cleanId, cleanType, cleanId);

  const normalizedLinks = rawLinks.map(normalizeLinkRow);
  const peerCache = new Map();
  const resolvePeer = async (type, id) => {
    const k = `${type}:${id}`;
    if (peerCache.has(k)) return peerCache.get(k);
    const snap = await loadEntitySnapshot(dbConn, type, id);
    peerCache.set(k, snap);
    return snap;
  };

  for (const l of normalizedLinks) {
    const isOutbound = l.sourceType === cleanType && l.sourceId === cleanId;
    l.relationDirection = isOutbound ? 'outbound' : 'inbound';
    const peerType = isOutbound ? l.targetType : l.sourceType;
    const peerId = isOutbound ? l.targetId : l.sourceId;
    l.peer = await resolvePeer(peerType, peerId);
  }

  // Enrich GL entries from finance_general_ledger
  const glEntries = [];
  if (isInvoice) {
    const synced = cleanType === 'tax_hub_einvoice';
    const event = synced ? await dbConn.prepare(`
      SELECT e.einvoice_id, e.ledger_entry_key FROM tax_hub_events e
      JOIN tax_hub_einvoices i ON i.event_id = e.id OR e.einvoice_id = i.id
      WHERE i.id = ? ORDER BY CASE WHEN i.event_id = e.id THEN 0 ELSE 1 END LIMIT 1
    `).get(cleanId) : null;
    const key = synced ? eventPostingKey(cleanId, rootSnapshot.status, event) : rootSnapshot.ledgerEntryKey;
    const refs = invoicePostingReferences(cleanType, cleanId, rawLinks, key);
    const code = rootSnapshot.invoiceNumber && (!synced || hasIssuedInvoiceStatus(rootSnapshot.status)) ? rootSnapshot.code : '';
    const filters = ['record_key LIKE ?', 'payload_json LIKE ?'];
    const args = [`%${cleanId}%`, `%${cleanId}%`];
    if (code) {
      filters.push('LOWER(payload_json) LIKE ?');
      args.push(`%${code.toLowerCase()}%`);
    }
    if (refs.length) {
      const placeholders = refs.map(() => '?').join(',');
      filters.push(`record_key IN (${placeholders})`, `id IN (${placeholders})`);
      args.push(...refs, ...refs);
    }
    const glRows = await dbConn.prepare(
      `SELECT id, record_key, payload_json, created_at FROM collection_records WHERE scope = 'finance_general_ledger' AND (${filters.join(' OR ')})`,
    ).all(...args);
    for (const { row: r, entry: p } of indexInvoicePostings(glRows)(cleanId, refs, code)) {
      glEntries.push({
        recordKey: r.record_key,
        documentCode: p.documentCode || '',
        postingDate: p.entryDate || p.postingDate || p.documentDate || String(r.created_at || '').slice(0, 10),
        debitAccount: p.debitAccount || '',
        creditAccount: p.creditAccount || '',
        amount: toVndInt(p.amount),
        description: p.description || '',
        sourceKey: p.sourceKey || r.record_key,
      });
    }
  }

  // Trace replacement / adjustment chain for tax_hub_einvoice (upstream parent & downstream replacements)
  const replacementChain = [];
  if (includeChain && cleanType === 'tax_hub_einvoice') {
    const visited = new Set([cleanId]);
    let curId = rootSnapshot.parentId;
    while (curId && !visited.has(curId)) {
      visited.add(curId);
      const pRow = await dbConn.prepare('SELECT id, invoice_series, invoice_number, reference_code, status, total_amount, issued_date, parent_einvoice_id, adjustment_type FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(curId);
      if (!pRow) break;
      replacementChain.unshift({
        role: 'parent',
        id: pRow.id,
        invoiceSeries: pRow.invoice_series || '',
        invoiceNumber: pRow.invoice_number || '',
        referenceCode: pRow.reference_code || '',
        status: pRow.status || '',
        totalAmount: toVndInt(pRow.total_amount),
        issuedDate: pRow.issued_date || '',
        adjustmentType: pRow.adjustment_type || '',
      });
      curId = pRow.parent_einvoice_id;
    }
    const children = await dbConn.prepare(
      'SELECT id, invoice_series, invoice_number, reference_code, status, total_amount, issued_date, adjustment_type FROM tax_hub_einvoices WHERE parent_einvoice_id = ? ORDER BY created_at ASC',
    ).all(cleanId);
    for (const c of children) {
      replacementChain.push({
        role: 'child',
        id: c.id,
        invoiceSeries: c.invoice_series || '',
        invoiceNumber: c.invoice_number || '',
        referenceCode: c.reference_code || '',
        status: c.status || '',
        totalAmount: toVndInt(c.total_amount),
        issuedDate: c.issued_date || '',
        adjustmentType: c.adjustment_type || '',
      });
    }
  }

  const settlementLinks = rawLinks.filter((l) => l.status === 'active' && l.link_type === 'payment_settlement' && l.target_type === cleanType && l.target_id === cleanId);
  const cashToBankMap = await loadCashToBankMap(
    dbConn,
    settlementLinks.filter((l) => l.source_type === 'cash_transaction').map((l) => l.source_id),
  );
  const dedup = computeDeduplicatedSettledVnd(settlementLinks, { cashToBankMap });

  const hasNetting = normalizedLinks.some((l) => l.status === 'active' && l.linkType === 'marketplace_netting');
  const hasCashOrBankLegacy = Boolean(rootSnapshot.bankTxId || rootSnapshot.cashTransactionId);
  const settledAmountVnd = dedup.settledVnd;
  const totalAmountVnd = toVndInt(rootSnapshot.amount);
  const remainingOpenVnd = Math.max(0, totalAmountVnd - settledAmountVnd);

  let paymentDetermination = 'undetermined';
  let paymentDeterminationLabel = 'Chưa xác định cách thanh toán';
  if (hasNetting) {
    paymentDetermination = 'netted_settlement';
    paymentDeterminationLabel = 'Đã đối trừ / cấn trừ công nợ sàn';
  } else if (settledAmountVnd > 0 && settledAmountVnd >= totalAmountVnd && totalAmountVnd > 0) {
    paymentDetermination = 'paid';
    paymentDeterminationLabel = 'Đã gắn chứng từ thanh toán đầy đủ';
  } else if (settledAmountVnd > 0) {
    paymentDetermination = 'partially_paid';
    paymentDeterminationLabel = 'Thanh toán một phần qua liên kết';
  } else if (hasCashOrBankLegacy) {
    paymentDetermination = 'linked_legacy';
    paymentDeterminationLabel = 'Đã liên kết giao dịch ngân hàng hoặc sổ quỹ';
  }

  if (cleanType === 'finance_einvoice') rootSnapshot.ledgerEntryKey = glEntries[0]?.recordKey || '';
  const isPostedToGl = isInvoice
    ? glEntries.length > 0
    : normalizedLinks.some((l) => l.status === 'active' && l.linkType === 'gl_posting');

  return {
    exists: true,
    entity: rootSnapshot,
    links: normalizedLinks,
    inboundLinks: normalizedLinks.filter((l) => l.relationDirection === 'inbound'),
    outboundLinks: normalizedLinks.filter((l) => l.relationDirection === 'outbound'),
    glEntries,
    replacementChain,
    summary: {
      status: 'ok',
      paymentDetermination,
      paymentDeterminationLabel,
      totalAmountVnd,
      settledAmountVnd,
      remainingOpenVnd,
      deduplicatedBankCashPairs: dedup.deduplicatedBankCashPairs,
      isPostedToGl,
      glEntryCount: glEntries.length,
    },
  };
}

function stripReplacementSuffix(code) {
  return String(code || '').trim().toUpperCase().replace(/-(TT|DC)\d+$/i, '');
}

function daysBetweenIso(d1, d2) {
  if (!d1 || !d2) return 9999;
  const t1 = Date.parse(String(d1).slice(0, 10));
  const t2 = Date.parse(String(d2).slice(0, 10));
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
  return Math.abs(Math.round((t1 - t2) / (1000 * 60 * 60 * 24)));
}

export async function suggestLinks(dbConn = db, {
  sourceType,
  sourceId,
  companyId = '',
  shopId = '',
} = {}) {
  const snap = await loadEntitySnapshot(dbConn, sourceType, sourceId);
  if (!snap) {
    return { entity: null, candidates: [], rejectedCrossScopeCount: 0 };
  }

  const scopeCompany = String(companyId || snap.companyId || '').trim();
  const scopeShop = String(shopId || snap.shopId || '').trim();
  const candidates = [];
  let rejectedCrossScopeCount = 0;

  const isCompatibleScope = (candCompany, candShop, { strictShop = true } = {}) => {
    if (scopeCompany && candCompany && scopeCompany !== candCompany) {
      rejectedCrossScopeCount += 1;
      return false;
    }
    if (strictShop && scopeShop && candShop && scopeShop !== candShop) {
      rejectedCrossScopeCount += 1;
      return false;
    }
    return true;
  };

  if (sourceType === 'tax_hub_einvoice' || sourceType === 'finance_einvoice') {
    const bankRows = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions ORDER BY transaction_date DESC LIMIT 300').all();
    const cashRows = await dbConn.prepare('SELECT * FROM finance_cash_transactions ORDER BY transaction_date DESC LIMIT 300').all();
    const invRefUpper = String(snap.referenceCode || '').trim().toUpperCase();
    const invExtUpper = String(snap.externalId || '').trim().toUpperCase();
    const invNum = String(snap.invoiceNumber || '').trim();
    const sameAmountBanks = [];

    for (const b of bankRows) {
      if (b.transfer_type !== 'in') continue;
      if (!isCompatibleScope(b.company_id, b.shop_id)) continue;
      const bPay = String(b.payment_code || '').trim().toUpperCase();
      const bRef = String(b.reference_code || '').trim().toUpperCase();
      const bContent = String(b.content || '').trim().toUpperCase();
      const exactRef = (invRefUpper && (bPay === invRefUpper || bRef === invRefUpper || bContent.includes(invRefUpper)))
        || (invExtUpper && (bPay === invExtUpper || bRef === invExtUpper));
      if (exactRef) {
        candidates.push({
          candidateType: 'bank_transaction',
          candidateId: b.id,
          linkType: 'payment_settlement',
          certainty: 'suggested',
          matchRule: 'exact_reference_or_payment_code',
          requiresUserConfirmation: true,
          allocatedAmount: Math.min(snap.amount, toVndInt(b.amount)),
          label: `GDNH ${b.reference_code || b.provider_tx_id} (${b.bank_brand || b.provider})`,
          date: String(b.transaction_date || '').slice(0, 10),
          amount: toVndInt(b.amount),
          companyId: b.company_id || '',
          shopId: b.shop_id || '',
        });
        continue;
      }
      if (snap.amount > 0 && toVndInt(b.amount) === snap.amount && daysBetweenIso(snap.date, b.transaction_date) <= 5) {
        sameAmountBanks.push(b);
      }
    }

    for (const b of sameAmountBanks) {
      candidates.push({
        candidateType: 'bank_transaction',
        candidateId: b.id,
        linkType: 'payment_settlement',
        certainty: 'unverified',
        matchRule: 'amount_date_near_requires_confirm',
        requiresUserConfirmation: true,
        ambiguousCount: sameAmountBanks.length,
        allocatedAmount: snap.amount,
        label: `GDNH cung so tien (${b.reference_code || b.id})`,
        date: String(b.transaction_date || '').slice(0, 10),
        amount: toVndInt(b.amount),
        companyId: b.company_id || '',
        shopId: b.shop_id || '',
      });
    }

    for (const c of cashRows) {
      if (c.transaction_type !== 'Thu' || c.status === 'Đã hủy') continue;
      if (!isCompatibleScope(c.company_id, c.shop_id)) continue;
      const cRef = String(c.reference || '').trim().toUpperCase();
      const cSrc = String(c.source_document || '').trim().toUpperCase();
      const exactRef = (invRefUpper && (cRef === invRefUpper || cSrc === invRefUpper))
        || (invNum && (cRef === invNum.toUpperCase() || cSrc.includes(`EINV:${invNum.toUpperCase()}`)));
      if (exactRef) {
        candidates.push({
          candidateType: 'cash_transaction',
          candidateId: c.id,
          linkType: 'payment_settlement',
          certainty: 'suggested',
          matchRule: 'exact_cash_reference',
          requiresUserConfirmation: true,
          allocatedAmount: Math.min(snap.amount, toVndInt(c.amount)),
          label: `${c.code} - ${c.counterparty || c.category}`,
          date: c.transaction_date,
          amount: toVndInt(c.amount),
          companyId: c.company_id || '',
          shopId: c.shop_id || '',
        });
      }
    }
  } else if (sourceType === 'bank_transaction' || sourceType === 'cash_transaction') {
    const einvs = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE status IN (?, ?, ?) ORDER BY issued_date DESC LIMIT 400')
      .all('issued', 'draft', 'adjusted');
    const srcPay = String(snap.paymentCode || '').trim().toUpperCase();
    const srcRef = String(snap.referenceCode || '').trim().toUpperCase();
    for (const inv of einvs) {
      if (snap.direction !== 'in') continue;
      if (!isCompatibleScope(inv.company_id, inv.shop_id)) continue;
      const invRef = String(inv.reference_code || '').trim().toUpperCase();
      const invExt = String(inv.external_id || '').trim().toUpperCase();
      const exact = (srcPay && (srcPay === invRef || srcPay === invExt))
        || (srcRef && (srcRef === invRef || srcRef === invExt));
      if (exact) {
        candidates.push({
          candidateType: 'tax_hub_einvoice',
          candidateId: inv.id,
          linkType: 'payment_settlement',
          certainty: 'suggested',
          matchRule: 'exact_reference_or_payment_code',
          requiresUserConfirmation: true,
          allocatedAmount: Math.min(snap.amount, toVndInt(inv.total_amount)),
          label: `HD ${inv.invoice_series || ''}${inv.invoice_number || inv.reference_code}`,
          date: inv.issued_date || '',
          amount: toVndInt(inv.total_amount),
          companyId: inv.company_id || '',
          shopId: inv.shop_id || '',
        });
      }
    }
  }

  return {
    entity: snap,
    candidates,
    rejectedCrossScopeCount,
  };
}

export async function rollbackBackfillBatch(dbConn = db, batchId, actorId = 'system') {
  const cleanBatch = String(batchId || '').trim();
  if (!cleanBatch) throw createLinkError(400, 'Thieu batchId de hoan tac');
  return dbConn.transaction(async () => {
    const rows = await dbConn.prepare(
      "SELECT * FROM document_links WHERE status = 'active' AND metadata_json LIKE ?",
    ).all(`%"backfillBatchId":"${cleanBatch}"%`);
    const now = new Date().toISOString();
    for (const row of rows) {
      await dbConn.prepare(
        "UPDATE document_links SET status = 'superseded', unlinked_by = ?, unlinked_at = ?, unlink_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
      ).run(String(actorId || 'system'), now, `Rollback backfill ${cleanBatch}`, now, row.id);
    }
    if (rows.length > 0) {
      await emitDomainEvent(dbConn, {
        eventType: 'document_link.backfill_rolled_back',
        entityType: 'tax_hub_einvoice',
        entityId: rows[0].target_id,
        affectedModules: ['einvoices', 'cash', 'bank', 'overviews'],
        payload: { batchId: cleanBatch, revertedCount: rows.length },
        actorId,
      });
    }
    return { batchId: cleanBatch, revertedCount: rows.length };
  });
}

export async function runHistoricalLinkAuditAndBackfill(dbConn = db, {
  dryRun = true,
  batchId = '',
  companyId = '',
  actorId = 'system',
} = {}) {
  const resolvedBatchId = String(batchId || `bf-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}`).trim();

  const [einvoices, cashRows, bankRows, glRows, activeLinks] = await Promise.all([
    dbConn.prepare('SELECT * FROM tax_hub_einvoices').all(),
    dbConn.prepare('SELECT * FROM finance_cash_transactions').all(),
    dbConn.prepare('SELECT * FROM tax_hub_bank_transactions').all(),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all(),
    dbConn.prepare("SELECT * FROM document_links WHERE status = 'active'").all(),
  ]);

  const activeSet = new Set(
    activeLinks.map((l) => `${l.source_type}:${l.source_id}=>${l.target_type}:${l.target_id}:${l.link_type}`),
  );
  const bankById = new Map(bankRows.map((b) => [b.id, b]));
  const cashById = new Map(cashRows.map((c) => [c.id, c]));
  const einvById = new Map(einvoices.map((e) => [e.id, e]));
  const glByEinvId = new Map();
  for (const r of glRows) {
    const m = /^einvoice:([^:]+):/i.exec(String(r.record_key || ''));
    if (m && activePosting(safeJsonParse(r.payload_json, null))) {
      const list = glByEinvId.get(m[1]) || [];
      list.push(r);
      glByEinvId.set(m[1], list);
    }
  }

  const actions = [];
  const anomalies = [];
  const stats = {
    totalEinvoicesScanned: einvoices.length,
    replacementChainsFound: 0,
    glPostingsFound: 0,
    explicitBankOrCashLinksFound: 0,
    bankCashSyncPairsFound: 0,
    undeterminedPaymentEinvoices: 0,
    ambiguousSkipped: 0,
    crossScopeAnomalies: 0,
    insertedCount: 0,
    skippedExistingCount: 0,
  };

  for (const c of cashRows) {
    if (companyId && c.company_id && c.company_id !== companyId) continue;
    const sd = String(c.source_document || '');
    if (sd.startsWith('bank-tx:')) {
      const bId = sd.slice('bank-tx:'.length);
      const bank = bankById.get(bId);
      if (!bank) continue;
      if (bank.company_id && c.company_id && bank.company_id !== c.company_id) {
        stats.crossScopeAnomalies += 1;
        anomalies.push({ kind: 'cross_company_bank_cash', cashId: c.id, bankTxId: bank.id });
        continue;
      }
      stats.bankCashSyncPairsFound += 1;
      actions.push({
        companyId: c.company_id || bank.company_id || '',
        shopId: c.shop_id || bank.shop_id || '',
        direction: c.transaction_type === 'Chi' ? 'out' : 'in',
        sourceType: 'bank_transaction',
        sourceId: bank.id,
        targetType: 'cash_transaction',
        targetId: c.id,
        linkType: 'bank_to_cash_sync',
        allocatedAmount: toVndInt(c.amount),
        matchRule: 'backfill_bank_tx_prefix',
      });
    }
  }

  for (const inv of einvoices) {
    if (companyId && inv.company_id && inv.company_id !== companyId) continue;

    if (inv.parent_einvoice_id && einvById.has(inv.parent_einvoice_id)) {
      stats.replacementChainsFound += 1;
      const isAdj = String(inv.adjustment_type || '').toLowerCase().includes('adjust') || String(inv.reference_code || '').includes('-DC');
      actions.push({
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        direction: 'internal',
        sourceType: 'tax_hub_einvoice',
        sourceId: inv.parent_einvoice_id,
        targetType: 'tax_hub_einvoice',
        targetId: inv.id,
        linkType: isAdj ? 'invoice_adjustment' : 'invoice_replacement',
        allocatedAmount: toVndInt(inv.total_amount),
        matchRule: 'backfill_parent_einvoice_id',
      });
    }

    const glMatches = glByEinvId.get(inv.id) || [];
    if (glMatches.length > 0) {
      stats.glPostingsFound += 1;
      const revGl = glMatches.find((g) => g.record_key.endsWith(':rev')) || glMatches[0];
      actions.push({
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        direction: 'internal',
        sourceType: 'tax_hub_einvoice',
        sourceId: inv.id,
        targetType: 'tax_hub_gl_entry',
        targetId: revGl.record_key,
        linkType: 'gl_posting',
        allocatedAmount: toVndInt(inv.total_amount),
        matchRule: 'backfill_gl_record_key',
      });
    }

    let hasPaymentProof = false;
    if (inv.bank_tx_id && bankById.has(inv.bank_tx_id)) {
      hasPaymentProof = true;
      stats.explicitBankOrCashLinksFound += 1;
      const bank = bankById.get(inv.bank_tx_id);
      if (bank.company_id && inv.company_id && bank.company_id !== inv.company_id) {
        stats.crossScopeAnomalies += 1;
        anomalies.push({ kind: 'cross_company_einv_bank', einvoiceId: inv.id, bankTxId: bank.id });
      } else {
        actions.push({
          companyId: inv.company_id || bank.company_id || '',
          shopId: inv.shop_id || bank.shop_id || '',
          direction: 'in',
          sourceType: 'bank_transaction',
          sourceId: bank.id,
          targetType: 'tax_hub_einvoice',
          targetId: inv.id,
          linkType: 'payment_settlement',
          allocatedAmount: Math.min(toVndInt(inv.total_amount), toVndInt(bank.amount)),
          matchRule: 'backfill_explicit_bank_tx_id',
        });
      }
    }
    if (inv.cash_transaction_id && cashById.has(inv.cash_transaction_id)) {
      hasPaymentProof = true;
      stats.explicitBankOrCashLinksFound += 1;
      const cash = cashById.get(inv.cash_transaction_id);
      if (cash.company_id && inv.company_id && cash.company_id !== inv.company_id) {
        stats.crossScopeAnomalies += 1;
        anomalies.push({ kind: 'cross_company_einv_cash', einvoiceId: inv.id, cashId: cash.id });
      } else {
        actions.push({
          companyId: inv.company_id || cash.company_id || '',
          shopId: inv.shop_id || cash.shop_id || '',
          direction: 'in',
          sourceType: 'cash_transaction',
          sourceId: cash.id,
          targetType: 'tax_hub_einvoice',
          targetId: inv.id,
          linkType: 'payment_settlement',
          allocatedAmount: Math.min(toVndInt(inv.total_amount), toVndInt(cash.amount)),
          matchRule: 'backfill_explicit_cash_id',
        });
      }
    }

    if (!hasPaymentProof && ['issued', 'adjusted'].includes(inv.status)) {
      stats.undeterminedPaymentEinvoices += 1;
      anomalies.push({
        kind: 'undetermined_payment',
        einvoiceId: inv.id,
        invoiceNumber: inv.invoice_number || '',
        referenceCode: inv.reference_code || '',
        totalAmount: toVndInt(inv.total_amount),
        parentEinvoiceId: inv.parent_einvoice_id || '',
        glPosted: glMatches.length > 0,
      });
    }
  }

  if (!dryRun && actions.length > 0) {
    await dbConn.transaction(async () => {
      const now = new Date().toISOString();
      for (const act of actions) {
        const key = `${act.sourceType}:${act.sourceId}=>${act.targetType}:${act.targetId}:${act.linkType}`;
        if (activeSet.has(key)) {
          stats.skippedExistingCount += 1;
          continue;
        }
        const id = randomUUID();
        await dbConn.prepare(`
          INSERT INTO document_links (
            id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
            link_type, allocated_amount, currency, exchange_rate, certainty, status, match_rule,
            version, note, metadata_json, confirmed_by, confirmed_at, unlinked_by, unlinked_at,
            unlink_reason, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VND', 1, 'confirmed', 'active', ?, 1, '', ?, ?, ?, '', '', '', ?, ?)
        `).run(
          id,
          act.companyId,
          act.shopId,
          act.direction,
          act.sourceType,
          act.sourceId,
          act.targetType,
          act.targetId,
          act.linkType,
          act.allocatedAmount,
          act.matchRule,
          JSON.stringify({ backfillBatchId: resolvedBatchId }),
          String(actorId || 'system'),
          now,
          now,
          now,
        );
        activeSet.add(key);
        stats.insertedCount += 1;
      }
    });
  }

  return {
    dryRun: Boolean(dryRun),
    batchId: resolvedBatchId,
    stats,
    plannedActionsCount: actions.length,
    anomalies,
  };
}
