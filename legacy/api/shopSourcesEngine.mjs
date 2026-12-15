import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import {
  createLinkError,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';

export const SHOP_CHANNEL_TYPES = Object.freeze(['web', 'marketplace', 'pos', 'b2b', 'other']);

export function normalizeShopRow(row) {
  if (!row) return null;
  const allowedUserIds = safeJsonParse(row.allowed_user_ids_json, []);
  return {
    id: row.id,
    companyId: row.company_id || '',
    code: row.code,
    name: row.name,
    channelType: row.channel_type || 'web',
    platform: row.platform || '',
    defaultCashAccount: row.default_cash_account || '',
    defaultBankAccountId: row.default_bank_account_id || '',
    defaultRevenueAccount: row.default_revenue_account || '511',
    defaultReceivableAccount: row.default_receivable_account || '131',
    taxMode: row.tax_mode || 'enterprise_vat',
    allowedUserIds: Array.isArray(allowedUserIds) ? allowedUserIds : [],
    status: row.status || 'active',
    notes: row.notes || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
  };
}

export async function getUserAllowedShopSet(dbConn = db, actor) {
  if (!actor) return new Set(['__none__']);
  if (actor.role === 'ADMIN') return null;
  const rows = await dbConn.prepare('SELECT id, allowed_user_ids_json, status FROM shop_sources').all();
  if (rows.length === 0) return null;
  const allowed = new Set();
  for (const r of rows) {
    const list = safeJsonParse(r.allowed_user_ids_json, []);
    if (!Array.isArray(list) || list.length === 0 || list.includes(actor.id)) {
      allowed.add(r.id);
    }
  }
  return allowed;
}

export async function validateAndNormalizeShopFields(dbConn = db, {
  shopId = '',
  allocations = [],
  totalAmount = 0,
  companyId = '',
} = {}) {
  const cleanShopId = String(shopId || '').trim();
  const rawList = Array.isArray(allocations) ? allocations : [];
  const allShops = await dbConn.prepare('SELECT id, code, name, company_id, status FROM shop_sources').all();
  const byId = new Map(allShops.map((s) => [s.id, s]));

  if (cleanShopId && allShops.length > 0 && !byId.has(cleanShopId)) {
    throw createLinkError(422, `Cua hang / nguon thu (${cleanShopId}) khong ton tai.`, 'INVALID_SHOP_ID');
  }
  if (cleanShopId && companyId) {
    const s = byId.get(cleanShopId);
    if (s?.company_id && s.company_id !== companyId) {
      throw createLinkError(409, 'Shop khong thuoc phap nhan cua chung tu.', 'SHOP_COMPANY_MISMATCH');
    }
  }

  if (rawList.length === 0) {
    const shopObj = cleanShopId ? byId.get(cleanShopId) : null;
    return {
      shopId: cleanShopId,
      shopName: shopObj?.name || '',
      allocations: [],
    };
  }

  const normalized = [];
  const seen = new Set();
  let sum = 0;
  for (let i = 0; i < rawList.length; i += 1) {
    const line = rawList[i] || {};
    const sid = String(line.shopId || '').trim();
    if (!sid) throw createLinkError(422, `Dong phan bo shop thu ${i + 1} thieu ma shop.`, 'MISSING_ALLOCATION_SHOP');
    if (allShops.length > 0 && !byId.has(sid)) {
      throw createLinkError(422, `Shop "${sid}" o dong thu ${i + 1} khong ton tai.`, 'INVALID_ALLOCATION_SHOP');
    }
    if (seen.has(sid)) {
      throw createLinkError(422, `Shop "${sid}" bi trung trong bang phan bo.`, 'DUPLICATE_ALLOCATION_SHOP');
    }
    seen.add(sid);
    const amt = toVndInt(line.amount);
    if (amt <= 0) {
      throw createLinkError(422, `So tien phan bo cho shop "${sid}" phai la so nguyen duong.`, 'INVALID_ALLOCATION_AMOUNT');
    }
    const sObj = byId.get(sid);
    if (companyId && sObj?.company_id && sObj.company_id !== companyId) {
      throw createLinkError(409, `Shop "${sObj.name}" khong thuoc phap nhan cua chung tu.`, 'SHOP_COMPANY_MISMATCH');
    }
    sum += amt;
    normalized.push({
      shopId: sid,
      shopName: String(line.shopName || sObj?.name || sid).trim(),
      shopCode: sObj?.code || '',
      amount: amt,
      note: String(line.note || '').trim().slice(0, 300),
    });
  }

  const expectedTotal = toVndInt(totalAmount);
  if (expectedTotal > 0 && sum !== expectedTotal) {
    throw createLinkError(422, `Tong phan bo cac shop (${sum.toLocaleString('vi-VN')} d) khong khop gia tri phieu (${expectedTotal.toLocaleString('vi-VN')} d).`, 'ALLOCATION_SUM_MISMATCH');
  }

  return {
    shopId: normalized.length === 1 ? normalized[0].shopId : (cleanShopId || normalized[0]?.shopId || ''),
    shopName: normalized.length === 1 ? normalized[0].shopName : (normalized.length > 1 ? `Phan bo ${normalized.length} shop` : ''),
    allocations: normalized,
  };
}

export async function computeShopReport(dbConn = db, {
  companyId = '',
  shopId = '',
  dateFrom = '',
  dateTo = '',
  allowedShopIds = null,
} = {}) {
  const [shops, cashRows, einvRows, bankRows] = await Promise.all([
    dbConn.prepare('SELECT * FROM shop_sources ORDER BY name ASC').all(),
    dbConn.prepare("SELECT id, transaction_type, amount, transaction_date, status, company_id, shop_id, allocations_json FROM finance_cash_transactions WHERE status = 'Đã hoàn thành'").all(),
    dbConn.prepare("SELECT id, status, subtotal_amount, vat_amount, total_amount, issued_date, company_id, shop_id FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted')").all(),
    dbConn.prepare('SELECT id, transfer_type, amount, transaction_date, company_id, shop_id FROM tax_hub_bank_transactions').all(),
  ]);

  const bucketMap = new Map();
  const ensureBucket = (id, meta = {}) => {
    const key = id || '__unassigned__';
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        shopId: key,
        code: meta.code || (key === '__unassigned__' ? 'CHUA_GAN' : key),
        name: meta.name || (key === '__unassigned__' ? 'Chưa gắn nguồn / Shop' : key),
        channelType: meta.channelType || 'other',
        cashInVnd: 0,
        cashOutVnd: 0,
        netCashVnd: 0,
        voucherCount: 0,
        einvoiceRevenueVnd: 0,
        einvoiceCount: 0,
        bankInVnd: 0,
        bankOutVnd: 0,
      });
    }
    return bucketMap.get(key);
  };

  for (const s of shops) {
    if (companyId && s.company_id && s.company_id !== companyId) continue;
    if (shopId && s.id !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(s.id)) continue;
    ensureBucket(s.id, { code: s.code, name: s.name, channelType: s.channel_type });
  }

  for (const c of cashRows) {
    if (companyId && c.company_id && c.company_id !== companyId) continue;
    const d = String(c.transaction_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;

    const allocs = safeJsonParse(c.allocations_json, []);
    const entries = Array.isArray(allocs) && allocs.length > 0
      ? allocs.map((al) => ({ sid: al.shopId || '__unassigned__', amt: toVndInt(al.amount) }))
      : [{ sid: c.shop_id || '__unassigned__', amt: toVndInt(c.amount) }];

    for (const ent of entries) {
      if (shopId && ent.sid !== shopId) continue;
      if (allowedShopIds instanceof Set && ent.sid !== '__unassigned__' && !allowedShopIds.has(ent.sid)) continue;
      if (allowedShopIds instanceof Set && ent.sid === '__unassigned__') continue;
      const b = ensureBucket(ent.sid);
      if (c.transaction_type === 'Thu') b.cashInVnd += ent.amt;
      else if (c.transaction_type === 'Chi') b.cashOutVnd += ent.amt;
      b.netCashVnd = b.cashInVnd - b.cashOutVnd;
      b.voucherCount += 1;
    }
  }

  for (const inv of einvRows) {
    if (companyId && inv.company_id && inv.company_id !== companyId) continue;
    const d = String(inv.issued_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;
    const sid = inv.shop_id || '__unassigned__';
    if (shopId && sid !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(sid)) continue;
    const b = ensureBucket(sid);
    b.einvoiceRevenueVnd += toVndInt(inv.total_amount);
    b.einvoiceCount += 1;
  }

  for (const bk of bankRows) {
    if (companyId && bk.company_id && bk.company_id !== companyId) continue;
    const d = String(bk.transaction_date || '').slice(0, 10);
    if (dateFrom && d && d < dateFrom) continue;
    if (dateTo && d && d > dateTo) continue;
    const sid = bk.shop_id || '__unassigned__';
    if (shopId && sid !== shopId) continue;
    if (allowedShopIds instanceof Set && !allowedShopIds.has(sid)) continue;
    const b = ensureBucket(sid);
    if (bk.transfer_type === 'in') b.bankInVnd += toVndInt(bk.amount);
    else if (bk.transfer_type === 'out') b.bankOutVnd += toVndInt(bk.amount);
  }

  return Array.from(bucketMap.values());
}

export async function handleShopSourcesRequest({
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
  if (!resource.startsWith('/shop-sources')) return false;
  const method = request.method;

  try {
    if (method === 'GET' && resource === '/shop-sources') {
      const actor = await requireUser(request);
      const allowedSet = await getUserAllowedShopSet(db, actor);
      const statusParam = String(url.searchParams.get('status') || 'all').trim();
      const companyId = String(url.searchParams.get('companyId') || '').trim();
      const rows = await db.prepare('SELECT * FROM shop_sources ORDER BY name ASC, created_at ASC').all();
      const items = rows.map(normalizeShopRow).filter((s) => {
        if (allowedSet instanceof Set && !allowedSet.has(s.id)) return false;
        if (companyId && s.companyId && s.companyId !== companyId) return false;
        if (statusParam !== 'all' && s.status !== statusParam) return false;
        return true;
      });
      sendJson(response, 200, { shops: items });
      return true;
    }

    if (method === 'GET' && resource === '/shop-sources/report') {
      const actor = await requireUser(request);
      if (actor.role !== 'ADMIN' && !actor.delegatedRoleCode) {
        sendJson(response, 403, { message: 'Ban khong co quyen xem bao cao doanh thu theo shop.' });
        return true;
      }
      const allowedSet = await getUserAllowedShopSet(db, actor);
      const reqShopId = String(url.searchParams.get('shopId') || '').trim();
      if (reqShopId && allowedSet instanceof Set && !allowedSet.has(reqShopId)) {
        sendJson(response, 403, { message: 'Ban khong co quyen truy cap du lieu shop nay.' });
        return true;
      }
      const rows = await computeShopReport(db, {
        companyId: String(url.searchParams.get('companyId') || '').trim(),
        shopId: reqShopId,
        dateFrom: String(url.searchParams.get('dateFrom') || '').trim(),
        dateTo: String(url.searchParams.get('dateTo') || '').trim(),
        allowedShopIds: allowedSet,
      });
      sendJson(response, 200, { report: rows });
      return true;
    }

    const actor = await requireAdmin(request);

    if (method === 'POST' && resource === '/shop-sources') {
      const body = await readJson(request);
      const code = String(body?.code || '').trim().toUpperCase();
      const name = String(body?.name || '').trim();
      const channelType = SHOP_CHANNEL_TYPES.includes(body?.channelType) ? body.channelType : 'web';
      if (!code || code.length > 40) throw createLinkError(422, 'Ma shop bat buoc va toi da 40 ky tu.', 'INVALID_SHOP_CODE');
      if (!name || name.length > 160) throw createLinkError(422, 'Ten shop bat buoc va toi da 160 ky tu.', 'INVALID_SHOP_NAME');

      const dup = await db.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) LIMIT 1').get(code);
      if (dup) throw createLinkError(409, `Ma shop "${code}" da ton tai trong he thong.`, 'DUPLICATE_SHOP_CODE');

      const id = randomUUID();
      const now = new Date().toISOString();
      const allowedUsers = Array.isArray(body?.allowedUserIds) ? body.allowedUserIds.map(String) : [];

      await db.prepare(`
        INSERT INTO shop_sources (
          id, company_id, code, name, channel_type, platform, default_cash_account,
          default_bank_account_id, default_revenue_account, default_receivable_account,
          tax_mode, allowed_user_ids_json, status, notes, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        String(body?.companyId || '').trim(),
        code,
        name,
        channelType,
        String(body?.platform || '').trim(),
        String(body?.defaultCashAccount || '').trim(),
        String(body?.defaultBankAccountId || '').trim(),
        String(body?.defaultRevenueAccount || '511').trim(),
        String(body?.defaultReceivableAccount || '131').trim(),
        String(body?.taxMode || 'enterprise_vat').trim(),
        JSON.stringify(allowedUsers),
        body?.status === 'inactive' ? 'inactive' : 'active',
        String(body?.notes || '').trim(),
        actor.id,
        now,
        now,
      );

      const saved = await db.prepare('SELECT * FROM shop_sources WHERE id = ?').get(id);
      await recordAuditEvent?.(actor.id, 'shop_source.create', 'shop_sources', id, { code, name, channelType });
      await emitDomainEvent(db, {
        eventType: 'shop_source.created',
        entityType: 'shop_source',
        entityId: id,
        companyId: String(body?.companyId || '').trim(),
        shopId: id,
        affectedModules: ['shops', 'cash', 'einvoices', 'bank', 'overviews'],
        payload: { code, name },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 201, { shop: normalizeShopRow(saved) });
      return true;
    }

    const bulkMatch = /^\/shop-sources\/([^/]+)\/bulk-assign$/.exec(resource);
    if (method === 'POST' && bulkMatch) {
      const targetShopId = decodeURIComponent(bulkMatch[1]);
      const shopRow = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(targetShopId);
      if (!shopRow) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const body = await readJson(request);
      const cashIds = Array.isArray(body?.cashIds) ? body.cashIds.map(String).filter(Boolean) : [];
      const bankTxIds = Array.isArray(body?.bankTxIds) ? body.bankTxIds.map(String).filter(Boolean) : [];
      const einvoiceIds = Array.isArray(body?.einvoiceIds) ? body.einvoiceIds.map(String).filter(Boolean) : [];
      const overwrite = body?.overwrite === true;
      const now = new Date().toISOString();

      let updatedCash = 0;
      let updatedBank = 0;
      let updatedEinv = 0;

      await db.transaction(async () => {
        for (const cid of cashIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, cid);
          updatedCash += Number(r.changes || 0);
        }
        for (const bid of bankTxIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, bid);
          updatedBank += Number(r.changes || 0);
        }
        for (const eid of einvoiceIds) {
          const r = await db.prepare(
            overwrite
              ? 'UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE id = ?'
              : "UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE id = ? AND (shop_id IS NULL OR shop_id = '')",
          ).run(targetShopId, now, eid);
          updatedEinv += Number(r.changes || 0);
        }
      });

      await recordAuditEvent?.(actor.id, 'shop_source.bulk_assign', 'shop_sources', targetShopId, {
        updatedCash, updatedBank, updatedEinv, overwrite,
      });
      await emitDomainEvent(db, {
        eventType: 'shop_source.bulk_assigned',
        entityType: 'shop_source',
        entityId: targetShopId,
        shopId: targetShopId,
        affectedModules: ['shops', 'cash', 'bank', 'einvoices', 'overviews'],
        payload: { updatedCash, updatedBank, updatedEinv },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { shopId: targetShopId, updatedCash, updatedBank, updatedEinv });
      return true;
    }

    const shopIdMatch = /^\/shop-sources\/([^/]+)$/.exec(resource);
    if (shopIdMatch && (method === 'PUT' || method === 'PATCH')) {
      const id = decodeURIComponent(shopIdMatch[1]);
      const current = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(id);
      if (!current) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const body = await readJson(request);
      const nextCode = body?.code !== undefined ? String(body.code).trim().toUpperCase() : current.code;
      const nextName = body?.name !== undefined ? String(body.name).trim() : current.name;
      if (!nextCode || !nextName) throw createLinkError(422, 'Ma va ten shop khong duoc de trong.');

      const dup = await db.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) AND id <> ? LIMIT 1').get(nextCode, id);
      if (dup) throw createLinkError(409, `Ma shop "${nextCode}" da thuoc ban ghi khac.`, 'DUPLICATE_SHOP_CODE');

      const now = new Date().toISOString();
      await db.prepare(`
        UPDATE shop_sources
        SET company_id = ?, code = ?, name = ?, channel_type = ?, platform = ?,
            default_cash_account = ?, default_bank_account_id = ?, default_revenue_account = ?,
            default_receivable_account = ?, tax_mode = ?, allowed_user_ids_json = ?,
            status = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        body?.companyId !== undefined ? String(body.companyId).trim() : current.company_id,
        nextCode,
        nextName,
        body?.channelType && SHOP_CHANNEL_TYPES.includes(body.channelType) ? body.channelType : current.channel_type,
        body?.platform !== undefined ? String(body.platform).trim() : current.platform,
        body?.defaultCashAccount !== undefined ? String(body.defaultCashAccount).trim() : current.default_cash_account,
        body?.defaultBankAccountId !== undefined ? String(body.defaultBankAccountId).trim() : current.default_bank_account_id,
        body?.defaultRevenueAccount !== undefined ? String(body.defaultRevenueAccount).trim() : current.default_revenue_account,
        body?.defaultReceivableAccount !== undefined ? String(body.defaultReceivableAccount).trim() : current.default_receivable_account,
        body?.taxMode !== undefined ? String(body.taxMode).trim() : current.tax_mode,
        body?.allowedUserIds !== undefined ? JSON.stringify(Array.isArray(body.allowedUserIds) ? body.allowedUserIds.map(String) : []) : current.allowed_user_ids_json,
        body?.status === 'inactive' ? 'inactive' : (body?.status === 'active' ? 'active' : current.status),
        body?.notes !== undefined ? String(body.notes).trim() : current.notes,
        now,
        id,
      );

      const saved = await db.prepare('SELECT * FROM shop_sources WHERE id = ?').get(id);
      await recordAuditEvent?.(actor.id, 'shop_source.update', 'shop_sources', id, { code: nextCode, name: nextName });
      await emitDomainEvent(db, {
        eventType: 'shop_source.updated',
        entityType: 'shop_source',
        entityId: id,
        shopId: id,
        affectedModules: ['shops', 'cash', 'einvoices', 'bank', 'overviews'],
        payload: { code: nextCode, name: nextName },
        actorId: actor.id,
      }).catch(() => {});

      sendJson(response, 200, { shop: normalizeShopRow(saved) });
      return true;
    }

    if (shopIdMatch && method === 'DELETE') {
      const id = decodeURIComponent(shopIdMatch[1]);
      const current = await db.prepare('SELECT * FROM shop_sources WHERE id = ? LIMIT 1').get(id);
      if (!current) throw createLinkError(404, 'Khong tim thay cua hang / nguon thu.');
      const [cashRef, einvRef, linkRef] = await Promise.all([
        db.prepare('SELECT id FROM finance_cash_transactions WHERE shop_id = ? OR allocations_json LIKE ? LIMIT 1').get(id, `%${id}%`),
        db.prepare('SELECT id FROM tax_hub_einvoices WHERE shop_id = ? LIMIT 1').get(id),
        db.prepare("SELECT id FROM document_links WHERE shop_id = ? AND status = 'active' LIMIT 1").get(id),
      ]);
      if (cashRef || einvRef || linkRef) {
        throw createLinkError(409, 'Shop nay da phat sinh chung tu Thu chi, Hoa don hoac Lien ket; hay chuyen sang Ngung hoat dong thay vi xoa.', 'SHOP_IN_USE');
      }
      await db.prepare('DELETE FROM shop_sources WHERE id = ?').run(id);
      await recordAuditEvent?.(actor.id, 'shop_source.delete', 'shop_sources', id, { code: current.code });
      sendJson(response, 200, { deleted: true });
      return true;
    }

    return false;
  } catch (err) {
    if (err?.statusCode) {
      sendJson(response, err.statusCode, { message: err.message, code: err.code || 'SHOP_SOURCE_ERROR' });
      return true;
    }
    throw err;
  }
}
