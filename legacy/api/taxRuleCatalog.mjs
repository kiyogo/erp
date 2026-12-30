// Official versioned Vietnamese tax and accounting legal rule catalog (2025-2026) and 7-state input VAT classifier.
import { randomUUID } from 'node:crypto';
import { isPublicNonWorkingDay } from './holidayRules.mjs';

export const INPUT_VAT_STATUSES = Object.freeze({
  ELIGIBLE: 'eligible',
  PENDING_VERIFICATION: 'pending_verification',
  MISSING_DOCUMENT: 'missing_document',
  INELIGIBLE_YET: 'ineligible_yet',
  NON_DEDUCTIBLE: 'non_deductible',
  DECLARED: 'declared',
  SUPPLEMENTARY_REQUIRED: 'supplementary_required',
});

export const INPUT_VAT_STATUS_LABELS = Object.freeze({
  eligible: 'Đủ điều kiện khấu trừ',
  pending_verification: 'Chờ xác minh',
  missing_document: 'Thiếu chứng từ',
  ineligible_yet: 'Chưa đủ điều kiện',
  non_deductible: 'Không được khấu trừ',
  declared: 'Đã kê khai',
  supplementary_required: 'Cần khai bổ sung',
});

export const OFFICIAL_TAX_RULE_VERSIONS = Object.freeze([
  {
    ruleCode: 'VAT-REDUCED-2025-2026',
    domain: 'vat',
    title: 'Giảm 2% thuế GTGT (từ 10% xuống 8%) trừ nhóm loại trừ',
    legalDocument: 'Nghị quyết 204/2025/QH15 và Nghị định 174/2025/NĐ-CP',
    article: 'Điều 1, Phụ lục I và II',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-07-01',
    effectiveTo: '2026-12-31',
    conditions: { excludes: ['viễn thông', 'tài chính', 'ngân hàng', 'bảo hiểm', 'bất động sản', 'hàng chịu TTĐB'] },
    parameters: { standardRate: 10, reducedRate: 8, postExpiryRate: 10 },
    version: 1,
    note: 'Hết hiệu lực 31/12/2026; từ 01/01/2027 quay về 10% nếu Quốc hội chưa gia hạn. Cloud Server gắn hạ tầng viễn thông theo Luật 24/2023/QH15 cần rà soát kỹ 8% hay 10%.',
  },
  {
    ruleCode: 'VAT-NONCASH-5M',
    domain: 'vat',
    title: 'Ngưỡng thanh toán không dùng tiền mặt để khấu trừ GTGT (5 triệu đồng)',
    legalDocument: 'Luật Thuế GTGT 48/2024/QH15 và Nghị định 181/2025/NĐ-CP',
    article: 'Điều 14 khoản 2 và quy định thanh toán theo ngày cùng người bán',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-07-01',
    effectiveTo: '',
    conditions: { scope: 'per_seller_per_day' },
    parameters: { thresholdVnd: 5_000_000, priorThresholdVnd: 20_000_000 },
    version: 1,
    note: 'Áp dụng từ 01/07/2025. Hóa đơn mua từ cùng một người bán trong cùng một ngày từ 5.000.000 đ trở lên cần chứng từ thanh toán không dùng tiền mặt.',
  },
  {
    ruleCode: 'VAT-DOMAIN-VN-KCT',
    domain: 'vat',
    title: 'Lệ phí đăng ký và phí duy trì tên miền quốc gia .vn không chịu thuế GTGT (KCT)',
    legalDocument: 'Luật Thuế GTGT 48/2024/QH15, Nghị định 181/2025/NĐ-CP và Luật Phí, Lệ phí',
    article: 'Đối tượng không chịu thuế (khoản thu phí, lệ phí ngân sách nhà nước)',
    sourceUrl: 'https://vnnic.vn/',
    effectiveFrom: '2025-07-01',
    effectiveTo: '',
    conditions: { itemKind: 'vn_domain_state_fee' },
    parameters: { vatCode: -2, vatRatePercent: 0 },
    version: 1,
    note: 'Chỉ áp dụng cho lệ phí đăng ký và phí duy trì tên miền .vn thu hộ NSNN. Phí quản lý kỹ thuật hoặc tên miền quốc tế .com/.net chịu thuế GTGT thông thường.',
  },
  {
    ruleCode: 'CIT-TIERS-67-2025',
    domain: 'cit',
    title: 'Thuế suất TNDN phân tầng theo doanh thu năm trước liền kề',
    legalDocument: 'Luật Thuế TNDN 67/2025/QH15 và Nghị định 320/2025/NĐ-CP',
    article: 'Điều 10',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-10-01',
    effectiveTo: '',
    conditions: { basis: 'previous_year_revenue' },
    parameters: { tier1MaxVnd: 3_000_000_000, tier1Rate: 0.15, tier2MaxVnd: 50_000_000_000, tier2Rate: 0.17, standardRate: 0.20 },
    version: 1,
    note: 'DN mới thành lập căn cứ doanh thu dự kiến để tạm nộp quý, quyết toán theo thực tế. Chưa xác minh ngày thành lập/doanh thu kỳ trước thì không được tự áp mức ưu đãi.',
  },
  {
    ruleCode: 'CIT-SME-EXEMPT-3Y',
    domain: 'cit',
    title: 'Miễn thuế TNDN 3 năm đầu cho DNNVV đăng ký lần đầu',
    legalDocument: 'Nghị quyết 198/2025/QH15 và Nghị định 20/2026/NĐ-CP',
    article: 'Điều kiện miễn thuế DNNVV đăng ký lần đầu',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-05-17',
    effectiveTo: '',
    conditions: { firstTimeSme: true, excludesRestructuredEntities: true },
    parameters: { exemptYears: 3, reductionPercent: 100 },
    version: 1,
    note: 'Cần xác minh giấy phép ĐKDN lần đầu và điều kiện người đại diện/thành viên sáng lập không thuộc diện loại trừ.',
  },
  {
    ruleCode: 'CIT-LIST-02-TNDN',
    domain: 'cit',
    title: 'Bảng kê thu mua hàng hóa, dịch vụ không có hóa đơn (Mẫu 02/TNDN)',
    legalDocument: 'Luật Thuế TNDN 67/2025/QH15 và Nghị định 320/2025/NĐ-CP',
    article: 'Điều 9 (chi phí được trừ và hồ sơ bảng kê thay thế hóa đơn)',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-10-01',
    effectiveTo: '',
    conditions: { appliesTo: 'eligible_individual_non_business_sellers_only' },
    parameters: { formCode: '02/TNDN', nonCashThresholdVnd: 5_000_000 },
    version: 1,
    note: 'Thay thế Mẫu 01/TNDN cũ. Phải đủ CCCD người bán, chứng từ thanh toán và thuộc diện được phép lập bảng kê; mua qua sàn không có thông tin người bán thì chưa đủ căn cứ.',
  },
  {
    ruleCode: 'ACCOUNTING-TT99-2025',
    domain: 'accounting',
    title: 'Chế độ kế toán doanh nghiệp (thay thế TT200, giữ nguyên lựa chọn TT133 cho DNNVV)',
    legalDocument: 'Thông tư 99/2025/TT-BTC và Thông tư 133/2016/TT-BTC',
    article: 'Điều khoản thi hành và hệ thống tài khoản',
    sourceUrl: 'https://mof.gov.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '',
    conditions: { appliesToFiscalYearFrom: '2026-01-01' },
    parameters: { defaultRegime: 'TT99', optionalSmeRegime: 'TT133' },
    version: 1,
    note: 'DNNVV được tiếp tục áp dụng TT133 hoặc tự nguyện chuyển sang TT99 nhất quán cả năm tài chính.',
  },
  {
    ruleCode: 'TAX-ADMIN-DEADLINE-2026',
    domain: 'admin',
    title: 'Thời hạn khai và nộp thuế có dời ngày nghỉ, ngày lễ',
    legalDocument: 'Luật Quản lý thuế 108/2025/QH15 và Nghị định 252/2026/NĐ-CP',
    article: 'Điều 3 khoản 7, Điều 10, Điều 24',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-07-01',
    effectiveTo: '',
    conditions: { shiftWeekendAndHoliday: true },
    parameters: { monthlyDay: 20, quarterlyRule: 'last_day_next_month', q4_2026_deadline: '2027-02-01' },
    version: 1,
    note: 'Ngày 31/01/2027 là Chủ nhật nên hạn nộp tờ khai Quý 4/2026 chuyển sang Thứ Hai 01/02/2027.',
  },
  {
    ruleCode: 'FCT-FOREIGN-01-NTNN',
    domain: 'fct',
    title: 'Thuế nhà thầu nước ngoài (01/NTNN) và ngoại lệ NCCNN tự khai trên cổng thuế điện tử',
    legalDocument: 'Thông tư 103/2014/TT-BTC, Thông tư 69/2025/TT-BTC và Thông tư 20/2026/TT-BTC',
    article: 'Điều 12, 13 (TT103), Điều 9 (TT69), Điều 7 (TT20)',
    sourceUrl: 'https://etaxnccnn.gdt.gov.vn/',
    effectiveFrom: '2025-07-01',
    effectiveTo: '',
    conditions: { verifyVendorTaxRegistrationInVn: true },
    parameters: { servicesVat: 0.05, servicesCit: 0.05, royaltyVat: 0, royaltyCit: 0.10 },
    version: 1,
    note: 'Không mặc định mọi khoản chi nước ngoài đều phải nộp 01/NTNN, cũng không mặc định NCC lớn đã nộp đủ cả GTGT và TNDN; phải xác minh Invoice/Receipt và tình trạng đăng ký thuế tại Việt Nam.',
  },
  {
    ruleCode: 'EINVOICE-ND123-ND70',
    domain: 'einvoice',
    title: 'Hóa đơn điện tử, thời điểm lập, thay thế và điều chỉnh',
    legalDocument: 'Nghị định 123/2020/NĐ-CP và Nghị định 70/2025/NĐ-CP',
    article: 'Điều 9, Điều 19',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-06-01',
    effectiveTo: '',
    conditions: { preserveOriginalOnReplace: true },
    parameters: { requiresCqtCode: true, keepsErrorNotice04SS: true },
    version: 1,
    note: 'Phân biệt rõ thời điểm thu tiền, thời điểm lập hóa đơn, thời điểm thuế GTGT và thời điểm ghi nhận doanh thu kế toán.',
  },
  {
    ruleCode: 'PIT-109-2025',
    domain: 'pit',
    title: 'Thuế TNCN biểu lũy tiến 5 bậc và giảm trừ gia cảnh mới từ 2026',
    legalDocument: 'Luật Thuế TNCN 109/2025/QH15 và Nghị quyết 110/2025/UBTVQH15',
    article: 'Biểu thuế và mức giảm trừ gia cảnh',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '',
    conditions: { residentIndividual: true },
    parameters: { personalDeduction: 15_500_000, dependentDeduction: 6_200_000, topRate: 0.35 },
    version: 1,
    note: 'Áp dụng từ kỳ tính thuế năm 2026; không áp ngược cho năm 2025 trở về trước.',
  },
  {
    ruleCode: 'ASSET-TT45-2013',
    domain: 'asset',
    title: 'Phân biệt TSCĐ (từ 30 triệu đồng) và CCDC/chi phí trả trước',
    legalDocument: 'Thông tư 45/2013/TT-BTC (sửa đổi TT147/2016, TT28/2017)',
    article: 'Điều 3, Điều 4, Phụ lục I',
    sourceUrl: 'https://mof.gov.vn/',
    effectiveFrom: '2013-06-10',
    effectiveTo: '',
    conditions: { minFixedAssetCostVnd: 30_000_000 },
    parameters: { minFixedAssetCostVnd: 30_000_000, maxItYears: 8 },
    version: 1,
    note: 'Thiết bị/linh kiện dưới 30 triệu đồng hạch toán CCDC (TK 153 / 242); khi lắp ráp nhiều linh kiện thành máy chủ cần gắn BOM để không cộng trùng giá trị.',
  },
  {
    ruleCode: 'CIT-ND441-74VBHN',
    domain: 'cit',
    title: 'Chi phí được trừ và ngoại lệ thanh toán theo địa bàn từ kỳ 2026',
    legalDocument: '74/VBHN-BTC và Nghị định 441/2026/NĐ-CP',
    article: 'Điều 9, khoản 1, điểm b, c, d',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '',
    conditions: { verifyRecipientResidencyAtPaymentTime: true },
    parameters: { formCode: '02/TNDN', autoExemptByCompanyAddress: false },
    version: 1,
    note: 'Áp dụng từ kỳ 2026. Ngoại lệ thanh toán cần kiểm tra đối tượng, nơi cư trú thực tế tại thời điểm chi; không tự miễn theo địa chỉ doanh nghiệp và không suy sang GTGT.',
  },
  {
    ruleCode: 'CIT-EXEMPT-1B-ND141',
    domain: 'cit',
    title: 'Điều kiện miễn thuế TNDN cho doanh nghiệp doanh thu năm không quá 1 tỷ đồng',
    legalDocument: 'Nghị định 141/2026/NĐ-CP',
    article: 'Điều 2',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '',
    conditions: { verifyTotalAnnualRevenue: true, annualizeIfShortPeriod: true, checkRelatedParties: true },
    parameters: { maxAnnualRevenueVnd: 1_000_000_000 },
    version: 1,
    note: 'Kiểm tra tổng doanh thu kỳ trước liền kề, quy đổi nếu hoạt động dưới 12 tháng, điều kiện thành lập mới và quan hệ liên kết. Không suy từ tiền về một tài khoản.',
  },
  {
    ruleCode: 'CIT-REDUCTION-30PCT-ND398',
    domain: 'cit',
    title: 'Giảm 30% số thuế TNDN phải nộp sau ưu đãi (2026-2027) cho doanh thu không quá 10 tỷ đồng',
    legalDocument: 'Nghị định 398/2026/NĐ-CP',
    article: 'Điều kiện doanh thu và loại trừ',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2027-12-31',
    conditions: { maxAnnualRevenueVnd: 10_000_000_000, applyAfterExemptions: true },
    parameters: { reductionPercent: 30, applyYears: [2026, 2027] },
    version: 1,
    note: 'Giảm 30% trên số thuế TNDN phải nộp sau ưu đãi; không trừ 30% doanh thu và không giảm thêm trên số thuế đã được miễn.',
  },
  {
    ruleCode: 'VAT-INPUT-67VBHN',
    domain: 'vat',
    title: 'Chứng từ khấu trừ GTGT đầu vào, trả chậm, bù trừ, ủy quyền và cộng gộp trong ngày',
    legalDocument: '67/VBHN-BTC',
    article: 'Điều 25 và Điều 26',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2025-07-01',
    effectiveTo: '',
    conditions: { aggregateSameSellerSameDay: true, trackDeferredPaymentDueDate: true },
    parameters: { nonCashThresholdVnd: 5_000_000 },
    version: 1,
    note: 'Mua trả chậm có hợp đồng bằng văn bản chưa đến hạn được theo dõi riêng; đến hạn thiếu chứng từ phải điều chỉnh giảm riêng phần thiếu ở kỳ đến hạn.',
  },
  {
    ruleCode: 'EINVOICE-ND254-TT91',
    domain: 'einvoice',
    title: 'Thời điểm lập hóa đơn điện tử và xử lý sai sót hóa đơn máy tính tiền',
    legalDocument: 'Nghị định 254/2026/NĐ-CP và Thông tư 91/2026/TT-BTC',
    article: 'Điều 9 (NĐ 254/2026), Điều 10 (TT 91/2026)',
    sourceUrl: 'https://vanban.chinhphu.vn/',
    effectiveFrom: '2026-07-01',
    effectiveTo: '',
    conditions: { separateCashRegisterBranch: true, preserveOriginalChain: true },
    parameters: { checkTransitionalRulesForPriorPeriods: true },
    version: 1,
    note: 'Xử lý sai sót hóa đơn từ máy tính tiền có nhánh riêng theo Điều 10 TT 91/2026; luôn kiểm tra điều khoản chuyển tiếp với hóa đơn kỳ cũ.',
  },
  {
    ruleCode: 'TAX-FORMS-TT89-QD2551',
    domain: 'admin',
    title: 'Biểu mẫu quản lý và khai thuế kèm quyết định đính chính',
    legalDocument: 'Nghị định 252/2026/NĐ-CP, Thông tư 89/2026/TT-BTC và Quyết định 2551/QĐ-BTC',
    article: 'Biểu mẫu kê khai và nội dung đính chính',
    sourceUrl: 'https://mof.gov.vn/',
    effectiveFrom: '2026-07-01',
    effectiveTo: '',
    conditions: { verifyTemplateVersionBeforeOfficialFiling: true },
    parameters: { requiresHtkkImportTest: true },
    version: 1,
    note: 'Rà các nội dung đính chính tại QĐ 2551/QĐ-BTC trước khi đưa mẫu biểu vào kê khai chính thức trên HTKK.',
  },
  {
    ruleCode: 'CIT-LIST-02-TT20',
    domain: 'cit',
    title: 'Mẫu bảng kê 02/TNDN và hồ sơ thay thế hóa đơn theo Thông tư 20/2026',
    legalDocument: 'Thông tư 20/2026/TT-BTC',
    article: 'Mẫu 02/TNDN',
    sourceUrl: 'https://mof.gov.vn/',
    effectiveFrom: '2026-01-01',
    effectiveTo: '',
    conditions: { eligibleSellerCategoriesOnly: ['individual_own_asset', 'direct_producer_collector', 'exempt_household_below_threshold'] },
    parameters: { formCode: '02/TNDN', maskIdentityOutsideScope: true },
    version: 1,
    note: 'Chỉ hiển thị bảng kê 02/TNDN khi đúng đối tượng; không dùng cho cửa hàng có nghĩa vụ xuất hóa đơn.',
  },
]);

export function classifyInputVatStatus(inv = {}, { companyTaxCode = '', declaredPeriods = new Set(), isLockedPeriod = false } = {}) {
  const status = String(inv.status || '').toLowerCase();
  const vatAmount = Math.round(Number(inv.vat_amount ?? inv.vatAmount ?? 0));
  const totalAmount = Math.round(Number(inv.total_amount ?? inv.totalAmount ?? 0));
  const nonCashReq = Boolean(inv.non_cash_required ?? inv.nonCashRequired ?? totalAmount >= 5_000_000);
  const nonCashOk = Boolean(inv.non_cash_compliant ?? inv.nonCashCompliant);
  const hasBank = Boolean(inv.bank_tx_id || inv.bankTxId || inv.cash_transaction_id || inv.cashTransactionId);
  const deductible = Boolean(inv.deductible_vat ?? inv.deductibleVat);
  const hasCqt = Boolean(String(inv.cqt_code || inv.cqtCode || '').trim());
  const hasSig = Boolean(inv.has_digital_signature ?? inv.hasDigitalSignature);
  const sellerMst = String(inv.seller_tax_code || inv.sellerTaxCode || '').trim();
  const buyerMst = String(inv.buyer_tax_code || inv.buyerTaxCode || '').trim();
  const invDate = String(inv.invoice_date || inv.invoiceDate || '').slice(0, 10);
  const periodYm = invDate.slice(0, 7);
  const declared = String(inv.declared_period || inv.declaredPeriod || '').trim();
  const vatRate = Number(inv.vat_rate ?? inv.vatRate ?? 0);

  if (status === 'cancelled' || status === 'replaced') {
    return {
      code: INPUT_VAT_STATUSES.NON_DEDUCTIBLE,
      label: INPUT_VAT_STATUS_LABELS.non_deductible,
      reason: 'Hóa đơn đã bị hủy hoặc thay thế.',
    };
  }
  if (inv.requires_supplementary || inv.requiresSupplementary) {
    return {
      code: INPUT_VAT_STATUSES.SUPPLEMENTARY_REQUIRED,
      label: INPUT_VAT_STATUS_LABELS.supplementary_required,
      reason: 'Có điều chỉnh hóa đơn sau khi kỳ kê khai đã chốt; cần lập tờ khai bổ sung.',
    };
  }
  if (declared || (periodYm && declaredPeriods.has(periodYm))) {
    return {
      code: INPUT_VAT_STATUSES.DECLARED,
      label: INPUT_VAT_STATUS_LABELS.declared,
      reason: `Đã đưa vào tờ khai kỳ ${declared || periodYm}.`,
    };
  }
  if (vatRate < 0 || vatAmount === 0) {
    return {
      code: INPUT_VAT_STATUSES.NON_DEDUCTIBLE,
      label: INPUT_VAT_STATUS_LABELS.non_deductible,
      reason: vatRate === -2 ? 'Hóa đơn thuộc diện Không chịu thuế GTGT (KCT, VAT 0 đ).' : 'Hóa đơn không phát sinh thuế GTGT đầu vào.',
    };
  }
  if (!deductible) {
    return {
      code: INPUT_VAT_STATUSES.NON_DEDUCTIBLE,
      label: INPUT_VAT_STATUS_LABELS.non_deductible,
      reason: String(inv.compliance_note || inv.complianceNote || 'Không đủ điều kiện khấu trừ VAT.'),
    };
  }
  if (!sellerMst || !buyerMst || (!hasSig && !hasCqt)) {
    return {
      code: INPUT_VAT_STATUSES.MISSING_DOCUMENT,
      label: INPUT_VAT_STATUS_LABELS.missing_document,
      reason: 'Thiếu MST người bán/người mua hoặc thiếu chữ ký số/mã CQT trên hóa đơn.',
    };
  }
  if (companyTaxCode && buyerMst.replace(/[^0-9-]/g, '') !== companyTaxCode.replace(/[^0-9-]/g, '')) {
    return {
      code: INPUT_VAT_STATUSES.NON_DEDUCTIBLE,
      label: INPUT_VAT_STATUS_LABELS.non_deductible,
      reason: `MST người mua trên hóa đơn (${buyerMst}) không khớp MST doanh nghiệp (${companyTaxCode}).`,
    };
  }
  if (nonCashReq && !nonCashOk && !hasBank) {
    return {
      code: INPUT_VAT_STATUSES.INELIGIBLE_YET,
      label: INPUT_VAT_STATUS_LABELS.ineligible_yet,
      reason: 'Hóa đơn từ 5.000.000 đ trở lên nhưng chưa gắn chứng từ thanh toán không dùng tiền mặt.',
    };
  }
  if (String(inv.source || '') === 'pdf_upload' && !hasCqt) {
    return {
      code: isLockedPeriod ? INPUT_VAT_STATUSES.SUPPLEMENTARY_REQUIRED : INPUT_VAT_STATUSES.PENDING_VERIFICATION,
      label: isLockedPeriod ? INPUT_VAT_STATUS_LABELS.supplementary_required : INPUT_VAT_STATUS_LABELS.pending_verification,
      reason: 'Đã tải PDF hóa đơn; nên lưu thêm XML gốc hoặc đối chiếu mã tra cứu cổng thuế để hoàn thiện hồ sơ.',
    };
  }
  return {
    code: isLockedPeriod ? INPUT_VAT_STATUSES.SUPPLEMENTARY_REQUIRED : INPUT_VAT_STATUSES.ELIGIBLE,
    label: isLockedPeriod ? INPUT_VAT_STATUS_LABELS.supplementary_required : INPUT_VAT_STATUS_LABELS.eligible,
    reason: 'Đầy đủ MST, chữ ký số/mã CQT và điều kiện thanh toán.',
  };
}

export function resolveHolidayAdjustedDeadline(baseIsoDate) {
  const raw = String(baseIsoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  let d = raw;
  for (let i = 0; i < 15 && isPublicNonWorkingDay(d); i += 1) {
    const dt = new Date(`${d}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + 1);
    d = dt.toISOString().slice(0, 10);
  }
  return d;
}

export async function seedTaxRuleVersions(dbConn) {
  const ts = new Date().toISOString();
  let inserted = 0;
  for (const rule of OFFICIAL_TAX_RULE_VERSIONS) {
    const existing = await dbConn.prepare(
      'SELECT id FROM finance_tax_rule_versions WHERE rule_code = ? AND version = ? LIMIT 1',
    ).get(rule.ruleCode, rule.version).catch(() => null);
    if (existing) continue;
    await dbConn.prepare(`
      INSERT INTO finance_tax_rule_versions (
        id, rule_code, domain, title, legal_document, article, source_url,
        effective_from, effective_to, conditions_json, parameters_json, version,
        active, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      randomUUID(), rule.ruleCode, rule.domain, rule.title, rule.legalDocument, rule.article,
      rule.sourceUrl, rule.effectiveFrom, rule.effectiveTo, JSON.stringify(rule.conditions),
      JSON.stringify(rule.parameters), rule.version, rule.note, ts, ts,
    ).catch(() => {});
    inserted += 1;
  }
  return { inserted };
}

export function matchApplicableTaxRules(domain, isoDate, rules = OFFICIAL_TAX_RULE_VERSIONS) {
  const d = String(isoDate || '').slice(0, 10);
  return (rules || []).filter((r) => {
    if (domain && r.domain !== domain) return false;
    const from = String(r.effectiveFrom || r.effective_from || '').slice(0, 10);
    const to = String(r.effectiveTo || r.effective_to || '').slice(0, 10);
    if (from && d && d < from) return false;
    if (to && d && d > to) return false;
    return true;
  });
}
