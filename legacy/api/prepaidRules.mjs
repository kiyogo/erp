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
    const lines = entry.lines?.length ? entry.lines : [
      { account: entry.debitAccount, debit: entry.amount }, { account: entry.creditAccount, credit: entry.amount },
    ];
    for (const line of lines) {
      if (!/^242/.test(String(line.account || '').replace(/^TK\s*/i, '').trim())) continue;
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
