import { getFiscalQuarterDates } from '../shared/finance-periods.mjs';
import { monthDateRange } from './accountingPeriodLockAndAudit.mjs';
import { extractLinesFromGlEntry } from './ledgerPostingRules.mjs';
import { replacedInvoiceIds } from './invoiceLifecycle.mjs';
// VAT period-end netting (No 33311 / Co 1331), 3-way VAT reconciliation (Portal <-> Register <-> GL)
// and structured HTKK pre-export validation with deep-link fixes.

function toBigIntVnd(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0n;
  return BigInt(Math.round(n));
}

function toNum(big) {
  return Number(big);
}

function cleanDate(raw) {
  const s = String(raw || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

export function vatPeriodRange(period) {
  const quarter = getFiscalQuarterDates(period);
  return quarter ? { from: quarter.startDate, to: quarter.endDate } : monthDateRange(period);
}

export function vatPeriodForDates(from, to) {
  const month = from.slice(0, 7);
  const quarter = `${from.slice(0, 4)}-Q${Math.ceil(Number(from.slice(5, 7)) / 3)}`;
  return [month, quarter].find(key => {
    const range = vatPeriodRange(key);
    return range && range.from === from && range.to === to;
  }) || '';
}

export function computeVatClosingNetting({
  period,
  from,
  to,
  priorCarriedVat = 0,
  deductibleInputVat = 0,
  outputVat = 0,
  glEntries = [],
}) {
  const ct22 = toBigIntVnd(Math.max(0, Number(priorCarriedVat || 0)));
  const ct25 = toBigIntVnd(Math.max(0, Number(deductibleInputVat || 0)));
  const ct35 = toBigIntVnd(Math.max(0, Number(outputVat || 0)));
  const totalCreditAvailable = ct22 + ct25;
  const nettingAmount = totalCreditAvailable < ct35 ? totalCreditAvailable : ct35;
  const ct40Payable = ct35 > totalCreditAvailable ? ct35 - totalCreditAvailable : 0n;
  const ct43CarryForward = totalCreditAvailable > ct35 ? totalCreditAvailable - ct35 : 0n;

  const periodKey = String(period || (from ? from.slice(0, 7) : '')).trim();
  const existingClosing = (Array.isArray(glEntries) ? glEntries : []).find((e) => {
    if (!e || (e.status && e.status !== 'Đã ghi sổ cái')) return false;
    if (!['vat_netting_close', 'vat_declaration_01_gtgt'].includes(e.sourceModule)) return false;
    const reference = String(e.sourceReference || '').replace(/^vat_netting:/, '');
    if (reference && reference === periodKey) return true;
    const prior = vatPeriodRange(reference);
    const d = cleanDate(e.entryDate);
    return Boolean(from && to && ((prior && prior.from <= to && prior.to >= from) || (d >= from && d <= to)));
  }) || null;

  const entryDate = cleanDate(to) || cleanDate(from) || '';
  const voucherCode = `KCTGT-${periodKey.replace(/[^0-9A-Za-z]/g, '') || 'KY'}`;

  return {
    period: periodKey,
    from: cleanDate(from),
    to: cleanDate(to),
    indicators: {
      ct22_priorCarriedVat: toNum(ct22),
      ct25_deductibleInputVat: toNum(ct25),
      ct35_outputVat: toNum(ct35),
      totalCreditAvailable: toNum(totalCreditAvailable),
      nettingAmount: toNum(nettingAmount),
      ct40_vatPayable: toNum(ct40Payable),
      ct43_vatCarryForward: toNum(ct43CarryForward),
    },
    proposedEntry: nettingAmount > 0n
      ? {
          voucherCode,
          entryDate,
          debitAccount: '33311',
          creditAccount: '1331',
          amount: toNum(nettingAmount),
          description: `Kết chuyển khấu trừ thuế GTGT kỳ ${periodKey} (CT22: ${toNum(ct22).toLocaleString('vi-VN')} + CT25: ${toNum(ct25).toLocaleString('vi-VN')} đối trừ CT35: ${toNum(ct35).toLocaleString('vi-VN')})`,
          basis: `01/GTGT kỳ ${periodKey}`,
        }
      : null,
    alreadyPosted: Boolean(existingClosing),
    existingVoucher: existingClosing
      ? {
          key: existingClosing.key || existingClosing.id || '',
          voucherCode: existingClosing.voucherCode || '',
          entryDate: cleanDate(existingClosing.entryDate),
          amount: Math.round(Number(existingClosing.amount || 0)),
          debitAccount: existingClosing.debitAccount || '33311',
          creditAccount: existingClosing.creditAccount || '1331',
        }
      : null,
  };
}

// The register counts an event once even if multiple invoices are linked to it.
// Use the same grouping and keep standalone invoices separate from payment references.
function compareRegisterSources(vatSources, invoices) {
  const groups = new Map();
  for (const [key, source] of vatSources) {
    groups.set(key, { key, ...source, invoiceVat: 0, invoices: [] });
  }
  for (const inv of invoices) {
    const eventKey = 'event:' + inv.event_id;
    const key = inv.event_id && groups.has(eventKey) ? eventKey : 'invoice:' + inv.id;
    const group = groups.get(key) || {
      key, reference: inv.reference_code || inv.id, appCode: inv.app_code, date: cleanDate(inv.issued_date),
      source: 'Hóa đơn chưa ghép với bảng kê', registerVat: 0, invoiceVat: 0, invoices: [],
    };
    group.invoiceVat += toNum(toBigIntVnd(inv.vat_amount ?? inv.vatAmount));
    group.invoices.push(String(inv.invoice_series || '') + String(inv.invoice_number || '') || inv.reference_code || inv.id);
    groups.set(key, group);
  }
  const rows = [...groups.values()].filter(row => row.invoiceVat !== row.registerVat)
    .map(row => ({ ...row, difference: row.invoiceVat - row.registerVat }))
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || a.key.localeCompare(b.key));
  return { registerDiscrepancyCount: rows.length, registerDiscrepancySample: rows.slice(0, 25) };
}

export function computeThreeWayVatReconciliation({
  from,
  to,
  outputInvoices = [],
  inputInvoices = [],
  summaryTotals = {},
  vatSources,
  glEntries = [],
}) {
  const fromDate = cleanDate(from);
  const toDate = cleanDate(to);
  const inRange = (d) => {
    const c = cleanDate(d);
    if (!c) return !fromDate && !toDate;
    if (fromDate && c < fromDate) return false;
    if (toDate && c > toDate) return false;
    return true;
  };

  // Layer 1A: Output E-Invoices (issued)
  const invoices = Array.isArray(outputInvoices) ? outputInvoices : [];
  const replaced = replacedInvoiceIds(invoices);
  const scopedOutput = invoices.filter((inv) => {
    const st = String(inv.status || '').toLowerCase();
    if (!['issued', 'adjusted'].includes(st) || replaced.has(String(inv.id || '').trim())) return false;
    return inRange(inv.issued_date || inv.issuedDate || inv.created_at || inv.createdAt);
  });

  let portalOutBase = 0n;
  let portalOutVat = 0n;
  const portalItems = [];
  const byInvoiceId = new Map();
  const byVoucher = new Map();
  for (const inv of scopedOutput) {
    const sub = toBigIntVnd(inv.subtotal_amount ?? inv.subtotalAmount ?? 0);
    const vat = toBigIntVnd(inv.vat_amount ?? inv.vatAmount ?? 0);
    portalOutBase += sub;
    portalOutVat += vat;
    const invoiceNumber = String(inv.invoice_number || inv.invoiceNumber || '').trim();
    const invoiceSeries = String(inv.invoice_series || inv.invoiceSeries || '').trim();
    const item = {
      id: String(inv.id || inv.reference_code || invoiceSeries + invoiceNumber),
      invoiceNumber, invoiceSeries,
      issuedDate: cleanDate(inv.issued_date || inv.issuedDate || inv.created_at || inv.createdAt),
      buyerName: String(inv.buyer_name || inv.buyerName || ''),
      subtotal: toNum(sub), vatAmount: toNum(vat),
    };
    portalItems.push(item);
    if (inv.id) byInvoiceId.set(String(inv.id), item);
    // Legacy vouchers may omit the series. A non-unique number cannot identify an invoice.
    for (const ref of new Set([invoiceNumber, invoiceNumber && invoiceSeries + invoiceNumber, inv.reference_code])) {
      if (ref) byVoucher.set(ref, byVoucher.has(ref) ? null : item);
    }
  }

  // Layer 1B: Input E-Invoices (XML / GDT Excel)
  const scopedInput = (Array.isArray(inputInvoices) ? inputInvoices : []).filter((inv) => {
    const st = String(inv.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'deleted') return false;
    return inRange(inv.invoice_date || inv.invoiceDate || inv.created_at);
  });

  let portalInBase = 0n;
  let portalInVat = 0n;
  let portalInEligibleVat = 0n;
  const inputIneligibleItems = [];
  const inputUnpostedItems = [];
  for (const inv of scopedInput) {
    const sub = toBigIntVnd(inv.subtotal_amount ?? inv.subtotalAmount ?? 0);
    const vat = toBigIntVnd(inv.vat_amount ?? inv.vatAmount ?? 0);
    portalInBase += sub;
    portalInVat += vat;
    const nonCashOk = Boolean(inv.non_cash_eligible ?? inv.nonCashEligible ?? true)
      && (!Number(inv.non_cash_required) || Boolean(Number(inv.non_cash_compliant)))
      && Boolean(Number(inv.deductible_vat ?? inv.deductibleVat ?? 1));
    if (nonCashOk) {
      portalInEligibleVat += vat;
    } else {
      inputIneligibleItems.push({
        id: String(inv.id || ''),
        invoiceNumber: String(inv.invoice_number || inv.invoiceNumber || ''),
        invoiceDate: cleanDate(inv.invoice_date || inv.invoiceDate),
        sellerName: String(inv.seller_name || inv.sellerName || ''),
        sellerTaxCode: String(inv.seller_tax_code || inv.sellerTaxCode || ''),
        vatAmount: toNum(vat),
        reason: inv.compliance_note || 'Kiểm tra điều kiện khấu trừ và chứng từ thanh toán.',
      });
    }
    if (!inv.gl_entry_key && !inv.gl_posted && !inv.glPosted && !inv.gl_voucher_code && !inv.glVoucherCode) {
      inputUnpostedItems.push({
        id: String(inv.id || ''),
        invoiceNumber: String(inv.invoice_number || inv.invoiceNumber || ''),
        invoiceDate: cleanDate(inv.invoice_date || inv.invoiceDate),
        sellerName: String(inv.seller_name || inv.sellerName || ''),
        vatAmount: toNum(vat),
      });
    }
  }

  // Layer 2: Tax Register (01/GTGT summary)
  const regOutBase = toBigIntVnd(summaryTotals.taxableRevenue ?? 0);
  const regOutVat = toBigIntVnd(summaryTotals.outputVat ?? 0);
  const regInBase = toBigIntVnd(summaryTotals.totalPurchaseBase ?? 0);
  const regInVat = toBigIntVnd(summaryTotals.eligibleDeductibleInputVat ?? summaryTotals.deductibleInputVat ?? 0);

  // Layer 3: General Ledger (TK 33311 credit for output VAT, TK 1331 debit for input VAT)
  // Keep originals outside the period for classifying reversals, never for their amounts.
  const posted = (Array.isArray(glEntries) ? glEntries : []).filter(e => e && (!e.status || e.status === 'Đã ghi sổ cái'));
  const byKey = new Map(posted.filter(e => e.key).map(e => [e.key, e]));
  const excluded = new Set(['opening_balance', 'vat_netting_close', 'vat_declaration_01_gtgt', 'general_ledger_close']);
  let glOutVat = 0n;
  let glInVat = 0n;
  let glOutCount = 0;
  let glInCount = 0;
  const ledgerByInvoice = new Map();
  const glOnlyByEntry = new Map();
  const glOnlyInItems = [];

  for (const e of posted) {
    if (!inRange(e.entryDate)) continue;
    const reversal = e.sourceModule === 'journal_reversal';
    const origin = reversal ? byKey.get(e.reversesEntryKey) : e;
    if (!origin || excluded.has(origin.sourceModule)) continue;
    const outAdjustment = ['einvoice_output_vat', 'finance_document'].includes(origin.sourceModule);
    const inAdjustment = ['input_einvoice', 'finance_document'].includes(origin.sourceModule);
    let output = 0n;
    let input = 0n;
    for (const line of extractLinesFromGlEntry(e)) {
      const debit = toBigIntVnd(line.debit);
      const credit = toBigIntVnd(line.credit);
      if (line.account.startsWith('33311')) {
        output += outAdjustment ? credit - debit : reversal ? -debit : credit;
      }
      if (line.account.startsWith('1331')) {
        input += inAdjustment ? debit - credit : reversal ? -credit : debit;
      }
    }
    if (output !== 0n) {
      glOutVat += output;
      glOutCount += 1;
      const vref = String(origin.voucherCode || '').trim();
      const sref = String(origin.sourceReference || '').trim();
      const invoiceId = sref.startsWith('einvoice:') ? sref.slice(9) : /^einvoice:(.+):vat$/.exec(origin.key || '')?.[1];
      const item = invoiceId ? byInvoiceId.get(invoiceId) : byVoucher.get(vref) || byVoucher.get(sref);
      if (item) {
        ledgerByInvoice.set(item, (ledgerByInvoice.get(item) || 0n) + output);
      } else if (invoiceId || !sref) {
        const net = (glOnlyByEntry.get(origin)?.amount || 0) + toNum(output);
        if (!net) glOnlyByEntry.delete(origin);
        else glOnlyByEntry.set(origin, {
          voucherCode: e.voucherCode || vref,
          entryDate: cleanDate(e.entryDate),
          description: String(e.description || ''),
          amount: net,
        });
      }
    }
    if (input !== 0n) {
      glInVat += input;
      glInCount += 1;
      if (!e.sourceReference && e.sourceModule !== 'input_einvoice') {
        glOnlyInItems.push({
          voucherCode: String(e.voucherCode || ''),
          entryDate: cleanDate(e.entryDate),
          description: String(e.description || ''),
          amount: toNum(input),
        });
      }
    }
  }

  const glOnlyOutItems = [...glOnlyByEntry.values()];
  const differences = [];
  for (const item of portalItems) {
    const ledgerVat = toNum(ledgerByInvoice.get(item) || 0n);
    if (ledgerVat !== item.vatAmount) differences.push({ ...item, ledgerVat, difference: item.vatAmount - ledgerVat });
  }
  const outputUnpostedItems = differences.filter(item => item.ledgerVat === 0);

  const diffOutPortalVsReg = portalOutVat - regOutVat;
  const diffOutRegVsGl = regOutVat - glOutVat;
  const diffOutPortalVsGl = portalOutVat - glOutVat;

  const diffInPortalVsReg = portalInEligibleVat - regInVat;
  const diffInRegVsGl = regInVat - glInVat;
  const diffInPortalVsGl = portalInEligibleVat - glInVat;

  const sourceCheck = vatSources ? compareRegisterSources(vatSources, scopedOutput) : null;
  const outputStatus = !sourceCheck?.registerDiscrepancyCount && diffOutPortalVsReg === 0n && diffOutRegVsGl === 0n && !differences.length ? 'matched' : 'mismatch';
  const inputStatus = diffInPortalVsReg === 0n && diffInRegVsGl === 0n && inputIneligibleItems.length === 0 ? 'matched' : 'mismatch';

  return {
    from: fromDate,
    to: toDate,
    overallStatus: outputStatus === 'matched' && inputStatus === 'matched' ? 'matched' : 'mismatch',
    output: {
      status: outputStatus,
      portal: { count: scopedOutput.length, baseAmount: toNum(portalOutBase), vatAmount: toNum(portalOutVat) },
      register: { baseAmount: toNum(regOutBase), vatAmount: toNum(regOutVat) },
      ledger: { count: glOutCount, accountCode: '33311', vatAmount: toNum(glOutVat) },
      diffs: {
        portalVsRegister: toNum(diffOutPortalVsReg),
        registerVsLedger: toNum(diffOutRegVsGl),
        portalVsLedger: toNum(diffOutPortalVsGl),
      },
      ...sourceCheck,
      discrepancyCount: differences.length,
      discrepancySample: differences.slice(0, 25),
      unpostedCount: outputUnpostedItems.length,
      unpostedSample: outputUnpostedItems.slice(0, 25),
      glOnlyCount: glOnlyOutItems.length,
      glOnlySample: glOnlyOutItems.slice(0, 15),
    },
    input: {
      status: inputStatus,
      portal: {
        count: scopedInput.length,
        baseAmount: toNum(portalInBase),
        totalVatAmount: toNum(portalInVat),
        eligibleVatAmount: toNum(portalInEligibleVat),
      },
      register: { baseAmount: toNum(regInBase), vatAmount: toNum(regInVat) },
      ledger: { count: glInCount, accountCode: '1331', vatAmount: toNum(glInVat) },
      diffs: {
        portalVsRegister: toNum(diffInPortalVsReg),
        registerVsLedger: toNum(diffInRegVsGl),
        portalVsLedger: toNum(diffInPortalVsGl),
      },
      ineligibleCount: inputIneligibleItems.length,
      ineligibleSample: inputIneligibleItems.slice(0, 25),
      unpostedCount: inputUnpostedItems.length,
      unpostedSample: inputUnpostedItems.slice(0, 25),
      glOnlyCount: glOnlyInItems.length,
      glOnlySample: glOnlyInItems.slice(0, 15),
    },
  };
}

export function validateTaxReturnBeforeExport({
  formCode,
  period,
  from,
  to,
  policy,
  validation,
  lockRecord = null,
}) {
  const problems = [];
  const profile = policy?.companyTaxProfile || {};
  const mst = String(profile.taxCode || '').replace(/\s+/g, '');
  const companyName = String(profile.companyName || '').trim();
  const address = String(profile.address || '').trim();

  if (!/^\d{10}(?:-?\d{3})?$/.test(mst)) {
    problems.push({
      code: 'COMPANY_MST_INVALID',
      severity: 'error',
      text: 'Mã số thuế doanh nghiệp chưa hợp lệ (phải gồm 10 hoặc 13 chữ số).',
      linkLabel: 'Mở Cài đặt thuế',
      route: '/admin/finance/tax/policy',
    });
  }
  if (!companyName) {
    problems.push({
      code: 'COMPANY_NAME_MISSING',
      severity: 'error',
      text: 'Chưa khai báo Tên người nộp thuế trên hồ sơ doanh nghiệp.',
      linkLabel: 'Mở Hồ sơ doanh nghiệp',
      route: '/admin/finance/tax/policy',
    });
  }
  if (!address) {
    problems.push({
      code: 'COMPANY_ADDRESS_MISSING',
      severity: 'warning',
      text: 'Chưa khai báo Địa chỉ trụ sở doanh nghiệp trên hồ sơ thuế.',
      linkLabel: 'Cập nhật địa chỉ',
      route: '/admin/finance/tax/policy',
    });
  }
  if (from && to && from > to) {
    problems.push({
      code: 'INVALID_PERIOD_RANGE',
      severity: 'error',
      text: 'Ngày bắt đầu kỳ khai thuế đang lớn hơn ngày kết thúc.',
      linkLabel: 'Chọn lại kỳ khai thuế',
      route: '/admin/finance/tax/declaration',
    });
  }

  const structErrors = Array.isArray(validation?.errors) ? validation.errors : [];
  for (const err of structErrors) {
    problems.push({
      code: 'HTKK_XML_STRUCTURAL',
      severity: 'error',
      text: String(err),
      linkLabel: 'Kiểm tra số liệu kê khai',
      route: '/admin/finance/tax/declaration',
    });
  }

  const blockingErrors = problems.filter((p) => p.severity === 'error');
  return {
    formCode,
    period,
    from,
    to,
    canExport: blockingErrors.length === 0,
    locked: Boolean(lockRecord && lockRecord.locked),
    lockInfo: lockRecord || null,
    errorCount: blockingErrors.length,
    warningCount: problems.filter((p) => p.severity === 'warning').length,
    problems,
    stepsAfterDownload: [
      'Mở phần mềm HTKK (Tổng cục Thuế) và chọn đúng tờ khai cùng kỳ kê khai.',
      'Chọn Nhập từ XML và nạp tệp vừa tải về để đối chiếu lại toàn bộ chỉ tiêu.',
      'Ký số bằng chữ ký số hợp lệ và nộp trên Cổng Thuế điện tử thuedientu.gdt.gov.vn.',
    ],
  };
}
