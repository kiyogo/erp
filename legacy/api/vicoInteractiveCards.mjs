import db from './db.mjs';
import { getEntityLinks, safeJsonParse, suggestLinks, toVndInt } from './documentLinksEngine.mjs';
import { listContextualAlerts } from './contextualAlertsEngine.mjs';
import { computeShopReport, getUserAllowedShopSet } from './shopSourcesEngine.mjs';

export const ALLOWED_UI_CARD_TYPES = new Set([
  'kpi_summary',
  'filterable_table',
  'link_inspector_card',
  'reconciliation_diff',
  'shop_comparison',
  'timeline_history',
  'quick_action_form',
]);

function normalizeText(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function sanitizeUiCards(cards = []) {
  if (!Array.isArray(cards)) return [];
  return cards.filter((c) => c && typeof c === 'object' && ALLOWED_UI_CARD_TYPES.has(c.cardType)).slice(0, 8);
}

async function resolveActorModuleRights(dbConn, actor) {
  if (!actor) return { isAdmin: false, finance: false, hr: false, insurance: false };
  if (actor.role === 'ADMIN') return { isAdmin: true, finance: true, hr: true, insurance: true };
  let perms = {};
  if (actor.role_code) {
    const row = await dbConn.prepare("SELECT payload_json FROM collection_records WHERE scope = 'admin_roles' AND record_key = ? LIMIT 1")
      .get(String(actor.role_code).toUpperCase()).catch(() => null);
    perms = row ? safeJsonParse(row.payload_json, {}).permissions || {} : {};
  }
  return {
    isAdmin: false,
    finance: Boolean(perms.finance?.read),
    hr: Boolean(perms.hr?.read),
    insurance: Boolean(perms.insurance?.read || perms.hr?.read),
  };
}

export async function buildVicoInteractiveTurn(dbConn = db, {
  userText = '',
  actor = null,
  prevSessionState = null,
  preRunReviewData = null,
} = {}) {
  const norm = normalizeText(userText);
  const rights = await resolveActorModuleRights(dbConn, actor);
  const allowedShopIds = await getUserAllowedShopSet(dbConn, actor);
  const cards = [];
  const summaryLines = [];
  const sessionStatePatch = {};

  // 1. Invoice / #75 / 4.000d / reference lookup -> link_inspector_card + reconciliation_diff
  const isInvoiceLookup = /(4[\.,]?000\s*(d|dong|vnd)?|hoa don\s*(so\s*)?#?\d+|xd394h5fb|sao bao thieu phieu|thieu phieu)/.test(norm);
  if (isInvoiceLookup && rights.finance) {
    const numMatch = /(?:hoa don\s*(?:so\s*)?#?|so\s*#)(\d{1,10})\b/.exec(norm);
    const refMatch = /(kiyo-[a-z0-9-]+|xd394h5fb[-a-z0-9]*)/i.exec(String(userText || ''));
    const has4k = /4[\.,]?000/.test(norm);

    const rows = await dbConn.prepare('SELECT * FROM tax_hub_einvoices ORDER BY issued_date DESC, created_at DESC LIMIT 200').all();
    const matched = rows.find((r) => {
      if (allowedShopIds instanceof Set && r.shop_id && !allowedShopIds.has(r.shop_id)) return false;
      if (refMatch && String(r.reference_code || '').toLowerCase().includes(refMatch[1].toLowerCase())) return true;
      if (numMatch && String(r.invoice_number || '') === numMatch[1]) return true;
      if (has4k && toVndInt(r.total_amount) === 4000) return true;
      return false;
    });

    if (matched) {
      const [linksInfo, sugInfo] = await Promise.all([
        getEntityLinks(dbConn, { entityType: 'tax_hub_einvoice', entityId: matched.id }),
        suggestLinks(dbConn, { sourceType: 'tax_hub_einvoice', sourceId: matched.id }),
      ]);
      const invLabel = `${matched.invoice_series || ''}${matched.invoice_number || matched.reference_code}`;
      const isPosted = linksInfo.summary.isPostedToGl;
      cards.push({
        id: `card-link-${matched.id}`,
        cardType: 'link_inspector_card',
        title: `Đối chiếu liên kết Hóa đơn ${invLabel} (${toVndInt(matched.total_amount).toLocaleString('vi-VN')} đ)`,
        entityType: 'tax_hub_einvoice',
        entityId: matched.id,
        code: invLabel,
        referenceCode: matched.reference_code || '',
        totalAmount: toVndInt(matched.total_amount),
        status: matched.status,
        postingStatus: isPosted ? 'posted' : 'pending',
        postingLabel: isPosted ? `Đã ghi sổ cái (${linksInfo.glEntries.length} bút toán)` : 'Chưa ghi sổ cái',
        paymentDetermination: linksInfo.summary.paymentDetermination,
        paymentDeterminationLabel: linksInfo.summary.paymentDeterminationLabel,
        glEntries: linksInfo.glEntries,
        replacementChain: linksInfo.replacementChain,
        links: linksInfo.links,
        suggestions: sugInfo.candidates,
        route: `/admin/finance/e-invoice/list?search=${encodeURIComponent(matched.reference_code || matched.invoice_number || matched.id)}`,
      });
      summaryLines.push(
        `Hóa đơn ${invLabel} (${matched.reference_code || ''}) trị giá ${toVndInt(matched.total_amount).toLocaleString('vi-VN')} đ: Sổ cái ${isPosted ? 'ĐÃ GHI SỔ' : 'chưa ghi sổ'} (${linksInfo.glEntries.map((g) => g.documentCode || g.recordKey).join(', ') || 'không có'}); Trạng thái thanh toán: ${linksInfo.summary.paymentDeterminationLabel}.`,
      );
      if (linksInfo.replacementChain.length > 0) {
        summaryLines.push(
          `Chuỗi thay thế: ${linksInfo.replacementChain.map((c) => `${c.invoiceSeries || ''}${c.invoiceNumber || c.referenceCode} (${c.status})`).join(' -> ')}.`,
        );
      }
      sessionStatePatch.lastEntityType = 'tax_hub_einvoice';
      sessionStatePatch.lastEntityId = matched.id;
      sessionStatePatch.lastEntityCode = invLabel;
      sessionStatePatch.lastFindingActionUrl = `/admin/finance/e-invoice/list?search=${encodeURIComponent(matched.reference_code || matched.invoice_number || matched.id)}`;
    }
  }

  // 2. Shop Comparison / Per-shop P&L
  const shopRequest = /(so sanh shop|doanh thu.*shop|nguon thu|bao cao shop)/.test(norm);
  let shopRows = [];
  if (rights.finance && (shopRequest || norm.includes('so sanh'))) {
    const available = await computeShopReport(dbConn, { allowedShopIds });
    const words = value => normalizeText(value).replace(/[^a-z0-9]+/g, ' ').trim();
    const query = ' ' + words(norm) + ' ';
    const named = available.filter(shop => [shop.code, shop.name].some(value => {
      const term = words(value);
      return term && query.includes(' ' + term + ' ');
    }));
    shopRows = named.length ? named : shopRequest ? available : [];
  }
  if (shopRows.length || (rights.finance && shopRequest)) {
    cards.push({
      id: 'card-shop-cmp',
      cardType: 'shop_comparison',
      title: 'So sánh Doanh thu và Thu chi theo Cửa hàng / Nguồn thu',
      shops: shopRows,
      route: '/admin/finance/cash/settings?tab=shops',
    });
    const kpiItems = shopRows.slice(0, 4).map((s) => ({
      label: s.name || s.code,
      value: `${toVndInt(s.cashInVnd).toLocaleString('vi-VN')} đ`,
      subLabel: `Chi: ${toVndInt(s.cashOutVnd).toLocaleString('vi-VN')} đ | Thuần: ${toVndInt(s.netCashVnd).toLocaleString('vi-VN')} đ`,
      color: s.shopId === '__unassigned__' ? '#D97706' : '#009688',
    }));
    if (kpiItems.length > 0) {
      cards.unshift({
        id: 'card-shop-kpi',
        cardType: 'kpi_summary',
        title: 'Tổng quan dòng tiền từng cửa hàng',
        items: kpiItems,
      });
    }
    summaryLines.push(
      `Đã tổng hợp số liệu theo nguồn thu (${shopRows.length} mục): ${shopRows.map((s) => `${s.code}: thu ${toVndInt(s.cashInVnd).toLocaleString('vi-VN')} đ, chi ${toVndInt(s.cashOutVnd).toLocaleString('vi-VN')} đ, HĐĐT ${toVndInt(s.einvoiceRevenueVnd).toLocaleString('vi-VN')} đ`).join('; ')}.`,
    );
  }

  // 3. Hardware / Purchase RAM ("Mua RAM rồi còn thiếu gì") -> table + quick_action_form
  if (/(mua ram|mua linh kien|ram.*thieu|linh kien.*thieu|mua thiet bi.*thieu)/.test(norm) && rights.finance) {
    const cashRows = await dbConn.prepare("SELECT * FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy' ORDER BY transaction_date DESC LIMIT 150").all();
    const hardwareRows = cashRows.filter((c) => {
      if (allowedShopIds instanceof Set && c.shop_id && !allowedShopIds.has(c.shop_id)) return false;
      const hay = normalizeText(`${c.category || ''} ${c.note || ''} ${c.counterparty || ''}`);
      return /(ram|ssd|nvme|cpu|linh kien|thiet bi|may chu|server|man hinh|card)/.test(hay);
    });
    const alertsRes = await listContextualAlerts(dbConn, { moduleKey: 'cash', status: 'open', allowedShopIds });
    const hwAlerts = alertsRes.alerts.filter((a) => a.alertCode === 'PURCHASE_PURPOSE_MISSING');

    if (hardwareRows.length > 0 || hwAlerts.length > 0) {
      const tableRows = hardwareRows.map((r) => ({
        key: r.id,
        id: r.id,
        code: r.code,
        date: r.transaction_date,
        counterparty: r.counterparty,
        amount: toVndInt(r.amount),
        note: r.note || r.category,
        department: r.department || 'Chưa gắn',
        shopId: r.shop_id || 'Chưa gắn shop',
      }));
      cards.push({
        id: 'card-hw-table',
        cardType: 'filterable_table',
        title: `Các khoản chi thiết bị / linh kiện (${tableRows.length})`,
        columns: [
          { key: 'code', title: 'Mã phiếu' },
          { key: 'date', title: 'Ngày' },
          { key: 'counterparty', title: 'Nhà cung cấp' },
          { key: 'amount', title: 'Số tiền', format: 'vnd' },
          { key: 'note', title: 'Nội dung' },
          { key: 'department', title: 'Bộ phận' },
        ],
        rows: tableRows,
        route: '/admin/finance/cash/transactions',
      });
      if (tableRows[0]) {
        cards.push({
          id: `card-hw-form-${tableRows[0].id}`,
          cardType: 'quick_action_form',
          formType: 'cash_purpose',
          title: `Gắn mục đích sử dụng và phân loại cho ${tableRows[0].code}`,
          entityType: 'cash_transaction',
          entityId: tableRows[0].id,
          defaultValues: {
            code: tableRows[0].code,
            amount: tableRows[0].amount,
            purpose: 'fixed_asset',
          },
          options: [
            { value: 'fixed_asset', label: 'Ghi nhận Tài sản cố định / Công cụ dụng cụ' },
            { value: 'inventory', label: 'Nhập kho hàng hóa để bán / lắp ráp' },
            { value: 'expense', label: 'Phân bổ thẳng chi phí bộ phận / cửa hàng' },
          ],
          confirmLabel: 'Xác nhận phân loại',
          route: '/admin/assets',
        });
        sessionStatePatch.lastEntityType = 'cash_transaction';
        sessionStatePatch.lastEntityId = tableRows[0].id;
        sessionStatePatch.lastEntityCode = tableRows[0].code;
        sessionStatePatch.lastFindingActionUrl = '/admin/finance/cash/transactions';
      }
      summaryLines.push(
        `Tìm thấy ${tableRows.length} phiếu chi thiết bị/linh kiện (ví dụ ${tableRows.slice(0, 3).map((x) => `${x.code}: ${x.amount.toLocaleString('vi-VN')} đ - ${x.note}`).join('; ')}) và ${hwAlerts.length} cảnh báo chưa gắn mục đích Tài sản / Nhập kho / Bộ phận.`,
      );
    }
  }

  // 4. Unenrolled BHXH ("Ai chưa đóng BHXH") -> filterable_table + link to /admin/hr/insurance
  if (/(ai chua dong bhxh|chua dong bhxh|chua tham gia bhxh|thieu bhxh|ai chua co bhxh)/.test(norm) && (rights.hr || rights.insurance)) {
    const [users, empProfiles, insuranceRows] = await Promise.all([
      dbConn.prepare('SELECT id, employee_code, name, email, is_active FROM users ORDER BY name ASC').all(),
      dbConn.prepare('SELECT user_id, department, position, employment_status, join_date FROM employee_profiles').all(),
      dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('hr_insurance', 'insurance_participants', 'insurance_records')").all().catch(() => []),
    ]);
    const profMap = new Map(empProfiles.map((e) => [e.user_id, e]));
    const insuredIds = new Set();
    for (const r of insuranceRows) {
      const p = safeJsonParse(r.payload_json, {});
      const st = String(p.status || '').toLowerCase();
      if (st.includes('giảm') || st.includes('dừng') || st.includes('nghỉ')) continue;
      if (p.userId) insuredIds.add(p.userId);
      if (p.employeeId) insuredIds.add(p.employeeId);
    }
    const missingBhxh = [];
    for (const u of users) {
      if (!u.is_active) continue;
      const ep = profMap.get(u.id);
      if (!ep) continue;
      const stLower = String(ep.employment_status || '').toLowerCase();
      if (!insuredIds.has(u.id) && (stLower.includes('chính thức') || stLower.includes('thử việc') || stLower === '')) {
        missingBhxh.push({
          key: u.id,
          id: u.id,
          employeeCode: u.employee_code || '-',
          name: u.name,
          department: ep.department || 'Chưa phân bộ phận',
          employmentStatus: ep.employment_status || 'Đang làm việc',
          joinDate: ep.join_date || '-',
        });
      }
    }
    cards.push({
      id: 'card-bhxh-missing',
      cardType: 'filterable_table',
      title: `Nhân sự đang làm việc chưa có hồ sơ BHXH (${missingBhxh.length})`,
      columns: [
        { key: 'employeeCode', title: 'Mã NV' },
        { key: 'name', title: 'Họ và tên' },
        { key: 'department', title: 'Bộ phận' },
        { key: 'employmentStatus', title: 'Trạng thái' },
        { key: 'joinDate', title: 'Ngày vào làm' },
      ],
      rows: missingBhxh,
      route: '/admin/insurance/overview',
    });
    summaryLines.push(
      missingBhxh.length > 0
        ? `Có ${missingBhxh.length} nhân sự đang hoạt động chưa thấy hồ sơ đóng BHXH: ${missingBhxh.slice(0, 5).map((e) => `${e.name} (${e.employeeCode})`).join(', ')}.`
        : 'Toàn bộ nhân sự chính thức đang hoạt động đều đã có hồ sơ tham gia BHXH.',
    );
  }

  // 5. Follow-up "mở phiếu đó" using session entity memory even across reorder
  if (/(mo phieu do|mo hoa don do|mo chung tu do|mo cai do)/.test(norm) && !cards.length) {
    const targetUrl = prevSessionState?.lastFindingActionUrl || (prevSessionState?.lastEntityType === 'tax_hub_einvoice' ? '/admin/finance/e-invoice/list' : '');
    const targetId = prevSessionState?.lastEntityId || '';
    const targetType = prevSessionState?.lastEntityType || '';
    if (targetId && targetType === 'tax_hub_einvoice') {
      const linksInfo = await getEntityLinks(dbConn, { entityType: 'tax_hub_einvoice', entityId: targetId });
      if (linksInfo.exists) {
        cards.push({
          id: `card-followup-${targetId}`,
          cardType: 'link_inspector_card',
          title: `Chi tiết chứng từ ${prevSessionState?.lastEntityCode || targetId}`,
          entityType: targetType,
          entityId: targetId,
          code: prevSessionState?.lastEntityCode || targetId,
          totalAmount: linksInfo.summary.totalAmountVnd,
          postingStatus: linksInfo.summary.isPostedToGl ? 'posted' : 'pending',
          postingLabel: linksInfo.summary.isPostedToGl ? `Đã ghi sổ cái (${linksInfo.glEntries.length})` : 'Chưa ghi sổ',
          paymentDetermination: linksInfo.summary.paymentDetermination,
          paymentDeterminationLabel: linksInfo.summary.paymentDeterminationLabel,
          glEntries: linksInfo.glEntries,
          replacementChain: linksInfo.replacementChain,
          links: linksInfo.links,
          suggestions: [],
          route: targetUrl,
        });
        summaryLines.push(`Đã mở thông tin chứng từ ${prevSessionState?.lastEntityCode || targetId} (${linksInfo.summary.paymentDeterminationLabel}).`);
      }
    } else if (targetUrl) {
      summaryLines.push(`Mở chứng từ đang theo dõi tại đường dẫn: ${targetUrl}.`);
    }
  }

  // 6. When workspace review ran -> also emit KPI summary card cleanly
  if (preRunReviewData && cards.length === 0) {
    const s = preRunReviewData.summary || {};
    cards.push({
      id: `card-review-${preRunReviewData.reviewId || 'latest'}`,
      cardType: 'kpi_summary',
      title: `Tổng hợp rà soát (${preRunReviewData.periodApplied?.label || 'Hiện tại'})`,
      items: [
        { label: 'Khẩn cấp', value: `${s.urgentCount || 0} mục`, color: '#DC2626' },
        { label: 'Còn thiếu', value: `${s.missingCount || 0} mục`, color: '#D97706' },
        { label: 'Cần xác minh', value: `${s.suspectCount || 0} mục`, color: '#2563EB' },
        { label: 'Đã rà soát', value: `${(preRunReviewData.groups || []).length} nhóm`, color: '#009688' },
      ],
    });
  }

  const sanitized = sanitizeUiCards(cards);
  return {
    cards: sanitized,
    summaryText: summaryLines.join('\n'),
    sessionStatePatch,
    contextDigestForLlm: sanitized.length > 0
      ? `DU LIEU THUC TE DA NAP SAN DE TRA LOI VA HIEN THE REACT:\n${summaryLines.join('\n')}`
      : '',
  };
}
