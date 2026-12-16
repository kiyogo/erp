import { randomUUID } from 'node:crypto';
import { computeShopReport } from './shopSourcesEngine.mjs';
import { listContextualAlerts } from './contextualAlertsEngine.mjs';

export const OVERVIEW_DOMAINS = [
  'executive',
  'finance',
  'einvoices',
  'commerce',
  'inventory_assets',
  'hr_payroll',
  'recruitment',
  'crm_projects',
  'portal_admin',
];

function nowIso() {
  return new Date().toISOString();
}

function currentMonthIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(new Date());
}

function prevMonthIso(ym) {
  const [y, m] = String(ym || currentMonthIso()).split('-').map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

function formatVnd(amount) {
  return `${Math.round(Number(amount || 0)).toLocaleString('vi-VN')} ₫`;
}

function buildMetric({
  key,
  label,
  value,
  formattedValue = null,
  unit = '',
  formula = '',
  priorValue = null,
  drilldownRoute = '',
  priority = 'normal',
  dataCompleteness = 'complete',
  updatedAt = nowIso(),
}) {
  const numVal = value === null || value === undefined || Number.isNaN(Number(value)) ? null : Number(value);
  const numPrior = priorValue === null || priorValue === undefined || Number.isNaN(Number(priorValue)) ? null : Number(priorValue);
  let delta = null;
  let deltaPercent = null;
  let deltaLabel = 'chưa tính được';
  let trend = 'unavailable';

  if (numVal !== null && numPrior !== null) {
    delta = numVal - numPrior;
    if (numPrior !== 0) {
      deltaPercent = Math.round(((numVal - numPrior) / Math.abs(numPrior)) * 1000) / 10;
      const sign = deltaPercent > 0 ? '+' : '';
      deltaLabel = `${sign}${deltaPercent}% so với kỳ trước`;
      trend = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
    } else {
      deltaPercent = null;
      deltaLabel = 'chưa tính được';
      trend = 'unavailable';
    }
  }

  return {
    key,
    label,
    value: numVal,
    formattedValue: formattedValue ?? (numVal === null ? 'chưa tính được' : (unit === 'VND' ? formatVnd(numVal) : `${numVal.toLocaleString('vi-VN')}${unit ? ` ${unit}` : ''}`)),
    unit,
    formula,
    updatedAt,
    priorValue: numPrior,
    delta,
    deltaPercent,
    deltaLabel,
    trend,
    dataCompleteness,
    drilldownRoute,
    priority,
  };
}

function inPeriod(dateStr, period) {
  return String(dateStr || '').slice(0, 7) === period;
}

export async function getOverviewPreferences(db, userId) {
  const row = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'overview_preferences' AND record_key = ? LIMIT 1").get(String(userId || ''));
  return row ? safeParseJson(row.payload_json, {}) : {};
}

export async function saveOverviewPreferences(db, userId, domain, prefs = {}) {
  if (!OVERVIEW_DOMAINS.includes(domain)) {
    const err = new Error('Phân hệ tổng quan không hợp lệ.');
    err.status = 422;
    throw err;
  }
  const existing = await getOverviewPreferences(db, userId);
  const next = {
    ...existing,
    [domain]: {
      pinnedKeys: Array.isArray(prefs.pinnedKeys) ? prefs.pinnedKeys.map(String) : [],
      hiddenKeys: Array.isArray(prefs.hiddenKeys) ? prefs.hiddenKeys.map(String) : [],
      orderKeys: Array.isArray(prefs.orderKeys) ? prefs.orderKeys.map(String) : [],
      updatedAt: nowIso(),
    },
  };
  const timestamp = nowIso();
  const row = await db.prepare("SELECT id FROM collection_records WHERE scope = 'overview_preferences' AND record_key = ? LIMIT 1").get(String(userId));
  if (row) {
    await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(next), timestamp, row.id);
  } else {
    await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, 'overview_preferences', ?, ?, ?, ?, ?)`).run(randomUUID(), String(userId), String(userId), JSON.stringify(next), timestamp, timestamp);
  }
  return next[domain];
}

export async function computeOverviewMetrics(db, {
  domain = 'executive',
  period = currentMonthIso(),
  comparePeriod = '',
  companyId = '',
  shopId = '',
  currency = 'VND',
  actor = null,
} = {}) {
  const safeDomain = OVERVIEW_DOMAINS.includes(domain) ? domain : 'executive';
  const curPeriod = /^\d{4}-\d{2}$/.test(String(period || '')) ? String(period) : currentMonthIso();
  const prevPeriod = /^\d{4}-\d{2}$/.test(String(comparePeriod || '')) ? String(comparePeriod) : prevMonthIso(curPeriod);
  const updatedAt = nowIso();
  const isAdmin = actor?.role === 'ADMIN';

  // Common datasets loaded safely with RBAC awareness (only completed vouchers, excluding internal transfers from revenue/cash flow)
  const cashRows = (isAdmin || actor?.delegatedPermissions?.finance?.view)
    ? await db.prepare("SELECT * FROM finance_cash_transactions WHERE status = 'Đã hoàn thành'").all()
    : [];
  const filteredCash = shopId ? cashRows.filter((r) => String(r.shop_id || '') === shopId) : cashRows;
  const nonInternalCash = filteredCash.filter((r) => !/chuyển\s*(tiền|quỹ)?\s*nội\s*bộ/i.test(String(r.category || '')) && !String(r.transaction_type || '').includes('Chuyển'));
  const curIn = nonInternalCash.filter((r) => r.transaction_type === 'Thu' && inPeriod(r.transaction_date, curPeriod)).reduce((s, r) => s + Number(r.amount || 0), 0);
  const prevIn = nonInternalCash.filter((r) => r.transaction_type === 'Thu' && inPeriod(r.transaction_date, prevPeriod)).reduce((s, r) => s + Number(r.amount || 0), 0);
  const curOut = nonInternalCash.filter((r) => r.transaction_type === 'Chi' && inPeriod(r.transaction_date, curPeriod)).reduce((s, r) => s + Number(r.amount || 0), 0);
  const prevOut = nonInternalCash.filter((r) => r.transaction_type === 'Chi' && inPeriod(r.transaction_date, prevPeriod)).reduce((s, r) => s + Number(r.amount || 0), 0);

  const bankRows = (isAdmin || actor?.delegatedPermissions?.finance?.view)
    ? await db.prepare('SELECT id, amount, transfer_type, transaction_date, reconcile_status, shop_id FROM tax_hub_bank_transactions').all()
    : [];
  const postedBankTxIds = new Set();
  for (const c of cashRows) {
    const sd = String(c.source_document || '').trim();
    if (sd.startsWith('bank-tx:')) {
      const bid = sd.slice('bank-tx:'.length).trim();
      if (bid) postedBankTxIds.add(bid);
    }
  }
  const unlinkedBank = bankRows.filter((b) => (
    b.transfer_type === 'in'
    && String(b.reconcile_status || 'unmatched') === 'unmatched'
    && !postedBankTxIds.has(String(b.id || ''))
  )).length;

  const allEinvRows = (isAdmin || actor?.delegatedPermissions?.finance?.view)
    ? await db.prepare("SELECT id, issued_date, status, parent_einvoice_id, total_amount, vat_amount, subtotal_amount, shop_id, cash_transaction_id, bank_tx_id FROM tax_hub_einvoices WHERE status IN ('issued', 'adjusted', 'replaced')").all()
    : [];
  const replacedParentIds = new Set(allEinvRows.map((e) => String(e.parent_einvoice_id || '').trim()).filter(Boolean));
  const einvRows = allEinvRows.filter((e) => (e.status === 'issued' || e.status === 'adjusted') && !replacedParentIds.has(String(e.id || '')));
  const curEinv = einvRows.filter((e) => inPeriod(e.issued_date, curPeriod));
  const prevEinv = einvRows.filter((e) => inPeriod(e.issued_date, prevPeriod));
  const curRev = curEinv.reduce((s, e) => s + Number(e.subtotal_amount || e.total_amount || 0), 0);
  const prevRev = prevEinv.reduce((s, e) => s + Number(e.subtotal_amount || e.total_amount || 0), 0);
  const curVat = curEinv.reduce((s, e) => s + Number(e.vat_amount || 0), 0);
  const prevVat = prevEinv.reduce((s, e) => s + Number(e.vat_amount || 0), 0);
  const unlinkedEinv = einvRows.filter((e) => !e.cash_transaction_id && !e.bank_tx_id).length;

  const docRows = (isAdmin || actor?.delegatedPermissions?.finance?.view)
    ? await db.prepare("SELECT id, document_type, status, amount, paid_amount, due_date, document_date FROM finance_documents WHERE status != 'Đã hủy'").all()
    : [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const overdueDebt = docRows
    .filter((d) => Number(d.amount || 0) > Number(d.paid_amount || 0) && d.due_date && String(d.due_date).slice(0, 10) < today)
    .reduce((s, d) => s + (Number(d.amount || 0) - Number(d.paid_amount || 0)), 0);

  const alertRes = await listContextualAlerts(db, { status: 'open', limit: 200 });
  const openAlerts = Array.isArray(alertRes) ? alertRes : (alertRes?.alerts || alertRes?.items || []);
  const priorityActions = openAlerts.slice(0, 5).map((a) => ({
    id: a.id,
    title: a.title,
    severity: a.severity,
    moduleKey: a.moduleKey,
    entityId: a.entityId,
  }));

  const isUnassignedShopCash = (r) => {
    if (String(r.shop_id || '').trim()) return false;
    const allocs = safeParseJson(r.allocations_json, []);
    return !(Array.isArray(allocs) && allocs.length > 0);
  };

  let metrics = [];

  if (safeDomain === 'executive') {
    const netCash = curIn - curOut;
    const prevNetCash = prevIn - prevOut;
    metrics = [
      buildMetric({ key: 'exec_net_revenue', label: 'Tổng doanh thu trước thuế (HĐ phát hành)', value: curRev, unit: currency, formula: 'Tổng subtotal_amount các hóa đơn đã phát hành hoặc điều chỉnh (loại nháp, hủy, bị thay thế)', priorValue: prevRev, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'high', updatedAt }),
      buildMetric({ key: 'exec_cash_net', label: 'Dòng tiền thu chi ròng đã hoàn thành', value: netCash, unit: currency, formula: 'Tổng phiếu Thu đã hoàn thành - Tổng phiếu Chi đã hoàn thành (đã loại chuyển nội bộ)', priorValue: prevNetCash, drilldownRoute: '/admin/finance/cash/transactions', priority: 'high', updatedAt }),
      buildMetric({ key: 'exec_overdue_debt', label: 'Công nợ quá hạn', value: overdueDebt, unit: currency, formula: 'Tổng (Tổng tiền - Đã thanh toán) của chứng từ có hạn thanh toán < hôm nay', priorValue: null, drilldownRoute: '/admin/finance/sales/orders', priority: 'high', updatedAt }),
      buildMetric({ key: 'exec_open_alerts', label: 'Cảnh báo nghiệp vụ đang mở', value: openAlerts.length, unit: 'cảnh báo', formula: 'Tổng số cảnh báo trạng thái open theo phạm vi quyền', priorValue: null, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'high', updatedAt }),
      buildMetric({ key: 'exec_unreconciled_bank', label: 'Sao kê ngân hàng chưa đối soát', value: unlinkedBank, unit: 'giao dịch', formula: 'Số giao dịch ngân hàng reconcile_status = unmatched', priorValue: null, drilldownRoute: '/admin/finance/cash/bank/accounts', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'finance') {
    metrics = [
      buildMetric({ key: 'fin_cash_in', label: 'Tổng thực thu đã hoàn thành trong kỳ', value: curIn, unit: currency, formula: 'Tổng phiếu Thu đã hoàn thành (loại chuyển nội bộ) trong kỳ', priorValue: prevIn, drilldownRoute: '/admin/finance/cash/transactions', priority: 'high', updatedAt }),
      buildMetric({ key: 'fin_cash_out', label: 'Tổng thực chi đã hoàn thành trong kỳ', value: curOut, unit: currency, formula: 'Tổng phiếu Chi đã hoàn thành (loại chuyển nội bộ) trong kỳ', priorValue: prevOut, drilldownRoute: '/admin/finance/cash/transactions', priority: 'high', updatedAt }),
      buildMetric({ key: 'fin_unreconciled_bank', label: 'Giao dịch ngân hàng chưa đối soát', value: unlinkedBank, unit: 'giao dịch', formula: 'tax_hub_bank_transactions có reconcile_status = unmatched', priorValue: null, drilldownRoute: '/admin/finance/cash/bank/accounts', priority: 'high', updatedAt }),
      buildMetric({ key: 'fin_overdue_ar_ap', label: 'Phải thu phải trả quá hạn', value: overdueDebt, unit: currency, formula: 'Tổng công nợ còn lại đã quá hạn thanh toán', priorValue: null, drilldownRoute: '/admin/finance/overview', priority: 'normal', updatedAt }),
      buildMetric({ key: 'fin_unassigned_shop', label: 'Phiếu chưa phân bổ shop', value: cashRows.filter(isUnassignedShopCash).length, unit: 'phiếu', formula: 'Phiếu thu chi đã hoàn thành chưa gán shop_id và chưa tách allocations_json', priorValue: null, drilldownRoute: '/admin/finance/cash/transactions', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'einvoices') {
    metrics = [
      buildMetric({ key: 'einv_total_count', label: 'Số hóa đơn phát hành trong kỳ', value: curEinv.length, unit: 'hóa đơn', formula: 'Tổng hóa đơn trạng thái issued/adjusted có ngày lập thuộc kỳ báo cáo', priorValue: prevEinv.length, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'high', updatedAt }),
      buildMetric({ key: 'einv_subtotal', label: 'Doanh thu trước thuế', value: curRev, unit: currency, formula: 'Tổng subtotal_amount các hóa đơn phát hành trong kỳ', priorValue: prevRev, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'high', updatedAt }),
      buildMetric({ key: 'einv_vat', label: 'Thuế GTGT đầu ra', value: curVat, unit: currency, formula: 'Tổng vat_amount các hóa đơn phát hành trong kỳ', priorValue: prevVat, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'normal', updatedAt }),
      buildMetric({ key: 'einv_unlinked', label: 'Hóa đơn chưa xác định liên kết phiếu', value: unlinkedEinv, unit: 'hóa đơn', formula: 'Hóa đơn phát hành chưa có liên kết phiếu thu hoặc cấn trừ trong document_links', priorValue: null, drilldownRoute: '/admin/finance/e-invoice/list', priority: 'high', updatedAt }),
    ];
  } else if (safeDomain === 'commerce') {
    const shops = await db.prepare("SELECT id FROM shop_sources WHERE status = 'active'").all();
    const shopReport = await computeShopReport(db, { actor, dateFrom: `${curPeriod}-01`, dateTo: `${curPeriod}-31` });
    const rows = Array.isArray(shopReport?.rows) ? shopReport.rows : (Array.isArray(shopReport) ? shopReport : []);
    const assignedRev = rows.filter((s) => s.shopId !== '__unassigned__').reduce((sum, s) => sum + Number(s.cashInVnd || 0), 0);
    const unassignedRev = rows.find((s) => s.shopId === '__unassigned__')?.cashInVnd || 0;
    metrics = [
      buildMetric({ key: 'com_active_shops', label: 'Số shop đang hoạt động', value: shops.length, unit: 'shop', formula: 'Danh mục shop_sources có trạng thái active theo quyền người dùng', priorValue: null, drilldownRoute: '/admin/finance/cash/settings', priority: 'high', updatedAt }),
      buildMetric({ key: 'com_shop_cash_in', label: 'Thực thu theo shop trong kỳ', value: assignedRev, unit: currency, formula: 'Tổng thực thu đã phân bổ vào từng shop trong kỳ (loại trừ chuyển nội bộ)', priorValue: null, drilldownRoute: '/admin/finance/cash/transactions', priority: 'high', updatedAt }),
      buildMetric({ key: 'com_unassigned_cash', label: 'Thu chi chưa phân bổ shop', value: unassignedRev, unit: currency, formula: 'Nhóm chưa xác định shop (__unassigned__) trong báo cáo shop', priorValue: null, drilldownRoute: '/admin/finance/cash/transactions', priority: 'normal', updatedAt }),
      buildMetric({ key: 'com_orders_count', label: 'Chứng từ mua bán trong kỳ', value: docRows.filter((d) => inPeriod(d.document_date, curPeriod)).length, unit: 'chứng từ', formula: 'Tổng chứng từ mua bán hàng có ngày chứng từ trong kỳ', priorValue: docRows.filter((d) => inPeriod(d.document_date, prevPeriod)).length, drilldownRoute: '/admin/finance/sales/orders', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'inventory_assets') {
    const invRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_inventory'").all();
    const invItems = invRows.map((r) => safeParseJson(r.payload_json, {}));
    const negativeStock = invItems.filter((i) => Number(i.quantity ?? i.stock ?? 0) < 0).length;
    const lowStock = invItems.filter((i) => Number(i.quantity ?? i.stock ?? 0) >= 0 && Number(i.quantity ?? i.stock ?? 0) <= Number(i.minStock ?? 5)).length;
    const assetRows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('assets', 'asset_items')").all();
    const dedupAssets = new Map();
    for (const r of assetRows) {
      const a = safeParseJson(r.payload_json, {});
      const dedupKey = String(a.code || a.assetCode || a.key || r.record_key || '').trim().toLowerCase();
      if (dedupKey && !dedupAssets.has(dedupKey)) dedupAssets.set(dedupKey, a);
    }
    const assets = [...dedupAssets.values()];
    const unallocatedAssets = assets.filter((a) => !a.assignee && !a.assignedTo && String(a.status || '') !== 'Đang sử dụng').length;
    metrics = [
      buildMetric({ key: 'inv_negative', label: 'Mặt hàng tồn âm', value: negativeStock, unit: 'mã hàng', formula: 'Số mặt hàng trong finance_inventory có tồn kho < 0', priorValue: null, drilldownRoute: '/admin/finance/inventory/catalog', priority: 'high', updatedAt }),
      buildMetric({ key: 'inv_low_stock', label: 'Mặt hàng sắp hết tồn', value: lowStock, unit: 'mã hàng', formula: 'Số mặt hàng có tồn kho <= định mức tối thiểu', priorValue: null, drilldownRoute: '/admin/finance/inventory/catalog', priority: 'normal', updatedAt }),
      buildMetric({ key: 'asset_total', label: 'Tổng số tài sản quản lý (đã chống trùng)', value: assets.length, unit: 'tài sản', formula: 'Tổng tài sản duy nhất sau khi khử trùng mã giữa assets và asset_items', priorValue: null, drilldownRoute: '/admin/assets/overview', priority: 'normal', updatedAt }),
      buildMetric({ key: 'asset_unallocated', label: 'Tài sản chưa cấp phát', value: unallocatedAssets, unit: 'tài sản', formula: 'Tài sản chưa gắn người sử dụng hoặc trạng thái chờ cấp phát', priorValue: null, drilldownRoute: '/admin/assets/list', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'hr_payroll') {
    const users = await db.prepare("SELECT id, is_active FROM users WHERE role != 'ADMIN'").all();
    const payrollRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'payroll'").all();
    const slips = payrollRows.map((r) => safeParseJson(r.payload_json, {}));
    const curSlips = slips.filter((s) => String(s.month || '').includes(curPeriod) || String(s.month || '') === `${curPeriod.slice(5)}/${curPeriod.slice(0, 4)}`);
    const totalNet = curSlips.reduce((s, r) => s + Number(r.netSalary || 0), 0);
    const totalPaid = curSlips.reduce((s, r) => s + (r.status === 'Đã chi trả' ? Number(r.netSalary || 0) : Number(r.paidAmount || 0)), 0);
    const insRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope IN ('hr_insurance', 'insurance_labor')").all();
    const activeInsEmployees = new Set(
      insRows
        .map((r) => safeParseJson(r.payload_json, {}))
        .filter((i) => String(i.status || 'Đang tham gia') === 'Đang tham gia')
        .map((i) => String(i.employeeId || i.employeeCode || i.empCode || '').trim())
        .filter(Boolean),
    );
    metrics = [
      buildMetric({ key: 'hr_active_headcount', label: 'Nhân sự đang hoạt động', value: users.filter((u) => u.is_active).length, unit: 'nhân sự', formula: 'Tổng tài khoản nhân sự đang hoạt động (is_active = 1)', priorValue: null, drilldownRoute: '/admin/hr/employees', priority: 'high', updatedAt }),
      buildMetric({ key: 'hr_payroll_net', label: 'Tổng thực lĩnh kỳ lương', value: totalNet, unit: currency, formula: 'Tổng netSalary của các phiếu lương trong kỳ', priorValue: null, drilldownRoute: '/admin/finance/payroll/calculate', priority: 'high', updatedAt }),
      buildMetric({ key: 'hr_payroll_remaining', label: 'Lương còn phải chi trả', value: Math.max(0, totalNet - totalPaid), unit: currency, formula: 'Tổng thực lĩnh - Tổng số tiền lương đã giải ngân', priorValue: null, drilldownRoute: '/admin/finance/payroll/calculate', priority: 'high', updatedAt }),
      buildMetric({ key: 'hr_insurance_enrolled', label: 'Số nhân sự đang tham gia BHXH', value: activeInsEmployees.size, unit: 'nhân sự', formula: 'Số nhân viên duy nhất có trạng thái Đang tham gia trong insurance_labor', priorValue: null, drilldownRoute: '/admin/insurance/overview', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'recruitment') {
    const jobRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'hr_job_openings'").all();
    const jobs = jobRows.map((r) => safeParseJson(r.payload_json, {}));
    const candRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'hr_recruitment_candidates'").all();
    const cands = candRows.map((r) => safeParseJson(r.payload_json, {}));
    const atsErrors = await db.prepare("SELECT COUNT(*) AS cnt FROM ats_sync_logs WHERE status = 'error'").get();
    metrics = [
      buildMetric({ key: 'rec_open_headcount', label: 'Chỉ tiêu đang tuyển', value: jobs.filter((j) => j.status === 'Đang tuyển dụng').reduce((s, j) => s + Number(j.headcountNeeded || 0), 0), unit: 'chỉ tiêu', formula: 'Tổng headcountNeeded các vị trí Đang tuyển dụng', priorValue: null, drilldownRoute: '/admin/hr/recruitment', priority: 'high', updatedAt }),
      buildMetric({ key: 'rec_new_cv', label: 'Hồ sơ CV tiếp nhận', value: cands.length, unit: 'hồ sơ', formula: 'Tổng số lượt ứng tuyển trong hr_recruitment_candidates', priorValue: null, drilldownRoute: '/admin/hr/recruitment', priority: 'high', updatedAt }),
      buildMetric({ key: 'rec_interviewing', label: 'Ứng viên đang phỏng vấn', value: cands.filter((c) => c.status === 'interview').length, unit: 'ứng viên', formula: 'Số hồ sơ đang ở giai đoạn phỏng vấn', priorValue: null, drilldownRoute: '/admin/hr/recruitment', priority: 'normal', updatedAt }),
      buildMetric({ key: 'rec_hired', label: 'Ứng viên đã nhận việc', value: cands.filter((c) => c.status === 'hired').length, unit: 'ứng viên', formula: 'Số hồ sơ ở giai đoạn Đã nhận việc', priorValue: null, drilldownRoute: '/admin/hr/recruitment', priority: 'normal', updatedAt }),
      buildMetric({ key: 'rec_ats_errors', label: 'Lỗi đồng bộ kết nối ATS', value: Number(atsErrors?.cnt || 0), unit: 'lỗi', formula: 'Số lượt chạy đồng bộ trong ats_sync_logs có trạng thái error', priorValue: null, drilldownRoute: '/admin/hr/recruitment', priority: 'normal', updatedAt }),
    ];
  } else if (safeDomain === 'crm_projects') {
    const contacts = await db.prepare('SELECT COUNT(*) AS cnt FROM crm_contacts').get().catch(() => ({ cnt: 0 }));
    const sqlTasks = await db.prepare('SELECT id, due_date, status FROM tasks').all().catch(() => []);
    const overdueTasks = sqlTasks.filter((t) => t.due_date && String(t.due_date).slice(0, 10) < today && !['Hoàn thành', 'Đã hủy'].includes(String(t.status || ''))).length;
    const contractsPending = await db.prepare("SELECT COUNT(*) AS cnt FROM contracts WHERE status = 'Chờ ký'").get();
    metrics = [
      buildMetric({ key: 'crm_contacts_total', label: 'Khách hàng và đầu mối CRM', value: Number(contacts?.cnt || 0), unit: 'đối tác', formula: 'Tổng bản ghi trong crm_contacts', priorValue: null, drilldownRoute: '/admin/crm/overview', priority: 'normal', updatedAt }),
      buildMetric({ key: 'proj_tasks_overdue', label: 'Công việc quá hạn', value: overdueTasks, unit: 'công việc', formula: 'Công việc chưa hoàn thành có hạn xử lý < hôm nay', priorValue: null, drilldownRoute: '/admin/tasks', priority: 'high', updatedAt }),
      buildMetric({ key: 'doc_contracts_pending', label: 'Hợp đồng chờ ký', value: Number(contractsPending?.cnt || 0), unit: 'hợp đồng', formula: 'Tổng hợp đồng trong contracts ở trạng thái Chờ ký', priorValue: null, drilldownRoute: '/admin/hr/contracts', priority: 'high', updatedAt }),
    ];
  } else if (safeDomain === 'portal_admin') {
    if (isAdmin) {
      const backups = await db.prepare("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = 'admin_backups'").get();
      const sessions = await db.prepare("SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = 'admin_sessions'").get();
      const events = await db.prepare('SELECT COUNT(*) AS cnt FROM domain_events').get();
      metrics = [
        buildMetric({ key: 'adm_open_alerts', label: 'Cảnh báo hệ thống đang mở', value: openAlerts.length, unit: 'cảnh báo', formula: 'Tổng cảnh báo chưa xử lý trên toàn hệ thống', priorValue: null, drilldownRoute: '/admin/overview', priority: 'high', updatedAt }),
        buildMetric({ key: 'adm_sessions', label: 'Phiên đăng nhập ghi nhận', value: Number(sessions?.cnt || 0), unit: 'phiên', formula: 'Tổng phiên quản trị trong admin_sessions', priorValue: null, drilldownRoute: '/admin/settings/system', priority: 'normal', updatedAt }),
        buildMetric({ key: 'adm_backups', label: 'Bản sao lưu dữ liệu', value: Number(backups?.cnt || 0), unit: 'bản', formula: 'Tổng bản sao lưu trong admin_backups', priorValue: null, drilldownRoute: '/admin/settings/system', priority: 'normal', updatedAt }),
        buildMetric({ key: 'adm_domain_events', label: 'Sự kiện đồng bộ liên phân hệ', value: Number(events?.cnt || 0), unit: 'sự kiện', formula: 'Tổng sự kiện trong domain_events đã phát', priorValue: null, drilldownRoute: '/admin/overview', priority: 'normal', updatedAt }),
      ];
    } else {
      const myCode = String(actor?.employeeCode || '').trim();
      const myId = String(actor?.id || '').trim();
      const payrollRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'payroll'").all();
      const mySlips = payrollRows.map((r) => safeParseJson(r.payload_json, {})).filter((s) => (myId && s.employeeId === myId) || (myCode && s.employeeCode === myCode));
      const leaveRows = await db.prepare("SELECT payload_json FROM collection_records WHERE scope = 'leave_requests'").all();
      const myLeaves = leaveRows.map((r) => safeParseJson(r.payload_json, {})).filter((l) => (myId && l.employeeId === myId) || (myCode && l.employeeCode === myCode));
      metrics = [
        buildMetric({ key: 'emp_my_payslips', label: 'Phiếu lương của tôi', value: mySlips.length, unit: 'phiếu', formula: 'Chỉ đếm phiếu lương thuộc mã nhân viên đang đăng nhập', priorValue: null, drilldownRoute: '/employee/payslip', priority: 'high', updatedAt }),
        buildMetric({ key: 'emp_my_leaves', label: 'Đơn nghỉ phép của tôi', value: myLeaves.length, unit: 'đơn', formula: 'Chỉ đếm đơn nghỉ phép do tài khoản hiện tại gửi', priorValue: null, drilldownRoute: '/employee/leaves', priority: 'normal', updatedAt }),
      ];
    }
  }

  const allPrefs = actor?.id ? await getOverviewPreferences(db, actor.id) : {};
  const domainPrefs = allPrefs[safeDomain] || { pinnedKeys: [], hiddenKeys: [], orderKeys: [] };

  return {
    domain: safeDomain,
    period: curPeriod,
    comparePeriod: prevPeriod,
    companyId: companyId || '',
    shopId: shopId || '',
    currency,
    updatedAt,
    metrics,
    priorityActions,
    preferences: domainPrefs,
  };
}
