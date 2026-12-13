// Accounting Transaction Codes, 5-Dimension Stat Codes + Validation Rules,
// Dimension P&L Aggregation (BigInt) and Entry / Rounding / Warehouse / Deletion Settings.

export const STAT_DIMENSIONS = [
  { key: 'department', label: 'Bộ phận' },
  { key: 'project', label: 'Công trình và dự án' },
  { key: 'contract', label: 'Hợp đồng' },
  { key: 'production_order', label: 'Lệnh sản xuất' },
  { key: 'cost_item', label: 'Khoản mục chi phí' },
];

export const DEFAULT_TRANSACTION_CODES = [
  { code: 'THU_KH', name: 'Thu tiền khách hàng theo hóa đơn', voucherTypes: ['PT', 'BC'], debitAccount: '1121', creditAccount: '131', costItemCode: '', description: 'Thu tiền khách hàng', quickPick: true, active: true },
  { code: 'THU_DT', name: 'Thu doanh thu bán hàng và dịch vụ', voucherTypes: ['PT', 'BC'], debitAccount: '1121', creditAccount: '5111', costItemCode: '', description: 'Thu doanh thu cung cấp dịch vụ', quickPick: true, active: true },
  { code: 'THU_VON', name: 'Nhận vốn góp của chủ sở hữu', voucherTypes: ['PT', 'BC'], debitAccount: '1121', creditAccount: '4111', costItemCode: '', description: 'Nhận vốn góp chủ sở hữu', quickPick: false, active: true },
  { code: 'THU_LAI', name: 'Thu lãi tiền gửi ngân hàng', voucherTypes: ['BC'], debitAccount: '1121', creditAccount: '515', costItemCode: '', description: 'Thu lãi tiền gửi ngân hàng', quickPick: true, active: true },
  { code: 'CHI_NCC', name: 'Thanh toán công nợ nhà cung cấp', voucherTypes: ['PC', 'BN'], debitAccount: '331', creditAccount: '1121', costItemCode: '', description: 'Thanh toán tiền hàng cho nhà cung cấp', quickPick: true, active: true },
  { code: 'CHI_LUONG', name: 'Chi trả lương người lao động', voucherTypes: ['PC', 'BN'], debitAccount: '334', creditAccount: '1121', costItemCode: 'KM_LUONG', description: 'Chi trả lương kỳ kế toán', quickPick: true, active: true },
  { code: 'CHI_BH', name: 'Nộp BHXH, BHYT, BHTN và KPCĐ', voucherTypes: ['BN'], debitAccount: '3383', creditAccount: '1121', costItemCode: 'KM_BHXH', description: 'Nộp bảo hiểm bắt buộc', quickPick: true, active: true },
  { code: 'CHI_THUE', name: 'Nộp thuế GTGT, TNDN, TNCN', voucherTypes: ['BN'], debitAccount: '33311', creditAccount: '1121', costItemCode: '', description: 'Nộp thuế vào ngân sách nhà nước', quickPick: true, active: true },
  { code: 'CHI_QLDN', name: 'Chi phí quản lý doanh nghiệp', voucherTypes: ['PC', 'BN', 'PK'], debitAccount: '6422', creditAccount: '1121', costItemCode: 'KM_QLDN', description: 'Chi phí dịch vụ quản lý doanh nghiệp', quickPick: true, active: true },
  { code: 'CHI_BHANG', name: 'Chi phí bán hàng và tiếp thị', voucherTypes: ['PC', 'BN', 'PK'], debitAccount: '6421', creditAccount: '1121', costItemCode: 'KM_BHANG', description: 'Chi phí bán hàng và quảng cáo', quickPick: true, active: true },
  { code: 'CHI_TU', name: 'Chi tạm ứng cho nhân viên', voucherTypes: ['PC', 'BN'], debitAccount: '141', creditAccount: '1111', costItemCode: '', description: 'Chi tạm ứng công tác phí', quickPick: false, active: true },
  { code: 'CHI_KHAC', name: 'Chi phí khác', voucherTypes: ['PC', 'BN', 'PK'], debitAccount: '811', creditAccount: '1121', costItemCode: 'KM_KHAC', description: 'Chi phí khác phát sinh', quickPick: false, active: true },
];

export const DEFAULT_STAT_CODE_RULES = [
  { dimension: 'department', label: 'Bộ phận', enabled: true, requiredAccounts: ['641', '642'], onMissing: 'warn', note: 'Theo dõi chi phí theo từng phòng ban' },
  { dimension: 'project', label: 'Công trình và dự án', enabled: true, requiredAccounts: ['154'], onMissing: 'warn', note: 'Tập hợp doanh thu và giá vốn theo dự án' },
  { dimension: 'contract', label: 'Hợp đồng', enabled: true, requiredAccounts: [], onMissing: 'warn', note: 'Theo dõi lãi lỗ theo từng hợp đồng lớn' },
  { dimension: 'production_order', label: 'Lệnh sản xuất', enabled: false, requiredAccounts: ['621', '622', '627'], onMissing: 'warn', note: 'Dùng cho doanh nghiệp có sản xuất hoặc gia công' },
  { dimension: 'cost_item', label: 'Khoản mục chi phí', enabled: true, requiredAccounts: ['641', '642', '154'], onMissing: 'warn', note: 'Phân tích chi tiết cơ cấu chi phí vận hành' },
];

export const DEFAULT_ENTRY_SETTINGS = {
  enterMovesNext: true,
  stopOnlyAtRequired: false,
  quantityScale: 2,
  priceScale: 0,
  moneyScale: 0,
  foreignScale: 2,
  exchangeRateScale: 0,
  roundingMode: 'half_up',
  cashFlowMethod: 'direct',
  negativeStockPolicy: 'warn',
  enableLotExpiry: true,
  enableSerialImei: true,
  nearExpiryWarningDays: 30,
  fefoSuggestion: true,
  goodsInTransitWarnDays: 15,
  multiCashFunds: false,
  useForeignCurrency: false,
  payroll334PrivacyMode: 'aggregated',
  faFirstLastMonthMode: 'prorated_days',
  deletionPolicies: [
    { group: 'Tiền mặt và Ngân hàng', types: 'PT, PC, BC, BN, CT, KK', allowDelete: true, confirmMode: 'reason_required' },
    { group: 'Mua hàng và Bán hàng', types: 'MH, TL, GG, BH, BTL, BGG', allowDelete: true, confirmMode: 'reason_required' },
    { group: 'Kho và Tài sản', types: 'PN, PX, CK, KH, PB', allowDelete: true, confirmMode: 'reason_required' },
    { group: 'Tổng hợp và Khóa kỳ', types: 'PK, KC, BT, DG', allowDelete: false, confirmMode: 'double_confirm' },
  ],
};

export function mergeEntrySettings(saved = {}) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    ...DEFAULT_ENTRY_SETTINGS,
    enterMovesNext: s.enterMovesNext !== undefined ? Boolean(s.enterMovesNext) : DEFAULT_ENTRY_SETTINGS.enterMovesNext,
    stopOnlyAtRequired: s.stopOnlyAtRequired !== undefined ? Boolean(s.stopOnlyAtRequired) : DEFAULT_ENTRY_SETTINGS.stopOnlyAtRequired,
    quantityScale: Math.min(4, Math.max(0, Math.round(Number(s.quantityScale ?? DEFAULT_ENTRY_SETTINGS.quantityScale)))),
    priceScale: Math.min(4, Math.max(0, Math.round(Number(s.priceScale ?? DEFAULT_ENTRY_SETTINGS.priceScale)))),
    moneyScale: Math.min(2, Math.max(0, Math.round(Number(s.moneyScale ?? DEFAULT_ENTRY_SETTINGS.moneyScale)))),
    foreignScale: Math.min(4, Math.max(0, Math.round(Number(s.foreignScale ?? DEFAULT_ENTRY_SETTINGS.foreignScale)))),
    exchangeRateScale: Math.min(4, Math.max(0, Math.round(Number(s.exchangeRateScale ?? DEFAULT_ENTRY_SETTINGS.exchangeRateScale)))),
    roundingMode: ['half_up', 'half_even'].includes(s.roundingMode) ? s.roundingMode : 'half_up',
    cashFlowMethod: ['direct', 'indirect'].includes(s.cashFlowMethod) ? s.cashFlowMethod : 'direct',
    negativeStockPolicy: ['block', 'warn', 'allow'].includes(s.negativeStockPolicy) ? s.negativeStockPolicy : 'warn',
    enableLotExpiry: s.enableLotExpiry !== undefined ? Boolean(s.enableLotExpiry) : DEFAULT_ENTRY_SETTINGS.enableLotExpiry,
    enableSerialImei: s.enableSerialImei !== undefined ? Boolean(s.enableSerialImei) : DEFAULT_ENTRY_SETTINGS.enableSerialImei,
    nearExpiryWarningDays: Math.min(365, Math.max(1, Math.round(Number(s.nearExpiryWarningDays ?? 30)))),
    fefoSuggestion: s.fefoSuggestion !== undefined ? Boolean(s.fefoSuggestion) : true,
    goodsInTransitWarnDays: Math.min(365, Math.max(1, Math.round(Number(s.goodsInTransitWarnDays ?? 15)))),
    multiCashFunds: Boolean(s.multiCashFunds),
    useForeignCurrency: Boolean(s.useForeignCurrency),
    payroll334PrivacyMode: ['aggregated', 'per_employee'].includes(s.payroll334PrivacyMode) ? s.payroll334PrivacyMode : 'aggregated',
    faFirstLastMonthMode: ['prorated_days', 'full_month'].includes(s.faFirstLastMonthMode) ? s.faFirstLastMonthMode : 'prorated_days',
    deletionPolicies: Array.isArray(s.deletionPolicies) && s.deletionPolicies.length > 0 ? s.deletionPolicies : DEFAULT_ENTRY_SETTINGS.deletionPolicies,
  };
}

export function validateJournalStatDimensions(lines = [], rules = DEFAULT_STAT_CODE_RULES) {
  const activeRules = (Array.isArray(rules) ? rules : DEFAULT_STAT_CODE_RULES).filter((r) => r && r.enabled && Array.isArray(r.requiredAccounts) && r.requiredAccounts.length > 0);
  const warnings = [];
  const errors = [];

  (Array.isArray(lines) ? lines : []).forEach((line, idx) => {
    const accounts = [line.debitAccount, line.creditAccount, line.account]
      .map((a) => String(a || '').replace(/^TK\s*/i, '').trim())
      .filter(Boolean);
    const statCodes = line.statCodes && typeof line.statCodes === 'object' ? line.statCodes : {};
    for (const rule of activeRules) {
      const matchedAcc = accounts.find((acc) => rule.requiredAccounts.some((req) => acc.startsWith(String(req).trim())));
      if (!matchedAcc) continue;
      const val = String(statCodes[rule.dimension] || line[rule.dimension] || '').trim();
      if (!val) {
        const msg = `Dòng ${idx + 1} (TK ${matchedAcc}): chưa chọn mã thống kê ${rule.label}.`;
        if (rule.onMissing === 'block') errors.push({ lineIndex: idx, account: matchedAcc, dimension: rule.dimension, message: msg });
        else warnings.push({ lineIndex: idx, account: matchedAcc, dimension: rule.dimension, message: msg });
      }
    }
  });

  return { blocked: errors.length > 0, errors, warnings };
}

export function computeDimensionProfitLossReport(glEntries = [], dimension = 'department', statCodes = [], opts = {}) {
  const from = String(opts.from || '').slice(0, 10);
  const to = String(opts.to || '').slice(0, 10);
  const codeNames = new Map(
    (Array.isArray(statCodes) ? statCodes : [])
      .filter((c) => c && c.dimension === dimension)
      .map((c) => [String(c.code), String(c.name || c.code)]),
  );

  const buckets = new Map();
  const ensure = (code) => {
    const k = String(code || '(Chưa gắn mã)');
    if (!buckets.has(k)) {
      buckets.set(k, {
        code: k,
        name: codeNames.get(k) || (k === '(Chưa gắn mã)' ? 'Chưa gắn mã thống kê' : k),
        revenue: 0n,
        expense: 0n,
        entryCount: 0,
      });
    }
    return buckets.get(k);
  };

  for (const e of Array.isArray(glEntries) ? glEntries : []) {
    if (!e || (e.status && e.status !== 'Đã ghi sổ cái')) continue;
    if (e.sourceModule === 'general_ledger_close') continue;
    const d = String(e.entryDate || '').slice(0, 10);
    if (from && d && d < from) continue;
    if (to && d && d > to) continue;

    const entryCode = (e.statCodes && e.statCodes[dimension]) || e[dimension] || '';
    const lines = Array.isArray(e.lines) && e.lines.length > 0
      ? e.lines
      : [
          ...(e.debitAccount ? [{ account: e.debitAccount, debit: Number(e.amount || 0), credit: 0 }] : []),
          ...(e.creditAccount ? [{ account: e.creditAccount, debit: 0, credit: Number(e.amount || 0) }] : []),
        ];

    for (const l of lines) {
      const acc = String(l.account || '').replace(/^TK\s*/i, '').trim();
      const lineCode = (l.statCodes && l.statCodes[dimension]) || l[dimension] || entryCode;
      const dr = BigInt(Math.round(Number(l.debit || 0)));
      const cr = BigInt(Math.round(Number(l.credit || 0)));
      if (/^(511|515|711)/.test(acc)) {
        const b = ensure(lineCode);
        b.revenue += cr - dr;
        b.entryCount += 1;
      } else if (/^521/.test(acc)) {
        const b = ensure(lineCode);
        b.revenue -= dr - cr;
        b.entryCount += 1;
      } else if (/^(632|635|641|642|811)/.test(acc)) {
        const b = ensure(lineCode);
        b.expense += dr - cr;
        b.entryCount += 1;
      }
    }
  }

  let totalRevenue = 0n;
  let totalExpense = 0n;
  const rows = Array.from(buckets.values())
    .map((b) => {
      totalRevenue += b.revenue;
      totalExpense += b.expense;
      const profit = b.revenue - b.expense;
      return {
        code: b.code,
        name: b.name,
        revenue: Number(b.revenue),
        expense: Number(b.expense),
        profit: Number(profit),
        entryCount: b.entryCount,
      };
    })
    .sort((a, b) => b.profit - a.profit);

  return {
    dimension,
    from,
    to,
    totals: {
      revenue: Number(totalRevenue),
      expense: Number(totalExpense),
      profit: Number(totalRevenue - totalExpense),
    },
    rows,
  };
}
