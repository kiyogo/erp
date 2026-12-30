// Multi-layer Accounting Compiler for KiyoERP.
// Classifies every check strictly into: ERROR, WARNING, REVIEW, INFO, PASS, NOT_CHECKED.
// Never reports NOT_CHECKED or REVIEW as PASS, never fabricates accounting adjustments.
import { safeJsonParse, toVndInt } from './documentLinksEngine.mjs';
import { extractGlLegs, isIntermediaryBankAccount } from './accountingInvariants.mjs';
import { evaluateServerAssemblyBom } from './assetRules.mjs';
import { classifyInputVatStatus, resolveHolidayAdjustedDeadline } from './taxRuleCatalog.mjs';
import { computeSupplierWalletSummary } from './supplierWalletEngine.mjs';
import { defaultTaxPolicy } from './taxPolicyEngine.mjs';
import { replacedInvoiceIds } from './invoiceLifecycle.mjs';

export const COMPILER_STATUS = Object.freeze({
  ERROR: 'ERROR',
  WARNING: 'WARNING',
  REVIEW: 'REVIEW',
  INFO: 'INFO',
  PASS: 'PASS',
  NOT_CHECKED: 'NOT_CHECKED',
});

const INTERM_FEE_HINT_RE = /(thesieure|gachthe|nạp thẻ|nap the|phí\s*\d|phi\s*\d|chiết khấu|chiet khau)/i;
const FOREIGN_HINT_RE = /(google|apple|anthropic|claude|openai|layer\s*shopping|cloudflare|hetzner|contabo|aws|azure|digitalocean|vultr|ovh|usd)/i;

function normPlain(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function glSumPrefix(balances, prefix) {
  let dr = 0;
  let cr = 0;
  for (const [acct, v] of balances.entries()) {
    if (acct === prefix || acct.startsWith(prefix)) {
      dr += v.debit;
      cr += v.credit;
    }
  }
  return dr - cr;
}

export function traceReceivable131({ glRows = [], cashRows = [], einvoices = [], allLinks = [] } = {}) {
  const activeGl = [];
  for (const r of glRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || p.status === 'Đã hủy') continue;
    activeGl.push({ key: String(r?.record_key || p.key || ''), ...p });
  }
  const cashById = new Map((cashRows || []).map((c) => [String(c.id), c]));
  const einvById = new Map((einvoices || []).map((e) => [String(e.id), e]));
  const einvToCash = new Map();
  const einvToBank = new Map();
  const bankToCash = new Map();
  const saleToCash = new Map();
  const einvToSale = new Map();
  for (const l of allLinks || []) {
    if (l.status && l.status !== 'active') continue;
    const st = String(l.source_type || '');
    const tt = String(l.target_type || '');
    if (st === 'bank_transaction' && tt === 'cash_transaction') bankToCash.set(String(l.source_id), String(l.target_id));
    if (st === 'cash_transaction' && tt === 'bank_transaction') bankToCash.set(String(l.target_id), String(l.source_id));
    if (st.includes('einvoice') && tt === 'cash_transaction') einvToCash.set(String(l.source_id), String(l.target_id));
    if (tt.includes('einvoice') && st === 'cash_transaction') einvToCash.set(String(l.target_id), String(l.source_id));
    if (st.includes('einvoice') && tt === 'bank_transaction') einvToBank.set(String(l.source_id), String(l.target_id));
    if (tt.includes('einvoice') && st === 'bank_transaction') einvToBank.set(String(l.target_id), String(l.source_id));
    if (st === 'finance_document' && tt.includes('einvoice')) einvToSale.set(String(l.target_id), String(l.source_id));
    if (tt === 'finance_document' && st.includes('einvoice')) einvToSale.set(String(l.source_id), String(l.target_id));
    if (st === 'finance_document' && tt === 'cash_transaction') saleToCash.set(String(l.target_id), String(l.source_id));
    if (tt === 'finance_document' && st === 'cash_transaction') saleToCash.set(String(l.source_id), String(l.target_id));
  }

  const resolveCashId = (eid) => {
    const ev = einvById.get(eid);
    if (!ev) return '';
    if (einvToCash.get(eid)) return einvToCash.get(eid);
    if (ev.cash_transaction_id && cashById.has(String(ev.cash_transaction_id))) return String(ev.cash_transaction_id);
    if (ev.bank_tx_id && bankToCash.get(String(ev.bank_tx_id))) return bankToCash.get(String(ev.bank_tx_id));
    if (einvToBank.get(eid) && bankToCash.get(einvToBank.get(eid))) return bankToCash.get(einvToBank.get(eid));
    if (einvToSale.get(eid) && saleToCash.get(einvToSale.get(eid))) return saleToCash.get(einvToSale.get(eid));
    return '';
  };

  const buckets = new Map();
  let total131 = 0;
  for (const g of activeGl) {
    const legs = extractGlLegs(g).filter((l) => l.account.startsWith('131'));
    if (!legs.length) continue;
    const dr = legs.reduce((s, l) => s + l.debit, 0);
    const cr = legs.reduce((s, l) => s + l.credit, 0);
    const net = dr - cr;
    total131 += net;
    let bkey = `other:${g.key}`;
    if (g.key.startsWith('cash-voucher:')) {
      bkey = `cash:${g.key.split(':')[1]}`;
    } else if (g.key.startsWith('einvoice:') || g.key.startsWith('reverse:einvoice:')) {
      const parts = g.key.split(':');
      const eid = g.key.startsWith('reverse:') ? parts[2] : parts[1];
      const cid = resolveCashId(eid);
      bkey = cid ? `cash:${cid}` : `einv:${eid}`;
    }
    const cur = buckets.get(bkey) || { dr: 0, cr: 0, net: 0, items: [] };
    cur.dr += dr;
    cur.cr += cr;
    cur.net += net;
    cur.items.push({ key: g.key, src: g.sourceModule, date: g.entryDate, voucher: g.voucherCode, dr, cr });
    buckets.set(bkey, cur);
  }

  let cardDiscountFeeTotal = 0;
  let cardDiscountCount = 0;
  let roundingDiffTotal = 0;
  let roundingCount = 0;
  let draftOffsetTotal = 0;
  let draftOffsetCount = 0;
  let realCustomerArTotal = 0;
  let negativeCustomerTotal = 0;
  let unexplainedTotal = 0;
  const unexplainedItems = [];
  const cardDiscountItems = [];

  for (const [bk, v] of buckets.entries()) {
    if (v.net === 0) continue;
    const cash = bk.startsWith('cash:') ? cashById.get(bk.slice(5)) : null;
    const cashNote = String(cash?.note || '');
    if (Math.abs(v.net) <= 2) {
      roundingDiffTotal += v.net;
      roundingCount += 1;
      continue;
    }
    if (v.net < 0 && cash) {
      // Check if an unissued draft e-invoice links to this cash receipt
      const hasDraft = (einvoices || []).some((e) => (
        e.status === 'draft'
        && (String(e.cash_transaction_id || '') === String(cash.id) || einvToCash.get(String(e.id)) === String(cash.id))
      ));
      if (hasDraft) {
        draftOffsetTotal += v.net;
        draftOffsetCount += 1;
        continue;
      }
      negativeCustomerTotal += v.net;
      unexplainedTotal += v.net;
      unexplainedItems.push({ bucket: bk, amount: v.net, voucher: cash.code, note: cashNote.slice(0, 80) });
      continue;
    }
    if (v.net > 0 && cash && INTERM_FEE_HINT_RE.test(`${cashNote} ${cash.counterparty || ''}`)) {
      cardDiscountFeeTotal += v.net;
      cardDiscountCount += 1;
      cardDiscountItems.push({ bucket: bk, voucher: cash.code, date: cash.transaction_date, amount: v.net, note: cashNote.slice(0, 80) });
      continue;
    }
    if (v.net > 0 && bk.startsWith('einv:')) {
      realCustomerArTotal += v.net;
      continue;
    }
    unexplainedTotal += v.net;
    unexplainedItems.push({ bucket: bk, amount: v.net, voucher: cash?.code || bk, note: cashNote.slice(0, 80) });
  }

  return {
    total131,
    cardDiscountFeeTotal,
    cardDiscountCount,
    draftOffsetTotal,
    draftOffsetCount,
    roundingDiffTotal,
    roundingCount,
    realCustomerArTotal,
    negativeCustomerTotal,
    unexplainedTotal,
    unexplainedItems,
    cardDiscountItems: cardDiscountItems.slice(0, 50),
    explainedSum: cardDiscountFeeTotal + draftOffsetTotal + roundingDiffTotal + realCustomerArTotal,
  };
}

const COMPILER_FAMILY_MAP = Object.freeze({
  'GL-BALANCE-000': 'GL-09',
  'ACCT-131-001': 'PAY-08',
  'PURCHASE-331-004': 'PAY-08',
  'VAT-1331-002': 'VAT-026',
  'TAX-B4-005': 'CIT-07',
  'ASSET-153-003': 'INV-04',
  'PREPAID-242-009': 'PER-10',
  'FCT-01-008': 'CIT-07',
  'ESCROW-3388-007': 'PAY-08',
  'REV-511-006': 'VAT-05',
  'SHOP-010': 'ORG-01',
  'TAX-PROFILE-011': 'ORG-01',
  'PAYROLL-012': 'PER-10',
  'INTERM-1388-002': 'GL-09',
});

export function evaluateAccountingCompiler({
  bankAccounts = [],
  bankRows = [],
  cashRows = [],
  einvoices = [],
  inputEinvs = [],
  docs = [],
  allLinks = [],
  glRows = [],
  assetRows = [],
  assetComponents = [],
  walletEntries = [],
  prepaidItems = [],
  prepaidSchedules = [],
  taxObligationRows = [],
  contractorTaxRows = [],
  internalTransferRows = [],
  docMetaRows = [],
  shopRows = [],
  evidenceRows = [],
  companyProfile = {},
  employeeRows = [],
  payrollRows = [],
  periodLocks = {},
  asOfDate = new Date().toISOString().slice(0, 10),
} = {}) {
  const checks = [];
  const add = (item) => checks.push({
    code: item.code,
    compilerCode: item.compilerCode || COMPILER_FAMILY_MAP[item.code] || 'GL-09',
    title: item.title,
    status: item.status,
    category: item.category || 'general',
    blocking: Boolean(item.blocking),
    affectedAmount: toVndInt(item.affectedAmount ?? 0),
    relatedDocs: Array.isArray(item.relatedDocs) ? item.relatedDocs : [],
    cause: item.cause || '',
    consequence: item.consequence || '',
    legalBasis: item.legalBasis || '',
    fixPlan: item.fixPlan || '',
    simplePrompt: item.simplePrompt || '',
    simpleOptions: Array.isArray(item.simpleOptions) ? item.simpleOptions : [],
    actionLabel: item.actionLabel || 'Mở xử lý',
    actionRoute: item.actionRoute || '/admin/finance/general/ledger',
    previewAvailable: Boolean(item.previewAvailable),
  });

  // Build GL balances map & double-entry integrity
  const glBalances = new Map();
  let totalDr = 0;
  let totalCr = 0;
  const badGlKeys = [];
  const activeGl = [];
  for (const r of glRows || []) {
    const p = safeJsonParse(r?.payload_json ?? r, {});
    if (!p || p.status === 'Đã hủy') continue;
    activeGl.push({ key: String(r?.record_key || p.key || ''), ...p });
    const legs = extractGlLegs(p);
    let dr = 0;
    let cr = 0;
    let invalid = legs.length === 0;
    for (const leg of legs) {
      if (!leg.account || leg.debit < 0 || leg.credit < 0 || (leg.debit > 0 && leg.credit > 0) || (leg.debit === 0 && leg.credit === 0)) {
        invalid = true;
      }
      dr += leg.debit;
      cr += leg.credit;
      if (leg.account) {
        const cur = glBalances.get(leg.account) || { debit: 0, credit: 0 };
        cur.debit += leg.debit;
        cur.credit += leg.credit;
        glBalances.set(leg.account, cur);
      }
    }
    totalDr += dr;
    totalCr += cr;
    if (invalid || dr !== cr) badGlKeys.push(String(r?.record_key || p.voucherCode || 'unknown'));
  }

  // 0. GL-BALANCE-000
  add({
    code: 'GL-BALANCE-000',
    title: badGlKeys.length === 0 && totalDr === totalCr
      ? 'Tổng phát sinh Nợ bằng Tổng phát sinh Có'
      : `Sổ Cái mất cân đối (${badGlKeys.length || 1} bút toán)`,
    status: badGlKeys.length === 0 && totalDr === totalCr ? COMPILER_STATUS.PASS : COMPILER_STATUS.ERROR,
    category: 'ledger',
    blocking: true,
    affectedAmount: totalDr - totalCr,
    relatedDocs: badGlKeys.slice(0, 10),
    cause: badGlKeys.length ? 'Có bút toán lệch Nợ/Có hoặc thiếu mã tài khoản.' : 'Tất cả bút toán đều cân đối từng cặp Nợ/Có.',
    consequence: 'Không được khóa sổ nếu tổng Nợ khác tổng Có.',
    legalBasis: 'Thông tư 99/2025/TT-BTC / Thông tư 133/2016/TT-BTC',
    fixPlan: 'Mở Sổ Cái và điều chỉnh bút toán lệch bằng bút toán đảo.',
    actionRoute: '/admin/finance/general/ledger',
  });

  // 1. ACCT-131-001 (TK 131 full source traceability)
  const rec131 = traceReceivable131({ glRows, cashRows, einvoices, allLinks });
  if (rec131.unexplainedTotal !== 0) {
    add({
      code: 'ACCT-131-001',
      title: `Còn ${Math.abs(rec131.unexplainedTotal).toLocaleString('vi-VN')} đ công nợ chưa xác định nguồn gốc`,
      status: COMPILER_STATUS.ERROR,
      category: 'receivables',
      blocking: true,
      affectedAmount: rec131.unexplainedTotal,
      relatedDocs: rec131.unexplainedItems.slice(0, 10).map((x) => x.voucher),
      cause: 'Số dư TK 131 có giao dịch thu tiền hoặc hóa đơn không ghép được.',
      consequence: 'Sai lệch số liệu công nợ phải thu trên Bảng cân đối kế toán.',
      fixPlan: 'Đối chiếu từng hóa đơn và phiếu thu chưa ghép trong bảng truy xuất TK 131.',
      actionRoute: '/admin/finance/general/ledger?tab=compiler&focus=131',
      previewAvailable: true,
    });
  } else if (rec131.cardDiscountFeeTotal > 0 || rec131.draftOffsetTotal !== 0 || rec131.roundingDiffTotal !== 0) {
    add({
      code: 'ACCT-131-001',
      title: `TK 131 (${rec131.total131.toLocaleString('vi-VN')} đ) đã truy xuất đủ nguồn gốc, còn ${rec131.cardDiscountFeeTotal.toLocaleString('vi-VN')} đ phí/chiết khấu gạch thẻ chưa kết chuyển`,
      status: rec131.cardDiscountFeeTotal > 0 ? COMPILER_STATUS.WARNING : COMPILER_STATUS.INFO,
      category: 'receivables',
      blocking: false,
      affectedAmount: rec131.cardDiscountFeeTotal,
      relatedDocs: rec131.cardDiscountItems.slice(0, 8).map((x) => x.voucher),
      cause: `Chiết khấu thẻ cào trung gian (${rec131.cardDiscountCount} giao dịch): ${rec131.cardDiscountFeeTotal.toLocaleString('vi-VN')} đ; hóa đơn nháp chờ phát hành (${rec131.draftOffsetCount}): ${rec131.draftOffsetTotal.toLocaleString('vi-VN')} đ; chênh lệch làm tròn VAT (${rec131.roundingCount} dòng): ${rec131.roundingDiffTotal.toLocaleString('vi-VN')} đ.`,
      consequence: 'Nếu chưa hạch toán chi phí gạch thẻ, số dư phải thu khách hàng vẫn treo dù khách đã trả đủ.',
      legalBasis: 'Thông tư 99/2025/TT-BTC (bản chất doanh thu và phí dịch vụ trung gian)',
      fixPlan: 'Lập bút toán kết chuyển phí chiết khấu gạch thẻ sang chi phí sau khi kiểm tra chứng từ đối soát cổng thẻ.',
      simplePrompt: 'Phần chênh lệch tiền thực nhận từ cổng thẻ cào có phải phí dịch vụ của bên trung gian không?',
      simpleOptions: [
        { value: 'card_fee', label: 'Đúng, đây là phí gạch thẻ trung gian' },
        { value: 'customer_owes', label: 'Khách vẫn còn nợ thêm tiền' },
        { value: 'review_later', label: 'Để kiểm tra bảng đối soát trước' },
      ],
      actionRoute: '/admin/finance/general/ledger?tab=compiler&focus=131',
      previewAvailable: true,
    });
  } else {
    add({
      code: 'ACCT-131-001',
      title: 'Công nợ phải thu khách hàng đã đối chiếu đầy đủ',
      status: COMPILER_STATUS.PASS,
      category: 'receivables',
      affectedAmount: rec131.total131,
    });
  }

  // 2. PURCHASE-331-004 (TK 331 prepayments & supplier wallet double-expense risk)
  const open331Entries = activeGl.filter((g) => extractGlLegs(g).some((l) => l.account.startsWith('331') && l.debit > 0));
  const gl331Net = glSumPrefix(glBalances, '331');
  const walletSummaries = computeSupplierWalletSummary(walletEntries);
  const purchaseMetaMap = new Map();
  for (const m of docMetaRows || []) {
    const p = safeJsonParse(m?.payload_json ?? m, {});
    if (m?.record_key) purchaseMetaMap.set(String(m.record_key), p.terms || {});
  }
  if (gl331Net > 0 || open331Entries.length > 0) {
    // Check same-amount pairs within the same vendor (potential wallet top-up + order duplication)
    const vendorDupWarnings = [];
    const byAmount = new Map();
    for (const d of (docs || []).filter((x) => x.document_type === 'purchase' && x.status !== 'Đã hủy')) {
      const k = `${normPlain(d.partner_name)}::${toVndInt(d.amount)}`;
      const list = byAmount.get(k) || [];
      list.push(d);
      byAmount.set(k, list);
    }
    for (const [, list] of byAmount.entries()) {
      if (list.length >= 2) vendorDupWarnings.push(`${list[0].partner_name}: ${list.map((x) => x.code).join(', ')} (${toVndInt(list[0].amount).toLocaleString('vi-VN')} đ)`);
    }
    const items331 = open331Entries.map((g) => ({
      key: g.key,
      voucherCode: g.voucherCode,
      date: g.entryDate,
      amount: extractGlLegs(g).filter((l) => l.account.startsWith('331')).reduce((s, l) => s + l.debit - l.credit, 0),
      description: g.description,
    }));
    add({
      code: 'PURCHASE-331-004',
      title: `Còn ${gl331Net.toLocaleString('vi-VN')} đ khoản trả trước nhà cung cấp chưa kết chuyển`,
      status: vendorDupWarnings.length > 0 ? COMPILER_STATUS.REVIEW : COMPILER_STATUS.WARNING,
      category: 'payables',
      blocking: false,
      affectedAmount: gl331Net,
      relatedDocs: items331.map((x) => x.voucherCode),
      cause: vendorDupWarnings.length > 0
        ? `Cần kiểm tra cặp chứng từ cùng nhà cung cấp và số tiền (tránh tính chi phí 2 lần giữa nạp quỹ và mua dịch vụ): ${vendorDupWarnings.join('; ')}`
        : 'Các khoản đã chuyển tiền trước cho nhà cung cấp đang chờ xác nhận đã dùng dịch vụ hay chưa.',
      consequence: 'Nếu ghi nhận thẳng vào chi phí khi chưa rõ tình trạng sử dụng sẽ làm sai lệch lợi nhuận và chi phí trả trước.',
      fixPlan: 'Trả lời từng khoản bằng lựa chọn đơn giản (Chưa sử dụng / Đã sử dụng / Sử dụng nhiều tháng).',
      simplePrompt: 'Bạn đã sử dụng dịch vụ này chưa?',
      simpleOptions: [
        { value: 'not_used_yet', label: 'Chưa sử dụng (giữ khoản trả trước)' },
        { value: 'used_now', label: 'Đã sử dụng (tính chi phí kỳ này)' },
        { value: 'multi_month', label: 'Sử dụng nhiều tháng (tự phân bổ)' },
      ],
      actionLabel: 'Xác nhận sử dụng dịch vụ',
      actionRoute: '/admin/finance/general/ledger?tab=compiler&focus=331',
      previewAvailable: true,
    });
  } else {
    add({
      code: 'PURCHASE-331-004',
      title: 'Các khoản trả trước nhà cung cấp đã được theo dõi rõ ràng',
      status: COMPILER_STATUS.PASS,
      category: 'payables',
      affectedAmount: gl331Net,
    });
  }

  // 3. VAT-1331-002 (TK 1331 traceability & 7-state VAT audit)
  const companyMst = String(companyProfile?.taxCode || '').trim();
  const gl1331Net = glSumPrefix(glBalances, '1331');
  const activeInputEinvs = (inputEinvs || []).filter((i) => !['cancelled', 'replaced'].includes(String(i.status || '').toLowerCase()));
  const inputVatSum = activeInputEinvs.filter((i) => i.status === 'posted' && Boolean(i.deductible_vat)).reduce((s, i) => s + toVndInt(i.vat_amount), 0);
  const inputLinks = new Set((allLinks || []).filter((l) => l.status === 'active' && (l.source_type === 'finance_input_einvoice' || l.target_type === 'finance_input_einvoice')).map((l) => String(l.source_type === 'finance_input_einvoice' ? l.source_id : l.target_id)));
  const vatStatusBreakdown = {};
  const unlinkedDocInputEinvs = [];
  const dupInputKeys = new Map();
  for (const inv of activeInputEinvs) {
    const dedKey = `${String(inv.seller_tax_code || '').trim()}::${String(inv.invoice_series || '').trim()}::${String(inv.invoice_number || '').trim()}`;
    if (inv.invoice_number) dupInputKeys.set(dedKey, (dupInputKeys.get(dedKey) || 0) + 1);
    const st = classifyInputVatStatus(inv, { companyTaxCode: companyMst });
    vatStatusBreakdown[st.code] = (vatStatusBreakdown[st.code] || 0) + 1;
    if (!inputLinks.has(String(inv.id))) unlinkedDocInputEinvs.push(`${inv.invoice_series}-${inv.invoice_number} (${inv.seller_name})`);
  }
  const dupInputs = [...dupInputKeys.entries()].filter(([, cnt]) => cnt > 1);
  if (dupInputs.length > 0 || gl1331Net !== inputVatSum) {
    add({
      code: 'VAT-1331-002',
      title: dupInputs.length > 0
        ? `Phát hiện ${dupInputs.length} hóa đơn đầu vào có nguy cơ khấu trừ VAT trùng`
        : `Sổ Cái TK 1331 (${gl1331Net.toLocaleString('vi-VN')} đ) lệch hóa đơn đầu vào (${inputVatSum.toLocaleString('vi-VN')} đ)`,
      status: COMPILER_STATUS.ERROR,
      category: 'vat',
      blocking: true,
      affectedAmount: Math.abs(gl1331Net - inputVatSum),
      relatedDocs: dupInputs.map(([k]) => k),
      cause: 'Khấu trừ VAT trùng hoặc có bút toán TK 1331 không truy xuất được tới hóa đơn đầu vào hợp lệ.',
      consequence: 'Rủi ro bị loại thuế GTGT đầu vào và phạt khai sai khi quyết toán.',
      legalBasis: 'Luật Thuế GTGT 48/2024/QH15 và Nghị định 181/2025/NĐ-CP',
      fixPlan: 'Mở Hóa đơn đầu vào và liên kết/gỡ các bản ghi trùng.',
      actionRoute: '/admin/finance/purchasing/input-invoices',
    });
  } else if (unlinkedDocInputEinvs.length > 0) {
    add({
      code: 'VAT-1331-002',
      title: `${unlinkedDocInputEinvs.length} hóa đơn đầu vào đã ghi nhận VAT nhưng chưa liên kết chứng từ mua hàng`,
      status: COMPILER_STATUS.REVIEW,
      category: 'vat',
      blocking: false,
      affectedAmount: gl1331Net,
      relatedDocs: unlinkedDocInputEinvs,
      cause: 'Hóa đơn nằm ở phân hệ Hóa đơn đầu vào/Tài sản mà chưa có đơn mua hàng tương ứng trong danh sách Mua hàng.',
      consequence: 'Dễ nhầm lẫn khi đối chiếu giữa số lượng đơn mua có hóa đơn và số thuế GTGT đang khấu trừ.',
      fixPlan: 'Liên kết hóa đơn với chứng từ mua hàng hoặc tài sản để đồng nhất báo cáo.',
      actionRoute: '/admin/finance/purchasing/input-invoices',
    });
  } else {
    add({
      code: 'VAT-1331-002',
      title: `Thuế GTGT đầu vào (${gl1331Net.toLocaleString('vi-VN')} đ) khớp đầy đủ hóa đơn hợp lệ`,
      status: COMPILER_STATUS.PASS,
      category: 'vat',
      affectedAmount: gl1331Net,
    });
  }

  // 4. TAX-B4-005 (No-invoice purchase separation — never push raw asset/inventory blindly to B4)
  const b4Docs = [];
  let b4TotalDocs = 0;
  let b4AssetValue = 0;
  let b4ExpenseValue = 0;
  let b4VatViolation = 0;
  for (const d of docs || []) {
    if (d.document_type !== 'purchase' || d.status === 'Đã hủy') continue;
    const t = purchaseMetaMap.get(String(d.id)) || {};
    if (t.citNonDeductible === true || String(t.invoiceMode || '') === 'without_invoice') {
      const amt = toVndInt(d.amount);
      b4TotalDocs += amt;
      if (toVndInt(d.vat_amount) > 0) b4VatViolation += toVndInt(d.vat_amount);
      const descNorm = normPlain(d.description || '');
      const isShippingOrService = /(phi ship|cuoc ship|van chuyen|giao hang|chuyen phat|buu chinh|phi dich vu)/.test(descNorm);
      if (!isShippingOrService && /(ram|ssd|hdd|nvme|mainboard|bo mach|psu|nguon may tinh|linh kien|may tinh|server|may chu|cpu|card mang)/.test(descNorm)) b4AssetValue += amt;
      else b4ExpenseValue += amt;
      b4Docs.push({ code: d.code, amount: amt, partner: d.partner_name, date: d.document_date });
    }
  }
  const recognizedExp642 = glSumPrefix(glBalances, '642');
  const b4ExceedsExp = b4TotalDocs > recognizedExp642 && b4AssetValue > 0;
  add({
    code: 'TAX-B4-005',
    title: b4VatViolation > 0
      ? `Chứng từ không có hóa đơn đang có ${b4VatViolation.toLocaleString('vi-VN')} đ thuế GTGT`
      : (b4ExceedsExp
        ? `Cần tách riêng ${b4AssetValue.toLocaleString('vi-VN')} đ tài sản/CCDC chưa hóa đơn khỏi chỉ tiêu chi phí B4 kỳ này`
        : (b4TotalDocs > 0 ? `${b4Docs.length} khoản mua chưa có hóa đơn (${b4TotalDocs.toLocaleString('vi-VN')} đ) đã tách khỏi VAT khấu trừ` : 'Không có khoản mua thiếu hóa đơn cần điều chỉnh B4')),
    status: b4VatViolation > 0 ? COMPILER_STATUS.ERROR : (b4ExceedsExp ? COMPILER_STATUS.REVIEW : (b4TotalDocs > 0 ? COMPILER_STATUS.INFO : COMPILER_STATUS.PASS)),
    category: 'cit',
    blocking: b4VatViolation > 0,
    affectedAmount: b4VatViolation > 0 ? b4VatViolation : b4TotalDocs,
    relatedDocs: b4Docs.slice(0, 10).map((x) => x.code),
    cause: `Mua thiết bị/CCDC chưa hóa đơn (TK 153): ${b4AssetValue.toLocaleString('vi-VN')} đ; dịch vụ/chi phí chưa hóa đơn: ${b4ExpenseValue.toLocaleString('vi-VN')} đ; chi phí 642 đã ghi sổ kỳ này: ${recognizedExp642.toLocaleString('vi-VN')} đ.`,
    consequence: 'Chỉ tiêu B4 trên quyết toán TNDN chỉ điều chỉnh phần chi phí đã thực sự hạch toán vào kết quả kinh doanh trong kỳ, không cộng dồn phần tài sản chưa phân bổ.',
    legalBasis: 'Luật Thuế TNDN 67/2025/QH15 và Nghị định 320/2025/NĐ-CP (Mẫu 02/TNDN)',
    fixPlan: 'Bổ sung hóa đơn thật khi có, hoặc chỉ tính B4 tương ứng phần chi phí/phân bổ đã ghi nhận từng kỳ.',
    actionLabel: 'Bổ sung hóa đơn',
    actionRoute: '/admin/finance/purchasing/orders',
  });

  // 5. ASSET-153-003 (TK 153 vs tracked asset/CCDC register + Server Node BOM)
  const gl153Net = glSumPrefix(glBalances, '153');
  const parsedAssets = (assetRows || []).map((r) => ({ key: String(r.record_key || r.id || ''), ...safeJsonParse(r.payload_json ?? r, {}) }));
  const ccdc153Assets = parsedAssets.filter((a) => (
    !/chữ ký số|chu ky so/i.test(String(a.name || ''))
    && (String(a.assetClass || '') === 'Công cụ dụng cụ' || String(a.assetType || '').toUpperCase() === 'CCDC')
  ));
  const ccdcValue = ccdc153Assets.reduce((s, a) => s + toVndInt(a.originalPrice ?? a.originalCost ?? a.originalValue ?? 0), 0);
  const bomCheck = evaluateServerAssemblyBom(parsedAssets, assetComponents);
  const missing153Value = Math.max(0, gl153Net - ccdcValue);
  if (bomCheck.issues.length > 0 || missing153Value > 0) {
    add({
      code: 'ASSET-153-003',
      title: bomCheck.issues.length > 0
        ? `Phát hiện ${bomCheck.issues.length} lỗi cộng trùng giá trị cụm máy chủ (BOM)`
        : `Còn ${missing153Value.toLocaleString('vi-VN')} đ thiết bị trên TK 153 chưa tạo thẻ theo dõi tài sản/CCDC`,
      status: bomCheck.issues.length > 0 ? COMPILER_STATUS.ERROR : COMPILER_STATUS.WARNING,
      category: 'assets',
      blocking: bomCheck.issues.length > 0,
      affectedAmount: bomCheck.issues.length > 0 ? bomCheck.doubleCountedValue : missing153Value,
      relatedDocs: ccdc153Assets.map((a) => a.code || a.key),
      cause: `Tổng TK 153: ${gl153Net.toLocaleString('vi-VN')} đ vs thẻ CCDC hiện có: ${ccdcValue.toLocaleString('vi-VN')} đ.`,
      consequence: 'Khó quản lý serial, vị trí máy chủ, lịch sử sửa chữa và dễ sót hoặc trùng giá trị phân bổ.',
      legalBasis: 'Thông tư 45/2013/TT-BTC và Thông tư 99/2025/TT-BTC',
      fixPlan: 'Tạo thẻ linh kiện còn thiếu và gom các linh kiện thành Server Node mà không cộng trùng giá trị.',
      actionRoute: '/admin/finance/general/ledger?tab=compiler&focus=assets',
    });
  } else {
    add({
      code: 'ASSET-153-003',
      title: `Thiết bị và CCDC khớp Sổ Cái TK 153 (${gl153Net.toLocaleString('vi-VN')} đ)`,
      status: COMPILER_STATUS.PASS,
      category: 'assets',
      affectedAmount: gl153Net,
    });
  }

  // 6. PREPAID-242-009 (TK 242 service term & unallocated check)
  const gl242Net = glSumPrefix(glBalances, '242');
  const activeSchedules = (prepaidSchedules || []).filter((s) => String(s.status || '') === 'scheduled');
  if (gl242Net > 0 && activeSchedules.length === 0) {
    add({
      code: 'PREPAID-242-009',
      title: `Còn ${gl242Net.toLocaleString('vi-VN')} đ chi phí trả trước (TK 242) chưa lập lịch phân bổ`,
      status: COMPILER_STATUS.REVIEW,
      category: 'prepaid',
      blocking: false,
      affectedAmount: gl242Net,
      cause: 'Hệ thống không tự mặc định 12 tháng khi chưa xác minh ngày bắt đầu sử dụng và thời hạn dịch vụ thực tế.',
      consequence: 'Chưa ghi nhận chi phí phân bổ từng kỳ vào báo cáo kết quả kinh doanh.',
      fixPlan: 'Xác nhận ngày bắt đầu sử dụng và thời hạn thực tế để sinh lịch phân bổ tự động theo ngày hoặc tháng.',
      actionLabel: 'Lập lịch phân bổ',
      actionRoute: '/admin/finance/general/ledger?tab=compiler&focus=242',
      previewAvailable: true,
    });
  } else {
    add({
      code: 'PREPAID-242-009',
      title: gl242Net === 0 ? 'Không có chi phí trả trước chờ phân bổ' : `Chi phí trả trước (${gl242Net.toLocaleString('vi-VN')} đ) đã có lịch phân bổ`,
      status: COMPILER_STATUS.PASS,
      category: 'prepaid',
      affectedAmount: gl242Net,
    });
  }

  // 7. FCT-01-008 (Foreign vendors 01/NTNN — never assume all need 01/NTNN or all self-pay)
  const foreignCash = (cashRows || []).filter((c) => (
    c.status !== 'Đã hủy'
    && c.transaction_type === 'Chi'
    && !/phí dịch vụ ngân hàng|chuyển đổi ngoại tệ/i.test(String(c.note || ''))
    && !/^(mbbank|mb bank|vietcombank|vcb|bidv|techcombank|acb|vpbank|tpbank|vietinbank|agribank|sacombank)$/i.test(String(c.counterparty || '').trim())
    && FOREIGN_HINT_RE.test(`${c.counterparty || ''} ${c.note || ''}`)
  ));
  const foreignSum = foreignCash.reduce((s, c) => s + toVndInt(c.amount), 0);
  const ctaxDone = new Set((contractorTaxRows || []).map((r) => String(safeJsonParse(r?.payload_json ?? r, {}).cashTransactionId || '')).filter(Boolean));
  const unreviewedForeign = foreignCash.filter((c) => !ctaxDone.has(String(c.id)));
  if (unreviewedForeign.length > 0) {
    add({
      code: 'FCT-01-008',
      title: `${unreviewedForeign.length} khoản chi nhà cung cấp nước ngoài (${unreviewedForeign.reduce((s, c) => s + toVndInt(c.amount), 0).toLocaleString('vi-VN')} đ) cần xác minh thuế nhà thầu`,
      status: COMPILER_STATUS.REVIEW,
      category: 'fct',
      blocking: false,
      affectedAmount: unreviewedForeign.reduce((s, c) => s + toVndInt(c.amount), 0),
      relatedDocs: unreviewedForeign.map((c) => c.code),
      cause: 'Không thể kết luận nghĩa vụ 01/NTNN chỉ dựa vào tên trên sao kê ngân hàng. Cần xác minh pháp nhân bán, quốc gia, hóa đơn/biên nhận và tình trạng đăng ký thuế tại Việt Nam.',
      consequence: 'Nếu nhà cung cấp chưa khấu trừ đủ thuế VN mà doanh nghiệp không khai 01/NTNN sẽ phát sinh rủi ro truy thu và tiền chậm nộp.',
      legalBasis: 'Thông tư 103/2014/TT-BTC, Thông tư 69/2025/TT-BTC và Thông tư 20/2026/TT-BTC',
      fixPlan: 'Thu thập Invoice/Receipt từng khoản, xác nhận thuế đã bao gồm hay chưa rồi chọn miễn 01/NTNN hoặc lập tờ khai 01/NTNN.',
      actionRoute: '/admin/finance/tax/contractor',
    });
  } else {
    add({
      code: 'FCT-01-008',
      title: foreignSum === 0 ? 'Không có khoản chi nước ngoài cần rà soát' : 'Đã đánh giá thuế nhà thầu cho toàn bộ khoản chi nước ngoài',
      status: COMPILER_STATUS.PASS,
      category: 'fct',
      affectedAmount: foreignSum,
    });
  }

  // 8. ESCROW-3388-007 (TK 3388 collection-on-behalf, wrong transfer, fee separation)
  const gl3388Net = -glSumPrefix(glBalances, '3388');
  const wrongTransfers = (cashRows || []).filter((c) => c.status !== 'Đã hủy' && /chuyển nhầm|chuyen nham/i.test(String(c.note || '')));
  const platformFeeMentions = (cashRows || []).filter((c) => c.status !== 'Đã hủy' && /phí sàn|phi san/i.test(String(c.note || '')));
  if (wrongTransfers.length > 0 || platformFeeMentions.length > 0) {
    add({
      code: 'ESCROW-3388-007',
      title: `TK 3388 (${gl3388Net.toLocaleString('vi-VN')} đ) có ${wrongTransfers.length} khoản chuyển nhầm và ${platformFeeMentions.length} khoản cần tách phí sàn`,
      status: COMPILER_STATUS.REVIEW,
      category: 'escrow',
      blocking: false,
      affectedAmount: gl3388Net,
      relatedDocs: [...wrongTransfers, ...platformFeeMentions].map((c) => c.code),
      cause: 'Khoản chuyển nhầm chỉ được hoàn trả qua quy trình tra soát/hoàn tiền ngân hàng chính thức; khoản thu hộ sàn cần tách riêng phần phí sàn thuộc doanh thu doanh nghiệp.',
      consequence: 'Giữ lẫn tiền thu hộ với doanh thu hoặc tự ghi giảm không có sao kê ngân hàng sẽ làm sai báo cáo thuế.',
      fixPlan: 'Đối chiếu hợp đồng sàn và chờ sao kê/webhook hoàn trả ngân hàng chính thức.',
      actionRoute: '/admin/finance/cash/transactions',
    });
  } else {
    add({
      code: 'ESCROW-3388-007',
      title: `Tiền thu hộ và giữ hộ (TK 3388: ${gl3388Net.toLocaleString('vi-VN')} đ) đã tách khỏi doanh thu`,
      status: COMPILER_STATUS.PASS,
      category: 'escrow',
      affectedAmount: gl3388Net,
    });
  }

  // 9. REV-511-006 (Output e-invoices, 8% vs 10% Cloud Server review, GL 511/33311 parity)
  const replacedParentIds = replacedInvoiceIds(einvoices || []);
  const issuedEinvs = (einvoices || []).filter((e) => (
    ['issued', 'adjusted'].includes(String(e.status || ''))
    && !replacedParentIds.has(String(e.id || ''))
  ));
  const issuedSub = issuedEinvs.reduce((s, e) => s + toVndInt(e.subtotal_amount), 0);
  const issuedVat = issuedEinvs.reduce((s, e) => s + toVndInt(e.vat_amount), 0);
  const gl511Net = -glSumPrefix(glBalances, '511');
  const gl33311Net = -glSumPrefix(glBalances, '33311');
  const rate8Count = issuedEinvs.filter((e) => Number(e.vat_rate) === 8).length;
  const draftCount = (einvoices || []).filter((e) => e.status === 'draft').length;
  if (gl511Net !== issuedSub || gl33311Net !== issuedVat) {
    add({
      code: 'REV-511-006',
      title: `Doanh thu/VAT Sổ Cái lệch hóa đơn phát hành (511: ${gl511Net - issuedSub} đ, 33311: ${gl33311Net - issuedVat} đ)`,
      status: COMPILER_STATUS.ERROR,
      category: 'revenue',
      blocking: true,
      affectedAmount: Math.abs(gl511Net - issuedSub) + Math.abs(gl33311Net - issuedVat),
      cause: 'Hóa đơn thay thế chưa đảo bút toán hoặc hóa đơn phát hành chưa đồng bộ Sổ Cái.',
      consequence: 'Tờ khai GTGT và BCTC kết quả kinh doanh bị lệch.',
      fixPlan: 'Đồng bộ lại hóa đơn phát hành sang Sổ Cái và kiểm tra các bút toán đảo hóa đơn thay thế.',
      actionRoute: '/admin/finance/e-invoice/list',
    });
  } else if (rate8Count > 0 || draftCount > 0) {
    add({
      code: 'REV-511-006',
      title: `Doanh thu 511 (${gl511Net.toLocaleString('vi-VN')} đ) khớp Sổ Cái; cần rà soát ${rate8Count} hóa đơn thuế 8% và ${draftCount} bản nháp`,
      status: COMPILER_STATUS.REVIEW,
      category: 'revenue',
      blocking: false,
      affectedAmount: rate8Count > 0 ? issuedEinvs.filter((e) => Number(e.vat_rate) === 8).reduce((s, e) => s + toVndInt(e.total_amount), 0) : 0,
      cause: 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) có thể thuộc nhóm dịch vụ viễn thông/hạ tầng không được giảm 8% theo NĐ 174/2025/NĐ-CP và Luật Viễn thông 24/2023/QH15. Không tự sửa hóa đơn đã phát hành.',
      consequence: 'Xuất 8% thay vì 10% có nguy cơ bị truy thu 2% GTGT nếu cơ quan thuế xếp vào dịch vụ viễn thông.',
      legalBasis: 'Nghị định 174/2025/NĐ-CP, Luật Viễn thông 24/2023/QH15',
      fixPlan: 'Tham vấn cơ quan thuế quản lý trực tiếp về mã ngành dịch vụ Cloud Server; phát hành nốt hóa đơn nháp đúng thời điểm.',
      actionRoute: '/admin/finance/e-invoice/list',
    });
  } else {
    add({
      code: 'REV-511-006',
      title: `Doanh thu 511 (${gl511Net.toLocaleString('vi-VN')} đ) và VAT 33311 (${gl33311Net.toLocaleString('vi-VN')} đ) khớp hoàn toàn`,
      status: COMPILER_STATUS.PASS,
      category: 'revenue',
      affectedAmount: gl511Net,
    });
  }

  // 10. SHOP-010 (code vs name collision check across active shops)
  const activeShops = (shopRows || []).filter((s) => String(s.status || '').toLowerCase() === 'active');
  const collisions = [];
  for (let i = 0; i < activeShops.length; i += 1) {
    for (let j = i + 1; j < activeShops.length; j += 1) {
      const a = activeShops[i];
      const b = activeShops[j];
      const aName = normPlain(a.name);
      const bName = normPlain(b.name);
      const aCode = normPlain(a.code);
      const bCode = normPlain(b.code);
      if ((aName && aName === bName) || (aName && aName === bCode) || (bName && bName === aCode)) {
        collisions.push(`${a.code} ("${a.name}") <-> ${b.code} ("${b.name}")`);
      }
    }
  }
  add({
    code: 'SHOP-010',
    title: collisions.length > 0 ? `Phát hiện ${collisions.length} nguồn thu trùng tên hoặc trùng mã` : 'Danh mục nguồn thu rõ ràng, không trùng lặp',
    status: collisions.length > 0 ? COMPILER_STATUS.WARNING : COMPILER_STATUS.PASS,
    category: 'revenue',
    relatedDocs: collisions,
    cause: collisions.join('; '),
    fixPlan: 'Đổi tên hiển thị cho khớp dịch vụ thực tế (ví dụ: MAMMC thay vì KIYOMC).',
    actionRoute: '/admin/finance/sales/shops',
  });

  // 11. TAX-PROFILE-011 (Company tax profile & holiday-adjusted deadlines)
  const missingProfile = [];
  if (!String(companyProfile?.taxCode || '').trim()) missingProfile.push('Mã số thuế');
  if (!String(companyProfile?.registrationDate || companyProfile?.establishedDate || '').trim()) missingProfile.push('Ngày thành lập / ĐKDN lần đầu');
  if (!String(companyProfile?.businessType || companyProfile?.legalForm || '').trim()) missingProfile.push('Loại hình doanh nghiệp');
  add({
    code: 'TAX-PROFILE-011',
    title: missingProfile.length > 0 ? `Thiếu thông tin hồ sơ thuế để chốt thuế suất TNDN (${missingProfile.join(', ')})` : 'Hồ sơ thuế doanh nghiệp đầy đủ',
    status: missingProfile.length > 0 ? COMPILER_STATUS.REVIEW : COMPILER_STATUS.PASS,
    category: 'tax_profile',
    cause: missingProfile.length > 0 ? 'Chưa xác minh ngày thành lập lần đầu và doanh thu năm trước nên hệ thống không được tự áp mức miễn thuế 3 năm hay thuế suất 15%.' : 'Đủ căn cứ xác định kỳ kê khai và chính sách ưu đãi.',
    legalBasis: 'Luật Thuế TNDN 67/2025/QH15, Nghị quyết 198/2025/QH15',
    fixPlan: 'Cập nhật ngày thành lập, loại hình và doanh thu năm trước trong Cài đặt công ty.',
    actionRoute: '/admin/system/company-settings',
  });

  // 12. PAYROLL-012 (Never fake PASS when payroll not entered yet)
  const activeEmployees = (employeeRows || []).filter((e) => !/nghỉ việc|inactive|terminated/i.test(String(e.status || '')));
  if (activeEmployees.length > 0 && (payrollRows || []).length === 0) {
    add({
      code: 'PAYROLL-012',
      title: `Chưa ghi nhận bảng lương và nghĩa vụ BHXH/TNCN cho ${activeEmployees.length} nhân sự đang làm việc`,
      status: COMPILER_STATUS.NOT_CHECKED,
      category: 'payroll',
      blocking: false,
      cause: 'Chưa có bảng lương nào trong kỳ để đối chiếu chi phí lương và BHXH/TNCN.',
      consequence: 'Chưa kiểm tra được đầy đủ nghĩa vụ khấu trừ TNCN và chi phí tiền lương được trừ.',
      fixPlan: 'Lập bảng lương hoặc xác nhận chưa phát sinh trả lương trong kỳ.',
      actionRoute: '/admin/finance/payroll',
    });
  } else {
    add({
      code: 'PAYROLL-012',
      title: activeEmployees.length === 0 ? 'Chưa có nhân sự cần tính lương' : 'Dữ liệu bảng lương đã sẵn sàng đối chiếu',
      status: activeEmployees.length === 0 ? COMPILER_STATUS.NOT_CHECKED : COMPILER_STATUS.PASS,
      category: 'payroll',
    });
  }

  // Bank 112 & Intermediary 1388 subledger parity
  const gl112Net = glSumPrefix(glBalances, '112');
  const gl1388Net = glSumPrefix(glBalances, '1388');
  const bankAcctsInterm = (bankAccounts || []).filter(isIntermediaryBankAccount);
  const badInterm = bankAcctsInterm.filter((a) => !String(a.ledger_account_code || '').replace(/^TK\s*/i, '').trim().startsWith('1388'));
  add({
    code: 'INTERM-1388-002',
    title: badInterm.length > 0 ? `${badInterm.length} tài khoản trung gian đặt sai mã sổ cái (cần 1388)` : `Ví trung gian thu hộ (TK 1388: ${gl1388Net.toLocaleString('vi-VN')} đ) đúng chuẩn`,
    status: badInterm.length > 0 ? COMPILER_STATUS.ERROR : COMPILER_STATUS.PASS,
    category: 'bank',
    blocking: badInterm.length > 0,
    affectedAmount: gl1388Net,
    actionRoute: '/admin/finance/cash/bank-accounts',
  });

  // Tax projection (transparent range — never fabricates unverified SME exemption!)
  const rev511 = gl511Net;
  const fin515 = -glSumPrefix(glBalances, '515');
  const exp6425 = glSumPrefix(glBalances, '6425');
  const exp6427 = glSumPrefix(glBalances, '6427');
  const accountingProfitBeforeAlloc = rev511 + fin515 - exp6425 - exp6427;
  // B4 portion that is actually inside 642 expenses right now (check GL flags AND linked cash/purchase doc metadata)
  const b4CashIds = new Set(
    (cashRows || [])
      .filter((c) => c.status !== 'Đã hủy' && String(c.purchase_purpose || '').trim() === 'no_invoice_b4_non_deductible')
      .map((c) => String(c.id)),
  );
  const b4CashCodes = new Set(
    (cashRows || [])
      .filter((c) => b4CashIds.has(String(c.id)))
      .map((c) => String(c.code || '').trim())
      .filter(Boolean),
  );
  const b4DocIds = new Set(
    (docs || [])
      .filter((d) => d.status !== 'Đã hủy' && d.document_type === 'purchase')
      .filter((d) => {
        const t = purchaseMetaMap.get(String(d.id)) || {};
        return t.citNonDeductible === true || String(t.taxAdjustmentTag || '').trim() === 'B4_NON_DEDUCTIBLE';
      })
      .map((d) => String(d.id)),
  );
  for (const l of allLinks || []) {
    if (l.status && l.status !== 'active') continue;
    if (l.source_type === 'finance_document' && l.target_type === 'cash_transaction' && b4DocIds.has(String(l.source_id))) {
      b4CashIds.add(String(l.target_id));
    } else if (l.target_type === 'finance_document' && l.source_type === 'cash_transaction' && b4DocIds.has(String(l.target_id))) {
      b4CashIds.add(String(l.source_id));
    }
  }
  const cashCodeByIdForB4 = new Map((cashRows || []).map((c) => [String(c.id), String(c.code || '').trim()]));
  for (const cid of b4CashIds) {
    const code = cashCodeByIdForB4.get(cid);
    if (code) b4CashCodes.add(code);
  }
  const isB4GlEntry = (g) => {
    if (g.citNonDeductible === true || g.taxAdjustmentTag === 'B4_NON_DEDUCTIBLE') return true;
    const key = String(g.key || '');
    if (key.startsWith('cash-voucher:')) {
      const refCashId = key.split(':')[1] || '';
      if (b4CashIds.has(refCashId)) return true;
    }
    const vc = String(g.voucherCode || '').trim();
    return Boolean(vc && b4CashCodes.has(vc));
  };
  const b4InExpenseDocs = activeGl
    .filter((g) => isB4GlEntry(g) && extractGlLegs(g).some((l) => l.account.startsWith('642')))
    .reduce((s, g) => s + extractGlLegs(g).filter((l) => l.account.startsWith('642')).reduce((ss, l) => ss + l.debit - l.credit, 0), 0);
  const taxableIncomeEst = Math.max(0, accountingProfitBeforeAlloc + b4InExpenseDocs);
  const citTiers = defaultTaxPolicy().cit?.tiers || [];
  const tierSmallRate = citTiers[0]?.rate ?? 0;
  const tierStandardRate = citTiers[citTiers.length - 1]?.rate ?? 0;
  const q4BaseDeadline = '2027-01-31';
  const q4Deadline = resolveHolidayAdjustedDeadline(q4BaseDeadline);
  const taxProjection = {
    accountingProfitBeforeAlloc,
    revenue511: rev511,
    financialIncome515: fin515,
    expense6425: exp6425,
    expense6427: exp6427,
    b4TotalDocs,
    b4AssetValueNotExpensedYet: b4AssetValue,
    b4RecognizedExpenseInPeriod: b4InExpenseDocs,
    estimatedTaxableIncome: taxableIncomeEst,
    vatOutput: issuedVat,
    vatInputDeductible: gl1331Net,
    vatPayable: Math.max(0, issuedVat - gl1331Net),
    citEstimateIfStandard20: Math.round(taxableIncomeEst * tierStandardRate),
    citEstimateIfSmall15: Math.round(taxableIncomeEst * tierSmallRate),
    citEstimateIfSmeExempt: 0,
    citNote: missingProfile.length > 0
      ? 'Chưa có đủ ngày thành lập/doanh thu năm trước để kết luận miễn thuế 3 năm (0 đ) hay thuế suất 15%; tạm hiển thị cả 3 kịch bản.'
      : 'Áp dụng đúng theo hồ sơ thuế đã xác minh.',
    nextFilingDeadline: q4Deadline,
    q4FilingPeriod: 'Quý 4/2026',
  };

  // Counts (strictly never conflate REVIEW / NOT_CHECKED with PASS!)
  const counts = {
    ERROR: checks.filter((c) => c.status === COMPILER_STATUS.ERROR).length,
    WARNING: checks.filter((c) => c.status === COMPILER_STATUS.WARNING).length,
    REVIEW: checks.filter((c) => c.status === COMPILER_STATUS.REVIEW).length,
    INFO: checks.filter((c) => c.status === COMPILER_STATUS.INFO).length,
    PASS: checks.filter((c) => c.status === COMPILER_STATUS.PASS).length,
    NOT_CHECKED: checks.filter((c) => c.status === COMPILER_STATUS.NOT_CHECKED).length,
  };

  const preCloseReady = counts.ERROR === 0;
  const fullyVerified = counts.ERROR === 0 && counts.REVIEW === 0 && counts.NOT_CHECKED === 0;

  // 9 simple plain-Vietnamese workspace summary cards
  const cards = [
    { key: 'today', label: 'Việc cần làm hôm nay', count: counts.ERROR + counts.WARNING + counts.REVIEW, amount: 0, tone: counts.ERROR > 0 ? 'error' : 'warning' },
    { key: 'missing_docs', label: 'Chứng từ còn thiếu', count: b4Docs.length, amount: b4TotalDocs, tone: b4Docs.length > 0 ? 'warning' : 'success' },
    { key: 'unidentified_cash', label: 'Khoản tiền chưa xác định', count: open331Entries.length + wrongTransfers.length, amount: gl331Net + wrongTransfers.reduce((s, c) => s + toVndInt(c.amount), 0), tone: (gl331Net > 0 || wrongTransfers.length > 0) ? 'warning' : 'success' },
    { key: 'tax_est', label: 'Thuế GTGT dự kiến', count: (taxObligationRows || []).length || 1, amount: taxProjection.vatPayable, tone: 'primary' },
    { key: 'unallocated', label: 'Chi phí chưa phân bổ', count: activeSchedules.length === 0 && gl242Net > 0 ? 1 : 0, amount: gl242Net, tone: gl242Net > 0 && activeSchedules.length === 0 ? 'warning' : 'success' },
    { key: 'receivables', label: 'Công nợ cần xử lý', count: rec131.cardDiscountCount + (rec131.unexplainedItems.length), amount: rec131.total131, tone: rec131.total131 !== 0 ? 'warning' : 'success' },
    { key: 'errors', label: 'Lỗi cần sửa', count: counts.ERROR, amount: 0, tone: counts.ERROR > 0 ? 'error' : 'success' },
    { key: 'deadlines', label: 'Hồ sơ sắp đến hạn', count: 1, amount: taxProjection.vatPayable, note: `Hạn Q4/2026: ${q4Deadline.split('-').reverse().join('/')}`, tone: 'primary' },
    { key: 'preclose', label: 'Kiểm tra trước khi khóa sổ', count: counts.ERROR + counts.REVIEW + counts.NOT_CHECKED, note: preCloseReady ? (fullyVerified ? 'Sẵn sàng khóa sổ' : 'Còn mục cần xác minh/chưa kiểm tra') : 'Đang chặn khóa sổ', tone: preCloseReady ? (fullyVerified ? 'success' : 'warning') : 'error' },
  ];

  return {
    asOfDate,
    preCloseReady,
    fullyVerified,
    counts,
    checks,
    cards,
    taxProjection,
    receivable131Trace: rec131,
    supplierWallets: walletSummaries,
    vatStatusBreakdown,
    serverBom: bomCheck,
    totals: {
      glTotalDebit: totalDr,
      glTotalCredit: totalCr,
      bank112: gl112Net,
      intermediary1388: gl1388Net,
      vatInput1331: gl1331Net,
      tools153: gl153Net,
      prepaid242: gl242Net,
      ap331: gl331Net,
      escrow3388: gl3388Net,
      revenue511: gl511Net,
      vatOutput33311: gl33311Net,
    },
    periodLocksCount: Object.keys(periodLocks || {}).length,
  };
}
