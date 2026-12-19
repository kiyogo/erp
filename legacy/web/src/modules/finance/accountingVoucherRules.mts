/**
 * Pure Vietnam Accounting & Tax Voucher Rules (TT 133/2016, TT 99/2025, Law 48/2024/QH15, Decree 181/2025/ND-CP).
 * Zero DOM/React imports so both frontend UI and Node test runner execute the exact same authoritative logic.
 */

export type SaleBusinessMode = 'domestic_goods' | 'service' | 'export';
export type PurchaseBusinessMode =
  | 'domestic_stock'
  | 'domestic_non_stock'
  | 'import_stock'
  | 'import_non_stock';
export type VoucherPaymentMode = 'credit' | 'immediate';
export type VoucherPaymentChannel = 'cash' | 'bank';

export interface NonCashVatEvaluation {
  threshold: number;
  eligible: boolean;
  requiresBankProof: boolean;
  warning: string;
}

/**
 * Luật Thuế GTGT 48/2024/QH15 & Nghị định 181/2025/NĐ-CP:
 * Từ 01/07/2025, hóa đơn mua hàng hóa, dịch vụ có tổng thanh toán từ 5.000.000 đ trở lên
 * bắt buộc có chứng từ thanh toán không dùng tiền mặt để được khấu trừ thuế GTGT đầu vào
 * (trước 01/07/2025 áp dụng ngưỡng 20.000.000 đ).
 */
export function evaluateNonCashVatRule(input: {
  totalAmount: number;
  vatAmount: number;
  paymentMode: VoucherPaymentMode;
  paymentChannel: VoucherPaymentChannel;
  documentDate: string;
}): NonCashVatEvaluation {
  const total = Math.max(0, Math.round(Number(input.totalAmount) || 0));
  const vat = Math.max(0, Math.round(Number(input.vatAmount) || 0));
  const dateStr = String(input.documentDate || '').slice(0, 10);
  const threshold = !dateStr || dateStr >= '2025-07-01' ? 5_000_000 : 20_000_000;
  const requiresBankProof = vat > 0 && total >= threshold;

  if (!requiresBankProof) {
    return { threshold, eligible: true, requiresBankProof: false, warning: '' };
  }

  if (input.paymentMode === 'immediate' && input.paymentChannel === 'cash') {
    return {
      threshold,
      eligible: false,
      requiresBankProof: true,
      warning: `Tổng thanh toán ${total.toLocaleString('vi-VN')} đ đạt ngưỡng từ ${threshold.toLocaleString('vi-VN')} đ. Thanh toán tiền mặt không đủ điều kiện khấu trừ thuế GTGT đầu vào theo Luật Thuế GTGT 48/2024/QH15 và NĐ 181/2025/NĐ-CP.`,
    };
  }

  if (input.paymentMode === 'credit') {
    return {
      threshold,
      eligible: true,
      requiresBankProof: true,
      warning: `Chứng từ mua chịu từ ${threshold.toLocaleString('vi-VN')} đ: được tạm khấu trừ theo hợp đồng trả chậm, bắt buộc thanh toán chuyển khoản không dùng tiền mặt khi đến hạn.`,
    };
  }

  return { threshold, eligible: true, requiresBankProof: true, warning: '' };
}

export interface SuggestedJournalLine {
  account: string;
  label: string;
  debit: number;
  credit: number;
}

export function suggestSaleVoucherAccounts(input: {
  mode: SaleBusinessMode;
  paymentMode: VoucherPaymentMode;
  paymentChannel: VoucherPaymentChannel;
  netAmount: number;
  vatAmount: number;
  includeStockOut?: boolean;
  estimatedCogs?: number;
}): { lines: SuggestedJournalLine[]; totalDebit: number; totalCredit: number; balanced: boolean } {
  const net = Math.max(0, Math.round(Number(input.netAmount) || 0));
  const vat = Math.max(0, Math.round(Number(input.vatAmount) || 0));
  const total = net + vat;
  const debitAcct =
    input.paymentMode === 'immediate'
      ? input.paymentChannel === 'bank'
        ? { account: '1121', label: 'Tiền gửi ngân hàng' }
        : { account: '1111', label: 'Tiền mặt tại quỹ' }
      : { account: '131', label: 'Phải thu của khách hàng' };

  const revenueAcct =
    input.mode === 'service'
      ? { account: '5113', label: 'Doanh thu cung cấp dịch vụ' }
      : { account: '5111', label: 'Doanh thu bán hàng hóa' };

  const lines: SuggestedJournalLine[] = [];
  if (total > 0) {
    lines.push({ account: debitAcct.account, label: debitAcct.label, debit: total, credit: 0 });
  }
  if (net > 0) {
    lines.push({ account: revenueAcct.account, label: revenueAcct.label, debit: 0, credit: net });
  }
  if (vat > 0) {
    lines.push({ account: '33311', label: 'Thuế GTGT đầu ra theo hóa đơn', debit: 0, credit: vat });
  }

  const cogs = Math.max(0, Math.round(Number(input.estimatedCogs) || 0));
  if (input.includeStockOut && cogs > 0) {
    lines.push({ account: '632', label: 'Giá vốn hàng bán', debit: cogs, credit: 0 });
    lines.push({ account: '1561', label: 'Xuất kho hàng hóa', debit: 0, credit: cogs });
  }

  const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
  return { lines, totalDebit, totalCredit, balanced: totalDebit === totalCredit };
}

export function suggestPurchaseVoucherAccounts(input: {
  mode: PurchaseBusinessMode;
  paymentMode: VoucherPaymentMode;
  paymentChannel: VoucherPaymentChannel;
  netAmount: number;
  vatAmount: number;
  freightCost?: number;
  expenseAccount?: string;
  vatDeductible?: boolean;
}): { lines: SuggestedJournalLine[]; totalDebit: number; totalCredit: number; balanced: boolean } {
  const net = Math.max(0, Math.round(Number(input.netAmount) || 0));
  const vat = Math.max(0, Math.round(Number(input.vatAmount) || 0));
  const freight = Math.max(0, Math.round(Number(input.freightCost) || 0));
  const vatDeductible = input.vatDeductible !== false;
  const isStock = input.mode === 'domestic_stock' || input.mode === 'import_stock';
  const baseDebitAccount = isStock
    ? { account: '1561', label: 'Giá mua hàng hóa nhập kho' }
    : { account: String(input.expenseAccount || '6427').trim() || '6427', label: 'Chi phí dịch vụ mua ngoài' };

  const creditAcct =
    input.paymentMode === 'immediate'
      ? input.paymentChannel === 'bank'
        ? { account: '1121', label: 'Tiền gửi ngân hàng' }
        : { account: '1111', label: 'Tiền mặt tại quỹ' }
      : { account: '331', label: 'Phải trả cho người bán' };

  const lines: SuggestedJournalLine[] = [];
  const capitalizedBase = net + (vatDeductible ? 0 : vat);
  if (capitalizedBase > 0) {
    lines.push({
      account: baseDebitAccount.account,
      label: vatDeductible ? baseDebitAccount.label : `${baseDebitAccount.label} (gồm VAT không khấu trừ)`,
      debit: capitalizedBase,
      credit: 0,
    });
  }
  if (freight > 0) {
    lines.push({
      account: isStock ? '1562' : baseDebitAccount.account,
      label: isStock ? 'Chi phí thu mua hàng hóa phân bổ' : 'Chi phí mua hàng đi kèm',
      debit: freight,
      credit: 0,
    });
  }
  if (vat > 0 && vatDeductible) {
    lines.push({ account: '1331', label: 'Thuế GTGT đầu vào được khấu trừ', debit: vat, credit: 0 });
  }

  const totalPayable = net + vat + freight;
  if (totalPayable > 0) {
    lines.push({ account: creditAcct.account, label: creditAcct.label, debit: 0, credit: totalPayable });
  }

  const totalDebit = lines.reduce((sum, line) => sum + line.debit, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit, 0);
  return { lines, totalDebit, totalCredit, balanced: totalDebit === totalCredit };
}

export interface FreightAllocationLine {
  id: string;
  name: string;
  baseAmount: number;
  allocatedFreight: number;
  landedCost: number;
}

/** Phân bổ chi phí mua hàng (vận chuyển, bốc dỡ) theo tỷ lệ giá trị từng dòng hàng, bảo đảm tổng phân bổ khớp đúng từng đồng. */
export function allocatePurchaseFreightCosts(
  lines: Array<{ id: string; name: string; amount: number }>,
  totalFreight: number,
): FreightAllocationLine[] {
  const freight = Math.max(0, Math.round(Number(totalFreight) || 0));
  if (!lines.length) return [];
  const totalBase = lines.reduce((sum, l) => sum + Math.max(0, Math.round(Number(l.amount) || 0)), 0);
  if (freight === 0 || totalBase === 0) {
    return lines.map((l) => {
      const base = Math.max(0, Math.round(Number(l.amount) || 0));
      return { id: l.id, name: l.name, baseAmount: base, allocatedFreight: 0, landedCost: base };
    });
  }

  let allocatedSoFar = 0;
  return lines.map((l, idx) => {
    const base = Math.max(0, Math.round(Number(l.amount) || 0));
    const isLast = idx === lines.length - 1;
    const share = isLast ? freight - allocatedSoFar : Math.round((freight * base) / totalBase);
    allocatedSoFar += share;
    return {
      id: l.id,
      name: l.name,
      baseAmount: base,
      allocatedFreight: share,
      landedCost: base + share,
    };
  });
}

export interface OpeningBalanceRow {
  account: string;
  debit: number;
  credit: number;
}

export function validateOpeningBalanceLines(rows: OpeningBalanceRow[], fiscalYear: number, entryDate: string) {
  const cleaned = rows
    .map((r) => ({
      account: String(r.account || '').trim(),
      debit: Math.max(0, Math.round(Number(r.debit) || 0)),
      credit: Math.max(0, Math.round(Number(r.credit) || 0)),
    }))
    .filter((r) => r.account && (r.debit > 0 || r.credit > 0));

  const totalDebit = cleaned.reduce((sum, r) => sum + r.debit, 0);
  const totalCredit = cleaned.reduce((sum, r) => sum + r.credit, 0);
  const diff = totalDebit - totalCredit;

  if (cleaned.length < 2) {
    return { valid: false, totalDebit, totalCredit, diff, error: 'Cần nhập ít nhất 2 dòng tài khoản có số dư đầu kỳ.', payload: null };
  }
  if (cleaned.some((r) => r.debit > 0 && r.credit > 0)) {
    return { valid: false, totalDebit, totalCredit, diff, error: 'Mỗi dòng tài khoản đầu kỳ chỉ nhập bên Nợ hoặc bên Có.', payload: null };
  }
  if (diff !== 0) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      diff,
      error: `Bảng số dư đầu kỳ chưa cân đối: Tổng Nợ (${totalDebit.toLocaleString('vi-VN')} đ) lệch Tổng Có (${totalCredit.toLocaleString('vi-VN')} đ) là ${Math.abs(diff).toLocaleString('vi-VN')} đ.`,
      payload: null,
    };
  }

  return {
    valid: true,
    totalDebit,
    totalCredit,
    diff: 0,
    error: '',
    payload: {
      voucherCode: `SDDK-${fiscalYear}`,
      entryDate,
      description: `Nhập số dư ban đầu năm tài chính ${fiscalYear}`,
      lines: cleaned,
    },
  };
}

export interface ReconciliationItem {
  key: string;
  label: string;
  accounts: string;
  glBalance: number;
  subLedgerBalance: number;
  diff: number;
  status: 'matched' | 'mismatch';
  route: string;
  note: string;
}

type ReconciliationEntry = {
  status?: string;
  sourceModule?: string;
  debitAccount?: string;
  creditAccount?: string;
  amount?: number;
  lines?: Array<{ account: string; debit: number; credit: number }>;
};

function glNetByPrefix(
  glEntries: ReconciliationEntry[],
  prefixes: string[],
  nature: 'debit' | 'credit' | 'outputVat',
): number {
  let debit = 0;
  let credit = 0;
  const matches = (acct: string) => prefixes.some((p) => String(acct || '').trim().startsWith(p));
  for (const entry of glEntries) {
    if (entry.status && entry.status !== 'Đã ghi sổ cái') continue;
    // Nộp và khấu trừ thuế làm giảm dư Có nhưng không làm giảm thuế bán ra.
    const includeDebit = nature !== 'outputVat' || entry.sourceModule === 'einvoice_output_vat';
    if (nature === 'outputVat' && ['vat_netting_close', 'general_ledger_close'].includes(entry.sourceModule || '')) continue;
    if (Array.isArray(entry.lines) && entry.lines.length > 0) {
      for (const line of entry.lines) {
        if (matches(line.account)) {
          if (includeDebit) debit += Number(line.debit) || 0;
          credit += Number(line.credit) || 0;
        }
      }
    } else {
      const amt = Number(entry.amount) || 0;
      if (includeDebit && entry.debitAccount && matches(entry.debitAccount)) debit += amt;
      if (entry.creditAccount && matches(entry.creditAccount)) credit += amt;
    }
  }
  return Math.round(nature === 'debit' ? debit - credit : credit - debit);
}

/** Đối chiếu Sổ cái với 6 phân hệ chi tiết (chuẩn Báo cáo đối chiếu chứng từ & sổ sách). */
export function computeSubLedgerReconciliation(input: {
  glEntries: ReconciliationEntry[];
  cashAndBankBookBalance: number;
  receivableSubLedger: number;
  payableSubLedger: number;
  inventorySubLedger: number;
  vatOutputSubLedger: number;
  fixedAssetNetBookValue: number;
}): ReconciliationItem[] {
  const rows: Array<Omit<ReconciliationItem, 'diff' | 'status'>> = [
    {
      key: 'cash-bank',
      label: 'Tiền mặt và Tiền gửi ngân hàng',
      accounts: 'TK 111, 112',
      glBalance: glNetByPrefix(input.glEntries, ['111', '112'], 'debit'),
      subLedgerBalance: Math.round(Number(input.cashAndBankBookBalance) || 0),
      route: '/admin/finance/cash/transactions',
      note: 'So sánh số dư Nợ TK 111/112 trên Sổ cái với tổng số dư sổ quỹ và tài khoản ngân hàng.',
    },
    {
      key: 'ar-131',
      label: 'Công nợ phải thu khách hàng',
      accounts: 'TK 131',
      glBalance: glNetByPrefix(input.glEntries, ['131'], 'debit'),
      subLedgerBalance: Math.round(Number(input.receivableSubLedger) || 0),
      route: '/admin/finance/sales/orders',
      note: 'So sánh số dư TK 131 với tổng còn phải thu trên chứng từ bán hàng.',
    },
    {
      key: 'ap-331',
      label: 'Công nợ phải trả nhà cung cấp',
      accounts: 'TK 331',
      glBalance: glNetByPrefix(input.glEntries, ['331'], 'credit'),
      subLedgerBalance: Math.round(Number(input.payableSubLedger) || 0),
      route: '/admin/finance/purchasing/orders',
      note: 'So sánh số dư Có TK 331 với tổng còn phải trả trên chứng từ mua hàng.',
    },
    {
      key: 'inv-156',
      label: 'Giá trị hàng tồn kho',
      accounts: 'TK 156, 152, 155',
      glBalance: glNetByPrefix(input.glEntries, ['156', '152', '155'], 'debit'),
      subLedgerBalance: Math.round(Number(input.inventorySubLedger) || 0),
      route: '/admin/finance/inventory/catalog',
      note: 'So sánh số dư kho trên Sổ cái với tổng giá trị tồn kho danh mục hàng hóa.',
    },
    {
      key: 'vat-33311',
      label: 'Thuế GTGT đầu ra theo hóa đơn',
      accounts: 'TK 33311',
      glBalance: glNetByPrefix(input.glEntries, ['33311'], 'outputVat'),
      subLedgerBalance: Math.round(Number(input.vatOutputSubLedger) || 0),
      route: '/admin/finance/tax/declaration',
      note: 'Đối chiếu phát sinh Có sau điều chỉnh giảm với hóa đơn có hiệu lực, chưa trừ số đã nộp hoặc khấu trừ.',
    },
    {
      key: 'fa-211',
      label: 'Tài sản cố định (giá trị còn lại)',
      accounts: 'TK 211 trừ 214',
      glBalance: glNetByPrefix(input.glEntries, ['211', '213'], 'debit') - glNetByPrefix(input.glEntries, ['214'], 'credit'),
      subLedgerBalance: Math.round(Number(input.fixedAssetNetBookValue) || 0),
      route: '/admin/assets/depreciation',
      note: 'So sánh nguyên giá trừ hao mòn lũy kế trên Sổ cái với sổ tài sản cố định.',
    },
  ];

  return rows.map((row) => {
    const diff = row.glBalance - row.subLedgerBalance;
    return {
      ...row,
      diff,
      status: Math.abs(diff) <= 1 ? 'matched' : 'mismatch',
    };
  });
}
