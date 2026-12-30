import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import db from './db.mjs';
import { createLinkError, toVndInt } from './documentLinksEngine.mjs';
import { DEFAULT_CONSUMER_BUYER_NAME, detectPaymentIntermediaryBuyer } from './invoiceComplianceRules.mjs';

const ALLOWED_EVIDENCE_EXTS = new Set([
  '.pdf', '.xml', '.png', '.jpg', '.jpeg', '.webp', '.xlsx', '.xls', '.csv', '.docx', '.doc', '.txt',
]);
const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

function getEvidenceStorageDir() {
  const base = process.env.KIYOVN_FILES_DIR || path.resolve(process.cwd(), 'data', 'files');
  const dir = path.join(base, 'alert-evidence');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || 'chung-tu.pdf').trim());
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '').slice(0, 140);
  return cleaned || 'chung-tu.pdf';
}

export const EVIDENCE_REQUIRED_DIALOG_KINDS = new Set([
  'create_purchase_order',
  'create_or_post_input_invoice',
  'create_gl_adjustment',
  'create_inventory_receipt',
  'record_tax_payment',
  'record_einvoice_04ss_evidence',
]);

export const AUTO_BANK_OR_INVOICE_PROOF_KINDS = new Set([
  'create_sales_order',
  'create_cash_voucher',
]);

export async function checkTargetsHaveExistingDbProof(dbConn = db, targetEntities = []) {
  const cleanTargets = (Array.isArray(targetEntities) ? targetEntities : [])
    .filter((t) => t && t.entityType && t.entityId);
  if (cleanTargets.length === 0) return { covered: false, proofRef: null };

  let firstProof = null;
  for (const t of cleanTargets) {
    if (t.entityType === 'bank_transaction') {
      const b = await dbConn.prepare('SELECT id FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(t.entityId).catch(() => null);
      if (!b?.id) return { covered: false, proofRef: null };
      if (!firstProof) firstProof = { entityType: 'bank_transaction', entityId: b.id };
    } else if (t.entityType === 'tax_hub_einvoice') {
      const e = await dbConn.prepare('SELECT id FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(t.entityId).catch(() => null);
      if (!e?.id) return { covered: false, proofRef: null };
      if (!firstProof) firstProof = { entityType: 'tax_hub_einvoice', entityId: e.id };
    } else if (t.entityType === 'cash_transaction') {
      const c = await dbConn.prepare('SELECT id, source_document FROM finance_cash_transactions WHERE id = ? LIMIT 1').get(t.entityId).catch(() => null);
      if (!c?.id) return { covered: false, proofRef: null };
      const sd = String(c.source_document || '');
      if (sd.startsWith('bank-tx:')) {
        const bId = sd.slice('bank-tx:'.length);
        const b = await dbConn.prepare('SELECT id FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(bId).catch(() => null);
        if (b?.id) {
          if (!firstProof) firstProof = { entityType: 'bank_transaction', entityId: b.id };
          continue;
        }
      }
      const linked = await dbConn.prepare(`
        SELECT source_type, source_id, target_type, target_id
        FROM document_links
        WHERE status = 'active'
          AND ((source_type = 'cash_transaction' AND source_id = ? AND target_type IN ('bank_transaction', 'tax_hub_einvoice'))
            OR (target_type = 'cash_transaction' AND target_id = ? AND source_type IN ('bank_transaction', 'tax_hub_einvoice')))
        LIMIT 1
      `).get(c.id, c.id).catch(() => null);
      if (linked) {
        const pType = linked.source_type === 'cash_transaction' ? linked.target_type : linked.source_type;
        const pId = linked.source_type === 'cash_transaction' ? linked.target_id : linked.source_id;
        if (!firstProof) firstProof = { entityType: pType, entityId: pId };
        continue;
      }
      return { covered: false, proofRef: null };
    } else if (t.entityType === 'finance_document') {
      const linked = await dbConn.prepare(`
        SELECT source_type, source_id, target_type, target_id
        FROM document_links
        WHERE status = 'active'
          AND ((source_type = 'finance_document' AND source_id = ? AND target_type IN ('bank_transaction', 'tax_hub_einvoice'))
            OR (target_type = 'finance_document' AND target_id = ? AND source_type IN ('bank_transaction', 'tax_hub_einvoice')))
        LIMIT 1
      `).get(t.entityId, t.entityId).catch(() => null);
      if (!linked) return { covered: false, proofRef: null };
      const pType = linked.source_type === 'finance_document' ? linked.target_type : linked.source_type;
      const pId = linked.source_type === 'finance_document' ? linked.target_id : linked.source_id;
      if (!firstProof) firstProof = { entityType: pType, entityId: pId };
    } else {
      return { covered: false, proofRef: null };
    }
  }
  return { covered: Boolean(firstProof), proofRef: firstProof };
}

export function getAlertComplianceGuide(alertCode, dialogKind, { hasBuiltInProof = false } = {}) {
  const code = String(alertCode || '').trim();
  const kind = String(dialogKind || '').trim();
  const isConditionalProof = AUTO_BANK_OR_INVOICE_PROOF_KINDS.has(kind);
  const requiresEvidence = EVIDENCE_REQUIRED_DIALOG_KINDS.has(kind) || (isConditionalProof && !hasBuiltInProof);

  if (kind === 'record_einvoice_04ss_evidence' || code === 'EINVOICE_NON_SALES_INTERNAL') {
    return {
      requiresEvidence: true,
      allowOptionalEvidence: false,
      hasBuiltInProof: false,
      legalBasis: '',
      evidenceRuleSummary: 'Cần tải PDF/XML Mẫu 04/SS-HĐĐT đã gửi CQT hoặc hóa đơn điều chỉnh giảm về 0.',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (kind === 'declare_foreign_contractor_tax') {
    return {
      requiresEvidence: false,
      allowOptionalEvidence: true,
      hasBuiltInProof: true,
      legalBasis: '',
      evidenceRuleSummary: 'Tùy chọn: đính kèm Invoice quốc tế PDF để lưu hồ sơ đối chiếu.',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (kind === 'reclassify_cash_flow') {
    return {
      requiresEvidence: false,
      hasBuiltInProof: true,
      legalBasis: '',
      evidenceRuleSummary: '',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (['CASH_OUT_WITHOUT_PURCHASE_DOC', 'PURCHASE_REQUEST_WITHOUT_PO'].includes(code)) {
    return {
      requiresEvidence: true,
      hasBuiltInProof: false,
      legalBasis: '',
      evidenceRuleSummary: 'Cần tải hoặc chọn hóa đơn mua hàng.',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (['PURCHASE_PURPOSE_MISSING', 'INPUT_VAT_NONCASH_RISK'].includes(code)) {
    return {
      requiresEvidence: false,
      hasBuiltInProof: true,
      legalBasis: '',
      evidenceRuleSummary: '',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (['TAX_INPUT_EINVOICE_UNPOSTED', 'ASSET_WITHOUT_ACQUISITION_DOC', 'INPUT_VAT_NONCASH_COMPLIANCE'].includes(code)) {
    return {
      requiresEvidence: true,
      hasBuiltInProof: false,
      legalBasis: '',
      evidenceRuleSummary: 'Cần tải hoặc chọn hóa đơn mua hàng.',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (code === 'TAX_DECLARATION_UNFILED') {
    return {
      requiresEvidence: true,
      hasBuiltInProof: false,
      legalBasis: '',
      evidenceRuleSummary: 'Cần tải giấy nộp tiền thuế.',
      requiredDocuments: [],
      steps: [],
    };
  }

  if (isConditionalProof) {
    return {
      requiresEvidence: !hasBuiltInProof,
      hasBuiltInProof,
      legalBasis: '',
      evidenceRuleSummary: hasBuiltInProof ? '' : 'Cần tải hoặc chọn chứng từ đối chiếu.',
      requiredDocuments: [],
      steps: [],
    };
  }

  return {
    requiresEvidence,
    hasBuiltInProof: !requiresEvidence,
    legalBasis: '',
    evidenceRuleSummary: requiresEvidence
      ? 'Tải tệp chứng từ hoặc chọn chứng từ có sẵn trên hệ thống.'
      : '',
    requiredDocuments: [],
    steps: [],
  };
}

export async function saveAlertEvidenceAttachment(dbConn = db, {
  alertId = '',
  alertCode = '',
  entityType = '',
  entityId = '',
  evidenceType = 'supporting_document',
  documentNumber = '',
  fileName = '',
  mimeType = 'application/octet-stream',
  contentBase64 = '',
  note = '',
  actorId = '',
} = {}) {
  const safeName = sanitizeFileName(fileName);
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_EVIDENCE_EXTS.has(ext)) {
    throw createLinkError(422, `Định dạng tệp "${ext || 'không xác định'}" không được hỗ trợ. Chỉ chấp nhận PDF, XML, PNG, JPG, WEBP, XLSX, XLS, CSV, DOCX, TXT.`);
  }
  const cleanB64 = String(contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    throw createLinkError(422, 'Nội dung tệp bằng chứng bị trống.');
  }
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0) {
    throw createLinkError(422, 'Tệp bằng chứng không có dữ liệu hợp lệ.');
  }
  if (buf.length > MAX_EVIDENCE_BYTES) {
    throw createLinkError(422, 'Dung lượng tệp bằng chứng vượt quá giới hạn 10 MB.');
  }

  const cleanEntityType = String(entityType || '').trim();
  const cleanEntityId = String(entityId || '').trim();
  const dir = getEvidenceStorageDir();
  if (cleanEntityType && cleanEntityId) {
    const incomingHash = createHash('sha256').update(buf).digest('hex');
    const sameMetaRows = await dbConn.prepare(
      'SELECT id, entity_type, entity_id, file_name, stored_path FROM alert_evidence_attachments WHERE file_name = ? AND file_size = ? AND COALESCE(entity_id, \'\') <> \'\'',
    ).all(safeName, buf.length).catch(() => []);
    for (const ex of sameMetaRows) {
      if (String(ex.entity_type || '') === cleanEntityType && String(ex.entity_id || '') === cleanEntityId) continue;
      const exPath = path.join(dir, path.basename(ex.stored_path || ''));
      if (!existsSync(exPath)) continue;
      try {
        const exHash = createHash('sha256').update(readFileSync(exPath)).digest('hex');
        if (exHash === incomingHash) {
          throw createLinkError(
            409,
            `Tệp "${safeName}" trùng nội dung với tệp đã đính kèm ở chứng từ khác (${ex.entity_type}:${ex.entity_id}). Vui lòng kiểm tra lại đúng hóa đơn của khoản này.`,
            'DUPLICATE_EVIDENCE_FILE',
          );
        }
      } catch (err) {
        if (err?.statusCode === 409) throw err;
      }
    }
  }

  const id = randomUUID();
  const storedFile = `${id}_${safeName}`;
  const fullPath = path.join(dir, storedFile);
  writeFileSync(fullPath, buf);

  const now = new Date().toISOString();
  await dbConn.prepare(`
    INSERT INTO alert_evidence_attachments (
      id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
      file_name, stored_path, mime_type, file_size, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    String(alertId || '').trim(),
    String(alertCode || '').trim(),
    String(entityType || '').trim(),
    String(entityId || '').trim(),
    String(evidenceType || 'supporting_document').trim(),
    String(documentNumber || '').trim().slice(0, 120),
    safeName,
    storedFile,
    String(mimeType || 'application/octet-stream').trim().slice(0, 120),
    buf.length,
    String(note || '').trim().slice(0, 500),
    actorId || null,
    now,
  );

  return {
    id,
    alertId: String(alertId || '').trim(),
    alertCode: String(alertCode || '').trim(),
    entityType: String(entityType || '').trim(),
    entityId: String(entityId || '').trim(),
    evidenceType: String(evidenceType || 'supporting_document').trim(),
    documentNumber: String(documentNumber || '').trim(),
    fileName: safeName,
    mimeType: String(mimeType || 'application/octet-stream').trim(),
    fileSize: buf.length,
    note: String(note || '').trim(),
    createdAt: now,
    downloadUrl: `/api/v1/alerts/evidence/${id}/download`,
  };
}

export async function listAlertEvidenceAttachments(dbConn = db, { entityType = '', entityId = '', alertCode = '' } = {}) {
  const where = [];
  const params = [];
  if (entityType) { where.push('entity_type = ?'); params.push(entityType); }
  if (entityId) { where.push('entity_id = ?'); params.push(entityId); }
  if (alertCode) { where.push('alert_code = ?'); params.push(alertCode); }
  const sql = `SELECT id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number, file_name, mime_type, file_size, note, created_by, created_at
    FROM alert_evidence_attachments ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 100`;
  const rows = await dbConn.prepare(sql).all(...params).catch(() => []);
  return rows.map((r) => ({
    id: r.id,
    alertId: r.alert_id || '',
    alertCode: r.alert_code || '',
    entityType: r.entity_type || '',
    entityId: r.entity_id || '',
    evidenceType: r.evidence_type || 'supporting_document',
    documentNumber: r.document_number || '',
    fileName: r.file_name,
    mimeType: r.mime_type || 'application/octet-stream',
    fileSize: Number(r.file_size || 0),
    note: r.note || '',
    createdAt: r.created_at,
    downloadUrl: `/api/v1/alerts/evidence/${r.id}/download`,
  }));
}

export async function readAlertEvidenceFile(dbConn = db, id) {
  const cleanId = String(id || '').trim();
  const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(cleanId);
  if (!row) throw createLinkError(404, 'Không tìm thấy tệp bằng chứng.');
  const fullPath = path.join(getEvidenceStorageDir(), path.basename(row.stored_path || ''));
  if (!existsSync(fullPath)) {
    throw createLinkError(404, 'Tệp bằng chứng không tồn tại trên đĩa lưu trữ.');
  }
  return {
    fileName: row.file_name,
    mimeType: row.mime_type || 'application/octet-stream',
    buffer: readFileSync(fullPath),
  };
}

export async function deleteAlertEvidenceAttachment(dbConn = db, id) {
  const cleanId = String(id || '').trim();
  const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(cleanId);
  if (!row) throw createLinkError(404, 'Không tìm thấy tệp bằng chứng.');
  await dbConn.prepare('DELETE FROM alert_evidence_attachments WHERE id = ?').run(cleanId);
  const refs = await dbConn.prepare('SELECT COUNT(*) AS cnt FROM alert_evidence_attachments WHERE stored_path = ?').get(row.stored_path).catch(() => ({ cnt: 0 }));
  if (Number(refs?.cnt || 0) === 0 && row.stored_path) {
    const fullPath = path.join(getEvidenceStorageDir(), path.basename(row.stored_path));
    if (existsSync(fullPath)) {
      try { unlinkSync(fullPath); } catch {}
    }
  }
  return { deleted: true, id: cleanId };
}

export async function verifyAndBindEvidence(dbConn = db, {
  alertId = '',
  alertCode = '',
  dialogKind = '',
  evidenceAttachmentIds = [],
  linkedEvidenceId = '',
  evidenceDocumentNumber = '',
  evidenceNote = '',
  targetEntities = [],
  actorId = '',
  allowNoInvoiceB4 = false,
} = {}) {
  const cleanTargets = (Array.isArray(targetEntities) ? targetEntities : [])
    .filter((t) => t && t.entityType && t.entityId);

  const builtInProof = AUTO_BANK_OR_INVOICE_PROOF_KINDS.has(String(dialogKind || '').trim())
    ? await checkTargetsHaveExistingDbProof(dbConn, cleanTargets)
    : { covered: false, proofRef: null };

  const b4ExplicitAccepted = Boolean(
    allowNoInvoiceB4
    && String(dialogKind || '').trim() === 'create_purchase_order'
    && String(evidenceNote || '').trim().length >= 8,
  );
  const guide = getAlertComplianceGuide(alertCode, dialogKind, { hasBuiltInProof: builtInProof.covered || b4ExplicitAccepted });
  const cleanAttIds = Array.isArray(evidenceAttachmentIds)
    ? [...new Set(evidenceAttachmentIds.map((x) => String(x || '').trim()).filter(Boolean))]
    : [];
  const cleanLinkedId = String(linkedEvidenceId || '').trim();

  const validAttachments = [];
  for (const attId of cleanAttIds) {
    const row = await dbConn.prepare('SELECT * FROM alert_evidence_attachments WHERE id = ? LIMIT 1').get(attId).catch(() => null);
    if (row) validAttachments.push(row);
  }

  let verifiedSystemEvidence = builtInProof.covered ? builtInProof.proofRef : null;
  let verifiedSystemMeta = null;
  if (cleanLinkedId && cleanLinkedId.includes(':')) {
    const sep = cleanLinkedId.indexOf(':');
    const evType = cleanLinkedId.slice(0, sep);
    const evId = cleanLinkedId.slice(sep + 1);
    if (evType === 'file_node' && evId) {
      const fNode = await dbConn.prepare(
        "SELECT id, name, mime_type, size FROM file_nodes WHERE id = ? AND node_type = 'file' AND deleted_at IS NULL LIMIT 1",
      ).get(evId).catch(() => null);
      if (fNode?.id) {
        const is04ssKind = String(dialogKind || '').trim() === 'record_einvoice_04ss_evidence';
        if (is04ssKind && (!ALLOWED_04SS_WEB_FILE_EXT_RE.test(String(fNode.name || '')) || EXCLUDED_NON_INVOICE_NAME_RE.test(String(fNode.name || '')))) {
          throw createLinkError(422, `Tệp "${fNode.name}" không phải tệp Mẫu 04/SS-HĐĐT hoặc hóa đơn điều chỉnh hợp lệ (chỉ chấp nhận PDF, XML, ảnh).`, 'INVALID_EVIDENCE_FILE');
        }
        verifiedSystemEvidence = { entityType: 'file_node', entityId: fNode.id };
        verifiedSystemMeta = { fileName: fNode.name || '', mimeType: fNode.mime_type || 'application/octet-stream', fileSize: Number(fNode.size || 0) };
      }
    } else if (evType === 'evidence_attachment' && evId) {
      const srcAtt = await dbConn.prepare(
        "SELECT id, file_name, stored_path, mime_type, file_size, document_number, note, evidence_type FROM alert_evidence_attachments WHERE id = ? AND COALESCE(stored_path, '') <> '' LIMIT 1",
      ).get(evId).catch(() => null);
      if (srcAtt?.id) {
        verifiedSystemEvidence = { entityType: 'evidence_attachment', entityId: srcAtt.id };
        verifiedSystemMeta = {
          fileName: srcAtt.file_name || '',
          storedPath: srcAtt.stored_path || '',
          mimeType: srcAtt.mime_type || 'application/octet-stream',
          fileSize: Number(srcAtt.file_size || 0),
          documentNumber: srcAtt.document_number || '',
          note: srcAtt.note || '',
          evidenceType: srcAtt.evidence_type || 'supporting_document',
        };
      }
    } else {
      const tableMap = {
        finance_input_einvoice: 'finance_input_einvoices',
        bank_transaction: 'tax_hub_bank_transactions',
        tax_hub_einvoice: 'tax_hub_einvoices',
        finance_document: 'finance_documents',
        contract: 'contracts',
        cash_transaction: 'finance_cash_transactions',
      };
      const tbl = tableMap[evType];
      if (tbl && evId) {
        const found = await dbConn.prepare(`SELECT id FROM ${tbl} WHERE id = ? LIMIT 1`).get(evId).catch(() => null);
        if (found?.id) verifiedSystemEvidence = { entityType: evType, entityId: found.id };
      }
    }
  }

  if (guide.requiresEvidence && !b4ExplicitAccepted && validAttachments.length === 0 && !verifiedSystemEvidence) {
    throw createLinkError(
      422,
      guide.evidenceRuleSummary || 'Cần tải tệp hóa đơn/chứng từ gốc hoặc chọn chứng từ đã lưu trên hệ thống trước khi lưu.',
      'EVIDENCE_REQUIRED',
    );
  }

  const now = new Date().toISOString();

  // Bind uploaded evidence files to every affected target entity so alerts auto-close reliably
  if (validAttachments.length > 0 && cleanTargets.length > 0) {
    for (let i = 0; i < validAttachments.length; i += 1) {
      const att = validAttachments[i];
      for (let j = 0; j < cleanTargets.length; j += 1) {
        const tgt = cleanTargets[j];
        if (j === 0 && (!att.entity_id || att.entity_id === tgt.entityId)) {
          await dbConn.prepare(`
            UPDATE alert_evidence_attachments
            SET alert_id = COALESCE(NULLIF(?, ''), alert_id),
                alert_code = COALESCE(NULLIF(?, ''), alert_code),
                entity_type = ?,
                entity_id = ?,
                document_number = COALESCE(NULLIF(?, ''), document_number),
                note = COALESCE(NULLIF(?, ''), note)
            WHERE id = ?
          `).run(alertId, alertCode, tgt.entityType, tgt.entityId, evidenceDocumentNumber, evidenceNote, att.id);
        } else {
          const exists = await dbConn.prepare(
            'SELECT id FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ? AND stored_path = ? LIMIT 1',
          ).get(tgt.entityType, tgt.entityId, att.stored_path).catch(() => null);
          if (!exists) {
            await dbConn.prepare(`
              INSERT INTO alert_evidence_attachments (
                id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
                file_name, stored_path, mime_type, file_size, note, created_by, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              randomUUID(),
              alertId || att.alert_id || '',
              alertCode || att.alert_code || '',
              tgt.entityType,
              tgt.entityId,
              att.evidence_type || 'supporting_document',
              evidenceDocumentNumber || att.document_number || '',
              att.file_name,
              att.stored_path,
              att.mime_type,
              att.file_size,
              evidenceNote || att.note || '',
              actorId || att.created_by || null,
              now,
            );
          }
        }
      }
    }
  } else if (verifiedSystemEvidence && cleanTargets.length > 0) {
    // Also record a verified system-link evidence row so compliance checks recognize it
    const isCopiedAttachment = verifiedSystemEvidence.entityType === 'evidence_attachment' && Boolean(verifiedSystemMeta?.storedPath);
    const isDriveFile = verifiedSystemEvidence.entityType === 'file_node' && Boolean(verifiedSystemMeta?.fileName);
    const evTypeToSave = isCopiedAttachment
      ? (verifiedSystemMeta.evidenceType || 'supporting_document')
      : isDriveFile
        ? 'web_file_linked'
        : 'system_linked_doc';
    const docNumToSave = isCopiedAttachment
      ? (evidenceDocumentNumber || verifiedSystemMeta.documentNumber || verifiedSystemMeta.fileName)
      : isDriveFile
        ? (evidenceDocumentNumber || verifiedSystemMeta.fileName)
        : `${verifiedSystemEvidence.entityType}:${verifiedSystemEvidence.entityId}`;
    const fileNameToSave = isCopiedAttachment
      ? verifiedSystemMeta.fileName
      : isDriveFile
        ? verifiedSystemMeta.fileName
        : (evidenceDocumentNumber || `${verifiedSystemEvidence.entityType}:${verifiedSystemEvidence.entityId}`);
    const storedPathToSave = isCopiedAttachment ? verifiedSystemMeta.storedPath : '';
    const mimeToSave = isCopiedAttachment || isDriveFile ? (verifiedSystemMeta.mimeType || 'application/octet-stream') : 'application/json';
    const sizeToSave = isCopiedAttachment || isDriveFile ? Number(verifiedSystemMeta.fileSize || 0) : 0;
    const noteToSave = evidenceNote || (isDriveFile
      ? `Chọn tệp có sẵn trên web (${verifiedSystemMeta.fileName})`
      : isCopiedAttachment
        ? (verifiedSystemMeta.note || 'Dùng lại tệp chứng từ đã tải lên trên web')
        : 'Lấy từ sao kê ngân hàng hoặc hóa đơn có sẵn');
    for (const tgt of cleanTargets) {
      const exists = await dbConn.prepare(
        'SELECT id FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ? AND evidence_type = ? AND document_number = ? LIMIT 1',
      ).get(tgt.entityType, tgt.entityId, evTypeToSave, docNumToSave).catch(() => null);
      if (!exists) {
        await dbConn.prepare(`
          INSERT INTO alert_evidence_attachments (
            id, alert_id, alert_code, entity_type, entity_id, evidence_type, document_number,
            file_name, stored_path, mime_type, file_size, note, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          randomUUID(),
          alertId || '',
          alertCode || '',
          tgt.entityType,
          tgt.entityId,
          evTypeToSave,
          docNumToSave,
          fileNameToSave,
          storedPathToSave,
          mimeToSave,
          sizeToSave,
          noteToSave,
          actorId || null,
          now,
        );
      }
    }
  }

  return {
    guide,
    attachmentsCount: validAttachments.length,
    verifiedSystemEvidence,
    verifiedSystemMeta,
  };
}

function formatDateVnSafe(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
}

export function enrichAffectedItemRow(item, fallbackSeverity = 'warning', { dialogKind = '', alertCode = '' } = {}) {
  if (!item || typeof item !== 'object') return item;
  const vals = item.values || {};
  const label = String(item.label || '');
  const parts = label.split(/\s*(?:\u00b7|-)\s*/).map((s) => s.trim()).filter(Boolean);

  const code = String(
    item.code
    || vals.invoiceNumber
    || vals.referenceCode
    || vals.code
    || vals.employeeCode
    || parts[0]
    || item.id
    || '',
  ).trim();

  const date = String(
    item.date
    || vals.docDate
    || vals.transactionDate
    || vals.issuedDate
    || vals.dueDate
    || vals.startDate
    || vals.endDate
    || vals.entryDate
    || parts.find((p) => /^\d{4}-\d{2}-\d{2}/.test(p))
    || '',
  ).slice(0, 10);

  const party = String(
    item.party
    || vals.partnerName
    || vals.buyerName
    || vals.counterparty
    || vals.employeeName
    || vals.fullName
    || vals.name
    || vals.accountHolder
    || '',
  ).trim();

  const amountNum = item.amount !== undefined
    ? toVndInt(item.amount)
    : (vals.amount !== undefined
      ? toVndInt(vals.amount)
      : (vals.salary !== undefined ? toVndInt(vals.salary) : undefined));

  const summary = String(
    item.summary
    || vals.description
    || vals.title
    || vals.itemName
    || vals.note
    || (parts.length > 2 ? parts.slice(2).join(' - ') : label),
  ).trim();

  const isPurchaseSideContext = dialogKind === 'create_purchase_order'
    || String(alertCode || '') === 'CASH_OUT_WITHOUT_PURCHASE_DOC'
    || String(alertCode || '') === 'PURCHASE_REQUEST_WITHOUT_PO';
  const isGenuinePaymentServiceVendor = isPurchaseSideContext && /(công ty cổ phần sepay|cong ty co phan sepay|sepay|pay2s|payoo|vnpay)/i.test(party);

  let warningTag = String(item.warningTag || '').trim();
  let severity = item.severity || fallbackSeverity;
  if (!warningTag && party && !isGenuinePaymentServiceVendor) {
    const inter = detectPaymentIntermediaryBuyer(party);
    if (inter.isIntermediary) {
      warningTag = isPurchaseSideContext
        ? `Chi qua trung gian (${inter.matchedProvider}) - cần hóa đơn người bán`
        : `Đang ghi nhầm tên ví thanh toán (${inter.matchedProvider})`;
      severity = 'error';
    }
  }

  let entityType = String(item.entityType || vals.sourceEntityType || '').trim();
  let entityId = String(item.entityId || vals.sourceEntityId || '').trim();
  if (!entityType && typeof item.id === 'string' && item.id.includes(':')) {
    const sep = item.id.indexOf(':');
    entityType = item.id.slice(0, sep);
    entityId = item.id.slice(sep + 1);
  }

  const docLines = Array.isArray(item.docLines) && item.docLines.length > 0
    ? item.docLines.map((x) => String(x || '').trim()).filter(Boolean)
    : (code ? [code] : []);

  const issueText = String(item.issueText || '').trim();
  const fixPreview = String(item.fixPreview || '').trim();

  const details = Array.isArray(item.details) && item.details.length > 0
    ? item.details
    : [
        { label: 'Chứng từ / Mục', value: docLines.join(' / ') || code || '-' },
        ...(date ? [{ label: 'Ngày', value: formatDateVnSafe(date) }] : []),
        ...(party ? [{ label: 'Khách hàng / Đối tượng', value: party }] : []),
        ...(amountNum !== undefined && amountNum > 0 ? [{ label: 'Số tiền', value: `${amountNum.toLocaleString('vi-VN')} đ` }] : []),
        ...(summary ? [{ label: 'Nội dung', value: summary }] : []),
        ...(item.evidenceSummary ? [{ label: 'Chứng từ đang có', value: item.evidenceSummary }] : []),
        ...(issueText ? [{ label: 'Vấn đề phát hiện', value: issueText }] : []),
        ...(fixPreview ? [{ label: 'Cách xử lý gợi ý', value: fixPreview }] : []),
      ];

  return {
    ...item,
    code,
    docLines,
    date,
    party,
    summary,
    issueText,
    fixPreview,
    ...(amountNum !== undefined ? { amount: amountNum } : {}),
    status: item.status || '',
    severity,
    warningTag,
    evidenceSummary: item.evidenceSummary || '',
    entityType,
    entityId,
    ...(item.directRoute ? { directRoute: String(item.directRoute).trim() } : {}),
    details,
  };
}

export const SHARED_BULK_DIALOG_KINDS = new Set([
  'assign_shop_source',
  'fix_einvoice_buyer_name',
  'fix_sales_doc_buyer',
  'fix_cash_intermediary_buyer',
  'fix_cross_doc_buyer_mismatch',
  'fix_crm_intermediary_customer',
  'reset_shop_buyer_default',
  'approve_cash_vouchers',
  'cancel_duplicate_vouchers',
  'update_employee_dept',
  'update_inactive_user',
  'approve_pending_documents',
  'update_shop_item',
  'fix_einvoice_draft_item',
  'fix_gl_entry_date',
  'update_digital_cert',
  'update_asset_useful_life',
]);

const ALLOWED_04SS_WEB_FILE_EXT_RE = /\.(pdf|xml|png|jpe?g|webp)$/i;
const RELEVANT_04SS_NAME_RE = /(04[\s_-]*ss|sai[\s_-]*sot|dieu[\s_-]*chinh|thay[\s_-]*the|huy[\s_-]*hd|hoa[\s_-]*don|hoadon)/i;
const RELEVANT_INVOICE_DOC_NAME_RE = /(hoa[\s_-]*don|hoadon|(^|[\s_-])inv([\s_-]|$|\d)|invoice|bill|receipt|04[\s_-]*ss|01[\s_-]*ntnn|ntnn|01[\s_-]*tndn|gtgt|vat|thue|giay[\s_-]*nop|bien[\s_-]*lai|chung[\s_-]*tu|sao[\s_-]*ke|etax)/i;
const EXCLUDED_NON_INVOICE_NAME_RE = /^(hdld|hdcv|hdcp|hddv|nda|bhxh|tom_tat_bhxh|van_ban_moi|tai_lieu_moi|desktop|report)/i;

function isRelevantWebFileForAlert(fileName, { is04ssDialog = false, invoiceTokens = [] } = {}) {
  const name = String(fileName || '').trim();
  if (!name) return false;
  if (EXCLUDED_NON_INVOICE_NAME_RE.test(name)) return false;
  if (!ALLOWED_04SS_WEB_FILE_EXT_RE.test(name)) return false;
  if (is04ssDialog) {
    if (RELEVANT_04SS_NAME_RE.test(name)) return true;
    return invoiceTokens.some((tok) => tok.length >= 3 && name.toLowerCase().includes(tok.toLowerCase()));
  }
  return RELEVANT_INVOICE_DOC_NAME_RE.test(name);
}

async function loadExistingWebEvidenceOptions(dbConn, { alertCode = '', dialogKind = '', affectedItems = [], existing = [] } = {}) {
  const seen = new Set();
  const merged = [];
  const pushOpt = (opt) => {
    const val = String(opt?.value || '').trim();
    if (!val || seen.has(val)) return;
    seen.add(val);
    merged.push(opt);
  };
  for (const opt of (Array.isArray(existing) ? existing : [])) {
    pushOpt(opt);
  }

  const is04ssDialog = dialogKind === 'record_einvoice_04ss_evidence' || alertCode === 'EINVOICE_NON_SALES_INTERNAL';
  const invoiceTokens = [...new Set(
    (Array.isArray(affectedItems) ? affectedItems : [])
      .flatMap((it) => [it.code, it.values?.invoiceCode, it.values?.referenceCode])
      .map((s) => String(s || '').replace(/^HĐ\s*/i, '').trim())
      .filter((s) => s.length >= 3),
  )];
  const isPurchaseOrTaxSide = is04ssDialog ? false : [
    'create_purchase_order',
    'create_or_post_input_invoice',
    'declare_foreign_contractor_tax',
    'create_gl_adjustment',
    'create_inventory_receipt',
    'record_tax_payment',
  ].includes(dialogKind);
  const isSaleSide = [
    'create_sales_order',
    'create_cash_voucher',
  ].includes(dialogKind);

  const [uploadedRows, driveFiles, inputInvRows, financeDocRows] = await Promise.all([
    is04ssDialog
      ? dbConn.prepare(
          "SELECT id, file_name, document_number, file_size, created_at FROM alert_evidence_attachments WHERE COALESCE(stored_path, '') <> '' AND file_size > 0 AND (alert_code = 'EINVOICE_NON_SALES_INTERNAL' OR evidence_type IN ('einvoice_04ss_notice', 'einvoice_adjust_zero', 'einvoice_replace_proof')) ORDER BY created_at DESC LIMIT 40",
        ).all().catch(() => [])
      : dbConn.prepare(
          "SELECT id, file_name, document_number, file_size, created_at FROM alert_evidence_attachments WHERE COALESCE(stored_path, '') <> '' AND file_size > 0 ORDER BY created_at DESC LIMIT 40",
        ).all().catch(() => []),
    dbConn.prepare(
      "SELECT id, name, mime_type, size, updated_at FROM file_nodes WHERE node_type = 'file' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 120",
    ).all().catch(() => []),
    isPurchaseOrTaxSide
      ? dbConn.prepare(
          "SELECT id, invoice_series, invoice_number, invoice_date, seller_name, seller_tax_code, subtotal_amount, vat_rate, vat_amount, total_amount FROM finance_input_einvoices WHERE status <> 'cancelled' ORDER BY invoice_date DESC LIMIT 50",
        ).all().catch(() => [])
      : Promise.resolve([]),
    isPurchaseOrTaxSide || isSaleSide
      ? dbConn.prepare(
          `SELECT id, code, document_type, partner_name, amount, document_date, description FROM finance_documents WHERE status <> 'Đã hủy' AND document_type = ? ORDER BY document_date DESC LIMIT 40`,
        ).all(isPurchaseOrTaxSide ? 'purchase' : 'sale').catch(() => [])
      : Promise.resolve([]),
  ]);

  for (const ii of inputInvRows) {
    const invCode = `${ii.invoice_series || ''}${ii.invoice_number || ii.id.slice(0, 8)}`.trim();
    const amt = toVndInt(ii.total_amount);
    pushOpt({
      value: `finance_input_einvoice:${ii.id}`,
      label: `[HĐ đầu vào] ${invCode} - ${amt.toLocaleString('vi-VN')} đ${ii.seller_name ? ` - ${ii.seller_name}` : ''}${ii.invoice_date ? ` (${String(ii.invoice_date).slice(0, 10)})` : ''}`,
      kind: 'finance_input_einvoice',
      amount: amt,
      date: String(ii.invoice_date || '').slice(0, 10),
      autoFill: {
        documentNumber: invCode,
        invoiceSeries: ii.invoice_series || '',
        invoiceNumber: ii.invoice_number || '',
        issuedDate: String(ii.invoice_date || '').slice(0, 10),
        sellerName: ii.seller_name || '',
        sellerTaxCode: ii.seller_tax_code || '',
        partnerName: ii.seller_name || '',
        subtotalAmount: toVndInt(ii.subtotal_amount),
        vatRate: Number(ii.vat_rate || 0),
        vatAmount: toVndInt(ii.vat_amount),
        totalAmount: amt,
        amount: amt,
      },
    });
  }

  for (const doc of financeDocRows) {
    const amt = toVndInt(doc.amount);
    const kindLabel = doc.document_type === 'purchase' ? 'Chứng từ mua' : 'Chứng từ bán';
    pushOpt({
      value: `finance_document:${doc.id}`,
      label: `[${kindLabel}] ${doc.code || doc.id.slice(0, 8)} - ${amt.toLocaleString('vi-VN')} đ${doc.partner_name ? ` - ${doc.partner_name}` : ''}`,
      kind: 'finance_document',
      amount: amt,
      date: String(doc.document_date || '').slice(0, 10),
      autoFill: {
        documentNumber: doc.code || '',
        partnerName: doc.partner_name || '',
        amount: amt,
        description: doc.description || '',
      },
    });
  }

  for (const att of uploadedRows) {
    const docTag = att.document_number && att.document_number !== att.file_name ? ` (${att.document_number})` : '';
    pushOpt({
      value: `evidence_attachment:${att.id}`,
      label: `[Tệp đã tải] ${att.file_name}${docTag}`,
      kind: 'evidence_attachment',
      downloadPath: `/alerts/evidence/${encodeURIComponent(att.id)}/download`,
      mimeType: 'application/octet-stream',
      autoFill: {
        documentNumber: att.document_number || att.file_name || '',
      },
    });
  }

  for (const f of driveFiles) {
    if (!isRelevantWebFileForAlert(f.name, { is04ssDialog, invoiceTokens })) continue;
    pushOpt({
      value: `file_node:${f.id}`,
      label: `[Tệp trên web] ${f.name}`,
      kind: 'file_node',
      downloadPath: `/files/${encodeURIComponent(f.id)}/download`,
      mimeType: f.mime_type || 'application/octet-stream',
      autoFill: {
        documentNumber: String(f.name || '').replace(/\.[^.]+$/, ''),
      },
    });
  }

  return merged;
}

export async function enrichPrefillResponse(prefill, dbConn = db) {
  if (!prefill || typeof prefill !== 'object') return prefill;
  const alertCode = prefill.alert?.alertCode || '';
  const dialogKind = prefill.dialogKind || '';
  const fallbackSev = prefill.alert?.severity || 'warning';
  const rawItems = Array.isArray(prefill.affectedItems) ? prefill.affectedItems : [];
  let enrichedItems = rawItems.map((it) => enrichAffectedItemRow(it, fallbackSev, { dialogKind, alertCode }));

  // Attach authenticated proxy links for stored e-invoice PDF/XML without exposing raw vendor URLs
  const einvIds = [...new Set(
    enrichedItems
      .filter((it) => it.entityType === 'tax_hub_einvoice' && it.entityId)
      .map((it) => String(it.entityId).trim()),
  )].slice(0, 500);
  if (einvIds.length > 0) {
    const ph = einvIds.map(() => '?').join(',');
    const fileRows = await dbConn.prepare(
      `SELECT id, pdf_url, xml_url FROM tax_hub_einvoices WHERE id IN (${ph})`,
    ).all(...einvIds).catch(() => []);
    const fileMap = new Map(fileRows.map((r) => [String(r.id), r]));
    enrichedItems = enrichedItems.map((it) => {
      if (it.entityType !== 'tax_hub_einvoice' || !it.entityId) return it;
      const fr = fileMap.get(String(it.entityId));
      if (!fr) return it;
      const hasPdf = Boolean(String(fr.pdf_url || '').trim());
      const hasXml = Boolean(String(fr.xml_url || '').trim());
      if (!hasPdf && !hasXml) return it;
      return {
        ...it,
        hasPdf,
        hasXml,
        ...(hasPdf ? { pdfApiPath: `/tax-hub/einvoices/${encodeURIComponent(fr.id)}/file/pdf` } : {}),
        ...(hasXml ? { xmlApiPath: `/tax-hub/einvoices/${encodeURIComponent(fr.id)}/file/xml` } : {}),
      };
    });
  }

  let hasBuiltInProof = false;
  if (AUTO_BANK_OR_INVOICE_PROOF_KINDS.has(dialogKind)) {
    const sampleTargets = enrichedItems
      .slice(0, 50)
      .filter((it) => it.entityType && it.entityId)
      .map((it) => ({ entityType: it.entityType, entityId: it.entityId }));
    if (sampleTargets.length > 0) {
      const check = await checkTargetsHaveExistingDbProof(dbConn, sampleTargets);
      hasBuiltInProof = check.covered;
    }
  }

  const complianceGuide = prefill.complianceGuide || getAlertComplianceGuide(alertCode, dialogKind, { hasBuiltInProof });
  const resolveMode = SHARED_BULK_DIALOG_KINDS.has(dialogKind) ? 'bulk_shared' : 'per_item';

  const problemSummary = String(prefill.problemSummary || prefill.hint || prefill.alert?.message || '').trim();
  const howToResolve = String(prefill.howToResolve || '').trim();
  const actionHint = String(prefill.actionHint || '').trim();
  const shouldLoadWebEvidence = Boolean(
    complianceGuide?.requiresEvidence
    || complianceGuide?.allowOptionalEvidence
    || (Array.isArray(prefill.existingEvidenceOptions) && prefill.existingEvidenceOptions.length > 0),
  );
  const existingEvidenceOptions = shouldLoadWebEvidence
    ? await loadExistingWebEvidenceOptions(dbConn, {
        alertCode,
        dialogKind,
        affectedItems: enrichedItems,
        existing: prefill.existingEvidenceOptions,
      })
    : [];

  return {
    ...prefill,
    resolveMode,
    problemSummary,
    howToResolve,
    actionHint,
    affectedItems: enrichedItems,
    totalAffectedCount: typeof prefill.totalAffectedCount === 'number' ? prefill.totalAffectedCount : enrichedItems.length,
    complianceGuide,
    existingEvidenceOptions,
  };
}

export function sanitizeIntermediaryBuyerForPrefill(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return DEFAULT_CONSUMER_BUYER_NAME;
  if (detectPaymentIntermediaryBuyer(s).isIntermediary) {
    return DEFAULT_CONSUMER_BUYER_NAME;
  }
  return s;
}
