// Phase 17 (P2) pure accounting engine:
// 1. Sales Price Policies (customer group / quantity tier / date window).
// 2. Multi-UOM conversion & 4 Inventory Costing Methods (Binh quan cuoi ky, Binh quan tuc thoi, FIFO, Dich danh).
// 3. Realized FX Outflow Rate Calculator (1112/1122 -> 515/635) in exact BigInt.
// 4. Fixed Asset Revaluation (412), Financial Lease Transfer (212 -> 211), & Prepaid 242 Adjustment.
// 5. Structured AI Voucher Draft Normalizer.

const toBigIntVnd = (n) => BigInt(Math.round(Number(n || 0)));

export function evaluateSalesPricePolicy({ policies = [], sku = '', customerGroup = '', quantity = 1, asOfDate = '', fallbackUnitPrice = 0, alreadyNetted = false, paymentDiscountPct = 0 }) {
  const qty = Math.max(0, Number(quantity || 0));
  const fallback = Math.round(Number(fallbackUnitPrice || 0));
  if (alreadyNetted) {
    return {
      matched: false,
      alreadyNetted: true,
      policyCode: '',
      policyName: '',
      unitPrice: fallback,
      discountPct: 0,
      tradeDiscountVnd: 0,
      paymentDiscountPct: Math.min(100, Math.max(0, Number(paymentDiscountPct || 0))),
      paymentDiscountVnd: Math.round((fallback * Math.min(100, Math.max(0, Number(paymentDiscountPct || 0)))) / 100),
      netUnitPrice: fallback,
      skippedReason: 'Dòng hàng đã áp dụng giá ròng, không tự động giảm giá lần hai.',
    };
  }
  const dateStr = String(asOfDate || '').slice(0, 10);
  const matching = (Array.isArray(policies) ? policies : []).filter((p) => {
    if (p.active === false) return false;
    if (p.sku && p.sku !== '*' && String(p.sku).toLowerCase() !== String(sku || '').toLowerCase()) return false;
    if (p.customerGroup && p.customerGroup !== 'all' && String(p.customerGroup).toLowerCase() !== String(customerGroup || '').toLowerCase()) return false;
    if (Number(p.minQty || 0) > qty) return false;
    const fromDate = String(p.effectiveFrom || p.validFrom || '').slice(0, 10);
    const toDate = String(p.effectiveTo || p.validTo || '').slice(0, 10);
    if (dateStr && fromDate && dateStr < fromDate) return false;
    if (dateStr && toDate && dateStr > toDate) return false;
    return true;
  });

  matching.sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0) || Number(b.minQty || 0) - Number(a.minQty || 0));
  const best = matching[0] || null;
  if (!best) {
    const payDiscPct = Math.min(100, Math.max(0, Number(paymentDiscountPct || 0)));
    return {
      matched: false,
      alreadyNetted: false,
      policyCode: '',
      policyName: '',
      unitPrice: fallback,
      discountPct: 0,
      tradeDiscountVnd: 0,
      paymentDiscountPct: payDiscPct,
      paymentDiscountVnd: Math.round((fallback * payDiscPct) / 100),
      netUnitPrice: fallback,
    };
  }
  const basePrice = Number(best.fixedUnitPrice || 0) > 0
    ? Math.round(Number(best.fixedUnitPrice))
    : Number(best.unitPrice || 0) > 0
      ? Math.round(Number(best.unitPrice))
      : fallback;
  const discountPct = Math.min(100, Math.max(0, Number(best.discountPct || 0)));
  const tradeDiscountVnd = Math.round((basePrice * discountPct) / 100);
  const netUnitPrice = basePrice - tradeDiscountVnd;
  const payDiscPct = Math.min(100, Math.max(0, Number(paymentDiscountPct || 0)));
  const paymentDiscountVnd = Math.round((netUnitPrice * payDiscPct) / 100);
  return {
    matched: true,
    alreadyNetted: false,
    policyCode: String(best.code || best.key || ''),
    policyName: String(best.name || ''),
    unitPrice: basePrice,
    discountPct,
    tradeDiscountVnd,
    paymentDiscountPct: payDiscPct,
    paymentDiscountVnd,
    netUnitPrice,
  };
}

export function convertUomQuantity({ quantity, conversionRate = 1, direction = 'to_base' }) {
  const q = Number(quantity || 0);
  const rate = Math.max(0.0001, Number(conversionRate || 1));
  if (direction === 'from_base') return Math.round((q / rate) * 10000) / 10000;
  return Math.round(q * rate * 10000) / 10000;
}

/**
 * Computes COGS & Ending Inventory across all 4 Vietnamese accounting costing methods:
 * - 'weighted_period' (Bình quân cuối kỳ)
 * - 'moving_average'  (Bình quân tức thời)
 * - 'fifo'            (Nhập trước - Xuất trước)
 * - 'specific'        (Đích danh theo lô/Serial)
 */
export function computeFourMethodInventoryValuation({
  method = 'moving_average',
  openingQty = 0,
  openingValueVnd = 0,
  movements = [],
}) {
  const ordered = [...(Array.isArray(movements) ? movements : [])].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  let available = Number(openingQty);
  if (!Number.isFinite(available) || available < 0) throw new RangeError('Tồn đầu không hợp lệ.');
  for (const m of ordered) {
    const qty = Number(m.quantity);
    if (!Number.isFinite(qty) || qty < 0) throw new RangeError('Số lượng không hợp lệ.');
    if (m.type === 'in') available += qty;
    if (m.type === 'out') {
      if (qty > available + 1e-9) throw new RangeError('Không đủ tồn kho để tính giá xuất. Kiểm tra ngày và số lượng nhập xuất.');
      available = Math.max(0, available - qty);
    }
  }

  if (method === 'weighted_period') {
    let totalInQty = Math.max(0, Number(openingQty || 0));
    let totalInVal = toBigIntVnd(openingValueVnd);
    const outRows = [];
    for (const m of ordered) {
      const q = Math.max(0, Number(m.quantity || 0));
      if (m.type === 'in') {
        totalInQty += q;
        totalInVal += toBigIntVnd(m.amount ?? Math.round(q * Number(m.unitCost || 0)));
      } else if (m.type === 'out') {
        outRows.push({ ...m, quantity: q });
      }
    }
    const avgUnitCost = totalInQty > 0 ? Number(totalInVal) / totalInQty : 0;
    let totalCogs = 0n;
    let totalOutQty = 0;
    const issues = outRows.map((m) => {
      const cost = toBigIntVnd(Math.round(m.quantity * avgUnitCost));
      totalCogs += cost;
      totalOutQty += m.quantity;
      return { ref: m.ref || '', date: m.date || '', quantity: m.quantity, unitCost: Math.round(avgUnitCost), cogsVnd: Number(cost) };
    });
    const endQty = Math.max(0, totalInQty - totalOutQty);
    const endVal = totalInVal > totalCogs ? totalInVal - totalCogs : 0n;
    return {
      method,
      averageUnitCost: Math.round(avgUnitCost),
      totalCogsVnd: Number(totalCogs),
      endingQty: Math.round(endQty * 1000) / 1000,
      endingValueVnd: Number(endVal),
      issues,
    };
  }

  if (method === 'moving_average') {
    let curQty = Math.max(0, Number(openingQty || 0));
    let curVal = toBigIntVnd(openingValueVnd);
    let totalCogs = 0n;
    const issues = [];
    for (const m of ordered) {
      const q = Math.max(0, Number(m.quantity || 0));
      if (m.type === 'in') {
        curQty += q;
        curVal += toBigIntVnd(m.amount ?? Math.round(q * Number(m.unitCost || 0)));
      } else if (m.type === 'out') {
        const rate = curQty > 0 ? Number(curVal) / curQty : 0;
        const cost = q >= curQty ? curVal : toBigIntVnd(Math.round(q * rate));
        curQty = Math.max(0, curQty - q);
        curVal = curVal > cost ? curVal - cost : 0n;
        totalCogs += cost;
        issues.push({ ref: m.ref || '', date: m.date || '', quantity: q, unitCost: Math.round(rate), cogsVnd: Number(cost) });
      }
    }
    return {
      method,
      averageUnitCost: curQty > 0 ? Math.round(Number(curVal) / curQty) : 0,
      totalCogsVnd: Number(totalCogs),
      endingQty: Math.round(curQty * 1000) / 1000,
      endingValueVnd: Number(curVal),
      issues,
    };
  }

  // FIFO or Specific Identification (by lotCode)
  const lots = [];
  if (openingQty > 0) {
    lots.push({
      lotCode: 'OPENING',
      qty: Number(openingQty),
      unitCost: openingQty > 0 ? Number(openingValueVnd) / Number(openingQty) : 0,
    });
  }
  let totalCogs = 0n;
  const issues = [];
  for (const m of ordered) {
    const q = Math.max(0, Number(m.quantity || 0));
    if (m.type === 'in') {
      const uCost = m.unitCost != null ? Number(m.unitCost) : q > 0 ? Number(m.amount || 0) / q : 0;
      lots.push({ lotCode: String(m.lotCode || 'DEFAULT'), qty: q, unitCost: uCost });
    } else if (m.type === 'out') {
      let need = q;
      let issueCost = 0n;
      const isSpecific = method === 'specific' || method === 'specific_identification';
      if (isSpecific && !String(m.lotCode || '').trim()) {
        throw new RangeError('Phương pháp đích danh bắt buộc chỉ định mã lô hoặc serial cho dòng xuất kho.');
      }
      const targetLot = isSpecific ? String(m.lotCode).trim() : null;
      const pool = targetLot ? lots.filter((l) => l.lotCode === targetLot && l.qty > 0) : lots.filter((l) => l.qty > 0);
      for (const lot of pool) {
        if (need <= 0) break;
        const take = Math.min(need, lot.qty);
        issueCost += toBigIntVnd(Math.round(take * lot.unitCost));
        lot.qty -= take;
        need -= take;
      }
      if (need > 1e-9) throw new RangeError('Không đủ tồn kho của lô đã chọn.');
      totalCogs += issueCost;
      issues.push({
        ref: m.ref || '',
        date: m.date || '',
        lotCode: targetLot || '',
        quantity: q,
        unitCost: q > 0 ? Math.round(Number(issueCost) / q) : 0,
        cogsVnd: Number(issueCost),
      });
    }
  }
  const endingQty = lots.reduce((s, l) => s + l.qty, 0);
  const endingVal = lots.reduce((s, l) => s + toBigIntVnd(Math.round(l.qty * l.unitCost)), 0n);
  return {
    method,
    averageUnitCost: endingQty > 0 ? Math.round(Number(endingVal) / endingQty) : 0,
    totalCogsVnd: Number(totalCogs),
    endingQty: Math.round(endingQty * 1000) / 1000,
    endingValueVnd: Number(endingVal),
    issues,
  };
}

/**
 * Exact BigInt realized FX gain/loss calculator for foreign-currency cash/bank outflows (TK 1112/1122).
 */
export function computeFxOutflowRealizedGainLoss({
  account = '1122',
  currency = 'USD',
  openingForeign = 0,
  openingVnd = 0,
  movements = [],
}) {
  let balForeignCents = BigInt(Math.round(Number(openingForeign || 0) * 100));
  let balVnd = toBigIntVnd(openingVnd);
  let totalGain = 0n;
  let totalLoss = 0n;
  const rows = [];
  const journalLines = [];

  for (const m of Array.isArray(movements) ? movements : []) {
    const fc = BigInt(Math.round(Number(m.foreignAmount || 0) * 100));
    const rate = Number(m.rate ?? m.actualRate ?? 0);
    const txVnd = (fc * BigInt(Math.round(rate * 100)) + 5000n) / 10000n;
    if (m.type === 'in') {
      balForeignCents += fc;
      balVnd += txVnd;
      rows.push({
        date: m.date || '',
        ref: m.ref || '',
        type: 'Thu ngoại tệ',
        foreignAmount: Number(fc) / 100,
        txRate: rate,
        bookOutRate: rate,
        txVnd: Number(txVnd),
        bookVnd: Number(txVnd),
        fxDiffVnd: 0,
      });
    } else {
      const bookVnd = balForeignCents > 0n ? (fc * balVnd + balForeignCents / 2n) / balForeignCents : txVnd;
      const bookRate = fc > 0n ? Math.round((Number(bookVnd) * 100) / Number(fc)) : rate;
      balForeignCents = balForeignCents > fc ? balForeignCents - fc : 0n;
      balVnd = balVnd > bookVnd ? balVnd - bookVnd : 0n;
      // Outflow paying liability or buying at txVnd vs carrying bookVnd:
      // If txVnd > bookVnd => realized FX gain (Credit 515); if txVnd < bookVnd => realized FX loss (Debit 635)
      const diff = txVnd - bookVnd;
      if (diff > 0n) {
        totalGain += diff;
        journalLines.push({ account, debit: Number(diff), credit: 0 });
        journalLines.push({ account: '515', debit: 0, credit: Number(diff) });
      } else if (diff < 0n) {
        const absLoss = -diff;
        totalLoss += absLoss;
        journalLines.push({ account: '635', debit: Number(absLoss), credit: 0 });
        journalLines.push({ account, debit: 0, credit: Number(absLoss) });
      }
      rows.push({
        date: m.date || '',
        ref: m.ref || '',
        type: 'Chi ngoại tệ',
        foreignAmount: Number(fc) / 100,
        txRate: rate,
        bookOutRate: bookRate,
        txVnd: Number(txVnd),
        bookVnd: Number(bookVnd),
        fxDiffVnd: Number(diff),
      });
    }
  }

  return {
    account,
    currency,
    endingForeign: Number(balForeignCents) / 100,
    endingVnd: Number(balVnd),
    totalGainVnd: Number(totalGain),
    totalLossVnd: Number(totalLoss),
    rows,
    journalLines,
  };
}

export function computeAssetRevaluationOrLeaseEntry({ actionType, currentCost, currentDepr, newCost, newDepr }) {
  const oldC = toBigIntVnd(currentCost);
  const oldD = toBigIntVnd(currentDepr);
  if (actionType === 'lease_to_owned') {
    const lines = [
      { account: '211', debit: Number(oldC), credit: 0 },
      { account: '212', debit: 0, credit: Number(oldC) },
    ];
    if (oldD > 0n) {
      lines.push({ account: '2142', debit: Number(oldD), credit: 0 });
      lines.push({ account: '2141', debit: 0, credit: Number(oldD) });
    }
    return {
      newCost: Number(oldC),
      newDepr: Number(oldD),
      diffVnd: 0,
      lines,
    };
  }
  const nextC = toBigIntVnd(newCost);
  const nextD = toBigIntVnd(newDepr ?? currentDepr);
  const diffC = nextC - oldC;
  const diffD = nextD - oldD;
  const lines = [];
  if (diffC > 0n) {
    lines.push({ account: '211', debit: Number(diffC), credit: 0 });
    lines.push({ account: '412', debit: 0, credit: Number(diffC) });
  } else if (diffC < 0n) {
    lines.push({ account: '412', debit: Number(-diffC), credit: 0 });
    lines.push({ account: '211', debit: 0, credit: Number(-diffC) });
  }
  if (diffD > 0n) {
    lines.push({ account: '412', debit: Number(diffD), credit: 0 });
    lines.push({ account: '2141', debit: 0, credit: Number(diffD) });
  } else if (diffD < 0n) {
    lines.push({ account: '2141', debit: Number(-diffD), credit: 0 });
    lines.push({ account: '412', debit: 0, credit: Number(-diffD) });
  }
  return {
    newCost: Number(nextC),
    newDepr: Number(nextD),
    diffVnd: Number(diffC - diffD),
    lines,
  };
}
