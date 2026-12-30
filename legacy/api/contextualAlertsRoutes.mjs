import db from './db.mjs';
import { safeJsonParse } from './documentLinksEngine.mjs';
import {
  evaluateContextualAlerts,
  grantAlertException,
  listContextualAlerts,
  resolveOrDismissAlert,
  validateInlineContext,
} from './contextualAlertsEngine.mjs';
import {
  buildAlertPrefill,
  buildAlertPrefillByCode,
  executeAlertQuickResolve,
} from './alertQuickResolveEngine.mjs';
import {
  deleteAlertEvidenceAttachment,
  listAlertEvidenceAttachments,
  readAlertEvidenceFile,
  saveAlertEvidenceAttachment,
} from './alertComplianceGuide.mjs';
import { getUserAllowedShopSet } from './shopSourcesEngine.mjs';
import { parseAnyInvoiceDocumentXml } from './inputEInvoiceRules.mjs';

let lastAutoEvaluatedAt = 0;
const AUTO_EVAL_TTL_MS = 45_000;

export function invalidateAlertEvalCache() {
  lastAutoEvaluatedAt = 0;
}

async function resolveActorAlertScope(actor) {
  if (!actor) return { allowedModules: new Set(), allowedShopIds: new Set(['__none__']) };
  if (actor.role === 'ADMIN' && !actor.delegatedRoleCode) {
    return { allowedModules: null, allowedShopIds: null };
  }
  const allowedShopIds = await getUserAllowedShopSet(db, actor, { activeOnly: true });
  const allowedModules = new Set();
  if (actor.role_code) {
    const roleRow = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'admin_roles' AND record_key = ? LIMIT 1")
      .get(String(actor.role_code).toUpperCase()).catch(() => null);
    const perms = roleRow ? safeJsonParse(roleRow.payload_json, {}).permissions || {} : {};
    if (perms.finance?.read) {
      for (const m of ['einvoices', 'cash', 'bank', 'sales', 'receivables', 'payables', 'purchasing', 'inventory', 'assets', 'ledger', 'tax', 'loans', 'advances', 'prepaid', 'budget', 'digital_signature']) {
        allowedModules.add(m);
      }
    }
    if (perms.hr?.read) {
      for (const m of ['hr', 'contracts', 'attendance', 'proposals']) allowedModules.add(m);
    }
    if (perms.crm?.read) allowedModules.add('crm');
    if (perms.plans?.read || perms.tasks?.read) {
      allowedModules.add('tasks');
      allowedModules.add('plans');
    }
    if (perms.documents?.read) allowedModules.add('documents');
    if (perms.workflows?.read) allowedModules.add('workflows');
    if (perms.tickets?.read) allowedModules.add('tickets');
    if (perms.insurance?.read || perms.hr?.read) allowedModules.add('insurance');
    if (perms.finance?.read || perms.hr?.read) allowedModules.add('payroll');
    if (perms.contracts?.read || perms.documents?.read) allowedModules.add('contracts');
  }
  return { allowedModules, allowedShopIds };
}

export async function handleContextualAlertsRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireUser,
  requireAdmin,
  readJson,
  requireOpenCashPeriod,
  recordAuditEvent,
}) {
  if (!resource.startsWith('/alerts')) return false;
  const method = request.method;

  try {
    if (method === 'GET' && resource === '/alerts') {
      const actor = await requireUser(request);
      const scopes = await resolveActorAlertScope(actor);
      const nowMs = Date.now();
      const shouldEvaluate = url.searchParams.get('refresh') === '1'
        || lastAutoEvaluatedAt === 0
        || (nowMs - lastAutoEvaluatedAt) > AUTO_EVAL_TTL_MS;
      if (shouldEvaluate) {
        lastAutoEvaluatedAt = nowMs;
        await evaluateContextualAlerts(db, {
          companyId: String(url.searchParams.get('companyId') || '').trim(),
          shopId: String(url.searchParams.get('shopId') || '').trim(),
          trigger: url.searchParams.get('refresh') === '1' ? 'query_refresh' : 'auto_ttl',
        }).catch(() => {});
      }
      const reqShopId = String(url.searchParams.get('shopId') || '').trim();
      if (reqShopId && scopes.allowedShopIds && !scopes.allowedShopIds.has(reqShopId)) {
        sendJson(response, 403, { message: 'Ban khong co quyen xem canh bao cua shop nay.' });
        return true;
      }
      const res = await listContextualAlerts(db, {
        companyId: String(url.searchParams.get('companyId') || '').trim(),
        shopId: reqShopId,
        moduleKey: String(url.searchParams.get('moduleKey') || 'all').trim(),
        severity: String(url.searchParams.get('severity') || 'all').trim(),
        status: String(url.searchParams.get('status') || 'open').trim(),
        entityType: String(url.searchParams.get('entityType') || '').trim(),
        entityId: String(url.searchParams.get('entityId') || '').trim(),
        search: String(url.searchParams.get('search') || '').trim(),
        allowedModules: scopes.allowedModules,
        allowedShopIds: scopes.allowedShopIds,
        limit: Number(url.searchParams.get('limit') || 200),
      });
      sendJson(response, 200, res);
      return true;
    }

    if (method === 'POST' && resource === '/alerts/validate-inline') {
      await requireUser(request);
      const body = await readJson(request);
      const result = await validateInlineContext(db, body || {});
      sendJson(response, 200, result);
      return true;
    }

    if (method === 'GET' && resource === '/alerts/evidence') {
      await requireUser(request);
      const list = await listAlertEvidenceAttachments(db, {
        entityType: String(url.searchParams.get('entityType') || '').trim(),
        entityId: String(url.searchParams.get('entityId') || '').trim(),
        alertCode: String(url.searchParams.get('alertCode') || '').trim(),
      });
      sendJson(response, 200, { attachments: list });
      return true;
    }

    if (method === 'POST' && resource === '/alerts/evidence/upload') {
      const userActor = await requireUser(request);
      const body = await readJson(request);
      const attachment = await saveAlertEvidenceAttachment(db, {
        alertId: body?.alertId || '',
        alertCode: body?.alertCode || '',
        entityType: body?.entityType || '',
        entityId: body?.entityId || '',
        evidenceType: body?.evidenceType || 'supporting_document',
        documentNumber: body?.documentNumber || '',
        fileName: body?.fileName || '',
        mimeType: body?.mimeType || 'application/octet-stream',
        contentBase64: body?.contentBase64 || '',
        note: body?.note || '',
        actorId: userActor?.id || '',
      });
      await recordAuditEvent?.(userActor?.id, 'contextual_alerts.evidence_uploaded', 'alert_evidence_attachments', attachment.id, {
        alertCode: attachment.alertCode,
        fileName: attachment.fileName,
        fileSize: attachment.fileSize,
      });
      let parsedDocument = null;
      const lowerName = String(body?.fileName || '').toLowerCase();
      const lowerMime = String(body?.mimeType || '').toLowerCase();
      if (lowerName.endsWith('.xml') || lowerMime.includes('xml')) {
        try {
          const cleanB64 = String(body?.contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
          const xmlText = Buffer.from(cleanB64, 'base64').toString('utf8');
          parsedDocument = parseAnyInvoiceDocumentXml(xmlText);
        } catch {
          parsedDocument = null;
        }
      }
      sendJson(response, 201, { attachment, parsedDocument });
      return true;
    }

    const evDownloadMatch = /^\/alerts\/evidence\/([^/]+)\/download$/.exec(resource);
    if (method === 'GET' && evDownloadMatch) {
      await requireUser(request);
      const evId = decodeURIComponent(evDownloadMatch[1]);
      const fileObj = await readAlertEvidenceFile(db, evId);
      response.writeHead(200, {
        'Content-Type': fileObj.mimeType || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${encodeURIComponent(fileObj.fileName)}"`,
        'Content-Length': String(fileObj.buffer.length),
      });
      response.end(fileObj.buffer);
      return true;
    }

    const evDeleteMatch = /^\/alerts\/evidence\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && evDeleteMatch) {
      const userActor = await requireUser(request);
      const evId = decodeURIComponent(evDeleteMatch[1]);
      const delRes = await deleteAlertEvidenceAttachment(db, evId);
      await recordAuditEvent?.(userActor?.id, 'contextual_alerts.evidence_deleted', 'alert_evidence_attachments', evId, {});
      sendJson(response, 200, delRes);
      return true;
    }

    const actor = await requireAdmin(request);

    if (method === 'POST' && resource === '/alerts/evaluate') {
      const body = await readJson(request).catch(() => ({}));
      const stats = await evaluateContextualAlerts(db, {
        companyId: String(body?.companyId || '').trim(),
        shopId: String(body?.shopId || '').trim(),
        trigger: 'manual',
      });
      await recordAuditEvent?.(actor.id, 'contextual_alerts.evaluate', 'contextual_alerts', 'batch', stats);
      sendJson(response, 200, stats);
      return true;
    }

    if (method === 'GET' && resource === '/alerts/exceptions') {
      const rows = await db.prepare('SELECT * FROM alert_exceptions ORDER BY created_at DESC LIMIT 200').all();
      sendJson(response, 200, { exceptions: rows });
      return true;
    }

    if (method === 'GET' && resource === '/alerts/prefill-by-code') {
      const alertCode = String(url.searchParams.get('alertCode') || '').trim();
      if (actor.delegatedRoleCode && alertCode === 'DOCUMENT_PENDING_REVIEW') {
        sendJson(response, 403, { message: 'Chỉ quản trị viên được xem toàn bộ hợp đồng.' });
        return true;
      }
      const data = await buildAlertPrefillByCode(db, alertCode);
      sendJson(response, 200, data);
      return true;
    }

    const prefillMatch = /^\/alerts\/([^/]+)\/prefill$/.exec(resource);
    if (method === 'GET' && prefillMatch) {
      const alertId = decodeURIComponent(prefillMatch[1]);
      if (actor.delegatedRoleCode && (await db.prepare('SELECT alert_code FROM contextual_alerts WHERE id = ?').get(alertId))?.alert_code === 'DOCUMENT_PENDING_REVIEW') {
        sendJson(response, 403, { message: 'Chỉ quản trị viên được xem toàn bộ hợp đồng.' });
        return true;
      }
      const data = await buildAlertPrefill(db, alertId);
      sendJson(response, 200, data);
      return true;
    }

    const quickResolveMatch = /^\/alerts\/([^/]+)\/quick-resolve$/.exec(resource);
    if (method === 'POST' && quickResolveMatch) {
      const alertId = decodeURIComponent(quickResolveMatch[1]);
      const body = await readJson(request).catch(() => ({}));
      const result = await executeAlertQuickResolve(db, {
        requireOpenCashPeriod,
        alertId,
        dialogKind: body?.dialogKind || '',
        values: body?.values || {},
        selectedItemIds: Array.isArray(body?.selectedItemIds) ? body.selectedItemIds : [],
        evidenceAttachmentIds: Array.isArray(body?.evidenceAttachmentIds) ? body.evidenceAttachmentIds : [],
        linkedEvidenceId: String(body?.linkedEvidenceId || '').trim(),
        evidenceDocumentNumber: String(body?.evidenceDocumentNumber || '').trim(),
        evidenceNote: String(body?.evidenceNote || '').trim(),
        actor,
        recordAuditEvent,
      });
      lastAutoEvaluatedAt = Date.now();
      sendJson(response, 200, result);
      return true;
    }

    const exMatch = /^\/alerts\/([^/]+)\/exception$/.exec(resource);
    if (method === 'POST' && exMatch) {
      const alertId = decodeURIComponent(exMatch[1]);
      const body = await readJson(request);
      const result = await grantAlertException(db, {
        alertId,
        reason: body?.reason,
        expiresAt: body?.expiresAt,
        actorId: actor.id,
      });
      await recordAuditEvent?.(actor.id, 'contextual_alerts.exception', 'contextual_alerts', alertId, {
        reason: body?.reason,
        expiresAt: body?.expiresAt,
      });
      sendJson(response, 200, result);
      return true;
    }

    const resMatch = /^\/alerts\/([^/]+)\/(resolve|dismiss)$/.exec(resource);
    if (method === 'POST' && resMatch) {
      const alertId = decodeURIComponent(resMatch[1]);
      const mode = resMatch[2] === 'dismiss' ? 'dismissed' : 'resolved';
      const body = await readJson(request).catch(() => ({}));
      const result = await resolveOrDismissAlert(db, {
        alertId,
        mode,
        note: body?.note || '',
        actorId: actor.id,
      });
      sendJson(response, 200, result);
      return true;
    }

    return false;
  } catch (err) {
    if (err?.statusCode) {
      sendJson(response, err.statusCode, {
        message: err.message,
        code: err.code || 'ALERT_ERROR',
      });
      return true;
    }
    throw err;
  }
}
