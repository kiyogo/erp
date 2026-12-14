import { ADJUSTMENT_SUBTYPES } from './tradeRules.mjs';

export async function overviewDocuments(db, dateFrom, dateTo, instant = new Date()) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(instant);
    // SQLite lower() only folds ASCII. Normalize the initial Vietnamese Đ explicitly.
    // Công nợ theo chứng từ gốc trừ phần hàng trả lại, giảm giá; chứng từ điều chỉnh không tạo công nợ.
    const creditSql = "COALESCE((SELECT SUM(a.amount) FROM finance_documents a WHERE a.adjusts_document_id = d.id AND a.status <> 'Đã hủy'), 0)";
    const remainingSql = `(CASE WHEN d.amount - d.paid_amount - ${creditSql} > 0 THEN d.amount - d.paid_amount - ${creditSql} ELSE 0 END)`;
    const receivableSide = "(d.document_type = 'sale' OR lower(replace(d.subtype, 'Đ', 'đ')) LIKE '%đầu ra%') AND d.adjusts_document_id IS NULL";
    const payableSide = "(d.document_type = 'purchase' OR lower(replace(d.subtype, 'Đ', 'đ')) LIKE '%đầu vào%') AND d.adjusts_document_id IS NULL";
    const documentBalances = await db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN ${receivableSide} THEN ${remainingSql} ELSE 0 END), 0) AS receivable,
      COALESCE(SUM(CASE WHEN ${receivableSide} AND d.due_date IS NOT NULL AND d.due_date <> '' AND d.due_date < ? THEN ${remainingSql} ELSE 0 END), 0) AS "overdueReceivable",
      COALESCE(SUM(CASE WHEN ${payableSide} THEN ${remainingSql} ELSE 0 END), 0) AS payable,
      COALESCE(SUM(CASE WHEN ${payableSide} AND d.due_date IS NOT NULL AND d.due_date <> '' AND d.due_date < ? THEN ${remainingSql} ELSE 0 END), 0) AS "overduePayable"
      FROM finance_documents d WHERE d.status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND d.subtype <> 'Báo giá'`).get(today, today);
    const documentWhere = ["status NOT IN ('Đã hủy','Hóa đơn nháp','Nháp') AND subtype <> 'Báo giá'"];
    const documentParams = [];
    if (dateFrom) { documentWhere.push('document_date >= ?'); documentParams.push(dateFrom); }
    if (dateTo) { documentWhere.push('document_date <= ?'); documentParams.push(dateTo); }
    const adjustmentList = (side) => Object.entries(ADJUSTMENT_SUBTYPES).filter(([, value]) => value === side).map(([name]) => `'${name}'`).join(', ');
    const documentTotals = await db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN (document_type = 'sale' OR lower(replace(subtype, 'Đ', 'đ')) LIKE '%đầu ra%') AND adjusts_document_id IS NULL THEN amount WHEN subtype IN (${adjustmentList('sale')}) THEN -amount ELSE 0 END), 0) AS sales,
      COALESCE(SUM(CASE WHEN (document_type = 'purchase' OR lower(replace(subtype, 'Đ', 'đ')) LIKE '%đầu vào%') AND adjusts_document_id IS NULL THEN amount WHEN subtype IN (${adjustmentList('purchase')}) THEN -amount ELSE 0 END), 0) AS purchases
      FROM finance_documents WHERE ${documentWhere.join(' AND ')}`).get(...documentParams);
    return { documentBalances, documentTotals };
}
