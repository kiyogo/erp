import { readFile } from 'node:fs/promises';
import path from 'node:path';

const sourceNames = { kiyomc: 'KiyoMC', kishop: 'KiShop', mam: 'MAM' };

const operations = {
  kiyomc: {
    monthly_purchase: 'Mua ngay gói thuê tháng',
    monthly_switch: 'Chuyển từ giờ sang tháng',
    monthly_refund: 'Hoàn tiền gói tháng',
    hourly_charge: 'Phí máy chủ theo giờ',
    topup_bank: 'Nạp ví qua ngân hàng',
    topup_card: 'Nạp ví qua thẻ',
    topup_manual: 'Nạp ví thủ công',
    topup_other: 'Nạp ví qua kênh khác',
  },
  kishop: {
    platform_fee: 'Phí sàn của đơn hoàn thành',
    wallet_deposit: 'Nạp ví qua ngân hàng',
    checkout_payment: 'Thanh toán đơn qua ngân hàng',
    deposit_card: 'Nạp ví qua thẻ',
    late_refund: 'Tiền chuyển muộn hoàn vào ví',
    unclassified: 'Khoản nhận chưa rõ luồng',
    purchase: 'Tiền trừ ví khi đặt đơn',
    order_cancel_refund: 'Hoàn ví khi hủy đơn',
    refund: 'Hoàn ví theo đơn',
    settlement_review: 'Quyết toán người bán cần kiểm tra',
  },
  mam: { hourly_charge: 'Phí máy chủ theo giờ' },
};

function calendarDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

function integer(value) {
  if (typeof value === 'string' && /^-?\d+(?:\.0+)?$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value)) throw new Error('Số liệu nguồn không phải số nguyên an toàn.');
  return value;
}

// Chỉ giữ tổng theo ngày. Không chuyển mã giao dịch hoặc thông tin khách hàng vào ERP.
export function dailySourceRows(source, rows) {
  const seen = new Set();
  return rows.map(({ day, kind, count, amount, gross, seller }) => {
    const key = day + '/' + kind;
    if (!calendarDay(day) || typeof kind !== 'string' || !Object.hasOwn(operations[source], kind) || seen.has(key)) {
      throw new Error('Ngày hoặc loại nghiệp vụ nguồn không hợp lệ hoặc bị trùng.');
    }
    seen.add(key);
    const row = { day, kind, count: integer(count), amount: integer(amount) };
    const refund = ['monthly_refund', 'order_cancel_refund', 'refund'].includes(kind);
    if (row.count <= 0 || (refund ? row.amount >= 0 : row.amount < 0)) throw new Error('Số lượng hoặc dấu số tiền sai.');
    if (kind === 'platform_fee') {
      row.gross = integer(gross);
      row.seller = integer(seller);
      if (row.seller < 0 || row.gross !== row.amount + row.seller) throw new Error('Lệch quyết toán phí sàn.');
    }
    return row;
  });
}

function summarize(source, rows, from, to) {
  const totals = new Map();
  for (const row of rows) {
    if (row.day < from || row.day > to) continue;
    const { kind } = row;
    const item = totals.get(kind) || { source, kind, label: operations[source][kind], count: 0, amount: 0 };
    for (const field of ['count', 'amount', 'gross', 'seller']) {
      if (row[field] !== undefined) item[field] = integer((item[field] || 0) + row[field]);
    }
    totals.set(kind, item);
  }
  return Object.keys(operations[source]).filter(kind => totals.has(kind)).map(kind => totals.get(kind));
}

async function loadSource(dir, source, from, to) {
  try {
    const data = JSON.parse(await readFile(path.join(dir, source, 'snapshot.json'), 'utf8'));
    const age = Date.now() - Date.parse(data.asOf);
    if (data.source !== source || !Number.isFinite(age) || age < -60000 || new Date(data.asOf).toISOString() !== data.asOf) {
      throw new Error('Sai nguồn hoặc thời điểm đồng bộ.');
    }
    const rows = summarize(source, dailySourceRows(source, data.rows), from, to);
    return { source, status: age > 15 * 60000 ? 'stale' : 'ok', asOf: data.asOf, rows };
  } catch (error) {
    return { source, status: error.code === 'ENOENT' ? 'missing' : 'invalid', rows: [] };
  }
}

export async function taxSourceReport(db, from, to) {
  if (!calendarDay(from) || !calendarDay(to) || from > to) {
    throw Object.assign(new Error('Cần chọn khoảng ngày đối chiếu hợp lệ.'), { status: 422 });
  }
  const dir = process.env.KIYOVN_TAX_SOURCE_DIR || path.join(process.env.KIYOVN_DATA_DIR || 'data', 'tax-sources');
  const sources = await Promise.all(['kiyomc', 'kishop'].map(source => loadSource(dir, source, from, to)));
  const deposits = await db.prepare(`SELECT SUBSTR(transaction_date, 1, 10) AS day, amount, content
    FROM tax_hub_bank_transactions WHERE transfer_type = 'in' AND amount > 0
    AND SUBSTR(transaction_date, 1, 10) BETWEEN ? AND ?`).all(from, to);
  const mam = deposits.filter(row => /^MAM/i.test(String(row.content || '').trimStart()) && calendarDay(row.day))
    .map(row => ({ day: row.day, kind: 'hourly_charge', count: 1, amount: integer(row.amount) }));
  sources.push({ source: 'mam', status: 'ok', asOf: new Date().toISOString(), rows: summarize('mam', mam, from, to) });
  return { from, to, sources: sources.map(item => ({ ...item, name: sourceNames[item.source] })) };
}
