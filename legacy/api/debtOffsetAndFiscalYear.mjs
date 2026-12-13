function normalizePartnerKey(taxCode, name) {
  const mst = String(taxCode || '').replace(/\s+/g, '').trim().toUpperCase();
  if (mst) return `mst:${mst}`;
  const cleanName = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return cleanName ? `name:${cleanName}` : '';
}

function docRemaining(doc) {
  if (!doc) return 0;
  if (doc.remainingAmount !== undefined && doc.remainingAmount !== null) {
    return Math.max(0, Math.round(Number(doc.remainingAmount) || 0));
  }
  const total = Math.max(0, Math.round(Number(doc.finalAmount ?? doc.totalAmount ?? 0)));
  const paid = Math.max(0, Math.round(Number(doc.paidAmount ?? 0)));
  return Math.max(0, total - paid);
}

/**
 * Finds partners that simultaneously have open AR (131) and open AP (331) balances eligible for offsetting.
 */
export function computeDebtOffsetCandidates(salesDocs = [], purchaseDocs = []) {
  const map = new Map();
  const skipStatuses = new Set(['Đã hủy', 'Bản nháp', 'Báo giá']);

  const ensurePartner = (doc) => {
    const partnerName = String(doc.partnerName || doc.customerName || doc.supplierName || '').trim();
    const taxCode = String(doc.partnerTaxCode || doc.taxCode || '').trim();
    const key = normalizePartnerKey(taxCode, partnerName);
    if (!key) return null;
    if (!map.has(key)) {
      map.set(key, {
        partnerKey: key,
        partnerName: partnerName || taxCode,
        taxCode,
        receivableTotal: 0,
        payableTotal: 0,
        salesVouchers: [],
        purchaseVouchers: [],
      });
    }
    const entry = map.get(key);
    if (!entry.partnerName && partnerName) entry.partnerName = partnerName;
    if (!entry.taxCode && taxCode) entry.taxCode = taxCode;
    return entry;
  };

  for (const doc of salesDocs || []) {
    if (!doc || skipStatuses.has(String(doc.status || ''))) continue;
    const rem = docRemaining(doc);
    if (rem <= 0) continue;
    const partner = ensurePartner(doc);
    if (!partner) continue;
    partner.receivableTotal += rem;
    partner.salesVouchers.push({
      key: String(doc.key || doc._key || doc.id || ''),
      code: String(doc.documentNumber || doc.code || doc.key || ''),
      documentDate: String(doc.documentDate || doc.date || '').slice(0, 10),
      dueDate: String(doc.dueDate || doc.documentDate || '').slice(0, 10),
      remainingAmount: rem,
    });
  }

  for (const doc of purchaseDocs || []) {
    if (!doc || skipStatuses.has(String(doc.status || ''))) continue;
    const rem = docRemaining(doc);
    if (rem <= 0) continue;
    const partner = ensurePartner(doc);
    if (!partner) continue;
    partner.payableTotal += rem;
    partner.purchaseVouchers.push({
      key: String(doc.key || doc._key || doc.id || ''),
      code: String(doc.documentNumber || doc.code || doc.key || ''),
      documentDate: String(doc.documentDate || doc.date || '').slice(0, 10),
      dueDate: String(doc.dueDate || doc.documentDate || '').slice(0, 10),
      remainingAmount: rem,
    });
  }

  return Array.from(map.values())
    .filter((p) => p.receivableTotal > 0 && p.payableTotal > 0)
    .map((p) => ({
      ...p,
      salesVouchers: p.salesVouchers.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      purchaseVouchers: p.purchaseVouchers.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      maxOffsetAmount: Math.min(p.receivableTotal, p.payableTotal),
    }))
    .sort((a, b) => b.maxOffsetAmount - a.maxOffsetAmount);
}

/**
 * Computes exact opening balance lines for `toYear` from posted GL entries through `${fromYear}-12-31`.
 * - Transfers Balance Sheet accounts (classes 1..4).
 * - Rolls current-year profit/loss (4212 and any unclosed classes 5..9) into 4211 (Prior-year undistributed earnings).
 * - Guarantees totalDebit === totalCredit.
 */
export function computeFiscalYearRollover(glEntries = [], fromYear, toYear) {
  const fyFrom = Number(fromYear);
  const fyTo = Number(toYear);
  if (!Number.isInteger(fyFrom) || !Number.isInteger(fyTo) || fyTo !== fyFrom + 1) {
    throw new Error('Năm chuyển số dư không hợp lệ (năm đích phải liền sau năm nguồn).');
  }
  const cutoffDate = `${fyFrom}-12-31`;
  const accMap = new Map();
  const addAcc = (code, dr, cr) => {
    const cur = accMap.get(code) || { debit: 0, credit: 0 };
    cur.debit += Math.round(Number(dr || 0));
    cur.credit += Math.round(Number(cr || 0));
    accMap.set(code, cur);
  };

  let sourceEntryCount = 0;
  for (const entry of glEntries || []) {
    if (!entry || (entry.status && entry.status !== 'Đã ghi sổ cái')) continue;
    const d = String(entry.entryDate || '').slice(0, 10);
    if (!d || d > cutoffDate) continue;
    sourceEntryCount += 1;
    const lines = Array.isArray(entry.lines) && entry.lines.length > 0
      ? entry.lines
      : [
        ...(entry.debitAccount ? [{ account: entry.debitAccount, debit: Number(entry.amount || 0), credit: 0 }] : []),
        ...(entry.creditAccount ? [{ account: entry.creditAccount, debit: 0, credit: Number(entry.amount || 0) }] : []),
      ];
    for (const l of lines) {
      const code = String(l.account || '').replace(/^TK\s*/i, '').trim();
      if (!code) continue;
      addAcc(code, l.debit, l.credit);
    }
  }

  let retainedNetCredit = 0; // positive = credit balance (profit), negative = debit balance (loss)
  const carryMap = new Map();
  for (const [code, val] of accMap.entries()) {
    const netDr = val.debit - val.credit;
    if (netDr === 0) continue;
    const first = code[0];
    if (['5', '6', '7', '8', '9'].includes(first) || code === '4212') {
      retainedNetCredit += -netDr;
    } else if (code === '4211') {
      retainedNetCredit += -netDr;
    } else if (['1', '2', '3', '4'].includes(first)) {
      carryMap.set(code, netDr);
    }
  }

  if (retainedNetCredit !== 0) {
    carryMap.set('4211', -retainedNetCredit);
  }

  const lines = Array.from(carryMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([account, netDr]) => ({
      account,
      debit: netDr > 0 ? netDr : 0,
      credit: netDr < 0 ? Math.abs(netDr) : 0,
    }))
    .filter((l) => l.debit > 0 || l.credit > 0);

  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);

  return {
    fromYear: String(fyFrom),
    toYear: String(fyTo),
    cutoffDate,
    openingDate: `${fyTo}-01-01`,
    sourceEntryCount,
    retainedEarnings4211NetCredit: retainedNetCredit,
    totalDebit,
    totalCredit,
    balanced: totalDebit === totalCredit && lines.length > 0,
    lines,
  };
}
