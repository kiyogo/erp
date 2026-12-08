// Bo quy tac thue dong cho he sinh thai KIYOVN: tat ca tham so luat thue 2025-2026 deu co the chinh sua qua UI va luu phien ban.

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function todayVietnamIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const BUSINESS_NATURES = [
  { code: 'service_prepayment', label: 'Thu tiền trả trước dịch vụ', taxable: true, createsSalesInvoice: true, defaultTiming: 'on_payment', revenueAccount: '3387' },
  { code: 'service_sale', label: 'Bán dịch vụ trực tiếp', taxable: true, createsSalesInvoice: true, defaultTiming: 'on_payment', revenueAccount: '5113' },
  { code: 'service_consumption', label: 'Tiêu dùng dịch vụ từ số dư', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '5113' },
  { code: 'admin_real_payment', label: 'Admin xác nhận thu tiền thật', taxable: true, createsSalesInvoice: true, defaultTiming: 'on_payment', revenueAccount: '3387' },
  { code: 'promotion_bonus', label: 'Khuyến mãi, thưởng số dư', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '6418' },
  { code: 'compensation', label: 'Đền bù, hoàn bù dịch vụ', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '811' },
  { code: 'internal_test', label: 'Thử nghiệm nội bộ', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '' },
  { code: 'escrow_collection', label: 'Tiền thu hộ sàn TMĐT', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '3388' },
  { code: 'marketplace_settlement', label: 'Quyết toán đơn sàn TMĐT', taxable: true, createsSalesInvoice: true, defaultTiming: 'on_settlement', revenueAccount: '5113' },
  { code: 'refund', label: 'Hoàn tiền, điều chỉnh giảm', taxable: true, createsSalesInvoice: false, defaultTiming: 'adjustment_required', revenueAccount: '5213' },
  { code: 'intermediary_settlement', label: 'Trung gian chuyển tiền về NH', taxable: false, createsSalesInvoice: false, defaultTiming: 'not_applicable', revenueAccount: '1388' },
];

export const BUSINESS_NATURE_MAP = new Map(BUSINESS_NATURES.map((item) => [item.code, item]));

export const INVOICE_TIMING_OPTIONS = [
  'on_payment',
  'on_completion',
  'on_settlement',
  'on_delivery',
  'adjustment_required',
  'not_applicable',
];

export function defaultTaxPolicy() {
  return {
    version: 1,
    updatedAt: '',
    updatedBy: '',
    note: 'Mặc định theo luật thuế Việt Nam 2025-2026',
    companyTaxProfile: {
      companyName: 'CÔNG TY CỔ PHẦN KIYOVN',
      taxCode: '',
      registrationDate: '',
      firstTimeSme: true,
      previousYearRevenue: null,
      vatMethod: 'deduction',
      filingCycle: 'quarterly',
      accountingRegime: 'TT99',
      region: 'I',
      businessLicenseFeeExemptFrom: '2026-01-01',
    },
    vat: {
      baseRates: [0, 5, 10],
      specialCodes: [
        { code: -2, label: 'Không chịu thuế GTGT' },
        { code: -1, label: 'Không kê khai tính nộp' },
      ],
      reducedPeriods: [
        {
          id: 'nq-204-2025',
          from: '2025-07-01',
          to: '2026-12-31',
          reducedRate: 8,
          standardRate: 10,
          basis: 'NQ 204/2025/QH15, NĐ 174/2025/NĐ-CP',
          excludedNote: 'Không áp dụng viễn thông, tài chính, ngân hàng, bảo hiểm, bất động sản, hàng chịu TTĐB.',
        },
        {
          id: 'nq-174-2024',
          from: '2025-01-01',
          to: '2025-06-30',
          reducedRate: 8,
          standardRate: 10,
          basis: 'NQ 174/2024/QH15, NĐ 180/2024/NĐ-CP',
          excludedNote: 'Giảm thuế GTGT 6 tháng đầu năm 2025.',
        },
      ],
      nonCashThresholds: [
        { from: '0000-01-01', amount: 20_000_000, basis: 'Luật GTGT 13/2008/QH12' },
        { from: '2025-07-01', amount: 5_000_000, basis: 'Luật GTGT 48/2024/QH15, NĐ 181/2025/NĐ-CP' },
      ],
    },
    cit: {
      tiers: [
        { maxRevenue: 3_000_000_000, rate: 0.15, label: 'Doanh thu đến 3 tỷ' },
        { maxRevenue: 50_000_000_000, rate: 0.17, label: 'Doanh thu trên 3 tỷ đến 50 tỷ' },
        { maxRevenue: null, rate: 0.20, label: 'Doanh thu trên 50 tỷ' },
      ],
      smeExemption: {
        enabled: true,
        firstRegistrationDate: '',
        exemptYears: 3,
        reductionPercent: 100,
        basis: 'NQ 198/2025/QH15, NĐ 20/2026/NĐ-CP',
      },
      lateInterestDailyRate: 0.0003,
    },
    pit: {
      sets: [
        {
          from: '2020-07',
          personalDeduction: 11_000_000,
          dependentDeduction: 4_400_000,
          brackets: [
            { upTo: 5_000_000, rate: 0.05 },
            { upTo: 10_000_000, rate: 0.10 },
            { upTo: 18_000_000, rate: 0.15 },
            { upTo: 32_000_000, rate: 0.20 },
            { upTo: 52_000_000, rate: 0.25 },
            { upTo: 80_000_000, rate: 0.30 },
            { upTo: null, rate: 0.35 },
          ],
          basis: 'NQ 954/2020/UBTVQH14',
        },
        {
          from: '2026-01',
          personalDeduction: 15_500_000,
          dependentDeduction: 6_200_000,
          brackets: [
            { upTo: 10_000_000, rate: 0.05 },
            { upTo: 30_000_000, rate: 0.10 },
            { upTo: 60_000_000, rate: 0.20 },
            { upTo: 100_000_000, rate: 0.30 },
            { upTo: null, rate: 0.35 },
          ],
          basis: 'Luat TNCN 109/2025/QH15, NQ 110/2025/UBTVQH15',
        },
      ],
      casualWithholdingRate: 0.10,
      casualThreshold: 2_000_000,
      nonResidentRate: 0.20,
      baseSalarySets: [
        { from: '2024-07', amount: 2_340_000, basis: 'ND 73/2024/ND-CP' },
        { from: '2026-07', amount: 2_530_000, basis: 'ND 161/2026/ND-CP' },
      ],
      regionalMinimumWages: [
        { from: '2024-07', amounts: { I: 4_960_000, II: 4_410_000, III: 3_860_000, IV: 3_450_000 }, basis: 'ND 74/2024/ND-CP' },
        { from: '2026-01', amounts: { I: 5_310_000, II: 4_730_000, III: 4_140_000, IV: 3_700_000 }, basis: 'ND 293/2025/ND-CP' },
      ],
      insuranceRates: {
        employee: { social: 0.08, health: 0.015, unemployment: 0.01 },
        employer: { social: 0.175, health: 0.03, unemployment: 0.01 },
        capMultiplier: 20,
      },
    },
    fct: {
      businessTypes: [
        { code: 'services', label: 'Dịch vụ, hạ tầng máy chủ, cloud', vatRate: 0.05, citRate: 0.05, basis: 'TT 103/2014, TT 69/2025, TT 20/2026' },
        { code: 'goods_with_services', label: 'Hàng hóa gắn dịch vụ', vatRate: 0, citRate: 0.01, basis: 'TT 103/2014, TT 20/2026' },
        { code: 'royalty', label: 'Bản quyền, phần mềm trả phí', vatRate: 0, citRate: 0.10, basis: 'TT 103/2014, TT 20/2026' },
        { code: 'transport_other', label: 'Vận tải, sản xuất khác', vatRate: 0.03, citRate: 0.02, basis: 'TT 103/2014' },
        { code: 'interest', label: 'Lãi tiền vay', vatRate: 0, citRate: 0.05, basis: 'TT 103/2014' },
      ],
      foreignVendors: [
        { id: 'cloudflare', name: 'Cloudflare', country: 'US', matchKeywords: ['CLOUDFLARE'], businessType: 'services', selfDeclaresVnVat: false, defaultFilingMode: 'monthly' },
        { id: 'hetzner', name: 'Hetzner', country: 'DE', matchKeywords: ['HETZNER'], businessType: 'services', selfDeclaresVnVat: false, defaultFilingMode: 'monthly' },
        { id: 'ovh', name: 'OVHcloud', country: 'FR', matchKeywords: ['OVH', 'OVHCLOUD'], businessType: 'services', selfDeclaresVnVat: false, defaultFilingMode: 'monthly' },
        { id: 'digitalocean', name: 'DigitalOcean', country: 'US', matchKeywords: ['DIGITALOCEAN'], businessType: 'services', selfDeclaresVnVat: false, defaultFilingMode: 'monthly' },
        { id: 'vultr', name: 'Vultr', country: 'US', matchKeywords: ['VULTR'], businessType: 'services', selfDeclaresVnVat: false, defaultFilingMode: 'monthly' },
      ],
    },
    marketplace: {
      effectiveFrom: '2025-07-01',
      basis: 'Luật 56/2024/QH15, NĐ 117/2025/NĐ-CP',
      onlyWithholdForIndividualSellers: true,
      defaultCategory: 'goods',
      categories: [
        { code: 'goods', label: 'Hàng hóa', vatRate: 0.01, pitRate: 0.005, active: true },
        { code: 'services', label: 'Dịch vụ, sản phẩm số', vatRate: 0.05, pitRate: 0.02, active: true },
        { code: 'transport_mixed', label: 'Vận tải, dịch vụ gắn hàng hóa', vatRate: 0.03, pitRate: 0.015, active: true },
      ],
    },
    serviceCatalog: [
      {
        code: 'HOSTING_SERVER',
        name: 'Dịch vụ máy chủ, hosting',
        unit: 'Gói',
        vatMode: 'reduced_eligible',
        fixedVatRate: 10,
        revenueAccount: '5113',
        deferredAccount: '3387',
        autoIssueEinvoice: true,
        marketplaceCategory: 'services',
        isPassthrough: false,
        active: true,
      },
      {
        code: 'WALLET_TOPUP',
        name: 'Nạp số dư dịch vụ trả trước',
        unit: 'Lần',
        vatMode: 'reduced_eligible',
        fixedVatRate: 10,
        revenueAccount: '5113',
        deferredAccount: '3387',
        autoIssueEinvoice: true,
        marketplaceCategory: 'services',
        isPassthrough: false,
        active: true,
      },
      {
        code: 'SOFTWARE_DEV',
        name: 'Dịch vụ phần mềm, lập trình',
        unit: 'Gói',
        vatMode: 'fixed',
        fixedVatRate: -2,
        revenueAccount: '5113',
        deferredAccount: '3387',
        autoIssueEinvoice: true,
        marketplaceCategory: 'services',
        isPassthrough: false,
        active: true,
      },
      {
        code: 'MARKETPLACE_FEE',
        name: 'Phí sàn thương mại điện tử',
        unit: 'Đơn',
        vatMode: 'reduced_eligible',
        fixedVatRate: 10,
        revenueAccount: '5113',
        deferredAccount: '3387',
        autoIssueEinvoice: true,
        marketplaceCategory: 'services',
        isPassthrough: false,
        active: true,
      },
      {
        code: 'ESCROW_PASSTHROUGH',
        name: 'Tiền thu hộ người bán trên sàn',
        unit: 'Đơn',
        vatMode: 'fixed',
        fixedVatRate: -1,
        revenueAccount: '3388',
        deferredAccount: '3388',
        autoIssueEinvoice: false,
        marketplaceCategory: 'goods',
        isPassthrough: true,
        active: true,
      },
      {
        code: 'CARD_TOPUP_FEE',
        name: 'Chiết khấu cổng thẻ cào',
        unit: 'Lần',
        vatMode: 'fixed',
        fixedVatRate: -1,
        revenueAccount: '6427',
        deferredAccount: '6427',
        autoIssueEinvoice: false,
        marketplaceCategory: null,
        isPassthrough: false,
        active: true,
      },
    ],
    paymentChannels: [
      {
        code: 'sepay',
        name: 'SePay Ngân hàng',
        provider: 'sepay',
        channelType: 'bank',
        ledgerAccount: '1121',
        feePercent: 0,
        memoPrefixes: ['KMCNAP', 'KMCSRV', 'KSHOP'],
        settlementKeywords: [],
        isNonCash: true,
        active: true,
      },
      {
        code: 'pay2s',
        name: 'Pay2S Ngân hàng',
        provider: 'pay2s',
        channelType: 'bank',
        ledgerAccount: '1121',
        feePercent: 0,
        memoPrefixes: ['KMCNAP', 'KMCSRV', 'KSHOP', 'P2S'],
        settlementKeywords: [],
        isNonCash: true,
        active: true,
      },
      {
        code: 'thesieure',
        name: 'TheSieuRe Thẻ cào',
        provider: 'thesieure',
        channelType: 'intermediary',
        ledgerAccount: '1388',
        feePercent: 15,
        memoPrefixes: ['TSR'],
        settlementKeywords: ['THESIEURE', 'TSR'],
        isNonCash: true,
        active: true,
      },
      {
        code: 'bank_manual',
        name: 'Chuyển khoản thủ công',
        provider: 'bank_manual',
        channelType: 'bank',
        ledgerAccount: '1121',
        feePercent: 0,
        memoPrefixes: [],
        settlementKeywords: [],
        isNonCash: true,
        active: true,
      },
      {
        code: 'admin_manual',
        name: 'Xác nhận thủ công',
        provider: 'other',
        channelType: 'bank',
        ledgerAccount: '1121',
        feePercent: 0,
        memoPrefixes: [],
        settlementKeywords: [],
        isNonCash: true,
        active: true,
      },
      {
        code: 'internal',
        name: 'Bút toán nội bộ',
        provider: 'internal',
        channelType: 'internal',
        ledgerAccount: '3387',
        feePercent: 0,
        memoPrefixes: [],
        settlementKeywords: [],
        isNonCash: true,
        active: true,
      },
    ],
    invoiceTimingPolicy: {
      approvalStatus: 'pending_accountant',
      approvedBy: '',
      approvedAt: '',
      approvalNote: 'Mặc định theo NĐ 70/2025/NĐ-CP Điều 9 và TT 32/2025/TT-BTC; chờ kế toán rà soát phê duyệt.',
      legalBasis: 'NĐ 70/2025/NĐ-CP (sửa đổi NĐ 123/2020), TT 32/2025/TT-BTC',
      rules: {
        service_prepayment: 'on_payment',
        service_sale: 'on_payment',
        service_consumption: 'not_applicable',
        admin_real_payment: 'on_payment',
        promotion_bonus: 'not_applicable',
        compensation: 'not_applicable',
        internal_test: 'not_applicable',
        escrow_collection: 'not_applicable',
        marketplace_settlement: 'on_settlement',
        refund: 'adjustment_required',
        intermediary_settlement: 'not_applicable',
      },
    },
    eInvoicePolicy: {
      autoIssueMode: 'draft',
      defaultTemplateCode: '1',
      defaultSeries: 'C26M',
      cashRegisterMode: true,
      defaultBuyerName: 'Khách lẻ không lấy hóa đơn',
      currency: 'VND',
    },
  };
}

let activePolicy = defaultTaxPolicy();

export function getActiveTaxPolicy() {
  return structuredClone(activePolicy);
}

export function setActiveTaxPolicy(raw) {
  activePolicy = mergeTaxPolicy(raw);
  return getActiveTaxPolicy();
}

export function mergeTaxPolicy(raw) {
  const base = defaultTaxPolicy();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  return {
    ...base,
    version: Number.isInteger(Number(raw.version)) && Number(raw.version) > 0 ? Number(raw.version) : base.version,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : base.updatedBy,
    note: typeof raw.note === 'string' ? raw.note : base.note,
    companyTaxProfile: {
      ...base.companyTaxProfile,
      ...(raw.companyTaxProfile && typeof raw.companyTaxProfile === 'object' ? raw.companyTaxProfile : {}),
      previousYearRevenue:
        raw.companyTaxProfile?.previousYearRevenue === null
        || raw.companyTaxProfile?.previousYearRevenue === undefined
        || raw.companyTaxProfile?.previousYearRevenue === ''
          ? null
          : Number(raw.companyTaxProfile.previousYearRevenue),
    },
    vat: {
      ...base.vat,
      ...(raw.vat && typeof raw.vat === 'object' ? raw.vat : {}),
      baseRates: Array.isArray(raw.vat?.baseRates) && raw.vat.baseRates.length ? raw.vat.baseRates.map(Number) : base.vat.baseRates,
      specialCodes: Array.isArray(raw.vat?.specialCodes) && raw.vat.specialCodes.length ? raw.vat.specialCodes : base.vat.specialCodes,
      reducedPeriods: Array.isArray(raw.vat?.reducedPeriods) ? raw.vat.reducedPeriods : base.vat.reducedPeriods,
      nonCashThresholds: Array.isArray(raw.vat?.nonCashThresholds) && raw.vat.nonCashThresholds.length ? raw.vat.nonCashThresholds : base.vat.nonCashThresholds,
    },
    cit: {
      ...base.cit,
      ...(raw.cit && typeof raw.cit === 'object' ? raw.cit : {}),
      tiers: Array.isArray(raw.cit?.tiers) && raw.cit.tiers.length ? raw.cit.tiers : base.cit.tiers,
      smeExemption: {
        ...base.cit.smeExemption,
        ...(raw.cit?.smeExemption && typeof raw.cit.smeExemption === 'object' ? raw.cit.smeExemption : {}),
      },
    },
    pit: {
      ...base.pit,
      ...(raw.pit && typeof raw.pit === 'object' ? raw.pit : {}),
      sets: Array.isArray(raw.pit?.sets) && raw.pit.sets.length ? raw.pit.sets : base.pit.sets,
      baseSalarySets: Array.isArray(raw.pit?.baseSalarySets) && raw.pit.baseSalarySets.length ? raw.pit.baseSalarySets : base.pit.baseSalarySets,
      regionalMinimumWages: Array.isArray(raw.pit?.regionalMinimumWages) && raw.pit.regionalMinimumWages.length ? raw.pit.regionalMinimumWages : base.pit.regionalMinimumWages,
      insuranceRates: {
        employee: { ...base.pit.insuranceRates.employee, ...(raw.pit?.insuranceRates?.employee || {}) },
        employer: { ...base.pit.insuranceRates.employer, ...(raw.pit?.insuranceRates?.employer || {}) },
        capMultiplier: Number(raw.pit?.insuranceRates?.capMultiplier) > 0 ? Number(raw.pit.insuranceRates.capMultiplier) : base.pit.insuranceRates.capMultiplier,
      },
    },
    fct: {
      businessTypes: Array.isArray(raw.fct?.businessTypes) && raw.fct.businessTypes.length ? raw.fct.businessTypes : base.fct.businessTypes,
      foreignVendors: Array.isArray(raw.fct?.foreignVendors) ? raw.fct.foreignVendors : base.fct.foreignVendors,
    },
    marketplace: {
      ...base.marketplace,
      ...(raw.marketplace && typeof raw.marketplace === 'object' ? raw.marketplace : {}),
      categories: Array.isArray(raw.marketplace?.categories) && raw.marketplace.categories.length ? raw.marketplace.categories : base.marketplace.categories,
    },
    serviceCatalog: Array.isArray(raw.serviceCatalog) && raw.serviceCatalog.length ? raw.serviceCatalog : base.serviceCatalog,
    paymentChannels: (Array.isArray(raw.paymentChannels) && raw.paymentChannels.length ? raw.paymentChannels : base.paymentChannels).map((ch) => {
      const code = String(ch.code || '').trim().toLowerCase();
      const inferredType = ch.channelType
        || (['sepay', 'pay2s', 'bank_manual', 'admin_manual'].includes(code) ? 'bank' : (code === 'internal' ? 'internal' : 'intermediary'));
      return {
        ...ch,
        code,
        channelType: inferredType,
        ledgerAccount: ch.ledgerAccount || (inferredType === 'intermediary' ? '1388' : inferredType === 'internal' ? '3387' : '1121'),
        settlementKeywords: Array.isArray(ch.settlementKeywords) ? ch.settlementKeywords : [],
        memoPrefixes: Array.isArray(ch.memoPrefixes) ? ch.memoPrefixes : [],
        isNonCash: ch.isNonCash !== false,
        active: ch.active !== false,
      };
    }),
    invoiceTimingPolicy: {
      ...base.invoiceTimingPolicy,
      ...(raw.invoiceTimingPolicy && typeof raw.invoiceTimingPolicy === 'object' ? raw.invoiceTimingPolicy : {}),
      rules: {
        ...base.invoiceTimingPolicy.rules,
        ...(raw.invoiceTimingPolicy?.rules && typeof raw.invoiceTimingPolicy.rules === 'object' ? raw.invoiceTimingPolicy.rules : {}),
      },
    },
    eInvoicePolicy: {
      ...base.eInvoicePolicy,
      ...(raw.eInvoicePolicy && typeof raw.eInvoicePolicy === 'object' ? raw.eInvoicePolicy : {}),
    },
  };
}

export function validateTaxPolicy(input) {
  const policy = mergeTaxPolicy(input);
  const prevRevCfg = policy.companyTaxProfile?.previousYearRevenue;
  if (prevRevCfg !== null && prevRevCfg !== undefined && prevRevCfg !== '') {
    const parsedPrevRev = Number(prevRevCfg);
    if (!Number.isFinite(parsedPrevRev) || parsedPrevRev < 0) {
      throw new Error('Doanh thu nam truoc (previousYearRevenue) phai la so khong am hoac de trong.');
    }
    policy.companyTaxProfile.previousYearRevenue = Math.round(parsedPrevRev);
  } else {
    policy.companyTaxProfile.previousYearRevenue = null;
  }
  for (const period of policy.vat.reducedPeriods) {
    if (!ISO_DATE_RE.test(String(period.from || '')) || !ISO_DATE_RE.test(String(period.to || ''))) {
      throw new Error('Ngay bat dau va ket thuc giai doan giam thue GTGT phai theo dinh dang YYYY-MM-DD.');
    }
    if (period.from > period.to) {
      throw new Error('Ngay bat dau giai doan giam thue GTGT khong duoc lon hon ngay ket thuc.');
    }
    const reduced = Number(period.reducedRate);
    if (!Number.isFinite(reduced) || reduced < 0 || reduced > 100) {
      throw new Error('Thue suat GTGT giam phai nam trong khoang 0 den 100.');
    }
  }
  for (const threshold of policy.vat.nonCashThresholds) {
    if (!ISO_DATE_RE.test(String(threshold.from || ''))) {
      throw new Error('Ngay ap dung nguong thanh toan khong dung tien mat khong hop le.');
    }
    if (!Number.isFinite(Number(threshold.amount)) || Number(threshold.amount) < 0) {
      throw new Error('Nguong thanh toan khong dung tien mat phai la so khong am.');
    }
  }
  for (const tier of policy.cit.tiers) {
    const rate = Number(tier.rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      throw new Error('Thue suat TNDN phai nam trong khoang 0 den 1.');
    }
  }
  const exemptYears = Number(policy.cit.smeExemption.exemptYears);
  if (!Number.isInteger(exemptYears) || exemptYears < 0 || exemptYears > 15) {
    throw new Error('So nam mien thue TNDN doanh nghiep nho va vua khong hop le.');
  }
  for (const pitSet of policy.pit.sets) {
    if (!PERIOD_MONTH_RE.test(String(pitSet.from || ''))) {
      throw new Error('Ky ap dung bieu thue TNCN phai theo dinh dang YYYY-MM.');
    }
    if (!Number.isFinite(Number(pitSet.personalDeduction)) || Number(pitSet.personalDeduction) < 0) {
      throw new Error('Giam tru ban than TNCN khong hop le.');
    }
    if (!Array.isArray(pitSet.brackets) || !pitSet.brackets.length) {
      throw new Error('Bieu thue luy tien TNCN phai co it nhat 1 bac.');
    }
  }
  const seenServices = new Set();
  for (const service of policy.serviceCatalog) {
    const code = String(service.code || '').trim().toUpperCase();
    if (!code) throw new Error('Ma nhom dich vu khong duoc de trong.');
    if (seenServices.has(code)) throw new Error(`Ma nhom dich vu bi trung: ${code}.`);
    seenServices.add(code);
    service.code = code;
  }
  const seenChannels = new Set();
  for (const channel of policy.paymentChannels) {
    const code = String(channel.code || '').trim().toLowerCase();
    if (!code) throw new Error('Ma kenh thanh toan khong duoc de trong.');
    if (seenChannels.has(code)) throw new Error(`Ma kenh thanh toan bi trung: ${code}.`);
    seenChannels.add(code);
    channel.code = code;
  }
  if (policy.invoiceTimingPolicy?.rules) {
    for (const [nature, timing] of Object.entries(policy.invoiceTimingPolicy.rules)) {
      if (!BUSINESS_NATURE_MAP.has(nature)) {
        throw new Error(`Ban chat nghiep vu khong hop le trong chinh sach hoa don: ${nature}.`);
      }
      if (!INVOICE_TIMING_OPTIONS.includes(String(timing))) {
        throw new Error(`Thoi diem lap hoa don khong hop le cho ${nature}: ${timing}.`);
      }
    }
  }
  const seenCategories = new Set();
  for (const category of policy.marketplace.categories) {
    const code = String(category.code || '').trim().toLowerCase();
    if (!code) throw new Error('Ma nhom hang san TMDT khong duoc de trong.');
    if (seenCategories.has(code)) throw new Error(`Ma nhom hang san TMDT bi trung: ${code}.`);
    seenCategories.add(code);
    category.code = code;
    if (!Number.isFinite(Number(category.vatRate)) || Number(category.vatRate) < 0 || Number(category.vatRate) > 1) {
      throw new Error(`Ty le GTGT khau tru san khong hop le cho nhom ${code}.`);
    }
    if (!Number.isFinite(Number(category.pitRate)) || Number(category.pitRate) < 0 || Number(category.pitRate) > 1) {
      throw new Error(`Ty le TNCN khau tru san khong hop le cho nhom ${code}.`);
    }
  }
  return policy;
}

export function resolveNonCashThreshold(isoDate = todayVietnamIso(), policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const sorted = [...effective.vat.nonCashThresholds].sort((a, b) => String(a.from).localeCompare(String(b.from)));
  let chosen = sorted[0] || { from: '2025-07-01', amount: 5_000_000, basis: 'Luat GTGT 48/2024/QH15' };
  for (const item of sorted) {
    if (String(item.from) <= isoDate) chosen = item;
  }
  return { amount: Number(chosen.amount), from: chosen.from, basis: chosen.basis || '' };
}

export function resolveReducedVatPeriod(isoDate = todayVietnamIso(), policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  return effective.vat.reducedPeriods.find((period) => isoDate >= period.from && isoDate <= period.to) || null;
}

export function resolveAllowedVatRates(isoDate = todayVietnamIso(), policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const rates = new Set(effective.vat.baseRates.map(Number));
  const reduced = resolveReducedVatPeriod(isoDate, effective);
  if (reduced) rates.add(Number(reduced.reducedRate));
  for (const special of effective.vat.specialCodes) rates.add(Number(special.code));
  return [...rates].sort((a, b) => a - b);
}

export function vatRateLabel(rate) {
  if (rate === -2) return 'Không chịu thuế';
  if (rate === -1) return 'Không kê khai';
  return `${rate}%`;
}

export function resolveVatRateForService(serviceCode, isoDate = todayVietnamIso(), policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const normalizedCode = String(serviceCode || '').trim().toUpperCase();
  const service = effective.serviceCatalog.find((item) => item.code === normalizedCode && item.active !== false)
    || effective.serviceCatalog.find((item) => item.code === normalizedCode)
    || null;
  const reduced = resolveReducedVatPeriod(isoDate, effective);

  if (!service) {
    const rate = reduced ? Number(reduced.reducedRate) : 10;
    return {
      vatRate: rate,
      vatLabel: vatRateLabel(rate),
      standardRate: 10,
      isReduced: Boolean(reduced),
      isExempt: false,
      isNoDeclare: false,
      basis: reduced ? reduced.basis : 'Luat GTGT 48/2024/QH15',
      service: null,
    };
  }

  if (service.vatMode === 'fixed') {
    const rate = Number(service.fixedVatRate ?? 0);
    return {
      vatRate: rate,
      vatLabel: vatRateLabel(rate),
      standardRate: rate,
      isReduced: false,
      isExempt: rate === -2,
      isNoDeclare: rate === -1,
      basis: rate === -2 ? 'Luat GTGT 48/2024/QH15 Dieu 5' : rate === -1 ? 'Khoan thu ho / ngoai doanh thu' : 'Thue suat co dinh theo danh muc',
      service,
    };
  }

  const standardRate = Number(service.fixedVatRate ?? 10);
  if (service.vatMode === 'reduced_eligible' && reduced && standardRate === Number(reduced.standardRate ?? 10)) {
    const rate = Number(reduced.reducedRate);
    return {
      vatRate: rate,
      vatLabel: vatRateLabel(rate),
      standardRate,
      isReduced: true,
      isExempt: false,
      isNoDeclare: false,
      basis: reduced.basis,
      service,
    };
  }

  return {
    vatRate: standardRate,
    vatLabel: vatRateLabel(standardRate),
    standardRate,
    isReduced: false,
    isExempt: standardRate === -2,
    isNoDeclare: standardRate === -1,
    basis: 'Luat GTGT 48/2024/QH15',
    service,
  };
}

export function calculateMarketplaceWithholding({
  amount,
  categoryCode = '',
  sellerType = 'individual',
  isoDate = todayVietnamIso(),
} = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const gross = Math.max(0, Math.round(Number(amount) || 0));
  const normalizedSeller = String(sellerType || 'individual').toLowerCase();
  const isIndividual = normalizedSeller === 'individual' || normalizedSeller === 'household' || normalizedSeller === 'hkd';
  const isBeforeEffective = isoDate < effective.marketplace.effectiveFrom;
  const code = String(categoryCode || effective.marketplace.defaultCategory || 'goods').toLowerCase();
  const category = effective.marketplace.categories.find((item) => item.code === code && item.active !== false)
    || effective.marketplace.categories[0]
    || { code: 'goods', label: 'Hang hoa', vatRate: 0.01, pitRate: 0.005 };

  if (gross <= 0 || isBeforeEffective || (effective.marketplace.onlyWithholdForIndividualSellers && !isIndividual)) {
    return {
      applicable: false,
      categoryCode: category.code,
      categoryLabel: category.label,
      sellerType: normalizedSeller,
      vatRate: 0,
      pitRate: 0,
      vatAmount: 0,
      pitAmount: 0,
      totalWithheld: 0,
      netToSeller: gross,
      basis: effective.marketplace.basis,
    };
  }

  const vatRate = Number(category.vatRate) || 0;
  const pitRate = Number(category.pitRate) || 0;
  const vatAmount = Math.round(gross * vatRate);
  const pitAmount = Math.round(gross * pitRate);
  const totalWithheld = vatAmount + pitAmount;
  return {
    applicable: true,
    categoryCode: category.code,
    categoryLabel: category.label,
    sellerType: normalizedSeller,
    vatRate,
    pitRate,
    vatAmount,
    pitAmount,
    totalWithheld,
    netToSeller: Math.max(0, gross - totalWithheld),
    basis: effective.marketplace.basis,
  };
}

export function calculateCitProjection({
  taxYear = Number(todayVietnamIso().slice(0, 4)),
  previousYearRevenue = undefined,
  previousYearRevenueSource = '',
  profitBeforeTax = 0,
  registrationDate = '',
} = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const profit = Math.round(Number(profitBeforeTax) || 0);
  const hasArgPrevRev = previousYearRevenue !== undefined && previousYearRevenue !== null && previousYearRevenue !== '';
  const cfgPrevRev = effective.companyTaxProfile?.previousYearRevenue;
  const hasCfgPrevRev = cfgPrevRev !== undefined && cfgPrevRev !== null && cfgPrevRev !== '' && Number.isFinite(Number(cfgPrevRev));

  let prevRev = null;
  let resolvedSource = 'unknown';
  if (hasArgPrevRev) {
    const num = Number(previousYearRevenue);
    if (Number.isFinite(num) && num >= 0) {
      prevRev = Math.round(num);
      resolvedSource = previousYearRevenueSource || 'explicit';
    }
  } else if (hasCfgPrevRev) {
    prevRev = Math.max(0, Math.round(Number(cfgPrevRev)));
    resolvedSource = 'configured';
  }

  const regDate = String(registrationDate || effective.cit.smeExemption.firstRegistrationDate || effective.companyTaxProfile.registrationDate || '').trim();

  const sortedTiers = [...effective.cit.tiers].sort((a, b) => {
    if (a.maxRevenue === null || a.maxRevenue === undefined) return 1;
    if (b.maxRevenue === null || b.maxRevenue === undefined) return -1;
    return Number(a.maxRevenue) - Number(b.maxRevenue);
  });
  const defaultStandardTier = sortedTiers.find((tier) => tier.maxRevenue === null || tier.maxRevenue === undefined)
    || sortedTiers[sortedTiers.length - 1]
    || { rate: 0.20, label: 'Pho thong 20%' };
  const matchedTier = prevRev === null
    ? defaultStandardTier
    : (sortedTiers.find((tier) => tier.maxRevenue === null || tier.maxRevenue === undefined || prevRev <= Number(tier.maxRevenue))
      || defaultStandardTier);
  const baseRate = Number(matchedTier.rate);

  let smeExempt = false;
  let reductionPercent = 0;
  let exemptUntilYear = null;
  const withinSmeRevenueCap = prevRev === null || prevRev <= 50_000_000_000;
  if (
    effective.cit.smeExemption.enabled === true
    && effective.companyTaxProfile.firstTimeSme === true
    && ISO_DATE_RE.test(regDate)
    && withinSmeRevenueCap
  ) {
    const startYear = Number(regDate.slice(0, 4));
    const years = Math.max(0, Number(effective.cit.smeExemption.exemptYears) || 0);
    if (years > 0 && taxYear >= startYear && taxYear < startYear + years) {
      smeExempt = true;
      reductionPercent = Math.min(100, Math.max(0, Number(effective.cit.smeExemption.reductionPercent ?? 100)));
      exemptUntilYear = startYear + years - 1;
    }
  }

  const taxableProfit = Math.max(0, profit);
  const grossCit = Math.round(taxableProfit * baseRate);
  const exemptedCit = smeExempt ? Math.round(grossCit * reductionPercent / 100) : 0;
  const payableCit = Math.max(0, grossCit - exemptedCit);
  const warning = prevRev === null
    ? 'Chưa có dữ liệu doanh thu năm trước (cấu hình hoặc sổ năm trước); tạm áp dụng mức thuế suất phổ thông.'
    : '';

  return {
    taxYear,
    previousYearRevenue: prevRev,
    previousYearRevenueSource: resolvedSource,
    previousYearRevenueUnknown: prevRev === null,
    profitBeforeTax: profit,
    baseRate,
    tierLabel: prevRev === null ? `${matchedTier.label || `${Math.round(baseRate * 100)}%`} (mặc định khi chưa rõ doanh thu năm trước)` : (matchedTier.label || `${Math.round(baseRate * 100)}%`),
    smeExempt,
    reductionPercent,
    exemptUntilYear,
    grossCit,
    exemptedCit,
    payableCit,
    warning,
    basis: smeExempt ? effective.cit.smeExemption.basis : 'Luat TNDN 67/2025/QH15 Dieu 10',
  };
}

export function calculateFctEstimate({
  businessType = 'services',
  amount = 0,
  priceIncludesTax = true,
  vatApplicable = true,
} = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const value = Math.max(0, Math.round(Number(amount) || 0));
  const row = effective.fct.businessTypes.find((item) => item.code === businessType) || effective.fct.businessTypes[0];
  if (!row || value <= 0) {
    return {
      businessType,
      businessLabel: row?.label || businessType,
      vatRate: 0,
      citRate: 0,
      vatRevenue: 0,
      vatAmount: 0,
      citRevenue: 0,
      citAmount: 0,
      totalTax: 0,
      netPayment: value,
      basis: row?.basis || '',
    };
  }
  const vatRate = vatApplicable ? Number(row.vatRate) || 0 : 0;
  const citRate = Number(row.citRate) || 0;
  const vatRevenue = priceIncludesTax ? value : Math.round(value / ((1 - citRate) * (1 - vatRate)));
  const vatAmount = Math.round(vatRevenue * vatRate);
  const citRevenue = vatRevenue - vatAmount;
  const citAmount = Math.round(citRevenue * citRate);
  return {
    businessType: row.code,
    businessLabel: row.label,
    vatRate,
    citRate,
    vatRevenue,
    vatAmount,
    citRevenue,
    citAmount,
    totalTax: vatAmount + citAmount,
    netPayment: vatRevenue - vatAmount - citAmount,
    basis: row.basis || '',
  };
}

export function calculateTaxQuote(input = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const isoDate = ISO_DATE_RE.test(String(input.date || '')) ? String(input.date) : todayVietnamIso();
  const serviceCode = String(input.serviceCode || 'HOSTING_SERVER').trim().toUpperCase();
  const priceIncludesVat = input.priceIncludesVat !== false;
  const rawGross = Number(input.grossAmount ?? input.amount ?? 0);
  const rawNet = Number(input.netAmount ?? 0);
  if (!Number.isFinite(rawGross) || rawGross < 0 || !Number.isFinite(rawNet) || rawNet < 0) {
    throw new Error('So tien tinh thue khong hop le.');
  }

  const vatInfo = resolveVatRateForService(serviceCode, isoDate, effective);
  const numericVatRate = vatInfo.vatRate > 0 ? vatInfo.vatRate : 0;

  let subtotal = 0;
  let vatAmount = 0;
  let totalAmount = 0;
  if (rawNet > 0 && rawGross <= 0) {
    subtotal = Math.round(rawNet);
    vatAmount = Math.round(subtotal * numericVatRate / 100);
    totalAmount = subtotal + vatAmount;
  } else {
    const baseInput = Math.round(rawGross);
    if (priceIncludesVat && numericVatRate > 0) {
      totalAmount = baseInput;
      subtotal = Math.round(baseInput / (1 + numericVatRate / 100));
      vatAmount = totalAmount - subtotal;
    } else {
      subtotal = baseInput;
      vatAmount = Math.round(subtotal * numericVatRate / 100);
      totalAmount = subtotal + vatAmount;
    }
  }

  const channelCode = String(input.paymentChannel || '').trim().toLowerCase();
  const channel = effective.paymentChannels.find((item) => item.code === channelCode) || null;
  const gatewayFee = input.gatewayFee !== undefined && input.gatewayFee !== null && input.gatewayFee !== ''
    ? Math.max(0, Math.round(Number(input.gatewayFee) || 0))
    : channel && channel.feePercent > 0
      ? Math.round(totalAmount * Number(channel.feePercent) / 100)
      : 0;

  let marketplaceWithholding = null;
  if (input.marketplace && input.marketplace.enabled !== false) {
    marketplaceWithholding = calculateMarketplaceWithholding({
      amount: input.marketplace.grossOrderAmount ?? totalAmount,
      categoryCode: input.marketplace.categoryCode || vatInfo.service?.marketplaceCategory || effective.marketplace.defaultCategory,
      sellerType: input.marketplace.sellerType || 'individual',
      isoDate,
    }, effective);
  }

  let fctEstimate = null;
  if (input.fct && input.fct.enabled) {
    fctEstimate = calculateFctEstimate({
      businessType: input.fct.businessType || 'services',
      amount: input.fct.amount ?? totalAmount,
      priceIncludesTax: input.fct.priceIncludesTax !== false,
      vatApplicable: input.fct.vatApplicable !== false,
    }, effective);
  }

  const cashAccount = channel?.ledgerAccount || '1121';
  const revenueAccount = vatInfo.service?.revenueAccount || '5113';
  const journalHints = [];
  if (totalAmount > 0) {
    journalHints.push({ debit: cashAccount, credit: '', amount: Math.max(0, totalAmount - gatewayFee), note: 'Thu tien thanh toan' });
    if (gatewayFee > 0) {
      journalHints.push({ debit: '6427', credit: '', amount: gatewayFee, note: 'Chi phi cong thanh toan' });
    }
    if (vatInfo.service?.isPassthrough) {
      journalHints.push({ debit: '', credit: revenueAccount, amount: totalAmount, note: 'Thu ho ben thu ba' });
    } else {
      journalHints.push({ debit: '', credit: revenueAccount, amount: subtotal, note: 'Doanh thu dich vu' });
      if (vatAmount > 0) {
        journalHints.push({ debit: '', credit: '33311', amount: vatAmount, note: 'Thue GTGT dau ra phai nop' });
      }
    }
    if (marketplaceWithholding?.applicable && marketplaceWithholding.totalWithheld > 0) {
      journalHints.push({ debit: '3388', credit: '33311', amount: marketplaceWithholding.vatAmount, note: 'Khau tru thue GTGT nop thay nguoi ban (ND 117)' });
      journalHints.push({ debit: '3388', credit: '3335', amount: marketplaceWithholding.pitAmount, note: 'Khau tru thue TNCN nop thay nguoi ban (ND 117)' });
    }
  }

  return {
    date: isoDate,
    serviceCode,
    serviceName: vatInfo.service?.name || serviceCode,
    vatRate: vatInfo.vatRate,
    vatLabel: vatInfo.vatLabel,
    isReducedVat: vatInfo.isReduced,
    subtotal,
    vatAmount,
    totalAmount,
    gatewayFee,
    netProceeds: Math.max(0, totalAmount - gatewayFee),
    autoIssueEinvoice: vatInfo.service ? Boolean(vatInfo.service.autoIssueEinvoice) : true,
    marketplaceWithholding,
    fctEstimate,
    journalHints,
    policyVersion: effective.version,
    legalBasis: [
      vatInfo.basis,
      ...(marketplaceWithholding?.applicable ? [marketplaceWithholding.basis] : []),
      ...(fctEstimate ? [fctEstimate.basis] : []),
    ].filter(Boolean),
  };
}

export function inferBusinessNature(input = {}) {
  const explicit = String(input.businessNature || input.business_nature || '').trim().toLowerCase();
  if (explicit && BUSINESS_NATURE_MAP.has(explicit)) return explicit;

  const eventType = String(input.eventType || input.event_type || '').trim().toLowerCase();
  const serviceCode = String(input.serviceCode || input.service_code || '').trim().toUpperCase();
  const paymentChannel = String(input.paymentChannel || input.payment_channel || '').trim().toLowerCase();

  if (eventType === 'intermediary.settlement' || eventType === 'gateway.settlement') return 'intermediary_settlement';
  if (eventType === 'order.refunded' || eventType === 'wallet.refund' || eventType === 'refund') return 'refund';
  if (eventType === 'marketplace.order_settled' || Boolean(input.marketplace?.enabled)) return 'marketplace_settlement';
  if (serviceCode === 'ESCROW_PASSTHROUGH' || eventType === 'escrow.deposit' || eventType === 'escrow.collection') return 'escrow_collection';
  if (eventType === 'service.consumption' || eventType === 'wallet.consumption' || eventType === 'billing.consumption') return 'service_consumption';
  if (eventType === 'wallet.promotion' || eventType === 'promotion.bonus') return 'promotion_bonus';
  if (eventType === 'wallet.compensation' || eventType === 'service.compensation') return 'compensation';
  if (eventType === 'internal.test' || eventType === 'test') return 'internal_test';
  if (paymentChannel === 'admin_manual') return 'admin_real_payment';
  if (eventType === 'wallet.topup' || eventType === 'card.topup' || serviceCode === 'WALLET_TOPUP') return 'service_prepayment';
  return 'service_sale';
}

export function resolveInvoiceTiming(businessNature, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const rules = effective.invoiceTimingPolicy?.rules || {};
  const nature = BUSINESS_NATURE_MAP.has(businessNature) ? businessNature : 'service_sale';
  let timing = rules[nature] || BUSINESS_NATURE_MAP.get(nature)?.defaultTiming || 'on_payment';
  // Khi nghiep vu tra truoc duoc ke toan cau hinh lap HDDT khi hoan thanh dich vu,
  // thoi diem tieu dung dich vu se tu dong chuyen sang lap hoa don de tranh bo sot doanh thu.
  if (nature === 'service_consumption' && rules.service_prepayment === 'on_completion' && timing === 'not_applicable') {
    timing = 'on_completion';
  }
  return {
    timing,
    approvalStatus: effective.invoiceTimingPolicy?.approvalStatus || 'pending_accountant',
    approvedBy: effective.invoiceTimingPolicy?.approvedBy || '',
    approvedAt: effective.invoiceTimingPolicy?.approvedAt || '',
    legalBasis: effective.invoiceTimingPolicy?.legalBasis || 'NĐ 70/2025/NĐ-CP, TT 32/2025/TT-BTC',
  };
}

function splitVatInclusive(gross, numericVatRate, priceIncludesVat = true) {
  const amount = Math.max(0, Math.round(Number(gross) || 0));
  if (amount <= 0) return { subtotal: 0, vatAmount: 0, total: 0 };
  if (numericVatRate <= 0) return { subtotal: amount, vatAmount: 0, total: amount };
  if (priceIncludesVat) {
    const subtotal = Math.round(amount / (1 + numericVatRate / 100));
    return { subtotal, vatAmount: amount - subtotal, total: amount };
  }
  const vatAmount = Math.round(amount * numericVatRate / 100);
  return { subtotal: amount, vatAmount, total: amount + vatAmount };
}

/**
 * Danh gia toan bo xu ly ke toan, thue, hoa don va but toan no-co can bang
 * hoan toan dua tren BAN CHAT NGHIEP VU (businessNature), khong phu thuoc kenh thanh toan.
 * Kenh thanh toan (SePay, Pay2S, TheSieuRe) chi xac dinh tai khoan tien (1121) hay phai thu trung gian (1388).
 */
export function evaluateAccountingTreatment(input = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const isoDate = ISO_DATE_RE.test(String(input.date || '')) ? String(input.date) : todayVietnamIso();
  const businessNature = inferBusinessNature(input);
  const natureMeta = BUSINESS_NATURE_MAP.get(businessNature);
  const serviceCode = String(input.serviceCode || (businessNature === 'escrow_collection' ? 'ESCROW_PASSTHROUGH' : businessNature === 'marketplace_settlement' ? 'MARKETPLACE_FEE' : 'HOSTING_SERVER')).trim().toUpperCase();
  const paymentChannel = String(input.paymentChannel || 'sepay').trim().toLowerCase();
  const channelCfg = effective.paymentChannels.find((c) => c.code === paymentChannel) || null;
  const channelType = channelCfg?.channelType
    || (['sepay', 'pay2s', 'bank_manual', 'admin_manual'].includes(paymentChannel) ? 'bank' : paymentChannel === 'internal' ? 'internal' : 'intermediary');
  const cashOrReceivableAccount = channelCfg?.ledgerAccount || (channelType === 'intermediary' ? '1388' : channelType === 'internal' ? '3387' : '1121');

  const inputAmount = Math.max(0, Math.round(Number(input.grossAmount ?? input.amount ?? 0)));
  const priceIncludesVat = input.priceIncludesVat !== false;
  const hasExplicitFee = input.gatewayFee !== undefined && input.gatewayFee !== null && input.gatewayFee !== '';
  const intermediaryFee = hasExplicitFee
    ? Math.max(0, Math.round(Number(input.gatewayFee) || 0))
    : 0;
  const isNonCashNature = ['service_consumption', 'promotion_bonus', 'compensation', 'internal_test', 'marketplace_settlement'].includes(businessNature);
  const hasExplicitCustomerCredit = input.customerCreditAmount !== undefined && input.customerCreditAmount !== null && input.customerCreditAmount !== '';
  const originalEventId = String(input.originalEventId || input.original_event_id || '').trim();
  const originalExternalId = String(input.originalExternalId || input.original_external_id || '').trim();

  const vatInfo = resolveVatRateForService(serviceCode, isoDate, effective);
  const numericVatRate = vatInfo.vatRate > 0 ? vatInfo.vatRate : 0;
  const timingInfo = resolveInvoiceTiming(businessNature, effective);

  let grossAmount = inputAmount;
  let netReceivable = isNonCashNature ? 0 : Math.max(0, grossAmount - intermediaryFee);
  let customerCreditAmount = hasExplicitCustomerCredit
    ? Math.max(0, Math.round(Number(input.customerCreditAmount) || 0))
    : (['service_prepayment', 'admin_real_payment', 'promotion_bonus', 'compensation'].includes(businessNature) ? grossAmount : 0);

  let taxable = false;
  let subtotalAmount = 0;
  let vatRate = 0;
  let vatAmount = 0;
  let invoiceTotalAmount = 0;
  let escrowLiabilityAmount = 0;
  let refundAmount = 0;
  let platformFeeAmount = 0;
  let sellerNetAmount = 0;
  let marketplaceWithholding = null;
  let shouldCreateEinvoice = false;
  let taxExcludedReason = '';
  const journalLines = [];

  if (businessNature === 'service_prepayment' || businessNature === 'admin_real_payment' || businessNature === 'service_sale') {
    const revAccount = businessNature === 'service_sale' ? (vatInfo.service?.revenueAccount || '5113') : (vatInfo.service?.deferredAccount || '3387');
    const split = splitVatInclusive(inputAmount, numericVatRate, priceIncludesVat);
    const totalPayment = split.total;
    if (totalPayment > 0 && intermediaryFee > totalPayment) {
      throw new Error('Phí trung gian thanh toán không được lớn hơn tổng tiền khách thanh toán.');
    }
    grossAmount = totalPayment;
    netReceivable = Math.max(0, totalPayment - intermediaryFee);
    if (!hasExplicitCustomerCredit && (businessNature === 'service_prepayment' || businessNature === 'admin_real_payment')) {
      customerCreditAmount = totalPayment;
    }
    taxable = true;
    subtotalAmount = split.subtotal;
    vatRate = vatInfo.vatRate;
    vatAmount = split.vatAmount;
    invoiceTotalAmount = totalPayment;
    shouldCreateEinvoice = totalPayment > 0 && ['on_payment', 'on_completion', 'on_delivery'].includes(timingInfo.timing) && (vatInfo.service ? Boolean(vatInfo.service.autoIssueEinvoice) : true);

    if (totalPayment > 0) {
      if (netReceivable > 0) {
        journalLines.push({
          account: cashOrReceivableAccount,
          debit: netReceivable,
          credit: 0,
          note: channelType === 'intermediary' ? 'Phải thu trung gian thanh toán (TK 1388)' : 'Thu tiền gửi ngân hàng (TK 1121)',
        });
      }
      if (intermediaryFee > 0) {
        journalLines.push({
          account: '6427',
          debit: intermediaryFee,
          credit: 0,
          note: 'Chi phí dịch vụ trung gian thanh toán theo đối soát thực tế',
        });
      }
      if (subtotalAmount > 0) {
        journalLines.push({
          account: revAccount,
          debit: 0,
          credit: subtotalAmount,
          note: revAccount === '3387' ? 'Doanh thu chưa thực hiện (khách trả trước)' : 'Doanh thu cung cấp dịch vụ',
        });
      }
      if (vatAmount > 0) {
        journalLines.push({
          account: '33311',
          debit: 0,
          credit: vatAmount,
          note: 'Thuế GTGT đầu ra phải nộp',
        });
      }
    }
  } else if (businessNature === 'service_consumption') {
    const prepaymentInvoicedOnPayment = (effective.invoiceTimingPolicy?.rules?.service_prepayment || 'on_payment') === 'on_payment';
    const split = splitVatInclusive(inputAmount, numericVatRate, priceIncludesVat);
    if (prepaymentInvoicedOnPayment) {
      // Da ghi nhan GTGT va lap HDDT luc thu tien tra truoc: gio chi ket chuyen 3387 -> 5113, KHONG tinh GTGT/lap HD lan 2.
      taxable = false;
      subtotalAmount = split.subtotal;
      vatRate = 0;
      vatAmount = 0;
      invoiceTotalAmount = 0;
      shouldCreateEinvoice = false;
      taxExcludedReason = 'Kết chuyển doanh thu từ số dư trả trước (3387 -> 5113), thuế GTGT và HĐĐT đã ghi nhận khi thu tiền.';
      if (subtotalAmount > 0) {
        journalLines.push({ account: '3387', debit: subtotalAmount, credit: 0, note: 'Kết chuyển doanh thu chưa thực hiện' });
        journalLines.push({ account: '5113', debit: 0, credit: subtotalAmount, note: 'Ghi nhận doanh thu dịch vụ đã thực hiện' });
      }
    } else {
      grossAmount = split.total;
      taxable = true;
      subtotalAmount = split.subtotal;
      vatRate = vatInfo.vatRate;
      vatAmount = split.vatAmount;
      invoiceTotalAmount = split.total;
      shouldCreateEinvoice = split.total > 0 && timingInfo.timing !== 'not_applicable';
      if (split.total > 0) {
        journalLines.push({ account: '3387', debit: split.total, credit: 0, note: 'Kết chuyển doanh thu trả trước khi hoàn thành dịch vụ' });
        if (subtotalAmount > 0) journalLines.push({ account: '5113', debit: 0, credit: subtotalAmount, note: 'Doanh thu cung cấp dịch vụ' });
        if (vatAmount > 0) journalLines.push({ account: '33311', debit: 0, credit: vatAmount, note: 'Thuế GTGT đầu ra khi hoàn thành dịch vụ' });
      }
    }
  } else if (businessNature === 'escrow_collection') {
    if (grossAmount > 0 && intermediaryFee > grossAmount) {
      throw new Error('Phí trung gian thanh toán không được lớn hơn số tiền thu hộ.');
    }
    taxable = false;
    subtotalAmount = 0;
    vatRate = -1;
    vatAmount = 0;
    invoiceTotalAmount = 0;
    escrowLiabilityAmount = grossAmount;
    shouldCreateEinvoice = false;
    taxExcludedReason = 'Tiền thu hộ sàn TMĐT (TK 3388), không phải doanh thu KIYOVN và không xuất HĐ bán hàng.';
    if (grossAmount > 0) {
      if (netReceivable > 0) {
        journalLines.push({
          account: cashOrReceivableAccount,
          debit: netReceivable,
          credit: 0,
          note: channelType === 'intermediary' ? 'Phải thu trung gian tiền thu hộ sàn' : 'Thu hộ tiền gửi ngân hàng sàn TMĐT',
        });
      }
      if (intermediaryFee > 0) {
        journalLines.push({ account: '6427', debit: intermediaryFee, credit: 0, note: 'Phí trung gian giao dịch thu hộ' });
      }
      journalLines.push({ account: '3388', debit: 0, credit: grossAmount, note: 'Phải trả tiền thu hộ người mua/người bán sàn TMĐT' });
    }
  } else if (businessNature === 'marketplace_settlement') {
    const rawPlatformFee = Math.max(0, Math.round(Number(input.platformFeeAmount ?? 0)));
    const grossOrder = Math.max(grossAmount, Math.round(Number(input.marketplace?.grossOrderAmount ?? grossAmount)));
    const split = splitVatInclusive(rawPlatformFee, numericVatRate, priceIncludesVat);
    platformFeeAmount = split.total;
    taxable = platformFeeAmount > 0;
    subtotalAmount = split.subtotal;
    vatRate = vatInfo.vatRate;
    vatAmount = split.vatAmount;
    invoiceTotalAmount = split.total;
    shouldCreateEinvoice = platformFeeAmount > 0 && timingInfo.timing !== 'not_applicable';

    marketplaceWithholding = calculateMarketplaceWithholding({
      amount: grossOrder,
      categoryCode: input.marketplace?.categoryCode || input.seller?.categoryCode || vatInfo.service?.marketplaceCategory || effective.marketplace.defaultCategory,
      sellerType: input.marketplace?.sellerType || input.seller?.type || 'individual',
      isoDate,
    }, effective);
    const totalWithheld = Number(marketplaceWithholding?.totalWithheld || 0);
    sellerNetAmount = Math.max(0, grossOrder - platformFeeAmount - totalWithheld);
    escrowLiabilityAmount = sellerNetAmount;

    if (platformFeeAmount > 0) {
      journalLines.push({ account: '3388', debit: platformFeeAmount, credit: 0, note: 'Khấu trừ phí dịch vụ sàn TMĐT từ tiền thu hộ' });
      if (subtotalAmount > 0) journalLines.push({ account: '5113', debit: 0, credit: subtotalAmount, note: 'Doanh thu phí sàn TMĐT KIYOVN' });
      if (vatAmount > 0) journalLines.push({ account: '33311', debit: 0, credit: vatAmount, note: 'Thuế GTGT đầu ra phí sàn TMĐT' });
    }
    if (marketplaceWithholding?.applicable && totalWithheld > 0) {
      journalLines.push({ account: '3388', debit: totalWithheld, credit: 0, note: 'Khấu trừ thuế NĐ 117/2025 từ tiền người bán' });
      if (marketplaceWithholding.vatAmount > 0) {
        journalLines.push({ account: '33311', debit: 0, credit: marketplaceWithholding.vatAmount, note: 'Thuế GTGT nộp thay người bán (NĐ 117)' });
      }
      if (marketplaceWithholding.pitAmount > 0) {
        journalLines.push({ account: '3335', debit: 0, credit: marketplaceWithholding.pitAmount, note: 'Thuế TNCN nộp thay người bán (NĐ 117)' });
      }
    }
  } else if (businessNature === 'intermediary_settlement') {
    taxable = false;
    subtotalAmount = 0;
    vatRate = -1;
    vatAmount = 0;
    invoiceTotalAmount = 0;
    shouldCreateEinvoice = false;
    taxExcludedReason = 'Trung gian thanh toán chuyển tiền về ngân hàng: chỉ tất toán công nợ TK 1388, không ghi nhận doanh thu hay lập hóa đơn lần hai.';
    if (grossAmount > 0) {
      journalLines.push({ account: '1121', debit: grossAmount, credit: 0, note: 'Tiền trung gian chuyển về tài khoản ngân hàng' });
      journalLines.push({ account: '1388', debit: 0, credit: grossAmount, note: 'Tất toán công nợ phải thu trung gian thanh toán' });
    }
  } else if (businessNature === 'promotion_bonus') {
    taxable = false;
    subtotalAmount = 0;
    vatRate = -1;
    vatAmount = 0;
    invoiceTotalAmount = 0;
    shouldCreateEinvoice = timingInfo.timing === 'on_delivery' && customerCreditAmount > 0;
    taxExcludedReason = 'Khuyến mãi, thưởng số dư không phát sinh dòng tiền thu từ khách hàng.';
    if (customerCreditAmount > 0) {
      journalLines.push({ account: '6418', debit: customerCreditAmount, credit: 0, note: 'Chi phí khuyến mãi, thưởng số dư khách hàng' });
      journalLines.push({ account: '3387', debit: 0, credit: customerCreditAmount, note: 'Nghĩa vụ cung cấp dịch vụ khuyến mãi' });
    }
  } else if (businessNature === 'compensation') {
    taxable = false;
    subtotalAmount = 0;
    vatRate = -1;
    vatAmount = 0;
    invoiceTotalAmount = 0;
    shouldCreateEinvoice = false;
    taxExcludedReason = 'Đền bù, hoàn bù dịch vụ cho khách: không phát sinh doanh thu mới hay nghĩa vụ GTGT lần hai.';
    if (customerCreditAmount > 0) {
      journalLines.push({ account: '811', debit: customerCreditAmount, credit: 0, note: 'Chi phí bồi thường, hỗ trợ sự cố dịch vụ' });
      journalLines.push({ account: '3387', debit: 0, credit: customerCreditAmount, note: 'Cộng số dư đền bù cho khách hàng' });
    }
  } else if (businessNature === 'internal_test') {
    taxable = false;
    subtotalAmount = 0;
    vatRate = -1;
    vatAmount = 0;
    invoiceTotalAmount = 0;
    shouldCreateEinvoice = false;
    taxExcludedReason = 'Giao dịch thử nghiệm nội bộ, loại trừ hoàn toàn khỏi doanh thu, thuế và hóa đơn.';
  } else if (businessNature === 'refund') {
    const isEscrowRefund = serviceCode === 'ESCROW_PASSTHROUGH' || Boolean(input.isEscrowRefund);
    const refTag = originalExternalId || originalEventId ? ` (gốc: ${originalExternalId || originalEventId})` : '';
    if (isEscrowRefund) {
      refundAmount = grossAmount;
      taxable = false;
      subtotalAmount = 0;
      vatRate = -1;
      vatAmount = 0;
      invoiceTotalAmount = 0;
      escrowLiabilityAmount = -grossAmount;
      shouldCreateEinvoice = false;
      taxExcludedReason = 'Hoàn trả tiền thu hộ sàn TMĐT (TK 3388), không làm thay đổi doanh thu KIYOVN.';
      if (grossAmount > 0) {
        journalLines.push({ account: '3388', debit: grossAmount, credit: 0, note: `Giảm công nợ thu hộ khi hoàn tiền cho người mua${refTag}` });
        journalLines.push({ account: cashOrReceivableAccount, debit: 0, credit: grossAmount, note: `Hoàn trả tiền thu hộ${refTag}` });
      }
    } else {
      const split = splitVatInclusive(inputAmount, numericVatRate, priceIncludesVat);
      grossAmount = split.total;
      netReceivable = Math.max(0, split.total - intermediaryFee);
      refundAmount = split.total;
      taxable = true;
      subtotalAmount = split.subtotal;
      vatRate = vatInfo.vatRate;
      vatAmount = split.vatAmount;
      invoiceTotalAmount = split.total;
      shouldCreateEinvoice = false; // Hoàn tiền dùng hóa đơn điều chỉnh giảm cho HĐ gốc, không phát hành HĐ bán mới.
      if (split.total > 0) {
        if (subtotalAmount > 0) journalLines.push({ account: '5213', debit: subtotalAmount, credit: 0, note: `Giảm trừ doanh thu do hoàn tiền dịch vụ${refTag}` });
        if (vatAmount > 0) journalLines.push({ account: '33311', debit: vatAmount, credit: 0, note: `Điều chỉnh giảm thuế GTGT đầu ra${refTag}` });
        journalLines.push({ account: cashOrReceivableAccount, debit: 0, credit: split.total, note: `Chi hoàn tiền cho khách hàng${refTag}` });
      }
    }
  }

  const totalDebit = journalLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const totalCredit = journalLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  if (totalDebit !== totalCredit) {
    throw new Error(`Loi can bang but toan (${businessNature}): No=${totalDebit} != Co=${totalCredit}`);
  }

  const feeInvoiceStatus = intermediaryFee > 0 ? 'missing_invoice' : 'not_applicable';

  return {
    date: isoDate,
    businessNature,
    businessNatureLabel: natureMeta?.label || businessNature,
    serviceCode,
    serviceName: vatInfo.service?.name || serviceCode,
    paymentChannel,
    channelType,
    cashOrReceivableAccount,
    taxable,
    grossAmount,
    intermediaryFee,
    netReceivable,
    customerCreditAmount,
    escrowLiabilityAmount,
    refundAmount,
    platformFeeAmount,
    subtotalAmount,
    vatRate,
    vatLabel: vatRateLabel(vatRate),
    vatAmount,
    invoiceTotalAmount,
    sellerNetAmount,
    marketplaceWithholding,
    originalEventId,
    originalExternalId,
    feeInvoiceStatus,
    invoiceTiming: timingInfo.timing,
    invoiceTimingApproval: timingInfo.approvalStatus,
    shouldCreateEinvoice,
    taxExcludedReason,
    journalLines,
    journalBalanced: totalDebit === totalCredit,
    policyVersion: effective.version,
    legalBasis: [
      vatInfo.basis,
      timingInfo.legalBasis,
      ...(marketplaceWithholding?.applicable ? [marketplaceWithholding.basis] : []),
    ].filter(Boolean),
  };
}

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseVnNumber(value) {
  const cleaned = String(value ?? '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Doc file CSV doi soat trung gian thanh toan (mau TheSieuRe:
 * Serial,Ma nap,Mang,Tong gui,Tong thuc,Phi,Phat,So tien,Trang thai,Ngay tao,Request ID).
 * Chi trang thai 1 (dung menh gia) va 2 (sai menh gia) co gia tri thuc (Tong thuc > 0);
 * trang thai 3 (the loi) khong phat sinh doanh thu va phi.
 */
export function parseIntermediaryStatementCsv(csvText, provider = 'thesieure') {
  const raw = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!raw) throw new Error('Noi dung file CSV doi soat trung gian dang trong.');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('File CSV can it nhat 1 dong tieu de va 1 dong du lieu.');

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const findCol = (...candidates) => headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxSerial = findCol('serial');
  const idxTelco = findCol('mạng', 'mang', 'telco', 'nhà mạng');
  const idxDeclared = findCol('tổng gửi', 'tong gui', 'declared');
  const idxActual = findCol('tổng thực', 'tong thuc', 'actual', 'mệnh giá thực');
  const idxFeePct = findCol('phí', 'phi', 'fee_percent');
  const idxPenaltyPct = findCol('phạt', 'phat', 'penalty');
  const idxNet = findCol('số tiền', 'so tien', 'net', 'thực nhận');
  const idxStatus = findCol('trạng thái', 'trang thai', 'status');
  const idxCreatedAt = findCol('ngày tạo', 'ngay tao', 'created', 'date');
  const idxRequestId = findCol('request id', 'request_id', 'mã giao dịch', 'ma giao dich', 'payment_code');

  if (idxRequestId < 0 || idxActual < 0 || idxNet < 0) {
    throw new Error('Khong tim thay cot bat buoc (Request ID, Tong thuc, So tien) trong file CSV.');
  }

  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const requestId = String(cols[idxRequestId] || '').trim().toUpperCase();
    if (!requestId) continue;
    const statusCode = String(idxStatus >= 0 ? cols[idxStatus] : '1').trim();
    const declaredAmount = Math.max(0, Math.round(parseVnNumber(idxDeclared >= 0 ? cols[idxDeclared] : 0)));
    const actualAmount = Math.max(0, Math.round(parseVnNumber(cols[idxActual])));
    const feePercent = parseVnNumber(idxFeePct >= 0 ? cols[idxFeePct] : 0);
    const penaltyPercent = parseVnNumber(idxPenaltyPct >= 0 ? cols[idxPenaltyPct] : 0);
    const netAmount = Math.max(0, Math.round(parseVnNumber(cols[idxNet])));
    const isPayable = ['1', '2'].includes(statusCode) && actualAmount > 0;
    const feeAmount = isPayable ? Math.max(0, actualAmount - netAmount) : 0;

    rows.push({
      lineNumber: i + 1,
      provider: String(provider || 'thesieure').trim().toLowerCase(),
      requestId,
      serial: idxSerial >= 0 ? String(cols[idxSerial] || '').trim() : '',
      telco: idxTelco >= 0 ? String(cols[idxTelco] || '').trim().toUpperCase() : '',
      declaredAmount,
      actualAmount: isPayable ? actualAmount : 0,
      feePercent,
      penaltyPercent,
      feeAmount,
      netAmount: isPayable ? netAmount : 0,
      statusCode,
      statusLabel: statusCode === '1' ? 'Thành công' : statusCode === '2' ? 'Sai mệnh giá' : 'Thất bại',
      isPayable,
      createdAt: idxCreatedAt >= 0 ? String(cols[idxCreatedAt] || '').trim() : '',
    });
  }

  const payableRows = rows.filter((r) => r.isPayable);
  return {
    provider: String(provider || 'thesieure').trim().toLowerCase(),
    totalRows: rows.length,
    payableCount: payableRows.length,
    failedCount: rows.length - payableRows.length,
    totals: {
      declaredAmount: payableRows.reduce((s, r) => s + r.declaredAmount, 0),
      actualAmount: payableRows.reduce((s, r) => s + r.actualAmount, 0),
      feeAmount: payableRows.reduce((s, r) => s + r.feeAmount, 0),
      netAmount: payableRows.reduce((s, r) => s + r.netAmount, 0),
    },
    rows,
  };
}

function escapeRegexLiteral(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeWordToken(upperContent, keyword) {
  const kw = String(keyword || '').trim().toUpperCase();
  if (!kw) return false;
  return new RegExp(`(?:^|[^A-Z0-9])${escapeRegexLiteral(kw)}(?:$|[^A-Z0-9])`).test(upperContent);
}

export function classifyBankTransaction(tx = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const content = String(tx.content || tx.description || '').toUpperCase();
  const transferType = String(tx.transferType || tx.transfer_type || 'in').toLowerCase();
  const amount = Math.abs(Math.round(Number(tx.amount) || 0));
  const txDate = String(tx.transactionDate || tx.transaction_date || todayVietnamIso()).slice(0, 10);
  const explicitPaymentCode = String(tx.paymentCode || tx.payment_code || '').trim().toUpperCase();

  let matchedCode = '';
  let matchedPrefix = '';
  const orderedChannels = [
    ...effective.paymentChannels.filter((c) => c.channelType === 'bank'),
    ...effective.paymentChannels.filter((c) => c.channelType !== 'bank'),
  ];
  for (const channel of orderedChannels) {
    for (const prefix of channel.memoPrefixes || []) {
      const cleanPrefix = String(prefix || '').trim().toUpperCase();
      if (!cleanPrefix) continue;
      const match = new RegExp(`\\b(${escapeRegexLiteral(cleanPrefix)}[A-Z0-9]{2,24})\\b`).exec(content);
      if (match) {
        matchedCode = match[1];
        matchedPrefix = cleanPrefix;
        break;
      }
    }
    if (matchedCode) break;
  }
  const effectivePaymentCode = explicitPaymentCode || matchedCode;
  if (!matchedPrefix && effectivePaymentCode) {
    for (const channel of orderedChannels) {
      for (const prefix of channel.memoPrefixes || []) {
        const cleanPrefix = String(prefix || '').trim().toUpperCase();
        if (cleanPrefix && effectivePaymentCode.startsWith(cleanPrefix)) {
          matchedPrefix = cleanPrefix;
          break;
        }
      }
      if (matchedPrefix) break;
    }
  }

  let foreignVendor = null;
  if (transferType === 'out') {
    foreignVendor = effective.fct.foreignVendors.find((vendor) =>
      (vendor.matchKeywords || []).some((kw) => hasWholeWordToken(content, kw))
    ) || null;
  }

  let settlementChannel = null;
  if (transferType === 'in' && !effectivePaymentCode) {
    settlementChannel = effective.paymentChannels.find((ch) =>
      ch.channelType === 'intermediary' &&
      (ch.settlementKeywords || []).some((kw) => hasWholeWordToken(content, kw))
    ) || null;
  }

  const threshold = resolveNonCashThreshold(txDate, effective);
  const flags = [];
  if (transferType === 'out' && amount >= threshold.amount) {
    flags.push('NON_CASH_PROOF_REQUIRED');
  }
  if (foreignVendor && !foreignVendor.selfDeclaresVnVat) {
    flags.push('FCT_REQUIRED');
  }
  if (settlementChannel) {
    flags.push('INTERMEDIARY_SETTLEMENT');
  }

  let probableApp = '';
  if (matchedPrefix === 'KMCNAP' || matchedPrefix === 'KMCSRV') probableApp = 'kiyomc';
  else if (matchedPrefix === 'KSHOP') probableApp = 'kishop';

  return {
    matchedCode: effectivePaymentCode,
    matchedPrefix,
    probableApp,
    foreignVendor,
    isIntermediarySettlement: Boolean(settlementChannel),
    settlementChannel: settlementChannel?.code || '',
    nonCashThreshold: threshold.amount,
    flags,
  };
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildHtkkXml(formCode, payload = {}, policy = activePolicy) {
  const effective = mergeTaxPolicy(policy);
  const company = effective.companyTaxProfile;
  const taxCode = xmlEscape(payload.taxCode || company.taxCode || '');
  const companyName = xmlEscape(payload.companyName || company.companyName || 'CONG TY CO PHAN KIYOVN');
  const periodLabel = xmlEscape(payload.period || `${todayVietnamIso().slice(0, 7)}`);
  const fromDate = xmlEscape(payload.from || '');
  const toDate = xmlEscape(payload.to || '');
  const generatedAt = new Date().toISOString();

  if (formCode === '01_GTGT') {
    const byRate = Array.isArray(payload.outputByRate) ? payload.outputByRate : [];
    const totalSalesBase = Math.round(Number(payload.totalSalesBase) || 0);
    const totalOutputVat = Math.round(Number(payload.totalOutputVat) || 0);
    const deductibleInputVat = Math.round(Number(payload.deductibleInputVat) || 0);
    const payableVat = Math.max(0, totalOutputVat - deductibleInputVat);
    const carriedVat = Math.max(0, deductibleInputVat - totalOutputVat);
    const rateRows = byRate.map((row) => `
      <ChiTieuThueSuat>
        <ThueSuat>${xmlEscape(row.rate)}</ThueSuat>
        <DoanhThuChuaThue>${Math.round(Number(row.base) || 0)}</DoanhThuChuaThue>
        <ThueGTGT>${Math.round(Number(row.vat) || 0)}</ThueGTGT>
      </ChiTieuThueSuat>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<HSoThueDTu xmlns="http://kekhaithue.gdt.gov.vn/TKhaiThue">
  <HSoKhaiThue>
    <TTinChung>
      <TTinDVu><maDVu>KIYO_ERP_TAX_HUB</maDVu><phienBan>1.0</phienBan><ngayLap>${xmlEscape(generatedAt)}</ngayLap></TTinDVu>
      <TTinTKhaiThue>
        <TKhaiThue>
          <maTKhai>01_GTGT</maTKhai>
          <tenTKhai>To khai thue GTGT mau 01/GTGT (TT 80/2021, Luat 48/2024)</tenTKhai>
          <KyKKhaiThue><kyKKhai>${periodLabel}</kyKKhai><kyKKhaiTuNgay>${fromDate}</kyKKhaiTuNgay><kyKKhaiDenNgay>${toDate}</kyKKhaiDenNgay></KyKKhaiThue>
        </TKhaiThue>
        <NNT><mst>${taxCode}</mst><tenNNT>${companyName}</tenNNT></NNT>
      </TTinTKhaiThue>
    </TTinChung>
    <CTieuTKhaiChinh>
      <ct25_ThueGTGTKhauTruKyNay>${deductibleInputVat}</ct25_ThueGTGTKhauTruKyNay>
      <ct34_TongDoanhThuBanRa>${totalSalesBase}</ct34_TongDoanhThuBanRa>
      <ct35_TongThueGTGTDauRa>${totalOutputVat}</ct35_TongThueGTGTDauRa>
      <ct40_ThueGTGTConPhaiNop>${payableVat}</ct40_ThueGTGTConPhaiNop>
      <ct43_ThueGTGTChuyenKySau>${carriedVat}</ct43_ThueGTGTChuyenKySau>
      <BangKeThueSuat>${rateRows}
      </BangKeThueSuat>
    </CTieuTKhaiChinh>
  </HSoKhaiThue>
</HSoThueDTu>`;
  }

  if (formCode === '01_CNKD_TMDT') {
    const rows = Array.isArray(payload.items) ? payload.items : [];
    const totalGross = rows.reduce((s, r) => s + Math.round(Number(r.grossAmount) || 0), 0);
    const totalVat = rows.reduce((s, r) => s + Math.round(Number(r.vatWithheld) || 0), 0);
    const totalPit = rows.reduce((s, r) => s + Math.round(Number(r.pitWithheld) || 0), 0);
    const itemsXml = rows.map((row, idx) => `
      <DongNguoiBan stt="${idx + 1}">
        <MaNguoiBan>${xmlEscape(row.sellerId || '')}</MaNguoiBan>
        <TenNguoiBan>${xmlEscape(row.sellerName || '')}</TenNguoiBan>
        <MaSoThue>${xmlEscape(row.sellerTaxCode || '')}</MaSoThue>
        <NhomHang>${xmlEscape(row.categoryCode || '')}</NhomHang>
        <DoanhThu>${Math.round(Number(row.grossAmount) || 0)}</DoanhThu>
        <ThueGTGTKhauTru>${Math.round(Number(row.vatWithheld) || 0)}</ThueGTGTKhauTru>
        <ThueTNCNKhauTru>${Math.round(Number(row.pitWithheld) || 0)}</ThueTNCNKhauTru>
      </DongNguoiBan>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<HSoThueDTu xmlns="http://kekhaithue.gdt.gov.vn/TKhaiThue">
  <HSoKhaiThue>
    <TTinChung>
      <TTinDVu><maDVu>KIYO_ERP_TAX_HUB</maDVu><phienBan>1.0</phienBan><ngayLap>${xmlEscape(generatedAt)}</ngayLap></TTinDVu>
      <TTinTKhaiThue>
        <TKhaiThue>
          <maTKhai>01_CNKD_TMDT</maTKhai>
          <tenTKhai>Bang ke khau tru thue san TMDT theo ND 117/2025/ND-CP</tenTKhai>
          <KyKKhaiThue><kyKKhai>${periodLabel}</kyKKhai><kyKKhaiTuNgay>${fromDate}</kyKKhaiTuNgay><kyKKhaiDenNgay>${toDate}</kyKKhaiDenNgay></KyKKhaiThue>
        </TKhaiThue>
        <NNT><mst>${taxCode}</mst><tenNNT>${companyName}</tenNNT></NNT>
      </TTinTKhaiThue>
    </TTinChung>
    <CTieuTKhaiChinh>
      <TongDoanhThuSan>${totalGross}</TongDoanhThuSan>
      <TongThueGTGTNopThay>${totalVat}</TongThueGTGTNopThay>
      <TongThueTNCNNopThay>${totalPit}</TongThueTNCNNopThay>
      <TongThueNopThay>${totalVat + totalPit}</TongThueNopThay>
      <DanhSachKhauTru>${itemsXml}
      </DanhSachKhauTru>
    </CTieuTKhaiChinh>
  </HSoKhaiThue>
</HSoThueDTu>`;
  }

  if (formCode === '01_NTNN') {
    const rows = Array.isArray(payload.items) ? payload.items : [];
    const totalVat = rows.reduce((s, r) => s + Math.round(Number(r.vat) || 0), 0);
    const totalCit = rows.reduce((s, r) => s + Math.round(Number(r.cit) || 0), 0);
    const itemsXml = rows.map((row, idx) => `
      <DongNhaThau stt="${idx + 1}">
        <TenNhaThau>${xmlEscape(row.contractorName || '')}</TenNhaThau>
        <QuocGia>${xmlEscape(row.country || '')}</QuocGia>
        <SoHopDong>${xmlEscape(row.contractNo || '')}</SoHopDong>
        <NgayThanhToan>${xmlEscape(row.paymentDate || '')}</NgayThanhToan>
        <DoanhThuTinhThueGTGT>${Math.round(Number(row.vatRevenue) || 0)}</DoanhThuTinhThueGTGT>
        <ThueGTGT>${Math.round(Number(row.vat) || 0)}</ThueGTGT>
        <DoanhThuTinhThueTNDN>${Math.round(Number(row.citRevenue) || 0)}</DoanhThuTinhThueTNDN>
        <ThueTNDN>${Math.round(Number(row.cit) || 0)}</ThueTNDN>
      </DongNhaThau>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<HSoThueDTu xmlns="http://kekhaithue.gdt.gov.vn/TKhaiThue">
  <HSoKhaiThue>
    <TTinChung>
      <TTinDVu><maDVu>KIYO_ERP_TAX_HUB</maDVu><phienBan>1.0</phienBan><ngayLap>${xmlEscape(generatedAt)}</ngayLap></TTinDVu>
      <TTinTKhaiThue>
        <TKhaiThue>
          <maTKhai>01_NTNN</maTKhai>
          <tenTKhai>To khai thue nha thau nuoc ngoai mau 01/NTNN</tenTKhai>
          <KyKKhaiThue><kyKKhai>${periodLabel}</kyKKhai><kyKKhaiTuNgay>${fromDate}</kyKKhaiTuNgay><kyKKhaiDenNgay>${toDate}</kyKKhaiDenNgay></KyKKhaiThue>
        </TKhaiThue>
        <NNT><mst>${taxCode}</mst><tenNNT>${companyName}</tenNNT></NNT>
      </TTinTKhaiThue>
    </TTinChung>
    <CTieuTKhaiChinh>
      <TongThueGTGTNhaThau>${totalVat}</TongThueGTGTNhaThau>
      <TongThueTNDNNhaThau>${totalCit}</TongThueTNDNNhaThau>
      <TongThuePhaiNop>${totalVat + totalCit}</TongThuePhaiNop>
      <DanhSachNhaThau>${itemsXml}
      </DanhSachNhaThau>
    </CTieuTKhaiChinh>
  </HSoKhaiThue>
</HSoThueDTu>`;
  }

  if (formCode === '05_KK_TNCN') {
    const totalIncome = Math.round(Number(payload.totalTaxableIncome) || 0);
    const totalTax = Math.round(Number(payload.totalPitWithheld) || 0);
    const headcount = Math.round(Number(payload.employeeCount) || 0);
    return `<?xml version="1.0" encoding="UTF-8"?>
<HSoThueDTu xmlns="http://kekhaithue.gdt.gov.vn/TKhaiThue">
  <HSoKhaiThue>
    <TTinChung>
      <TTinDVu><maDVu>KIYO_ERP_TAX_HUB</maDVu><phienBan>1.0</phienBan><ngayLap>${xmlEscape(generatedAt)}</ngayLap></TTinDVu>
      <TTinTKhaiThue>
        <TKhaiThue>
          <maTKhai>05_KK_TNCN</maTKhai>
          <tenTKhai>To khai khau tru thue TNCN mau 05/KK-TNCN (Luat 109/2025/QH15)</tenTKhai>
          <KyKKhaiThue><kyKKhai>${periodLabel}</kyKKhai><kyKKhaiTuNgay>${fromDate}</kyKKhaiTuNgay><kyKKhaiDenNgay>${toDate}</kyKKhaiDenNgay></KyKKhaiThue>
        </TKhaiThue>
        <NNT><mst>${taxCode}</mst><tenNNT>${companyName}</tenNNT></NNT>
      </TTinTKhaiThue>
    </TTinChung>
    <CTieuTKhaiChinh>
      <ct21_TongSoNguoiLaoDong>${headcount}</ct21_TongSoNguoiLaoDong>
      <ct26_TongThuNhapChiuThue>${totalIncome}</ct26_TongThuNhapChiuThue>
      <ct32_TongThueTNCNDaKhauTru>${totalTax}</ct32_TongThueTNCNDaKhauTru>
    </CTieuTKhaiChinh>
  </HSoKhaiThue>
</HSoThueDTu>`;
  }

  throw new Error('Mau to khai HTKK khong duoc ho tro. Chon 01_GTGT, 05_KK_TNCN, 01_NTNN hoac 01_CNKD_TMDT.');
}
