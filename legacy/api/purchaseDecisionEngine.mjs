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

export function evaluatePurchaseDecision(input = {}, existingDocs = []) {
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

  return {
    branchKey,
    branchLabel: branch.label,
    checklist: branch.checklist,
    vatPolicy: branch.vatPolicy,
    citPolicy: branch.citPolicy,
    list02TndnEligible: list02Eligible,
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
