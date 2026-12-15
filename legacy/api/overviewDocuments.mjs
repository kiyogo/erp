import { ADJUSTMENT_SUBTYPES } from './tradeRules.mjs';

// SQLite lower() only folds ASCII. Normalize the initial Vietnamese Đ explicitly.
// Only invoices should derive a direction from subtype, never sales or purchases.
const subtype = "lower(replace(d.subtype, 'Đ', 'đ'))";
const direction = (type, label) =>
  `(d.document_type = '${type}' OR (d.document_type = 'invoice' AND ${subtype} LIKE '%${label}%'))`;
const sale = direction('sale', 'đầu ra');
const purchase = direction('purchase', 'đầu vào');
const posted = "d.status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND d.subtype <> 'Báo giá'";
const credit = `COALESCE((SELECT SUM(a.amount) FROM finance_documents a
  WHERE a.adjusts_document_id = d.id AND a.status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp')), 0)`;
const debtWhere = `FROM finance_documents d WHERE ${posted} AND d.adjusts_document_id IS NULL AND (${sale} OR ${purchase})`;
export const debtCountSql = `SELECT COUNT(*) AS cnt ${debtWhere}`;
const debtRows = (fields) => `SELECT ${fields}
  CASE WHEN ${sale} THEN 'sale' ELSE 'purchase' END AS document_type,
  d.amount, d.paid_amount, ${credit} AS adjustment_credit,
  d.due_date ${debtWhere}`;
export const debtRowsSql = debtRows("d.id, d.code, d.partner_name, d.document_date, d.status,");

export async function overviewDocuments(db, dateFrom, dateTo, instant = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(instant);
  const remaining = 'amount - paid_amount - adjustment_credit';
  const overdue = "due_date IS NOT NULL AND due_date <> '' AND due_date < ?";
  const balance = (type, late = false) =>
    `COALESCE(SUM(CASE WHEN document_type = '${type}' AND ${remaining} > 0 ${late ? 'AND ' + overdue : ''}
      THEN ${remaining} ELSE 0 END), 0)`;
  const documentBalances = await db.prepare(`SELECT
    ${balance('sale')} AS receivable, ${balance('sale',true)} AS "overdueReceivable",
    ${balance('purchase')} AS payable, ${balance('purchase',true)} AS "overduePayable"
    FROM (${debtRows('')}) AS balances`).get(today,today);
  const filters = [posted];
  const params = [];
  if (dateFrom) { filters.push('d.document_date >= ?'); params.push(dateFrom); }
  if (dateTo) { filters.push('d.document_date <= ?'); params.push(dateTo); }
  const adjustmentList = side => Object.entries(ADJUSTMENT_SUBTYPES)
    .filter(([,value]) => value === side).map(([name]) => `'${name}'`).join(', ');
  const documentTotals = await db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN ${sale} AND d.adjusts_document_id IS NULL THEN amount WHEN subtype IN (${adjustmentList('sale')}) THEN -amount ELSE 0 END), 0) AS sales,
    COALESCE(SUM(CASE WHEN ${purchase} AND d.adjusts_document_id IS NULL THEN amount WHEN subtype IN (${adjustmentList('purchase')}) THEN -amount ELSE 0 END), 0) AS purchases
    FROM finance_documents d WHERE ${filters.join(' AND ')}`).get(...params);
  return { documentBalances, documentTotals };
}
