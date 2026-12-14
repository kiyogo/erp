import crypto from 'node:crypto';
import logger from './logger.mjs';

export const EINVOICE_ALLOWED_STATUSES = new Set([
  'draft',
  'queued',
  'processing',
  'issued',
  'adjusted',
  'replaced',
  'cancelled',
  'failed',
  'error',
  'rejected',
  'needs_reconciliation',
]);

const STATUS_RANK = {
  draft: 0,
  queued: 1,
  processing: 2,
  failed: 2,
  error: 2,
  rejected: 2,
  issued: 3,
  adjusted: 4,
  replaced: 5,
  cancelled: 5,
  needs_reconciliation: 6,
};

const TERMINAL_OR_FINAL_STATUSES = new Set(['issued', 'adjusted', 'replaced', 'cancelled']);

export function normalizeEInvoiceStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'canceled' || s === 'void' || s === 'voided' || s === 'da_huy') return 'cancelled';
  if (s === 'error' || s === 'failed' || s === 'rejected') return s;
  if (EINVOICE_ALLOWED_STATUSES.has(s)) return s;
  return '';
}

export function maskSensitivePayload(input) {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
      .replace(/(Apikey\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
      .replace(/([?&](?:token|secret|key|apikey|signature)=)[^&\s]+/gi, '$1[REDACTED]');
  }
  if (Array.isArray(input)) return input.map(maskSensitivePayload);
  if (typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (/(secret|token|password|apikey|api_key|authorization|signature|private_key)/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = maskSensitivePayload(v);
      }
    }
    return out;
  }
  return input;
}

export function buildBusinessFingerprint(evt) {
  const ref = String(evt.referenceCode || '').trim().toUpperCase();
  const status = normalizeEInvoiceStatus(evt.status);
  const cqt = String(evt.cqtCode || '').trim().toUpperCase();
  const invNo = String(evt.invoiceNumber || '').trim();
  const ver = evt.version !== undefined && evt.version !== null && evt.version !== '' ? String(evt.version) : '';
  const rel = String(evt.relatedReferenceCode || evt.childReferenceCode || '').trim().toUpperCase();
  return `${ref}|${status}|${invNo}|${cqt}|v:${ver}|rel:${rel}`;
}

/**
 * Pure monotonic state machine for e-invoice status transitions (sync + inbound webhook).
 * Never promotes failed/cancelled to issued just because invoiceNumber exists.
 * Never regresses a final/terminal status on late processing/queued events.
 * Moves conflicting unversioned terminal results to `needs_reconciliation` with evidence.
 */
export function resolveEInvoiceTransition(current, incoming) {
  const curStatus = normalizeEInvoiceStatus(current?.status) || 'draft';
  const curVersion = Number.isFinite(Number(current?.version)) ? Number(current.version) : 0;
  const curCqt = String(current?.cqt_code || current?.cqtCode || '').trim();
  const curInvNo = String(current?.invoice_number || current?.invoiceNumber || '').trim();

  const incStatus = normalizeEInvoiceStatus(incoming?.status);
  const hasExplicitVersion = incoming?.version !== undefined && incoming?.version !== null && incoming?.version !== '' && Number.isFinite(Number(incoming.version));
  const incVersion = hasExplicitVersion ? Number(incoming.version) : null;
  const incCqt = String(incoming?.cqtCode || incoming?.cqt_code || '').trim();
  const incInvNo = String(incoming?.invoiceNumber || incoming?.invoice_number || '').trim();

  if (!incStatus) {
    return { action: 'reject', reason: 'invalid_status', nextStatus: curStatus, nextVersion: curVersion };
  }

  // Already quarantined for reconciliation -> only an explicit higher version with reconciliationResolved=true can resolve
  if (curStatus === 'needs_reconciliation') {
    if (incoming?.reconciliationResolved === true && hasExplicitVersion && incVersion > curVersion) {
      return { action: 'apply', reason: 'reconciliation_resolved', nextStatus: incStatus, nextVersion: incVersion };
    }
    return { action: 'ignore', reason: 'awaiting_manual_reconciliation', nextStatus: curStatus, nextVersion: curVersion };
  }

  // Version downgrade protection (when both carry explicit versions)
  if (hasExplicitVersion && curVersion > 0 && incVersion < curVersion) {
    return { action: 'ignore', reason: 'stale_event_version', nextStatus: curStatus, nextVersion: curVersion };
  }

  // Late non-terminal event arriving after already reaching issued/adjusted/replaced/cancelled
  if (TERMINAL_OR_FINAL_STATUSES.has(curStatus) && (STATUS_RANK[incStatus] ?? -1) < (STATUS_RANK[curStatus] ?? 0)) {
    return { action: 'ignore', reason: 'out_of_order_stale_status', nextStatus: curStatus, nextVersion: curVersion };
  }

  // Conflicting terminal states without an explicit monotonic version
  if (!hasExplicitVersion) {
    // Example 1: already replaced or cancelled, and a DIFFERENT terminal result arrives (cancelled vs replaced, or issued with conflicting CQT)
    if (
      (curStatus === 'replaced' && incStatus === 'cancelled')
      || (curStatus === 'cancelled' && incStatus === 'replaced')
      || (curStatus === 'cancelled' && (incStatus === 'issued' || incStatus === 'adjusted'))
      || (curStatus === 'replaced' && (incStatus === 'issued' || incStatus === 'adjusted'))
    ) {
      return {
        action: 'conflict',
        reason: `conflicting_terminal_state:${curStatus}_vs_${incStatus}`,
        nextStatus: 'needs_reconciliation',
        nextVersion: curVersion,
      };
    }
    // Example 2: both are `issued` (or `adjusted`) with two DIFFERENT non-empty CQT codes or invoice numbers without version
    if (
      curStatus === 'issued'
      && incStatus === 'issued'
      && ((curCqt && incCqt && curCqt !== incCqt) || (curInvNo && incInvNo && curInvNo !== incInvNo))
    ) {
      return {
        action: 'conflict',
        reason: 'conflicting_cqt_or_invoice_number_without_version',
        nextStatus: 'needs_reconciliation',
        nextVersion: curVersion,
      };
    }
  }

  // Idempotent no-op when same status and no new enrichment data and not a new adjustment
  const isNewAdjustment = incStatus === 'adjusted' && Boolean(incoming?.relatedReferenceCode || incoming?.childReferenceCode || (hasExplicitVersion && incVersion > curVersion));
  const hasNewEnrichment = Boolean((incCqt && !curCqt) || (incInvNo && !curInvNo) || (incoming?.pdfUrl && !current?.pdf_url) || (incoming?.xmlUrl && !current?.xml_url));
  if (curStatus === incStatus && !isNewAdjustment && !hasNewEnrichment && (!hasExplicitVersion || incVersion <= curVersion)) {
    return { action: 'ignore', reason: 'duplicate_business_result', nextStatus: curStatus, nextVersion: curVersion };
  }

  // Valid forward or legal post-issue transition
  const nextVersion = hasExplicitVersion ? Math.max(curVersion, incVersion) : curVersion + 1;
  return {
    action: 'apply',
    reason: `transition:${curStatus}->${incStatus}`,
    nextStatus: incStatus,
    nextVersion,
  };
}

/**
 * Verify inbound e-invoice webhook authentication (HMAC-SHA256 signature or shared API key/Bearer).
 * Rejects unauthenticated calls strictly unless explicit secret matches.
 */
export function verifyEInvoiceWebhookAuth(headers, rawBody, expectedSecret) {
  const secret = String(expectedSecret || '').trim();
  if (!secret) {
    return { ok: false, status: 401, message: 'Chưa cấu hình khóa xác thực webhook hóa đơn điện tử.' };
  }
  const sigHeader = String(headers['x-einvoice-signature'] || headers['x-signature'] || headers['x-hub-signature-256'] || '').trim();
  const authHeader = String(headers.authorization || '').trim();
  const apiKeyHeader = String(headers['x-api-key'] || '').trim();

  if (sigHeader) {
    const cleanSig = sigHeader.replace(/^sha256=/i, '').trim();
    const expectedHmac = crypto.createHmac('sha256', secret).update(String(rawBody || '')).digest('hex');
    const a = Buffer.from(cleanSig, 'utf8');
    const b = Buffer.from(expectedHmac, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { ok: true, mode: 'hmac_sha256' };
    }
    return { ok: false, status: 401, message: 'Chữ ký HMAC webhook hóa đơn điện tử không hợp lệ.' };
  }

  const candidateToken = apiKeyHeader
    || (authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '')
    || (authHeader.toLowerCase().startsWith('apikey ') ? authHeader.slice(7).trim() : '');

  if (candidateToken) {
    const a = Buffer.from(candidateToken, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { ok: true, mode: 'token' };
    }
    return { ok: false, status: 401, message: 'Mã xác thực webhook hóa đơn điện tử không hợp lệ.' };
  }

  return { ok: false, status: 401, message: 'Thiếu chữ ký hoặc mã xác thực webhook hóa đơn điện tử.' };
}

async function getStateMeta(db, invoiceId) {
  const row = await db.prepare(
    "SELECT * FROM collection_records WHERE scope = 'einvoice_state_history' AND record_key = ? LIMIT 1",
  ).get(invoiceId);
  if (!row) {
    return {
      rowId: null,
      data: {
        invoiceId,
        version: 0,
        appliedEventIds: [],
        appliedBusinessKeys: [],
        history: [],
        conflicts: [],
        relatedReferences: [],
      },
    };
  }
  try {
    return { rowId: row.id, data: JSON.parse(row.payload_json || '{}') };
  } catch {
    return {
      rowId: row.id,
      data: { invoiceId, version: 0, appliedEventIds: [], appliedBusinessKeys: [], history: [], conflicts: [], relatedReferences: [] },
    };
  }
}

async function resolveSystemOwnerId(db) {
  const admin = await db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get();
  if (admin?.id) return admin.id;
  const anyUser = await db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get();
  return anyUser?.id || '';
}

async function saveStateMeta(db, invoiceId, meta, ts, existingRowId) {
  const serialized = JSON.stringify(meta);
  if (existingRowId) {
    await db.prepare(
      "UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?",
    ).run(serialized, ts, existingRowId);
  } else {
    const ownerId = await resolveSystemOwnerId(db);
    await db.prepare(
      `INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
       VALUES (?, 'einvoice_state_history', ?, ?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), invoiceId, ownerId, serialized, ts, ts);
  }
}

async function upsertWebhookEventRecord(db, eventKey, payload, ts) {
  const existing = await db.prepare(
    "SELECT id FROM collection_records WHERE scope = 'einvoice_webhook_events' AND record_key = ? LIMIT 1",
  ).get(eventKey);
  const serialized = JSON.stringify(payload);
  if (existing) {
    await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
      .run(serialized, ts, existing.id);
  } else {
    const ownerId = await resolveSystemOwnerId(db);
    await db.prepare(
      `INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
       VALUES (?, 'einvoice_webhook_events', ?, ?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), eventKey, ownerId, serialized, ts, ts);
  }
}

/**
 * Process a single inbound e-invoice provider webhook/callback event atomically.
 * Supports:
 * - Strict auth, schema, and company/tax-code validation
 * - Exact eventId deduplication (2x and 10x concurrent)
 * - Business fingerprint deduplication across distinct eventIds
 * - Monotonic state transitions (out-of-order late status protection)
 * - Conflicting terminal states -> `needs_reconciliation` quarantine
 * - Valid adjust/replace/cancel chain preservation
 * - Pending orphan queue (`pending_link`) when callback arrives before local invoice row exists
 * - Full rollback on mid-transaction DB failure (no partial writes, retry-safe)
 */
export async function processInboundEInvoiceEvent(db, {
  headers = {},
  rawBody = '',
  payload = null,
  expectedSecret = '',
  expectedCompanyId = '',
  expectedSellerTaxCode = '',
  nowFn = () => new Date().toISOString(),
  simulateFailBeforeCommit = false,
  skipAuthCheck = false,
}) {
  const ts = nowFn();

  if (!skipAuthCheck) {
    const auth = verifyEInvoiceWebhookAuth(headers, rawBody, expectedSecret);
    if (!auth.ok) {
      logger.warn('einvoice_webhook_auth_rejected', maskSensitivePayload({ status: auth.status, headers }));
      return { ok: false, httpStatus: auth.status, code: 'AUTH_FAILED', message: auth.message };
    }
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    logger.warn('einvoice_webhook_invalid_payload', { reason: 'not_object' });
    return { ok: false, httpStatus: 400, code: 'INVALID_PAYLOAD', message: 'Dữ liệu webhook hóa đơn điện tử không hợp lệ.' };
  }

  const eventId = String(payload.eventId || payload.event_id || '').trim().slice(0, 128);
  const referenceCode = String(payload.referenceCode || payload.reference_code || '').trim().slice(0, 128);
  const normalizedStatus = normalizeEInvoiceStatus(payload.status || payload.invoiceStatus);
  const companyId = String(payload.companyId || payload.company_id || '').trim();
  const sellerTaxCode = String(payload.sellerTaxCode || payload.seller_tax_code || '').trim();

  if (!eventId || !referenceCode || !normalizedStatus) {
    logger.warn('einvoice_webhook_schema_error', maskSensitivePayload({ eventId, referenceCode, status: payload.status }));
    return {
      ok: false,
      httpStatus: 422,
      code: 'SCHEMA_INVALID',
      message: 'Thiếu hoặc sai định dạng eventId, referenceCode hoặc status trong webhook hóa đơn điện tử.',
    };
  }

  if (expectedCompanyId && companyId && companyId !== expectedCompanyId) {
    logger.warn('einvoice_webhook_company_mismatch', { eventId, referenceCode, companyId });
    return {
      ok: false,
      httpStatus: 403,
      code: 'COMPANY_MISMATCH',
      message: 'Sự kiện webhook không thuộc pháp nhân hiện tại.',
    };
  }

  if (expectedSellerTaxCode && sellerTaxCode && sellerTaxCode !== expectedSellerTaxCode) {
    logger.warn('einvoice_webhook_tax_code_mismatch', { eventId, referenceCode, sellerTaxCode });
    return {
      ok: false,
      httpStatus: 403,
      code: 'SELLER_TAX_CODE_MISMATCH',
      message: 'Mã số thuế người bán trong sự kiện webhook không khớp với doanh nghiệp hiện tại.',
    };
  }

  const incoming = {
    eventId,
    referenceCode,
    status: normalizedStatus,
    invoiceNumber: String(payload.invoiceNumber || payload.invoice_number || '').trim(),
    cqtCode: String(payload.cqtCode || payload.cqt_code || payload.tax_authority_code || '').trim(),
    pdfUrl: String(payload.pdfUrl || payload.pdf_url || '').trim(),
    xmlUrl: String(payload.xmlUrl || payload.xml_url || '').trim(),
    version: payload.version !== undefined && payload.version !== null && payload.version !== '' ? Number(payload.version) : null,
    eventTimestamp: String(payload.eventTimestamp || payload.event_timestamp || ts),
    relatedReferenceCode: String(payload.relatedReferenceCode || payload.childReferenceCode || payload.replacementReferenceCode || payload.adjustmentReferenceCode || '').trim(),
    adjustmentType: String(payload.adjustmentType || payload.adjustment_type || '').trim(),
    reason: String(payload.reason || '').trim(),
    reconciliationResolved: payload.reconciliationResolved === true,
    companyId,
    sellerTaxCode,
  };
  const businessFingerprint = buildBusinessFingerprint(incoming);
  const eventRecordKey = `evt:${eventId}`;

  return db.transaction(async () => {
    if (db.pool) {
      await db.query('SELECT pg_advisory_xact_lock(hashtext(?))', [`einvoice_webhook:${referenceCode.toUpperCase()}`]);
    }

    // 1. Exact eventId deduplication
    const existingEventRow = await db.prepare(
      "SELECT id, payload_json FROM collection_records WHERE scope = 'einvoice_webhook_events' AND record_key = ? LIMIT 1",
    ).get(eventRecordKey);

    if (existingEventRow) {
      const prevEvt = JSON.parse(existingEventRow.payload_json || '{}');
      if (prevEvt.processingState !== 'pending_link') {
        const updatedDuplicate = {
          ...prevEvt,
          duplicateCount: Number(prevEvt.duplicateCount || 0) + 1,
          lastDuplicateAt: ts,
        };
        await upsertWebhookEventRecord(db, eventRecordKey, updatedDuplicate, ts);
        return {
          ok: true,
          httpStatus: 200,
          duplicate: true,
          ignoredReason: 'duplicate_event_id',
          eventId,
          referenceCode,
          invoiceStatus: prevEvt.resultingStatus || null,
        };
      }
    }

    // 2. Lookup local invoice row
    const invoiceRow = await db.prepare(
      'SELECT * FROM tax_hub_einvoices WHERE LOWER(reference_code) = LOWER(?) LIMIT 1',
    ).get(referenceCode);

    if (!invoiceRow) {
      if (payload.rejectUnknownReference === true) {
        return {
          ok: false,
          httpStatus: 404,
          code: 'UNKNOWN_REFERENCE',
          message: `Không tìm thấy hóa đơn với mã tham chiếu ${referenceCode}.`,
        };
      }
      // Callback arrived BEFORE local link exists -> persist in pending_link queue (survives restart!)
      await upsertWebhookEventRecord(db, eventRecordKey, {
        eventId,
        referenceCode,
        businessFingerprint,
        processingState: 'pending_link',
        incoming: maskSensitivePayload(incoming),
        receivedAt: ts,
        duplicateCount: 0,
      }, ts);
      return {
        ok: true,
        httpStatus: 202,
        queued: true,
        processingState: 'pending_link',
        eventId,
        referenceCode,
        message: 'Đã ghi nhận sự kiện chờ đối chiếu khi chứng từ nội bộ được liên kết.',
      };
    }

    const { rowId: metaRowId, data: meta } = await getStateMeta(db, invoiceRow.id);
    const appliedBiz = Array.isArray(meta.appliedBusinessKeys) ? meta.appliedBusinessKeys : [];

    // 3. Business-level dedup when different eventId carries identical business result
    if (appliedBiz.includes(businessFingerprint)) {
      meta.history = [
        ...(Array.isArray(meta.history) ? meta.history : []),
        { at: ts, eventId, status: incoming.status, action: 'ignored', reason: 'duplicate_business_result', businessFingerprint },
      ].slice(-200);
      await saveStateMeta(db, invoiceRow.id, meta, ts, metaRowId);
      await upsertWebhookEventRecord(db, eventRecordKey, {
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        businessFingerprint,
        processingState: 'ignored',
        ignoredReason: 'duplicate_business_result',
        resultingStatus: invoiceRow.status,
        receivedAt: ts,
      }, ts);
      return {
        ok: true,
        httpStatus: 200,
        duplicate: true,
        ignoredReason: 'duplicate_business_result',
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        invoiceStatus: invoiceRow.status,
      };
    }

    // 4. Evaluate monotonic state transition
    const decision = resolveEInvoiceTransition(
      {
        status: invoiceRow.status,
        version: meta.version || 0,
        cqt_code: invoiceRow.cqt_code,
        invoice_number: invoiceRow.invoice_number,
        pdf_url: invoiceRow.pdf_url,
        xml_url: invoiceRow.xml_url,
      },
      incoming,
    );

    if (decision.action === 'ignore') {
      meta.history = [
        ...(Array.isArray(meta.history) ? meta.history : []),
        { at: ts, eventId, status: incoming.status, version: incoming.version, action: 'ignored', reason: decision.reason },
      ].slice(-200);
      await saveStateMeta(db, invoiceRow.id, meta, ts, metaRowId);
      await upsertWebhookEventRecord(db, eventRecordKey, {
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        businessFingerprint,
        processingState: 'ignored',
        ignoredReason: decision.reason,
        resultingStatus: invoiceRow.status,
        receivedAt: ts,
      }, ts);
      return {
        ok: true,
        httpStatus: 200,
        ignored: true,
        ignoredReason: decision.reason,
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        invoiceStatus: invoiceRow.status,
      };
    }

    if (decision.action === 'conflict') {
      const conflictEntry = {
        at: ts,
        eventId,
        existingStatus: invoiceRow.status,
        existingCqtCode: invoiceRow.cqt_code || '',
        existingInvoiceNumber: invoiceRow.invoice_number || '',
        incomingStatus: incoming.status,
        incomingCqtCode: incoming.cqtCode,
        incomingInvoiceNumber: incoming.invoiceNumber,
        reason: decision.reason,
      };
      meta.conflicts = [...(Array.isArray(meta.conflicts) ? meta.conflicts : []), conflictEntry].slice(-50);
      meta.reconciliationRequired = true;
      meta.history = [
        ...(Array.isArray(meta.history) ? meta.history : []),
        { at: ts, eventId, status: 'needs_reconciliation', action: 'conflict_quarantine', reason: decision.reason },
      ].slice(-200);

      await db.prepare(
        'UPDATE tax_hub_einvoices SET status = ?, last_error = ?, updated_at = ? WHERE id = ?',
      ).run('needs_reconciliation', `Cần đối soát xung đột trạng thái: ${decision.reason}`, ts, invoiceRow.id);

      if (simulateFailBeforeCommit) {
        throw new Error('SIMULATED_MID_TX_DB_ERROR');
      }

      await saveStateMeta(db, invoiceRow.id, meta, ts, metaRowId);
      await upsertWebhookEventRecord(db, eventRecordKey, {
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        businessFingerprint,
        processingState: 'conflict',
        conflictReason: decision.reason,
        resultingStatus: 'needs_reconciliation',
        receivedAt: ts,
      }, ts);
      return {
        ok: true,
        httpStatus: 200,
        conflict: true,
        reason: decision.reason,
        eventId,
        referenceCode,
        invoiceId: invoiceRow.id,
        invoiceStatus: 'needs_reconciliation',
      };
    }

    // 5. Apply valid transition atomically
    const nextInvNo = incoming.invoiceNumber || invoiceRow.invoice_number || '';
    const nextCqt = incoming.cqtCode || invoiceRow.cqt_code || '';
    const nextPdf = incoming.pdfUrl || invoiceRow.pdf_url || '';
    const nextXml = incoming.xmlUrl || invoiceRow.xml_url || '';
    const nextAdjType = incoming.adjustmentType
      || (decision.nextStatus === 'adjusted' ? 'adjust' : decision.nextStatus === 'replaced' ? 'replace' : invoiceRow.adjustment_type || '');
    const nextLastError = ['failed', 'error', 'rejected'].includes(decision.nextStatus)
      ? (incoming.reason || invoiceRow.last_error || 'Nhà cung cấp báo lỗi hóa đơn.')
      : (decision.nextStatus === 'issued' ? '' : invoiceRow.last_error || '');

    const prevProviderResp = (() => {
      try { return JSON.parse(invoiceRow.provider_response_json || '{}'); } catch { return {}; }
    })();
    const mergedProviderResp = {
      ...prevProviderResp,
      lastWebhookEventId: eventId,
      lastWebhookAt: ts,
      lastWebhookStatus: decision.nextStatus,
      version: decision.nextVersion,
      ...(incoming.relatedReferenceCode ? { relatedReferenceCode: incoming.relatedReferenceCode } : {}),
    };

    await db.prepare(
      `UPDATE tax_hub_einvoices
       SET status = ?, invoice_number = ?, cqt_code = ?, pdf_url = ?, xml_url = ?,
           adjustment_type = ?, last_error = ?, provider_response_json = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      decision.nextStatus,
      nextInvNo,
      nextCqt,
      nextPdf,
      nextXml,
      nextAdjType,
      nextLastError,
      JSON.stringify(mergedProviderResp),
      ts,
      invoiceRow.id,
    );

    if (simulateFailBeforeCommit) {
      throw new Error('SIMULATED_MID_TX_DB_ERROR');
    }

    meta.version = decision.nextVersion;
    meta.reconciliationRequired = false;
    meta.appliedEventIds = [...new Set([...(Array.isArray(meta.appliedEventIds) ? meta.appliedEventIds : []), eventId])].slice(-200);
    meta.appliedBusinessKeys = [...new Set([...appliedBiz, businessFingerprint])].slice(-200);
    if (incoming.relatedReferenceCode) {
      meta.relatedReferences = [
        ...(Array.isArray(meta.relatedReferences) ? meta.relatedReferences : []),
        { at: ts, type: decision.nextStatus, relatedReferenceCode: incoming.relatedReferenceCode, reason: incoming.reason, version: decision.nextVersion },
      ].slice(-100);
    }
    meta.history = [
      ...(Array.isArray(meta.history) ? meta.history : []),
      {
        at: ts,
        eventId,
        fromStatus: invoiceRow.status,
        toStatus: decision.nextStatus,
        version: decision.nextVersion,
        cqtCode: nextCqt,
        invoiceNumber: nextInvNo,
        relatedReferenceCode: incoming.relatedReferenceCode || '',
        reason: incoming.reason || decision.reason,
        action: 'applied',
      },
    ].slice(-200);

    await saveStateMeta(db, invoiceRow.id, meta, ts, metaRowId);
    await upsertWebhookEventRecord(db, eventRecordKey, {
      eventId,
      referenceCode,
      invoiceId: invoiceRow.id,
      businessFingerprint,
      processingState: 'applied',
      resultingStatus: decision.nextStatus,
      resultingVersion: decision.nextVersion,
      receivedAt: ts,
    }, ts);

    return {
      ok: true,
      httpStatus: 200,
      applied: true,
      eventId,
      referenceCode,
      invoiceId: invoiceRow.id,
      previousStatus: invoiceRow.status,
      invoiceStatus: decision.nextStatus,
      version: decision.nextVersion,
      cqtAccepted: Boolean(decision.nextStatus === 'issued' && nextCqt),
    };
  });
}

/**
 * Reconcile any `pending_link` webhook events that arrived BEFORE the local invoice row existed.
 * Applies them in version/timestamp order without duplicating.
 */
export async function reconcilePendingEInvoiceEvents(db, {
  referenceCode = '',
  nowFn = () => new Date().toISOString(),
} = {}) {
  const rows = await db.prepare(
    "SELECT id, record_key, payload_json, created_at FROM collection_records WHERE scope = 'einvoice_webhook_events' ORDER BY created_at ASC",
  ).all();

  const pending = [];
  for (const r of rows) {
    try {
      const p = JSON.parse(r.payload_json || '{}');
      if (p.processingState !== 'pending_link') continue;
      if (referenceCode && String(p.referenceCode || '').toLowerCase() !== referenceCode.toLowerCase()) continue;
      pending.push(p);
    } catch {
      // skip malformed record
    }
  }

  pending.sort((a, b) => {
    const va = Number.isFinite(Number(a.incoming?.version)) ? Number(a.incoming.version) : 0;
    const vb = Number.isFinite(Number(b.incoming?.version)) ? Number(b.incoming.version) : 0;
    if (va !== vb) return va - vb;
    return String(a.receivedAt || '').localeCompare(String(b.receivedAt || ''));
  });

  const results = [];
  for (const item of pending) {
    const res = await processInboundEInvoiceEvent(db, {
      payload: item.incoming,
      skipAuthCheck: true,
      nowFn,
    });
    results.push({ eventId: item.eventId, referenceCode: item.referenceCode, ...res });
  }
  return { checkedCount: pending.length, results };
}
