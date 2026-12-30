// Single source of truth for the KiyoERP V2 Purchase Decision Table (Blueprint p.25-26)
// and Rust-style structured diagnostics (ORG-01 .. RET-12, Blueprint p.27-28).
import { toVndInt } from './documentLinksEngine.mjs';
import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';

export const PURCHASE_BRANCHES = Object.freeze({
  with_vat_invoice: {
    key: 'with_vat_invoice',
    label: 'Có hóa đơn GTGT',
    checklist: ['Chứng từ gốc (XML hoặc PDF/ảnh)', 'Đúng MST bên mua', 'Dòng hàng, mục đích và tình trạng nhận', 'Chứng từ thanh toán nếu từ ngưỡng 5 triệu'],
    vatPolicy: 'Xét GTGT theo từng phần và điều kiện thanh toán không dùng tiền mặt.',
    citPolicy: 'Xét chi phí được trừ theo mục đích kinh doanh và từng kỳ phân bổ.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  sales_invoice: {
    key: 'sales_invoice',
    label: 'Hóa đơn bán hàng',
    checklist: ['Hóa đơn bán hàng gốc', 'Chi tiết hàng hóa/dịch vụ', 'Biên bản giao nhận', 'Chứng từ thanh toán'],
    vatPolicy: 'Không tự tách GTGT đầu vào từ hóa đơn bán hàng trực tiếp (0 đ).',
    citPolicy: 'Xét giá trị mua và chi phí theo hồ sơ thực tế.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  received_waiting_invoice: {
    key: 'received_waiting_invoice',
    label: 'Đã nhận hàng, chờ hóa đơn',
    checklist: ['Phiếu nhận hàng / biên bản bàn giao', 'Căn cứ giá tạm tính', 'Hạn bổ sung hóa đơn theo hợp đồng', 'Người chịu trách nhiệm theo dõi'],
    vatPolicy: 'Chưa tự khấu trừ GTGT khi chưa nhận hóa đơn hợp lệ.',
    citPolicy: 'Ghi nháp theo dõi hạn nhắc; khi hóa đơn về chỉ ghép và điều chỉnh phần chênh.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  advance_not_received: {
    key: 'advance_not_received',
    label: 'Đã ứng, chưa nhận hàng',
    checklist: ['Hợp đồng hoặc đơn đặt hàng', 'Số tiền đã ứng trước', 'Hạn giao hàng', 'Giao dịch ngân hàng đã chi'],
    vatPolicy: 'Chưa khấu trừ GTGT khi chưa có hóa đơn.',
    citPolicy: 'Theo dõi khoản trả trước; không biến thành đã nhận hoặc đưa thẳng vào chi phí.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  personal_asset: {
    key: 'personal_asset',
    label: 'Cá nhân bán tài sản của họ',
    checklist: ['Biên bản giao nhận máy hoặc tài sản', 'Xác nhận tài sản do chính cá nhân từng dùng', 'Chứng từ trả tiền', 'Thông tin người bán để xét bảng kê 02/TNDN'],
    vatPolicy: 'Không phát sinh GTGT khấu trừ từ bảng kê (0 đ). Giữ riêng với thuế suất 0%.',
    citPolicy: 'Chỉ mở dự thảo bảng kê 02/TNDN khi xác nhận tài sản họ từng dùng trực tiếp và đủ điều kiện.',
    allowList02Tndn: true,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  household_business: {
    key: 'household_business',
    label: 'Hộ hoặc cá nhân kinh doanh',
    checklist: ['Thông tin hộ kinh doanh cần đối chiếu', 'Loại giao dịch (tự bán hay mua đi bán lại)', 'Căn cứ doanh thu năm dưới ngưỡng luật định của người bán', 'Chứng từ chi trả'],
    vatPolicy: 'Không phát sinh GTGT khấu trừ khi chưa có hóa đơn GTGT (0 đ).',
    citPolicy: 'Không dùng giá một lần mua để suy ra doanh thu năm của người bán; chỉ mở bảng kê khi đủ hồ sơ.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  direct_producer: {
    key: 'direct_producer',
    label: 'Người trực tiếp sản xuất, đánh bắt, thu nhặt',
    checklist: ['Đối chiếu nhóm sản phẩm, vật liệu hoặc phế liệu theo danh mục được phép', 'Xác nhận tư cách người trực tiếp sản xuất', 'Chứng từ chi trả'],
    vatPolicy: 'Không phát sinh GTGT khấu trừ từ bảng kê (0 đ).',
    citPolicy: 'Không mở rộng cho hàng mua đi bán lại hoặc người bán lẻ thông thường.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  missing_required_invoice: {
    key: 'missing_required_invoice',
    label: 'Cửa hàng phải xuất hóa đơn nhưng chưa gửi',
    checklist: ['Bằng chứng đã yêu cầu người bán xuất hóa đơn', 'Biên bản giao hàng (nếu đã nhận)', 'Chứng từ trả tiền (nếu đã chi)', 'Hạn bổ sung hóa đơn'],
    vatPolicy: 'Treo phần GTGT thiếu căn cứ; không dùng bảng kê cá nhân thay thế hóa đơn cửa hàng.',
    citPolicy: 'Chưa tự kết luận loại hoặc trừ chi phí; yêu cầu bổ sung trước khi ghi sổ thuế.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  import_foreign: {
    key: 'import_foreign',
    label: 'Hàng nhập khẩu hoặc dịch vụ nước ngoài',
    checklist: ['Tờ khai hải quan (nếu nhập khẩu hàng)', 'Hóa đơn thương mại (Invoice)', 'Chứng từ nộp thuế khâu nhập khẩu hoặc rà soát 01/NTNN', 'Hợp đồng và đồng tiền gốc'],
    vatPolicy: 'Đối chiếu theo lô nhập khẩu và chứng từ nộp thuế; không buộc hóa đơn nội địa cho mọi lô.',
    citPolicy: 'Kiểm tra tình trạng đăng ký thuế Việt Nam của nhà cung cấp nước ngoài trước khi kết luận 01/NTNN.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  employee_proxy: {
    key: 'employee_proxy',
    label: 'Nhân viên mua hộ',
    checklist: ['Đề nghị mua hoặc ủy quyền bằng văn bản', 'Hóa đơn người bán xuất đúng công ty', 'Chứng từ thanh toán hai chặng (ứng và trả nhà cung cấp)', 'Đối chiếu khoản đã hoàn ứng'],
    vatPolicy: 'Kiểm tra đủ chứng từ ủy quyền và thanh toán hai chặng trước khi khấu trừ GTGT.',
    citPolicy: 'Gắn đúng người ứng với giao dịch để chặn chi hoàn ứng hai lần.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
  unknown: {
    key: 'unknown',
    label: 'Chưa xác định',
    checklist: ['Giữ nguyên dữ kiện đã biết', 'Ghi rõ thông tin còn thiếu', 'Giao người phụ trách rà soát kèm hạn'],
    vatPolicy: 'Không tự đoán. Giữ trạng thái chờ xác minh.',
    citPolicy: 'Chặn kết luận thuế khi chưa đủ dữ liệu.',
    allowList02Tndn: false,
    autoReceiveGoods: false,
    autoCreatePayment: false,
    autoPostGl: false,
  },
});

function normSeller(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function formatRustDiagnostic({
  code,
  severity = 'review',
  title,
  reason,
  affectedAmount = 0,
  affectedVouchers = [],
  blockedActions = [],
  allowedActions = ['save_draft'],
  legalBasis = '',
  ruleVersion = 'v2-2026-12',
  formula = '',
  fixActions = [],
}) {
  return {
    code,
    severity,
    title,
    reason,
    affectedAmount: toVndInt(affectedAmount),
    affectedVouchers,
    blockedActions,
    allowedActions,
    legalBasis,
    ruleVersion,
    formula,
    fixActions,
  };
}

export function maskIdentityNumber(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '*'.repeat(clean.length);
  return `${clean.slice(0, 2)}${'*'.repeat(Math.max(2, clean.length - 5))}${clean.slice(-3)}`;
}

export function matchPurchaseCandidates(input = {}, existingDocs = [], options = {}) {
  const linkedInvoiceDocIds = options.linkedInvoiceDocIds instanceof Set ? options.linkedInvoiceDocIds : new Set();
  const paymentsByDocId = options.paymentsByDocId instanceof Map ? options.paymentsByDocId : new Map();
  const targetAmount = toVndInt(input.grossInvoiceAmount || input.amount || ((Number(input.subtotalAmount || 0) + Number(input.vatAmount || 0))));
  const targetMst = String(input.taxCode || '').trim().replace(/\s+/g, '');
  const targetSeller = normSeller(input.partnerName);
  const excludeDocId = String(input.excludeDocId || '').trim();

  if (!(targetAmount > 0)) return { candidates: [], autoSelected: null };

  const candidates = [];
  for (const d of existingDocs || []) {
    if (d.document_type && d.document_type !== 'purchase') continue;
    if (String(d.status || '') === 'Đã hủy') continue;
    const docId = String(d.id || d.key || '');
    if (!docId || (excludeDocId && docId === excludeDocId)) continue;
    if (linkedInvoiceDocIds.has(docId)) continue;

    const docAmount = toVndInt(d.amount || 0);
    if (Math.abs(docAmount - targetAmount) > 1) continue;

    const docMst = String(d.tax_code || '').trim().replace(/\s+/g, '');
    const docSeller = normSeller(d.partner_name);
    let score = 1;
    let sellerMatched = false;
    if (targetMst && docMst && targetMst === docMst) {
      score += 4;
      sellerMatched = true;
    } else if (targetSeller && docSeller && (docSeller === targetSeller || docSeller.includes(targetSeller) || targetSeller.includes(docSeller))) {
      score += 2;
      sellerMatched = true;
    }
    if ((targetMst || targetSeller) && !sellerMatched && (docMst || docSeller)) continue;

    const payments = (paymentsByDocId.get(docId) || []).map((p) => ({
      id: String(p.id || ''),
      code: String(p.code || ''),
      date: String(p.date || p.transaction_date || '').slice(0, 10),
      amount: toVndInt(p.amount || 0),
      method: String(p.method || ''),
      reference: String(p.reference || ''),
    }));
    const paidFromLinks = payments.reduce((s, p) => s + p.amount, 0);
    const paidAmount = paidFromLinks > 0 ? paidFromLinks : toVndInt(d.paid_amount || d.paidAmount || 0);
    candidates.push({
      id: docId,
      code: String(d.code || ''),
      partnerName: String(d.partner_name || d.partnerName || ''),
      taxCode: docMst,
      description: String(d.description || ''),
      documentDate: String(d.document_date || d.documentDate || '').slice(0, 10),
      status: String(d.status || ''),
      amount: docAmount,
      paidAmount,
      remainingAmount: Math.max(0, docAmount - paidAmount),
      payments,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score || `${b.documentDate}|${b.code}`.localeCompare(`${a.documentDate}|${a.code}`));
  // Rule #2 & #3: auto-select ONLY when there is a single unambiguous candidate.
  const autoSelected = candidates.length === 1 ? candidates[0] : null;
  return { candidates: candidates.slice(0, 10), autoSelected };
}

export function buildList02TndnDraft(input = {}, companyProfile = {}) {
  const amount = toVndInt(input.amount || 0);
  const qty = Math.max(1, Number(input.quantity || 1));
  const unitPrice = qty > 0 ? Math.round(amount / qty) : amount;
  return {
    formCode: '02/TNDN',
    legalBasis: 'Thông tư 20/2026/TT-BTC Mẫu 02/TNDN và 74/VBHN-BTC Điều 9',
    companyName: String(companyProfile?.companyName || companyProfile?.company_name || ''),
    companyTaxCode: String(companyProfile?.taxCode || companyProfile?.tax_code || ''),
    purchaseDate: String(input.documentDate || '').slice(0, 10),
    sellerName: String(input.partnerName || ''),
    sellerAddress: String(input.sellerAddress || ''),
    sellerIdMasked: maskIdentityNumber(input.sellerIdNumber || ''),
    itemName: String(input.description || 'Tài sản mua lại từ cá nhân'),
    assetSerialNumber: String(input.assetSerialNumber || ''),
    quantity: qty,
    unitPrice,
    totalAmount: amount,
    deductibleVat: 0,
    paymentProofStatus: input.paymentMethod === 'CK' ? 'Chuyển khoản ngân hàng (đối chiếu sao kê)' : (input.paid ? 'Đã ghi nhận chi trả - cần đính kèm chứng từ' : 'Chưa thanh toán'),
    approvalStatus: 'draft_pending_accountant_review',
  };
}

/**
 * Case 11 (67/VBHN-BTC Điều 25, 26): Deferred payment VAT lifecycle.
 * - Before due date with written contract + valid VAT invoice -> deductible.
 * - At/after due date with unpaid or cash-only portion -> reduce input VAT proportionally in due-date period.
 * - When non-cash payment proof arrives in a later period -> eligible to re-deduct in that later period.
 */
export function evaluateDeferredPaymentVat({
  contractWritten = false,
  invoiceValid = true,
  totalAmount = 0,
  vatAmount = 0,
  dueDate = '',
  asOfDate = '',
  paidNonCashByDueDate = 0,
  paidNonCashLater = 0,
  laterPaymentPeriod = '',
} = {}) {
  const total = toVndInt(totalAmount);
  const vat = toVndInt(vatAmount);
  const due = String(dueDate || '').slice(0, 10);
  const nowDate = String(asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const threshold = resolveNonCashThreshold(due || nowDate).amount;
  const duePeriod = due ? due.slice(0, 7) : '';

  if (!invoiceValid || vat <= 0) {
    return { phase: 'not_eligible', deductibleVatNow: 0, adjustmentDownInDuePeriod: 0, reDeductibleInLaterPeriod: 0, duePeriod, laterPaymentPeriod };
  }
  if (total < threshold) {
    return { phase: 'below_threshold', deductibleVatNow: vat, adjustmentDownInDuePeriod: 0, reDeductibleInLaterPeriod: 0, duePeriod, laterPaymentPeriod };
  }
  if (!contractWritten) {
    return { phase: 'missing_written_contract', deductibleVatNow: 0, adjustmentDownInDuePeriod: 0, reDeductibleInLaterPeriod: 0, duePeriod, laterPaymentPeriod, code: 'VAT-026' };
  }
  if (due && nowDate < due) {
    return { phase: 'before_due_date', deductibleVatNow: vat, adjustmentDownInDuePeriod: 0, reDeductibleInLaterPeriod: 0, duePeriod, laterPaymentPeriod };
  }
  const paidOnTime = Math.min(total, Math.max(0, toVndInt(paidNonCashByDueDate)));
  const shortfallAtDue = Math.max(0, total - paidOnTime);
  const adjustmentDown = total > 0 ? Math.round((vat * shortfallAtDue) / total) : 0;
  const laterPaid = Math.min(shortfallAtDue, Math.max(0, toVndInt(paidNonCashLater)));
  const reDeductible = total > 0 ? Math.round((vat * laterPaid) / total) : 0;
  return {
    phase: shortfallAtDue === 0 ? 'settled_on_time' : (laterPaid > 0 ? 'later_settled_redeductible' : 'due_date_shortfall'),
    deductibleVatNow: Math.max(0, vat - adjustmentDown),
    adjustmentDownInDuePeriod: adjustmentDown,
    reDeductibleInLaterPeriod: reDeductible,
    unpaidRemaining: Math.max(0, shortfallAtDue - laterPaid),
    duePeriod,
    laterPaymentPeriod,
    code: shortfallAtDue > 0 ? 'VAT-026' : '',
  };
}

/**
 * Case 13 (PAY-08): Block auto-matching when 2+ payment candidates match amount/near date with different payees.
 */
export function evaluateAmbiguousBankMatch(candidates = [], target = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) return { status: 'no_match', autoMatchAllowed: false, diagnostic: null };
  if (list.length === 1) {
    const only = list[0];
    const targetPayee = normSeller(target.partnerName);
    const candPayee = normSeller(only.payeeName || only.counterparty);
    if (targetPayee && candPayee && !candPayee.includes(targetPayee) && !targetPayee.includes(candPayee)) {
      return {
        status: 'payee_mismatch',
        autoMatchAllowed: false,
        diagnostic: formatRustDiagnostic({
          code: 'PAY-08',
          severity: 'blocking',
          title: 'Người thụ hưởng trên sao kê khác nhà cung cấp trên hóa đơn',
          reason: `Sao kê ghi "${only.payeeName || only.counterparty}" nhưng hóa đơn ghi "${target.partnerName}".`,
          affectedAmount: target.amount || only.amount,
          blockedActions: ['auto_match_payment'],
          allowedActions: ['manual_review'],
        }),
      };
    }
    return { status: 'single_match', autoMatchAllowed: true, matched: only, diagnostic: null };
  }
  return {
    status: 'ambiguous_multiple',
    autoMatchAllowed: false,
    candidates: list,
    diagnostic: formatRustDiagnostic({
      code: 'PAY-08',
      severity: 'blocking',
      title: `Có ${list.length} giao dịch chi cùng số tiền gần ngày nhưng khác người nhận`,
      reason: 'Không tự ghép theo dòng đầu tiên. Vui lòng đối chiếu số tài khoản nhận và chọn đúng giao dịch.',
      affectedAmount: target.amount || list[0]?.amount || 0,
      affectedVouchers: list.map((c) => `${c.code || c.id} (${c.payeeName || c.counterparty || 'Chưa rõ'})`),
      blockedActions: ['auto_match_payment'],
      allowedActions: ['select_candidate'],
    }),
  };
}

/**
 * Case 17 (Blueprint p.11, p.29): KiyoMC real cash vs promo bonus wallet reconciliation.
 * Deduplicates gateway webhooks by (providerTxId, accountId), splits real vs promo bonus,
 * applies consumption without creating duplicate bank inflow, and caps cash refund at remaining real cash.
 */
export function reconcileKiyoMcWallet({ events = [], deductionPolicy = 'real_first' } = {}) {
  const seenGateways = new Map();
  let realBankInflow = 0;
  let realBalance = 0;
  let bonusBalance = 0;
  let serviceRecognizedFromReal = 0;
  let promoUsed = 0;
  let refundedRealCash = 0;
  const duplicateEvents = [];
  const conflicts = [];

  for (const ev of events || []) {
    const type = String(ev?.type || '');
    const amt = toVndInt(ev?.amount || 0);
    if (type === 'gateway_topup') {
      const txKey = `${String(ev.providerTxId || '')}|${String(ev.accountId || '')}`;
      if (ev.providerTxId && seenGateways.has(txKey)) {
        const prev = seenGateways.get(txKey);
        if (prev.amount !== amt || String(prev.customerId || '') !== String(ev.customerId || '')) {
          conflicts.push({ code: 'PAY-08', providerTxId: ev.providerTxId, prev, incoming: ev });
        } else {
          duplicateEvents.push(ev.providerTxId);
        }
        continue;
      }
      if (ev.providerTxId) seenGateways.set(txKey, { amount: amt, customerId: ev.customerId || '' });
      realBankInflow += amt;
      realBalance += amt;
      const bonus = toVndInt(ev.promoBonus || 0);
      if (bonus > 0) bonusBalance += bonus;
    } else if (type === 'usage' || type === 'plan_switch_charge') {
      let need = amt;
      if (deductionPolicy === 'bonus_first') {
        const fromBonus = Math.min(bonusBalance, need);
        bonusBalance -= fromBonus;
        promoUsed += fromBonus;
        need -= fromBonus;
        const fromReal = Math.min(realBalance, need);
        realBalance -= fromReal;
        serviceRecognizedFromReal += fromReal;
      } else {
        const fromReal = Math.min(realBalance, need);
        realBalance -= fromReal;
        serviceRecognizedFromReal += fromReal;
        need -= fromReal;
        const fromBonus = Math.min(bonusBalance, need);
        bonusBalance -= fromBonus;
        promoUsed += fromBonus;
      }
    } else if (type === 'partial_refund') {
      const refundable = Math.min(realBalance, amt);
      realBalance -= refundable;
      refundedRealCash += refundable;
    }
  }

  return {
    realBankInflow,
    realBalance,
    bonusBalance,
    usableBalance: realBalance + bonusBalance,
    serviceRecognizedFromReal,
    promoUsed,
    refundedRealCash,
    duplicateEvents,
    conflicts,
    invariantsBalanced: realBankInflow === realBalance + serviceRecognizedFromReal + refundedRealCash,
  };
}

/**
 * Case 18 (Blueprint p.11, p.29): KiShop intermediary vs direct split with affiliate base rule guard.
 * Never guesses between gross vs net-after-labor when contract rule is missing (shows exact diff, e.g. 10.800 đ).
 */
export function evaluateKiShopOrderSplit({
  orderAmount = 0,
  model = 'intermediary',
  laborRate = 0,
  platformFeeRate = 0,
  affiliateRate = 0,
  affiliateBaseRule = '',
  disputeHoldAmount = 0,
  refundedAmount = 0,
} = {}) {
  const gross = toVndInt(orderAmount);
  const refunded = Math.min(gross, Math.max(0, toVndInt(refundedAmount)));
  const netOrder = Math.max(0, gross - refunded);
  const laborOnGross = Math.round((gross * Number(laborRate || 0)) / 100);
  const laborNet = Math.round((netOrder * Number(laborRate || 0)) / 100);
  const platformFeeGross = Math.round((gross * Number(platformFeeRate || 0)) / 100);
  const platformFeeNet = Math.round((netOrder * Number(platformFeeRate || 0)) / 100);

  if (Number(affiliateRate || 0) > 0 && Number(laborRate || 0) > 0 && !['gross', 'net_after_labor'].includes(affiliateBaseRule)) {
    const onGross = Math.round((gross * Number(affiliateRate)) / 100);
    const remAfterLabor = Math.max(0, gross - laborOnGross);
    const onRemainder = Math.round((remAfterLabor * Number(affiliateRate)) / 100);
    return {
      needsRuleConfirmation: true,
      question: `Tính ${affiliateRate}% hoa hồng trên khoản nào?`,
      options: [
        { rule: 'gross', label: `Trên giá đơn (${gross.toLocaleString('vi-VN')} đ)`, affiliateAmount: onGross, remainingBeforeOther: gross - laborOnGross - onGross },
        { rule: 'net_after_labor', label: `Trên phần còn lại sau công (${remAfterLabor.toLocaleString('vi-VN')} đ)`, affiliateAmount: onRemainder, remainingBeforeOther: remAfterLabor - onRemainder },
      ],
      differenceAmount: Math.abs(onGross - onRemainder),
      recognizedRevenue: 0,
      note: 'Không tự suy luận khi thiếu hợp đồng rõ ràng. Không coi phần còn lại là lợi nhuận hay doanh thu chịu thuế.',
    };
  }

  const affBase = affiliateBaseRule === 'net_after_labor' ? Math.max(0, netOrder - laborNet) : netOrder;
  const affiliateNet = Math.round((affBase * Number(affiliateRate || 0)) / 100);
  const escrowGrossLiability = model === 'intermediary' ? Math.max(0, netOrder - platformFeeNet) : 0;
  const disputeHeld = Math.min(netOrder, Math.max(0, toVndInt(disputeHoldAmount)));
  const sellerPayableNet = model === 'intermediary'
    ? Math.max(0, netOrder - platformFeeNet - disputeHeld)
    : 0;

  return {
    needsRuleConfirmation: false,
    model,
    grossOrder: gross,
    refundedAmount: refunded,
    netOrder,
    laborAmount: laborNet,
    affiliateAmount: affiliateNet,
    platformFee: platformFeeNet,
    disputeHeld,
    sellerPayableNet,
    escrowGrossLiability,
    // In intermediary model, gross escrow collection is NEVER added into platform revenue!
    platformRevenueCandidate: model === 'intermediary' ? platformFeeNet : netOrder,
    refundReversalSummary: refunded > 0 ? {
      reversedGross: refunded,
      reversedPlatformFee: platformFeeGross - platformFeeNet,
      reversedLabor: laborOnGross - laborNet,
    } : null,
  };
}

/**
 * Case 20 (Blueprint p.31, p.39): Inventory partial receipt + duplicate serial allocation guard.
 */
export function evaluateInventoryPartialAndSerial({
  orderedQty = 0,
  receivedQty = 0,
  scannedSerials = [],
  alreadyAssignedSerials = [],
} = {}) {
  const ordered = Math.max(0, Math.floor(Number(orderedQty || 0)));
  const received = Math.max(0, Math.floor(Number(receivedQty || 0)));
  const assignedSet = new Set((alreadyAssignedSerials || []).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean));
  const seenInBatch = new Set();
  const duplicateSerials = [];
  const validSerials = [];
  for (const raw of scannedSerials || []) {
    const s = String(raw || '').trim().toUpperCase();
    if (!s) continue;
    if (assignedSet.has(s) || seenInBatch.has(s)) duplicateSerials.push(s);
    else {
      seenInBatch.add(s);
      validSerials.push(s);
    }
  }
  const openRemainingQty = Math.max(0, ordered - received);
  const overReceivedQty = Math.max(0, received - ordered);
  return {
    orderedQty: ordered,
    acceptedStockQty: duplicateSerials.length > 0 ? validSerials.length : received,
    openRemainingQty,
    overReceivedQty,
    duplicateSerials,
    blocked: duplicateSerials.length > 0,
    warning: openRemainingQty > 0 ? `Còn thiếu ${openRemainingQty} sản phẩm so với đơn đặt (${received}/${ordered}).` : '',
    error: duplicateSerials.length > 0 ? `Số sê-ri đã được cấp hoặc quét trùng: ${duplicateSerials.join(', ')}. Không được cấp lần hai.` : '',
  };
}

export function evaluatePurchaseDecision(input = {}, existingDocs = [], options = {}) {
  const invoiceAnswer = String(input.invoiceAnswer || 'unknown').trim();
  const sellerType = String(input.sellerType || 'unknown').trim();
  const sellerUsedAsset = String(input.sellerUsedAsset || 'unknown').trim();
  const goodsReceived = Boolean(input.goodsReceived);
  const paid = Boolean(input.paid);
  const paymentMethod = String(input.paymentMethod || '').toUpperCase().trim();
  const documentDate = String(input.documentDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const partnerName = String(input.partnerName || '').trim();
  const taxCode = String(input.taxCode || '').trim().replace(/\s+/g, '');
  const docAmount = toVndInt(input.amount || 0);
  const subtotalAmount = input.subtotalAmount != null && input.subtotalAmount !== '' ? toVndInt(input.subtotalAmount) : null;
  const vatAmount = input.vatAmount != null && input.vatAmount !== '' ? toVndInt(input.vatAmount) : 0;
  const grossInvoiceAmount = input.grossInvoiceAmount != null && input.grossInvoiceAmount !== '' ? toVndInt(input.grossInvoiceAmount) : null;

  let branchKey = 'unknown';
  if (invoiceAnswer === 'xml' || invoiceAnswer === 'pdf') {
    branchKey = input.invoiceType === 'sales_invoice' ? 'sales_invoice' : 'with_vat_invoice';
  } else if (invoiceAnswer === 'later') {
    branchKey = goodsReceived ? 'received_waiting_invoice' : 'advance_not_received';
  } else if (invoiceAnswer === 'none') {
    if (sellerType === 'personal_asset') {
      branchKey = sellerUsedAsset === 'no' ? 'missing_required_invoice' : (sellerUsedAsset === 'yes' ? 'personal_asset' : 'unknown');
    } else if (sellerType === 'household_business') branchKey = 'household_business';
    else if (sellerType === 'direct_producer') branchKey = 'direct_producer';
    else if (sellerType === 'not_issued') branchKey = 'missing_required_invoice';
    else if (sellerType === 'import_foreign') branchKey = 'import_foreign';
    else if (sellerType === 'employee_proxy') branchKey = 'employee_proxy';
    else branchKey = 'unknown';
  }

  const branch = PURCHASE_BRANCHES[branchKey] || PURCHASE_BRANCHES.unknown;
  const list02Eligible = branchKey === 'personal_asset' && sellerUsedAsset === 'yes';
  const diagnostics = [];

  // INV-04: Detect gross amount mistakenly pasted into pre-tax subtotal (e.g. 5.400.000 + 432.000 = 5.832.000 vs 5.400.000)
  if (subtotalAmount !== null && grossInvoiceAmount !== null && vatAmount > 0 && subtotalAmount === grossInvoiceAmount) {
    const computedDiff = subtotalAmount + vatAmount - grossInvoiceAmount;
    const expectedSubtotal = Math.max(0, grossInvoiceAmount - vatAmount);
    diagnostics.push(formatRustDiagnostic({
      code: 'INV-04',
      severity: 'blocking',
      title: `Lệch ${computedDiff.toLocaleString('vi-VN')} đ do dùng tiền đã gồm thuế làm tiền trước thuế`,
      reason: `Tổng tạm tính ${((subtotalAmount + vatAmount)).toLocaleString('vi-VN')} đ vượt tổng hóa đơn ${grossInvoiceAmount.toLocaleString('vi-VN')} đ. Đã cộng thuế hai lần.`,
      affectedAmount: computedDiff,
      blockedActions: ['post_gl'],
      allowedActions: ['save_draft', 'fix_subtotal'],
      formula: `subtotal (${subtotalAmount}) + vat (${vatAmount}) != invoiceTotal (${grossInvoiceAmount})`,
      fixActions: [{ id: 'use_expected_subtotal', label: `Dùng ${expectedSubtotal.toLocaleString('vi-VN')} đ`, value: expectedSubtotal }],
    }));
  }

  // VAT-026: Same-seller same-day non-cash threshold check (includes VAT)
  const threshold = resolveNonCashThreshold(documentDate).amount;
  const sellerKey = taxCode ? `mst:${taxCode}` : (partnerName ? `name:${normSeller(partnerName)}` : '');
  const sameDayMatches = [];
  if (sellerKey && documentDate) {
    for (const d of existingDocs || []) {
      if (d.document_type && d.document_type !== 'purchase') continue;
      if (String(d.status || '') === 'Đã hủy') continue;
      const dDate = String(d.document_date || '').slice(0, 10);
      if (dDate !== documentDate) continue;
      const dMst = String(d.tax_code || '').trim().replace(/\s+/g, '');
      const dKey = dMst ? `mst:${dMst}` : `name:${normSeller(d.partner_name)}`;
      if (dKey !== sellerKey) continue;
      if (input.excludeDocId && String(d.id || d.key) === String(input.excludeDocId)) continue;
      sameDayMatches.push({ code: d.code, amount: toVndInt(d.amount), date: dDate, partnerName: d.partner_name });
    }
  }
  const currentTotal = docAmount > 0 ? docAmount : ((subtotalAmount || 0) + vatAmount);
  const sameDayTotal = sameDayMatches.reduce((s, r) => s + r.amount, 0) + currentTotal;
  const isCashPayment = paymentMethod === 'TM' || (paid && paymentMethod === 'CASH');
  if (currentTotal > 0 && sameDayTotal >= threshold && (isCashPayment || (invoiceAnswer === 'none' && !paid))) {
    const voucherList = [...sameDayMatches.map((x) => `${x.code} (${x.amount.toLocaleString('vi-VN')} đ)`), `Phiếu này (${currentTotal.toLocaleString('vi-VN')} đ)`];
    diagnostics.push(formatRustDiagnostic({
      code: 'VAT-026',
      severity: isCashPayment ? 'blocking' : 'review',
      title: `${sameDayMatches.length + 1} lần mua cùng người bán đã đạt ${sameDayTotal.toLocaleString('vi-VN')} đ trong ngày`,
      reason: isCashPayment
        ? 'Bạn đã chọn chi tiền mặt. Chưa đủ căn cứ khấu trừ GTGT cho phần đạt ngưỡng.'
        : `Tổng mua trong ngày ${documentDate} chạm ngưỡng ${threshold.toLocaleString('vi-VN')} đ. Cần chứng từ thanh toán không dùng tiền mặt.`,
      affectedAmount: sameDayTotal,
      affectedVouchers: voucherList,
      blockedActions: ['claim_input_vat'],
      allowedActions: ['save_draft', 'keep_cash_factual', 'attach_bank_proof'],
      legalBasis: '67/VBHN-BTC Điều 25, 26 và Nghị định 181/2025/NĐ-CP',
      formula: `sum(sameSeller=${partnerName || taxCode}, date=${documentDate}) = ${sameDayTotal} >= ${threshold}`,
      fixActions: [
        { id: 'keep_cash_factual', label: 'Giữ chi tiền mặt' },
        { id: 'attach_bank_proof', label: 'Gắn chứng từ chuyển khoản' },
      ],
    }));
  }

  // CIT-07: Eligibility for 02/TNDN cannot be guessed
  if (branchKey === 'household_business' || branchKey === 'direct_producer' || (sellerType === 'personal_asset' && sellerUsedAsset === 'unknown') || branchKey === 'unknown') {
    diagnostics.push(formatRustDiagnostic({
      code: 'CIT-07',
      severity: 'review',
      title: 'Chưa xác định người bán có thuộc diện lập bảng kê 02/TNDN hay không',
      reason: branchKey === 'household_business'
        ? 'Không dùng giá một lần mua để suy ra doanh thu năm của hộ kinh doanh. Cần kế toán đối chiếu hồ sơ.'
        : branchKey === 'direct_producer'
          ? 'Cần kiểm tra mặt hàng có thuộc danh mục sản xuất trực tiếp và tư cách người bán.'
          : 'Thiếu dữ kiện nguồn gốc người bán. Không tự lập bảng kê hoặc khấu trừ thuế.',
      affectedAmount: currentTotal,
      blockedActions: ['confirm_02_tndn'],
      allowedActions: ['save_draft', 'assign_accountant'],
      legalBasis: '74/VBHN-BTC Điều 9 và Thông tư 20/2026/TT-BTC Mẫu 02/TNDN',
      fixActions: [{ id: 'save_draft_for_review', label: 'Giữ nháp để kế toán kiểm tra' }],
    }));
  }

  const matching = matchPurchaseCandidates(input, existingDocs, options);
  const list02TndnDraft = list02Eligible ? buildList02TndnDraft(input, options.companyProfile || {}) : null;

  return {
    branchKey,
    branchLabel: branch.label,
    checklist: branch.checklist,
    vatPolicy: branch.vatPolicy,
    citPolicy: branch.citPolicy,
    list02TndnEligible: list02Eligible,
    list02TndnDraft,
    deductibleVatFromList02: 0,
    independentEvents: {
      invoiceStatus: invoiceAnswer,
      goodsReceived,
      paid,
    },
    autoActionsDisabled: {
      autoReceiveGoods: false,
      autoCreatePayment: false,
      autoPostGl: false,
    },
    matchedCandidates: matching.candidates,
    autoSelectedCandidate: matching.autoSelected,
    sameSellerDay: {
      documentDate,
      threshold,
      existingCount: sameDayMatches.length,
      existingVouchers: sameDayMatches,
      combinedTotal: sameDayTotal,
      exceedsThreshold: sameDayTotal >= threshold,
    },
    diagnostics,
  };
}

/**
 * Legal Ref [1] (74/VBHN-BTC Điều 9 khoản 1 điểm b, c, d & NĐ 441/2026):
 * Evaluate CIT non-cash payment exception strictly by recipient, residence at payment time,
 * and specific clause under point d clause 1 Article 9.
 * NEVER auto-exempt by company address, and NEVER extrapolate CIT exception to VAT input deduction.
 */
export function evaluateCitNonCashException({
  taxYear = 2026,
  amount = 0,
  recipientType = '',
  currentResidenceAtPayment = '',
  exceptionClause = '',
  companyAddress = '',
  evidenceVerified = false,
} = {}) {
  const amt = toVndInt(amount);
  const year = Number(taxYear) || 2026;
  const threshold = resolveNonCashThreshold(`${year}-01-01`).amount;
  const cleanRecipient = String(recipientType || '').trim();
  const cleanRes = String(currentResidenceAtPayment || '').trim();
  const cleanClause = String(exceptionClause || '').trim();
  const companyAddrUsedOnly = Boolean(companyAddress && !cleanRes);

  if (amt < threshold) {
    return {
      citExceptionApplicable: false,
      citPaymentRequirementMet: true,
      vatExemptedByCitRule: false,
      status: 'below_threshold',
      reason: `Khoản chi ${amt.toLocaleString('vi-VN')} đ dưới ngưỡng ${threshold.toLocaleString('vi-VN')} đ.`,
      legalBasis: '74/VBHN-BTC Điều 9 khoản 1 điểm b, c, d và NĐ 441/2026',
    };
  }
  if (year < 2026) {
    return {
      citExceptionApplicable: false,
      citPaymentRequirementMet: false,
      vatExemptedByCitRule: false,
      status: 'not_in_effective_year',
      reason: 'Ngoại lệ thanh toán theo NĐ 441/2026 chỉ xét từ kỳ tính thuế năm 2026 trở đi.',
      legalBasis: 'NĐ 441/2026',
    };
  }
  if (companyAddrUsedOnly || !cleanRecipient || !cleanRes || !cleanClause) {
    return {
      citExceptionApplicable: false,
      citPaymentRequirementMet: false,
      vatExemptedByCitRule: false,
      status: 'review_missing_facts',
      reason: 'Chưa đủ căn cứ xét ngoại lệ NĐ 441/2026: cần xác minh rõ đối tượng nhận tiền, nơi ở hiện tại tại thời điểm chi và trường hợp cụ thể tại điểm d khoản 1 Điều 9. Không tự miễn theo địa chỉ doanh nghiệp và không suy sang GTGT.',
      missingFields: [
        ...(!cleanRecipient ? ['recipientType'] : []),
        ...(!cleanRes ? ['currentResidenceAtPayment'] : []),
        ...(!cleanClause ? ['exceptionClause'] : []),
      ],
      legalBasis: '74/VBHN-BTC Điều 9 khoản 1 điểm d và NĐ 441/2026',
    };
  }
  return {
    citExceptionApplicable: Boolean(evidenceVerified),
    citPaymentRequirementMet: Boolean(evidenceVerified),
    vatExemptedByCitRule: false,
    status: evidenceVerified ? 'cit_exception_verified' : 'pending_accountant_verification',
    reason: evidenceVerified
      ? 'Đủ căn cứ ngoại lệ thanh toán chi phí TNDN theo điểm d khoản 1 Điều 9; vẫn xét riêng điều kiện khấu trừ GTGT đầu vào.'
      : 'Đã có khai báo nhưng cần kế toán xác minh hồ sơ chứng minh ngoại lệ trước khi ghi nhận chi phí được trừ.',
    legalBasis: '74/VBHN-BTC Điều 9 khoản 1 điểm d và NĐ 441/2026',
  };
}

/**
 * Legal Ref [6] (NĐ 141/2026/NĐ-CP Điều 2):
 * CIT exemption for annual revenue <= 1 billion VND.
 * Checks full legal revenue definition, prior contiguous year, short-year (<12m) annualization,
 * new enterprise status, and related-party exclusions. Never infers from 1 bank account/app.
 */
export function evaluateCitExemption1B({
  priorYearRevenue = null,
  currentYearRevenue = null,
  operatingMonths = 12,
  isNewCompany = false,
  hasRelatedParties = null,
  singleChannelOnly = false,
} = {}) {
  const limit = 1_000_000_000;
  if (singleChannelOnly) {
    return {
      eligible: false,
      status: 'review_incomplete_scope',
      annualizedRevenue: null,
      reason: 'Không được suy ra tổng doanh thu năm từ tiền về một tài khoản ngân hàng hoặc một ứng dụng duy nhất.',
      legalBasis: 'NĐ 141/2026/NĐ-CP Điều 2',
    };
  }
  if (hasRelatedParties === null || hasRelatedParties === undefined) {
    return {
      eligible: false,
      status: 'review_missing_related_parties',
      annualizedRevenue: null,
      reason: 'Cần xác nhận quan hệ liên kết trước khi xét miễn thuế TNDN mức doanh thu không quá 1 tỷ đồng.',
      legalBasis: 'NĐ 141/2026/NĐ-CP Điều 2',
    };
  }
  if (hasRelatedParties === true) {
    return {
      eligible: false,
      status: 'excluded_related_party',
      annualizedRevenue: null,
      reason: 'Có quan hệ liên kết cần rà soát tổng doanh thu theo quy định loại trừ của NĐ 141/2026/NĐ-CP Điều 2.',
      legalBasis: 'NĐ 141/2026/NĐ-CP Điều 2',
    };
  }
  const months = Math.max(1, Math.min(12, Math.round(Number(operatingMonths) || 12)));
  const baseRev = isNewCompany ? currentYearRevenue : (priorYearRevenue ?? currentYearRevenue);
  if (baseRev === null || baseRev === undefined || !Number.isFinite(Number(baseRev))) {
    return {
      eligible: false,
      status: 'review_missing_revenue',
      annualizedRevenue: null,
      reason: 'Thiếu tổng doanh thu kỳ trước liền kề (hoặc doanh thu quy đổi kỳ ngắn) theo định nghĩa đầy đủ.',
      legalBasis: 'NĐ 141/2026/NĐ-CP Điều 2',
    };
  }
  const annualizedRevenue = months < 12 ? Math.round((Number(baseRev) / months) * 12) : toVndInt(baseRev);
  const eligible = annualizedRevenue <= limit;
  return {
    eligible,
    status: eligible ? 'eligible_for_review' : 'over_1b_threshold',
    annualizedRevenue,
    operatingMonths: months,
    threshold: limit,
    reason: eligible
      ? `Doanh thu quy đổi 12 tháng (${annualizedRevenue.toLocaleString('vi-VN')} đ) không vượt 1 tỷ đồng. Đủ điều kiện sơ bộ xét miễn TNDN theo NĐ 141/2026.`
      : `Doanh thu quy đổi 12 tháng (${annualizedRevenue.toLocaleString('vi-VN')} đ) vượt ngưỡng 1 tỷ đồng.`,
    legalBasis: 'NĐ 141/2026/NĐ-CP Điều 2',
  };
}

/**
 * Legal Ref [7] (NĐ 398/2026/NĐ-CP):
 * 30% CIT reduction for 2026 & 2027 when annual revenue <= 10 billion VND and not excluded.
 * Applied strictly to tax payable AFTER incentives/exemptions (never 30% of revenue, never double-reduces exempt tax).
 */
export function evaluateCitReduction30Pct({
  taxYear = 2026,
  annualRevenue = null,
  citPayableAfterIncentives = 0,
  alreadyExemptAmount = 0,
  excludedBusiness = false,
} = {}) {
  const year = Number(taxYear);
  const limit = 10_000_000_000;
  const payable = Math.max(0, toVndInt(citPayableAfterIncentives));
  const exempt = Math.max(0, toVndInt(alreadyExemptAmount));
  if (year !== 2026 && year !== 2027) {
    return { eligible: false, reductionAmount: 0, finalCitPayable: payable, reason: 'Chính sách giảm 30% thuế TNDN theo NĐ 398/2026 chỉ áp dụng cho năm 2026 và 2027.', legalBasis: 'NĐ 398/2026/NĐ-CP' };
  }
  if (excludedBusiness) {
    return { eligible: false, reductionAmount: 0, finalCitPayable: payable, reason: 'Thuộc trường hợp loại trừ giảm thuế TNDN theo NĐ 398/2026/NĐ-CP.', legalBasis: 'NĐ 398/2026/NĐ-CP' };
  }
  if (annualRevenue === null || annualRevenue === undefined || !Number.isFinite(Number(annualRevenue))) {
    return { eligible: false, reductionAmount: 0, finalCitPayable: payable, status: 'review_missing_revenue', reason: 'Thiếu tổng doanh thu năm để kiểm tra ngưỡng 10 tỷ đồng.', legalBasis: 'NĐ 398/2026/NĐ-CP' };
  }
  const rev = toVndInt(annualRevenue);
  if (rev > limit) {
    return { eligible: false, reductionAmount: 0, finalCitPayable: payable, reason: `Doanh thu năm (${rev.toLocaleString('vi-VN')} đ) vượt mức 10 tỷ đồng.`, legalBasis: 'NĐ 398/2026/NĐ-CP' };
  }
  const netBase = Math.max(0, payable);
  const reductionAmount = Math.round(netBase * 0.3);
  return {
    eligible: true,
    reductionAmount,
    finalCitPayable: Math.max(0, netBase - reductionAmount),
    alreadyExemptPreserved: exempt,
    reason: `Giảm 30% trên số thuế TNDN còn phải nộp sau ưu đãi (${netBase.toLocaleString('vi-VN')} đ), không trừ 30% doanh thu và không giảm trùng trên phần đã miễn (${exempt.toLocaleString('vi-VN')} đ).`,
    legalBasis: 'NĐ 398/2026/NĐ-CP',
  };
}

/**
 * Legal Ref [4] (NĐ 254/2026/NĐ-CP Điều 9 & TT 91/2026/TT-BTC Điều 10):
 * Separate regular e-invoice vs cash-register (máy tính tiền) error handling branches.
 */
export function resolveEInvoiceErrorBranch({
  invoiceKind = 'standard',
  errorField = '',
  originalInvoiceNo = '',
  alreadyIssuedToBuyer = true,
} = {}) {
  const kind = String(invoiceKind || 'standard').trim();
  const field = String(errorField || '').trim().toLowerCase();
  const isCashRegister = kind === 'cash_register' || kind === 'pos_mtt';

  if (isCashRegister) {
    return {
      branch: 'pos_cash_register_tt91_art10',
      action: ['buyer_name_or_address_only'].includes(field) ? 'notify_04ss_only' : 'adjust_or_replace_pos_mtt',
      requires04ss: true,
      doubleCountGuarded: true,
      originalInvoiceNo,
      legalBasis: 'NĐ 254/2026/NĐ-CP và Thông tư 91/2026/TT-BTC Điều 10 (Hóa đơn khởi tạo từ máy tính tiền)',
      guidance: 'Hóa đơn từ máy tính tiền đi theo nhánh riêng theo Điều 10 TT 91/2026. Lưu chuỗi bản gốc và bản điều chỉnh/thay thế, không cộng trùng doanh thu.',
    };
  }
  if (!alreadyIssuedToBuyer) {
    return {
      branch: 'not_sent_to_buyer',
      action: 'cancel_and_reissue_with_04ss',
      requires04ss: true,
      doubleCountGuarded: true,
      originalInvoiceNo,
      legalBasis: 'NĐ 254/2026/NĐ-CP Điều 9',
      guidance: 'Lập thông báo 04/SS-HĐĐT hủy hóa đơn chưa gửi người mua và lập hóa đơn mới đúng nội dung.',
    };
  }
  if (field === 'buyer_name_or_address_only') {
    return {
      branch: 'non_tax_buyer_info_only',
      action: 'notify_04ss_without_reissue',
      requires04ss: true,
      doubleCountGuarded: true,
      originalInvoiceNo,
      legalBasis: 'NĐ 254/2026/NĐ-CP Điều 9',
      guidance: 'Sai tên/địa chỉ người mua nhưng đúng MST và số tiền: thông báo người mua và gửi 04/SS-HĐĐT, không phải lập lại hóa đơn.',
    };
  }
  return {
    branch: 'tax_or_amount_or_mst_error',
    action: 'adjust_or_replace_with_agreement',
    requires04ss: false,
    doubleCountGuarded: true,
    originalInvoiceNo,
    legalBasis: 'NĐ 254/2026/NĐ-CP Điều 9',
    guidance: 'Sai MST, số tiền, thuế suất hoặc hàng hóa: lập văn bản thỏa thuận (nếu tổ chức) và xuất hóa đơn điều chỉnh hoặc thay thế liên kết ngược bản gốc.',
  };
}

/**
 * Case 12 (NQ 204/2025/QH15): Re-evaluate VAT rates when copying a voucher from <= 2026-12-31 to >= 2027-01-01.
 * Eligible 8% reduced lines return to 10%, while KCT (-2), KKKNT (-1), 0%, 5% and original historical lines stay untouched.
 */
export function reevaluateCopiedLineVatRates({ sourceDate = '', targetDate = '', lines = [] } = {}) {
  const src = String(sourceDate || '').slice(0, 10);
  const tgt = String(targetDate || '').slice(0, 10);
  const crossedExpiry = Boolean(src && tgt && src <= '2026-12-31' && tgt >= '2027-01-01');
  const diagnostics = [];
  const nextLines = (lines || []).map((ln, idx) => {
    const rate = Number(ln?.vatRate);
    if (crossedExpiry && rate === 8) {
      diagnostics.push(formatRustDiagnostic({
        code: 'VAT-05',
        severity: 'warning',
        title: `Dòng ${idx + 1}: Chính sách giảm thuế GTGT 8% hết hiệu lực từ 01/01/2027`,
        reason: `Sao chép chứng từ từ ${src} sang ${tgt}: nhóm hàng thuộc diện giảm từ 10% xuống 8% được trả về thuế suất 10%. Không sửa hóa đơn gốc kỳ cũ.`,
        legalBasis: 'Nghị quyết 204/2025/QH15 (kết thúc 31/12/2026)',
        blockedActions: ['issue_einvoice_with_expired_8pct'],
        allowedActions: ['apply_10pct_rate', 'save_draft'],
      }));
      return { ...ln, vatRate: 10, priorVatRate: 8, vatRateReevaluated: true };
    }
    return { ...ln, vatRateReevaluated: false };
  });
  return { crossedExpiry, lines: nextLines, diagnostics };
}

/**
 * Case 19 (Blueprint p.11, p.32, p.39): Post-payroll attendance/shift edit.
 * Produces a variance diff queue requiring re-approval instead of silently doubling disbursement.
 */
export function evaluatePayrollPostApprovalVariance({ approvedRows = [], updatedRows = [] } = {}) {
  const byEmp = new Map((approvedRows || []).map((r) => [String(r.employeeId || r.id || ''), r]));
  const variances = [];
  for (const upd of updatedRows || []) {
    const empId = String(upd.employeeId || upd.id || '');
    const prev = byEmp.get(empId);
    if (!prev) continue;
    const prevNet = toVndInt(prev.netPay ?? prev.amount ?? 0);
    const nextNet = toVndInt(upd.netPay ?? upd.amount ?? 0);
    const alreadyPaid = toVndInt(prev.paidAmount ?? (prev.paid ? prevNet : 0));
    const delta = nextNet - prevNet;
    if (delta !== 0 || Number(prev.workDays || 0) !== Number(upd.workDays || 0)) {
      variances.push({
        employeeId: empId,
        employeeName: String(upd.employeeName || prev.employeeName || ''),
        previousWorkDays: Number(prev.workDays || 0),
        updatedWorkDays: Number(upd.workDays || 0),
        previousNet: prevNet,
        updatedNet: nextNet,
        alreadyPaid,
        adjustmentDelta: nextNet - alreadyPaid,
        requiresReapproval: true,
        duplicatePaymentBlocked: true,
      });
    }
  }
  return {
    hasVariance: variances.length > 0,
    requiresReapproval: variances.length > 0,
    duplicatePaymentBlocked: true,
    variances,
  };
}

/**
 * Case 21 (OUT-11): Network failure after signing e-invoice before receiving provider response.
 * Enforces lookup by original requestId before any retry — NEVER re-issues with a fresh requestId.
 */
export function resolveEInvoicePendingDispatch({ existingRequestId = '', providerLookupResult = null } = {}) {
  const reqId = String(existingRequestId || '').trim();
  if (!reqId) {
    return {
      status: 'missing_request_id',
      allowNewDispatch: false,
      diagnostic: formatRustDiagnostic({
        code: 'OUT-11',
        severity: 'blocking',
        title: 'Thiếu mã yêu cầu phát hành gốc',
        reason: 'Không thể gửi lại khi chưa xác định mã yêu cầu trước đó.',
        blockedActions: ['reissue_with_new_request_id'],
        allowedActions: ['lookup_provider'],
      }),
    };
  }
  if (!providerLookupResult || providerLookupResult.status === 'unknown') {
    return {
      status: 'unknown_pending_lookup',
      requestId: reqId,
      allowNewDispatch: false,
      mustLookupExistingRequestId: true,
      diagnostic: formatRustDiagnostic({
        code: 'OUT-11',
        severity: 'blocking',
        title: 'Mất kết nối sau khi ký — chưa rõ nhà cung cấp đã tiếp nhận hóa đơn chưa',
        reason: `Phải tra cứu kết quả theo mã yêu cầu cũ (${reqId}) trước khi thử lại. Hệ thống chặn gửi lại bằng mã mới để tránh phát hành trùng.`,
        blockedActions: ['reissue_with_new_request_id'],
        allowedActions: ['lookup_existing_request_id'],
      }),
    };
  }
  if (providerLookupResult.status === 'accepted' || providerLookupResult.status === 'issued') {
    return {
      status: 'already_issued_recovered',
      requestId: reqId,
      allowNewDispatch: false,
      invoiceNumber: providerLookupResult.invoiceNumber || '',
      cqtCode: providerLookupResult.cqtCode || '',
      diagnostic: null,
    };
  }
  return {
    status: 'confirmed_not_received_can_retry_same_id',
    requestId: reqId,
    allowNewDispatch: true,
    mustReuseRequestId: reqId,
    diagnostic: null,
  };
}
