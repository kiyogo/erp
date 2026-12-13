// Voucher Control Engine:
// - 30-type configurable voucher numbering (locked e-invoice series for HDBR)
// - Batch renumbering preview & deterministic assignment
// - 1-year accounting voucher trash archive preserving issued numbers
// - Idempotency (request_key) helper against duplicate clicks/retries

export const DEFAULT_VOUCHER_NUMBERING_RULES = [
  { code: 'PT', name: 'Phiếu thu tiền mặt', group: 'Tiền mặt', prefix: 'PT', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'PC', name: 'Phiếu chi tiền mặt', group: 'Tiền mặt', prefix: 'PC', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BC', name: 'Giấy báo Có ngân hàng', group: 'Tiền gửi', prefix: 'BC', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BN', name: 'Giấy báo Nợ ngân hàng', group: 'Tiền gửi', prefix: 'BN', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'CT', name: 'Chuyển tiền nội bộ', group: 'Tiền', prefix: 'CT', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'KK', name: 'Kiểm kê tiền mặt', group: 'Tiền mặt', prefix: 'KK', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'PK', name: 'Phiếu kế toán tổng hợp', group: 'Tổng hợp', prefix: 'PK', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'KC', name: 'Kết chuyển cuối kỳ', group: 'Tổng hợp', prefix: 'KC', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'SD', name: 'Số dư ban đầu', group: 'Tổng hợp', prefix: 'SD', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'PN', name: 'Phiếu nhập kho', group: 'Kho', prefix: 'PN', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'PX', name: 'Phiếu xuất kho', group: 'Kho', prefix: 'PX', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'CK', name: 'Phiếu chuyển kho', group: 'Kho', prefix: 'CK', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'KKK', name: 'Biên bản kiểm kê kho', group: 'Kho', prefix: 'KKK', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'MH', name: 'Chứng từ mua hàng', group: 'Mua hàng', prefix: 'MH', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'TL', name: 'Trả lại hàng mua', group: 'Mua hàng', prefix: 'TL', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'GG', name: 'Giảm giá hàng mua', group: 'Mua hàng', prefix: 'GG', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BH', name: 'Chứng từ bán hàng', group: 'Bán hàng', prefix: 'BH', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BTL', name: 'Trả lại hàng bán', group: 'Bán hàng', prefix: 'BTL', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BGG', name: 'Giảm giá hàng bán', group: 'Bán hàng', prefix: 'BGG', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'HDBR', name: 'Hóa đơn bán ra', group: 'Bán hàng', prefix: 'HĐĐT', digits: 7, includeYear: false, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: true },
  { code: 'BG', name: 'Báo giá khách hàng', group: 'Bán hàng', prefix: 'BG', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'BT', name: 'Bù trừ công nợ', group: 'Công nợ', prefix: 'BT', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'GTTS', name: 'Ghi tăng tài sản cố định', group: 'Tài sản', prefix: 'GTTS', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'KH', name: 'Khấu hao tài sản cố định', group: 'Tài sản', prefix: 'KH', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'GGTS', name: 'Ghi giảm tài sản cố định', group: 'Tài sản', prefix: 'GGTS', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'PB', name: 'Phân bổ CCDC và chi phí trả trước', group: 'Tài sản', prefix: 'PB', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'GGCC', name: 'Ghi giảm CCDC và chi phí trả trước', group: 'Tài sản', prefix: 'GGCC', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'LV', name: 'Trích trước lãi vay', group: 'Tiền vay', prefix: 'LV', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'LG', name: 'Bảng lương và hạch toán lương', group: 'Lương', prefix: 'LG', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
  { code: 'DG', name: 'Đánh giá lại ngoại tệ cuối kỳ', group: 'Tổng hợp', prefix: 'DG', digits: 6, includeYear: true, includeBranch: false, resetCycle: 'yearly', nextNumber: 1, lockedToEInvoice: false },
];

export const RENUMBERABLE_TYPES = ['PT', 'PC', 'BC', 'BN', 'CT', 'KK', 'PK'];

export function mergeVoucherNumberingRules(savedRules = []) {
  const savedMap = new Map(
    (Array.isArray(savedRules) ? savedRules : [])
      .filter((r) => r && r.code)
      .map((r) => [String(r.code).toUpperCase(), r]),
  );
  return DEFAULT_VOUCHER_NUMBERING_RULES.map((def) => {
    const custom = savedMap.get(def.code);
    if (!custom || def.lockedToEInvoice) return { ...def };
    return {
      ...def,
      prefix: String(custom.prefix ?? def.prefix).trim().slice(0, 12) || def.prefix,
      digits: Math.min(8, Math.max(3, Math.round(Number(custom.digits ?? def.digits) || def.digits))),
      includeYear: custom.includeYear !== undefined ? Boolean(custom.includeYear) : def.includeYear,
      includeBranch: custom.includeBranch !== undefined ? Boolean(custom.includeBranch) : def.includeBranch,
      resetCycle: ['yearly', 'monthly', 'never'].includes(custom.resetCycle) ? custom.resetCycle : def.resetCycle,
      nextNumber: Math.max(1, Math.round(Number(custom.nextNumber ?? def.nextNumber) || 1)),
    };
  });
}

export function formatVoucherNumber(rule, seqNumber, opts = {}) {
  const r = rule || DEFAULT_VOUCHER_NUMBERING_RULES[0];
  if (r.lockedToEInvoice) return 'Cấp tự động theo ký hiệu HĐĐT';
  const digits = Math.min(8, Math.max(3, Number(r.digits || 6)));
  const padded = String(Math.max(1, Math.round(Number(seqNumber) || 1))).padStart(digits, '0');
  const parts = [String(r.prefix || r.code || 'CT').trim()];
  if (r.includeBranch && opts.branchCode) parts.push(String(opts.branchCode).trim().toUpperCase());
  const year = String(opts.year || new Date().getFullYear()).slice(0, 4);
  const month = String(opts.month || '').padStart(2, '0');
  if (r.resetCycle === 'monthly' && /^\d{2}$/.test(month)) {
    parts.push(`${year}${month}`);
  } else if (r.includeYear) {
    parts.push(year);
  }
  parts.push(padded);
  return parts.join('-');
}

export function buildBatchRenumberPreview({
  records = [],
  rule,
  fromDate = '',
  toDate = '',
  startNumber = 1,
  sortOrder = 'asc',
  branchCode = '',
}) {
  const from = String(fromDate || '').slice(0, 10);
  const to = String(toDate || '').slice(0, 10);
  const filtered = (Array.isArray(records) ? records : []).filter((rec) => {
    if (!rec || rec.status === 'Đã hủy' || rec.deleted) return false;
    const d = String(rec.date || rec.entryDate || '').slice(0, 10);
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const da = String(a.date || a.entryDate || '').slice(0, 10);
    const db = String(b.date || b.entryDate || '').slice(0, 10);
    const cmp = da.localeCompare(db);
    if (cmp !== 0) return sortOrder === 'desc' ? -cmp : cmp;
    return String(a.createdAt || a.key || a.id || '').localeCompare(String(b.createdAt || b.key || b.id || ''));
  });

  let seq = Math.max(1, Math.round(Number(startNumber) || 1));
  const items = filtered.map((rec) => {
    const d = String(rec.date || rec.entryDate || '').slice(0, 10);
    const oldNumber = String(rec.voucherCode || rec.code || rec.key || '').trim();
    const newNumber = formatVoucherNumber(rule, seq, {
      year: d.slice(0, 4),
      month: d.slice(5, 7),
      branchCode,
    });
    seq += 1;
    return {
      id: String(rec.id || ''),
      key: String(rec.key || ''),
      scope: String(rec.scope || ''),
      entryDate: d,
      oldNumber,
      newNumber,
      changed: oldNumber !== newNumber,
      description: String(rec.description || ''),
      amount: Math.round(Number(rec.amount || 0)),
    };
  });

  return {
    voucherType: rule.code,
    voucherTypeName: rule.name,
    fromDate: from,
    toDate: to,
    totalCount: items.length,
    changedCount: items.filter((x) => x.changed).length,
    nextSequenceAfter: seq,
    items,
  };
}

export function computeTrashPurgeAfterIso(deletedAtIso) {
  const base = deletedAtIso ? new Date(deletedAtIso) : new Date();
  const safe = Number.isNaN(base.getTime()) ? new Date() : base;
  const purge = new Date(safe.getTime() + 365 * 24 * 60 * 60 * 1000);
  return purge.toISOString();
}

export function buildVoucherTrashRecord({
  id,
  voucherType,
  sourceScope,
  recordKey,
  voucherCode,
  entryDate,
  description,
  amount,
  payload,
  deletedBy,
  deletedById,
  reason,
  deletedAt,
}) {
  const ts = deletedAt || new Date().toISOString();
  return {
    id,
    voucherType: String(voucherType || 'PK').toUpperCase(),
    sourceScope: String(sourceScope || ''),
    recordKey: String(recordKey || ''),
    voucherCode: String(voucherCode || recordKey || ''),
    entryDate: String(entryDate || '').slice(0, 10),
    description: String(description || '').trim(),
    amount: Math.round(Number(amount || 0)),
    payload,
    deletedBy: String(deletedBy || ''),
    deletedById: String(deletedById || ''),
    reason: String(reason || '').trim(),
    deletedAt: ts,
    purgeAfter: computeTrashPurgeAfterIso(ts),
    restoredAt: null,
    restoredBy: '',
    restoreReason: '',
    hardDeletedAt: null,
    hardDeletedBy: '',
    hardDeleteReason: '',
    status: 'in_trash',
  };
}

// In-process Idempotency guard with TTL pruning (24h window)
export class RequestKeyIdempotencyGuard {
  constructor(ttlMs = 24 * 60 * 60 * 1000, maxEntries = 2000) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.inFlight = new Set();
    this.completed = new Map();
  }

  prune(nowMs = Date.now()) {
    for (const [k, v] of this.completed.entries()) {
      if (nowMs - v.storedAt > this.ttlMs) this.completed.delete(k);
    }
    while (this.completed.size > this.maxEntries) {
      const oldest = this.completed.keys().next().value;
      if (oldest === undefined) break;
      this.completed.delete(oldest);
    }
  }

  check(compositeKey, nowMs = Date.now()) {
    this.prune(nowMs);
    if (this.inFlight.has(compositeKey)) {
      return { state: 'in_flight' };
    }
    const cached = this.completed.get(compositeKey);
    if (cached) {
      return { state: 'replay', statusCode: cached.statusCode, payload: cached.payload };
    }
    this.inFlight.add(compositeKey);
    return { state: 'proceed' };
  }

  complete(compositeKey, statusCode, payload, nowMs = Date.now()) {
    this.inFlight.delete(compositeKey);
    if (statusCode >= 200 && statusCode < 300) {
      this.completed.set(compositeKey, { statusCode, payload, storedAt: nowMs });
    }
  }

  release(compositeKey) {
    this.inFlight.delete(compositeKey);
  }
}
