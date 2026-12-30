import db from './db.mjs';
import {
  confirmLink,
  getEntityLinks,
  getEventsSince,
  getLatestEventCursor,
  registerSseClient,
  rollbackBackfillBatch,
  runHistoricalLinkAuditAndBackfill,
  suggestLinks,
  unlinkWithAudit,
} from './documentLinksEngine.mjs';
import { evaluateContextualAlerts } from './contextualAlertsEngine.mjs';
import { getUserAllowedShopSet } from './shopSourcesEngine.mjs';

export async function handleDocumentLinksAndEventsRequest({
  request,
  response,
  resource,
  url,
  sendJson,
  requireUser,
  requireAdmin,
  readJson,
  recordAuditEvent,
}) {
  if (!resource.startsWith('/document-links') && !resource.startsWith('/events')) {
    return false;
  }

  const method = request.method;

  try {
    if (method === 'GET' && resource === '/events/stream') {
      const actor = await requireUser(request);
      const allowedShopIds = await getUserAllowedShopSet(db, actor, { activeOnly: true });
      const sinceCursor = Number(url.searchParams.get('sinceCursor') || url.searchParams.get('cursor') || 0);
      const companyId = String(url.searchParams.get('companyId') || '').trim();
      const shopId = String(url.searchParams.get('shopId') || '').trim();
      if (shopId && allowedShopIds && !allowedShopIds.has(shopId)) {
        sendJson(response, 403, { message: 'Bạn không có quyền theo dõi cập nhật của cửa hàng này.' });
        return true;
      }
      await registerSseClient(request, response, actor, db, {
        sinceCursor,
        companyId,
        shopId,
        allowedShopIds,
      });
      return true;
    }

    if (method === 'GET' && resource === '/events/since') {
      const actor = await requireUser(request);
      const allowedShopIds = await getUserAllowedShopSet(db, actor, { activeOnly: true });
      const sinceCursor = Number(url.searchParams.get('sinceCursor') || url.searchParams.get('cursor') || 0);
      const companyId = String(url.searchParams.get('companyId') || '').trim();
      const shopId = String(url.searchParams.get('shopId') || '').trim();
      if (shopId && allowedShopIds && !allowedShopIds.has(shopId)) {
        sendJson(response, 403, { message: 'Bạn không có quyền xem cập nhật của cửa hàng này.' });
        return true;
      }
      const [events, latestCursor] = await Promise.all([
        getEventsSince(db, {
          sinceCursor,
          companyId,
          shopId,
          allowedShopIds,
          limit: Number(url.searchParams.get('limit') || 200),
        }),
        getLatestEventCursor(db),
      ]);
      sendJson(response, 200, { events, latestCursor });
      return true;
    }

    // All document-links endpoints require finance/admin authorization
    const actor = await requireAdmin(request);

    if (method === 'GET' && resource === '/document-links') {
      const entityType = String(url.searchParams.get('entityType') || '').trim();
      const entityId = String(url.searchParams.get('entityId') || '').trim();
      const includeUnlinked = url.searchParams.get('includeUnlinked') === '1';
      const includeChain = url.searchParams.get('includeChain') !== '0';
      const data = await getEntityLinks(db, { entityType, entityId, includeUnlinked, includeChain });
      if (!data.exists) {
        sendJson(response, 404, { message: 'Khong tim thay chung tu can xem lien ket.', ...data });
        return true;
      }
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'GET' && resource === '/document-links/suggest') {
      const sourceType = String(url.searchParams.get('sourceType') || '').trim();
      const sourceId = String(url.searchParams.get('sourceId') || '').trim();
      const companyId = String(url.searchParams.get('companyId') || '').trim();
      const shopId = String(url.searchParams.get('shopId') || '').trim();
      const data = await suggestLinks(db, { sourceType, sourceId, companyId, shopId });
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'POST' && resource === '/document-links/confirm') {
      const body = await readJson(request);
      const result = await confirmLink(db, {
        ...body,
        actorId: actor.id,
        idempotencyKey: String(request.headers['x-request-key'] || request.headers['idempotency-key'] || body.idempotencyKey || '').trim(),
      });
      await recordAuditEvent?.(actor.id, 'document_link.confirm_api', 'document_links', result.link?.id || '', {
        sourceType: body.sourceType,
        sourceId: body.sourceId,
        targetType: body.targetType,
        targetId: body.targetId,
        linkType: body.linkType,
        allocatedAmount: result.link?.allocatedAmount || 0,
      });
      await evaluateContextualAlerts(db, { trigger: 'link_confirmed' }).catch(() => {});
      sendJson(response, result.created ? 201 : 200, result);
      return true;
    }

    if (method === 'POST' && resource === '/document-links/unlink') {
      const body = await readJson(request);
      const result = await unlinkWithAudit(db, {
        linkId: body.linkId,
        reason: body.reason,
        actorId: actor.id,
      });
      await recordAuditEvent?.(actor.id, 'document_link.unlink_api', 'document_links', body.linkId || '', {
        reason: body.reason,
      });
      await evaluateContextualAlerts(db, { trigger: 'link_unlinked' }).catch(() => {});
      sendJson(response, 200, result);
      return true;
    }

    if (method === 'POST' && resource === '/document-links/backfill') {
      const body = await readJson(request);
      const result = await runHistoricalLinkAuditAndBackfill(db, {
        dryRun: body.dryRun !== false,
        batchId: body.batchId || '',
        companyId: body.companyId || '',
        actorId: actor.id,
      });
      await recordAuditEvent?.(actor.id, 'document_link.backfill', 'document_links', result.batchId, {
        dryRun: result.dryRun,
        stats: result.stats,
      });
      sendJson(response, 200, result);
      return true;
    }

    if (method === 'POST' && resource === '/document-links/backfill/rollback') {
      const body = await readJson(request);
      const result = await rollbackBackfillBatch(db, body.batchId, actor.id);
      await recordAuditEvent?.(actor.id, 'document_link.backfill_rollback', 'document_links', body.batchId || '', result);
      sendJson(response, 200, result);
      return true;
    }

    return false;
  } catch (err) {
    if (err?.statusCode) {
      sendJson(response, err.statusCode, {
        message: err.message,
        code: err.code || 'DOCUMENT_LINK_ERROR',
        ...(err.details ? { details: err.details } : {}),
      });
      return true;
    }
    throw err;
  }
}
