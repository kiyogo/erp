// Supplier wallet ledger engine (opening + topup + refund - usage - withdrawal = closing)
// and plain-Vietnamese TK 331 reclassification without double-counting expenses.
import { randomUUID } from 'node:crypto';

export const WALLET_ENTRY_TYPES = Object.freeze(['opening', 'topup', 'refund', 'usage', 'withdrawal']);

export function computeSupplierWalletSummary(rows = []) {
  const bySupplier = new Map();
  const sorted = [...(rows || [])].sort((a, b) => (
    String(a.entry_date || a.entryDate || '').localeCompare(String(b.entry_date || b.entryDate || ''))
    || String(a.created_at || a.createdAt || '').localeCompare(String(b.created_at || b.createdAt || ''))
  ));

  for (const r of sorted) {
    const taxCode = String(r.supplier_tax_code || r.supplierTaxCode || '').trim();
    const supplierName = String(r.supplier_name || r.supplierName || 'Nhà cung cấp').trim();
    const key = taxCode || supplierName.toLowerCase();
    const cur = bySupplier.get(key) || {
      walletKey: key,
      supplierTaxCode: taxCode,
      supplierName,
      opening: 0,
      topup: 0,
      refund: 0,
      usage: 0,
      withdrawal: 0,
      closing: 0,
      entries: [],
    };
    const amt = Math.round(Number(r.amount || 0));
    const kind = String(r.entry_type || r.entryType || '').toLowerCase();
    if (kind === 'opening') cur.opening += amt;
    else if (kind === 'topup') cur.topup += amt;
    else if (kind === 'refund') cur.refund += amt;
    else if (kind === 'usage') cur.usage += amt;
    else if (kind === 'withdrawal') cur.withdrawal += amt;
    cur.closing = cur.opening + cur.topup + cur.refund - cur.usage - cur.withdrawal;
    cur.entries.push({
      id: r.id,
      entryDate: r.entry_date || r.entryDate || '',
      entryType: kind,
      amount: amt,
      runningBalance: cur.closing,
      cashTransactionId: r.cash_transaction_id || r.cashTransactionId || '',
      financeDocumentId: r.finance_document_id || r.financeDocumentId || '',
      inputInvoiceId: r.input_invoice_id || r.inputInvoiceId || '',
      referenceCode: r.reference_code || r.referenceCode || '',
      note: r.note || '',
    });
    bySupplier.set(key, cur);
  }
  return [...bySupplier.values()];
}

export async function recordSupplierWalletEntry(dbConn, {
  supplierTaxCode = '',
  supplierName,
  entryDate,
  entryType,
  amount,
  cashTransactionId = '',
  financeDocumentId = '',
  inputInvoiceId = '',
  referenceCode = '',
  note = '',
  idempotencyKey = '',
  createdBy = '',
}) {
  const kind = String(entryType || '').toLowerCase();
  if (!WALLET_ENTRY_TYPES.includes(kind)) {
    throw new Error(`Loại biến động ví nhà cung cấp không hợp lệ: ${entryType}`);
  }
  const intAmt = Math.round(Number(amount || 0));
  if (!Number.isSafeInteger(intAmt) || intAmt < 0 || (kind !== 'opening' && intAmt === 0)) {
    throw new Error('Số tiền ví nhà cung cấp phải là số nguyên dương (VND).');
  }
  const safeIdemp = String(idempotencyKey || '').trim()
    || `${kind}:${supplierTaxCode || supplierName}:${cashTransactionId || financeDocumentId || inputInvoiceId || referenceCode}:${entryDate}:${intAmt}`;

  const existing = await dbConn.prepare(
    'SELECT * FROM finance_supplier_wallet_ledger WHERE idempotency_key = ? LIMIT 1',
  ).get(safeIdemp).catch(() => null);
  if (existing) return { id: existing.id, duplicated: true, entry: existing };

  const id = randomUUID();
  const ts = new Date().toISOString();
  await dbConn.prepare(`
    INSERT INTO finance_supplier_wallet_ledger (
      id, supplier_tax_code, supplier_name, entry_date, entry_type, amount,
      cash_transaction_id, finance_document_id, input_invoice_id, reference_code,
      note, idempotency_key, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, String(supplierTaxCode || '').trim(), String(supplierName || '').trim(),
    String(entryDate || '').slice(0, 10), kind, intAmt,
    String(cashTransactionId || '').trim(), String(financeDocumentId || '').trim(),
    String(inputInvoiceId || '').trim(), String(referenceCode || '').trim(),
    String(note || '').trim(), safeIdemp, String(createdBy || '').trim(), ts, ts,
  );
  const saved = await dbConn.prepare('SELECT * FROM finance_supplier_wallet_ledger WHERE id = ?').get(id);
  return { id, duplicated: false, entry: saved };
}

export function buildPrepaymentReclassificationPreview({
  amount,
  usageChoice,
  expenseAccount = '6427',
  splitLines = null,
  vatAmount = 0,
  entryDate = '',
  voucherCode = '',
  description = '',
}) {
  const total = Math.round(Number(amount || 0));
  const vat = Math.round(Number(vatAmount || 0));
  const net = total - vat;
  if (!Number.isSafeInteger(total) || total <= 0 || vat < 0 || net < 0) {
    throw new Error('Số tiền điều chỉnh không hợp lệ.');
  }

  // Plain Vietnamese choices map cleanly behind the scenes
  if (usageChoice === 'not_used_yet') {
    return {
      usageChoice,
      label: 'Chưa sử dụng (giữ nguyên khoản trả trước / nạp quỹ)',
      postsGl: false,
      lines: [],
      impact: { tk331Delta: 0, tk6427Delta: 0, tk242Delta: 0, tk1331Delta: 0 },
    };
  }

  let debitLines = [];
  if (Array.isArray(splitLines) && splitLines.length > 0) {
    let sumSplit = 0;
    debitLines = splitLines.map((ln) => {
      const acc = String(ln.account || '').replace(/^TK\s*/i, '').trim();
      const val = Math.round(Number(ln.amount || 0));
      if (!/^\d{3,6}$/.test(acc) || val <= 0) throw new Error('Dòng tách tài khoản chi phí/trả trước không hợp lệ.');
      sumSplit += val;
      return { account: acc, debit: val, credit: 0, note: String(ln.note || '').trim() };
    });
    if (sumSplit !== net) {
      throw new Error(`Tổng các dòng chi phí (${sumSplit.toLocaleString('vi-VN')} đ) phải bằng giá chưa thuế (${net.toLocaleString('vi-VN')} đ).`);
    }
  } else {
    const cleanAcc = String(usageChoice === 'multi_month' ? '242' : (expenseAccount || '6427')).replace(/^TK\s*/i, '').trim();
    debitLines = [{
      account: cleanAcc,
      debit: net,
      credit: 0,
      note: usageChoice === 'multi_month' ? 'Dịch vụ sử dụng nhiều tháng (chờ phân bổ)' : 'Dịch vụ đã sử dụng trong kỳ',
    }];
  }

  const lines = [
    ...debitLines,
    ...(vat > 0 ? [{ account: '1331', debit: vat, credit: 0, note: 'Thuế GTGT đầu vào được khấu trừ' }] : []),
    { account: '331', debit: 0, credit: total, note: 'Kết chuyển khoản đã trả trước nhà cung cấp' },
  ];
  const sumByPrefix = (prefix) => lines.filter((l) => l.account.startsWith(prefix)).reduce((s, l) => s + l.debit - l.credit, 0);

  return {
    usageChoice,
    label: usageChoice === 'multi_month' ? 'Sử dụng nhiều tháng' : 'Đã sử dụng',
    postsGl: true,
    entryDate,
    voucherCode,
    description,
    lines,
    impact: {
      tk331Delta: sumByPrefix('331'),
      tk6427Delta: sumByPrefix('642'),
      tk242Delta: sumByPrefix('242'),
      tk1331Delta: sumByPrefix('1331'),
    },
  };
}
