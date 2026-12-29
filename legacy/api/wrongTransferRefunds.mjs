import { randomUUID } from 'node:crypto';
import { emitDomainEvent, safeJsonParse, toVndInt } from './documentLinksEngine.mjs';

export const WRONG_TRANSFER_REFUND_SCOPE = 'finance_wrong_transfer_refunds';

export function normalizeAsciiUpper(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDigitsOnly(value) {
  return String(value || '').replace(/\D+/g, '');
}

export function extractCounterpartyFromBankRaw(rawInput) {
  const raw = typeof rawInput === 'string' ? safeJsonParse(rawInput, {}) : (rawInput && typeof rawInput === 'object' ? rawInput : {});
  const accountNumber = String(
    raw.counterAccountNumber
    || raw.counterparty_account
    || raw.counterpartyAccount
    || raw.senderAccount
    || raw.corresponsiveAccount
    || raw.reciprocalAccount
    || raw.fromAccount
    || '',
  ).replace(/[\s.-]+/g, '').trim();
  const accountName = String(
    raw.counterAccountName
    || raw.counterparty_name
    || raw.counterpartyName
    || raw.senderName
    || raw.corresponsiveName
    || raw.reciprocalName
    || '',
  ).trim();
  const bankName = String(
    raw.counterBankName
    || raw.counterBankCode
    || raw.counterparty_bank
    || raw.counterpartyBank
    || raw.senderBank
    || raw.corresponsiveBankName
    || raw.reciprocalBankName
    || '',
  ).trim();
  return { accountNumber, accountName, bankName };
}

export function buildWrongTransferRefundMemo(referenceCode) {
  const cleanRef = normalizeAsciiUpper(referenceCode).replace(/\s+/g, '');
  return `Hoan tra chuyen nham ${cleanRef}`.trim().slice(0, 50);
}

function refundRecordKey({ bankRow, cashRow }) {
  if (bankRow?.id) return `bank:${bankRow.id}`;
  if (cashRow?.id) return `cash:${cashRow.id}`;
  return `ref:${randomUUID()}`;
}

async function resolveOwnerId(dbConn, preferredId = '') {
  if (preferredId) {
    const u = await dbConn.prepare('SELECT id FROM users WHERE id = ? LIMIT 1').get(preferredId).catch(() => null);
    if (u?.id) return u.id;
  }
  const adminUser = await dbConn.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get().catch(() => null);
  if (adminUser?.id) return adminUser.id;
  const anyUser = await dbConn.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get().catch(() => null);
  return anyUser?.id || '';
}

export async function listWrongTransferRefunds(dbConn) {
  const rows = await dbConn.prepare(
    'SELECT id, record_key, payload_json, created_at, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC',
  ).all(WRONG_TRANSFER_REFUND_SCOPE).catch(() => []);
  return rows.map((row) => {
    const p = safeJsonParse(row.payload_json, {});
    return { id: row.id, key: row.record_key, ...p, createdAt: p.createdAt || row.created_at, updatedAt: p.updatedAt || row.updated_at };
  });
}

export async function createOrUpdatePendingWrongTransferRefund(dbConn, {
  cashRow = null,
  bankRow = null,
  actorId = '',
  now = new Date().toISOString(),
  postOutCashFn = null,
}) {
  const resolvedBankRow = bankRow || (
    cashRow && String(cashRow.source_document || '').startsWith('bank-tx:')
      ? await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1')
        .get(String(cashRow.source_document).slice('bank-tx:'.length).trim()).catch(() => null)
      : null
  );
  const cp = extractCounterpartyFromBankRaw(resolvedBankRow?.raw_json);
  const sourceReferenceCode = String(
    resolvedBankRow?.reference_code
    || cashRow?.reference
    || cashRow?.code
    || resolvedBankRow?.id
    || '',
  ).trim().toUpperCase();
  const expectedAmount = toVndInt(resolvedBankRow?.amount || cashRow?.amount || 0);
  const sourceTxDate = String(resolvedBankRow?.transaction_date || cashRow?.transaction_date || now).slice(0, 10);
  const expectedMemo = buildWrongTransferRefundMemo(sourceReferenceCode);
  const key = refundRecordKey({ bankRow: resolvedBankRow, cashRow });

  const existing = await dbConn.prepare(
    'SELECT id, payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1',
  ).get(WRONG_TRANSFER_REFUND_SCOPE, key).catch(() => null);

  if (existing) {
    const prev = safeJsonParse(existing.payload_json, {});
    if (prev.status === 'confirmed_by_statement') {
      return { record: { id: existing.id, key, ...prev }, autoConfirmed: true, alreadyConfirmed: true };
    }
    const updated = {
      ...prev,
      sourceBankTxId: resolvedBankRow?.id || prev.sourceBankTxId || '',
      sourceCashId: cashRow?.id || prev.sourceCashId || '',
      sourceReferenceCode: sourceReferenceCode || prev.sourceReferenceCode || '',
      sourceTxDate: sourceTxDate || prev.sourceTxDate || '',
      expectedAmount: expectedAmount || prev.expectedAmount || 0,
      expectedAccountNumber: cp.accountNumber || prev.expectedAccountNumber || '',
      expectedAccountName: cp.accountName || prev.expectedAccountName || '',
      expectedBankName: cp.bankName || prev.expectedBankName || '',
      expectedMemo: expectedMemo || prev.expectedMemo || '',
      status: 'awaiting_bank_out',
      updatedAt: now,
    };
    await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(updated), now, existing.id);
    const matchRes = await tryAutoConfirmWrongTransferRefunds(dbConn, { refundKey: key, postOutCashFn, now });
    const latest = await dbConn.prepare('SELECT id, payload_json FROM collection_records WHERE id = ? LIMIT 1').get(existing.id).catch(() => null);
    const latestPayload = safeJsonParse(latest?.payload_json, updated);
    return { record: { id: existing.id, key, ...latestPayload }, autoConfirmed: matchRes.matchedCount > 0, alreadyConfirmed: false };
  }

  const ownerId = await resolveOwnerId(dbConn, actorId);
  const id = randomUUID();
  const payload = {
    sourceBankTxId: resolvedBankRow?.id || '',
    sourceCashId: cashRow?.id || '',
    sourceReferenceCode,
    sourceTxDate,
    expectedAmount,
    expectedAccountNumber: cp.accountNumber,
    expectedAccountName: cp.accountName,
    expectedBankName: cp.bankName,
    expectedMemo,
    status: 'awaiting_bank_out',
    matchedOutBankTxId: '',
    matchedOutRef: '',
    matchedOutDate: '',
    matchedOutAccount: '',
    verificationSource: '',
    confirmedAt: '',
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
  };
  await dbConn.prepare(
    'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, WRONG_TRANSFER_REFUND_SCOPE, key, ownerId, JSON.stringify(payload), now, now);

  const matchRes = await tryAutoConfirmWrongTransferRefunds(dbConn, { refundKey: key, postOutCashFn, now });
  const latest = await dbConn.prepare('SELECT id, payload_json FROM collection_records WHERE id = ? LIMIT 1').get(id).catch(() => null);
  const latestPayload = safeJsonParse(latest?.payload_json, payload);
  return { record: { id, key, ...latestPayload }, autoConfirmed: matchRes.matchedCount > 0, alreadyConfirmed: false };
}

function outTxMatchesPending(outTx, pending) {
  if (!outTx || String(outTx.transfer_type || '').toLowerCase() !== 'out') return false;
  const outAmt = toVndInt(outTx.amount);
  const expectedAmt = toVndInt(pending.expectedAmount);
  if (expectedAmt <= 0 || outAmt !== expectedAmt) return false;

  const outDate = String(outTx.transaction_date || '').slice(0, 10);
  const srcDate = String(pending.sourceTxDate || '').slice(0, 10);
  if (srcDate && outDate && outDate < srcDate) return false;

  const outCp = extractCounterpartyFromBankRaw(outTx.raw_json);
  const expectedAccDigits = normalizeDigitsOnly(pending.expectedAccountNumber);
  if (expectedAccDigits.length >= 4) {
    // Strict account check: when incoming statement provided sender account number,
    // outbound transfer MUST go back to the exact same account number.
    const outAccDigits = normalizeDigitsOnly(outCp.accountNumber);
    if (!outAccDigits || outAccDigits !== expectedAccDigits) return false;
    return true;
  }

  // Fallback when incoming gateway API (e.g. SePay) omits sender account number:
  // require exact unique source reference code or exact normalized refund memo in outbound transfer content.
  const hay = normalizeAsciiUpper(`${outTx.content || ''} ${outTx.reference_code || ''}`);
  const refToken = normalizeAsciiUpper(pending.sourceReferenceCode).replace(/\s+/g, '');
  const memoToken = normalizeAsciiUpper(pending.expectedMemo);
  const hayCompact = hay.replace(/\s+/g, '');
  if (refToken.length >= 6 && hayCompact.includes(refToken)) return true;
  if (memoToken.length >= 12 && hay.includes(memoToken)) return true;
  return false;
}

export async function tryAutoConfirmWrongTransferRefunds(dbConn, {
  outBankTx = null,
  refundKey = null,
  postOutCashFn = null,
  now = new Date().toISOString(),
} = {}) {
  const allRows = await dbConn.prepare(
    'SELECT id, record_key, payload_json FROM collection_records WHERE scope = ? ORDER BY created_at ASC',
  ).all(WRONG_TRANSFER_REFUND_SCOPE).catch(() => []);
  if (!allRows.length) return { matchedCount: 0, matched: [] };

  const usedOutIds = new Set();
  const pendingRows = [];
  for (const row of allRows) {
    const payload = safeJsonParse(row.payload_json, {});
    if (payload.status === 'confirmed_by_statement' && payload.matchedOutBankTxId) {
      usedOutIds.add(String(payload.matchedOutBankTxId).trim());
      continue;
    }
    if (payload.status !== 'awaiting_bank_out') continue;
    if (refundKey && row.record_key !== refundKey) continue;
    pendingRows.push({ row, payload });
  }
  if (!pendingRows.length) return { matchedCount: 0, matched: [] };

  const candidateOuts = outBankTx
    ? (String(outBankTx.transfer_type || '').toLowerCase() === 'out' ? [outBankTx] : [])
    : await dbConn.prepare(
      "SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'out' ORDER BY transaction_date ASC",
    ).all().catch(() => []);
  if (!candidateOuts.length) return { matchedCount: 0, matched: [] };

  const matched = [];
  for (const { row, payload } of pendingRows) {
    const hit = candidateOuts.find((tx) => tx?.id && !usedOutIds.has(String(tx.id).trim()) && outTxMatchesPending(tx, payload));
    if (!hit) continue;

    usedOutIds.add(String(hit.id).trim());
    const outCp = extractCounterpartyFromBankRaw(hit.raw_json);
    const updated = {
      ...payload,
      status: 'confirmed_by_statement',
      matchedOutBankTxId: hit.id,
      matchedOutRef: String(hit.reference_code || hit.provider_tx_id || hit.id).trim(),
      matchedOutDate: String(hit.transaction_date || ''),
      matchedOutAccount: outCp.accountNumber || payload.expectedAccountNumber || '',
      verificationSource: String(hit.provider || 'bank_statement'),
      confirmedAt: now,
      updatedAt: now,
    };

    await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(updated), now, row.id);

    // Ensure outgoing cash voucher is classified as Chi hoàn trả tiền chuyển nhầm (TK 3388)
    let linkedOutCash = await dbConn.prepare(
      "SELECT * FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy' LIMIT 1",
    ).get(`bank-tx:${hit.id}`).catch(() => null);
    if (!linkedOutCash && typeof postOutCashFn === 'function') {
      try {
        await postOutCashFn(hit, '', {
          itemOverride: {
            category: 'Chi hoàn trả tiền chuyển nhầm',
            debitAccount: '3388',
            note: `Tự động xác nhận hoàn trả chuyển nhầm cho ${payload.sourceReferenceCode || payload.sourceBankTxId} qua sao kê ${updated.matchedOutRef}`,
          },
        });
        linkedOutCash = await dbConn.prepare(
          "SELECT * FROM finance_cash_transactions WHERE source_document = ? AND status <> 'Đã hủy' LIMIT 1",
        ).get(`bank-tx:${hit.id}`).catch(() => null);
      } catch {
        // Non-blocking: refund confirmation stays linked to the verified outbound bank transaction.
      }
    } else if (linkedOutCash && linkedOutCash.transaction_type === 'Chi') {
      const nextNote = [String(linkedOutCash.note || '').trim(), `[Tự xác nhận hoàn trả chuyển nhầm ${payload.sourceReferenceCode || ''}]`]
        .filter(Boolean).join(' ').slice(0, 1000);
      await dbConn.prepare(
        "UPDATE finance_cash_transactions SET category = 'Chi hoàn trả tiền chuyển nhầm', shop_id = '', note = ?, updated_at = ? WHERE id = ?",
      ).run(nextNote, now, linkedOutCash.id).catch(() => {});
    }

    // Create settlement link between incoming mistaken transaction and verified outbound refund
    const srcType = payload.sourceBankTxId ? 'bank_transaction' : 'cash_transaction';
    const srcId = payload.sourceBankTxId || payload.sourceCashId;
    if (srcId) {
      const existingLink = await dbConn.prepare(
        "SELECT id FROM document_links WHERE source_type = ? AND source_id = ? AND target_type = 'bank_transaction' AND target_id = ? AND link_type = 'refund_settlement' LIMIT 1",
      ).get(srcType, srcId, hit.id).catch(() => null);
      if (!existingLink) {
        await dbConn.prepare(`INSERT INTO document_links (
          id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
          link_type, allocated_amount, currency, exchange_rate, certainty, status,
          match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
        ) VALUES (?, '', '', 'out', ?, ?, 'bank_transaction', ?, 'refund_settlement', ?, 'VND', 1, 'confirmed', 'active', ?, 1, ?, ?, 'system:webhook', ?, ?, ?)`).run(
          randomUUID(),
          srcType,
          srcId,
          hit.id,
          toVndInt(payload.expectedAmount),
          payload.expectedAccountNumber ? 'wrong_transfer_refund_account_exact' : 'wrong_transfer_refund_memo_exact',
          `Hoàn trả chuyển nhầm ${payload.sourceReferenceCode || ''} khớp sao kê ${updated.matchedOutRef}`,
          JSON.stringify({ sourceReferenceCode: payload.sourceReferenceCode, matchedOutRef: updated.matchedOutRef, verificationSource: updated.verificationSource }),
          now,
          now,
          now,
        ).catch(() => {});
      }
    }

    await emitDomainEvent(dbConn, {
      eventType: 'wrong_transfer_refund.confirmed_by_statement',
      entityType: 'bank_transaction',
      entityId: hit.id,
      affectedModules: ['bank', 'cash', 'alerts', 'ledger', 'overviews'],
      payload: {
        sourceReferenceCode: payload.sourceReferenceCode,
        matchedOutRef: updated.matchedOutRef,
        amount: payload.expectedAmount,
        verificationSource: updated.verificationSource,
      },
      actorId: 'system:webhook',
    }).catch(() => {});

    matched.push({ key: row.record_key, ...updated });
  }
  return { matchedCount: matched.length, matched };
}
