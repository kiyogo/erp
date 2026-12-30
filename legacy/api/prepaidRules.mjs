import { extractLinesFromGlEntry } from './ledgerPostingRules.mjs';

// Hồ sơ đang sử dụng được ưu tiên nếu cùng khóa với bản nhập chuyển đổi.
export async function loadPrepaids(db) {
  const rows = await db.prepare(`SELECT scope, record_key, payload_json FROM collection_records
    WHERE scope IN ('finance_prepaid', 'finance_prepaid_expenses')
    ORDER BY scope DESC, record_key`).all();
  const byKey = new Map();
  for (const row of rows) {
    const item = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
    byKey.set(row.record_key, { ...item, key: row.record_key });
  }
  return [...byKey.values()];
}

export function prepaidRemaining(item) {
  return Number(item.remainingAmount ?? item.remainingValue ?? (Number(item.totalAmount ?? item.amount ?? 0) - Number(item.allocatedAmount || 0)));
}

export function activePrepaid(item, through) {
  return !/hết|hủy|ngừng|thanh lý/i.test(item.status || '') && !item.disposedAt &&
    (!item.startDate || !through || item.startDate.slice(0, 10) <= through) && prepaidRemaining(item) > 0;
}

export function prepaidPeriodRecorded(item, period) {
  return item.lastAmortizedPeriod === period || item.lastAllocatedPeriod === period ||
    (Array.isArray(item.amortizedPeriods) && item.amortizedPeriods.includes(period));
}

function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

export function prepaidAuditIssues(items, posted, from, to, today) {
  if (today && today < to) to = today;
  const datePattern = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;
  if (!datePattern.test(from) || !datePattern.test(to) || from > to) return [];
  const recorded = new Set();
  let balance = 0;
  for (const entry of posted) {
    const date = String(entry.entryDate || '').slice(0, 10);
    if (!date || date > to) continue;
    for (const line of extractLinesFromGlEntry(entry)) {
      if (!line.account.startsWith('242')) continue;
      balance += Number(line.debit || 0) - Number(line.credit || 0);
      const ref = entry.sourceReference || entry.key || entry._key;
      if (line.credit > 0 && typeof ref === 'string' && ref.endsWith(':' + date.slice(0, 7))) recorded.add(ref);
    }
  }
  const issues = [];
  const active = items.filter(p => activePrepaid(p, to));
  if (balance > 0 && !active.length && !items.some(p => p.startDate > to && activePrepaid(p))) {
    issues.push({ ref: '242', detail: `Dư Nợ 242 là ${balance.toLocaleString('vi-VN')} đ, chưa có hồ sơ phân bổ còn giá trị. Đối chiếu chứng từ gốc.` });
  }
  for (const p of active) {
    const missing = [];
    const start = String(p.startDate || from).slice(0, 7);
    const first = Math.max(monthIndex(from), monthIndex(start));
    const last = Math.min(monthIndex(to), first + 599);
    for (let i = first; i <= last; i++) {
      const month = `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
      if (!recorded.has(`prepaid:${p.key}:${month}`)) missing.push(month);
    }
    if (missing.length) issues.push({ ref: p.code || p.key, detail: `Chưa tìm thấy bút toán Có 242 liên kết kỳ ${missing.join(', ')}. Kiểm tra trước khi phân bổ.` });
  }
  return issues;
}

function parseUtcDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').slice(0, 10));
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatUtcIso(dt) {
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates an exact-sum integer VND amortization schedule (daily pro-rata or monthly)
 * with zero rounding drift, idempotency keys, and full support for first/last partial months.
 */
export function buildPrepaidSchedule({
  prepaidKey,
  totalAmount,
  startDate,
  endDate = '',
  durationMonths = 0,
  mode = 'monthly', // 'daily' | 'monthly'
  alreadyAllocated = 0,
}) {
  const total = Math.round(Number(totalAmount || 0));
  const prior = Math.max(0, Math.round(Number(alreadyAllocated || 0)));
  const remaining = total - prior;
  if (!Number.isSafeInteger(total) || total <= 0 || remaining <= 0) return [];
  const startDt = parseUtcDate(startDate);
  if (!startDt) throw new Error('Ngày bắt đầu sử dụng không hợp lệ.');

  let finalEndDt = parseUtcDate(endDate);
  if (!finalEndDt) {
    const months = Math.max(1, Math.round(Number(durationMonths || 0)));
    if (!months) throw new Error('Cần ngày kết thúc hoặc số tháng phân bổ thực tế.');
    finalEndDt = new Date(Date.UTC(startDt.getUTCFullYear(), startDt.getUTCMonth() + months, startDt.getUTCDate() - 1));
  }
  if (finalEndDt < startDt) throw new Error('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');

  const slices = [];
  if (mode === 'daily') {
    const msDay = 86_400_000;
    const totalDays = Math.floor((finalEndDt - startDt) / msDay) + 1;
    let cur = new Date(startDt.getTime());
    let allocatedSoFar = 0;
    while (cur <= finalEndDt) {
      const y = cur.getUTCFullYear();
      const m = cur.getUTCMonth();
      const monthEnd = new Date(Date.UTC(y, m + 1, 0));
      const sliceEnd = monthEnd < finalEndDt ? monthEnd : finalEndDt;
      const days = Math.floor((sliceEnd - cur) / msDay) + 1;
      const period = `${y}-${String(m + 1).padStart(2, '0')}`;
      slices.push({ period, fromDate: formatUtcIso(cur), toDate: formatUtcIso(sliceEnd), daysInSlice: days, totalDays });
      cur = new Date(sliceEnd.getTime() + msDay);
    }
    return slices.map((s, idx) => {
      const isLast = idx === slices.length - 1;
      const rawAmt = isLast
        ? remaining - allocatedSoFar
        : Number((BigInt(remaining) * BigInt(s.daysInSlice)) / BigInt(totalDays));
      allocatedSoFar += rawAmt;
      return {
        ...s,
        amount: rawAmt,
        idempotencyKey: `prepaid-sched:${prepaidKey}:${s.period}:daily:${s.fromDate}:${s.toDate}`,
      };
    });
  }

  // Monthly equal schedule with exact rounding folded into final period
  let cur = new Date(Date.UTC(startDt.getUTCFullYear(), startDt.getUTCMonth(), 1));
  const endMonth = new Date(Date.UTC(finalEndDt.getUTCFullYear(), finalEndDt.getUTCMonth(), 1));
  while (cur <= endMonth) {
    const y = cur.getUTCFullYear();
    const m = cur.getUTCMonth();
    const mStart = new Date(Date.UTC(y, m, 1));
    const mEnd = new Date(Date.UTC(y, m + 1, 0));
    const fromDate = mStart < startDt ? formatUtcIso(startDt) : formatUtcIso(mStart);
    const toDate = mEnd > finalEndDt ? formatUtcIso(finalEndDt) : formatUtcIso(mEnd);
    const daysInSlice = Math.floor((parseUtcDate(toDate) - parseUtcDate(fromDate)) / 86_400_000) + 1;
    slices.push({ period: `${y}-${String(m + 1).padStart(2, '0')}`, fromDate, toDate, daysInSlice });
    cur = new Date(Date.UTC(y, m + 1, 1));
  }
  const n = slices.length;
  const baseAmt = Number(BigInt(remaining) / BigInt(n));
  let allocatedSoFar = 0;
  return slices.map((s, idx) => {
    const isLast = idx === n - 1;
    const amt = isLast ? remaining - allocatedSoFar : baseAmt;
    allocatedSoFar += amt;
    return {
      ...s,
      amount: amt,
      idempotencyKey: `prepaid-sched:${prepaidKey}:${s.period}:monthly`,
    };
  });
}
