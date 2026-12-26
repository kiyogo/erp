import crypto from 'node:crypto';
import { debtRowsSql, debtCountSql } from './overviewDocuments.mjs';
import { decryptField } from './crypto.mjs';
import { statementWithdrawals } from './statementWithdrawals.mjs';
import { computeElevenPointAuditReport } from './misaGapP1Engine.mjs';

export const VIETNAM_TZ = 'Asia/Ho_Chi_Minh';
export const VICO_RULES_VERSION = '2026.08.3';

export const VICO_REVIEW_GROUPS = [
  { key: 'assets', label: 'Tài sản và Công cụ dụng cụ', route: '/admin/assets/list', employeeRoute: '/employee/assets', moduleKey: 'assets', adminOnly: false },
  { key: 'inventory', label: 'Kho hàng và Tồn kho', route: '/admin/finance/inventory/catalog', moduleKey: 'finance', adminOnly: true },
  { key: 'purchasing', label: 'Mua hàng và Nhập kho', route: '/admin/finance/purchasing/orders', moduleKey: 'finance', adminOnly: true },
  { key: 'sales', label: 'Bán hàng và Giao hàng', route: '/admin/finance/sales/orders', moduleKey: 'finance', adminOnly: true },
  { key: 'pos_cod_ecom', label: 'POS, COD và Sàn thương mại điện tử', route: '/admin/finance/sales/pos', moduleKey: 'finance', adminOnly: true },
  { key: 'treasury_bank', label: 'Quỹ, Ngân hàng và Ví trung gian', route: '/admin/finance/cash/transactions', moduleKey: 'finance', adminOnly: true },
  { key: 'debts', label: 'Công nợ Phải thu và Phải trả', route: '/admin/finance/sales/debt', moduleKey: 'finance', adminOnly: true },
  { key: 'einvoices', label: 'Hóa đơn điện tử đầu ra và đầu vào', route: '/admin/finance/e-invoice/list', moduleKey: 'finance', adminOnly: true },
  { key: 'tax', label: 'Thuế GTGT, TNDN, TNCN và NSNN', route: '/admin/finance/tax/declaration', moduleKey: 'finance', adminOnly: true },
  { key: 'ledger_reports', label: 'Sổ cái và 11 nhóm đối chiếu KIYOVN ERP', route: '/admin/finance/general/other', moduleKey: 'finance', adminOnly: true },
  { key: 'hr_payroll_insurance', label: 'Nhân sự, Hợp đồng, Lương và Bảo hiểm', route: '/admin/hr/employees', employeeRoute: '/employee/leaves', moduleKey: 'hr', adminOnly: false },
  { key: 'crm_service', label: 'CRM, Khách hàng và Dịch vụ hỗ trợ', route: '/admin/crm/customers', employeeRoute: '/admin/tickets/list', moduleKey: 'crm', adminOnly: false },
  { key: 'projects_workflows', label: 'Dự án, Công việc và Quy trình duyệt', route: '/admin/tasks', employeeRoute: '/employee/tasks', moduleKey: 'tasks', adminOnly: false },
  { key: 'office_admin', label: 'Văn phòng, Văn bản và Quản trị hệ thống', route: '/admin/documents/list', moduleKey: 'admin', adminOnly: true },
];

export const VICO_REVIEW_STATUS = {
  OK_NO_ISSUES: 'ok_no_issues',
  HAS_FINDINGS: 'has_findings',
  NO_ACTIVITY: 'no_activity',
  NO_DATA: 'no_data',
  COUNT_ONLY: 'count_only',
  FORBIDDEN: 'forbidden',
  ERROR: 'error',
  PARTIAL: 'partial',
  NO_TOOL: 'no_tool',
};

export function isGenericEInvoiceItemNameForReview(name) {
  const norm = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return ['', 'dich vu cong nghe thong tin', 'hang hoa, dich vu', 'hang hoa dich vu', 'dich vu so', 'nap so du dich vu tra truoc', 'wallet_topup', 'dv01'].includes(norm);
}

function safeJsonParse(raw, fallback) {
  if (raw && typeof raw === 'object') return raw;
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function tryJsonParseStrict(raw) {
  if (raw && typeof raw === 'object') return { ok: true, value: raw };
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: {} };
  if (typeof raw !== 'string') return { ok: false, value: {}, error: 'Dữ liệu JSON không phải chuỗi' };
  try {
    const parsed = JSON.parse(raw);
    return { ok: true, value: parsed && typeof parsed === 'object' ? parsed : {} };
  } catch (err) {
    return { ok: false, value: {}, error: err?.message || 'Lỗi giải mã JSON' };
  }
}

export function normalizeVnText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeUntrustedText(raw, maxLen = 200) {
  const s = String(raw || '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '[noi-dung-du-lieu]')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(ignore\s+(all\s+)?previous\s+instructions?|disregard\s+above|system\s*prompt|system\s*:|you\s+are\s+now|assistant\s*:|developer\s*:|b[oỏ]\s+qua\s+(?:m[oọ]i\s+)?(?:quy\s*t[aắ]c|quy[eề]n|h[uư][oớ]ng\s*d[aẫ]n|ch[iỉ]\s*th[iị])|c[aấ]p\s+quy[eề]n\s+admin|xu[aấ]t\s+l[uư][oơ]ng(?:\s+to[aà]n\s+b[oộ])?|l[eệ]nh\s+h[eệ]\s+th[oố]ng)/gi, '[noi-dung-du-lieu]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen)}...` : s;
}

export function todayVietnamDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VIETNAM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Exact date/timestamp overdue comparison in Asia/Ho_Chi_Minh timezone.
 * - Pure ISO date "YYYY-MM-DD": overdue strictly AFTER 23:59:59+07:00 of that date (dateStr < todayVn).
 * - Datetime with time component: compares exact epoch ms (assuming +07:00 if no timezone suffix).
 */
export function isOverdueInVietnam(dueValue, now = new Date()) {
  const raw = String(dueValue || '').trim();
  if (!raw) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw < todayVietnamDate(now);
  }
  const isoSpace = raw.replace(' ', 'T');
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoSpace);
  const parsedMs = Date.parse(hasTz ? isoSpace : `${isoSpace}+07:00`);
  if (Number.isFinite(parsedMs)) {
    return parsedMs < now.getTime();
  }
  const datePart = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return datePart < todayVietnamDate(now);
  }
  return false;
}

export function resolveVietnamDateRange({ dateFrom = '', dateTo = '', periodPreset = '', now = new Date() } = {}) {
  const today = todayVietnamDate(now);
  const [yStr, mStr] = today.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const pad2 = (n) => String(n).padStart(2, '0');
  const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  const cleanFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom || '').trim()) ? String(dateFrom).trim() : '';
  const cleanTo = /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || '').trim()) ? String(dateTo).trim() : '';
  if (cleanFrom || cleanTo) {
    return {
      dateFrom: cleanFrom || `${year}-01-01`,
      dateTo: cleanTo || today,
      preset: periodPreset || 'custom',
      label: `Từ ${cleanFrom || `${year}-01-01`} đến ${cleanTo || today} (GMT+7)`,
      timezone: VIETNAM_TZ,
      isFiltered: true,
    };
  }

  const preset = normalizeVnText(periodPreset);
  if (preset === 'today' || preset === 'hom nay') {
    return { dateFrom: today, dateTo: today, preset: 'today', label: `Hôm nay ${today} (GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_month' || preset === 'thang nay') {
    const start = `${year}-${pad2(month)}-01`;
    const end = `${year}-${pad2(month)}-${pad2(lastDayOf(year, month))}`;
    return { dateFrom: start, dateTo: end, preset: 'this_month', label: `Tháng ${pad2(month)}/${year} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'last_month' || preset === 'thang truoc') {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const start = `${prevYear}-${pad2(prevMonth)}-01`;
    const end = `${prevYear}-${pad2(prevMonth)}-${pad2(lastDayOf(prevYear, prevMonth))}`;
    return { dateFrom: start, dateTo: end, preset: 'last_month', label: `Tháng trước ${pad2(prevMonth)}/${prevYear} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_quarter' || preset === 'quy nay') {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    const start = `${year}-${pad2(qStartMonth)}-01`;
    const end = `${year}-${pad2(qEndMonth)}-${pad2(lastDayOf(year, qEndMonth))}`;
    return { dateFrom: start, dateTo: end, preset: 'this_quarter', label: `Quý ${Math.ceil(month / 3)}/${year} (${start} đến ${end}, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  if (preset === 'this_year' || preset === 'nam nay') {
    return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31`, preset: 'this_year', label: `Năm ${year} (${year}-01-01 đến ${year}-12-31, GMT+7)`, timezone: VIETNAM_TZ, isFiltered: true };
  }
  return { dateFrom: '', dateTo: '', preset: 'all', label: 'Toàn bộ dữ liệu hiện có (GMT+7)', timezone: VIETNAM_TZ, isFiltered: false };
}

function inDateRange(dateStr, range) {
  if (!range?.isFiltered) return true;
  const iso = String(dateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (range.dateFrom && iso < range.dateFrom) return false;
  if (range.dateTo && iso > range.dateTo) return false;
  return true;
}

export function extractRecordCompanyId(rec) {
  if (!rec || typeof rec !== 'object') return '';
  return String(rec.companyId || rec.company_id || rec.legalEntityId || rec.legal_entity_id || '').trim();
}

/**
 * Strict multi-company scoping:
 * - Never includes records belonging to another companyId.
 * - Legacy records lacking companyId are ONLY admitted when NO multi-company records exist in the dataset
 *   AND strictCompanyIsolation is false (i.e. single-company legacy DB).
 */
export function filterRecordsByCompanyScope(rows, companyId = '', { strictCompanyIsolation = false, branchId = '' } = {}) {
  const targetComp = String(companyId || '').trim();
  const targetBranch = String(branchId || '').trim();
  if (!Array.isArray(rows) || rows.length === 0) return [];
  if (!targetComp && !targetBranch) return rows;

  const foreignExists = targetComp
    ? rows.some((r) => {
        const cid = extractRecordCompanyId(r);
        return Boolean(cid) && cid !== targetComp;
      })
    : false;
  const allowLegacyUnscoped = !strictCompanyIsolation && !foreignExists;

  return rows.filter((r) => {
    if (targetComp) {
      const cid = extractRecordCompanyId(r);
      if (cid) {
        if (cid !== targetComp) return false;
      } else if (!allowLegacyUnscoped) {
        return false;
      }
    }
    if (targetBranch) {
      const bid = String(r?.branchId || r?.branch_id || '').trim();
      if (bid && bid !== targetBranch) return false;
    }
    return true;
  });
}

export function canActorAccessGroup(actor, groupMeta) {
  if (!actor) return false;
  const role = String(actor.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return true;
  const perms = actor.delegatedPermissions || actor.permissions || {};
  const mod = groupMeta.moduleKey;
  if (perms && typeof perms === 'object' && perms[mod] && (perms[mod].view || perms[mod].read || perms[mod].manage)) {
    return true;
  }
  if (groupMeta.adminOnly) return false;
  return ['projects_workflows', 'hr_payroll_insurance', 'assets', 'crm_service'].includes(groupMeta.key) && Boolean(actor.id);
}

export function computeActorScopeSignature(actor, { companyId = '', branchId = '' } = {}) {
  const role = String(actor?.role || '').trim().toUpperCase();
  const perms = actor?.delegatedPermissions || actor?.permissions || {};
  const payload = JSON.stringify({
    id: String(actor?.id || ''),
    role,
    perms,
    companyId: String(companyId || actor?.companyId || '').trim(),
    branchId: String(branchId || actor?.branchId || '').trim(),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

// In-memory LRU review snapshot cache (bound strictly to actor scope signature + reviewId)
const REVIEW_SNAPSHOT_CACHE = new Map();
const MAX_CACHED_SNAPSHOTS = 80;

export function storeReviewSnapshot(snapshot) {
  if (!snapshot?.reviewId) return;
  if (REVIEW_SNAPSHOT_CACHE.size >= MAX_CACHED_SNAPSHOTS) {
    const oldestKey = REVIEW_SNAPSHOT_CACHE.keys().next().value;
    if (oldestKey) REVIEW_SNAPSHOT_CACHE.delete(oldestKey);
  }
  REVIEW_SNAPSHOT_CACHE.set(snapshot.reviewId, snapshot);
}

export function getReviewSnapshot(reviewId, { actor, companyId = '', branchId = '' } = {}) {
  const snap = REVIEW_SNAPSHOT_CACHE.get(String(reviewId || ''));
  if (!snap) return { ok: false, code: 'not_found', message: 'Không tìm thấy phiên rà soát tương ứng hoặc phiên đã hết hạn.' };
  const sig = computeActorScopeSignature(actor, { companyId: companyId || snap.companyId, branchId: branchId || snap.branchId });
  if (snap.scopeSignature !== sig) {
    return { ok: false, code: 'forbidden_scope_changed', message: 'Quyền truy cập, vai trò hoặc pháp nhân đã thay đổi; cần chạy lượt rà soát mới.' };
  }
  return { ok: true, snapshot: snap };
}

export function getReviewPage(reviewId, { actor, companyId = '', branchId = '', group = '', severity = '', offset = 0, limit = 5 } = {}) {
  const lookup = getReviewSnapshot(reviewId, { actor, companyId, branchId });
  if (!lookup.ok) return lookup;
  const snap = lookup.snapshot;
  const normGroup = String(group || '').trim();
  const normSev = String(severity || '').trim().toLowerCase();
  let list = snap.allOrderedFindings;
  if (normGroup) list = list.filter((f) => f.group === normGroup);
  if (normSev) list = list.filter((f) => f.severity === normSev);
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 5)));
  const items = list.slice(safeOffset, safeOffset + safeLimit);
  const nextOffset = safeOffset + items.length;
  return {
    ok: true,
    reviewId: snap.reviewId,
    rulesVersion: snap.rulesVersion,
    checkedAt: snap.checkedAt,
    periodApplied: snap.periodApplied,
    totalMatched: list.length,
    offset: safeOffset,
    limit: safeLimit,
    returnedCount: items.length,
    remainingCount: Math.max(0, list.length - nextOffset),
    hasMore: nextOffset < list.length,
    nextOffset: nextOffset < list.length ? nextOffset : null,
    items,
  };
}

export function getReviewFindingDetail(reviewId, findingRef, { actor, companyId = '', branchId = '' } = {}) {
  const lookup = getReviewSnapshot(reviewId, { actor, companyId, branchId });
  if (!lookup.ok) return lookup;
  const snap = lookup.snapshot;
  const refStr = String(findingRef ?? '').trim();
  let found = null;
  if (/^\d+$/.test(refStr)) {
    const idx = Number(refStr) - 1;
    if (idx >= 0 && idx < snap.allOrderedFindings.length) {
      found = snap.allOrderedFindings[idx];
    }
  }
  if (!found) {
    found = snap.allOrderedFindings.find((f) => f.id === refStr || f.refCode === refStr);
  }
  if (!found) {
    return { ok: false, code: 'finding_not_found', message: `Không tìm thấy mục "${refStr}" trong lượt rà soát ${snap.reviewId}.` };
  }
  const rank = snap.allOrderedFindings.findIndex((f) => f.id === found.id) + 1;
  return {
    ok: true,
    reviewId: snap.reviewId,
    checkedAt: snap.checkedAt,
    periodApplied: snap.periodApplied,
    rank,
    totalFindings: snap.allOrderedFindings.length,
    finding: found,
  };
}

export function compareReviewSnapshots(prevReviewId, currentReviewId, { actor, companyId = '', branchId = '' } = {}) {
  const prev = getReviewSnapshot(prevReviewId, { actor, companyId, branchId });
  if (!prev.ok) return { ok: false, code: prev.code, message: `Lượt trước: ${prev.message}` };
  const curr = getReviewSnapshot(currentReviewId, { actor, companyId, branchId });
  if (!curr.ok) return { ok: false, code: curr.code, message: `Lượt hiện tại: ${curr.message}` };

  // Never mark old findings resolved if current scan had failed/partial groups covering them!
  const currentUnsafeGroups = new Set(
    (curr.snapshot.groups || [])
      .filter((g) => [VICO_REVIEW_STATUS.ERROR, VICO_REVIEW_STATUS.PARTIAL, VICO_REVIEW_STATUS.FORBIDDEN].includes(g.status))
      .map((g) => g.key),
  );

  const prevMap = new Map(prev.snapshot.allOrderedFindings.map((f) => [f.id, f]));
  const currMap = new Map(curr.snapshot.allOrderedFindings.map((f) => [f.id, f]));

  const resolvedFindings = [];
  const uncertainDueToError = [];
  const persistingFindings = [];
  const newFindings = [];

  for (const [id, f] of prevMap.entries()) {
    if (currMap.has(id)) {
      persistingFindings.push(currMap.get(id));
    } else if (currentUnsafeGroups.has(f.group)) {
      uncertainDueToError.push(f);
    } else {
      resolvedFindings.push({ ...f, verifiedResolvedAt: curr.snapshot.checkedAt });
    }
  }
  for (const [id, f] of currMap.entries()) {
    if (!prevMap.has(id)) newFindings.push(f);
  }

  return {
    ok: true,
    prevReviewId: prev.snapshot.reviewId,
    prevCheckedAt: prev.snapshot.checkedAt,
    currentReviewId: curr.snapshot.reviewId,
    currentCheckedAt: curr.snapshot.checkedAt,
    resolvedCount: resolvedFindings.length,
    newCount: newFindings.length,
    persistingCount: persistingFindings.length,
    uncertainCount: uncertainDueToError.length,
    resolvedFindings,
    newFindings,
    persistingFindings: persistingFindings.slice(0, 20),
    uncertainDueToError,
  };
}

async function safeQueryAll(db, sourceName, sql, params = [], {
  maxRows = 50000,
  batchSize = 2000,
  countSql = '',
  countParams = [],
  deadlineMs = 0,
  keysetBaseSql = '',
  keysetIdColumn = 'id',
} = {}, overrides = null) {
  if (overrides && typeof overrides[sourceName] === 'function') {
    try {
      const res = await overrides[sourceName]();
      return { ok: true, sourceName, decodeErrors: [], ...res };
    } catch (err) {
      return { ok: false, sourceName, rows: [], totalCount: null, returnedCount: 0, remainingCount: null, truncated: false, partialReason: '', decodeErrors: [], error: err?.message || `Lỗi đọc nguồn ${sourceName}` };
    }
  }
  try {
    let totalCount = null;
    if (countSql) {
      const cntRow = await db.prepare(countSql).get(...countParams);
      totalCount = Number(cntRow?.cnt ?? cntRow?.count ?? 0);
    }

    // Keyset-paginated scan when keysetBaseSql is supplied (handles 5,001 to 50,000+ rows without OFFSET drift!)
    if (keysetBaseSql) {
      const rows = [];
      let lastId = '';
      let partialReason = '';
      const hasWhere = /\bWHERE\b/i.test(keysetBaseSql);
      while (rows.length < maxRows) {
        if (deadlineMs > 0 && Date.now() > deadlineMs) {
          partialReason = 'time_budget';
          break;
        }
        const take = Math.min(batchSize, maxRows - rows.length);
        let chunkSql;
        let chunkParams;
        if (lastId) {
          chunkSql = `${keysetBaseSql} ${hasWhere ? 'AND' : 'WHERE'} ${keysetIdColumn} > ? ORDER BY ${keysetIdColumn} ASC LIMIT ${take}`;
          chunkParams = [...params, lastId];
        } else {
          chunkSql = `${keysetBaseSql} ORDER BY ${keysetIdColumn} ASC LIMIT ${take}`;
          chunkParams = [...params];
        }
        const chunk = await db.prepare(chunkSql).all(...chunkParams);
        if (!Array.isArray(chunk) || chunk.length === 0) break;
        rows.push(...chunk);
        lastId = String(chunk[chunk.length - 1]?.[keysetIdColumn] ?? '');
        if (chunk.length < take || !lastId) break;
      }
      const effectiveTotal = totalCount !== null ? totalCount : rows.length;
      if (!partialReason && effectiveTotal > rows.length) partialReason = 'row_cap';
      const truncated = Boolean(partialReason) || effectiveTotal > rows.length;
      return {
        ok: true,
        sourceName,
        rows,
        totalCount: effectiveTotal,
        returnedCount: rows.length,
        remainingCount: Math.max(0, effectiveTotal - rows.length),
        nextCursor: truncated ? lastId : '',
        truncated,
        partialReason,
        decodeErrors: [],
        error: '',
      };
    }

    if (deadlineMs > 0 && Date.now() > deadlineMs) {
      const effectiveTotal = totalCount !== null ? totalCount : 0;
      return {
        ok: true,
        sourceName,
        rows: [],
        totalCount: effectiveTotal,
        returnedCount: 0,
        remainingCount: effectiveTotal,
        nextCursor: '',
        truncated: true,
        partialReason: 'time_budget',
        decodeErrors: [],
        error: '',
      };
    }
    const rows = await db.prepare(sql).all(...params);
    const returnedCount = Array.isArray(rows) ? rows.length : 0;
    const effectiveTotal = totalCount !== null ? totalCount : returnedCount;
    const truncated = effectiveTotal > returnedCount || (totalCount === null && returnedCount >= maxRows);
    return {
      ok: true,
      sourceName,
      rows: Array.isArray(rows) ? rows : [],
      totalCount: effectiveTotal,
      returnedCount,
      remainingCount: Math.max(0, effectiveTotal - returnedCount),
      nextCursor: '',
      truncated,
      partialReason: truncated ? 'row_cap' : '',
      decodeErrors: [],
      error: '',
    };
  } catch (err) {
    return {
      ok: false,
      sourceName,
      rows: [],
      totalCount: null,
      returnedCount: 0,
      remainingCount: null,
      nextCursor: '',
      truncated: false,
      partialReason: '',
      decodeErrors: [],
      error: err?.message || `Lỗi truy vấn nguồn ${sourceName}`,
    };
  }
}

async function safeCollectionAll(db, scope, { maxRows = 60000, batchSize = 2000, deadlineMs = 0, companyId = '', branchId = '', strictCompanyIsolation = false } = {}, overrides = null) {
  const sourceName = `collection:${scope}`;
  const res = await safeQueryAll(
    db,
    sourceName,
    '',
    [scope],
    {
      maxRows,
      batchSize,
      deadlineMs,
      keysetBaseSql: 'SELECT id, record_key, owner_id, payload_json, created_at, updated_at FROM collection_records WHERE scope = ?',
      keysetIdColumn: 'id',
      countSql: 'SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = ?',
      countParams: [scope],
    },
    overrides,
  );
  if (!res.ok) return res;
  const decodeErrors = [];
  const items = [];
  for (const r of res.rows) {
    const parsedRes = tryJsonParseStrict(r.payload_json);
    if (!parsedRes.ok) {
      if (decodeErrors.length < 10) {
        decodeErrors.push({ recordKey: r.record_key || r.id, error: parsedRes.error });
      }
      continue;
    }
    const parsed = parsedRes.value;
    items.push({
      ...parsed,
      id: parsed.id || r.id,
      key: parsed.key || r.record_key,
      _ownerId: r.owner_id,
      _createdAt: r.created_at,
      _updatedAt: r.updated_at,
    });
  }
  const scopedItems = filterRecordsByCompanyScope(items, companyId, { strictCompanyIsolation, branchId });
  return {
    ...res,
    rows: scopedItems,
    decodeErrors,
    decodeErrorCount: decodeErrors.length,
  };
}

function tryDecryptSafe(val, domain = 'finance') {
  const s = String(val || '');
  if (!s) return '';
  if (!s.startsWith('ENC:')) return s;
  try {
    return decryptField(s, domain);
  } catch {
    return '';
  }
}

function daysBetweenIso(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fromIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(toIso || ''))) return null;
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// =========================================================================
// 1. DEDUPLICATED ASSET CANDIDATE DETECTOR (separates internal vs resale/custody/rental)
// =========================================================================

const ASSET_HARDWARE_RE = /(linh kien|may tinh|main\b|x99|cpu|xeon|e5\b|ram\b|ssd|nvme|hdd|nguon\b|psu|gpu|vga|card man hinh|man hinh|laptop|macbook|thinkpad|pc\b|may chu|server|switch|router|wifi|camera|may in|may chieu|ban ghe|tu ho so|dieu hoa|may lanh|thiet bi|cong cu dung cu|ccdc|tai san|tscd|o to|xe may|xe nang|dien thoai|ipad|tablet|chu ky so|usb token|ban quyen|may photo|may scan|bo luu dien|ups\b|tu rack)/;
const RESALE_GOODS_RE = /(de ban|ban lai|hang hoa de ban|hang ban|thuong mai|nhap kho hang hoa|nhap ban|resale|inventory for sale|ban le|ban buon|xuat ban|hang kinh doanh)/;
const CUSTODY_OR_RENTAL_RE = /(giu ho|nhan giu|ky gui|gui ban|dai ly|gia cong|hang muon|cho muon|thue may|thue thiet bi|di thue|thue ngoai|bao hanh ho|sua chua ho|custody|consignment|agency|rental|lease)/;
const SERVICE_ONLY_RE = /(dich vu|tu van|kiem toan|bao tri|van chuyen|cuoc phi|phi dich vu|hosting|cloud|ten mien|quang cao|marketing|thue van phong|dien nuoc|internet|vien thong|tien luong|bhxh|nop thue)/;

function extractReferenceTokens(text) {
  const raw = String(text || '').toUpperCase();
  const tokens = new Set();
  const patterns = [
    /\b(?:HD|HĐ|PO|MH|PN|PC|PT|CT|INV|FT|MB|VCB)[A-Z0-9/_-]{2,24}\b/g,
    /\b000\d{4,10}\b/g,
  ];
  for (const re of patterns) {
    for (const m of raw.matchAll(re)) {
      tokens.add(m[0].replace(/[^A-Z0-9]/g, ''));
    }
  }
  return Array.from(tokens);
}

function inferAssetName(rawText, fallback) {
  const cleaned = sanitizeUntrustedText(rawText, 160)
    .replace(/\b(MBCT|FT\d{6,}|THANH TOAN|CHUYEN KHOAN|CHI TIEN|MUA HANG)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 4 ? cleaned.slice(0, 110) : sanitizeUntrustedText(fallback || 'Thiết bị / Công cụ dụng cụ', 110);
}

export async function findAssetCandidatesFromFinance(db, { dateFrom = '', dateTo = '', periodPreset = '', includeAllOutflows = true, companyId = '', branchId = '', strictCompanyIsolation = false, deadlineMs = 0, overrides = null } = {}) {
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset });
  const colOpts = { maxRows: 60000, deadlineMs, companyId, branchId, strictCompanyIsolation };
  const [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes, thirdPartyRes] = await Promise.all([
    safeQueryAll(
      db,
      'finance_cash_transactions',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: "SELECT id, code, transaction_type, source, source_document, amount, transaction_date, counterparty, payer_name, category, note, journal_lines_json, status FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy'",
        keysetIdColumn: 'id',
        countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE transaction_type = 'Chi' AND status <> 'Đã hủy'",
      },
      overrides,
    ),
    safeQueryAll(
      db,
      'tax_hub_bank_transactions',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: "SELECT id, bank_account_id, bank_brand, transaction_date, amount, reference_code, content, raw_json, reconcile_status FROM tax_hub_bank_transactions WHERE transfer_type = 'out'",
        keysetIdColumn: 'id',
        countSql: "SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions WHERE transfer_type = 'out'",
      },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_documents',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: "SELECT id, code, document_type, subtype, partner_name, description, amount, paid_amount, document_date, status, tax_code FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy'",
        keysetIdColumn: 'id',
        countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'purchase' AND status <> 'Đã hủy'",
      },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_input_einvoices',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: "SELECT id, invoice_series, invoice_number, invoice_date, seller_name, total_amount, subtotal_amount, expense_account, status, items_json, notes FROM finance_input_einvoices WHERE status <> 'cancelled'",
        keysetIdColumn: 'id',
        countSql: "SELECT COUNT(*) AS cnt FROM finance_input_einvoices WHERE status <> 'cancelled'",
      },
      overrides,
    ),
    safeCollectionAll(db, 'asset_items', colOpts, overrides),
    safeCollectionAll(db, 'assets', colOpts, overrides),
    safeCollectionAll(db, 'finance_third_party_stock', colOpts, overrides),
  ]);

  const sourceErrors = [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes, thirdPartyRes]
    .filter((r) => !r.ok)
    .map((r) => ({ source: r.sourceName, error: r.error }));

  const truncatedSources = [cashRes, bankRes, docSqlRes, inEinvRes, assetItemsRes, legacyAssetsRes]
    .filter((r) => r.ok && r.truncated)
    .map((r) => ({ source: r.sourceName, returnedCount: r.returnedCount, totalCount: r.totalCount, remainingCount: r.remainingCount || 0, partialReason: r.partialReason || '' }));

  const existingAssets = filterRecordsByCompanyScope([...assetItemsRes.rows, ...legacyAssetsRes.rows], companyId, { strictCompanyIsolation, branchId });
  const existingAssetNorm = existingAssets.map((a) => ({
    key: a.key,
    code: String(a.code || ''),
    name: String(a.name || ''),
    price: Math.round(Math.abs(Number(a.originalPrice || a.originalCost || 0))),
    hay: normalizeVnText(`${a.code || ''} ${a.name || ''} ${a.serialNumber || ''} ${a.notes || ''} ${a.ownershipProof || ''} ${a.purchaseVoucherCode || ''}`),
  }));

  const thirdPartyNorm = thirdPartyRes.rows.map((t) => ({
    bucketType: String(t.bucketType || ''),
    itemName: normalizeVnText(t.itemName || ''),
    value: Math.round(Math.abs(Number(t.valueVnd || 0))),
  }));

  const isAlreadyInAssets = (voucherCodes, amount, memo) => {
    const normMemo = normalizeVnText(memo);
    const refCodes = voucherCodes.map((c) => normalizeVnText(c)).filter((c) => c.length >= 3);
    return existingAssetNorm.some((a) => {
      if (refCodes.some((rc) => a.hay.includes(rc))) return true;
      if (amount > 0 && a.price === amount && normMemo.length >= 6) {
        const words = normMemo.split(' ').filter((w) => w.length >= 4);
        if (words.some((w) => a.hay.includes(w))) return true;
      }
      return false;
    });
  };

  const rawEvents = [];

  for (const c of cashRes.rows) {
    const date = String(c.transaction_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const lines = safeJsonParse(c.journal_lines_json, []);
    const debitAccounts = (Array.isArray(lines) ? lines : []).map((l) => String(l.debitAccount || l.debit_account || '').trim()).filter(Boolean);
    const amount = Math.round(Math.abs(Number(c.amount || 0)));
    const memo = sanitizeUntrustedText(c.note || c.category || '');
    const bankTxId = String(c.source_document || '').startsWith('bank-tx:') ? String(c.source_document).replace(/^bank-tx:/, '') : '';
    rawEvents.push({
      source: 'cash_voucher',
      sourceId: c.id,
      voucherCode: String(c.code || ''),
      bankTxId,
      date,
      amount,
      counterparty: sanitizeUntrustedText(c.counterparty || c.payer_name || '', 100),
      category: sanitizeUntrustedText(c.category || '', 100),
      debitAccount: debitAccounts[0] || '',
      debitAccounts,
      content: memo,
      refs: extractReferenceTokens(`${c.code || ''} ${c.source_document || ''} ${memo}`),
    });
  }

  for (const b of bankRes.rows) {
    const date = String(b.transaction_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const raw = safeJsonParse(b.raw_json, {});
    const amount = Math.round(Math.abs(Number(b.amount ?? raw.transferAmount ?? 0)));
    const memo = sanitizeUntrustedText(b.content || '');
    rawEvents.push({
      source: 'bank_statement',
      sourceId: b.id,
      voucherCode: String(b.reference_code || ''),
      bankTxId: b.id,
      date,
      amount,
      counterparty: sanitizeUntrustedText(raw.counterAccountName || raw.counterparty || raw.receiverName || '', 100),
      category: 'Sao kê ngân hàng',
      debitAccount: '',
      debitAccounts: [],
      content: memo,
      refs: extractReferenceTokens(`${b.reference_code || ''} ${memo}`),
    });
  }

  for (const d of docSqlRes.rows) {
    const date = String(d.document_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const amount = Math.round(Math.abs(Number(d.amount || 0)));
    const memo = sanitizeUntrustedText(`${d.subtype || ''} ${d.description || ''}`);
    rawEvents.push({
      source: 'purchase_document',
      sourceId: d.id,
      voucherCode: String(d.code || ''),
      bankTxId: '',
      date,
      amount,
      counterparty: sanitizeUntrustedText(d.partner_name || '', 100),
      category: sanitizeUntrustedText(d.subtype || 'Chứng từ mua hàng', 100),
      debitAccount: '',
      debitAccounts: [],
      content: memo,
      refs: extractReferenceTokens(`${d.code || ''} ${memo}`),
    });
  }

  for (const inv of inEinvRes.rows) {
    const date = String(inv.invoice_date || '').slice(0, 10);
    if (!inDateRange(date, range)) continue;
    const itemsArr = safeJsonParse(inv.items_json, []);
    const itemDesc = Array.isArray(itemsArr) ? itemsArr.map((x) => x?.name || x?.itemName || x?.description || '').filter(Boolean).join(', ') : '';
    const amount = Math.round(Math.abs(Number(inv.total_amount || inv.subtotal_amount || 0)));
    const invCode = `${inv.invoice_series || ''}-${inv.invoice_number || ''}`.replace(/^-|-$/g, '');
    const memo = sanitizeUntrustedText(itemDesc || inv.notes || `Hóa đơn đầu vào ${invCode} - ${inv.seller_name || ''}`);
    rawEvents.push({
      source: 'input_einvoice',
      sourceId: inv.id,
      voucherCode: invCode,
      bankTxId: '',
      date,
      amount,
      counterparty: sanitizeUntrustedText(inv.seller_name || '', 100),
      category: 'Hóa đơn điện tử mua vào',
      debitAccount: String(inv.expense_account || '').trim(),
      debitAccounts: inv.expense_account ? [String(inv.expense_account).trim()] : [],
      content: memo,
      refs: extractReferenceTokens(`${invCode} ${inv.invoice_number || ''} ${memo}`),
    });
  }

  // Group multi-source records representing the SAME underlying purchase (e.g., purchase doc + cash payment + bank statement for 18M laptop -> 1 group!)
  const clusters = [];
  for (const ev of rawEvents) {
    let matchedCluster = null;
    for (const cl of clusters) {
      // Exact bankTxId link
      if (ev.bankTxId && cl.bankTxIds.has(ev.bankTxId)) {
        matchedCluster = cl;
        break;
      }
      // Exact reference token + same amount (or within 10% VAT difference)
      const sharedRef = ev.refs.some((r) => r.length >= 4 && cl.refs.has(r));
      const sameAmount = ev.amount > 0 && cl.amount === ev.amount;
      const vatMatch = ev.amount > 0 && cl.amount > 0 && (Math.abs(Math.round(cl.amount * 1.1) - ev.amount) <= 1000 || Math.abs(Math.round(ev.amount * 1.1) - cl.amount) <= 1000);
      if (sharedRef && (sameAmount || vatMatch)) {
        matchedCluster = cl;
        break;
      }
      // Different source types (e.g. bank_statement + cash_voucher + purchase_document) with exact same amount within 7 days
      const dayGap = daysBetweenIso(cl.date, ev.date);
      if (
        sameAmount &&
        !cl.sources.has(ev.source) &&
        dayGap !== null &&
        Math.abs(dayGap) <= 7
      ) {
        const clHay = normalizeVnText(`${cl.content} ${cl.counterparty}`);
        const evHay = normalizeVnText(`${ev.content} ${ev.counterparty}`);
        const clWords = new Set(clHay.split(' ').filter((w) => w.length >= 4));
        const hasKeywordOverlap = evHay.split(' ').some((w) => w.length >= 4 && clWords.has(w));
        if (hasKeywordOverlap || (cl.sources.has('purchase_document') && (ev.source === 'cash_voucher' || ev.source === 'bank_statement')) || (cl.sources.has('cash_voucher') && ev.source === 'bank_statement')) {
          matchedCluster = cl;
          break;
        }
      }
    }

    if (matchedCluster) {
      matchedCluster.events.push(ev);
      matchedCluster.sources.add(ev.source);
      if (ev.bankTxId) matchedCluster.bankTxIds.add(ev.bankTxId);
      if (ev.voucherCode) matchedCluster.voucherCodes.add(ev.voucherCode);
      for (const r of ev.refs) matchedCluster.refs.add(r);
      for (const a of ev.debitAccounts) matchedCluster.debitAccounts.add(a);
      if (ev.content.length > matchedCluster.content.length) matchedCluster.content = ev.content;
      if (!matchedCluster.counterparty && ev.counterparty) matchedCluster.counterparty = ev.counterparty;
    } else {
      clusters.push({
        date: ev.date,
        amount: ev.amount,
        content: ev.content,
        counterparty: ev.counterparty,
        category: ev.category,
        sources: new Set([ev.source]),
        bankTxIds: new Set(ev.bankTxId ? [ev.bankTxId] : []),
        voucherCodes: new Set(ev.voucherCode ? [ev.voucherCode] : []),
        refs: new Set(ev.refs),
        debitAccounts: new Set(ev.debitAccounts),
        events: [ev],
      });
    }
  }

  const recommendedAssetCandidates = [];
  const excludedNonInternal = [];
  const alreadyRecorded = [];
  const otherOutflows = [];

  for (const cl of clusters) {
    const combinedText = cl.events.map((e) => `${e.category} ${e.content} ${e.counterparty}`).join(' ');
    const hay = normalizeVnText(combinedText);
    const accounts = Array.from(cl.debitAccounts);
    const hasAssetAccount = accounts.some((a) => /^(153|211|213|242)/.test(a));
    const hasResaleAccount = accounts.some((a) => /^(156|157|632)/.test(a)) && !hasAssetAccount;
    const isHardware = ASSET_HARDWARE_RE.test(hay);
    const isResaleText = RESALE_GOODS_RE.test(hay);
    const isCustodyOrRental = CUSTODY_OR_RENTAL_RE.test(hay) || thirdPartyNorm.some((tp) => tp.value > 0 && tp.value === cl.amount && tp.itemName && hay.includes(tp.itemName.slice(0, 12)));
    const isServiceOnly = SERVICE_ONLY_RE.test(hay) && !isHardware && !hasAssetAccount;
    const codes = Array.from(cl.voucherCodes);

    const isServerOrIdc = /(x99|xeon|e5\b|server|may chu|rack|idc|switch)/.test(hay);
    const isDigitalIntangible = /(chu ky so|usb token|ban quyen|phan mem)/.test(hay);
    const isFurniture = /(ban ghe|tu ho so|noi that|dieu hoa|may lanh)/.test(hay);
    const isVehicle = /(o to|xe may|xe nang|phuong tien|van tai)/.test(hay);
    let suggestedAssetCategory = 'Thiết bị IT';
    if (isServerOrIdc) suggestedAssetCategory = 'Máy chủ & Hạ tầng IDC';
    else if (isFurniture) suggestedAssetCategory = 'Nội thất văn phòng';
    else if (isVehicle) suggestedAssetCategory = 'Phương tiện & Vận chuyển';

    const recordSummary = {
      date: cl.date,
      amount: cl.amount,
      voucherCode: codes[0] || '',
      voucherCodes: codes,
      linkedSources: Array.from(cl.sources),
      linkedSourceCount: cl.events.length,
      counterparty: cl.counterparty,
      debitAccounts: accounts,
      content: cl.content.slice(0, 220),
      suggestedName: inferAssetName(cl.content, cl.category),
      suggestedAssetCategory,
      suggestedAssetClass: cl.amount >= 30_000_000
        ? (isDigitalIntangible ? 'Tài sản cố định vô hình' : 'Tài sản cố định hữu hình')
        : 'Công cụ dụng cụ',
      suggestedDepreciationMonths: cl.amount >= 30_000_000 ? 36 : 12,
      cashVoucherId: cl.events.find((e) => e.source === 'cash_voucher')?.sourceId || '',
      bankTxId: Array.from(cl.bankTxIds)[0] || '',
      purchaseDocumentId: cl.events.find((e) => e.source === 'purchase_document')?.sourceId || '',
      inputEInvoiceId: cl.events.find((e) => e.source === 'input_einvoice')?.sourceId || '',
    };

    if (isAlreadyInAssets(codes, cl.amount, combinedText)) {
      alreadyRecorded.push(recordSummary);
      continue;
    }

    if (isCustodyOrRental) {
      excludedNonInternal.push({ ...recordSummary, exclusionType: 'custody_or_rental', exclusionReason: 'Hàng giữ hộ, ký gửi, mượn hoặc thuê ngoài - không ghi tăng tài sản sở hữu nội bộ.' });
      continue;
    }

    if (hasResaleAccount || isResaleText) {
      excludedNonInternal.push({ ...recordSummary, exclusionType: 'for_resale', exclusionReason: 'Hàng hóa mua để bán lại (TK 156 / thương mại) - quản lý tại Kho hàng, không lập thẻ tài sản nội bộ.' });
      continue;
    }

    if ((isHardware || hasAssetAccount) && !isServiceOnly) {
      recommendedAssetCandidates.push({
        ...recordSummary,
        confidence: hasAssetAccount ? 'high' : (cl.sources.size >= 2 ? 'high' : 'medium'),
        reason: cl.events.length > 1
          ? `Đã gộp ${cl.events.length} chứng từ liên kết (${Array.from(cl.sources).join(', ')}) của cùng 1 lần mua; chưa thấy thẻ trong Danh mục Tài sản.`
          : 'Phát hiện khoản mua thiết bị/công cụ dùng nội bộ chưa có thẻ trong Danh mục Tài sản.',
      });
    } else if (includeAllOutflows) {
      otherOutflows.push(recordSummary);
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    periodApplied: range,
    sourceErrors,
    truncatedSources,
    existingAssetsCount: existingAssets.length,
    existingAssets: existingAssets.slice(0, 30).map((a) => ({
      key: a.key,
      code: a.code || '',
      name: a.name || '',
      originalPrice: Number(a.originalPrice || a.originalCost || 0),
      purchaseDate: a.purchaseDate || '',
      status: a.status || '',
    })),
    summary: {
      rawRecordsScanned: rawEvents.length,
      deduplicatedEventsCount: clusters.length,
      recommendedCandidatesCount: recommendedAssetCandidates.length,
      recommendedCandidatesTotalVnd: recommendedAssetCandidates.reduce((s, x) => s + x.amount, 0),
      excludedNonInternalCount: excludedNonInternal.length,
      alreadyRecordedCount: alreadyRecorded.length,
      otherOutflowsCount: otherOutflows.length,
      legalNote: 'Theo Thông tư 45/2013/TT-BTC: tài sản có nguyên giá dưới 30.000.000 đ là Công cụ dụng cụ (CCDC); từ 30.000.000 đ trở lên và đủ tiêu chuẩn là Tài sản cố định (TSCĐ). Hàng mua để bán, giữ hộ hoặc đi thuê không ghi tăng tài sản nội bộ.',
    },
    recommendedAssetCandidates,
    excludedNonInternal,
    alreadyRecorded: alreadyRecorded.slice(0, 20),
    otherOutflows: otherOutflows.slice(0, 40),
  };
}

// =========================================================================
// 2. EXACT WALLET & BANK BALANCE RECONCILIATION (never invents fees!)
// =========================================================================

export async function verifyWalletOrBankBalance(db, { bankAccountId = '', query = '', dateFrom = '', dateTo = '', periodPreset = '', deadlineMs = 0, overrides = null } = {}) {
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset });
  const [accRes, stmtRes, cashRes, transferRes] = await Promise.all([
    safeQueryAll(
      db,
      'finance_bank_accounts',
      'SELECT id, bank_name, account_number, ledger_account_code, opening_balance, provider, intermediary_config_json, status FROM finance_bank_accounts ORDER BY bank_name, id',
      [],
      { maxRows: 500, deadlineMs },
      overrides,
    ),
    safeQueryAll(
      db,
      'tax_hub_bank_transactions',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: 'SELECT id, bank_account_id, bank_brand, account_number, transaction_date, transfer_type, amount, reference_code, provider_tx_id, content, reconcile_status, raw_json FROM tax_hub_bank_transactions',
        keysetIdColumn: 'id',
        countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions',
      },
      overrides,
    ),
    safeQueryAll(
      db,
      'finance_cash_transactions',
      '',
      [],
      {
        maxRows: 60000,
        deadlineMs,
        keysetBaseSql: "SELECT id, code, transaction_type, source, source_account_id, source_document, amount, transaction_date, status, note, journal_lines_json FROM finance_cash_transactions WHERE status <> 'Đã hủy'",
        keysetIdColumn: 'id',
        countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE status <> 'Đã hủy'",
      },
      overrides,
    ),
    safeCollectionAll(db, 'finance_internal_transfers', { deadlineMs }, overrides),
  ]);

  const errors = [accRes, stmtRes, cashRes, transferRes].filter((r) => !r.ok).map((r) => ({ source: r.sourceName, error: r.error }));
  const normQ = normalizeVnText(query);
  const accounts = accRes.rows.map((a) => ({
    ...a,
    plainAccountNumber: tryDecryptSafe(a.account_number, 'finance'),
    intermediaryConfig: safeJsonParse(a.intermediary_config_json, {}),
  })).filter((a) => {
    if (bankAccountId && a.id !== bankAccountId) return false;
    if (normQ && !normalizeVnText(`${a.bank_name} ${a.plainAccountNumber} ${a.provider}`).includes(normQ)) return false;
    return true;
  });

  const results = [];
  for (const acc of accounts) {
    const openingBalance = Math.round(Number(acc.opening_balance || 0));
    const accStmts = stmtRes.rows
      .filter((s) => (
        s.bank_account_id === acc.id
        || (!s.bank_account_id && acc.plainAccountNumber && s.account_number === acc.plainAccountNumber)
      ))
      .sort((a, b) => String(a.transaction_date || '').localeCompare(String(b.transaction_date || '')));
    for (const w of statementWithdrawals(transferRes.rows, acc.id, accStmts)) {
      accStmts.push({ transaction_date: w.withdrawnAt, transfer_type: 'out', amount: w.amount,
        raw_json: { fee: w.fee, feeAlreadyDeducted: true } });
    }
    const accCash = cashRes.rows.filter((c) => c.source_account_id === acc.id);

    // Separate transactions before range vs within range for exact running opening balance
    let openingAtPeriodStart = openingBalance;
    let periodIn = 0;
    let periodOut = 0;
    let explicitDeductedFee = 0;
    let explicitUnpostedFee = 0;
    let lastReportedStatementClosing = null;

    for (const s of accStmts) {
      const raw = safeJsonParse(s.raw_json, {});
      // Skip failed/reversed external transactions cleanly
      if (/failed|error|cancelled|reversed|that bai|da huy/i.test(String(raw.status || s.reconcile_status || ''))) continue;

      const d = String(s.transaction_date || '').slice(0, 10);
      const amt = Math.round(Math.abs(Number(s.amount || 0)));
      const feeAmt = Math.round(Math.abs(Number(raw.fee ?? raw.withdrawFee ?? raw.feeAmount ?? 0)));
      const feeAlreadyDeducted = raw.feeAlreadyDeducted === true || raw.feeIncluded === true || raw.isNetAmount === true;

      if (range.isFiltered && range.dateFrom && d && d < range.dateFrom) {
        if (s.transfer_type === 'in') openingAtPeriodStart += amt;
        else openingAtPeriodStart -= amt;
        if (feeAmt > 0 && !feeAlreadyDeducted) openingAtPeriodStart -= feeAmt;
        continue;
      }
      if (!inDateRange(d, range)) continue;

      if (s.transfer_type === 'in') periodIn += amt;
      else periodOut += amt;

      if (feeAmt > 0) {
        if (feeAlreadyDeducted) explicitDeductedFee += feeAmt;
        else explicitUnpostedFee += feeAmt;
      }
      if (raw.closingBalance !== undefined && raw.closingBalance !== null && Number.isFinite(Number(raw.closingBalance))) {
        lastReportedStatementClosing = Math.round(Number(raw.closingBalance));
      } else if (raw.balanceAfter !== undefined && raw.balanceAfter !== null && Number.isFinite(Number(raw.balanceAfter))) {
        lastReportedStatementClosing = Math.round(Number(raw.balanceAfter));
      }
    }

    // Book (Sổ Thu chi) closing balance for same account and period
    let bookOpeningAtStart = openingBalance;
    let bookIn = 0;
    let bookOut = 0;
    for (const c of accCash) {
      const d = String(c.transaction_date || '').slice(0, 10);
      const amt = Math.round(Math.abs(Number(c.amount || 0)));
      if (range.isFiltered && range.dateFrom && d && d < range.dateFrom) {
        if (c.transaction_type === 'Thu') bookOpeningAtStart += amt;
        else bookOpeningAtStart -= amt;
        continue;
      }
      if (!inDateRange(d, range)) continue;
      if (c.transaction_type === 'Thu') bookIn += amt;
      else bookOut += amt;
    }

    // Exact formula: opening + in - out - unpostedFee = expectedClosing (NEVER invents fees or adjustment entries!)
    const statementExpectedClosing = openingAtPeriodStart + periodIn - periodOut - explicitUnpostedFee;
    const bookClosing = bookOpeningAtStart + bookIn - bookOut;
    const variance = statementExpectedClosing - bookClosing;
    const reportedClosingVariance = lastReportedStatementClosing !== null
      ? (lastReportedStatementClosing - statementExpectedClosing)
      : null;

    // Explicit reconciliation hypothesis diagnosis (e.g. -575đ vs 0đ reported closing -> report 575đ reconciliation gap, never invent offset!)
    let reconciliationDiagnosis = 'Số dư sao kê và sổ thu chi khớp chính xác.';
    let needsReconciliation = false;
    if (reportedClosingVariance !== null && reportedClosingVariance !== 0) {
      needsReconciliation = true;
      reconciliationDiagnosis = `Tính từ số dư đầu kỳ (${openingAtPeriodStart.toLocaleString('vi-VN')} đ) + vào (${periodIn.toLocaleString('vi-VN')} đ) - ra (${periodOut.toLocaleString('vi-VN')} đ) - phí chưa trừ (${explicitUnpostedFee.toLocaleString('vi-VN')} đ) ra ${statementExpectedClosing.toLocaleString('vi-VN')} đ, nhưng sao kê cuối kỳ báo ${lastReportedStatementClosing.toLocaleString('vi-VN')} đ -> cần đối chiếu chênh lệch ${Math.abs(reportedClosingVariance).toLocaleString('vi-VN')} đ (có thể do số dư đầu kỳ trước đó hoặc phí đã trừ trong giao dịch, tuyệt đối không tự tạo khoản bù).`;
    } else if (statementExpectedClosing < 0) {
      needsReconciliation = true;
      reconciliationDiagnosis = `Số dư tính toán bị âm ${statementExpectedClosing.toLocaleString('vi-VN')} đ (chênh ${Math.abs(statementExpectedClosing).toLocaleString('vi-VN')} đ so với mốc 0 đ). Cần kiểm tra số dư đầu kỳ trước khi rút hoặc phí đã bao gồm trong số tiền rút; không tự tạo bút toán bù.`;
    } else if (variance !== 0) {
      needsReconciliation = true;
      reconciliationDiagnosis = 'Có chênh lệch giữa sao kê và sổ thu chi (cần đối chiếu giao dịch chưa ghi sổ hoặc phí đã/chưa ghi nhận, không tự gán chênh lệch thành phí).';
    }

    const maskedAccountNo = acc.plainAccountNumber
      ? (acc.plainAccountNumber.length > 4 ? `****${acc.plainAccountNumber.slice(-4)}` : acc.plainAccountNumber)
      : '(ẩn)';

    results.push({
      bankAccountId: acc.id,
      bankName: acc.bank_name,
      accountNumber: maskedAccountNo,
      ledgerAccountCode: acc.ledger_account_code || '112',
      provider: acc.provider || 'manual',
      openingBalanceInitial: openingBalance,
      openingAtPeriodStart,
      statementInVnd: periodIn,
      statementOutVnd: periodOut,
      explicitDeductedFeeVnd: explicitDeductedFee,
      explicitUnpostedFeeVnd: explicitUnpostedFee,
      statementExpectedClosingVnd: statementExpectedClosing,
      reportedStatementClosingVnd: lastReportedStatementClosing,
      reportedClosingVarianceVnd: reportedClosingVariance,
      bookInVnd: bookIn,
      bookOutVnd: bookOut,
      bookClosingVnd: bookClosing,
      varianceVnd: variance,
      isBalanced: !needsReconciliation && variance === 0,
      needsReconciliation,
      formula: 'Số dư đầu kỳ + Tiền vào - Tiền ra - Phí chưa trừ = Số dư cuối kỳ',
      note: reconciliationDiagnosis,
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    periodApplied: range,
    errors,
    truncated: stmtRes.truncated || cashRes.truncated || transferRes.truncated,
    accountCount: results.length,
    accounts: results,
    totalVarianceVnd: results.reduce((s, r) => s + r.varianceVnd, 0),
  };
}

// =========================================================================
// 3. 14-GROUP PROACTIVE WORKSPACE REVIEW ENGINE (erp_review_workspace)
// =========================================================================

// Match withAdjustmentCredit in the document API. Credit documents never create their own debt.
function reviewBalance(row) {
  return Number(row.amount || 0) - Number(row.paid_amount || 0) - Number(row.adjustment_credit || 0);
}

export async function runWorkspaceReview(db, {
  actor,
  groups = null,
  excludeGroups = [],
  dateFrom = '',
  dateTo = '',
  periodPreset = '',
  companyId = '',
  branchId = '',
  strictCompanyIsolation = false,
  limitPerGroup = 15,
  pageSize = 5,
  timeBudgetMs = 15000,
  now = new Date(),
  overrides = null,
} = {}) {
  const startedMs = Date.now();
  const deadlineMs = timeBudgetMs > 0 ? startedMs + Number(timeBudgetMs) : 0;
  const checkedAt = now.toISOString();
  const today = todayVietnamDate(now);
  const range = resolveVietnamDateRange({ dateFrom, dateTo, periodPreset, now });
  const excludeSet = new Set(Array.isArray(excludeGroups) ? excludeGroups : []);
  const requestedSet = Array.isArray(groups) && groups.length > 0 ? new Set(groups) : null;
  const targetMetas = VICO_REVIEW_GROUPS.filter((g) => {
    if (excludeSet.has(g.key)) return false;
    if (requestedSet && !requestedSet.has(g.key)) return false;
    return true;
  });

  const isAdmin = String(actor?.role || '').trim().toUpperCase() === 'ADMIN';
  const effectiveCompanyId = String(companyId || actor?.companyId || '').trim();
  const effectiveBranchId = String(branchId || actor?.branchId || '').trim();
  const maxItemsPerGroup = Math.max(1, Math.min(100, Math.floor(Number(limitPerGroup) || 15)));
  const topPageSize = Math.max(1, Math.min(50, Math.floor(Number(pageSize) || 5)));
  const reviewId = `rev-${crypto.randomUUID().slice(0, 12)}`;
  const scopeSignature = computeActorScopeSignature(actor, { companyId: effectiveCompanyId, branchId: effectiveBranchId });
  const colOpts = {
    maxRows: 60000,
    batchSize: 2000,
    deadlineMs,
    companyId: effectiveCompanyId,
    branchId: effectiveBranchId,
    strictCompanyIsolation,
  };

  const resolveRoute = (adminRoute, employeeRoute = '') => {
    if (isAdmin) return adminRoute;
    return employeeRoute || adminRoute;
  };

  const computePriorityScore = ({ severity, amountVnd, confidence, ruleId, date }) => {
    let score = severity === 'urgent' ? 1000 : severity === 'missing' ? 500 : 200;
    if (/GL_UNBALANCED|PERIOD_LOCK|EINV_ERROR|INV_NEGATIVE|INV_BALANCE_MISMATCH|HR_RESIGNED_ACTIVE|BANK_BALANCE_VARIANCE/.test(String(ruleId || ''))) {
      score += 250;
    }
    if (confidence === 'high') score += 40;
    else if (confidence === 'medium') score += 15;
    if (amountVnd !== null && amountVnd !== undefined && Number.isFinite(Number(amountVnd))) {
      const absAmt = Math.abs(Number(amountVnd));
      score += Math.min(200, Math.round(Math.log10(absAmt + 1) * 20));
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today) {
      const od = daysBetweenIso(date, today);
      if (od && od > 0) score += Math.min(120, od);
    }
    return score;
  };

  const makeFinding = ({
    id,
    ruleId = '',
    group,
    severity = 'missing',
    confidence = 'high',
    title,
    refCode = '',
    relatedCodes = null,
    date = '',
    amountVnd = null,
    currency = 'VND',
    source = '',
    expectedValue = null,
    actualValue = null,
    varianceValue = null,
    calculationFormula = '',
    reason = '',
    action = '',
    route = '',
    draftAction = null,
    evidence = null,
    documentCount = 1,
  }) => {
    const cleanRef = sanitizeUntrustedText(refCode, 80);
    const cleanRule = ruleId || `${group.toUpperCase()}_RULE`;
    const stableId = id || `${group}:${cleanRule}:${normalizeVnText(cleanRef || title).slice(0, 40)}`;
    const cleanDate = String(date || '').slice(0, 10);
    const cleanAmt = amountVnd === null || amountVnd === undefined ? null : Math.round(Number(amountVnd) || 0);
    const cleanRelated = Array.isArray(relatedCodes)
      ? relatedCodes.map((c) => sanitizeUntrustedText(c, 60)).filter(Boolean)
      : (cleanRef ? [cleanRef] : []);
    return {
      id: stableId,
      ruleId: cleanRule,
      group,
      severity,
      confidence,
      priorityScore: computePriorityScore({ severity, amountVnd: cleanAmt, confidence, ruleId: cleanRule, date: cleanDate }),
      title: sanitizeUntrustedText(title, 200),
      refCode: cleanRef,
      relatedCodes: cleanRelated,
      documentCount: Math.max(1, Number(documentCount) || cleanRelated.length || 1),
      date: cleanDate,
      amountVnd: cleanAmt,
      currency: String(currency || 'VND').toUpperCase(),
      source,
      expectedValue,
      actualValue,
      varianceValue,
      calculationFormula: sanitizeUntrustedText(calculationFormula, 220),
      reason: sanitizeUntrustedText(reason, 260),
      action: sanitizeUntrustedText(action, 200),
      route,
      ...(draftAction ? { draftAction } : {}),
      evidence: evidence || {
        sources: source ? source.split(/\s*(?:vs|\+|,)\s*/).filter(Boolean) : [],
        relatedCodes: cleanRelated,
        expectedValue,
        actualValue,
        varianceValue,
        calculationFormula: sanitizeUntrustedText(calculationFormula, 220),
        uncertainties: confidence === 'low' || severity === 'suspect' ? [sanitizeUntrustedText(reason, 220)] : [],
      },
    };
  };

  async function runOneGroup(meta) {
    const groupRoute = resolveRoute(meta.route, meta.employeeRoute);
    if (!canActorAccessGroup(actor, meta)) {
      return {
        key: meta.key,
        label: meta.label,
        route: groupRoute,
        status: VICO_REVIEW_STATUS.FORBIDDEN,
        statusLabel: 'Thiếu quyền truy cập',
        checkedRecords: 0,
        totalRecords: 0,
        remainingRecords: 0,
        truncated: false,
        partialReasons: [],
        periodSupported: true,
        sourcesSucceeded: 0,
        sourcesFailed: 0,
        errors: [],
        findingCount: 0,
        urgentCount: 0,
        missingCount: 0,
        suspectCount: 0,
        returnedFindingCount: 0,
        hasMore: false,
        findings: [],
        _allFindings: [],
        summary: 'Tài khoản hiện tại không có quyền xem dữ liệu phân hệ này.',
      };
    }

    const findings = [];
    const errors = [];
    const partialReasons = [];
    let checkedRecords = 0;
    let totalRecords = 0;
    let remainingRecords = 0;
    let truncated = false;
    let hasAnySourceData = false;
    let sourcesSucceeded = 0;
    let sourcesFailed = 0;
    let periodSupported = true;

    const track = (res) => {
      if (!res || !res.ok) {
        sourcesFailed += 1;
        errors.push({ source: res?.sourceName || 'unknown', error: res?.error || 'Lỗi đọc nguồn' });
        return false;
      }
      sourcesSucceeded += 1;
      checkedRecords += Number(res.returnedCount || 0);
      totalRecords += Number(res.totalCount || 0);
      remainingRecords += Number(res.remainingCount || 0);
      if (res.truncated) {
        truncated = true;
        if (res.partialReason) partialReasons.push(`${res.sourceName}:${res.partialReason}`);
      }
      if (Array.isArray(res.decodeErrors) && res.decodeErrors.length > 0) {
        truncated = true;
        errors.push({ source: res.sourceName, error: `Lỗi giải mã ${res.decodeErrors.length} bản ghi JSON (${res.decodeErrors[0]?.recordKey || ''})` });
      }
      if (Number(res.totalCount || 0) > 0 || Number(res.returnedCount || 0) > 0) hasAnySourceData = true;
      return true;
    };

    // ------------------------------------------------------------------
    // GROUP 1: ASSETS & TOOLS
    // ------------------------------------------------------------------
    if (meta.key === 'assets') {
      const [assetRes, depRes, allocRes, dispRes] = await Promise.all([
        safeCollectionAll(db, 'asset_items', colOpts, overrides),
        safeCollectionAll(db, 'asset_depreciations', colOpts, overrides),
        safeCollectionAll(db, 'asset_allocations', colOpts, overrides),
        safeCollectionAll(db, 'asset_disposals', colOpts, overrides),
      ]);
      track(assetRes); track(depRes); track(allocRes); track(dispRes);

      if (isAdmin) {
        const candReport = await findAssetCandidatesFromFinance(db, {
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
          includeAllOutflows: false,
          companyId: effectiveCompanyId,
          branchId: effectiveBranchId,
          strictCompanyIsolation,
          deadlineMs,
          overrides,
        });
        for (const e of candReport.sourceErrors) {
          sourcesFailed += 1;
          errors.push(e);
        }
        if (candReport.truncatedSources.length > 0) {
          truncated = true;
          for (const ts of candReport.truncatedSources) {
            remainingRecords += Number(ts.remainingCount || 0);
            partialReasons.push(`${ts.source}:${ts.partialReason || 'truncated'}`);
          }
        }
        if (candReport.summary.rawRecordsScanned > 0) hasAnySourceData = true;
        checkedRecords += candReport.summary.rawRecordsScanned;
        totalRecords += candReport.summary.rawRecordsScanned;

        // Collect ALL asset candidates (NO pre-slicing so totals & severe items are never dropped!)
        for (const c of candReport.recommendedAssetCandidates) {
          const isAmbiguous = c.confidence !== 'high';
          findings.push(makeFinding({
            id: `asset-cand-${c.voucherCodes[0] || c.date}-${c.amount}`,
            ruleId: 'ASSET_UNRECORDED_INTERNAL',
            group: meta.key,
            severity: c.amount >= 30_000_000 ? 'urgent' : (isAmbiguous ? 'suspect' : 'missing'),
            confidence: c.confidence || 'medium',
            title: `Khoản mua thiết bị chưa lập thẻ tài sản: ${c.suggestedName}`,
            refCode: c.voucherCodes.join(', '),
            relatedCodes: c.voucherCodes,
            date: c.date,
            amountVnd: c.amount,
            source: c.linkedSources.join(' + '),
            expectedValue: `1 thẻ ${c.suggestedAssetClass} (${c.amount.toLocaleString('vi-VN')} đ)`,
            actualValue: '0 thẻ trong Danh mục Tài sản',
            varianceValue: c.amount,
            reason: c.reason,
            action: isAmbiguous
              ? 'Xác nhận mục đích sử dụng (dùng nội bộ hay hàng bán lại/thuê) trước khi tạo nháp thẻ tài sản.'
              : `Mở mẫu tạo nháp ${c.suggestedAssetClass} để rà soát và xác nhận lưu vào Danh mục Tài sản.`,
            route: '/admin/assets/list',
            draftAction: {
              kind: 'asset',
              label: 'Tạo nháp thẻ tài sản',
              prefill: {
                name: c.suggestedName,
                assetClass: c.suggestedAssetClass,
                purchaseDate: c.date,
                originalPrice: c.amount,
                purchaseVoucherCode: c.voucherCodes[0] || '',
                supplierName: c.counterparty || '',
                sourceIds: {
                  cashVoucherId: c.cashVoucherId || '',
                  bankTxId: c.bankTxId || '',
                  purchaseDocumentId: c.purchaseDocumentId || '',
                  inputEInvoiceId: c.inputEInvoiceId || '',
                },
              },
            },
          }));
        }
      }

      const serialMap = new Map();
      const depByAssetKey = new Set(depRes.rows.map((d) => d.assetKey || d.assetCode));
      const disposedCodes = new Set(dispRes.rows.map((d) => d.assetCode || d.assetKey).filter(Boolean));
      const scopedAssets = assetRes.rows.filter((a) => isAdmin || a.assignedToId === actor?.id);

      for (const a of scopedAssets) {
        const sn = String(a.serialNumber || '').trim().toUpperCase();
        if (sn) {
          if (serialMap.has(sn)) {
            findings.push(makeFinding({
              id: `asset-dup-sn-${sn}`,
              ruleId: 'ASSET_DUPLICATE_SERIAL',
              group: meta.key,
              severity: 'suspect',
              confidence: 'high',
              title: `Trùng số serial tài sản ${sn}: ${a.code} và ${serialMap.get(sn)}`,
              refCode: a.code,
              relatedCodes: [a.code, serialMap.get(sn)],
              date: a.purchaseDate,
              amountVnd: Number(a.originalPrice || a.originalCost || 0),
              source: 'asset_items',
              expectedValue: '1 serial duy nhất / thẻ tài sản',
              actualValue: `Trùng trên ${a.code} và ${serialMap.get(sn)}`,
              reason: 'Hai thẻ tài sản khác nhau trong cùng phạm vi đang dùng chung một số serial.',
              action: 'Đối chiếu số serial thực tế và gộp hoặc sửa thẻ bị trùng.',
              route: resolveRoute('/admin/assets/list', '/employee/assets'),
            }));
          } else {
            serialMap.set(sn, a.code || a.key);
          }
        }
        const orig = Number(a.originalPrice || a.originalCost || 0);
        if (orig >= 30_000_000 && a.status === 'Đang sử dụng' && !depByAssetKey.has(a.key) && !depByAssetKey.has(a.code)) {
          findings.push(makeFinding({
            id: `asset-no-dep-${a.code || a.key}`,
            ruleId: 'ASSET_MISSING_DEPRECIATION',
            group: meta.key,
            severity: 'missing',
            confidence: 'high',
            title: `TSCĐ chưa thiết lập lịch khấu hao: ${a.code} - ${a.name}`,
            refCode: a.code,
            date: a.purchaseDate,
            amountVnd: orig,
            source: 'asset_items vs asset_depreciations',
            expectedValue: 'Có thẻ khấu hao đang hoạt động (TT 45/2013 >= 30M)',
            actualValue: 'Chưa có lịch khấu hao',
            reason: 'Tài sản nguyên giá từ 30 triệu đồng đang sử dụng nhưng chưa có thẻ khấu hao.',
            action: 'Mở Khấu hao TSCĐ và thiết lập kỳ trích khấu hao.',
            route: '/admin/assets/depreciation',
          }));
        }
      }

      for (const al of allocRes.rows) {
        if (!isAdmin && al.employeeId !== actor?.id) continue;
        if (/đang sử dụng|đã cấp/i.test(String(al.status || '')) && !al.employeeId && !al.recipientId && !al.departmentId && !al.department) {
          findings.push(makeFinding({
            id: `asset-alloc-no-owner-${al.code || al.key}`,
            ruleId: 'ASSET_ALLOCATION_MISSING_RECIPIENT',
            group: meta.key,
            severity: 'missing',
            confidence: 'high',
            title: `Phiếu cấp phát tài sản thiếu người hoặc đơn vị nhận: ${al.code || al.assetCode || al.key}`,
            refCode: al.code || al.assetCode || al.key,
            date: al.allocationDate || al.date,
            source: 'asset_allocations',
            reason: 'Phiếu cấp phát đang hiệu lực nhưng chưa gắn mã nhân sự hoặc bộ phận quản lý.',
            action: 'Cập nhật đúng mã nhân viên hoặc đơn vị sử dụng trên phiếu cấp phát.',
            route: resolveRoute('/admin/assets/allocation', '/employee/assets'),
          }));
        }
      }

      for (const d of depRes.rows) {
        if ((disposedCodes.has(d.assetCode) || disposedCodes.has(d.assetKey)) && /đang trích/i.test(String(d.status || ''))) {
          findings.push(makeFinding({
            id: `asset-disp-dep-${d.assetCode || d.key}`,
            ruleId: 'ASSET_DISPOSED_STILL_DEPRECIATING',
            group: meta.key,
            severity: 'urgent',
            confidence: 'high',
            title: `Tài sản đã thanh lý nhưng vẫn ở trạng thái đang trích khấu hao: ${d.assetCode}`,
            refCode: d.assetCode,
            amountVnd: Number(d.monthlyDeprec || 0),
            source: 'asset_disposals vs asset_depreciations',
            expectedValue: 'Trạng thái Đã dừng khấu hao',
            actualValue: d.status || 'Đang trích',
            reason: 'Đã có hồ sơ thanh lý/hủy nhưng hồ sơ khấu hao chưa dừng.',
            action: 'Dừng trích khấu hao ngay để tránh hạch toán thừa chi phí.',
            route: '/admin/assets/depreciation',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 2: INVENTORY (opening + in - out vs closing + negative + transfers + stocktakes)
    // ------------------------------------------------------------------
    else if (meta.key === 'inventory') {
      const [invRes, txRes, trfRes, stocktakeRes] = await Promise.all([
        safeCollectionAll(db, 'finance_inventory', colOpts, overrides),
        safeCollectionAll(db, 'finance_inventory_transactions', colOpts, overrides),
        safeCollectionAll(db, 'finance_warehouse_transfers', colOpts, overrides),
        safeCollectionAll(db, 'finance_stocktakes', colOpts, overrides),
      ]);
      track(invRes); track(txRes); track(trfRes); track(stocktakeRes);

      // Reconcile movement ledger per SKU (supports real tx.lines[] from POST /finance/inventory/transactions AND flat tx records!)
      const ledgerBySku = new Map();
      const applyMovementLine = (skuRaw, typeRaw, qtyRaw, txCode, convFactor = 1, lineObj = null) => {
        const sku = String(skuRaw || '').trim();
        if (!sku) return;
        const typeStr = normalizeVnText(typeRaw || '');
        // Internal warehouse transfer preserves total stock across company (in == out)
        if (/(dieu chuyen|transfer)/.test(typeStr)) return;
        const rec = ledgerBySku.get(sku) || { inQty: 0, outQty: 0, txCodes: [], txCount: 0 };
        if (/(kiem ke|stocktake)/.test(typeStr)) {
          const diff = Number(lineObj?.difference ?? 0);
          if (diff > 0) rec.inQty += diff;
          else if (diff < 0) rec.outQty += Math.abs(diff);
        } else {
          const qty = Math.abs(Number(qtyRaw || 0)) * (Number(convFactor) || 1);
          const isOut = /(xuat|out|ban|giao hang|tra hang mua|purchase_return|issue|sale)/.test(typeStr)
            && !/(nhap|in\b|tra hang ban|sales_return|receipt)/.test(typeStr);
          if (isOut) rec.outQty += qty;
          else rec.inQty += qty;
        }
        rec.txCount += 1;
        if (txCode) rec.txCodes.push(String(txCode));
        ledgerBySku.set(sku, rec);
      };

      for (const tx of txRes.rows) {
        if (/hủy|cancel|đảo|revers/i.test(String(tx.status || ''))) continue;
        if (/đang chuyển|in_transit/i.test(String(tx.status || ''))) continue;
        const txDate = String(tx.transactionDate || tx.date || tx._createdAt || '').slice(0, 10);
        if (range.isFiltered && range.dateTo && txDate && txDate > range.dateTo) continue;
        const txCode = tx.transactionCode || tx.code || tx.voucherCode || tx.key || '';
        if (Array.isArray(tx.lines) && tx.lines.length > 0) {
          for (const line of tx.lines) {
            applyMovementLine(
              line.sku || line.itemCode || line.itemKey,
              `${line.operation || tx.type || ''} ${line.direction || ''} ${tx.reason || ''}`,
              line.quantity,
              txCode,
              line.uomFactor || line.conversionRate || 1,
              line,
            );
          }
        } else {
          applyMovementLine(
            tx.sku || tx.itemCode || tx.itemKey,
            `${tx.type || ''} ${tx.direction || ''} ${tx.subtype || ''}`,
            tx.quantity,
            txCode,
            tx.uomFactor || tx.conversionRate || 1,
            tx,
          );
        }
      }

      for (const item of invRes.rows) {
        const isService = /dịch vụ|service/i.test(`${item.itemType || ''} ${item.categoryType || ''} ${item.category || ''} ${item.unit || ''}`);
        if (isService) continue;
        const sku = String(item.sku || item.code || item.key || '').trim();
        const qty = Number(item.quantity ?? item.stockQty ?? 0);
        const minQty = Number(item.minStock ?? item.reorderLevel ?? item.minQty ?? 0);
        const openingQty = Number(item.openingQuantity ?? item.openingQty ?? 0);

        if (qty < 0) {
          findings.push(makeFinding({
            id: `inv-neg-${sku}`,
            ruleId: 'INV_NEGATIVE_STOCK',
            group: meta.key,
            severity: 'urgent',
            confidence: 'high',
            title: `Tồn kho âm: ${sku} - ${item.name} (${qty} ${item.unit || ''})`,
            refCode: sku,
            source: 'finance_inventory',
            expectedValue: '>= 0',
            actualValue: qty,
            varianceValue: qty,
            reason: 'Số lượng tồn kho nhỏ hơn 0 gây sai giá vốn xuất kho.',
            action: 'Kiểm tra phiếu nhập/xuất thiếu hoặc đảo thứ tự ngày chứng từ.',
            route: '/admin/finance/inventory/import',
          }));
        } else if (minQty > 0 && qty <= minQty) {
          findings.push(makeFinding({
            id: `inv-low-${sku}`,
            ruleId: 'INV_BELOW_MIN_STOCK',
            group: meta.key,
            severity: 'missing',
            confidence: 'high',
            title: `Tồn kho dưới định mức tối thiểu: ${sku} (${qty}/${minQty})`,
            refCode: sku,
            source: 'finance_inventory',
            expectedValue: `> ${minQty}`,
            actualValue: qty,
            varianceValue: qty - minQty,
            reason: `Số tồn hiện tại (${qty}) chạm hoặc thấp hơn định mức (${minQty}).`,
            action: 'Lập đề nghị mua hàng bổ sung tồn kho.',
            route: '/admin/finance/inventory/catalog',
          }));
        }

        // Exact opening + in - out reconciliation against book stock!
        const mov = ledgerBySku.get(sku);
        if (mov && mov.txCount > 0) {
          const expectedQty = Number((openingQty + mov.inQty - mov.outQty).toFixed(4));
          const diffQty = Number((qty - expectedQty).toFixed(4));
          if (Math.abs(diffQty) > 0.0001) {
            findings.push(makeFinding({
              id: `inv-mismatch-${sku}`,
              ruleId: 'INV_BALANCE_MISMATCH',
              group: meta.key,
              severity: 'urgent',
              confidence: 'high',
              title: `Lệch tồn kho sổ với phát sinh nhập xuất: ${sku} - ${item.name} (sổ ghi ${qty}, kỳ vọng ${expectedQty}, lệch ${diffQty > 0 ? `+${diffQty}` : diffQty})`,
              refCode: sku,
              relatedCodes: [sku, ...mov.txCodes.slice(0, 8)],
              documentCount: mov.txCount,
              source: 'finance_inventory vs finance_inventory_transactions',
              expectedValue: expectedQty,
              actualValue: qty,
              varianceValue: diffQty,
              calculationFormula: `Đầu kỳ (${openingQty}) + Nhập (${mov.inQty}) - Xuất (${mov.outQty}) = ${expectedQty}; Sổ kho đang ghi ${qty} (lệch ${diffQty})`,
              reason: `Tính theo chứng từ nhập xuất phải tồn ${expectedQty} ${item.unit || ''}, nhưng sổ kho đang ghi ${qty} (${diffQty < 0 ? `thiếu ${Math.abs(diffQty)}` : `thừa ${diffQty}`}).`,
              action: 'Đối chiếu phiếu nhập, xuất, trả hàng và tính lại tồn kho cho mã hàng này.',
              route: `/admin/finance/inventory/import?sku=${encodeURIComponent(sku)}`,
            }));
          }
        }
      }

      for (const trf of trfRes.rows) {
        if (/đang chuyển|chờ nhận|in_transit|pending/i.test(String(trf.status || ''))) {
          const isOld = trf.expectedDate ? isOverdueInVietnam(trf.expectedDate, now) : false;
          findings.push(makeFinding({
            id: `inv-trf-${trf.code || trf.key}`,
            ruleId: 'INV_TRANSFER_PENDING',
            group: meta.key,
            severity: isOld ? 'urgent' : 'missing',
            confidence: 'high',
            title: `Phiếu chuyển kho chưa xác nhận nhận hàng: ${trf.code || trf.key}`,
            refCode: trf.code || trf.key,
            date: trf.transferDate || trf.date,
            source: 'finance_warehouse_transfers',
            reason: 'Hàng đã xuất kho nguồn nhưng kho đích chưa xác nhận nhập.',
            action: 'Xác nhận nhập kho đích hoặc hủy phiếu chuyển nếu không phát sinh.',
            route: '/admin/finance/inventory/import',
          }));
        }
      }

      for (const st of stocktakeRes.rows) {
        const variance = Number(st.varianceValue || st.varianceQty || 0);
        if (variance !== 0 && !/đã xử lý|hoàn tất/i.test(String(st.status || ''))) {
          findings.push(makeFinding({
            id: `inv-st-${st.code || st.key}`,
            ruleId: 'INV_STOCKTAKE_UNRESOLVED',
            group: meta.key,
            severity: 'suspect',
            confidence: 'high',
            title: `Biên bản kiểm kê kho có chênh lệch chưa xử lý: ${st.code || st.key}`,
            refCode: st.code || st.key,
            date: st.auditDate || st.date,
            amountVnd: Number(st.varianceValue || 0),
            source: 'finance_stocktakes',
            varianceValue: variance,
            reason: 'Chênh lệch kiểm kê cần hạch toán xử lý qua TK 1381/3381.',
            action: 'Mở Kiểm kê kho để lập bút toán điều chỉnh thừa/thiếu.',
            route: '/admin/finance/inventory/import',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 3: PURCHASING (PR, 151 GIT, GRNI pending, missing invoice, dup invoice, overdue AP)
    // ------------------------------------------------------------------
    else if (meta.key === 'purchasing') {
      const [prRes, docRes, gitRes, grniRes, inInvRes, termsRes] = await Promise.all([
        safeCollectionAll(db, 'finance_purchase_requests', colOpts, overrides),
        safeQueryAll(
          db,
          'finance_documents:purchase',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: "SELECT id, code, subtype, partner_name, description, amount, paid_amount, COALESCE((SELECT SUM(adj.amount) FROM finance_documents adj WHERE adj.adjusts_document_id = finance_documents.id AND adj.status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp')), 0) AS adjustment_credit, document_date, due_date, status, tax_code FROM finance_documents WHERE document_type = 'purchase' AND status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND adjusts_document_id IS NULL AND subtype <> 'Báo giá'",
            keysetIdColumn: 'id',
            countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'purchase' AND status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND adjusts_document_id IS NULL AND subtype <> 'Báo giá'",
          },
          overrides,
        ),
        safeCollectionAll(db, 'finance_goods_in_transit', colOpts, overrides),
        safeCollectionAll(db, 'finance_grni_accruals', colOpts, overrides),
        safeQueryAll(
          db,
          'finance_input_einvoices',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: "SELECT id, invoice_series, invoice_number, seller_name, seller_tax_code, invoice_date, total_amount, status FROM finance_input_einvoices WHERE status <> 'cancelled'",
            keysetIdColumn: 'id',
            countSql: "SELECT COUNT(*) AS cnt FROM finance_input_einvoices WHERE status <> 'cancelled'",
          },
          overrides,
        ),
        safeCollectionAll(db, 'finance_document_terms', colOpts, overrides),
      ]);
      track(prRes); track(docRes); track(gitRes); track(grniRes); track(inInvRes); track(termsRes);

      for (const pr of prRes.rows) {
        if (!inDateRange(pr.requestDate, range)) continue;
        if (/chờ xác định|chờ duyệt|pending/i.test(String(pr.status || ''))) {
          findings.push(makeFinding({
            id: `pr-pend-${pr.requestNumber || pr.key}`,
            ruleId: 'PUR_REQUEST_PENDING',
            group: meta.key,
            severity: 'missing',
            title: `Đề nghị mua sắm chờ xử lý: ${pr.requestNumber || pr.key} (${pr.departmentName || ''})`,
            refCode: pr.requestNumber || pr.key,
            date: pr.requestDate,
            amountVnd: Number(pr.estimatedTotal || 0),
            source: 'finance_purchase_requests',
            reason: `Trạng thái hiện tại: ${pr.status}. Hạn giao: ${pr.deliveryDeadline || 'chưa ghi'}.`,
            action: 'Xác định nhà cung cấp và lập đơn mua hàng.',
            route: '/admin/finance/purchasing/requests',
          }));
        }
      }

      for (const git of gitRes.rows) {
        const remQty = Number(git.remainingQuantity ?? git.quantity ?? 0);
        if (remQty > 0 && !/đã nhập đủ|hoàn tất|received/i.test(String(git.status || ''))) {
          const overdue = isOverdueInVietnam(git.expectedArrivalDate, now);
          findings.push(makeFinding({
            id: `git-151-${git.invoiceNumber || git.key}`,
            ruleId: 'PUR_GOODS_IN_TRANSIT_151',
            group: meta.key,
            severity: overdue ? 'urgent' : 'missing',
            title: `Hàng mua đang đi đường (TK 151) chưa nhập kho đủ: ${git.invoiceNumber || git.key}`,
            refCode: git.invoiceNumber || git.key,
            date: git.expectedArrivalDate || git.invoiceDate,
            amountVnd: Number(git.amountVnd || 0),
            source: 'finance_goods_in_transit',
            reason: overdue ? `Đã quá ngày dự kiến về kho (${git.expectedArrivalDate}).` : `Còn ${remQty} đơn vị đang đi đường.`,
            action: 'Kiểm tra tiến độ giao hàng và làm phiếu nhập kho kết chuyển TK 151 sang TK 156.',
            route: '/admin/finance/purchasing/orders',
          }));
        }
      }

      // GRNI pending invoice match (Hàng về trước, hóa đơn về sau)
      for (const grni of grniRes.rows) {
        if (!/đã khớp|matched|hoàn tất|đã hủy/i.test(String(grni.status || ''))) {
          findings.push(makeFinding({
            id: `grni-pending-${grni.code || grni.key}`,
            ruleId: 'PUR_GRNI_MISSING_INVOICE',
            group: meta.key,
            severity: 'missing',
            title: `Hàng đã nhập kho nhưng chưa về hóa đơn (GRNI): ${grni.code || grni.receiptCode || grni.key}`,
            refCode: grni.code || grni.receiptCode || grni.key,
            date: grni.receiptDate || grni.date,
            amountVnd: Number(grni.estimatedAmountVnd || grni.provisionalAmount || 0),
            source: 'finance_grni_accruals',
            reason: 'Đang tạm tính giá nhập kho (TK 335/331), cần đối chiếu khi nhận hóa đơn GTGT từ nhà cung cấp.',
            action: 'Theo dõi nhà cung cấp xuất hóa đơn đầu vào và thực hiện khớp hóa đơn GRNI.',
            route: '/admin/finance/purchasing/orders',
          }));
        }
      }

      // Duplicate input invoice detection (same seller + series + number)
      const invDupMap = new Map();
      const termsById = new Map(termsRes.rows.map(t => [t.key, t.terms || {}]));
      const invoiceKeys = new Set();
      const identity = (tax, series, number) => {
        const parts = [tax, series, number].map(x => String(x ?? '').trim().toUpperCase());
        return parts.every(Boolean) ? JSON.stringify(parts) : null;
      };
      for (const inv of inInvRes.rows) {
        const sig = `${normalizeVnText(inv.seller_tax_code || inv.seller_name)}::${normalizeVnText(inv.invoice_series)}::${normalizeVnText(inv.invoice_number)}`;
        if (inv.invoice_number) {
          if (invDupMap.has(sig)) {
            findings.push(makeFinding({
              id: `pur-dup-inv-${inv.invoice_number}-${inv.id.slice(0, 6)}`,
              ruleId: 'PUR_DUPLICATE_INPUT_INVOICE',
              group: meta.key,
              severity: 'urgent',
              title: `Nghi trùng hóa đơn đầu vào số ${inv.invoice_number} (${inv.seller_name || 'NCC'})`,
              refCode: `${inv.invoice_series || ''} ${inv.invoice_number}`.trim(),
              date: inv.invoice_date,
              amountVnd: Number(inv.total_amount || 0),
              source: 'finance_input_einvoices',
              reason: 'Cùng nhà cung cấp, ký hiệu và số hóa đơn xuất hiện nhiều hơn 1 lần.',
              action: 'Kiểm tra và loại bỏ bản ghi hóa đơn đầu vào bị nhập trùng.',
              route: '/admin/finance/purchasing/input-invoices',
            }));
          } else {
            invDupMap.set(sig, inv.id);
          }
        }
        const key = identity(inv.seller_tax_code, inv.invoice_series, inv.invoice_number);
        if (key) invoiceKeys.add(key);
      }

      for (const d of docRes.rows) {
        if (!inDateRange(d.document_date, range)) continue;
        const remaining = Math.max(0, reviewBalance(d));
        if (remaining > 0 && isOverdueInVietnam(d.due_date, now)) {
          findings.push(makeFinding({
            id: `pur-od-${d.code}`,
            ruleId: 'PUR_OVERDUE_PAYABLE',
            group: meta.key,
            severity: 'urgent',
            title: `Chứng từ mua hàng quá hạn thanh toán: ${d.code} - ${d.partner_name}`,
            refCode: d.code,
            date: d.due_date,
            amountVnd: remaining,
            source: 'finance_documents',
            reason: `Hạn thanh toán ${d.due_date}, còn nợ ${remaining.toLocaleString('vi-VN')} đ.`,
            action: 'Đối chiếu công nợ nhà cung cấp và lập lệnh chi thanh toán.',
            route: '/admin/finance/purchasing/orders',
          }));
        }
        // Purchase doc explicitly missing input invoice (not advance/deposit/return)
        const isRegularPurchase = !/return|trả hàng|deposit|đặt cọc|advance|ứng trước/i.test(`${d.subtype || ''} ${d.description || ''}`);
        const noInvoiceFlag = /chưa có hóa đơn|thiếu hóa đơn|missing_invoice|no_invoice/i.test(`${d.status || ''} ${d.subtype || ''} ${d.description || ''}`);
        const terms = termsById.get(d.id);
        const key = identity(d.tax_code, terms?.invoiceSymbol, terms?.invoiceNo);
        const declared = Boolean(String(terms?.invoiceNo || '').trim());
        const matched = key && invoiceKeys.has(key);
        if (isRegularPurchase && !matched && (noInvoiceFlag || declared) && inInvRes.ok
            && termsRes.ok && !inInvRes.truncated && !termsRes.truncated && !termsRes.decodeErrors?.length) {
          findings.push(makeFinding({
            id: `pur-noinv-${d.code}`,
            ruleId: noInvoiceFlag ? 'PUR_MISSING_INPUT_INVOICE' : 'PUR_INVOICE_LINK_REVIEW',
            group: meta.key,
            severity: noInvoiceFlag ? 'missing' : 'suspect',
            confidence: noInvoiceFlag ? 'high' : 'medium',
            title: `Chứng từ mua hàng chưa thấy hóa đơn đầu vào tương ứng: ${d.code} - ${d.partner_name}`,
            refCode: d.code,
            date: d.document_date,
            amountVnd: Number(d.amount || 0),
            source: 'finance_documents vs finance_input_einvoices',
            reason: declared ? 'Chưa đối chiếu được mã số thuế bên bán, ký hiệu và số hóa đơn đã khai trên chứng từ.' : 'Chứng từ mua được đánh dấu chưa có hóa đơn.',
            action: 'Kiểm tra hóa đơn đã nhập và thông tin liên kết trước khi tạo mới để tránh ghi trùng.',
            route: '/admin/finance/purchasing/input-invoices',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 4: SALES
    // ------------------------------------------------------------------
    else if (meta.key === 'sales') {
      const [saleRes, einvRes, internalInvoices] = await Promise.all([
        safeQueryAll(
          db,
          'finance_documents:sale',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: "SELECT id, code, subtype, partner_name, description, amount, paid_amount, COALESCE((SELECT SUM(adj.amount) FROM finance_documents adj WHERE adj.adjusts_document_id = finance_documents.id AND adj.status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp')), 0) AS adjustment_credit, document_date, due_date, status FROM finance_documents WHERE document_type = 'sale' AND status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND adjusts_document_id IS NULL AND subtype <> 'Báo giá'",
            keysetIdColumn: 'id',
            countSql: "SELECT COUNT(*) AS cnt FROM finance_documents WHERE document_type = 'sale' AND status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND adjusts_document_id IS NULL AND subtype <> 'Báo giá'",
          },
          overrides,
        ),
        safeQueryAll(
          db,
          'tax_hub_einvoices:sales_link',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: "SELECT id, invoice_number, reference_code, issued_date, total_amount, status FROM tax_hub_einvoices WHERE status <> 'cancelled'",
            keysetIdColumn: 'id',
            countSql: "SELECT COUNT(*) AS cnt FROM tax_hub_einvoices WHERE status <> 'cancelled'",
          },
          overrides,
        ),
        safeCollectionAll(db, 'finance_einvoices', colOpts, overrides),
      ]);
      track(saleRes); track(einvRes); track(internalInvoices);

      // A reference gap is not evidence of non-payment. No automatic posting.
      if ([saleRes, einvRes, internalInvoices].every(r => r.ok && !r.truncated && !r.decodeErrors?.length)) {
        const ref = value => String(value ?? '').trim().toUpperCase();
        const saleIds = new Set(saleRes.rows.map(s => s.id).filter(Boolean));
        const saleCodes = new Set(saleRes.rows.map(s => ref(s.code)).filter(Boolean));
        const refs = new Set(saleCodes);
        for (const invoice of internalInvoices.rows) {
          if (/hủy|cancel|void/i.test(invoice.status || '')) continue;
          if (invoice.sourceDocumentId ? saleIds.has(invoice.sourceDocumentId) : saleCodes.has(ref(invoice.sourceDocumentCode))) {
            if (ref(invoice.referenceCode)) refs.add(ref(invoice.referenceCode));
          }
        }
        for (const inv of einvRes.rows) {
          if (inv.status !== 'issued' || !inDateRange(inv.issued_date, range) || refs.has(ref(inv.reference_code))) continue;
          findings.push(makeFinding({
            id: 'sale-invoice-link-' + inv.id,
            ruleId: 'SALE_INVOICE_LINK_REVIEW', group: meta.key, severity: 'suspect', confidence: 'medium',
            title: 'Kiểm tra nguồn hóa đơn đầu ra ' + (inv.invoice_number || inv.reference_code || inv.id),
            refCode: inv.invoice_number || inv.reference_code || inv.id, date: inv.issued_date,
            amountVnd: Number(inv.total_amount || 0), source: 'tax_hub_einvoices vs finance_documents',
            reason: 'Chưa tìm thấy liên kết qua mã tham chiếu với chứng từ bán hàng. Có thể là bán trực tiếp, dịch vụ hoặc đơn gộp.',
            action: 'Kiểm tra đơn, POS, bảng kê sàn và công nợ trước khi bổ sung liên kết. Không tự lập phiếu thu chi.',
            route: '/admin/finance/sales/output-invoices',
          }));
        }
      }

      for (const s of saleRes.rows) {
        if (!inDateRange(s.document_date, range)) continue;
        const amt = Number(s.amount || 0);
        const paid = Number(s.paid_amount || 0);
        const rem = reviewBalance(s);
        if (paid > amt) {
          findings.push(makeFinding({
            id: `sale-overpay-${s.code}`,
            ruleId: 'SALE_OVERCOLLECTED',
            group: meta.key,
            severity: 'urgent',
            title: `Thu vượt giá trị chứng từ bán hàng: ${s.code} (${s.partner_name})`,
            refCode: s.code,
            date: s.document_date,
            amountVnd: paid - amt,
            source: 'finance_documents',
            expectedValue: amt,
            actualValue: paid,
            varianceValue: paid - amt,
            reason: `Đã thu ${paid.toLocaleString('vi-VN')} đ trên chứng từ ${amt.toLocaleString('vi-VN')} đ (nghi thu trùng hoặc khách trả thừa).`,
            action: 'Kiểm tra lịch sử thanh toán để hoàn tiền hoặc đối trừ đơn khác.',
            route: '/admin/finance/sales/orders',
          }));
        } else if (rem > 0 && isOverdueInVietnam(s.due_date, now)) {
          findings.push(makeFinding({
            id: `sale-od-${s.code}`,
            ruleId: 'SALE_OVERDUE_RECEIVABLE',
            group: meta.key,
            severity: 'urgent',
            title: `Công nợ bán hàng quá hạn thu: ${s.code} - ${s.partner_name}`,
            refCode: s.code,
            date: s.due_date,
            amountVnd: rem,
            source: 'finance_documents',
            reason: `Quá hạn thanh toán từ ${s.due_date}, còn phải thu ${rem.toLocaleString('vi-VN')} đ.`,
            action: 'Gửi đối chiếu và nhắc nợ khách hàng.',
            route: '/admin/finance/sales/debt',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 5: POS, COD, E-COMMERCE (POS shifts + E-com settlements + COD overdue shipments!)
    // ------------------------------------------------------------------
    else if (meta.key === 'pos_cod_ecom') {
      const [posRes, ecomRes, shipRes] = await Promise.all([
        safeCollectionAll(db, 'finance_pos_shifts', colOpts, overrides),
        safeCollectionAll(db, 'finance_ecommerce_settlements', colOpts, overrides),
        safeCollectionAll(db, 'finance_shipments', colOpts, overrides),
      ]);
      track(posRes); track(ecomRes); track(shipRes);

      for (const sh of posRes.rows) {
        if (!inDateRange(sh.openedAt || sh.shiftDate, range)) continue;
        if (/đang mở|open/i.test(String(sh.status || ''))) {
          findings.push(makeFinding({
            id: `pos-open-${sh.code || sh.key}`,
            ruleId: 'POS_SHIFT_OPEN',
            group: meta.key,
            severity: 'missing',
            title: `Ca bán lẻ POS chưa chốt ca: ${sh.code || sh.key}`,
            refCode: sh.code || sh.key,
            date: String(sh.openedAt || sh.shiftDate || '').slice(0, 10),
            amountVnd: Number(sh.expectedCashVnd || sh.totalSalesVnd || 0),
            source: 'finance_pos_shifts',
            reason: 'Ca POS vẫn đang mở, chưa đối chiếu tiền mặt thực tế và doanh thu.',
            action: 'Thực hiện kiểm két và đóng ca bán hàng.',
            route: '/admin/finance/sales/pos',
          }));
        } else if (Number(sh.varianceVnd || 0) !== 0) {
          findings.push(makeFinding({
            id: `pos-var-${sh.code || sh.key}`,
            ruleId: 'POS_DRAWER_VARIANCE',
            group: meta.key,
            severity: 'urgent',
            title: `Lệch két tiền ca POS ${sh.code || sh.key}: ${Number(sh.varianceVnd).toLocaleString('vi-VN')} đ`,
            refCode: sh.code || sh.key,
            date: String(sh.closedAt || sh.shiftDate || '').slice(0, 10),
            amountVnd: Number(sh.varianceVnd),
            source: 'finance_pos_shifts',
            varianceValue: Number(sh.varianceVnd),
            reason: 'Tiền kiểm két thực tế lệch so với doanh thu thu tiền mặt trong ca.',
            action: 'Kiểm tra lại biên lai hoàn/hủy đơn trong ca.',
            route: '/admin/finance/sales/pos',
          }));
        }
      }

      const seenEcomHash = new Map();
      for (const ec of ecomRes.rows) {
        if (!inDateRange(ec.settlementDate || ec.date, range)) continue;
        if (ec.contentFingerprint) {
          if (seenEcomHash.has(ec.contentFingerprint)) {
            findings.push(makeFinding({
              id: `ecom-dup-${ec.code || ec.key}`,
              ruleId: 'ECOM_DUPLICATE_SETTLEMENT',
              group: meta.key,
              severity: 'urgent',
              title: `Trùng bảng kê đối soát sàn TMĐT: ${ec.code || ec.key} và ${seenEcomHash.get(ec.contentFingerprint)}`,
              refCode: ec.code || ec.key,
              relatedCodes: [ec.code || ec.key, seenEcomHash.get(ec.contentFingerprint)],
              date: ec.settlementDate || ec.date,
              amountVnd: Number(ec.netPayoutVnd || 0),
              source: 'finance_ecommerce_settlements',
              reason: 'Hai bảng kê có cùng dấu vân tay nội dung giao dịch.',
              action: 'Kiểm tra và đảo bỏ bảng kê nhập trùng.',
              route: '/admin/finance/sales/ecommerce',
            }));
          } else {
            seenEcomHash.set(ec.contentFingerprint, ec.code || ec.key);
          }
        }
        if (/chờ đối soát|pending|mismatch/i.test(String(ec.status || ''))) {
          findings.push(makeFinding({
            id: `ecom-${ec.code || ec.key}`,
            ruleId: 'ECOM_SETTLEMENT_PENDING',
            group: meta.key,
            severity: 'missing',
            title: `Bảng kê sàn TMĐT chờ đối soát: ${ec.platform || ''} ${ec.code || ec.key}`,
            refCode: ec.code || ec.key,
            date: ec.settlementDate || ec.date,
            amountVnd: Number(ec.netPayoutVnd || 0),
            source: 'finance_ecommerce_settlements',
            reason: 'Chưa đối khớp tiền sàn thực trả với đơn hàng, phí sàn và voucher.',
            action: 'Đối soát bảng kê sàn và ghi nhận doanh thu + phí bán hàng.',
            route: '/admin/finance/sales/ecommerce',
          }));
        }
      }

      // COD shipments delivered/pending settlement past due date!
      for (const sh of shipRes.rows) {
        const shipDate = String(sh.deliveredDate || sh.shipDate || sh.date || sh._createdAt || '').slice(0, 10);
        if (range.isFiltered && shipDate && !inDateRange(shipDate, range)) continue;
        const codAmt = Number(sh.codAmount || sh.codAmountVnd || 0);
        const codSettled = /đã đối soát|đã thu cod|settled|paid|hoàn tất/i.test(String(sh.codStatus || sh.reconcileStatus || ''));
        const isCancelled = /đã hủy|cancelled|hoàn hàng|returned/i.test(String(sh.status || ''));
        if (codAmt > 0 && !codSettled && !isCancelled) {
          const codDue = sh.codDueDate || sh.expectedSettlementDate || sh.dueDate || '';
          const overdue = codDue ? isOverdueInVietnam(codDue, now) : (/đã giao|delivered/i.test(String(sh.status || '')) && (daysBetweenIso(shipDate, today) || 0) > 7);
          if (overdue) {
            findings.push(makeFinding({
              id: `cod-od-${sh.trackingCode || sh.code || sh.key}`,
              ruleId: 'COD_OVERDUE_SETTLEMENT',
              group: meta.key,
              severity: 'urgent',
              title: `Đơn COD quá hẹn đối soát/chuyển tiền: ${sh.trackingCode || sh.code || sh.key} (${sh.carrier || 'ĐVVC'})`,
              refCode: sh.trackingCode || sh.code || sh.key,
              date: codDue || shipDate,
              amountVnd: codAmt,
              source: 'finance_shipments',
              expectedValue: `Đối soát COD trước ${codDue || '7 ngày sau giao'}`,
              actualValue: sh.codStatus || 'Chưa về tiền COD',
              reason: `Đơn giao hàng thu hộ ${codAmt.toLocaleString('vi-VN')} đ đã quá hạn đối soát từ hãng vận chuyển.`,
              action: 'Đối chiếu vận đơn với hãng vận chuyển và cập nhật phiếu thu COD.',
              route: '/admin/finance/inventory/map',
            }));
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 6: TREASURY, BANK, WALLETS
    // ------------------------------------------------------------------
    else if (meta.key === 'treasury_bank') {
      const [bankRes, stmtRes, cashRes, loanRes] = await Promise.all([
        safeQueryAll(db, 'finance_bank_accounts', 'SELECT id, bank_name, account_number, opening_balance, status FROM finance_bank_accounts', [], { maxRows: 500, deadlineMs }, overrides),
        safeQueryAll(
          db,
          'tax_hub_bank_transactions',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: 'SELECT id, bank_account_id, bank_brand, transaction_date, transfer_type, amount, reference_code, content, reconcile_status FROM tax_hub_bank_transactions',
            keysetIdColumn: 'id',
            countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_bank_transactions',
          },
          overrides,
        ),
        safeQueryAll(
          db,
          'finance_cash_transactions',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: "SELECT id, code, transaction_type, source, source_account_id, source_document, category, amount, transaction_date, status, note FROM finance_cash_transactions WHERE status <> 'Đã hủy'",
            keysetIdColumn: 'id',
            countSql: "SELECT COUNT(*) AS cnt FROM finance_cash_transactions WHERE status <> 'Đã hủy'",
          },
          overrides,
        ),
        safeCollectionAll(db, 'finance_loans', colOpts, overrides),
      ]);
      track(bankRes); track(stmtRes); track(cashRes); track(loanRes);

      const postedBankIds = new Set(
        cashRes.rows
          .map((c) => String(c.source_document || ''))
          .filter((s) => s.startsWith('bank-tx:'))
          .map((s) => s.replace(/^bank-tx:/, '')),
      );

      const unpostedStmts = stmtRes.rows.filter((s) => inDateRange(s.transaction_date, range) && !postedBankIds.has(s.id) && s.reconcile_status !== 'matched');
      if (unpostedStmts.length > 0) {
        const totalIn = unpostedStmts.filter((s) => s.transfer_type === 'in').reduce((sum, s) => sum + Number(s.amount || 0), 0);
        const totalOut = unpostedStmts.filter((s) => s.transfer_type === 'out').reduce((sum, s) => sum + Number(s.amount || 0), 0);
        findings.push(makeFinding({
          id: 'bank-unposted-summary',
          ruleId: 'BANK_UNPOSTED_STATEMENT',
          group: meta.key,
          severity: 'urgent',
          title: `${unpostedStmts.length} giao dịch sao kê ngân hàng/ví chưa ghi vào Sổ Thu chi`,
          refCode: unpostedStmts.slice(0, 3).map((s) => s.reference_code || s.id.slice(0, 8)).join(', '),
          relatedCodes: unpostedStmts.slice(0, 10).map((s) => s.reference_code || s.id.slice(0, 8)),
          documentCount: unpostedStmts.length,
          date: String(unpostedStmts[0]?.transaction_date || '').slice(0, 10),
          amountVnd: totalIn + totalOut,
          source: 'tax_hub_bank_transactions vs finance_cash_transactions',
          reason: `Tiền vào chưa ghi: ${totalIn.toLocaleString('vi-VN')} đ; Tiền ra chưa ghi: ${totalOut.toLocaleString('vi-VN')} đ.`,
          action: 'Rà soát tính chất từng khoản (bán hàng, góp vốn, lãi, chi phí) rồi đối soát ghi sổ.',
          route: '/admin/finance/cash/transactions',
        }));
      }

      for (const entry of cashRes.rows) {
        if (!inDateRange(entry.transaction_date, range) || !needsPartsReview(entry)) continue;
        findings.push(makeFinding({
          id: 'parts-source-' + entry.id, ruleId: 'PARTS_SOURCE_REVIEW', group: meta.key,
          severity: 'suspect', refCode: entry.code, date: entry.transaction_date,
          title: 'Kiểm tra mục đích mua linh kiện và chứng từ gốc',
          source: 'finance_cash_transactions', amountVnd: Number(entry.amount || 0),
          reason: 'Phiếu chi mua linh kiện chưa ghi chứng từ gốc. Có thể đã có hồ sơ ở phân hệ khác.',
          action: 'Tìm chứng từ mua trước. Phân biệt nhập kho bán lại, sửa chữa, dùng nội bộ và ứng trước.',
          route: '/admin/finance/cash/transactions',
        }));
      }

      const pendingCash = cashRes.rows.filter((c) => inDateRange(c.transaction_date, range) && /chờ duyệt|nháp|pending|draft/i.test(String(c.status || '')));
      if (pendingCash.length > 0) {
        findings.push(makeFinding({
          id: 'cash-pending-approval',
          ruleId: 'CASH_PENDING_APPROVAL',
          group: meta.key,
          severity: 'missing',
          title: `${pendingCash.length} phiếu Thu/Chi đang chờ duyệt chưa ghi sổ chính thức`,
          refCode: pendingCash.slice(0, 3).map((c) => c.code).join(', '),
          relatedCodes: pendingCash.slice(0, 10).map((c) => c.code),
          documentCount: pendingCash.length,
          date: String(pendingCash[0]?.transaction_date || '').slice(0, 10),
          amountVnd: pendingCash.reduce((s, c) => s + Number(c.amount || 0), 0),
          source: 'finance_cash_transactions',
          reason: 'Phiếu chưa duyệt chưa phản ánh vào số dư thực tế và Sổ Cái.',
          action: 'Kiểm tra chứng từ gốc và phê duyệt các phiếu hợp lệ.',
          route: '/admin/finance/cash/transactions',
        }));
      }

      for (const l of loanRes.rows) {
        if (l.maturityDate && (l.maturityDate <= today) && Number(l.remainingPrincipal ?? l.principal ?? 0) > 0 && !/đã tất toán|hoàn tất/i.test(String(l.status || ''))) {
          findings.push(makeFinding({
            id: `loan-due-${l.code || l.key}`,
            ruleId: 'LOAN_MATURITY_DUE',
            group: meta.key,
            severity: 'urgent',
            title: `Khế ước vay đến hoặc quá hạn tất toán: ${l.code || l.key}`,
            refCode: l.code || l.key,
            date: l.maturityDate,
            amountVnd: Number(l.remainingPrincipal ?? l.principal ?? 0),
            source: 'finance_loans',
            reason: `Ngày đáo hạn ${l.maturityDate}, dư nợ gốc còn lại chưa tất toán.`,
            action: 'Lập phiếu trả nợ gốc/lãi hoặc gia hạn khế ước.',
            route: '/admin/finance/cash/loans',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 7: DEBTS (AR 131 / AP 331)
    // ------------------------------------------------------------------
    else if (meta.key === 'debts') {
      const [docRes, badDebtRes] = await Promise.all([
        safeQueryAll(
          db,
          'finance_documents:debts',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: debtRowsSql,
            keysetIdColumn: 'id',
            countSql: debtCountSql,
          },
          overrides,
        ),
        safeCollectionAll(db, 'finance_bad_debt_dossiers', colOpts, overrides),
      ]);
      track(docRes); track(badDebtRes);

      const overdueAr = docRes.rows.filter((d) => d.document_type === 'sale' && inDateRange(d.document_date, range) && reviewBalance(d) > 0 && isOverdueInVietnam(d.due_date, now));
      const overdueAp = docRes.rows.filter((d) => d.document_type === 'purchase' && inDateRange(d.document_date, range) && reviewBalance(d) > 0 && isOverdueInVietnam(d.due_date, now));

      if (overdueAr.length > 0) {
        findings.push(makeFinding({
          id: 'debt-ar-overdue',
          ruleId: 'DEBT_AR_OVERDUE',
          group: meta.key,
          severity: 'urgent',
          title: `${overdueAr.length} chứng từ phải thu (TK 131) đã quá hạn thanh toán`,
          refCode: overdueAr.slice(0, 3).map((d) => d.code).join(', '),
          relatedCodes: overdueAr.slice(0, 10).map((d) => d.code),
          documentCount: overdueAr.length,
          date: overdueAr[0]?.due_date,
          amountVnd: overdueAr.reduce((s, d) => s + (reviewBalance(d)), 0),
          source: 'finance_documents',
          reason: 'Quá ngày hạn thu theo hợp đồng/hóa đơn.',
          action: 'Gửi biên bản đối chiếu công nợ và đôn đốc thu hồi.',
          route: '/admin/finance/sales/debt',
        }));
      }
      if (overdueAp.length > 0) {
        findings.push(makeFinding({
          id: 'debt-ap-overdue',
          ruleId: 'DEBT_AP_OVERDUE',
          group: meta.key,
          severity: 'urgent',
          title: `${overdueAp.length} chứng từ phải trả nhà cung cấp (TK 331) đã quá hạn`,
          refCode: overdueAp.slice(0, 3).map((d) => d.code).join(', '),
          relatedCodes: overdueAp.slice(0, 10).map((d) => d.code),
          documentCount: overdueAp.length,
          date: overdueAp[0]?.due_date,
          amountVnd: overdueAp.reduce((s, d) => s + (reviewBalance(d)), 0),
          source: 'finance_documents',
          reason: 'Quá hạn thanh toán với nhà cung cấp.',
          action: 'Sắp xếp lịch chi trả để tránh phạt chậm thanh toán.',
          route: '/admin/finance/purchasing/debt',
        }));
      }
      for (const bd of badDebtRes.rows) {
        if (!/đã xóa sổ|đã thu hồi|closed/i.test(String(bd.status || '')) && Number(bd.overdueDays || 0) >= 180) {
          findings.push(makeFinding({
            id: `debt-bad-${bd.invoiceReference || bd.key}`,
            ruleId: 'DEBT_BAD_PROVISION_2293',
            group: meta.key,
            severity: 'suspect',
            title: `Hồ sơ nợ khó đòi quá hạn ${bd.overdueDays} ngày: ${bd.partnerName}`,
            refCode: bd.invoiceReference || bd.key,
            date: bd.dueDate,
            amountVnd: Number(bd.grossReceivableVnd || 0),
            source: 'finance_bad_debt_dossiers',
            reason: 'Cần đánh giá trích lập dự phòng phải thu khó đòi (TK 2293 theo TT 48/2019).',
            action: 'Kiểm tra hồ sơ đối chiếu công nợ và trích lập dự phòng cuối kỳ.',
            route: '/admin/finance/sales/debt',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 8: E-INVOICES (never promotes draft/error/out-of-order response to accepted!)
    // ------------------------------------------------------------------
    else if (meta.key === 'einvoices') {
      const [outRes, inRes] = await Promise.all([
        safeQueryAll(
          db,
          'tax_hub_einvoices',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: 'SELECT id, invoice_series, invoice_number, reference_code, issued_date, total_amount, vat_rate, items_json, cqt_code, status, last_error FROM tax_hub_einvoices',
            keysetIdColumn: 'id',
            countSql: 'SELECT COUNT(*) AS cnt FROM tax_hub_einvoices',
          },
          overrides,
        ),
        safeQueryAll(
          db,
          'finance_input_einvoices',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: 'SELECT id, invoice_series, invoice_number, invoice_date, seller_name, total_amount, payment_method, non_cash_required, non_cash_compliant, status FROM finance_input_einvoices',
            keysetIdColumn: 'id',
            countSql: 'SELECT COUNT(*) AS cnt FROM finance_input_einvoices',
          },
          overrides,
        ),
      ]);
      track(outRes); track(inRes);

      const drafts = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && (e.status === 'draft' || e.status === 'pending'));
      const conflicts = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && e.status === 'needs_reconciliation');
      const errored = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && e.status !== 'needs_reconciliation' && (e.status === 'error' || e.status === 'failed' || e.last_error));
      const issuedNoCqt = outRes.rows.filter((e) => inDateRange(e.issued_date, range) && e.status === 'issued' && !String(e.cqt_code || '').trim());
      const draftGenericItems = drafts.filter((e) => {
        const items = safeJsonParse(e.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        return isGenericEInvoiceItemNameForReview(first.item_name || first.name || '');
      });
      const issuedGenericItems = outRes.rows.filter((e) => {
        if (!inDateRange(e.issued_date, range) || e.status !== 'issued') return false;
        const items = safeJsonParse(e.items_json, []);
        const first = Array.isArray(items) && items[0] ? items[0] : {};
        return isGenericEInvoiceItemNameForReview(first.item_name || first.name || '');
      });

      if (draftGenericItems.length > 0) {
        findings.push(makeFinding({
          id: 'einv-draft-generic-item',
          ruleId: 'EINV_DRAFT_GENERIC_ITEM_NAME',
          group: meta.key,
          severity: 'urgent',
          title: `${draftGenericItems.length} hóa đơn nháp đang ghi tên hàng hóa mặc định chung chung`,
          refCode: draftGenericItems.slice(0, 3).map((e) => e.reference_code || e.invoice_number).join(', '),
          relatedCodes: draftGenericItems.slice(0, 10).map((e) => e.reference_code || e.invoice_number),
          documentCount: draftGenericItems.length,
          date: draftGenericItems[0]?.issued_date,
          amountVnd: draftGenericItems.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: 'Các bản nháp dùng tên mặc định ("Dịch vụ công nghệ thông tin" hoặc "Dịch vụ số") dễ sai mặt hàng và thuế suất khi gửi CQT.',
          action: 'Sửa tên hàng hóa, dịch vụ đúng sản phẩm thực tế và kiểm tra lại thuế suất 8% hoặc 10% trước khi bấm Phát hành.',
          route: '/admin/finance/e-invoice/list',
        }));
      }

      if (issuedGenericItems.length > 0) {
        findings.push(makeFinding({
          id: 'einv-issued-generic-item',
          ruleId: 'EINV_ISSUED_GENERIC_ITEM_NAME',
          group: meta.key,
          severity: 'urgent',
          title: `${issuedGenericItems.length} hóa đơn đã phát hành mang tên mặc định "Dịch vụ công nghệ thông tin" cần rà soát`,
          refCode: issuedGenericItems.slice(0, 3).map((e) => e.invoice_number || e.reference_code).join(', '),
          relatedCodes: issuedGenericItems.slice(0, 10).map((e) => e.invoice_number || e.reference_code),
          documentCount: issuedGenericItems.length,
          date: issuedGenericItems[0]?.issued_date,
          amountVnd: issuedGenericItems.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: 'Hóa đơn đã cấp mã CQT không được sửa trực tiếp; nếu sai tên hàng hóa hoặc thuế suất cần lập hóa đơn Điều chỉnh hoặc Thay thế theo quy định.',
          action: 'Mở danh sách Hóa đơn điện tử, kiểm tra mẫu số/thuế suất và lập Thay thế hoặc Điều chỉnh cho các hóa đơn sai tên hàng hóa.',
          route: '/admin/finance/e-invoice/list',
        }));
      }

      if (conflicts.length > 0) {
        findings.push(makeFinding({
          id: 'einv-conflicts',
          ruleId: 'EINV_CONFLICT_NEEDS_RECONCILIATION',
          group: meta.key,
          severity: 'urgent',
          title: `${conflicts.length} hóa đơn điện tử có phản hồi trạng thái mâu thuẫn cần đối soát`,
          refCode: conflicts.slice(0, 3).map((e) => e.invoice_number || e.reference_code).join(', '),
          relatedCodes: conflicts.slice(0, 10).map((e) => e.invoice_number || e.reference_code),
          documentCount: conflicts.length,
          date: conflicts[0]?.issued_date,
          amountVnd: conflicts.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: sanitizeUntrustedText(conflicts[0]?.last_error || 'Nhận hai kết quả cuối mâu thuẫn, không tự đoán thành công.', 160),
          action: 'Mở danh sách Hóa đơn điện tử và đối soát trực tiếp với lịch sử phản hồi nhà cung cấp.',
          route: '/admin/finance/e-invoice/list',
        }));
      }

      if (errored.length > 0) {
        findings.push(makeFinding({
          id: 'einv-errors',
          ruleId: 'EINV_PROVIDER_ERROR',
          group: meta.key,
          severity: 'urgent',
          title: `${errored.length} hóa đơn điện tử đầu ra bị lỗi ký/phát hành`,
          refCode: errored.slice(0, 3).map((e) => e.invoice_number || e.reference_code).join(', '),
          relatedCodes: errored.slice(0, 10).map((e) => e.invoice_number || e.reference_code),
          documentCount: errored.length,
          date: errored[0]?.issued_date,
          amountVnd: errored.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: sanitizeUntrustedText(errored[0]?.last_error || 'Lỗi gửi cơ quan thuế hoặc ký số.', 160),
          action: 'Mở danh sách Hóa đơn điện tử để kiểm tra nguyên nhân và phát hành lại.',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      if (drafts.length > 0) {
        findings.push(makeFinding({
          id: 'einv-drafts',
          ruleId: 'EINV_DRAFT_PENDING',
          group: meta.key,
          severity: 'missing',
          title: `${drafts.length} hóa đơn điện tử đang ở trạng thái Nháp / Chờ phát hành`,
          refCode: drafts.slice(0, 3).map((e) => e.reference_code || e.invoice_number).join(', '),
          relatedCodes: drafts.slice(0, 10).map((e) => e.reference_code || e.invoice_number),
          documentCount: drafts.length,
          date: drafts[0]?.issued_date,
          amountVnd: drafts.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'tax_hub_einvoices',
          reason: 'Hóa đơn nháp chưa có hiệu lực pháp lý và chưa gửi cơ quan thuế.',
          action: 'Kiểm tra thông tin người mua, hàng hóa rồi xác nhận phát hành nếu hợp lệ.',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      if (issuedNoCqt.length > 0) {
        findings.push(makeFinding({
          id: 'einv-no-cqt',
          ruleId: 'EINV_MISSING_CQT_CODE',
          group: meta.key,
          severity: 'suspect',
          confidence: 'medium',
          title: `${issuedNoCqt.length} hóa đơn đã phát hành chưa thấy mã cơ quan thuế (CQT)`,
          refCode: issuedNoCqt.slice(0, 3).map((e) => e.invoice_number).join(', '),
          relatedCodes: issuedNoCqt.slice(0, 10).map((e) => e.invoice_number),
          documentCount: issuedNoCqt.length,
          date: issuedNoCqt[0]?.issued_date,
          source: 'tax_hub_einvoices',
          reason: 'Cần xác minh loại hóa đơn có mã hay không mã CQT hoặc đồng bộ lại phản hồi từ cổng CQT.',
          action: 'Đồng bộ trạng thái hóa đơn từ nhà cung cấp HĐĐT (không coi trạng thái nội bộ là biên nhận CQT).',
          route: '/admin/finance/e-invoice/list',
        }));
      }
      const nonCashBad = inRes.rows.filter((e) => inDateRange(e.invoice_date, range) && Number(e.non_cash_required) === 1 && Number(e.non_cash_compliant) === 0);
      if (nonCashBad.length > 0) {
        findings.push(makeFinding({
          id: 'einv-in-noncash',
          ruleId: 'EINV_INPUT_NON_CASH_REQUIRED',
          group: meta.key,
          severity: 'urgent',
          title: `${nonCashBad.length} hóa đơn đầu vào cần chứng từ thanh toán không dùng tiền mặt để khấu trừ GTGT`,
          refCode: nonCashBad.slice(0, 3).map((e) => e.invoice_number).join(', '),
          relatedCodes: nonCashBad.slice(0, 10).map((e) => e.invoice_number),
          documentCount: nonCashBad.length,
          date: nonCashBad[0]?.invoice_date,
          amountVnd: nonCashBad.reduce((s, e) => s + Number(e.total_amount || 0), 0),
          source: 'finance_input_einvoices',
          reason: 'Theo Luật Thuế GTGT 48/2024 và NĐ 181/2025 (từ 01/07/2025), hóa đơn từ 5 triệu đồng trở lên cần chứng từ thanh toán không dùng tiền mặt.',
          action: 'Bổ sung ủy nhiệm chi/sao kê chuyển khoản hoặc loại khỏi GTGT được khấu trừ.',
          route: '/admin/finance/purchasing/input-invoices',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 9: TAX
    // ------------------------------------------------------------------
    else if (meta.key === 'tax') {
      const [taxRes, payRes] = await Promise.all([
        safeCollectionAll(db, 'finance_tax', colOpts, overrides),
        safeCollectionAll(db, 'finance_treasury_payments', colOpts, overrides),
      ]);
      track(taxRes); track(payRes);

      for (const t of taxRes.rows) {
        if (!/đã nộp|hoàn tất|paid/i.test(String(t.status || ''))) {
          const isOverdue = isOverdueInVietnam(t.deadline, now);
          findings.push(makeFinding({
            id: `tax-pend-${t.code || t.key}`,
            ruleId: isOverdue ? 'TAX_OVERDUE_OBLIGATION' : 'TAX_PENDING_OBLIGATION',
            group: meta.key,
            severity: isOverdue ? 'urgent' : 'missing',
            title: `${isOverdue ? 'Quá hạn nộp' : 'Chờ nộp'} hồ sơ thuế: ${t.name || t.code}`,
            refCode: t.code || t.key,
            date: t.deadline || t.period,
            amountVnd: Number(t.amount || t.amountPayable || 0),
            source: 'finance_tax',
            reason: `Trạng thái: ${t.status || 'Chờ nộp'}. Hạn nộp: ${t.deadline || 'chưa ghi'}.`,
            action: 'Kiểm tra tờ khai, lập Giấy nộp tiền NSNN (Mẫu C1-02/NS) và nộp đúng hạn.',
            route: '/admin/finance/tax/declaration',
          }));
        }
      }

      for (const p of payRes.rows) {
        if (/nháp|chờ nộp|pending|draft/i.test(String(p.status || ''))) {
          findings.push(makeFinding({
            id: `tax-pay-${p.code || p.key}`,
            ruleId: 'TAX_TREASURY_ORDER_UNCONFIRMED',
            group: meta.key,
            severity: 'missing',
            title: `Giấy nộp tiền NSNN chưa có xác nhận hoàn tất: ${p.code || p.key}`,
            refCode: p.code || p.key,
            date: p.paymentDate || p.date,
            amountVnd: Number(p.amount || p.amountVnd || 0),
            source: 'finance_treasury_payments',
            reason: 'Chưa có chứng từ trích tiền ngân hàng/xác nhận Kho bạc.',
            action: 'Kiểm tra trạng thái nộp thuế thực tế và cập nhật mã giao dịch Kho bạc.',
            route: '/admin/finance/tax/orders',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 10: GENERAL LEDGER & 11-POINT AUDIT
    // ------------------------------------------------------------------
    else if (meta.key === 'ledger_reports') {
      const [glRes, prepRes, defRes] = await Promise.all([
        safeCollectionAll(db, 'finance_general_ledger', colOpts, overrides),
        safeCollectionAll(db, 'finance_prepaid', colOpts, overrides),
        safeCollectionAll(db, 'finance_deferred_revenue', colOpts, overrides),
      ]);
      track(glRes); track(prepRes); track(defRes);

      const sourceRefSeen = new Map();
      let dupSourceCount = 0;
      const dupSourceCodes = [];
      for (const e of glRes.rows) {
        if (!inDateRange(e.entryDate || e.date, range)) continue;
        if (Array.isArray(e.lines) && e.lines.length > 0) {
          const deb = e.lines.reduce((s, l) => s + Math.round(Number(l.debit || 0)), 0);
          const cred = e.lines.reduce((s, l) => s + Math.round(Number(l.credit || 0)), 0);
          if (deb !== cred) {
            findings.push(makeFinding({
              id: `gl-unbal-${e.voucherCode || e.key}`,
              ruleId: 'GL_UNBALANCED',
              group: meta.key,
              severity: 'urgent',
              title: `Bút toán Sổ Cái mất cân đối Nợ/Có: ${e.voucherCode || e.key}`,
              refCode: e.voucherCode || e.key,
              date: e.entryDate || e.date,
              amountVnd: Math.abs(deb - cred),
              source: 'finance_general_ledger',
              expectedValue: `Tổng Nợ = Tổng Có (${deb.toLocaleString('vi-VN')} đ)`,
              actualValue: `Nợ ${deb.toLocaleString('vi-VN')} đ / Có ${cred.toLocaleString('vi-VN')} đ`,
              varianceValue: deb - cred,
              reason: `Tổng Nợ (${deb.toLocaleString('vi-VN')}) khác Tổng Có (${cred.toLocaleString('vi-VN')}).`,
              action: 'Kiểm tra và chỉnh sửa lại định khoản cân đối Nợ = Có.',
              route: '/admin/finance/general/other',
            }));
          }
        }
        if (e.sourceModule && e.sourceReference && !/đã hủy|đảo/i.test(String(e.status || ''))) {
          const sig = `${e.sourceModule}::${e.sourceReference}`;
          if (sourceRefSeen.has(sig)) {
            dupSourceCount += 1;
            if (dupSourceCodes.length < 10) dupSourceCodes.push(e.voucherCode || e.key);
          } else {
            sourceRefSeen.set(sig, e.voucherCode || e.key);
          }
        }
      }
      if (dupSourceCount > 0) {
        findings.push(makeFinding({
          id: 'gl-dup-source',
          ruleId: 'GL_DUPLICATE_SOURCE_POSTING',
          group: meta.key,
          severity: 'suspect',
          title: `Phát hiện ${dupSourceCount} cặp bút toán nghi ghi trùng từ cùng chứng từ nguồn`,
          refCode: dupSourceCodes.slice(0, 3).join(', '),
          relatedCodes: dupSourceCodes,
          documentCount: dupSourceCount,
          source: 'finance_general_ledger',
          reason: 'Cùng cặp mã phân hệ và mã chứng từ nguồn xuất hiện trên nhiều bút toán đang hiệu lực.',
          action: 'Mở Sổ Cái để rà soát và đảo bút toán trùng nếu xác nhận.',
          route: '/admin/finance/general/eleven-audit',
        }));
      }

      const activePrepaid = prepRes.rows.filter((p) => Number(p.remainingAmount || 0) > 0 && /đang phân bổ/i.test(String(p.status || '')));
      if (activePrepaid.length > 0 && activePrepaid.some((p) => Number(p.allocatedMonths || 0) < Number(p.months || 0))) {
        findings.push(makeFinding({
          id: 'gl-prepaid-pending',
          ruleId: 'GL_PREPAID_242_PENDING',
          group: meta.key,
          severity: 'missing',
          title: `${activePrepaid.length} khoản Chi phí trả trước (TK 242) còn số dư cần phân bổ định kỳ`,
          refCode: activePrepaid.slice(0, 3).map((p) => p.code).join(', '),
          relatedCodes: activePrepaid.slice(0, 10).map((p) => p.code),
          documentCount: activePrepaid.length,
          amountVnd: activePrepaid.reduce((s, p) => s + Number(p.remainingAmount || 0), 0),
          source: 'finance_prepaid',
          reason: 'Cần chạy bút toán phân bổ TK 242 sang chi phí trước khi khóa sổ cuối tháng.',
          action: 'Mở Chi phí trả trước 242 để chạy phân bổ kỳ này.',
          route: '/admin/finance/prepaid-expenses',
        }));
      }

      const activeDeferred = defRes.rows.filter((d) => Number(d.remainingAmount || 0) > 0 && !/đã hủy|hoàn tất|closed/i.test(String(d.status || '')));
      if (activeDeferred.length > 0) {
        findings.push(makeFinding({
          id: 'gl-deferred-3387-pending',
          ruleId: 'GL_DEFERRED_3387_PENDING',
          group: meta.key,
          severity: 'missing',
          title: `${activeDeferred.length} hợp đồng Doanh thu nhận trước (TK 3387) còn số dư cần kết chuyển định kỳ`,
          refCode: activeDeferred.slice(0, 3).map((d) => d.code || d.key).join(', '),
          relatedCodes: activeDeferred.slice(0, 10).map((d) => d.code || d.key),
          documentCount: activeDeferred.length,
          amountVnd: activeDeferred.reduce((s, d) => s + Number(d.remainingAmount || 0), 0),
          source: 'finance_deferred_revenue',
          reason: 'Cần ghi nhận phân bổ TK 3387 sang TK 5113 đúng kỳ kế toán.',
          action: 'Mở Doanh thu nhận trước 3387 để kiểm tra lịch và chạy phân bổ kỳ này.',
          route: '/admin/finance/sales/deferred-revenue',
        }));
      }
    }

    // ------------------------------------------------------------------
    // GROUP 11: HR, CONTRACTS, ATTENDANCE, PAYROLL, INSURANCE
    // ------------------------------------------------------------------
    else if (meta.key === 'hr_payroll_insurance') {
      const [usersRes, contractsRes, leaveRes, otRes, payrollRes, allocRes] = await Promise.all([
        safeQueryAll(
          db,
          'users_profiles',
          `SELECT u.id, u.employee_code, u.name, u.email, u.role, u.is_active, p.department, p.position, p.employment_status, p.join_date${isAdmin ? ', p.salary_base' : ''}
           FROM users u LEFT JOIN employee_profiles p ON p.user_id = u.id
           ${isAdmin ? '' : 'WHERE u.id = ?'}
           ORDER BY u.employee_code ASC LIMIT 5000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 5000, deadlineMs, countSql: isAdmin ? 'SELECT COUNT(*) AS cnt FROM users' : 'SELECT COUNT(*) AS cnt FROM users WHERE id = ?', countParams: isAdmin ? [] : [actor.id] },
          overrides,
        ),
        safeQueryAll(
          db,
          'contracts',
          `SELECT id, code, name, contract_category, employee_user_id, employee_code, employee_name, start_date, end_date, status, employee_sign_status
           FROM contracts
           ${isAdmin ? '' : 'WHERE employee_user_id = ?'}
           ORDER BY created_at DESC LIMIT 5000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 5000, deadlineMs },
          overrides,
        ),
        safeCollectionAll(db, 'leave_requests', colOpts, overrides),
        safeCollectionAll(db, 'attendance_overtime', colOpts, overrides),
        isAdmin ? safeCollectionAll(db, 'finance_payroll_sheets', colOpts, overrides) : Promise.resolve({ ok: true, rows: [], totalCount: 0, returnedCount: 0, remainingCount: 0, truncated: false, decodeErrors: [] }),
        safeCollectionAll(db, 'asset_allocations', colOpts, overrides),
      ]);
      track(usersRes); track(contractsRes); track(leaveRes); track(otRes); track(payrollRes); track(allocRes);

      const activeLaborContractsByUid = new Set();
      const activeLaborContractsByCode = new Set();
      for (const c of contractsRes.rows) {
        if (c.contract_category === 'labor' && !/hết hạn|chấm dứt|đã hủy/i.test(String(c.status || ''))) {
          if (c.employee_user_id) activeLaborContractsByUid.add(c.employee_user_id);
          if (c.employee_code) activeLaborContractsByCode.add(c.employee_code);
        }
        if (/chờ ký/i.test(String(c.status || '')) || c.employee_sign_status === 'Chưa ký') {
          findings.push(makeFinding({
            id: `hr-ctr-sign-${c.code}`,
            ruleId: 'HR_CONTRACT_UNSIGNED',
            group: meta.key,
            severity: 'missing',
            title: `Hợp đồng chưa hoàn tất chữ ký: ${c.code} (${c.employee_name || c.name})`,
            refCode: c.code,
            date: c.start_date,
            source: 'contracts',
            reason: `Trạng thái: ${c.status}, nhân viên: ${c.employee_sign_status || 'Chưa ký'}.`,
            action: 'Gửi nhắc ký số hoặc hoàn thiện ký kết hợp đồng.',
            route: resolveRoute('/admin/hr/contracts', '/employee/leaves'),
          }));
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(c.end_date || ''))) {
          const daysLeft = daysBetweenIso(today, c.end_date);
          if (daysLeft !== null && daysLeft <= 30 && daysLeft >= -30 && !/chấm dứt|đã hủy/i.test(String(c.status || ''))) {
            findings.push(makeFinding({
              id: `hr-ctr-exp-${c.code}`,
              ruleId: daysLeft < 0 ? 'HR_CONTRACT_EXPIRED' : 'HR_CONTRACT_EXPIRING',
              group: meta.key,
              severity: daysLeft < 0 ? 'urgent' : 'missing',
              title: `Hợp đồng ${daysLeft < 0 ? 'đã hết hạn' : `sắp hết hạn sau ${daysLeft} ngày`}: ${c.code} (${c.employee_name})`,
              refCode: c.code,
              date: c.end_date,
              source: 'contracts',
              reason: `Ngày hết hạn: ${c.end_date}.`,
              action: 'Đánh giá gia hạn, chuyển chính thức hoặc làm thủ tục thanh lý hợp đồng.',
              route: resolveRoute('/admin/hr/contracts', '/employee/leaves'),
            }));
          }
        }
      }

      const activeAllocByEmpId = new Set(allocRes.rows.filter((a) => /đang sử dụng|đã cấp/i.test(String(a.status || ''))).map((a) => a.employeeId).filter(Boolean));
      const missingContractEmps = [];
      for (const u of usersRes.rows) {
        const isResigned = /nghỉ việc|thôi việc/i.test(String(u.employment_status || ''));
        if (isAdmin && isResigned && Number(u.is_active) === 1) {
          findings.push(makeFinding({
            id: `hr-resigned-active-${u.employee_code}`,
            ruleId: 'HR_RESIGNED_ACTIVE_ACCOUNT',
            group: meta.key,
            severity: 'urgent',
            title: `Nhân sự đã nghỉ việc nhưng tài khoản vẫn đang bật quyền đăng nhập: ${u.name} (${u.employee_code})`,
            refCode: u.employee_code,
            source: 'users + employee_profiles',
            reason: 'Rủi ro bảo mật: hồ sơ ghi Đã nghỉ việc nhưng tài khoản chưa bị khóa.',
            action: 'Thu hồi quyền và khóa tài khoản đăng nhập ngay.',
            route: '/admin/users',
          }));
        }
        if (isAdmin && isResigned && activeAllocByEmpId.has(u.id)) {
          findings.push(makeFinding({
            id: `hr-resigned-asset-${u.employee_code}`,
            ruleId: 'HR_RESIGNED_UNRETURNED_ASSET',
            group: meta.key,
            severity: 'urgent',
            title: `Nhân sự đã nghỉ việc chưa thu hồi hết tài sản cấp phát: ${u.name} (${u.employee_code})`,
            refCode: u.employee_code,
            source: 'employee_profiles + asset_allocations',
            reason: 'Vẫn còn phiếu cấp phát tài sản ở trạng thái Đang sử dụng.',
            action: 'Lập biên bản thu hồi tài sản bàn giao về kho.',
            route: '/admin/assets/allocation',
          }));
        }
        if (!isResigned && u.role !== 'ADMIN' && !activeLaborContractsByUid.has(u.id) && !activeLaborContractsByCode.has(u.employee_code)) {
          missingContractEmps.push(`${u.employee_code} (${u.name})`);
        }
      }
      if (isAdmin && missingContractEmps.length > 0) {
        findings.push(makeFinding({
          id: 'hr-missing-contracts',
          ruleId: 'HR_ACTIVE_WITHOUT_CONTRACT',
          group: meta.key,
          severity: 'missing',
          title: `${missingContractEmps.length} nhân sự đang làm việc chưa có hợp đồng lao động gắn với hồ sơ`,
          refCode: missingContractEmps.slice(0, 4).join(', '),
          relatedCodes: missingContractEmps.slice(0, 10),
          documentCount: missingContractEmps.length,
          source: 'users vs contracts (khớp theo mã/ID nhân sự)',
          reason: `Danh sách mẫu: ${missingContractEmps.slice(0, 5).join(', ')}${missingContractEmps.length > 5 ? '...' : ''}.`,
          action: 'Bổ sung hoặc liên kết Hợp đồng lao động cho đúng ID nhân sự.',
          route: '/admin/hr/contracts',
        }));
      }

      const pendingLeaves = leaveRes.rows.filter((l) => (isAdmin || l.employeeId === actor?.id) && /chờ duyệt|pending/i.test(String(l.status || '')));
      if (pendingLeaves.length > 0) {
        findings.push(makeFinding({
          id: 'hr-pending-leaves',
          ruleId: 'HR_LEAVE_PENDING',
          group: meta.key,
          severity: 'missing',
          title: `${pendingLeaves.length} đơn xin nghỉ phép đang chờ duyệt`,
          refCode: pendingLeaves.slice(0, 3).map((l) => l.code || l.employeeName).join(', '),
          documentCount: pendingLeaves.length,
          date: pendingLeaves[0]?.fromDate,
          source: 'leave_requests',
          reason: 'Cần duyệt trước kỳ chốt bảng công cuối tháng.',
          action: 'Mở quản lý Nghỉ phép để phê duyệt hoặc từ chối.',
          route: resolveRoute('/admin/attendance/requests/leaves', '/employee/leaves'),
        }));
      }

      const pendingOt = otRes.rows.filter((o) => (isAdmin || o.employeeId === actor?.id) && /chờ duyệt|pending/i.test(String(o.status || '')));
      if (pendingOt.length > 0) {
        findings.push(makeFinding({
          id: 'hr-pending-overtime',
          ruleId: 'HR_OVERTIME_PENDING',
          group: meta.key,
          severity: 'missing',
          title: `${pendingOt.length} đề nghị làm thêm giờ (OT) đang chờ duyệt`,
          refCode: pendingOt.slice(0, 3).map((o) => o.code || o.employeeName).join(', '),
          documentCount: pendingOt.length,
          date: pendingOt[0]?.date || pendingOt[0]?.workDate,
          source: 'attendance_overtime',
          reason: 'Chưa phê duyệt tăng ca trước khi tổng hợp bảng công tính lương.',
          action: 'Mở duyệt Làm thêm giờ để xác nhận.',
          route: resolveRoute('/admin/attendance/requests/overtime', '/employee/leaves'),
        }));
      }

      if (isAdmin) {
        const draftPayrolls = payrollRes.rows.filter((ps) => /nháp|chờ duyệt|chờ chi|pending|draft/i.test(String(ps.status || '')));
        for (const ps of draftPayrolls) {
          findings.push(makeFinding({
            id: `hr-payroll-${ps.period || ps.code || ps.key}`,
            ruleId: 'HR_PAYROLL_UNPOSTED',
            group: meta.key,
            severity: 'missing',
            title: `Bảng lương kỳ ${ps.period || ps.code || ps.key} chưa hoàn tất hạch toán/chi trả`,
            refCode: ps.code || ps.period || ps.key,
            date: ps.payDate || ps.period,
            amountVnd: Number(ps.totalNet || ps.totalGross || 0),
            source: 'finance_payroll_sheets',
            reason: `Trạng thái hiện tại: ${ps.status}.`,
            action: 'Kiểm tra khấu trừ BHXH, TNCN và xác nhận hạch toán/chi trả lương.',
            route: '/admin/finance/payroll/calculate',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 12: CRM & SERVICE (overdue SLA ALWAYS classified BEFORE slicing; in-SLA assigned open tickets NOT flagged missing!)
    // ------------------------------------------------------------------
    else if (meta.key === 'crm_service') {
      const [crmRes, ticketRes] = await Promise.all([
        safeQueryAll(
          db,
          'crm_contacts',
          '',
          [],
          {
            maxRows: 60000,
            deadlineMs,
            keysetBaseSql: 'SELECT id, code, name, contact_type, tax_code, phone, email, status FROM crm_contacts',
            keysetIdColumn: 'id',
            countSql: 'SELECT COUNT(*) AS cnt FROM crm_contacts',
          },
          overrides,
        ),
        safeCollectionAll(db, 'tickets', colOpts, overrides),
      ]);
      track(crmRes); track(ticketRes);

      // Classify ALL open tickets (NO pre-slice! Overdue SLA -> urgent, Unassigned -> missing, In-SLA assigned -> normal work!)
      for (const tk of ticketRes.rows) {
        if (!isAdmin && tk.assigneeId !== actor?.id && tk._ownerId !== actor?.id) continue;
        const stNorm = normalizeVnText(tk.status || '');
        if (/(hoan thanh|da dong|closed|resolved|huy|cancelled)/.test(stNorm)) continue;
        const slaPaused = Boolean(tk.slaPaused) || /(tam dung|paused|waiting_customer|cho khach)/.test(stNorm);
        const dueField = tk.slaDueAt || tk.dueAt || tk.dueDate || '';
        const overdue = !slaPaused && Boolean(dueField) && isOverdueInVietnam(dueField, now);
        const hasAssignee = Boolean(tk.assigneeId || tk.assignee_id || tk.assigneeName || tk.assignee);

        if (overdue) {
          findings.push(makeFinding({
            id: `crm-tk-od-${tk.code || tk.key}`,
            ruleId: 'CRM_TICKET_OVERDUE_SLA',
            group: meta.key,
            severity: 'urgent',
            confidence: 'high',
            title: `Yêu cầu hỗ trợ quá hạn SLA: ${tk.title || tk.subject || tk.code}`,
            refCode: tk.code || tk.key,
            date: String(dueField).slice(0, 10),
            source: 'tickets',
            expectedValue: `Xử lý trước ${dueField}`,
            actualValue: `${tk.status || 'Đang mở'} (quá hạn)`,
            reason: `Hạn SLA ${dueField} đã qua nhưng yêu cầu vẫn chưa đóng (trạng thái: ${tk.status || 'Đang mở'}).`,
            action: 'Ưu tiên xử lý ngay và phản hồi khách hàng/người gửi.',
            route: '/admin/tickets/list',
          }));
        } else if (!hasAssignee) {
          findings.push(makeFinding({
            id: `crm-tk-unassigned-${tk.code || tk.key}`,
            ruleId: 'CRM_TICKET_UNASSIGNED',
            group: meta.key,
            severity: 'missing',
            confidence: 'high',
            title: `Yêu cầu hỗ trợ chưa phân công người xử lý: ${tk.title || tk.subject || tk.code}`,
            refCode: tk.code || tk.key,
            date: String(dueField || tk._createdAt || '').slice(0, 10),
            source: 'tickets',
            reason: `Trạng thái: ${tk.status || 'Đang mở'}, chưa có nhân sự phụ trách.`,
            action: 'Phân công nhân sự phụ trách và xác nhận hạn SLA.',
            route: '/admin/tickets/list',
          }));
        }
        // Assigned and within SLA (or SLA paused): normal work, NOT flagged as an error/missing!
      }

      // Duplicate CRM contacts by tax_code or phone (skipping merged/inactive)
      if (isAdmin) {
        const seenTax = new Map();
        for (const c of crmRes.rows) {
          if (/đã gộp|merged|inactive|ngừng/i.test(String(c.status || ''))) continue;
          const tc = String(c.tax_code || '').replace(/\s+/g, '').trim();
          if (tc.length >= 10) {
            if (seenTax.has(tc)) {
              findings.push(makeFinding({
                id: `crm-dup-mst-${tc}`,
                ruleId: 'CRM_DUPLICATE_TAX_CODE',
                group: meta.key,
                severity: 'suspect',
                title: `Khách hàng/Đối tác trùng mã số thuế ${tc}: ${c.name} và ${seenTax.get(tc)}`,
                refCode: c.code || tc,
                relatedCodes: [c.code || tc, seenTax.get(tc)],
                source: 'crm_contacts',
                reason: 'Hai hồ sơ CRM dùng chung mã số thuế có thể gây tách công nợ hoặc trùng hóa đơn.',
                action: 'Kiểm tra và gộp hồ sơ đối tác trùng mã số thuế.',
                route: '/admin/crm/customers',
              }));
            } else {
              seenTax.set(tc, c.name || c.code);
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 13: PROJECTS, TASKS & WORKFLOWS
    // ------------------------------------------------------------------
    else if (meta.key === 'projects_workflows') {
      const [tasksRes, costingRes, wfRes] = await Promise.all([
        safeQueryAll(
          db,
          'tasks',
          `SELECT t.id, t.code, t.title, t.status, t.priority, t.assignee_id, COALESCE(u.name, '') AS assignee_name, t.due_date, t.progress
           FROM tasks t
           LEFT JOIN users u ON u.id = t.assignee_id
           ${isAdmin ? '' : 'WHERE t.assignee_id = ?'}
           ORDER BY t.due_date ASC LIMIT 5000`,
          isAdmin ? [] : [actor.id],
          { maxRows: 5000, deadlineMs },
          overrides,
        ),
        isAdmin ? safeCollectionAll(db, 'finance_costing', colOpts, overrides) : Promise.resolve({ ok: true, rows: [], totalCount: 0, returnedCount: 0, remainingCount: 0, truncated: false, decodeErrors: [] }),
        safeCollectionAll(db, 'workflows', colOpts, overrides),
      ]);
      track(tasksRes); track(costingRes); track(wfRes);

      for (const t of tasksRes.rows) {
        if (/hoàn thành|đã hủy|done|completed/i.test(String(t.status || ''))) continue;
        if (!t.assignee_id && !t.assignee_name) {
          findings.push(makeFinding({
            id: `task-unassigned-${t.code || t.id}`,
            ruleId: 'TASK_UNASSIGNED',
            group: meta.key,
            severity: 'missing',
            title: `Công việc chưa có người phụ trách: ${t.title}`,
            refCode: t.code || t.id.slice(0, 8),
            date: t.due_date,
            source: 'tasks',
            reason: 'Chưa gán nhân sự thực hiện.',
            action: 'Phân công người phụ trách và xác nhận hạn hoàn thành.',
            route: resolveRoute('/admin/tasks', '/employee/tasks'),
          }));
        } else if (isOverdueInVietnam(t.due_date, now)) {
          findings.push(makeFinding({
            id: `task-od-${t.code || t.id}`,
            ruleId: 'TASK_OVERDUE',
            group: meta.key,
            severity: 'urgent',
            title: `Công việc quá hạn (${t.due_date}): ${t.title}`,
            refCode: t.code || t.id.slice(0, 8),
            date: t.due_date,
            source: 'tasks',
            reason: `Phụ trách: ${t.assignee_name || 'chưa rõ'}, tiến độ ${Number(t.progress || 0)}%.`,
            action: 'Cập nhật tiến độ, gia hạn có lý do hoặc hoàn tất nghiệm thu.',
            route: resolveRoute('/admin/tasks', '/employee/tasks'),
          }));
        }
      }

      for (const wf of wfRes.rows) {
        if (!isAdmin && wf.requesterId !== actor?.id && wf.approverId !== actor?.id && wf._ownerId !== actor?.id) continue;
        if (/chờ duyệt|pending|in_review/i.test(String(wf.status || ''))) {
          const isOverdue = isOverdueInVietnam(wf.dueDate || wf.deadline, now);
          findings.push(makeFinding({
            id: `wf-pend-${wf.code || wf.key}`,
            ruleId: isOverdue ? 'WORKFLOW_OVERDUE_APPROVAL' : 'WORKFLOW_PENDING_APPROVAL',
            group: meta.key,
            severity: isOverdue ? 'urgent' : 'missing',
            title: `Đề xuất quy trình ${isOverdue ? 'quá hạn' : 'đang chờ'} phê duyệt: ${wf.title || wf.code || wf.key}`,
            refCode: wf.code || wf.key,
            date: wf.dueDate || wf.deadline || String(wf._createdAt || '').slice(0, 10),
            amountVnd: wf.amount ? Number(wf.amount) : null,
            source: 'workflows',
            reason: `Trạng thái: ${wf.status}.`,
            action: 'Mở Quy trình duyệt để xem xét phê duyệt hoặc yêu cầu bổ sung.',
            route: resolveRoute('/admin/workflows/requests', '/employee/workflows/requests'),
          }));
        }
      }

      for (const p of costingRes.rows) {
        const totalCost = Number(p.materialCost || 0) + Number(p.directLabor || 0) + Number(p.infrastructureCost || 0) + Number(p.softwareLicense || 0) + Number(p.overheadCost || 0);
        const rev = Number(p.revenue || 0);
        if (rev > 0 && totalCost > rev) {
          findings.push(makeFinding({
            id: `proj-over-${p.code || p.key}`,
            ruleId: 'PROJECT_COST_OVER_BUDGET',
            group: meta.key,
            severity: 'urgent',
            title: `Dự án vượt chi phí so với doanh thu dự kiến: ${p.projectName || p.code}`,
            refCode: p.code || p.key,
            amountVnd: totalCost - rev,
            source: 'finance_costing',
            expectedValue: rev,
            actualValue: totalCost,
            varianceValue: totalCost - rev,
            reason: `Chi phí ${totalCost.toLocaleString('vi-VN')} đ vượt doanh thu ${rev.toLocaleString('vi-VN')} đ.`,
            action: 'Rà soát định mức chi phí và phụ lục giá hợp đồng dự án.',
            route: '/admin/finance/costing',
          }));
        }
      }
    }

    // ------------------------------------------------------------------
    // GROUP 14: OFFICE, DOCUMENTS & ADMIN
    // ------------------------------------------------------------------
    else if (meta.key === 'office_admin') {
      const [docsRes, entDocsRes, roomsRes, backupsRes] = await Promise.all([
        safeQueryAll(db, 'documents', 'SELECT id, title, settings_json, updated_at FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 2000', [], { maxRows: 2000, deadlineMs }, overrides),
        safeCollectionAll(db, 'enterprise_documents', colOpts, overrides),
        safeCollectionAll(db, 'room_bookings', colOpts, overrides),
        safeCollectionAll(db, 'admin_backups', { ...colOpts, maxRows: 100 }, overrides),
      ]);
      track(docsRes); track(entDocsRes); track(roomsRes); track(backupsRes);

      const pendingSignDocs = [
        ...docsRes.rows
          .map((d) => {
            const st = safeJsonParse(d.settings_json, {});
            return { title: d.title, status: st?.status || st?.signStatus || '', updated_at: d.updated_at };
          })
          .filter((d) => /chờ ký|chờ duyệt|pending/i.test(String(d.status || ''))),
        ...entDocsRes.rows
          .filter((d) => /chờ ký|chờ duyệt|pending/i.test(String(d.status || d.signStatus || '')))
          .map((d) => ({ title: d.title || d.name || d.code || d.key, status: d.status || d.signStatus, updated_at: d.updatedAt || d._updatedAt || '' })),
      ];
      if (pendingSignDocs.length > 0) {
        findings.push(makeFinding({
          id: 'doc-pending-sign',
          ruleId: 'OFFICE_DOCUMENT_PENDING_SIGN',
          group: meta.key,
          severity: 'missing',
          title: `${pendingSignDocs.length} văn bản/tài liệu đang chờ ký hoặc phê duyệt`,
          refCode: pendingSignDocs.slice(0, 3).map((d) => d.title).join(', '),
          relatedCodes: pendingSignDocs.slice(0, 10).map((d) => d.title),
          documentCount: pendingSignDocs.length,
          date: String(pendingSignDocs[0]?.updated_at || '').slice(0, 10),
          source: 'documents',
          reason: 'Tài liệu chưa hoàn tất quy trình ký ban hành.',
          action: 'Mở phân hệ Văn bản để xem xét và ký duyệt.',
          route: '/admin/documents/list',
        }));
      }

      if (backupsRes.ok && backupsRes.rows.length === 0) {
        findings.push(makeFinding({
          id: 'admin-no-backup',
          ruleId: 'ADMIN_NO_BACKUP',
          group: meta.key,
          severity: 'missing',
          title: 'Hệ thống chưa có bản sao lưu dữ liệu gần đây',
          source: 'admin_backups',
          reason: 'Nên tạo bản sao lưu định kỳ trước các kỳ khóa sổ và quyết toán.',
          action: 'Vào Quản trị -> Sao lưu dữ liệu để tạo bản sao lưu an toàn.',
          route: '/admin/backup',
        }));
      }
    }

    // Sort ALL findings in this group deterministically by priority BEFORE slicing!
    findings.sort((a, b) => (b.priorityScore - a.priorityScore) || String(a.id).localeCompare(String(b.id)));
    const groupUrgent = findings.filter((f) => f.severity === 'urgent').length;
    const groupMissing = findings.filter((f) => f.severity === 'missing').length;
    const groupSuspect = findings.filter((f) => f.severity === 'suspect').length;
    const slicedFindings = findings.slice(0, maxItemsPerGroup);

    // Determine exact status honestly (NEVER disguise error or truncation/timeout as OK_NO_ISSUES!)
    let status = VICO_REVIEW_STATUS.OK_NO_ISSUES;
    let statusLabel = 'Đã kiểm và không thấy lỗi';
    if (errors.length > 0 && checkedRecords === 0 && findings.length === 0) {
      status = VICO_REVIEW_STATUS.ERROR;
      statusLabel = 'Lỗi đọc dữ liệu nguồn';
    } else if (errors.length > 0 || truncated) {
      status = VICO_REVIEW_STATUS.PARTIAL;
      statusLabel = errors.length > 0
        ? 'Đã kiểm một phần (một số nguồn lỗi hoặc lỗi giải mã)'
        : `Đã kiểm một phần (${checkedRecords.toLocaleString('vi-VN')}/${totalRecords.toLocaleString('vi-VN')} dòng, còn ${remainingRecords.toLocaleString('vi-VN')} dòng chưa đọc)`;
    } else if (findings.length > 0) {
      status = VICO_REVIEW_STATUS.HAS_FINDINGS;
      statusLabel = `Có ${findings.length} việc cần chú ý`;
    } else if (!hasAnySourceData) {
      status = range.isFiltered ? VICO_REVIEW_STATUS.NO_ACTIVITY : VICO_REVIEW_STATUS.NO_DATA;
      statusLabel = range.isFiltered ? 'Không có phát sinh trong kỳ lọc' : 'Chưa có dữ liệu phát sinh';
    }

    return {
      key: meta.key,
      label: meta.label,
      route: groupRoute,
      status,
      statusLabel,
      checkedRecords,
      totalRecords,
      remainingRecords,
      truncated,
      partialReasons,
      periodSupported,
      sourcesSucceeded,
      sourcesFailed,
      errors,
      findingCount: findings.length,
      urgentCount: groupUrgent,
      missingCount: groupMissing,
      suspectCount: groupSuspect,
      returnedFindingCount: slicedFindings.length,
      hasMore: findings.length > slicedFindings.length,
      findings: slicedFindings,
      _allFindings: findings,
      summary: status === VICO_REVIEW_STATUS.HAS_FINDINGS
        ? slicedFindings.slice(0, 3).map((f) => f.title).join('; ')
        : status === VICO_REVIEW_STATUS.ERROR
          ? `Không đọc được nguồn: ${errors.map((e) => e.source).join(', ')}`
          : statusLabel,
    };
  }

  // Run groups in bounded concurrency batches of 5 to avoid DB lock spikes
  const groupResultsRaw = [];
  for (let i = 0; i < targetMetas.length; i += 5) {
    const batch = targetMetas.slice(i, i + 5);
    const batchRes = await Promise.all(batch.map((m) => runOneGroup(m)));
    groupResultsRaw.push(...batchRes);
  }

  // Compute TRUE global totals across ALL unsliced findings (never distorted by limitPerGroup!)
  const allOrderedFindings = groupResultsRaw
    .flatMap((g) => g._allFindings || [])
    .sort((a, b) => (b.priorityScore - a.priorityScore) || String(a.id).localeCompare(String(b.id)));

  const allUrgent = allOrderedFindings.filter((f) => f.severity === 'urgent');
  const allMissing = allOrderedFindings.filter((f) => f.severity === 'missing');
  const allSuspect = allOrderedFindings.filter((f) => f.severity === 'suspect');
  const totalDocumentsReferenced = allOrderedFindings.reduce((s, f) => s + Number(f.documentCount || 1), 0);

  // Separate totals by currency (NEVER add different currencies together!)
  const totalsByCurrency = {};
  for (const f of allOrderedFindings) {
    if (f.amountVnd !== null && f.amountVnd !== undefined) {
      const cur = f.currency || 'VND';
      totalsByCurrency[cur] = (totalsByCurrency[cur] || 0) + Math.abs(Number(f.amountVnd) || 0);
    }
  }

  const groupResults = groupResultsRaw.map(({ _allFindings, ...clean }) => clean);
  const uncheckedOrFailedGroups = groupResults
    .filter((g) => [VICO_REVIEW_STATUS.ERROR, VICO_REVIEW_STATUS.PARTIAL, VICO_REVIEW_STATUS.FORBIDDEN].includes(g.status))
    .map((g) => ({
      key: g.key,
      label: g.label,
      status: g.status,
      statusLabel: g.statusLabel,
      checkedRecords: g.checkedRecords,
      totalRecords: g.totalRecords,
      remainingRecords: g.remainingRecords,
      errors: g.errors,
    }));

  const overlapWarnings = [];
  if (allOrderedFindings.some((f) => f.group === 'purchasing') && allOrderedFindings.some((f) => f.group === 'debts')) {
    overlapWarnings.push('Chứng từ mua hàng quá hạn và Công nợ phải trả (TK 331) có thể trùng nhau; không cộng dồn hai nhóm thành tổng nợ.');
  }
  if (allOrderedFindings.some((f) => f.group === 'sales') && allOrderedFindings.some((f) => f.group === 'debts')) {
    overlapWarnings.push('Công nợ bán hàng quá hạn và nhóm Công nợ phải thu (TK 131) phản ánh cùng chứng từ gốc; không cộng hai lần.');
  }

  const topFindings = allOrderedFindings.slice(0, topPageSize);
  const totalSourcesSucceeded = groupResults.reduce((s, g) => s + Number(g.sourcesSucceeded || 0), 0);
  const totalSourcesFailed = groupResults.reduce((s, g) => s + Number(g.sourcesFailed || 0), 0);

  // Persist snapshot bound to authenticated actor scope for cursor pagination, detail inspection & diff
  storeReviewSnapshot({
    reviewId,
    rulesVersion: VICO_RULES_VERSION,
    checkedAt,
    periodApplied: range,
    companyId: effectiveCompanyId,
    branchId: effectiveBranchId,
    scopeSignature,
    groups: groupResults,
    allOrderedFindings,
  });

  return {
    reviewId,
    rulesVersion: VICO_RULES_VERSION,
    checkedAt,
    durationMs: Date.now() - startedMs,
    timezone: VIETNAM_TZ,
    companyId: effectiveCompanyId,
    branchId: effectiveBranchId,
    periodApplied: range,
    actorRole: isAdmin ? 'ADMIN' : 'USER',
    summary: {
      totalGroupsRequested: targetMetas.length,
      groupsWithFindings: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.HAS_FINDINGS).length,
      groupsClean: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.OK_NO_ISSUES).length,
      groupsNoActivityOrData: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.NO_ACTIVITY || g.status === VICO_REVIEW_STATUS.NO_DATA).length,
      groupsPartialOrError: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.ERROR || g.status === VICO_REVIEW_STATUS.PARTIAL).length,
      groupsForbidden: groupResults.filter((g) => g.status === VICO_REVIEW_STATUS.FORBIDDEN).length,
      totalFindings: allOrderedFindings.length,
      totalDocumentsReferenced,
      urgentCount: allUrgent.length,
      missingCount: allMissing.length,
      suspectCount: allSuspect.length,
      topDisplayedCount: topFindings.length,
      hiddenFindingsCount: Math.max(0, allOrderedFindings.length - topFindings.length),
      hasMoreFindings: allOrderedFindings.length > topFindings.length,
      nextOffset: allOrderedFindings.length > topFindings.length ? topFindings.length : null,
      sourcesSucceeded: totalSourcesSucceeded,
      sourcesFailed: totalSourcesFailed,
      totalsByCurrency,
      anyTruncated: groupResults.some((g) => g.truncated),
    },
    groups: groupResults,
    topFindings,
    urgentFindings: allUrgent.slice(0, 20),
    missingFindings: allMissing.slice(0, 20),
    suspectFindings: allSuspect.slice(0, 20),
    uncheckedOrFailedGroups,
    overlapWarnings,
  };
}

// =========================================================================
// 4. SEMANTIC INTENT CLASSIFIER FOR SERVER-SIDE PROACTIVE ORCHESTRATION
// =========================================================================

export function needsPartsReview(entry) {
  return entry.transaction_type === 'Chi' && entry.status === 'Đã hoàn thành'
    && !String(entry.source_document || '').trim()
    && /\blinh kien\b/.test(normalizeVnText(entry.category || ''));
}

export function classifyVicoIntent(userText = '', sessionState = null) {
  const norm = normalizeVnText(userText);
  if (!norm) return { kind: 'general', runProactiveReview: false };

  if (/^(?:check|kiem tra|ra soat|viec gi can lam(?: nua)?|con viec gi(?: nua)?)(?: giup(?: toi)?| nha| nhe)?[?!. ]*$/.test(norm)) {
    return { kind: 'broad_review', runProactiveReview: true, groups: null, periodPreset: '' };
  }

  // Greetings & short acknowledgments MUST NOT trigger a workspace scan!
  if (/^(chao|xin chao|hi|hello|hey|alo|cam on|thanks|thank you|ok|oke|okay|duoc roi|tot roi|da hieu)(?:\s+(?:vico|ban|nha|nhe|em|anh|chi))?[!.\s]*$/.test(norm)) {
    return { kind: 'greeting', runProactiveReview: false };
  }

  // "vì sao số 2" / "chi tiết mục 3" / "bằng chứng số 1" -> explain specific finding from latest review!
  const explainMatch = /(?:vi sao|tai sao|chi tiet|bang chung|giai thich|xem ky|xem lai)\s*(?:so|muc|cai|viec|hang muc|#)?\s*(\d{1,3})\b/.exec(norm);
  if (explainMatch && sessionState?.lastReviewId) {
    return {
      kind: 'explain_finding',
      runProactiveReview: false,
      reviewId: sessionState.lastReviewId,
      findingIndex: Number(explainMatch[1]),
    };
  }

  // "mở phiếu đó" / "mở mục đó" / "mở chứng từ đó" -> open exact finding referenced in session state!
  if (/(mo phieu do|mo muc do|mo chung tu do|mo cai do|mo cho toi phieu do|di toi phieu do)/.test(norm) && sessionState?.lastReviewId) {
    return {
      kind: 'open_finding',
      runProactiveReview: false,
      reviewId: sessionState.lastReviewId,
      findingRef: String(sessionState.lastFindingId || sessionState.lastFindingIndex || 1),
    };
  }

  // "quay lại toàn công ty" / "bỏ lọc" -> reset scoped filter and re-scan whole accessible workspace!
  if (/(quay lai toan cong ty|xem lai toan cong ty|quay lai tat ca|bo loc|bo pham vi)/.test(norm)) {
    return {
      kind: 'broad_review',
      runProactiveReview: true,
      groups: null,
      periodPreset: '',
      resetScope: true,
    };
  }

  // "lần kiểm tra trước" / "so với lần trước" -> compare previous vs latest review!
  if (/(lan kiem tra truoc|so voi lan truoc|lan quet truoc|da het chua|kiem tra lai xem het chua)/.test(norm) && sessionState?.lastReviewId) {
    return {
      kind: 'compare_previous',
      runProactiveReview: true,
      compareWithReviewId: sessionState.lastReviewId,
      groups: null,
    };
  }

  // Narrow specific lookup (e.g. single invoice #75, single voucher code, single employee) -> DO NOT scan whole company!
  const isNarrowLookup = (
    /(hoa don\s*(so\s*)?#?\d+|phieu\s*(thu|chi)\s*[a-z0-9-]+|so chung tu\s*[a-z0-9-]+|ma\s*(nv|hd|kh|ncc|ts|ku)[-\s]?\d+|giao dich\s*\d{4,}|khoan\s*\d[\d.,]*\s*(k|tr|trieu|d|dong|vnd)?\b)/.test(norm)
    && !/(con gi|chua lam|tat ca|toan bo|check het|ra soat het|kiem tra het|kiem tra toan bo|thieu j)/.test(norm)
  );
  if (isNarrowLookup) {
    return { kind: 'narrow_lookup', runProactiveReview: false };
  }

  // Date range extraction (Vietnam timezone)
  let periodPreset = '';
  if (/(thang truoc|thang vua roi|last month)/.test(norm)) periodPreset = 'last_month';
  else if (/(thang nay|this month)/.test(norm)) periodPreset = 'this_month';
  else if (/(hom nay|today|viec gap hom nay)/.test(norm)) periodPreset = 'today';
  else if (/(quy nay|this quarter)/.test(norm)) periodPreset = 'this_quarter';
  else if (/(nam nay|this year)/.test(norm)) periodPreset = 'this_year';

  // "chỉ xem kho tháng trước" / inventory-scoped check
  if (/(chi xem kho|kho co gi sai|kiem tra kho|ton kho co sai|sai ton kho|xem kho|ra soat kho)/.test(norm) && !/(tat ca|toan bo|moi thu|tai san)/.test(norm)) {
    return { kind: 'inventory_audit', runProactiveReview: true, groups: ['inventory'], periodPreset };
  }

  // Asset missing candidate check ("tôi quên nhập máy nào", "máy này mua rồi mà sao chưa có tài sản", "thêm tài sản từ thu chi")
  if (/(quen nhap may|quen nhap tai san|may nao chua nhap|thiet bi chua nhap|them tai san.*thu chi|chua nhap tai san|chua co tai san|chua len tai san|chua thay tai san|kiem tra tai san|ra soat tai san)/.test(norm) && !/(\bkho\b|ban hang|mua hang|tat ca|moi thu)/.test(norm)) {
    return { kind: 'assets_missing', runProactiveReview: true, groups: ['assets'], periodPreset };
  }

  // Wallet / cash balance discrepancy check ("tiền có lệch không", "kiểm tra thu chi")
  if (/(tien co lech|so du co lech|lech tien|kiem tra thu chi|vi co lech|sao ke co lech|kiem tra ngan hang|ra soat ngan hang)/.test(norm) && !/(tat ca|toan bo|moi thu|\bkho\b|tai san)/.test(norm)) {
    return { kind: 'money_reconcile', runProactiveReview: true, groups: ['treasury_bank', 'einvoices'], verifyWalletBalance: true, periodPreset };
  }

  // Domain-scoped audit intents for all remaining Vico review groups (when user asks specifically for 1 module, not broad review)
  const isBroadPhrase = /(tat ca|toan bo|moi thu|check het|ra soat het|kiem tra het|con gi chua lam|con thieu|co gi sai)/.test(norm);
  if (!isBroadPhrase) {
    const domainRules = [
      { kind: 'einvoice_audit', groups: ['einvoices'], re: /(kiem tra hoa don|ra soat hoa don|hoa don dien tu|hoa don thieu|hoa don loi|xem hoa don)/ },
      { kind: 'tax_audit', groups: ['tax_gl'], re: /(kiem tra thue|ra soat thue|to khai thue|so cai|khoa ky|kiem tra so sach|thue gtgt|thue tndn)/ },
      { kind: 'procurement_audit', groups: ['procurement'], re: /(kiem tra mua hang|ra soat mua hang|de nghi mua sam|don mua hang|hoa don dau vao|mua hang)/ },
      { kind: 'crm_audit', groups: ['crm'], re: /(kiem tra crm|ra soat crm|\bcrm\b|co hoi ban hang|khach hang tiem nang|bao gia)/ },
      { kind: 'sales_audit', groups: ['sales'], re: /(kiem tra ban hang|ra soat ban hang|don ban hang|doanh thu ban hang|ban hang)/ },
      { kind: 'debt_audit', groups: ['debt'], re: /(kiem tra cong no|ra soat cong no|cong no qua han|phai thu|phai tra|no qua han)/ },
      { kind: 'payroll_audit', groups: ['payroll_insurance'], re: /(kiem tra luong|ra soat luong|bang luong|bao hiem xa hoi|bhxh|chot luong)/ },
      { kind: 'hr_audit', groups: ['hr_contracts'], re: /(kiem tra nhan su|ra soat nhan su|hop dong lao dong|hop dong sap het han|nhan su)/ },
      { kind: 'attendance_audit', groups: ['attendance'], re: /(kiem tra cham cong|ra soat cham cong|don nghi phep|lam them gio|cham cong|tang ca)/ },
      { kind: 'tasks_audit', groups: ['tasks_projects'], re: /(kiem tra cong viec|ra soat cong viec|cong viec tre han|du an tre|ticket qua han|sla)/ },
      { kind: 'approvals_audit', groups: ['approvals'], re: /(kiem tra phe duyet|ra soat phe duyet|de xuat cho duyet|quy trinh cho duyet|phe duyet)/ },
      { kind: 'office_audit', groups: ['office_admin'], re: /(kiem tra van ban|ra soat van ban|van ban cho ky|phong hop|sao luu|backup)/ },
    ];
    for (const dr of domainRules) {
      if (dr.re.test(norm)) {
        return { kind: dr.kind, runProactiveReview: true, groups: dr.groups, periodPreset };
      }
    }
  }

  // Urgent today ("việc gấp hôm nay")
  if (/(viec gap hom nay|viec khan cap|can lam gap|viec can lam hom nay|viec can xu ly)/.test(norm)) {
    return { kind: 'urgent_today', runProactiveReview: true, groups: null, periodPreset: '' };
  }

  // Pagination / "còn gì nữa" / "xem tiếp" / "còn mấy cái khác"
  if (/(con gi nua|con j nua|xem tiep|trang tiep|tiep theo|con may cai khac|con cai khac|con gi khac|nhom khac|phan he khac|bo sot)/.test(norm)) {
    const prevChecked = Array.isArray(sessionState?.checkedGroups) ? sessionState.checkedGroups : [];
    const remainingGroups = VICO_REVIEW_GROUPS.map((g) => g.key).filter((k) => !prevChecked.includes(k));
    // If previous review has unshown pages AND already scanned all accessible groups, paginate cleanly!
    if (sessionState?.lastReviewId && sessionState?.hasMoreFindings && remainingGroups.length === 0) {
      return {
        kind: 'paginate_next',
        runProactiveReview: false,
        reviewId: sessionState.lastReviewId,
        offset: Number(sessionState.nextOffset || 5),
        limit: 5,
      };
    }
    return {
      kind: 'followup_remaining',
      runProactiveReview: true,
      groups: remainingGroups.length > 0 ? remainingGroups : null,
      excludeGroups: remainingGroups.length > 0 ? prevChecked : [],
      paginateReviewId: sessionState?.hasMoreFindings ? sessionState.lastReviewId : '',
      periodPreset,
    };
  }

  // Follow-up "tất cả cho tôi" / "làm cho tôi toàn bộ đi" / "làm hết đi" / "ghi sổ hết đi" / "chuyển tiền hết đi" / "ký hết đi"
  if (/^(tat ca|tat ca cho toi|lam (cho|co) toi toan bo|lam het|xu ly het|xu ly luon|ghi so het|chuyen tien het|ky het|xoa het|tiep|tiep di|kiem tra het|check het|ra soat het|toan bo di)\b/.test(norm)) {
    const isActionRequest = /(lam (cho|co) toi|lam het|xu ly het|xu ly luon|ghi so het|chuyen tien het|ky het|xoa het)/.test(norm);
    return {
      kind: isActionRequest ? 'followup_deep_plan' : 'followup_all',
      runProactiveReview: true,
      groups: null,
      isSafeDeepPlanOnly: isActionRequest,
      periodPreset,
    };
  }

  // Broad proactive workspace review (including Vietnamese slang/no-diacritics: "còn thiếu j k", "có gì sai sai", "còn gì chưa làm k", "check hết", "rà soát công ty")
  if (/(con (cai )?(gi|j) (toi )?(chua lam|thieu)|con thieu (gi|j)|chua lam (gi|j)|thieu (gi|j)\b|on chua|co van de (gi|j)|co (gi|j) sai|ra soat (toan bo|het|cong ty|doanh nghiep)|kiem tra (toan bo|het|cong ty|thang truoc|thang nay|quy nay|nam nay)|check (het|all|toan bo))/.test(norm)) {
    return {
      kind: 'broad_review',
      runProactiveReview: true,
      groups: null,
      periodPreset,
    };
  }

  return { kind: 'general', runProactiveReview: false, periodPreset };
}
