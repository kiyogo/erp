import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import {
  createLinkError,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';
import { evaluateContextualAlerts, listContextualAlerts, resolveOrDismissAlert } from './contextualAlertsEngine.mjs';

function todayIsoVn() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysIso(isoDate, days) {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? new Date(`${isoDate}T00:00:00Z`) : new Date();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function normalizeText(v) {
  return String(v || '').trim();
}

function shortToken() {
  return randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase();
}

function isGenericItemName(name) {
  const s = normalizeText(name).toLowerCase();
  if (!s) return true;
  return [
    'dịch vụ công nghệ thông tin',
    'dich vu cong nghe thong tin',
    'hàng hóa, dịch vụ',
    'hang hoa, dich vu',
    'dịch vụ số',
    'dich vu so',
    'nạp số dư dịch vụ trả trước',
    'wallet_topup',
  ].includes(s);
}

async function resolveValidUserId(dbConn, candidateId) {
  const cid = normalizeText(candidateId);
  if (cid && cid !== 'system') {
    const found = await dbConn.prepare('SELECT id FROM users WHERE id = ? LIMIT 1').get(cid).catch(() => null);
    if (found?.id) return found.id;
  }
  const admin = await dbConn.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get().catch(() => null);
  if (admin?.id) return admin.id;
  const anyUser = await dbConn.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get().catch(() => null);
  return anyUser?.id || cid || 'system';
}

async function insertCollectionRec(dbConn, { scope, recordKey, ownerId, payload, now }) {
  const id = randomUUID();
  const key = recordKey || id;
  await dbConn.prepare(`
    INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, scope, key, ownerId, JSON.stringify({ ...payload, id: key }), now, now);
  return key;
}

async function insertDocLink(dbConn, {
  shopId = '',
  direction = 'in',
  sourceType,
  sourceId,
  targetType,
  targetId,
  linkType,
  allocatedAmount = 0,
  note = '',
  actorId = '',
  now,
}) {
  await dbConn.prepare(`
    INSERT INTO document_links (
      id, company_id, shop_id, direction, source_type, source_id, target_type, target_id,
      link_type, allocated_amount, currency, exchange_rate, certainty, status,
      match_rule, version, note, metadata_json, confirmed_by, confirmed_at, created_at, updated_at
    ) VALUES (?, '', ?, ?, ?, ?, ?, ?, ?, ?, 'VND', 1, 'confirmed', 'active', 'quick_resolve', 1, ?, '{}', ?, ?, ?, ?)
  `).run(
    randomUUID(),
    shopId,
    direction,
    sourceType,
    sourceId,
    targetType,
    targetId,
    linkType,
    Math.max(0, toVndInt(allocatedAmount)),
    note,
    actorId,
    now,
    now,
    now,
  ).catch(() => {});
}

async function detectDominantRealItem(dbConn) {
  const rows = await dbConn.prepare("SELECT items_json, vat_rate, app_code FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY created_at DESC LIMIT 500").all().catch(() => []);
  const freq = new Map();
  const appFreq = new Map();
  for (const r of rows) {
    const app = normalizeText(r.app_code);
    if (app && app.toLowerCase() !== 'erp') {
      appFreq.set(app, (appFreq.get(app) || 0) + 1);
    }
    const items = safeJsonParse(r.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    const name = normalizeText(first.item_name || first.name || '');
    if (!name || isGenericItemName(name)) continue;
    const key = name.toLowerCase();
    const cur = freq.get(key) || {
      count: 0,
      itemName: name,
      itemCode: normalizeText(first.item_code || first.code || 'DV1'),
      unit: normalizeText(first.unit || 'Lần') || 'Lần',
      vatRate: Number.isFinite(Number(first.tax_rate ?? r.vat_rate)) ? Number(first.tax_rate ?? r.vat_rate) : 10,
    };
    cur.count += 1;
    freq.set(key, cur);
  }
  const topItem = Array.from(freq.values()).sort((a, b) => b.count - a.count)[0] || null;
  const topApp = Array.from(appFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { topItem, topApp };
}

export async function buildAlertPrefill(dbConn = db, alertId) {
  const cleanId = normalizeText(alertId);
  if (!cleanId) throw createLinkError(400, 'Thiếu mã cảnh báo.');
  const alertRow = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alertRow) throw createLinkError(404, 'Không tìm thấy cảnh báo.');

  const code = normalizeText(alertRow.alert_code);
  const payload = safeJsonParse(alertRow.action_payload_json, {});
  const route = normalizeText(payload?.route || '');
  const today = todayIsoVn();
  const baseAlert = {
    id: alertRow.id,
    alertCode: code,
    moduleKey: alertRow.module_key,
    entityType: alertRow.entity_type,
    entityId: alertRow.entity_id,
    severity: alertRow.severity,
    title: alertRow.title,
    message: alertRow.message,
    expectedAmount: toVndInt(alertRow.expected_amount),
    actualAmount: toVndInt(alertRow.actual_amount),
    varianceAmount: toVndInt(alertRow.variance_amount),
    route,
  };

  // 1. Revenue source missing or missing item name
  if (code === 'NO_REVENUE_SOURCE_CONFIGURED' || code === 'REVENUE_SOURCE_MISSING_ITEM') {
    const { topItem, topApp } = await detectDominantRealItem(dbConn);
    const shops = await dbConn.prepare('SELECT * FROM shop_sources ORDER BY created_at ASC').all().catch(() => []);
    const missingItemShops = shops.filter((s) => s.status !== 'inactive' && !normalizeText(s.default_item_name));

    if (code === 'REVENUE_SOURCE_MISSING_ITEM' && missingItemShops.length > 0) {
      const affectedItems = missingItemShops.map((s) => ({
        id: s.id,
        label: `${s.code} - ${s.name}`,
        values: {
          shopId: s.id,
          code: s.code,
          name: s.name,
          orgUnitId: s.org_unit_id || '',
          orgUnitName: s.org_unit_name || '',
          defaultItemName: topItem?.itemName || '',
          defaultItemCode: topItem?.itemCode || 'DV1',
          defaultUnit: topItem?.unit || 'Lần',
          defaultVatRate: String(topItem?.vatRate ?? 10),
        },
      }));
      return {
        alert: baseAlert,
        dialogKind: 'update_shop_item',
        dialogTitle: 'Cập nhật Tên hàng hóa, dịch vụ cho Nguồn thu',
        submitLabel: 'Lưu mặt hàng nguồn thu',
        hint: 'Khai báo tên hàng hóa, dịch vụ và thuế suất GTGT riêng cho nguồn thu đã chọn.',
        route: '/admin/finance/cash/settings?tab=shops',
        affectedItems,
        initialValues: affectedItems[0].values,
        fields: [
          { name: 'code', label: 'Mã nguồn thu', type: 'text', disabled: true },
          { name: 'name', label: 'Tên hiển thị', type: 'text', required: true },
          { name: 'orgUnitId', label: 'Thuộc đơn vị', type: 'department_select' },
          { name: 'defaultItemName', label: 'Tên hàng hóa, dịch vụ', type: 'text', required: true, span: 2, placeholder: 'Nhập tên hàng hóa hoặc dịch vụ thực tế' },
          { name: 'defaultItemCode', label: 'Mã hàng hóa', type: 'text', placeholder: 'DV1' },
          { name: 'defaultUnit', label: 'Đơn vị tính', type: 'text', placeholder: 'Lần' },
          {
            name: 'defaultVatRate',
            label: 'Thuế suất GTGT',
            type: 'select',
            options: [
              { value: '10', label: '10%' },
              { value: '8', label: '8% (Giảm thuế GTGT)' },
              { value: '5', label: '5%' },
              { value: '0', label: '0%' },
              { value: '-2', label: 'Không chịu thuế GTGT' },
              { value: '-1', label: 'Không kê khai tính nộp' },
            ],
          },
        ],
      };
    }

    const suggestedCode = (topApp || 'NGUONTHU1').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'NGUONTHU1';
    return {
      alert: baseAlert,
      dialogKind: 'create_shop_source',
      dialogTitle: 'Thêm Nguồn thu và khai báo mặt hàng',
      submitLabel: 'Tạo Nguồn thu và áp dụng',
      hint: 'Thông tin được gợi ý sẵn từ lịch sử hóa đơn và kênh phát sinh thực tế. Bạn có thể chỉnh sửa trước khi lưu.',
      route: '/admin/finance/cash/settings?tab=shops',
      affectedItems: [],
      initialValues: {
        code: suggestedCode,
        name: topApp ? `Nguồn thu ${topApp}` : 'Nguồn thu chính',
        orgUnitId: '',
        orgUnitName: '',
        channelType: 'web',
        platform: topApp || '',
        defaultItemName: topItem?.itemName || '',
        defaultItemCode: topItem?.itemCode || 'DV1',
        defaultUnit: topItem?.unit || 'Lần',
        defaultVatRate: String(topItem?.vatRate ?? 10),
        defaultRevenueAccount: '511',
        autoAssignUnassigned: 'yes',
      },
      fields: [
        { name: 'code', label: 'Mã nguồn thu', type: 'text', required: true, placeholder: 'Ví dụ: KISHOP' },
        { name: 'name', label: 'Tên hiển thị', type: 'text', required: true, placeholder: 'Tên nguồn thu' },
        { name: 'orgUnitId', label: 'Thuộc đơn vị', type: 'department_select' },
        {
          name: 'channelType',
          label: 'Kênh bán',
          type: 'select',
          required: true,
          options: [
            { value: 'web', label: 'Website / Thương mại điện tử' },
            { value: 'marketplace', label: 'Sàn TMĐT' },
            { value: 'pos', label: 'Điểm bán lẻ POS' },
            { value: 'b2b', label: 'Bán buôn B2B' },
            { value: 'other', label: 'Nguồn thu khác' },
          ],
        },
        { name: 'platform', label: 'Nền tảng / Cổng', type: 'text', placeholder: 'Web, Shopee, Game...' },
        { name: 'defaultRevenueAccount', label: 'Tài khoản doanh thu', type: 'coa_select' },
        { name: 'defaultItemName', label: 'Tên hàng hóa, dịch vụ', type: 'text', required: true, span: 2, placeholder: 'Nhập tên hàng hóa hoặc dịch vụ thực tế của nguồn thu' },
        { name: 'defaultItemCode', label: 'Mã hàng hóa', type: 'text', placeholder: 'DV1' },
        { name: 'defaultUnit', label: 'Đơn vị tính', type: 'text', placeholder: 'Lần' },
        {
          name: 'defaultVatRate',
          label: 'Thuế suất GTGT',
          type: 'select',
          options: [
            { value: '10', label: '10%' },
            { value: '8', label: '8% (Giảm thuế GTGT)' },
            { value: '5', label: '5%' },
            { value: '0', label: '0%' },
            { value: '-2', label: 'Không chịu thuế GTGT' },
            { value: '-1', label: 'Không kê khai tính nộp' },
          ],
        },
        {
          name: 'autoAssignUnassigned',
          label: 'Gắn luôn cho chứng từ chưa có nguồn',
          type: 'select',
          options: [
            { value: 'yes', label: 'Có, gắn tự động cho hóa đơn, sao kê và thu chi chưa có nguồn' },
            { value: 'no', label: 'Không, chỉ tạo nguồn thu mới' },
          ],
        },
      ],
    };
  }

  // 2. Unassigned shop_id on einvoice / bank / cash
  if (['EINVOICE_MISSING_REVENUE_SOURCE', 'BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE'].includes(code)) {
    const shops = await dbConn.prepare("SELECT id, code, name FROM shop_sources WHERE status = 'active' ORDER BY created_at ASC").all().catch(() => []);
    const targetKind = code === 'EINVOICE_MISSING_REVENUE_SOURCE'
      ? 'einvoices'
      : code === 'BANK_TX_MISSING_REVENUE_SOURCE'
        ? 'bank'
        : 'cash';
    return {
      alert: baseAlert,
      dialogKind: 'assign_shop_source',
      dialogTitle: 'Gắn Nguồn thu hàng loạt cho chứng từ',
      submitLabel: 'Gắn Nguồn thu ngay',
      hint: 'Chọn Nguồn thu có sẵn (hoặc bấm dấu + để thêm nguồn mới ngay) để gắn cho toàn bộ chứng từ đang thiếu nguồn.',
      route: '/admin/finance/cash/settings?tab=shops',
      affectedItems: [],
      initialValues: {
        shopId: shops[0]?.id || '',
        targetKind,
      },
      fields: [
        { name: 'shopId', label: 'Nguồn thu áp dụng', type: 'shop_select', required: true, span: 2 },
        {
          name: 'targetKind',
          label: 'Phạm vi gắn nguồn thu',
          type: 'select',
          span: 2,
          options: [
            { value: 'all', label: 'Toàn bộ hóa đơn, sao kê và phiếu thu chi chưa có nguồn' },
            { value: 'einvoices', label: 'Chỉ hóa đơn điện tử chưa gắn nguồn' },
            { value: 'bank', label: 'Chỉ sao kê ngân hàng tiền vào chưa gắn nguồn' },
            { value: 'cash', label: 'Chỉ phiếu thu chi chưa gắn nguồn' },
          ],
        },
      ],
    };
  }

  // 3. Missing Sales Order (from cash-in, e-invoice, bank inflow, stock out)
  if (['CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'BANK_IN_WITHOUT_CASH_OR_ORDER', 'STOCK_MOVEMENT_WITHOUT_ORDER'].includes(code)) {
    const affectedItems = [];
    if (code === 'CASH_IN_WITHOUT_SALES_ORDER') {
      const rows = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Thu' AND status <> 'Đã hủy' ORDER BY transaction_date DESC LIMIT 25").all().catch(() => []);
      for (const c of rows) {
        const amt = toVndInt(c.amount);
        affectedItems.push({
          id: `cash_transaction:${c.id}`,
          label: `${c.code || c.id.slice(0, 8)} · ${amt.toLocaleString('vi-VN')} đ · ${String(c.transaction_date || '').slice(0, 10)} · ${c.counterparty || 'Khách hàng'}`,
          values: {
            sourceEntityType: 'cash_transaction',
            sourceEntityId: c.id,
            code: `DBH-${String(c.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(c.transaction_date || today).slice(0, 10),
            partnerName: normalizeText(c.counterparty || c.payer_name || 'Khách lẻ'),
            amount: amt,
            shopId: c.shop_id || '',
            description: normalizeText(c.note || `Đơn bán hàng đối ứng phiếu thu ${c.code || ''}`),
          },
        });
      }
    } else if (code === 'EINVOICE_WITHOUT_SALES_ORDER') {
      const rows = await dbConn.prepare("SELECT * FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted') ORDER BY issued_date DESC LIMIT 25").all().catch(() => []);
      for (const e of rows) {
        const buyer = safeJsonParse(e.buyer_json, {});
        const items = safeJsonParse(e.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        const amt = toVndInt(e.total_amount);
        affectedItems.push({
          id: `tax_hub_einvoice:${e.id}`,
          label: `HĐ ${e.invoice_number || e.reference_code} · ${amt.toLocaleString('vi-VN')} đ · ${String(e.issued_date || '').slice(0, 10)}`,
          values: {
            sourceEntityType: 'tax_hub_einvoice',
            sourceEntityId: e.id,
            code: `DBH-${String(e.issued_date || today).slice(0, 10).replace(/-/g, '')}-${String(e.invoice_number || shortToken())}`,
            docDate: String(e.issued_date || today).slice(0, 10),
            partnerName: normalizeText(buyer.name || 'Khách lẻ'),
            amount: amt,
            shopId: e.shop_id || '',
            description: normalizeText(first.item_name || first.name || `Đơn bán hàng cho hóa đơn ${e.invoice_number || e.reference_code}`),
          },
        });
      }
    } else if (code === 'BANK_IN_WITHOUT_CASH_OR_ORDER') {
      const rows = await dbConn.prepare("SELECT * FROM tax_hub_bank_transactions WHERE LOWER(COALESCE(transfer_type, '')) = 'in' ORDER BY transaction_date DESC LIMIT 25").all().catch(() => []);
      for (const b of rows) {
        const amt = toVndInt(b.amount);
        affectedItems.push({
          id: `bank_transaction:${b.id}`,
          label: `${b.reference_code || b.id.slice(0, 8)} · ${amt.toLocaleString('vi-VN')} đ · ${String(b.transaction_date || '').slice(0, 10)}`,
          values: {
            sourceEntityType: 'bank_transaction',
            sourceEntityId: b.id,
            code: `DBH-${String(b.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(b.transaction_date || today).slice(0, 10),
            partnerName: normalizeText(b.counterparty_name || 'Khách hàng chuyển khoản'),
            amount: amt,
            shopId: b.shop_id || '',
            description: normalizeText(b.content || `Đơn bán hàng từ sao kê ${b.reference_code || ''}`),
          },
        });
      }
    }

    const fallbackVals = {
      sourceEntityType: '',
      sourceEntityId: '',
      code: `DBH-${today.replace(/-/g, '')}-${shortToken()}`,
      docDate: today,
      partnerName: 'Khách hàng',
      amount: Math.max(1000, toVndInt(alertRow.expected_amount || alertRow.variance_amount || 0)),
      shopId: '',
      description: alertRow.title,
    };
    return {
      alert: baseAlert,
      dialogKind: 'create_sales_order',
      dialogTitle: 'Lập Đơn bán hàng và liên kết chứng từ',
      submitLabel: 'Tạo Đơn bán hàng',
      hint: 'Các trường đã được điền sẵn từ chứng từ thực tế. Sau khi lưu, đơn bán hàng sẽ tự động liên kết với chứng từ gốc.',
      route: '/admin/finance/sales/orders',
      affectedItems,
      initialValues: affectedItems[0]?.values || fallbackVals,
      fields: [
        { name: 'code', label: 'Số đơn bán hàng', type: 'text', required: true },
        { name: 'docDate', label: 'Ngày đơn hàng', type: 'date', required: true },
        { name: 'partnerName', label: 'Khách hàng', type: 'text', required: true },
        { name: 'amount', label: 'Tổng giá trị (VND)', type: 'number', required: true },
        { name: 'shopId', label: 'Nguồn thu', type: 'shop_select' },
        { name: 'description', label: 'Nội dung hàng hóa, dịch vụ', type: 'text', span: 2 },
      ],
    };
  }

  // 4. Missing Purchase Order / Purchase Purpose
  if (['CASH_OUT_WITHOUT_PURCHASE_DOC', 'PURCHASE_REQUEST_WITHOUT_PO', 'PURCHASE_PURPOSE_MISSING'].includes(code)) {
    const affectedItems = [];
    if (code === 'PURCHASE_REQUEST_WITHOUT_PO') {
      const prs = await dbConn.prepare("SELECT * FROM finance_documents WHERE document_type = 'purchase' AND LOWER(subtype) LIKE '%yêu cầu%' ORDER BY document_date DESC LIMIT 20").all().catch(() => []);
      for (const pr of prs) {
        affectedItems.push({
          id: `finance_document:${pr.id}`,
          label: `${pr.code} · ${toVndInt(pr.amount).toLocaleString('vi-VN')} đ · ${pr.partner_name || 'Nhà cung cấp'}`,
          values: {
            sourceEntityType: 'finance_document',
            sourceEntityId: pr.id,
            code: `DMH-${String(pr.document_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(pr.document_date || today).slice(0, 10),
            partnerName: normalizeText(pr.partner_name || ''),
            amount: toVndInt(pr.amount),
            purpose: 'business_expense',
            description: normalizeText(pr.description || `Đơn mua hàng từ yêu cầu ${pr.code}`),
          },
        });
      }
    } else {
      const rows = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy' ORDER BY transaction_date DESC LIMIT 25").all().catch(() => []);
      for (const c of rows) {
        affectedItems.push({
          id: `cash_transaction:${c.id}`,
          label: `${c.code || c.id.slice(0, 8)} · ${toVndInt(c.amount).toLocaleString('vi-VN')} đ · ${String(c.transaction_date || '').slice(0, 10)} · ${c.counterparty || 'NCC'}`,
          values: {
            sourceEntityType: 'cash_transaction',
            sourceEntityId: c.id,
            code: `DMH-${String(c.transaction_date || today).slice(0, 10).replace(/-/g, '')}-${shortToken()}`,
            docDate: String(c.transaction_date || today).slice(0, 10),
            partnerName: normalizeText(c.counterparty || ''),
            amount: toVndInt(c.amount),
            purpose: c.purchase_purpose || 'business_expense',
            description: normalizeText(c.note || `Đơn mua hàng đối ứng phiếu chi ${c.code || ''}`),
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'create_purchase_order',
      dialogTitle: 'Lập Đơn mua hàng và gắn chứng từ chi',
      submitLabel: 'Tạo Đơn mua hàng',
      hint: 'Dữ liệu lấy sẵn từ phiếu chi hoặc yêu cầu mua sắm thực tế. Bạn có thể sửa lại trước khi lưu.',
      route: '/admin/finance/purchasing/orders',
      affectedItems,
      initialValues: affectedItems[0]?.values || {
        sourceEntityType: alertRow.entity_type,
        sourceEntityId: alertRow.entity_id,
        code: `DMH-${today.replace(/-/g, '')}-${shortToken()}`,
        docDate: today,
        partnerName: '',
        amount: Math.max(1000, toVndInt(alertRow.expected_amount || alertRow.variance_amount || 0)),
        purpose: 'business_expense',
        description: alertRow.title,
      },
      fields: [
        { name: 'code', label: 'Số đơn mua hàng', type: 'text', required: true },
        { name: 'docDate', label: 'Ngày chứng từ', type: 'date', required: true },
        { name: 'partnerName', label: 'Nhà cung cấp', type: 'text', required: true },
        { name: 'amount', label: 'Giá trị đơn mua (VND)', type: 'number', required: true },
        {
          name: 'purpose',
          label: 'Mục đích mua sắm',
          type: 'select',
          options: [
            { value: 'business_expense', label: 'Chi phí dịch vụ / vận hành' },
            { value: 'inventory', label: 'Nhập kho hàng hóa / vật tư' },
            { value: 'fixed_asset', label: 'Mua tài sản cố định / CCDC' },
          ],
        },
        { name: 'description', label: 'Diễn giải', type: 'text', span: 2 },
      ],
    };
  }

  // 5. Create Cash Voucher (Bank unclassified, eInvoice undetermined payment, AR/AP open/overdue, Platform netting)
  if (['BANK_INFLOW_UNCLASSIFIED', 'EINVOICE_UNDETERMINED_PAYMENT', 'AR_PARTIAL_OPEN', 'DEBT_OVERDUE', 'PLATFORM_NET_MISMATCH'].includes(code)) {
    let init = {
      type: 'Thu',
      transactionDate: today,
      amount: Math.max(1000, toVndInt(alertRow.variance_amount || alertRow.expected_amount || 0)),
      counterparty: '',
      paymentMethod: 'Chuyển khoản',
      bankAccountId: '',
      shopId: alertRow.shop_id || '',
      description: alertRow.title,
      sourceEntityType: alertRow.entity_type,
      sourceEntityId: alertRow.entity_id,
    };
    if (alertRow.entity_type === 'bank_transaction') {
      const b = await dbConn.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(alertRow.entity_id).catch(() => null);
      if (b) {
        init = {
          ...init,
          type: String(b.transfer_type || 'in').toLowerCase() === 'out' ? 'Chi' : 'Thu',
          transactionDate: String(b.transaction_date || today).slice(0, 10),
          amount: Math.max(1, toVndInt(b.amount)),
          counterparty: normalizeText(b.counterparty_name || 'Khách hàng chuyển khoản'),
          bankAccountId: b.bank_account_id || '',
          shopId: b.shop_id || '',
          description: normalizeText(b.content || `Thu tiền từ sao kê ${b.reference_code || ''}`),
        };
      }
    } else if (alertRow.entity_type === 'tax_hub_einvoice') {
      const e = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(alertRow.entity_id).catch(() => null);
      if (e) {
        const buyer = safeJsonParse(e.buyer_json, {});
        init = {
          ...init,
          type: 'Thu',
          transactionDate: String(e.issued_date || today).slice(0, 10),
          amount: Math.max(1, toVndInt(e.total_amount)),
          counterparty: normalizeText(buyer.name || 'Khách lẻ'),
          shopId: e.shop_id || '',
          description: `Thu tiền hóa đơn ${e.invoice_number || e.reference_code}`,
        };
      }
    } else if (alertRow.entity_type === 'finance_document') {
      const d = await dbConn.prepare('SELECT * FROM finance_documents WHERE id = ? LIMIT 1').get(alertRow.entity_id).catch(() => null);
      if (d) {
        const isPayable = d.document_type === 'purchase';
        init = {
          ...init,
          type: isPayable ? 'Chi' : 'Thu',
          transactionDate: today,
          amount: Math.max(1, toVndInt(d.amount) - toVndInt(d.paid_amount)),
          counterparty: normalizeText(d.partner_name || ''),
          shopId: d.shop_id || '',
          description: `${isPayable ? 'Chi thanh toán' : 'Thu công nợ'} chứng từ ${d.code}`,
        };
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'create_cash_voucher',
      dialogTitle: init.type === 'Chi' ? 'Lập Phiếu chi thanh toán' : 'Lập Phiếu thu và đối chiếu chứng từ',
      submitLabel: init.type === 'Chi' ? 'Lưu Phiếu chi' : 'Lưu Phiếu thu',
      hint: 'Số tiền, ngày và đối tượng đã được lấy tự động từ chứng từ phát sinh. Bạn có thể chỉnh sửa trước khi ghi sổ.',
      route: '/admin/finance/cash/transactions',
      affectedItems: [],
      initialValues: init,
      fields: [
        {
          name: 'type',
          label: 'Loại phiếu',
          type: 'select',
          required: true,
          options: [
            { value: 'Thu', label: 'Phiếu thu' },
            { value: 'Chi', label: 'Phiếu chi' },
          ],
        },
        { name: 'transactionDate', label: 'Ngày hạch toán', type: 'date', required: true },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        {
          name: 'paymentMethod',
          label: 'Hình thức thanh toán',
          type: 'select',
          options: [
            { value: 'Chuyển khoản', label: 'Chuyển khoản ngân hàng' },
            { value: 'Tiền mặt', label: 'Tiền mặt tại quỹ' },
          ],
        },
        { name: 'counterparty', label: 'Đối tượng nộp / nhận', type: 'text', required: true },
        { name: 'bankAccountId', label: 'Tài khoản ngân hàng', type: 'bank_select' },
        { name: 'shopId', label: 'Nguồn thu', type: 'shop_select' },
        { name: 'description', label: 'Nội dung thu chi', type: 'text', required: true, span: 2 },
      ],
    };
  }

  // 6. Generic item name on draft / issued e-invoice
  if (code === 'EINVOICE_GENERIC_ITEM_NAME' || code === 'EINVOICE_ISSUED_GENERIC_ITEM_NAME') {
    const { topItem } = await detectDominantRealItem(dbConn);
    const isDraft = code === 'EINVOICE_GENERIC_ITEM_NAME';
    return {
      alert: baseAlert,
      dialogKind: isDraft ? 'fix_einvoice_draft_item' : 'navigate_generic_issued',
      dialogTitle: isDraft ? 'Cập nhật tên hàng hóa trên bản nháp HĐĐT' : 'Rà soát thay thế hóa đơn tên mặc định',
      submitLabel: isDraft ? 'Cập nhật bản nháp' : 'Mở danh sách đã lọc để thay thế',
      hint: isDraft
        ? 'Cập nhật ngay tên hàng hóa, đơn vị tính và thuế suất GTGT cho bản nháp trước khi phát hành CQT.'
        : 'Hóa đơn đã cấp mã CQT cần thực hiện quy trình Thay thế hóa đơn điện tử. Bấm xác nhận để mở thẳng danh sách đã lọc đúng các hóa đơn cần thay thế.',
      route: '/admin/finance/e-invoice/list?status=generic_item',
      affectedItems: [],
      initialValues: {
        entityId: alertRow.entity_id,
        itemName: topItem?.itemName || '',
        itemCode: topItem?.itemCode || 'DV1',
        unit: topItem?.unit || 'Lần',
        vatRate: String(topItem?.vatRate ?? 10),
      },
      fields: isDraft
        ? [
            { name: 'itemName', label: 'Tên hàng hóa, dịch vụ mới', type: 'text', required: true, span: 2 },
            { name: 'itemCode', label: 'Mã hàng hóa', type: 'text' },
            { name: 'unit', label: 'Đơn vị tính', type: 'text' },
            {
              name: 'vatRate',
              label: 'Thuế suất GTGT',
              type: 'select',
              options: [
                { value: '10', label: '10%' },
                { value: '8', label: '8% (Giảm thuế GTGT)' },
                { value: '5', label: '5%' },
                { value: '0', label: '0%' },
                { value: '-2', label: 'Không chịu thuế GTGT' },
              ],
            },
          ]
        : [],
    };
  }

  // 7. Input e-invoice / Asset acquisition doc
  if (['TAX_INPUT_EINVOICE_UNPOSTED', 'INPUT_VAT_NONCASH_RISK', 'INPUT_VAT_NONCASH_COMPLIANCE', 'ASSET_WITHOUT_ACQUISITION_DOC'].includes(code)) {
    const affectedItems = [];
    if (code === 'ASSET_WITHOUT_ACQUISITION_DOC') {
      const assets = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('finance_fixed_assets', 'assets', 'asset_items') LIMIT 25").all().catch(() => []);
      for (const a of assets) {
        const p = safeJsonParse(a.payload_json, {});
        const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
        if (cost <= 0) continue;
        affectedItems.push({
          id: a.record_key,
          label: `${p.code || a.record_key} · ${p.name || 'Tài sản'} · ${cost.toLocaleString('vi-VN')} đ`,
          values: {
            assetKey: a.record_key,
            invoiceNumber: p.invoiceCode || '',
            invoiceSeries: '1C26T',
            issuedDate: String(p.purchaseDate || today).slice(0, 10),
            sellerName: normalizeText(p.supplier || p.vendor || ''),
            sellerTaxCode: '',
            totalAmount: cost,
            vatRate: '10',
            note: `Hóa đơn mua tài sản ${p.name || a.record_key}`,
          },
        });
      }
    } else {
      const invs = await dbConn.prepare("SELECT * FROM finance_input_einvoices WHERE LOWER(COALESCE(status, '')) NOT IN ('posted', 'đã hạch toán', 'cancelled', 'đã hủy') ORDER BY invoice_date DESC LIMIT 25").all().catch(() => []);
      for (const ie of invs) {
        affectedItems.push({
          id: ie.id,
          label: `HĐ ${ie.invoice_number || ie.id.slice(0, 8)} · ${ie.seller_name || 'NCC'} · ${toVndInt(ie.total_amount).toLocaleString('vi-VN')} đ`,
          values: {
            inputEinvoiceId: ie.id,
            invoiceNumber: ie.invoice_number || '',
            invoiceSeries: ie.invoice_series || '',
            issuedDate: String(ie.invoice_date || today).slice(0, 10),
            sellerName: normalizeText(ie.seller_name || ''),
            sellerTaxCode: normalizeText(ie.seller_tax_code || ''),
            totalAmount: toVndInt(ie.total_amount),
            vatRate: String(ie.vat_rate ?? 10),
            note: `Hạch toán hóa đơn đầu vào ${ie.invoice_number || ''}`,
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'create_or_post_input_invoice',
      dialogTitle: code === 'ASSET_WITHOUT_ACQUISITION_DOC' ? 'Bổ sung Hóa đơn đầu vào cho Tài sản' : 'Hạch toán Hóa đơn đầu vào và khấu trừ thuế',
      submitLabel: 'Lưu và hạch toán TK 133',
      hint: 'Lưu thông tin hóa đơn mua hàng đầu vào, tự động gắn vào tài sản hoặc ghi bút toán khấu trừ thuế GTGT.',
      route: '/admin/finance/purchasing/input-invoices',
      affectedItems,
      initialValues: affectedItems[0]?.values || {
        invoiceNumber: '',
        invoiceSeries: '1C26T',
        issuedDate: today,
        sellerName: '',
        sellerTaxCode: '',
        totalAmount: toVndInt(alertRow.expected_amount || alertRow.variance_amount || 0),
        vatRate: '10',
        note: alertRow.title,
      },
      fields: [
        { name: 'invoiceNumber', label: 'Số hóa đơn đầu vào', type: 'text', required: true },
        { name: 'invoiceSeries', label: 'Ký hiệu hóa đơn', type: 'text' },
        { name: 'issuedDate', label: 'Ngày hóa đơn', type: 'date', required: true },
        { name: 'totalAmount', label: 'Tổng tiền thanh toán (VND)', type: 'number', required: true },
        { name: 'sellerName', label: 'Tên nhà cung cấp', type: 'text', required: true },
        { name: 'sellerTaxCode', label: 'Mã số thuế NCC', type: 'text' },
        {
          name: 'vatRate',
          label: 'Thuế suất GTGT',
          type: 'select',
          options: [
            { value: '10', label: '10%' },
            { value: '8', label: '8%' },
            { value: '5', label: '5%' },
            { value: '0', label: '0%' },
          ],
        },
        { name: 'note', label: 'Diễn giải', type: 'text', span: 2 },
      ],
    };
  }

  // 8. GL unbalanced / negative cash balance
  if (code === 'UNBALANCED_GL' || code === 'NEGATIVE_CASH_BALANCE') {
    return {
      alert: baseAlert,
      dialogKind: 'create_gl_adjustment',
      dialogTitle: code === 'NEGATIVE_CASH_BALANCE' ? 'Lập bút toán bổ sung quỹ tiền mặt' : 'Lập bút toán điều chỉnh Sổ cái',
      submitLabel: 'Ghi sổ bút toán điều chỉnh',
      hint: 'Nhập tài khoản Nợ, tài khoản Có cân đối và số tiền điều chỉnh để khắc phục sai lệch Sổ cái.',
      route: '/admin/finance/general/other',
      affectedItems: [],
      initialValues: {
        entryDate: today,
        voucherCode: `DC-${today.replace(/-/g, '')}-${shortToken()}`,
        debitAccount: code === 'NEGATIVE_CASH_BALANCE' ? '1111' : '1388',
        creditAccount: code === 'NEGATIVE_CASH_BALANCE' ? '1121' : '3388',
        amount: Math.max(1000, toVndInt(alertRow.variance_amount || alertRow.expected_amount || 0)),
        description: code === 'NEGATIVE_CASH_BALANCE' ? 'Rút tiền gửi ngân hàng nhập quỹ tiền mặt khắc phục âm quỹ' : 'Bút toán điều chỉnh cân đối Sổ cái tổng hợp',
      },
      fields: [
        { name: 'voucherCode', label: 'Số chứng từ điều chỉnh', type: 'text', required: true },
        { name: 'entryDate', label: 'Ngày hạch toán', type: 'date', required: true },
        { name: 'debitAccount', label: 'Tài khoản Nợ', type: 'coa_select', required: true },
        { name: 'creditAccount', label: 'Tài khoản Có', type: 'coa_select', required: true },
        { name: 'amount', label: 'Số tiền (VND)', type: 'number', required: true },
        { name: 'description', label: 'Diễn giải bút toán', type: 'text', required: true, span: 2 },
      ],
    };
  }

  // 9. HR Employee missing department
  if (code === 'HR_EMPLOYEE_MISSING_DEPARTMENT') {
    const users = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE is_active = 1').all().catch(() => []);
    const profiles = await dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []);
    const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
    const affectedItems = users
      .filter((u) => !normalizeText(pMap.get(String(u.id))?.department))
      .slice(0, 30)
      .map((u) => {
        const p = pMap.get(String(u.id)) || {};
        return {
          id: String(u.id),
          label: `${u.employee_code || 'NV'} - ${u.name || u.email}`,
          values: {
            userId: String(u.id),
            fullName: u.name || u.email,
            department: '',
            position: p.position || 'Nhân viên',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'update_employee_dept',
      dialogTitle: 'Gắn Phòng ban / Đơn vị cho nhân sự',
      submitLabel: 'Cập nhật hồ sơ nhân sự',
      hint: 'Chọn nhân sự và gắn phòng ban trực thuộc để đồng bộ chấm công và bảng lương.',
      route: '/admin/hr/employees',
      affectedItems,
      initialValues: affectedItems[0]?.values || { userId: '', fullName: '', department: '', position: 'Nhân viên' },
      fields: [
        { name: 'fullName', label: 'Họ và tên nhân sự', type: 'text', disabled: true },
        { name: 'department', label: 'Phòng ban / Đơn vị', type: 'department_select', valueKey: 'name', required: true },
        { name: 'position', label: 'Chức danh', type: 'text' },
      ],
    };
  }

  // 10. HR Contracts expired / unsigned / expiring / active employee without contract
  if (['HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'CONTRACT_EXPIRING_SOON', 'HR_ACTIVE_NO_CONTRACT'].includes(code)) {
    const affectedItems = [];
    if (code === 'HR_ACTIVE_NO_CONTRACT') {
      const users = await dbConn.prepare("SELECT id, name, email, employee_code, role FROM users WHERE is_active = 1 AND role <> 'ADMIN'").all().catch(() => []);
      const contracts = await dbConn.prepare('SELECT employee_user_id, employee_name FROM contracts').all().catch(() => []);
      const profiles = await dbConn.prepare('SELECT * FROM employee_profiles').all().catch(() => []);
      const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
      const hasContractNames = new Set(contracts.map((c) => normalizeText(c.employee_name).toLowerCase()));
      for (const u of users) {
        if (hasContractNames.has(normalizeText(u.name).toLowerCase())) continue;
        const p = pMap.get(String(u.id)) || {};
        affectedItems.push({
          id: String(u.id),
          label: `${u.employee_code || 'NV'} - ${u.name || u.email}`,
          values: {
            mode: 'create',
            userId: String(u.id),
            code: `HDLD-${today.slice(0, 4)}-${String(u.employee_code || shortToken()).replace(/[^A-Z0-9]/gi, '').toUpperCase()}`,
            name: 'Hợp đồng lao động xác định thời hạn',
            employeeName: u.name || u.email,
            employeeCode: u.employee_code || '',
            department: p.department || '',
            position: p.position || 'Nhân viên',
            startDate: p.join_date ? String(p.join_date).slice(0, 10) : today,
            endDate: addDaysIso(today, 365),
            salary: Number(p.salary_base || 0),
            status: 'Còn hiệu lực',
          },
        });
      }
    } else {
      const contracts = await dbConn.prepare('SELECT * FROM contracts ORDER BY end_date ASC LIMIT 25').all().catch(() => []);
      for (const c of contracts) {
        const endDate = String(c.end_date || '').slice(0, 10);
        const st = normalizeText(c.status).toLowerCase();
        const needsFix = st.includes('chờ ký') || (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate <= addDaysIso(today, 30));
        if (!needsFix) continue;
        affectedItems.push({
          id: c.id,
          label: `${c.code} · ${c.party_b_name || c.employee_name} · ${c.status} (${endDate || 'KTH'})`,
          values: {
            mode: 'update',
            contractId: c.id,
            code: c.code,
            name: c.name,
            employeeName: c.party_b_name || c.employee_name || '',
            employeeCode: c.employee_code || '',
            department: c.department || '',
            position: c.position || '',
            startDate: String(c.start_date || today).slice(0, 10),
            endDate: endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < today ? addDaysIso(today, 365) : (endDate || addDaysIso(today, 365)),
            salary: Number(c.salary || 0),
            status: 'Còn hiệu lực',
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'create_or_update_contract',
      dialogTitle: code === 'HR_ACTIVE_NO_CONTRACT' ? 'Tạo Hợp đồng lao động cho nhân sự' : 'Gia hạn hoặc hoàn tất ký Hợp đồng',
      submitLabel: 'Lưu Hợp đồng',
      hint: 'Thông tin nhân sự và thời hạn đã được điền sẵn từ hồ sơ thực tế. Bạn có thể điều chỉnh lương, ngày hiệu lực và trạng thái.',
      route: '/admin/hr/contracts',
      affectedItems,
      initialValues: affectedItems[0]?.values || {
        mode: 'create',
        code: `HDLD-${today.slice(0, 4)}-${shortToken()}`,
        name: 'Hợp đồng lao động',
        employeeName: '',
        department: '',
        position: 'Nhân viên',
        startDate: today,
        endDate: addDaysIso(today, 365),
        salary: 0,
        status: 'Còn hiệu lực',
      },
      fields: [
        { name: 'code', label: 'Số hợp đồng', type: 'text', required: true },
        { name: 'name', label: 'Tên hợp đồng', type: 'text', required: true },
        { name: 'employeeName', label: 'Người lao động / Đối tác', type: 'text', required: true },
        { name: 'department', label: 'Đơn vị / Phòng ban', type: 'department_select', valueKey: 'name' },
        { name: 'startDate', label: 'Ngày bắt đầu', type: 'date', required: true },
        { name: 'endDate', label: 'Ngày kết thúc', type: 'date' },
        { name: 'salary', label: 'Mức lương / Giá trị (VND)', type: 'number' },
        {
          name: 'status',
          label: 'Trạng thái hợp đồng',
          type: 'select',
          options: [
            { value: 'Còn hiệu lực', label: 'Còn hiệu lực' },
            { value: 'Chờ ký', label: 'Chờ ký' },
            { value: 'Đã thanh lý', label: 'Đã thanh lý' },
          ],
        },
      ],
    };
  }

  // 11. Insurance unenrolled
  if (code === 'BHXH_UNENROLLED_ACTIVE') {
    const u = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE id = ? LIMIT 1').get(payload.employeeId || alertRow.entity_id).catch(() => null);
    const p = u ? await dbConn.prepare('SELECT * FROM employee_profiles WHERE user_id = ? LIMIT 1').get(u.id).catch(() => null) : null;
    return {
      alert: baseAlert,
      dialogKind: 'enroll_insurance',
      dialogTitle: 'Đăng ký tham gia Bảo hiểm xã hội',
      submitLabel: 'Lưu hồ sơ BHXH',
      hint: 'Tạo hồ sơ tham gia BHXH, BHYT, BHTN cho nhân sự chính thức đang hoạt động.',
      route: '/admin/insurance/overview',
      affectedItems: [],
      initialValues: {
        employeeId: u?.id || alertRow.entity_id,
        employeeName: u?.name || alertRow.title,
        employeeCode: u?.employee_code || '',
        department: p?.department || '',
        startMonth: today.slice(0, 7),
        salaryBase: Number(p?.salary_base || 5000000),
        status: 'Đang tham gia',
      },
      fields: [
        { name: 'employeeName', label: 'Nhân sự', type: 'text', required: true },
        { name: 'employeeCode', label: 'Mã nhân viên', type: 'text' },
        { name: 'startMonth', label: 'Tháng bắt đầu đóng', type: 'text', required: true, placeholder: 'YYYY-MM' },
        { name: 'salaryBase', label: 'Mức lương đóng BHXH (VND)', type: 'number', required: true },
        {
          name: 'status',
          label: 'Trạng thái BHXH',
          type: 'select',
          options: [
            { value: 'Đang tham gia', label: 'Đang tham gia' },
            { value: 'Báo tăng mới', label: 'Báo tăng mới' },
          ],
        },
      ],
    };
  }

  // 12. CRM partner missing tax code
  if (code === 'CRM_PARTNER_MISSING_TAX_CODE') {
    const partners = await dbConn.prepare("SELECT * FROM crm_contacts WHERE COALESCE(tax_code, '') = '' ORDER BY created_at DESC LIMIT 25").all().catch(() => []);
    const affectedItems = partners.map((c) => ({
      id: c.id,
      label: `${c.name} (${c.contact_type || 'Đối tác'})`,
      values: {
        partnerId: c.id,
        name: c.name || '',
        taxCode: c.tax_code || '',
        phone: c.phone || '',
        email: c.email || '',
        address: c.address || '',
      },
    }));
    return {
      alert: baseAlert,
      dialogKind: 'update_crm_partner',
      dialogTitle: 'Bổ sung Mã số thuế cho Khách hàng / Nhà cung cấp',
      submitLabel: 'Cập nhật đối tác CRM',
      hint: 'Bổ sung mã số thuế để xuất hóa đơn điện tử và đối chiếu thuế đầu vào chính xác.',
      route: '/admin/crm/customers',
      affectedItems,
      initialValues: affectedItems[0]?.values || { partnerId: '', name: '', taxCode: '', phone: '', email: '', address: '' },
      fields: [
        { name: 'name', label: 'Tên khách hàng / Nhà cung cấp', type: 'text', required: true, span: 2 },
        { name: 'taxCode', label: 'Mã số thuế', type: 'text', required: true, placeholder: '10 hoặc 13 chữ số' },
        { name: 'phone', label: 'Số điện thoại', type: 'text' },
        { name: 'email', label: 'Email', type: 'text' },
        { name: 'address', label: 'Địa chỉ', type: 'text', span: 2 },
      ],
    };
  }

  // 13. Overdue tasks / milestones
  if (code === 'TASK_OVERDUE_INCOMPLETE' || code === 'PLAN_MILESTONE_OVERDUE') {
    const affectedItems = [];
    if (code === 'TASK_OVERDUE_INCOMPLETE') {
      const tasks = await dbConn.prepare('SELECT * FROM tasks ORDER BY due_date ASC LIMIT 30').all().catch(() => []);
      for (const t of tasks) {
        const due = String(t.due_date || '').slice(0, 10);
        const st = normalizeText(t.status).toLowerCase();
        if (st.includes('hoàn thành') || st.includes('done') || st.includes('hủy')) continue;
        if (!due || due >= today) continue;
        affectedItems.push({
          id: t.id,
          label: `${t.title} · Hạn ${due} (${t.status || 'Đang mở'})`,
          values: {
            kind: 'task',
            id: t.id,
            title: t.title,
            dueDate: addDaysIso(today, 7),
            status: 'Đang thực hiện',
          },
        });
      }
    } else {
      const ms = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('plan_milestones', 'plan_items') LIMIT 30").all().catch(() => []);
      for (const m of ms) {
        const p = safeJsonParse(m.payload_json, {});
        const due = String(p.dueDate || p.targetDate || p.endDate || '').slice(0, 10);
        const st = normalizeText(p.status).toLowerCase();
        if (st.includes('hoàn thành') || st.includes('done')) continue;
        if (!due || due >= today) continue;
        affectedItems.push({
          id: m.record_key,
          label: `${p.title || p.name || m.record_key} · Hạn ${due}`,
          values: {
            kind: 'milestone',
            id: m.record_key,
            title: p.title || p.name || m.record_key,
            dueDate: addDaysIso(today, 14),
            status: 'Hoàn thành',
          },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'update_task_or_milestone',
      dialogTitle: code === 'PLAN_MILESTONE_OVERDUE' ? 'Cập nhật Cột mốc kế hoạch quá hạn' : 'Cập nhật Công việc quá hạn',
      submitLabel: 'Lưu tiến độ',
      hint: 'Chọn công việc quá hạn để đánh dấu Hoàn thành hoặc gia hạn ngày đến hạn mới.',
      route: code === 'PLAN_MILESTONE_OVERDUE' ? '/admin/plans/milestones' : '/admin/plans/tasks',
      affectedItems,
      initialValues: affectedItems[0]?.values || { kind: 'task', id: '', title: '', dueDate: addDaysIso(today, 7), status: 'Hoàn thành' },
      fields: [
        { name: 'title', label: 'Tiêu đề', type: 'text', required: true, span: 2 },
        { name: 'dueDate', label: 'Ngày hạn mới', type: 'date', required: true },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Hoàn thành', label: 'Hoàn thành' },
            { value: 'Đang thực hiện', label: 'Đang thực hiện (Gia hạn)' },
            { value: 'Đã hủy', label: 'Hủy bỏ' },
          ],
        },
      ],
    };
  }

  // 14. Proposals / Workflow requests / Attendance pending requests
  if (['PROPOSAL_PENDING_APPROVAL', 'WORKFLOW_PENDING_REQUESTS', 'ATTENDANCE_PENDING_REQUESTS'].includes(code)) {
    const affectedItems = [];
    if (code === 'PROPOSAL_PENDING_APPROVAL') {
      const props = await dbConn.prepare('SELECT * FROM employee_proposals ORDER BY created_at DESC LIMIT 25').all().catch(() => []);
      for (const pr of props) {
        const st = normalizeText(pr.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: pr.id,
          label: `${pr.title || pr.proposal_type || pr.id.slice(0, 8)} · ${pr.status}`,
          values: { kind: 'proposal', id: pr.id, title: pr.title || '', decision: 'Đã duyệt', note: '' },
        });
      }
    } else if (code === 'ATTENDANCE_PENDING_REQUESTS') {
      const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('attendance_leave_requests', 'attendance_overtime', 'attendance_explanations') LIMIT 30").all().catch(() => []);
      for (const r of rows) {
        const p = safeJsonParse(r.payload_json, {});
        const st = normalizeText(p.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: `${r.scope}:${r.record_key}`,
          label: `${p.employeeName || p.employee || 'Nhân sự'} · ${p.type || p.reason || r.scope} · ${p.startDate || p.date || ''}`,
          values: { kind: 'collection', scope: r.scope, id: r.record_key, title: p.reason || p.type || r.record_key, decision: 'Đã duyệt', note: '' },
        });
      }
    } else {
      const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('workflow_requests', 'business_travels') LIMIT 25").all().catch(() => []);
      for (const r of rows) {
        const p = safeJsonParse(r.payload_json, {});
        const st = normalizeText(p.status).toLowerCase();
        if (!st.includes('chờ') && st !== 'pending') continue;
        affectedItems.push({
          id: `${r.scope}:${r.record_key}`,
          label: `${p.title || p.name || r.record_key} · ${p.status || 'Chờ duyệt'}`,
          values: { kind: 'collection', scope: r.scope, id: r.record_key, title: p.title || p.name || r.record_key, decision: 'Đã duyệt', note: '' },
        });
      }
    }
    return {
      alert: baseAlert,
      dialogKind: 'approve_pending_item',
      dialogTitle: code === 'ATTENDANCE_PENDING_REQUESTS' ? 'Phê duyệt đơn Chấm công / Nghỉ phép' : 'Phê duyệt Đề xuất / Quy trình chờ xử lý',
      submitLabel: 'Xác nhận phê duyệt',
      hint: 'Chọn đơn hoặc đề xuất đang chờ duyệt để phê duyệt hoặc từ chối ngay tại đây.',
      route: route || '/admin/hr/proposals',
      affectedItems,
      initialValues: affectedItems[0]?.values || { kind: 'proposal', id: '', title: '', decision: 'Đã duyệt', note: '' },
      fields: [
        { name: 'title', label: 'Tiêu đề hồ sơ', type: 'text', disabled: true, span: 2 },
        {
          name: 'decision',
          label: 'Quyết định xử lý',
          type: 'select',
          required: true,
          options: [
            { value: 'Đã duyệt', label: 'Phê duyệt' },
            { value: 'Từ chối', label: 'Từ chối' },
          ],
        },
        { name: 'note', label: 'Ghi chú phê duyệt', type: 'text', span: 2 },
      ],
    };
  }

  // 15. Asset depreciation / broken asset repair
  if (code === 'ASSET_MISSING_DEPRECIATION' || code === 'ASSET_BROKEN_NO_REPAIR') {
    const assets = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('asset_items', 'finance_fixed_assets') LIMIT 30").all().catch(() => []);
    const affectedItems = assets.map((a) => {
      const p = safeJsonParse(a.payload_json, {});
      const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
      const months = Math.max(12, Number(p.usefulLifeMonths || 36));
      return {
        id: a.record_key,
        label: `${p.code || a.record_key} · ${p.name || 'Tài sản'} (${cost.toLocaleString('vi-VN')} đ)`,
        values: {
          assetKey: a.record_key,
          assetCode: p.code || a.record_key,
          assetName: p.name || a.record_key,
          period: today.slice(0, 7),
          date: today,
          amount: code === 'ASSET_MISSING_DEPRECIATION' ? Math.round(cost / months) : 0,
          note: code === 'ASSET_MISSING_DEPRECIATION' ? `Khấu hao kỳ ${today.slice(0, 7)}` : `Sửa chữa tài sản ${p.name || ''}`,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: code === 'ASSET_MISSING_DEPRECIATION' ? 'create_asset_depreciation' : 'create_asset_repair',
      dialogTitle: code === 'ASSET_MISSING_DEPRECIATION' ? 'Trích khấu hao Tài sản cố định' : 'Lập phiếu Sửa chữa / Bảo trì tài sản',
      submitLabel: code === 'ASSET_MISSING_DEPRECIATION' ? 'Ghi nhận khấu hao' : 'Tạo phiếu sửa chữa',
      hint: 'Mức trích khấu hao hoặc thông tin tài sản được tính sẵn từ nguyên giá tài sản thực tế.',
      route: code === 'ASSET_MISSING_DEPRECIATION' ? '/admin/assets/depreciation' : '/admin/assets/repairs',
      affectedItems,
      initialValues: affectedItems[0]?.values || { assetKey: '', assetCode: '', assetName: '', period: today.slice(0, 7), date: today, amount: 0, note: '' },
      fields: [
        { name: 'assetName', label: 'Tên tài sản', type: 'text', required: true, span: 2 },
        { name: 'period', label: 'Kỳ hạch toán', type: 'text', placeholder: 'YYYY-MM' },
        { name: 'date', label: 'Ngày thực hiện', type: 'date', required: true },
        { name: 'amount', label: code === 'ASSET_MISSING_DEPRECIATION' ? 'Giá trị khấu hao (VND)' : 'Chi phí dự kiến (VND)', type: 'number', required: true },
        { name: 'note', label: 'Nội dung thực hiện', type: 'text', span: 2 },
      ],
    };
  }

  // 16. Loans, Advances, Prepaid, Budget
  if (['LOAN_OVERDUE_OR_DUE_SOON', 'ADVANCE_OVERDUE_UNSETTLED', 'PREPAID_PENDING_ALLOCATION', 'BUDGET_OVERRUN'].includes(code)) {
    const scopeMap = {
      LOAN_OVERDUE_OR_DUE_SOON: { scope: 'finance_loans', title: 'Ghi nhận trả nợ / gia hạn Khoản vay', btn: 'Lưu giao dịch khoản vay', route: '/admin/finance/cash/loans' },
      ADVANCE_OVERDUE_UNSETTLED: { scope: 'finance_advances', title: 'Hoàn ứng / Thanh toán Tạm ứng', btn: 'Ghi nhận hoàn ứng', route: '/admin/finance/advances' },
      PREPAID_PENDING_ALLOCATION: { scope: 'finance_prepaid', title: 'Phân bổ Chi phí trả trước TK 242', btn: 'Thực hiện phân bổ kỳ này', route: '/admin/finance/prepaid-expenses' },
      BUDGET_OVERRUN: { scope: 'finance_budgets', title: 'Điều chỉnh hạn mức Ngân sách', btn: 'Cập nhật ngân sách', route: '/admin/finance/budget' },
    };
    const meta = scopeMap[code];
    const rows = await dbConn.prepare('SELECT record_key, payload_json FROM collection_records WHERE scope = ? LIMIT 25').all(meta.scope).catch(() => []);
    const affectedItems = rows.map((r) => {
      const p = safeJsonParse(r.payload_json, {});
      const amt = toVndInt(p.remainingAmount ?? p.amount ?? p.plannedAmount ?? p.principal ?? 0);
      return {
        id: r.record_key,
        label: `${p.code || r.record_key} · ${p.name || p.title || p.employeeName || p.lender || 'Khoản mục'} · ${amt.toLocaleString('vi-VN')} đ`,
        values: {
          scope: meta.scope,
          recordKey: r.record_key,
          title: p.name || p.title || p.employeeName || p.lender || r.record_key,
          date: today,
          amount: code === 'BUDGET_OVERRUN' ? toVndInt(p.actualAmount || p.spent || amt) : amt,
          note: `Xử lý cảnh báo ${meta.title}`,
        },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'update_finance_collection',
      dialogTitle: meta.title,
      submitLabel: meta.btn,
      hint: 'Dữ liệu lấy từ hồ sơ thực tế trong hệ thống. Bạn có thể điều chỉnh số tiền và ngày thực hiện trước khi lưu.',
      route: meta.route,
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: meta.scope, recordKey: '', title: '', date: today, amount: 0, note: '' },
      fields: [
        { name: 'title', label: 'Khoản mục', type: 'text', disabled: true, span: 2 },
        { name: 'date', label: 'Ngày thực hiện', type: 'date', required: true },
        { name: 'amount', label: code === 'BUDGET_OVERRUN' ? 'Hạn mức ngân sách mới (VND)' : 'Số tiền xử lý (VND)', type: 'number', required: true },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  // 17. Bank account incomplete
  if (code === 'BANK_ACCOUNT_INCOMPLETE') {
    const accounts = await dbConn.prepare('SELECT * FROM finance_bank_accounts ORDER BY created_at DESC LIMIT 20').all().catch(() => []);
    const affectedItems = accounts
      .filter((a) => !normalizeText(a.ledger_account_code) || !normalizeText(a.account_holder) || !normalizeText(a.bank_name))
      .map((a) => ({
        id: a.id,
        label: `${a.bank_name || 'Ngân hàng'} - ${a.account_number || a.id.slice(0, 8)}`,
        values: {
          bankAccountId: a.id,
          bankName: a.bank_name || '',
          accountHolder: a.account_holder || '',
          ledgerAccountCode: a.ledger_account_code || '1121',
        },
      }));
    return {
      alert: baseAlert,
      dialogKind: 'update_bank_account',
      dialogTitle: 'Hoàn thiện thông tin Tài khoản ngân hàng',
      submitLabel: 'Cập nhật tài khoản NH',
      hint: 'Bổ sung tên ngân hàng, chủ tài khoản và tài khoản kế toán (1121 / 1388) để đối soát sổ cái.',
      route: '/admin/finance/cash/bank-accounts',
      affectedItems,
      initialValues: affectedItems[0]?.values || { bankAccountId: '', bankName: '', accountHolder: '', ledgerAccountCode: '1121' },
      fields: [
        { name: 'bankName', label: 'Tên ngân hàng', type: 'text', required: true },
        { name: 'accountHolder', label: 'Chủ tài khoản', type: 'text', required: true },
        { name: 'ledgerAccountCode', label: 'Tài khoản kế toán', type: 'coa_select', required: true },
      ],
    };
  }

  // 18. Tickets / Backup / Company profile
  if (code === 'TICKET_OVERDUE_OR_UNASSIGNED') {
    const rows = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('tickets', 'ticket_incidents') LIMIT 25").all().catch(() => []);
    const affectedItems = rows.map((r) => {
      const p = safeJsonParse(r.payload_json, {});
      return {
        id: `${r.scope}:${r.record_key}`,
        label: `${p.code || r.record_key} · ${p.title || p.subject || 'Yêu cầu hỗ trợ'}`,
        values: { scope: r.scope, recordKey: r.record_key, title: p.title || p.subject || '', status: 'Đang xử lý', note: '' },
      };
    });
    return {
      alert: baseAlert,
      dialogKind: 'resolve_ticket',
      dialogTitle: 'Cập nhật và phân công Ticket / Sự cố',
      submitLabel: 'Lưu cập nhật',
      hint: 'Cập nhật trạng thái và ghi chú xử lý cho ticket quá hạn hoặc chưa có người phụ trách.',
      route: '/admin/tickets',
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: 'tickets', recordKey: '', title: '', status: 'Đã xử lý', note: '' },
      fields: [
        { name: 'title', label: 'Tiêu đề ticket', type: 'text', disabled: true, span: 2 },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Đang xử lý', label: 'Đang xử lý' },
            { value: 'Đã xử lý', label: 'Đã xử lý' },
            { value: 'Đã đóng', label: 'Đã đóng' },
          ],
        },
        { name: 'note', label: 'Nội dung phản hồi', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'SYSTEM_BACKUP_STALE_OR_MISSING') {
    return {
      alert: baseAlert,
      dialogKind: 'create_backup_record',
      dialogTitle: 'Tạo điểm sao lưu dữ liệu hệ thống',
      submitLabel: 'Tạo bản sao lưu ngay',
      hint: 'Ghi nhận điểm sao lưu mới cho hệ thống ERP để đảm bảo an toàn dữ liệu.',
      route: '/admin/system/backup',
      affectedItems: [],
      initialValues: {
        name: `Sao lưu định kỳ ${today}`,
        note: 'Sao lưu toàn bộ cơ sở dữ liệu ERP từ Trung tâm cảnh báo',
      },
      fields: [
        { name: 'name', label: 'Tên bản sao lưu', type: 'text', required: true, span: 2 },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'COMPANY_PROFILE_INCOMPLETE') {
    const kv = await dbConn.prepare("SELECT value_json FROM kv_store WHERE key = 'company_profile' LIMIT 1").get().catch(() => null);
    const cur = kv ? safeJsonParse(kv.value_json, {}) : {};
    return {
      alert: baseAlert,
      dialogKind: 'update_company_profile',
      dialogTitle: 'Hoàn thiện Thông tin pháp nhân Doanh nghiệp',
      submitLabel: 'Lưu thông tin doanh nghiệp',
      hint: 'Thông tin pháp nhân và mã số thuế được dùng chung trên toàn bộ hóa đơn điện tử, hợp đồng và tờ khai thuế.',
      route: '/admin/system/settings',
      affectedItems: [],
      initialValues: {
        companyName: cur.companyName || cur.name || '',
        taxCode: cur.taxCode || '',
        address: cur.address || '',
        representative: cur.representative || '',
      },
      fields: [
        { name: 'companyName', label: 'Tên doanh nghiệp', type: 'text', required: true, span: 2 },
        { name: 'taxCode', label: 'Mã số thuế doanh nghiệp', type: 'text', required: true },
        { name: 'representative', label: 'Người đại diện pháp luật', type: 'text' },
        { name: 'address', label: 'Địa chỉ trụ sở', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'PAYROLL_DRAFT_UNPAID') {
    const sheets = await dbConn.prepare("SELECT scope, record_key, payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll_sheets') LIMIT 25").all().catch(() => []);
    const affectedItems = sheets
      .filter((r) => {
        const st = normalizeText(safeJsonParse(r.payload_json, {}).status).toLowerCase();
        return st.includes('nháp') || st.includes('chờ') || st === 'draft' || st === 'pending';
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: `${r.scope}:${r.record_key}`,
          label: `${p.name || p.title || p.period || r.record_key} · ${p.status || 'Nháp'}`,
          values: { scope: r.scope, recordKey: r.record_key, title: p.name || p.title || p.period || r.record_key, status: 'Đã chốt', note: '' },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'approve_payroll_sheet',
      dialogTitle: 'Chốt và phê duyệt Bảng lương',
      submitLabel: 'Chốt Bảng lương',
      hint: 'Chọn bảng lương nháp hoặc chờ duyệt để chốt và chuyển sang trạng thái sẵn sàng chi trả.',
      route: '/admin/finance/payroll',
      affectedItems,
      initialValues: affectedItems[0]?.values || { scope: 'finance_payroll_sheets', recordKey: '', title: '', status: 'Đã chốt', note: '' },
      fields: [
        { name: 'title', label: 'Kỳ bảng lương', type: 'text', disabled: true, span: 2 },
        {
          name: 'status',
          label: 'Trạng thái mới',
          type: 'select',
          required: true,
          options: [
            { value: 'Đã chốt', label: 'Đã chốt bảng lương' },
            { value: 'Đã chi trả', label: 'Đã chi trả xong' },
          ],
        },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'INVENTORY_LOW_OR_NEGATIVE') {
    const items = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory' LIMIT 30").all().catch(() => []);
    const affectedItems = items
      .filter((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const qty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
        const min = Number(p.minStock ?? p.minThreshold ?? 0);
        return qty < 0 || (min > 0 && qty <= min);
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        const curQty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
        const minQty = Math.max(10, Number(p.minStock ?? p.minThreshold ?? 10));
        return {
          id: r.record_key,
          label: `${p.code || r.record_key} · ${p.name || 'Hàng hóa'} (Tồn: ${curQty})`,
          values: {
            recordKey: r.record_key,
            itemName: p.name || r.record_key,
            addQuantity: Math.max(1, minQty - curQty + 5),
            unitPrice: toVndInt(p.costPrice ?? p.price ?? 0),
            date: today,
            note: `Nhập bổ sung tồn kho cho ${p.name || r.record_key}`,
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'create_inventory_receipt',
      dialogTitle: 'Lập phiếu Nhập kho bổ sung hàng tồn',
      submitLabel: 'Nhập kho ngay',
      hint: 'Số lượng cần nhập bổ sung đã được gợi ý tự động dựa trên mức tồn kho tối thiểu.',
      route: '/admin/finance/inventory/catalog',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', itemName: '', addQuantity: 10, unitPrice: 0, date: today, note: '' },
      fields: [
        { name: 'itemName', label: 'Mặt hàng cần nhập', type: 'text', disabled: true, span: 2 },
        { name: 'addQuantity', label: 'Số lượng nhập thêm', type: 'number', required: true },
        { name: 'unitPrice', label: 'Đơn giá nhập (VND)', type: 'number' },
        { name: 'date', label: 'Ngày nhập kho', type: 'date', required: true },
        { name: 'note', label: 'Ghi chú phiếu nhập', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'ORG_UNITS_MISSING') {
    return {
      alert: baseAlert,
      dialogKind: 'create_org_unit',
      dialogTitle: 'Thêm Đơn vị / Phòng ban tổ chức',
      submitLabel: 'Tạo Đơn vị',
      hint: 'Khai báo phòng ban đầu tiên để gắn cho nhân sự, nguồn thu và bảng lương.',
      route: '/admin/business/org-units',
      affectedItems: [],
      initialValues: { code: 'PB-01', name: 'Phòng Kinh doanh và Vận hành', type: 'Phòng ban', note: '' },
      fields: [
        { name: 'code', label: 'Mã đơn vị', type: 'text', required: true },
        { name: 'name', label: 'Tên đơn vị / Phòng ban', type: 'text', required: true },
        { name: 'type', label: 'Loại đơn vị', type: 'text' },
        { name: 'note', label: 'Ghi chú', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'TAX_DECLARATION_UNFILED') {
    const rows = await dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_tax' LIMIT 25").all().catch(() => []);
    const affectedItems = rows
      .filter((r) => {
        const st = normalizeText(safeJsonParse(r.payload_json, {}).status).toLowerCase();
        return !st.includes('đã nộp') && !st.includes('hoàn thành') && !st.includes('paid');
      })
      .map((r) => {
        const p = safeJsonParse(r.payload_json, {});
        return {
          id: r.record_key,
          label: `${p.taxType || p.name || r.record_key} · ${toVndInt(p.amount).toLocaleString('vi-VN')} đ · Hạn ${p.dueDate || p.deadline || ''}`,
          values: {
            recordKey: r.record_key,
            taxName: p.taxType || p.name || r.record_key,
            amount: toVndInt(p.amount),
            paidDate: today,
            referenceCode: p.referenceCode || '',
            status: 'Đã nộp',
          },
        };
      });
    return {
      alert: baseAlert,
      dialogKind: 'record_tax_payment',
      dialogTitle: 'Ghi nhận Nộp thuế vào Ngân sách Nhà nước',
      submitLabel: 'Xác nhận đã nộp thuế',
      hint: 'Cập nhật ngày nộp và số tham chiếu chứng từ nộp thuế NSNN.',
      route: '/admin/finance/tax/declaration',
      affectedItems,
      initialValues: affectedItems[0]?.values || { recordKey: '', taxName: '', amount: 0, paidDate: today, referenceCode: '', status: 'Đã nộp' },
      fields: [
        { name: 'taxName', label: 'Khoản thuế / Tờ khai', type: 'text', disabled: true, span: 2 },
        { name: 'amount', label: 'Số tiền nộp (VND)', type: 'number', required: true },
        { name: 'paidDate', label: 'Ngày nộp thuế', type: 'date', required: true },
        { name: 'referenceCode', label: 'Số chứng từ / Mã tham chiếu eTax', type: 'text', span: 2 },
      ],
    };
  }

  if (code === 'USER_ACCOUNT_INACTIVE_PENDING') {
    const users = await dbConn.prepare('SELECT id, name, email, employee_code FROM users WHERE is_active = 0 LIMIT 30').all().catch(() => []);
    const profiles = await dbConn.prepare('SELECT user_id, employment_status FROM employee_profiles').all().catch(() => []);
    const pMap = new Map(profiles.map((p) => [String(p.user_id), p]));
    const affectedItems = users
      .filter((u) => {
        const st = normalizeText(pMap.get(String(u.id))?.employment_status).toLowerCase();
        return !st.includes('nghỉ') && !st.includes('resign');
      })
      .map((u) => ({
        id: String(u.id),
        label: `${u.employee_code || 'NV'} - ${u.name || u.email} (${u.email})`,
        values: { userId: String(u.id), fullName: u.name || u.email, action: 'activate' },
      }));
    return {
      alert: baseAlert,
      dialogKind: 'update_inactive_user',
      dialogTitle: 'Kích hoạt tài khoản hoặc cập nhật trạng thái nhân sự',
      submitLabel: 'Cập nhật tài khoản',
      hint: 'Chọn tài khoản nhân sự đang chờ kích hoạt để mở quyền đăng nhập hoặc đánh dấu đã nghỉ việc.',
      route: '/admin/hr/employees',
      affectedItems,
      initialValues: affectedItems[0]?.values || { userId: '', fullName: '', action: 'activate' },
      fields: [
        { name: 'fullName', label: 'Nhân sự', type: 'text', disabled: true, span: 2 },
        {
          name: 'action',
          label: 'Thao tác áp dụng',
          type: 'select',
          required: true,
          span: 2,
          options: [
            { value: 'activate', label: 'Kích hoạt tài khoản (Đang hoạt động)' },
            { value: 'resigned', label: 'Cập nhật trạng thái Đã nghỉ việc' },
          ],
        },
      ],
    };
  }

  return {
    alert: baseAlert,
    dialogKind: 'generic_resolve',
    dialogTitle: `Xử lý cảnh báo: ${alertRow.title}`,
    submitLabel: 'Xác nhận đã xử lý',
    hint: alertRow.message,
    route: route || '/admin/finance/overview',
    affectedItems: [],
    initialValues: {
      note: 'Đã kiểm tra và khắc phục sai sót',
    },
    fields: [
      { name: 'note', label: 'Ghi chú kết quả xử lý', type: 'text', required: true, span: 2 },
    ],
  };
}

export async function buildAlertPrefillByCode(dbConn = db, alertCode) {
  const cleanCode = normalizeText(alertCode);
  if (!cleanCode) throw createLinkError(400, 'Thiếu mã loại cảnh báo.');
  let row = await dbConn.prepare("SELECT id FROM contextual_alerts WHERE alert_code = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 1").get(cleanCode);
  if (!row) {
    await evaluateContextualAlerts(dbConn, { trigger: 'prefill_by_code' }).catch(() => {});
    row = await dbConn.prepare("SELECT id FROM contextual_alerts WHERE alert_code = ? AND status = 'open' ORDER BY updated_at DESC LIMIT 1").get(cleanCode);
  }
  if (!row) {
    throw createLinkError(404, 'Cảnh báo này đã được xử lý xong hoặc không còn hiệu lực.');
  }
  return buildAlertPrefill(dbConn, row.id);
}

export async function executeAlertQuickResolve(dbConn = db, {
  alertId,
  dialogKind = '',
  values = {},
  actor = { id: 'system', name: 'Admin' },
  recordAuditEvent,
} = {}) {
  const cleanId = normalizeText(alertId);
  if (!cleanId) throw createLinkError(400, 'Thiếu mã cảnh báo.');
  const alertRow = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alertRow) throw createLinkError(404, 'Không tìm thấy cảnh báo.');

  const now = new Date().toISOString();
  const actorId = await resolveValidUserId(dbConn, actor?.id);
  let resultMessage = 'Đã xử lý cảnh báo thành công.';
  let affectedModules = ['alerts', alertRow.module_key, 'overviews'];

  if (dialogKind === 'create_shop_source') {
    const code = normalizeText(values.code).toUpperCase();
    const name = normalizeText(values.name);
    const defaultItemName = normalizeText(values.defaultItemName);
    if (!code || !name) throw createLinkError(422, 'Mã và tên Nguồn thu là bắt buộc.');
    if (!defaultItemName) throw createLinkError(422, 'Tên hàng hóa, dịch vụ của Nguồn thu là bắt buộc.');
    const dup = await dbConn.prepare('SELECT id FROM shop_sources WHERE LOWER(code) = LOWER(?) LIMIT 1').get(code);
    if (dup) throw createLinkError(409, `Mã nguồn thu "${code}" đã tồn tại.`);
    const newId = randomUUID();
    const vatNum = Number.isFinite(Number(values.defaultVatRate)) ? Number(values.defaultVatRate) : 10;
    await dbConn.prepare(`
      INSERT INTO shop_sources (
        id, company_id, org_unit_id, org_unit_name, code, name, channel_type, platform,
        default_cash_account, default_bank_account_id, default_revenue_account, default_receivable_account,
        default_item_name, default_item_code, default_unit, default_vat_rate,
        tax_mode, allowed_user_ids_json, status, effective_from, effective_to, notes, created_by, created_at, updated_at
      ) VALUES (?, '', ?, ?, ?, ?, ?, ?, '', '', ?, '131', ?, ?, ?, ?, 'enterprise_vat', '[]', 'active', '', '', '', ?, ?, ?)
    `).run(
      newId,
      normalizeText(values.orgUnitId),
      normalizeText(values.orgUnitName),
      code,
      name,
      normalizeText(values.channelType) || 'web',
      normalizeText(values.platform),
      normalizeText(values.defaultRevenueAccount) || '511',
      defaultItemName,
      normalizeText(values.defaultItemCode) || 'DV1',
      normalizeText(values.defaultUnit) || 'Lần',
      vatNum,
      actorId,
      now,
      now,
    );
    if (values.autoAssignUnassigned === 'yes') {
      await dbConn.prepare("UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
      await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
      await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(newId, now);
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'bank', 'cash', 'sales', 'ledger', 'overviews'];
    resultMessage = `Đã tạo Nguồn thu ${code} - ${name}${values.autoAssignUnassigned === 'yes' ? ' và tự động gắn cho các chứng từ chưa có nguồn' : ''}.`;
  } else if (dialogKind === 'update_shop_item') {
    const sid = normalizeText(values.shopId);
    const defaultItemName = normalizeText(values.defaultItemName);
    if (!sid || !defaultItemName) throw createLinkError(422, 'Cần chọn Nguồn thu và nhập Tên hàng hóa, dịch vụ.');
    const vatNum = Number.isFinite(Number(values.defaultVatRate)) ? Number(values.defaultVatRate) : 10;
    await dbConn.prepare(`
      UPDATE shop_sources
      SET name = ?, org_unit_id = ?, org_unit_name = ?, default_item_name = ?, default_item_code = ?, default_unit = ?, default_vat_rate = ?, updated_at = ?
      WHERE id = ?
    `).run(
      normalizeText(values.name),
      normalizeText(values.orgUnitId),
      normalizeText(values.orgUnitName),
      defaultItemName,
      normalizeText(values.defaultItemCode) || 'DV1',
      normalizeText(values.defaultUnit) || 'Lần',
      vatNum,
      now,
      sid,
    );
    affectedModules = ['alerts', 'shops', 'einvoices', 'cash', 'overviews'];
    resultMessage = `Đã cập nhật mặt hàng "${defaultItemName}" cho Nguồn thu.`;
  } else if (dialogKind === 'assign_shop_source') {
    const sid = normalizeText(values.shopId);
    if (!sid) throw createLinkError(422, 'Vui lòng chọn Nguồn thu.');
    const kind = normalizeText(values.targetKind) || 'all';
    if (kind === 'all' || kind === 'einvoices') {
      await dbConn.prepare("UPDATE tax_hub_einvoices SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(sid, now);
    }
    if (kind === 'all' || kind === 'bank') {
      await dbConn.prepare("UPDATE tax_hub_bank_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(sid, now);
    }
    if (kind === 'all' || kind === 'cash') {
      await dbConn.prepare("UPDATE finance_cash_transactions SET shop_id = ?, updated_at = ? WHERE shop_id IS NULL OR shop_id = ''").run(sid, now);
    }
    affectedModules = ['alerts', 'shops', 'einvoices', 'bank', 'cash', 'overviews'];
    resultMessage = 'Đã gắn Nguồn thu hàng loạt cho các chứng từ chưa có nguồn.';
  } else if (dialogKind === 'create_sales_order' || dialogKind === 'create_purchase_order') {
    const isSale = dialogKind === 'create_sales_order';
    const docId = randomUUID();
    const docCode = normalizeText(values.code) || `${isSale ? 'DBH' : 'DMH'}-${todayIsoVn().replace(/-/g, '')}-${shortToken()}`;
    const docDate = normalizeText(values.docDate) || todayIsoVn();
    const amount = Math.max(1, toVndInt(values.amount));
    const partnerName = normalizeText(values.partnerName) || (isSale ? 'Khách lẻ' : 'Nhà cung cấp');
    await dbConn.prepare(`
      INSERT INTO finance_documents (
        id, document_type, code, subtype, partner_name, description,
        amount, paid_amount, document_date, due_date, status, tax_code, vat_rate, vat_amount,
        shop_id, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Đã duyệt', '', 0, 0, ?, ?, ?, ?)
    `).run(
      docId,
      isSale ? 'sale' : 'purchase',
      docCode,
      isSale ? 'Đơn đặt hàng' : 'Đơn mua hàng',
      partnerName,
      normalizeText(values.description),
      amount,
      amount,
      docDate,
      docDate,
      normalizeText(values.shopId),
      actorId,
      now,
      now,
    );
    const srcType = normalizeText(values.sourceEntityType);
    const srcId = normalizeText(values.sourceEntityId);
    if (srcType && srcId) {
      await insertDocLink(dbConn, {
        shopId: normalizeText(values.shopId),
        direction: isSale ? 'in' : 'out',
        sourceType: 'finance_document',
        sourceId: docId,
        targetType: srcType,
        targetId: srcId,
        linkType: isSale ? 'sales_order_settlement' : 'purchase_order_settlement',
        allocatedAmount: amount,
        note: `Liên kết tự động từ xử lý cảnh báo (${docCode})`,
        actorId,
        now,
      });
      if (!isSale && srcType === 'cash_transaction' && values.purpose) {
        await dbConn.prepare('UPDATE finance_cash_transactions SET purchase_purpose = ?, updated_at = ? WHERE id = ?')
          .run(normalizeText(values.purpose), now, srcId).catch(() => {});
      }
    }
    affectedModules = ['alerts', 'sales', 'purchasing', 'cash', 'bank', 'einvoices', 'overviews'];
    resultMessage = `Đã lập ${isSale ? 'Đơn bán hàng' : 'Đơn mua hàng'} ${docCode} và liên kết chứng từ gốc.`;
  } else if (dialogKind === 'create_cash_voucher') {
    const txId = randomUUID();
    const txType = values.type === 'Chi' ? 'Chi' : 'Thu';
    const txCode = `${txType === 'Thu' ? 'PT' : 'PC'}-${todayIsoVn().replace(/-/g, '')}-${shortToken()}`;
    const amount = Math.max(1, toVndInt(values.amount));
    const txDate = normalizeText(values.transactionDate) || todayIsoVn();
    const isBank = normalizeText(values.paymentMethod) !== 'Tiền mặt';
    await dbConn.prepare(`
      INSERT INTO finance_cash_transactions (
        id, code, transaction_type, source, category, amount, transaction_date,
        counterparty, account_name, status, note, source_document, shop_id, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Đã hoàn thành', ?, ?, ?, ?, ?, ?)
    `).run(
      txId,
      txCode,
      txType,
      isBank ? 'bank' : 'petty',
      txType === 'Thu' ? 'Thu tiền bán hàng' : 'Chi thanh toán',
      amount,
      txDate,
      normalizeText(values.counterparty) || 'Đối tượng thu chi',
      isBank ? 'Tiền gửi ngân hàng' : 'Tiền mặt tại quỹ',
      normalizeText(values.description),
      values.sourceEntityType === 'bank_transaction' && values.sourceEntityId ? `bank-tx:${values.sourceEntityId}` : '',
      normalizeText(values.shopId),
      actorId,
      now,
      now,
    );
    if (values.sourceEntityType && values.sourceEntityId) {
      await insertDocLink(dbConn, {
        shopId: normalizeText(values.shopId),
        direction: txType === 'Thu' ? 'in' : 'out',
        sourceType: 'cash_transaction',
        sourceId: txId,
        targetType: normalizeText(values.sourceEntityType),
        targetId: normalizeText(values.sourceEntityId),
        linkType: values.sourceEntityType === 'bank_transaction' ? 'bank_to_cash_sync' : 'payment_settlement',
        allocatedAmount: amount,
        note: `Tạo từ xử lý cảnh báo (${txCode})`,
        actorId,
        now,
      });
      if (values.sourceEntityType === 'finance_document') {
        await dbConn.prepare('UPDATE finance_documents SET paid_amount = COALESCE(paid_amount, 0) + ?, updated_at = ? WHERE id = ?')
          .run(amount, now, values.sourceEntityId).catch(() => {});
      }
    }
    affectedModules = ['alerts', 'cash', 'bank', 'einvoices', 'receivables', 'payables', 'overviews'];
    resultMessage = `Đã lập phiếu ${txType} ${txCode} (${amount.toLocaleString('vi-VN')} đ) và đối chiếu chứng từ.`;
  } else if (dialogKind === 'fix_einvoice_draft_item') {
    const itemName = normalizeText(values.itemName);
    if (!itemName) throw createLinkError(422, 'Vui lòng nhập Tên hàng hóa, dịch vụ.');
    const vatRate = Number.isFinite(Number(values.vatRate)) ? Number(values.vatRate) : 10;
    const itemCode = normalizeText(values.itemCode) || 'DV1';
    const unit = normalizeText(values.unit) || 'Lần';
    const target = await dbConn.prepare('SELECT * FROM tax_hub_einvoices WHERE id = ? LIMIT 1').get(values.entityId || alertRow.entity_id);
    if (target && ['draft', 'failed'].includes(target.status)) {
      const total = toVndInt(target.total_amount);
      const sub = vatRate > 0 ? Math.round(total / (1 + vatRate / 100)) : total;
      const vatAmt = total - sub;
      const nextItems = [{
        line_number: 1,
        line_type: 1,
        item_code: itemCode,
        item_name: itemName,
        name: itemName,
        unit,
        quantity: 1,
        unit_price: sub,
        amount: sub,
        tax_rate: vatRate,
        tax_amount: vatAmt,
        total_amount: total,
      }];
      await dbConn.prepare('UPDATE tax_hub_einvoices SET items_json = ?, subtotal_amount = ?, vat_rate = ?, vat_amount = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextItems), sub, vatRate, vatAmt, now, target.id);
    }
    affectedModules = ['alerts', 'einvoices', 'overviews'];
    resultMessage = `Đã cập nhật tên hàng hóa bản nháp thành "${itemName}" (VAT ${vatRate}%).`;
  } else if (dialogKind === 'create_or_post_input_invoice') {
    const total = Math.max(0, toVndInt(values.totalAmount));
    const vatRate = Number.isFinite(Number(values.vatRate)) ? Number(values.vatRate) : 10;
    const sub = vatRate > 0 ? Math.round(total / (1 + vatRate / 100)) : total;
    const vatAmt = total - sub;
    if (values.inputEinvoiceId) {
      await dbConn.prepare(`
        UPDATE finance_input_einvoices
        SET invoice_number = ?, invoice_series = ?, invoice_date = ?, seller_name = ?, seller_tax_code = ?,
            subtotal_amount = ?, vat_rate = ?, vat_amount = ?, total_amount = ?, status = 'posted', notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        normalizeText(values.invoiceNumber),
        normalizeText(values.invoiceSeries),
        normalizeText(values.issuedDate) || todayIsoVn(),
        normalizeText(values.sellerName),
        normalizeText(values.sellerTaxCode),
        sub,
        vatRate,
        vatAmt,
        total,
        normalizeText(values.note),
        now,
        values.inputEinvoiceId,
      );
    } else {
      const invId = randomUUID();
      const dedupKey = `${normalizeText(values.sellerTaxCode || 'NCC')}|${normalizeText(values.invoiceSeries || '1C')}|${normalizeText(values.invoiceNumber || shortToken())}|${invId.slice(0, 6)}`;
      await dbConn.prepare(`
        INSERT INTO finance_input_einvoices (
          id, dedup_key, invoice_number, invoice_series, invoice_date, seller_name, seller_tax_code,
          subtotal_amount, vat_rate, vat_amount, total_amount, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
      `).run(
        invId,
        dedupKey,
        normalizeText(values.invoiceNumber),
        normalizeText(values.invoiceSeries),
        normalizeText(values.issuedDate) || todayIsoVn(),
        normalizeText(values.sellerName),
        normalizeText(values.sellerTaxCode),
        sub,
        vatRate,
        vatAmt,
        total,
        normalizeText(values.note),
        now,
        now,
      );
      if (values.assetKey) {
        const aRow = await dbConn.prepare("SELECT scope, payload_json FROM collection_records WHERE record_key = ? AND scope IN ('finance_fixed_assets', 'assets', 'asset_items') LIMIT 1").get(values.assetKey);
        if (aRow) {
          const p = safeJsonParse(aRow.payload_json, {});
          p.invoiceCode = normalizeText(values.invoiceNumber);
          p.inputInvoiceId = invId;
          await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
            .run(JSON.stringify(p), now, aRow.scope, values.assetKey);
        }
      }
    }
    affectedModules = ['alerts', 'tax', 'purchasing', 'assets', 'ledger', 'overviews'];
    resultMessage = `Đã lưu và hạch toán hóa đơn đầu vào ${values.invoiceNumber || ''}.`;
  } else if (dialogKind === 'create_gl_adjustment') {
    const debit = normalizeText(values.debitAccount);
    const credit = normalizeText(values.creditAccount);
    const amount = Math.max(1, toVndInt(values.amount));
    if (!debit || !credit || debit === credit) throw createLinkError(422, 'Tài khoản Nợ và Có phải khác nhau.');
    await insertCollectionRec(dbConn, {
      scope: 'finance_general_ledger',
      ownerId: actorId,
      now,
      payload: {
        voucherCode: normalizeText(values.voucherCode),
        entryDate: normalizeText(values.entryDate) || todayIsoVn(),
        debitAccount: debit,
        creditAccount: credit,
        amount,
        description: normalizeText(values.description),
        status: 'Đã ghi sổ',
      },
    });
    affectedModules = ['alerts', 'ledger', 'cash', 'overviews'];
    resultMessage = `Đã ghi sổ bút toán điều chỉnh Nợ ${debit} / Có ${credit} (${amount.toLocaleString('vi-VN')} đ).`;
  } else if (dialogKind === 'update_employee_dept') {
    const userId = normalizeText(values.userId);
    const dept = normalizeText(values.department);
    if (!userId || !dept) throw createLinkError(422, 'Cần chọn nhân sự và phòng ban.');
    const existing = await dbConn.prepare('SELECT user_id FROM employee_profiles WHERE user_id = ? LIMIT 1').get(userId);
    if (existing) {
      await dbConn.prepare("UPDATE employee_profiles SET department = ?, position = COALESCE(NULLIF(?, ''), position), updated_at = ? WHERE user_id = ?")
        .run(dept, normalizeText(values.position), now, userId);
    } else {
      await dbConn.prepare('INSERT INTO employee_profiles (user_id, department, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(userId, dept, normalizeText(values.position) || 'Nhân viên', now, now);
    }
    affectedModules = ['alerts', 'hr', 'payroll', 'overviews'];
    resultMessage = `Đã gắn phòng ban "${dept}" cho nhân sự.`;
  } else if (dialogKind === 'create_or_update_contract') {
    if (values.mode === 'update' && values.contractId) {
      await dbConn.prepare('UPDATE contracts SET name = ?, department = ?, start_date = ?, end_date = ?, salary = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(
          normalizeText(values.name),
          normalizeText(values.department),
          normalizeText(values.startDate),
          normalizeText(values.endDate),
          String(toVndInt(values.salary)),
          normalizeText(values.status) || 'Còn hiệu lực',
          now,
          values.contractId,
        );
      resultMessage = `Đã cập nhật hợp đồng ${values.code || ''}.`;
    } else {
      const cId = randomUUID();
      await dbConn.prepare(`
        INSERT INTO contracts (
          id, code, name, contract_category, party_b_type, party_b_name, employee_code, employee_name,
          employee_user_id, contract_type, position, department, start_date, end_date, salary, status, created_at, updated_at
        ) VALUES (?, ?, ?, 'labor', 'employee', ?, ?, ?, ?, 'Hợp đồng lao động', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cId,
        normalizeText(values.code),
        normalizeText(values.name),
        normalizeText(values.employeeName),
        normalizeText(values.employeeCode),
        normalizeText(values.employeeName),
        normalizeText(values.userId) || actorId,
        normalizeText(values.position) || 'Nhân viên',
        normalizeText(values.department),
        normalizeText(values.startDate) || todayIsoVn(),
        normalizeText(values.endDate),
        String(toVndInt(values.salary)),
        normalizeText(values.status) || 'Còn hiệu lực',
        now,
        now,
      );
      resultMessage = `Đã tạo hợp đồng ${values.code || ''} cho ${values.employeeName || ''}.`;
    }
    affectedModules = ['alerts', 'hr', 'contracts', 'overviews'];
  } else if (dialogKind === 'enroll_insurance') {
    await insertCollectionRec(dbConn, {
      scope: 'hr_insurance',
      ownerId: actorId,
      now,
      payload: {
        employeeId: normalizeText(values.employeeId),
        employeeCode: normalizeText(values.employeeCode),
        employeeName: normalizeText(values.employeeName),
        startMonth: normalizeText(values.startMonth) || todayIsoVn().slice(0, 7),
        salaryBase: toVndInt(values.salaryBase),
        status: normalizeText(values.status) || 'Đang tham gia',
      },
    });
    affectedModules = ['alerts', 'insurance', 'hr', 'payroll', 'overviews'];
    resultMessage = `Đã đăng ký tham gia BHXH cho ${values.employeeName || 'nhân sự'}.`;
  } else if (dialogKind === 'update_crm_partner') {
    const pid = normalizeText(values.partnerId);
    const taxCode = normalizeText(values.taxCode);
    if (!pid || !taxCode) throw createLinkError(422, 'Cần chọn đối tác và nhập Mã số thuế.');
    await dbConn.prepare('UPDATE crm_contacts SET name = ?, tax_code = ?, phone = ?, email = ?, address = ?, updated_at = ? WHERE id = ?')
      .run(normalizeText(values.name), taxCode, normalizeText(values.phone), normalizeText(values.email), normalizeText(values.address), now, pid);
    affectedModules = ['alerts', 'crm', 'einvoices', 'overviews'];
    resultMessage = `Đã cập nhật mã số thuế ${taxCode} cho đối tác ${values.name || ''}.`;
  } else if (dialogKind === 'update_task_or_milestone') {
    if (values.kind === 'milestone' && values.id) {
      const row = await dbConn.prepare("SELECT scope, payload_json FROM collection_records WHERE record_key = ? AND scope IN ('plan_milestones', 'plan_items') LIMIT 1").get(values.id);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.title = normalizeText(values.title) || p.title;
        p.dueDate = normalizeText(values.dueDate);
        p.targetDate = normalizeText(values.dueDate);
        p.status = normalizeText(values.status);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, row.scope, values.id);
      }
    } else if (values.id) {
      await dbConn.prepare('UPDATE tasks SET title = ?, due_date = ?, status = ?, updated_at = ? WHERE id = ?')
        .run(normalizeText(values.title), normalizeText(values.dueDate), normalizeText(values.status), now, values.id);
    }
    affectedModules = ['alerts', 'tasks', 'plans', 'overviews'];
    resultMessage = 'Đã cập nhật tiến độ và thời hạn thành công.';
  } else if (dialogKind === 'approve_pending_item') {
    const decision = normalizeText(values.decision) || 'Đã duyệt';
    if (values.kind === 'proposal' && values.id) {
      await dbConn.prepare('UPDATE employee_proposals SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ?, updated_at = ? WHERE id = ?')
        .run(decision, actorId, normalizeText(values.note), now, now, values.id);
    } else if (values.scope && values.id) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(values.scope, values.id);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = decision;
        p.reviewNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, values.scope, values.id);
      }
    }
    affectedModules = ['alerts', 'proposals', 'attendance', 'workflows', 'overviews'];
    resultMessage = `Đã cập nhật quyết định "${decision}".`;
  } else if (dialogKind === 'create_asset_depreciation' || dialogKind === 'create_asset_repair') {
    const scope = dialogKind === 'create_asset_depreciation' ? 'asset_depreciations' : 'asset_maintenances';
    await insertCollectionRec(dbConn, {
      scope,
      ownerId: actorId,
      now,
      payload: {
        assetKey: normalizeText(values.assetKey),
        assetCode: normalizeText(values.assetCode),
        assetName: normalizeText(values.assetName),
        period: normalizeText(values.period) || todayIsoVn().slice(0, 7),
        date: normalizeText(values.date) || todayIsoVn(),
        amount: toVndInt(values.amount),
        note: normalizeText(values.note),
        status: 'Hoàn thành',
      },
    });
    affectedModules = ['alerts', 'assets', 'ledger', 'overviews'];
    resultMessage = dialogKind === 'create_asset_depreciation' ? 'Đã ghi nhận trích khấu hao tài sản.' : 'Đã lập phiếu sửa chữa tài sản.';
  } else if (dialogKind === 'update_finance_collection') {
    const scope = normalizeText(values.scope);
    const key = normalizeText(values.recordKey);
    if (scope && key) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(scope, key);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        const amt = toVndInt(values.amount);
        if (scope === 'finance_budgets') {
          p.plannedAmount = amt;
          p.amount = amt;
        } else if (scope === 'finance_advances') {
          p.settledAmount = toVndInt(p.settledAmount) + amt;
          p.remainingAmount = Math.max(0, toVndInt(p.amount) - p.settledAmount);
          if (p.remainingAmount === 0) p.status = 'Đã hoàn ứng';
        } else if (scope === 'finance_prepaid') {
          p.allocatedAmount = toVndInt(p.allocatedAmount) + amt;
          p.remainingAmount = Math.max(0, toVndInt(p.amount || p.totalAmount) - p.allocatedAmount);
          p.lastAllocatedPeriod = todayIsoVn().slice(0, 7);
          if (p.remainingAmount === 0) p.status = 'Đã phân bổ hết';
        } else if (scope === 'finance_loans') {
          p.paidPrincipal = toVndInt(p.paidPrincipal) + amt;
          p.remainingAmount = Math.max(0, toVndInt(p.principal || p.amount) - p.paidPrincipal);
          if (p.remainingAmount === 0) p.status = 'Đã tất toán';
        }
        p.lastActionNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, scope, key);
      }
    }
    affectedModules = ['alerts', 'loans', 'advances', 'prepaid', 'budget', 'overviews'];
    resultMessage = 'Đã cập nhật xử lý nghiệp vụ thành công.';
  } else if (dialogKind === 'update_bank_account') {
    const bid = normalizeText(values.bankAccountId);
    if (!bid) throw createLinkError(422, 'Thiếu tài khoản ngân hàng.');
    await dbConn.prepare('UPDATE finance_bank_accounts SET bank_name = ?, account_holder = ?, ledger_account_code = ?, updated_at = ? WHERE id = ?')
      .run(normalizeText(values.bankName), normalizeText(values.accountHolder), normalizeText(values.ledgerAccountCode) || '1121', now, bid);
    affectedModules = ['alerts', 'bank', 'overviews'];
    resultMessage = 'Đã cập nhật đầy đủ thông tin tài khoản ngân hàng.';
  } else if (dialogKind === 'resolve_ticket') {
    if (values.scope && values.recordKey) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(values.scope, values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = normalizeText(values.status) || 'Đã xử lý';
        p.assignee = p.assignee || actor?.name || 'Quản trị viên';
        p.resolutionNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, values.scope, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'tickets', 'overviews'];
    resultMessage = 'Đã cập nhật ticket hỗ trợ.';
  } else if (dialogKind === 'create_backup_record') {
    await insertCollectionRec(dbConn, {
      scope: 'admin_backups',
      ownerId: actorId,
      now,
      payload: {
        name: normalizeText(values.name) || `Sao lưu ${todayIsoVn()}`,
        note: normalizeText(values.note),
        createdAt: now,
        status: 'Thành công',
        createdBy: actor?.name || actorId,
      },
    });
    affectedModules = ['alerts', 'system', 'overviews'];
    resultMessage = 'Đã ghi nhận bản sao lưu dữ liệu hệ thống.';
  } else if (dialogKind === 'update_company_profile') {
    const kv = await dbConn.prepare("SELECT value_json FROM kv_store WHERE key = 'company_profile' LIMIT 1").get().catch(() => null);
    const cur = kv ? safeJsonParse(kv.value_json, {}) : {};
    const next = {
      ...cur,
      companyName: normalizeText(values.companyName),
      name: normalizeText(values.companyName),
      taxCode: normalizeText(values.taxCode),
      address: normalizeText(values.address),
      representative: normalizeText(values.representative),
      updatedAt: now,
    };
    await dbConn.prepare('INSERT INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at')
      .run('company_profile', JSON.stringify(next), now);
    affectedModules = ['alerts', 'system', 'overviews'];
    resultMessage = 'Đã cập nhật thông tin pháp nhân doanh nghiệp.';
  } else if (dialogKind === 'approve_payroll_sheet') {
    if (values.scope && values.recordKey) {
      const row = await dbConn.prepare('SELECT payload_json FROM collection_records WHERE scope = ? AND record_key = ? LIMIT 1').get(values.scope, values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = normalizeText(values.status) || 'Đã chốt';
        p.approvedNote = normalizeText(values.note);
        await dbConn.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = ? AND record_key = ?')
          .run(JSON.stringify(p), now, values.scope, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'payroll', 'overviews'];
    resultMessage = 'Đã chốt bảng lương thành công.';
  } else if (dialogKind === 'create_inventory_receipt') {
    const qty = Math.max(1, Number(values.addQuantity || 1));
    if (values.recordKey) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_inventory' AND record_key = ? LIMIT 1").get(values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.quantity = Number(p.quantity ?? p.stock ?? p.onHand ?? 0) + qty;
        p.stock = p.quantity;
        p.onHand = p.quantity;
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_inventory' AND record_key = ?")
          .run(JSON.stringify(p), now, values.recordKey);
      }
    }
    await insertCollectionRec(dbConn, {
      scope: 'finance_inventory_transactions',
      ownerId: actorId,
      now,
      payload: {
        type: 'Nhập kho',
        itemKey: normalizeText(values.recordKey),
        itemName: normalizeText(values.itemName),
        quantity: qty,
        unitPrice: toVndInt(values.unitPrice),
        date: normalizeText(values.date) || todayIsoVn(),
        note: normalizeText(values.note),
        status: 'Hoàn thành',
      },
    });
    affectedModules = ['alerts', 'inventory', 'overviews'];
    resultMessage = `Đã nhập bổ sung ${qty} cho mặt hàng ${values.itemName || ''}.`;
  } else if (dialogKind === 'create_org_unit') {
    const unitName = normalizeText(values.name);
    if (!unitName) throw createLinkError(422, 'Tên đơn vị là bắt buộc.');
    await insertCollectionRec(dbConn, {
      scope: 'business_org_units',
      ownerId: actorId,
      now,
      payload: {
        code: normalizeText(values.code).toUpperCase() || `PB-${shortToken()}`,
        name: unitName,
        type: normalizeText(values.type) || 'Phòng ban',
        note: normalizeText(values.note),
        status: 'Đang hoạt động',
      },
    });
    affectedModules = ['alerts', 'hr', 'shops', 'overviews'];
    resultMessage = `Đã tạo đơn vị "${unitName}".`;
  } else if (dialogKind === 'record_tax_payment') {
    if (values.recordKey) {
      const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_tax' AND record_key = ? LIMIT 1").get(values.recordKey);
      if (row) {
        const p = safeJsonParse(row.payload_json, {});
        p.status = 'Đã nộp';
        p.paidDate = normalizeText(values.paidDate) || todayIsoVn();
        p.referenceCode = normalizeText(values.referenceCode);
        await dbConn.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE scope = 'finance_tax' AND record_key = ?")
          .run(JSON.stringify(p), now, values.recordKey);
      }
    }
    affectedModules = ['alerts', 'tax', 'ledger', 'overviews'];
    resultMessage = 'Đã ghi nhận nộp thuế thành công.';
  } else if (dialogKind === 'update_inactive_user') {
    const uid = normalizeText(values.userId);
    if (!uid) throw createLinkError(422, 'Thiếu nhân sự cần cập nhật.');
    if (values.action === 'resigned') {
      const ex = await dbConn.prepare('SELECT user_id FROM employee_profiles WHERE user_id = ? LIMIT 1').get(uid);
      if (ex) {
        await dbConn.prepare("UPDATE employee_profiles SET employment_status = 'Đã nghỉ việc', updated_at = ? WHERE user_id = ?").run(now, uid);
      } else {
        await dbConn.prepare("INSERT INTO employee_profiles (user_id, employment_status, created_at, updated_at) VALUES (?, 'Đã nghỉ việc', ?, ?)").run(uid, now, now);
      }
      resultMessage = 'Đã cập nhật trạng thái nhân sự thành Đã nghỉ việc.';
    } else {
      await dbConn.prepare('UPDATE users SET is_active = 1, updated_at = ? WHERE id = ?').run(now, uid);
      resultMessage = 'Đã kích hoạt tài khoản nhân sự thành công.';
    }
    affectedModules = ['alerts', 'system', 'hr', 'overviews'];
  } else {
    await resolveOrDismissAlert(dbConn, {
      alertId: cleanId,
      mode: 'resolved',
      note: normalizeText(values.note) || 'Đã kiểm tra và xử lý',
      actorId,
    });
  }

  await recordAuditEvent?.(actorId, 'contextual_alert.quick_resolved', 'contextual_alerts', cleanId, {
    dialogKind,
    alertCode: alertRow.alert_code,
  });

  const stats = await evaluateContextualAlerts(dbConn, { trigger: 'quick_resolve' }).catch(() => null);
  await emitDomainEvent(dbConn, {
    eventType: 'alert.quick_resolved',
    entityType: alertRow.entity_type,
    entityId: alertRow.entity_id,
    companyId: alertRow.company_id || '',
    shopId: alertRow.shop_id || '',
    affectedModules,
    payload: { alertId: cleanId, dialogKind },
    actorId,
  }).catch(() => {});

  // Smart multi-step workflow chaining: find next follow-up dialog automatically
  const WORKFLOW_CHAIN = {
    NO_REVENUE_SOURCE_CONFIGURED: ['REVENUE_SOURCE_MISSING_ITEM', 'EINVOICE_MISSING_REVENUE_SOURCE', 'BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE', 'CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'EINVOICE_ISSUED_GENERIC_ITEM_NAME'],
    REVENUE_SOURCE_MISSING_ITEM: ['REVENUE_SOURCE_MISSING_ITEM', 'EINVOICE_MISSING_REVENUE_SOURCE', 'EINVOICE_GENERIC_ITEM_NAME'],
    EINVOICE_MISSING_REVENUE_SOURCE: ['BANK_TX_MISSING_REVENUE_SOURCE', 'CASH_TX_MISSING_REVENUE_SOURCE', 'EINVOICE_WITHOUT_SALES_ORDER'],
    BANK_TX_MISSING_REVENUE_SOURCE: ['CASH_TX_MISSING_REVENUE_SOURCE', 'BANK_IN_WITHOUT_CASH_OR_ORDER'],
    CASH_TX_MISSING_REVENUE_SOURCE: ['CASH_IN_WITHOUT_SALES_ORDER', 'CASH_OUT_WITHOUT_PURCHASE_DOC'],
    ORG_UNITS_MISSING: ['HR_EMPLOYEE_MISSING_DEPARTMENT', 'HR_ACTIVE_NO_CONTRACT', 'BHXH_UNENROLLED_ACTIVE'],
    HR_EMPLOYEE_MISSING_DEPARTMENT: ['HR_EMPLOYEE_MISSING_DEPARTMENT', 'HR_ACTIVE_NO_CONTRACT', 'HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'BHXH_UNENROLLED_ACTIVE'],
    HR_ACTIVE_NO_CONTRACT: ['HR_ACTIVE_NO_CONTRACT', 'HR_CONTRACT_EXPIRED_OR_UNSIGNED', 'BHXH_UNENROLLED_ACTIVE'],
    CASH_IN_WITHOUT_SALES_ORDER: ['CASH_IN_WITHOUT_SALES_ORDER', 'EINVOICE_WITHOUT_SALES_ORDER', 'BANK_IN_WITHOUT_CASH_OR_ORDER'],
    CASH_OUT_WITHOUT_PURCHASE_DOC: ['CASH_OUT_WITHOUT_PURCHASE_DOC', 'TAX_INPUT_EINVOICE_UNPOSTED'],
    COMPANY_PROFILE_INCOMPLETE: ['NO_REVENUE_SOURCE_CONFIGURED', 'SYSTEM_BACKUP_STALE_OR_MISSING'],
  };
  const openRes = await listContextualAlerts(dbConn, { status: 'open', limit: 200 }).catch(() => ({ alerts: [] }));
  const openList = openRes.alerts || [];
  let nextAlert = null;
  // 1. Check if same alertCode still has more items to resolve (only for multi-item alerts, never infinite-loop single-resolve alerts)
  const repeatableSameCodes = new Set([
    'REVENUE_SOURCE_MISSING_ITEM',
    'CASH_IN_WITHOUT_SALES_ORDER',
    'EINVOICE_WITHOUT_SALES_ORDER',
    'BANK_IN_WITHOUT_CASH_OR_ORDER',
    'CASH_OUT_WITHOUT_PURCHASE_DOC',
    'HR_EMPLOYEE_MISSING_DEPARTMENT',
    'HR_ACTIVE_NO_CONTRACT',
    'HR_CONTRACT_EXPIRED_OR_UNSIGNED',
    'CRM_PARTNER_MISSING_TAX_CODE',
    'TASK_OVERDUE_INCOMPLETE',
    'PROPOSAL_PENDING_APPROVAL',
    'ATTENDANCE_PENDING_REQUESTS',
    'USER_ACCOUNT_INACTIVE_PENDING',
  ]);
  const prevCode = normalizeText(alertRow.alert_code);
  if (repeatableSameCodes.has(prevCode)) {
    nextAlert = openList.find((a) => a.alertCode === prevCode) || null;
  }
  // 2. Follow explicit workflow chain
  if (!nextAlert && Array.isArray(WORKFLOW_CHAIN[prevCode])) {
    for (const nextCode of WORKFLOW_CHAIN[prevCode]) {
      const found = openList.find((a) => a.alertCode === nextCode);
      if (found) {
        nextAlert = found;
        break;
      }
    }
  }
  // 3. Otherwise pick next highest-priority open alert in the same module (excluding the one just resolved if not repeatable)
  if (!nextAlert) {
    nextAlert = openList.find((a) => a.moduleKey === alertRow.module_key && a.id !== cleanId) || null;
  }

  return {
    ok: true,
    message: resultMessage,
    evaluation: stats,
    nextAlert,
    remainingOpenCount: openList.length,
  };
}
