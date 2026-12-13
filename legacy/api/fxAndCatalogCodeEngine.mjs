// Phase 13 pure accounting engine:
// 1. Foreign currency rates & period-end FX revaluation (TK 4131 -> 515 / 635) in exact BigInt.
// 2. Auto-numbering rules for 9 master catalogs & catalog code hygiene scanner.
// 3. 9-theme Accounting Report Center metadata catalog.

export const DEFAULT_FX_RATES = [
  { currency: 'USD', name: 'Đô la Mỹ', buyRate: 25400, sellRate: 25750, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'EUR', name: 'Euro', buyRate: 26800, sellRate: 27400, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'JPY', name: 'Yên Nhật', buyRate: 165, sellRate: 173, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'CNY', name: 'Nhân dân tệ', buyRate: 3480, sellRate: 3610, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'SGD', name: 'Đô la Singapore', buyRate: 18900, sellRate: 19450, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'GBP', name: 'Bảng Anh', buyRate: 31900, sellRate: 32700, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'KRW', name: 'Won Hàn Quốc', buyRate: 17, sellRate: 20, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
  { currency: 'THB', name: 'Baht Thái Lan', buyRate: 710, sellRate: 760, effectiveDate: '2026-12-01', source: 'Ngân hàng thương mại' },
];

export const DEFAULT_CATALOG_CODE_RULES = [
  { catalog: 'customers', label: 'Khách hàng', prefix: 'KH', digits: 5, nextNumber: 1, enabled: true },
  { catalog: 'suppliers', label: 'Nhà cung cấp', prefix: 'NCC', digits: 5, nextNumber: 1, enabled: true },
  { catalog: 'inventory', label: 'Vật tư, hàng hóa và dịch vụ', prefix: 'HH', digits: 5, nextNumber: 1, enabled: true },
  { catalog: 'warehouses', label: 'Kho hàng', prefix: 'KHO', digits: 3, nextNumber: 1, enabled: true },
  { catalog: 'org_units', label: 'Chi nhánh và Phòng ban', prefix: 'PB', digits: 3, nextNumber: 1, enabled: true },
  { catalog: 'employees', label: 'Nhân viên', prefix: 'NV', digits: 5, nextNumber: 1, enabled: true },
  { catalog: 'fixed_assets', label: 'Tài sản cố định', prefix: 'TS', digits: 4, nextNumber: 1, enabled: true },
  { catalog: 'loans', label: 'Khế ước vay', prefix: 'KU', digits: 4, nextNumber: 1, enabled: true },
  { catalog: 'stat_codes', label: 'Mã thống kê và Dự án', prefix: 'DA', digits: 4, nextNumber: 1, enabled: true },
];

export const REPORT_CENTER_THEMES = [
  {
    key: 'cash',
    label: '1. Tiền mặt và Ngân hàng',
    reports: [
      { id: 'cash_book', code: 'S04a-DN', title: 'Sổ quỹ tiền mặt và Nhật ký Thu chi', description: 'Tổng hợp toàn bộ phiếu thu, phiếu chi và số dư theo ngày.' },
      { id: 'bank_ledger', code: 'S05-DN', title: 'Sổ tiền gửi ngân hàng theo tài khoản', description: 'Danh sách tài khoản ngân hàng, số dư và biến động sao kê.' },
      { id: 'cash_counts', code: 'KKQ', title: 'Bảng tổng hợp kiểm kê quỹ tiền mặt', description: 'Đối chiếu số dư sổ sách và thực tế kiểm kê mệnh giá VND.' },
    ],
  },
  {
    key: 'debt',
    label: '2. Công nợ phải thu và phải trả',
    reports: [
      { id: 'ar_aging', code: 'CN-131', title: 'Tổng hợp và tuổi nợ Phải thu khách hàng (TK 131)', description: 'Phân loại công nợ trong hạn và quá hạn 5 nhóm tuổi nợ.' },
      { id: 'ap_aging', code: 'CN-331', title: 'Tổng hợp và tuổi nợ Phải trả nhà cung cấp (TK 331)', description: 'Theo dõi nghĩa vụ thanh toán nhà cung cấp theo hạn.' },
      { id: 'credit_limits', code: 'HM-131', title: 'Báo cáo kiểm soát Hạn mức tín dụng khách hàng', description: 'So sánh dư nợ phải thu hiện tại với hạn mức tín dụng cấp.' },
    ],
  },
  {
    key: 'trade',
    label: '3. Mua hàng và Bán hàng',
    reports: [
      { id: 'sales_register', code: 'BH-01', title: 'Bảng kê Chứng từ bán hàng và Doanh thu', description: 'Chi tiết doanh thu, chiết khấu, thuế GTGT đầu ra và tình trạng thu.' },
      { id: 'purchase_register', code: 'MH-01', title: 'Bảng kê Chứng từ mua hàng và Chi phí', description: 'Chi tiết giá trị mua, thuế GTGT đầu vào và công nợ NCC.' },
    ],
  },
  {
    key: 'inventory',
    label: '4. Hàng tồn kho',
    reports: [
      { id: 'inventory_stock', code: 'S07-DN', title: 'Tổng hợp Nhập Xuất Tồn kho hàng hóa', description: 'Số lượng tồn, đơn giá và tổng giá trị tồn kho theo mã hàng.' },
      { id: 'inventory_vouchers', code: 'BK-KHO', title: 'Bảng kê Phiếu nhập kho, xuất kho và chuyển kho', description: 'Toàn bộ chứng từ luân chuyển kho theo kỳ.' },
    ],
  },
  {
    key: 'payroll',
    label: '5. Tiền lương và Bảo hiểm',
    reports: [
      { id: 'payroll_summary', code: 'BL-01', title: 'Bảng tổng hợp thanh toán Tiền lương và BHXH', description: 'Thu nhập, trích nộp BHXH/BHYT/BHTN, thuế TNCN và thực lĩnh.' },
      { id: 'employees_roster', code: 'NS-01', title: 'Danh sách Nhân sự và Hợp đồng lao động', description: 'Hồ sơ nhân viên, phòng ban, chức vụ và trạng thái công tác.' },
    ],
  },
  {
    key: 'tax',
    label: '6. Thuế GTGT, TNDN và TNCN',
    reports: [
      { id: 'vat_output_register', code: '01-1/GTGT', title: 'Bảng kê Hóa đơn điện tử bán ra (Đầu ra)', description: 'Tổng hợp HĐĐT đã phát hành, mã CQT và tiền thuế đầu ra.' },
      { id: 'vat_input_register', code: '01-2/GTGT', title: 'Bảng kê Hóa đơn điện tử mua vào (Đầu vào)', description: 'Hóa đơn XML đầu vào và kiểm tra điều kiện khấu trừ 5 triệu.' },
      { id: 'vat_three_way', code: 'DC-GTGT', title: 'Báo cáo Đối chiếu 3 chiều thuế GTGT', description: 'So khớp Cổng HĐĐT, Tờ khai 01/GTGT và Sổ Cái 1331/33311.' },
    ],
  },
  {
    key: 'assets_loans',
    label: '7. Tài sản cố định, CCDC và Tiền vay',
    reports: [
      { id: 'fixed_assets', code: 'S09-DN', title: 'Sổ Tài sản cố định và Hao mòn lũy kế', description: 'Nguyên giá, khấu hao lũy kế và giá trị còn lại TSCĐ.' },
      { id: 'prepaid_242', code: 'PB-242', title: 'Bảng phân bổ CCDC và Chi phí trả trước (TK 242)', description: 'Theo dõi tổng giá trị, mức phân bổ tháng và giá trị còn lại.' },
      { id: 'loans_maturity', code: 'S11-DN', title: 'Báo cáo Tiền vay ngắn hạn 3411 và dài hạn 3412', description: 'Tách kỳ hạn <=12 tháng / >12 tháng và dự báo trả nợ 30 ngày / 6 tháng.' },
    ],
  },
  {
    key: 'gl_bctc',
    label: '8. Sổ sách kế toán và Báo cáo tài chính',
    reports: [
      { id: 'general_ledger', code: 'S03a-DN', title: 'Sổ Nhật ký chung và Sổ Cái tổng hợp', description: 'Toàn bộ bút toán Nợ/Có đã ghi Sổ Cái theo ngày hạch toán.' },
      { id: 'trial_balance', code: 'F01-CDPS', title: 'Bảng Cân đối phát sinh các tài khoản', description: 'Tổng phát sinh Nợ, phát sinh Có và số dư cuối kỳ từng tài khoản.' },
      { id: 'voucher_trash', code: 'TRASH-1Y', title: 'Nhật ký Thùng rác chứng từ và Số chứng từ bảo toàn', description: 'Danh sách chứng từ đã xóa mềm lưu 1 năm và số hiệu đã cấp.' },
    ],
  },
  {
    key: 'dimension_mgmt',
    label: '9. Quản trị Lãi lỗ 5 chiều thống kê',
    reports: [
      { id: 'pnl_department', code: 'QT-BP', title: 'Báo cáo Lãi lỗ theo Bộ phận', description: 'Tổng hợp Doanh thu, Chi phí và Lãi lỗ ròng theo phòng ban.' },
      { id: 'pnl_project', code: 'QT-DA', title: 'Báo cáo Lãi lỗ theo Công trình và Dự án', description: 'Hiệu quả kinh doanh theo từng dự án đầu tư hoặc hợp đồng.' },
      { id: 'pnl_cost_item', code: 'QT-KMCP', title: 'Cơ cấu Chi phí theo Khoản mục chi phí', description: 'Phân tích chi tiết các nhóm khoản mục chi phí vận hành.' },
    ],
  },
];

export function mergeFxRates(saved = []) {
  const byCode = new Map(
    (Array.isArray(saved) ? saved : [])
      .filter((r) => r && r.currency)
      .map((r) => [String(r.currency).toUpperCase().trim(), r]),
  );
  const merged = DEFAULT_FX_RATES.map((def) => {
    const ov = byCode.get(def.currency);
    if (!ov) return def;
    byCode.delete(def.currency);
    return {
      ...def,
      buyRate: Math.max(0, Number(ov.buyRate ?? def.buyRate)),
      sellRate: Math.max(0, Number(ov.sellRate ?? def.sellRate)),
      effectiveDate: String(ov.effectiveDate || def.effectiveDate).slice(0, 10),
      source: String(ov.source || def.source),
    };
  });
  for (const extra of byCode.values()) {
    merged.push({
      currency: String(extra.currency).toUpperCase().trim(),
      name: String(extra.name || extra.currency),
      buyRate: Math.max(0, Number(extra.buyRate || 0)),
      sellRate: Math.max(0, Number(extra.sellRate || 0)),
      effectiveDate: String(extra.effectiveDate || '').slice(0, 10),
      source: String(extra.source || 'Tự nhập'),
    });
  }
  return merged;
}

/**
 * Exact BigInt period-end FX revaluation per TT200/TT99:
 * - Monetary assets (1112, 1122, 131): revalue at bank buying rate (`buyRate`).
 * - Monetary liabilities (331, 341): revalue at bank selling rate (`sellRate`).
 * - Gain -> Credit 4131; Loss -> Debit 4131; Net 4131 closes to 515 (gain) or 635 (loss).
 */
export function computeFxRevaluationPreview({ positions = [], rates = DEFAULT_FX_RATES, asOfDate = '2026-12-31' }) {
  const rateByCurrency = new Map(mergeFxRates(rates).map((r) => [r.currency, r]));
  let totalGain = 0n;
  let totalLoss = 0n;
  const lines = [];
  const journalLines = [];

  for (const pos of Array.isArray(positions) ? positions : []) {
    const account = String(pos.account || '').trim();
    const currency = String(pos.currency || 'USD').toUpperCase().trim();
    const nature = pos.nature === 'liability' || /^(331|341|338)/.test(account) ? 'liability' : 'asset';
    const rateInfo = rateByCurrency.get(currency);
    const appliedRate = Number(pos.customRate || (nature === 'asset' ? rateInfo?.buyRate : rateInfo?.sellRate) || 0);
    const foreignCents = BigInt(Math.round(Number(pos.foreignBalance || 0) * 100));
    const rateScaled = BigInt(Math.round(appliedRate * 100));
    const revaluedVnd = (foreignCents * rateScaled + 5000n) / 10000n;
    const bookVnd = BigInt(Math.round(Number(pos.bookVndBalance || 0)));

    // For asset: revalued > book => FX gain (+); for liability: revalued < book => FX gain (+)
    const gainOrLoss = nature === 'asset' ? revaluedVnd - bookVnd : bookVnd - revaluedVnd;
    if (gainOrLoss > 0n) {
      totalGain += gainOrLoss;
      journalLines.push({ account, debit: Number(gainOrLoss), credit: 0 });
      journalLines.push({ account: '4131', debit: 0, credit: Number(gainOrLoss) });
    } else if (gainOrLoss < 0n) {
      const absLoss = -gainOrLoss;
      totalLoss += absLoss;
      journalLines.push({ account: '4131', debit: Number(absLoss), credit: 0 });
      journalLines.push({ account, debit: 0, credit: Number(absLoss) });
    }

    lines.push({
      account,
      partnerName: String(pos.partnerName || ''),
      currency,
      nature,
      foreignBalance: Number(foreignCents) / 100,
      bookVndBalance: Number(bookVnd),
      appliedRate,
      revaluedVndBalance: Number(revaluedVnd),
      fxDiffVnd: Number(gainOrLoss),
      direction: gainOrLoss > 0n ? 'Lãi tỷ giá (Có 4131)' : gainOrLoss < 0n ? 'Lỗ tỷ giá (Nợ 4131)' : 'Không chênh lệch',
    });
  }

  const net4131 = totalGain - totalLoss;
  const closingLines = [];
  if (net4131 > 0n) {
    closingLines.push({ account: '4131', debit: Number(net4131), credit: 0 });
    closingLines.push({ account: '515', debit: 0, credit: Number(net4131) });
  } else if (net4131 < 0n) {
    const absNet = -net4131;
    closingLines.push({ account: '635', debit: Number(absNet), credit: 0 });
    closingLines.push({ account: '4131', debit: 0, credit: Number(absNet) });
  }

  return {
    asOfDate,
    summary: {
      totalGainVnd: Number(totalGain),
      totalLossVnd: Number(totalLoss),
      net4131Vnd: Number(net4131),
      closingAccount: net4131 > 0n ? '515' : net4131 < 0n ? '635' : '',
    },
    lines,
    revaluationJournalLines: journalLines,
    closingJournalLines: closingLines,
  };
}

export function scanCatalogCodeIssues(recordsByCatalog = {}, rules = DEFAULT_CATALOG_CODE_RULES) {
  const ruleByCatalog = new Map((Array.isArray(rules) ? rules : DEFAULT_CATALOG_CODE_RULES).map((r) => [r.catalog, r]));
  const issues = [];

  for (const [catalog, list] of Object.entries(recordsByCatalog || {})) {
    const rule = ruleByCatalog.get(catalog);
    const seen = new Map();
    for (const rec of Array.isArray(list) ? list : []) {
      const code = String(rec.code || rec.sku || rec.contractCode || rec.employeeCode || '').trim();
      const name = String(rec.name || rec.fullName || rec.title || rec.key || '').trim();
      if (!code) {
        issues.push({
          catalog,
          catalogLabel: rule?.label || catalog,
          recordKey: String(rec.key || rec.id || ''),
          code: '(Trống)',
          name,
          issueType: 'missing',
          message: 'Bản ghi chưa được cấp mã danh mục.',
        });
        continue;
      }
      const norm = code.toUpperCase();
      if (seen.has(norm)) {
        issues.push({
          catalog,
          catalogLabel: rule?.label || catalog,
          recordKey: String(rec.key || rec.id || ''),
          code,
          name,
          issueType: 'duplicate',
          message: `Mã ${code} bị trùng lặp trong danh mục ${rule?.label || catalog}.`,
        });
      } else {
        seen.set(norm, true);
      }
      if (/[^A-Za-z0-9._/-]/.test(code)) {
        issues.push({
          catalog,
          catalogLabel: rule?.label || catalog,
          recordKey: String(rec.key || rec.id || ''),
          code,
          name,
          issueType: 'invalid_chars',
          message: `Mã ${code} chứa khoảng trắng hoặc ký tự có dấu không đúng chuẩn mã hóa.`,
        });
      }
    }
  }
  return {
    totalIssues: issues.length,
    issues,
  };
}
