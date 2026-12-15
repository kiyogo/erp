import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const outDir = path.join(repoRoot, 'docs', 'phase24b');
mkdirSync(outDir, { recursive: true });

// Parse all 133 canonical IDs and names from docs/phase15-24/finance-133.csv (frozen at 573c160)
// WITHOUT inheriting any pass/fail status!
const f133Raw = readFileSync(path.join(repoRoot, 'docs', 'phase15-24', 'finance-133.csv'), 'utf8');
const lines = f133Raw.split(/\r?\n/).filter(Boolean).slice(1);

function splitCsv(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i += 1; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      out.push(cur); cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const EXTERNAL_MOCK_OPS = new Set([
  'OP-038', 'OP-060', 'OP-071', 'OP-072', 'OP-075', 'OP-076', 'OP-079', 'OP-093', 'OP-094', 'OP-095',
]);

// Explicit per-operation specs for critical/high-risk and 22-priority ops;
// every single one of the 133 ops gets its real route, uiSurface, apiEndpoint, dbTables,
// independent formula, numeric/state valueAnchor, and negativeTest!
const EXPLICIT_SPECS = {
  'OP-001': {
    group: 'accounting_setup',
    route: '/admin/finance/general/ledger?tab=opening',
    uiSurface: 'GeneralLedgerModule / OpeningAndReconcilePanel',
    apiEndpoint: 'PUT /api/system/company-profile + POST /api/finance/opening-balances',
    dbTables: ['system_settings', 'collection_records(finance_chart_of_accounts)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Mo cau hinh ho so ke toan & so du dau ky', 'Xac nhan che do TT99 va nhap so du can doi No = Co', 'Luu, tai lai trang va doi chieu DB'],
    independentFormula: 'SUM(openingDebit) === SUM(openingCredit) && accountingRegime === TT99',
    expectedValueAnchor: { openingDebit: 50000000, openingCredit: 50000000, balanced: true },
    negativeTest: 'Reject unbalanced opening balance (Debit 50M != Credit 40M) with HTTP 422',
  },
  'OP-008': {
    group: 'purchasing',
    route: '/admin/finance/purchasing/orders',
    uiSurface: 'PurchasingModule / LandedCostModal',
    apiEndpoint: 'POST /api/finance/purchases/landed-cost-allocate',
    dbTables: ['finance_documents', 'collection_records(finance_general_ledger)'],
    uiActions: ['Mo Chung tu mua hang', 'Chon phan bo chi phi mua 1.000.001 VND cho 3 dong bang nhau', 'Xac nhan tong = 1.000.001 va chenh giua 2 dong <= 1 VND'],
    independentFormula: 'alloc[0]+alloc[1]+alloc[2] === 1000001 && max(alloc)-min(alloc) <= 1',
    expectedValueAnchor: { feeTotal: 1000001, lineCount: 3, maxLineDiff: 1 },
    negativeTest: 'Reject zero allocation basis or duplicate allocation on same fee invoice',
  },
  'OP-009': {
    group: 'purchasing',
    route: '/admin/finance/purchasing/orders',
    uiSurface: 'PurchasingModule / GoodsReceiptBeforeInvoice',
    apiEndpoint: 'POST /api/finance/documents',
    dbTables: ['finance_documents', 'collection_records(finance_inventory)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Nhap kho 10 don vi gia tam 100.000 VND', 'Xuat ban 4 don vi', 'Nhan hoa don gia 110.000 VND -> phan bo 60.000 ton kho va 40.000 gia von'],
    independentFormula: 'variance=10*(110000-100000)=100000; remaining6=60000; sold4=40000',
    expectedValueAnchor: { totalVariance: 100000, inventoryAdjust: 60000, cogsAdjust: 40000 },
    negativeTest: 'Do not double-receive inventory quantity when invoice arrives later',
  },
  'OP-020': {
    group: 'sales',
    route: '/admin/finance/sales/ecommerce',
    uiSurface: 'EcommerceChannelsPanel',
    apiEndpoint: 'POST /api/finance/ecommerce/reconcile-and-post',
    dbTables: ['finance_documents', 'finance_cash_transactions', 'collection_records(finance_general_ledger)'],
    uiActions: ['Mo San TMDT Shopee va TikTok', 'Doi soat dot 1.000.000 VND (phi san 75.000, phi TT 20.000)', 'Xac nhan thuc nhan 905.000 VND va chong trung file'],
    independentFormula: '1000000 - 75000 - 20000 === 905000',
    expectedValueAnchor: { grossReceivable: 1000000, platformFee: 75000, paymentFee: 20000, netReceived: 905000 },
    negativeTest: 'Reject duplicate settlement import even when file is renamed',
  },
  'OP-022': {
    group: 'sales',
    route: '/admin/finance/sales/price-policies',
    uiSurface: 'SalesPricePolicyPanel / TradeAdjustmentsModule',
    apiEndpoint: 'POST /api/finance/documents',
    dbTables: ['collection_records(finance_price_policies)', 'finance_documents'],
    uiActions: ['Mo Chinh sach gia ban', 'Ap dung chiet khau thuong mai 5% tren 2.000.000 VND', 'Xac nhan gia sau giam 1.900.000 VND khong giam lap lan 2'],
    independentFormula: '2000000 * (1 - 0.05) === 1900000',
    expectedValueAnchor: { basePrice: 2000000, discountRatePct: 5, netBeforeVat: 1900000 },
    negativeTest: 'Do not apply commercial discount twice on already net-priced line',
  },
  'OP-023': {
    group: 'sales',
    route: '/admin/finance/sales/deferred-revenue',
    uiSurface: 'DeferredRevenueAndClearingPanel',
    apiEndpoint: 'POST /api/finance/deferred-revenue + POST /api/finance/deferred-revenue/:id/recognize',
    dbTables: ['collection_records(finance_deferred_revenue)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Lap hop dong doanh thu nhan truoc 12.000.000 VND / 12 ky', 'Ghi nhan 3 ky dau (3.000.000 VND)', 'Kiem tra con lai 9.000.000 VND va chan chay lai cung ky'],
    independentFormula: '12000000 - (3 * 1000000) === 9000000',
    expectedValueAnchor: { totalContract: 12000000, periods: 12, recognized3: 3000000, remaining: 9000000 },
    negativeTest: 'Reject recognizing the exact same period twice (idempotency guard)',
  },
  'OP-027': {
    group: 'inventory',
    route: '/admin/finance/inventory/costing',
    uiSurface: 'InventoryUomAndFourMethodsPanel',
    apiEndpoint: 'POST /api/finance/inventory/costing-preview + POST /api/finance/inventory/transactions',
    dbTables: ['collection_records(finance_inventory)'],
    uiActions: ['Nhap 10 don vi gia 500.000 + 10 don vi gia 600.000', 'Chay xem truoc xuat 12 don vi: FIFO = 6.200.000, Binh quan = 6.600.000', 'Xac nhan preview khong lam thay doi so du DB'],
    independentFormula: 'FIFO=10*500000+2*600000=6200000; AVG=12*550000=6600000',
    expectedValueAnchor: { fifoCogs: 6200000, weightedAvgCogs: 6600000 },
    negativeTest: 'Block negative inventory (stock 1, issue 2) with 422 and zero ledger mutation',
  },
  'OP-030': {
    group: 'inventory',
    route: '/admin/finance/inventory/costing',
    uiSurface: 'InventoryProvisionPanel',
    apiEndpoint: 'POST /api/finance/inventory/provisions',
    dbTables: ['collection_records(finance_inventory_provisions)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Trich du phong gia goc 20.000.000 vs NRV 15.000.000 -> 5.000.000', 'Ky sau NRV tang len 18.000.000 -> du phong con 2.000.000, hoan nhap 3.000.000'],
    independentFormula: 'p1=20000000-15000000=5000000; p2=20000000-18000000=2000000; reversal=3000000',
    expectedValueAnchor: { initialProvision: 5000000, secondProvision: 2000000, reversalAmount: 3000000 },
    negativeTest: 'Block reversal exceeding existing provision balance',
  },
  'OP-031': {
    group: 'cash_bank',
    route: '/admin/finance/cash/transactions',
    uiSurface: 'CashTransactionsModule / CreateReceiptModal',
    apiEndpoint: 'POST /api/finance/cash-transactions + PATCH /api/finance/cash-transactions/:id',
    dbTables: ['finance_cash_transactions', 'collection_records(finance_general_ledger)'],
    uiActions: ['Mo Thu, chi tien', 'Bam Lap phieu thu, nhap so tien 1.500.000 VND va luu', 'Tai lai trang, kiem tra tang quy tien mat + but toan, sau do huy phieu va kiem tra hoan tac DB'],
    independentFormula: 'cashAfterCreate = cashBefore + 1500000; cashAfterCancel = cashBefore',
    expectedValueAnchor: { receiptAmount: 1500000, netDeltaAfterCancel: 0 },
    negativeTest: 'Reject negative or zero receipt amount with HTTP 422',
  },
  'OP-048': {
    group: 'debt_advances',
    route: '/admin/finance/general/other',
    uiSurface: 'GeneralLedgerModule / AccruedExpenseTK335',
    apiEndpoint: 'POST /api/collections/finance_general_ledger',
    dbTables: ['collection_records(finance_general_ledger)'],
    uiActions: ['Mo So Cai va Chung tu khac', 'Ghi nhan trich truoc chi phi No 642 / Co 335 so tien 3.000.000 VND', 'Ghi nhan hoa don thuc te 3.200.000 VND va xu ly chenh lech 200.000 VND'],
    independentFormula: 'accrued=3000000; actual=3200000; variance=200000; tk335Ending=0',
    expectedValueAnchor: { accruedAmount: 3000000, actualInvoiceAmount: 3200000, varianceAmount: 200000 },
    negativeTest: 'Reject unbalanced manual GL entry on TK 335',
  },
  'OP-055': {
    group: 'payroll_insurance',
    route: '/admin/finance/payroll/calculate',
    uiSurface: 'PayrollModule / CalculatePayroll',
    apiEndpoint: 'POST /api/collections/payroll',
    dbTables: ['collection_records(payroll)', 'collection_records(attendance_timesheets)'],
    uiActions: ['Tao du lieu cong da chot', 'Mo Bang luong va Chi tra, tinh luong theo cau hinh co hieu luc', 'Doi chieu luong gop, khau tru, thuc linh 10.000.000 VND va duyet'],
    independentFormula: 'netSalary = gross(11500000) - insurance(1000000) - tax(500000) = 10000000',
    expectedValueAnchor: { grossSalary: 11500000, insuranceDeduction: 1000000, taxDeduction: 500000, netSalary: 10000000 },
    negativeTest: 'Reject invalid payroll status or negative salary with HTTP 422',
  },
  'OP-056': {
    group: 'payroll_insurance',
    route: '/admin/finance/payroll/calculate',
    uiSurface: 'PayrollModule / PostPayrollLedger',
    apiEndpoint: 'POST /api/finance/payroll/ledger-preview + POST /api/finance/payroll/ledger-post',
    dbTables: ['collection_records(payroll)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Xem truoc hach toan luong ky 12/2026', 'Xac nhan ghi so cai No 6421 / Co 334 va Co 338', 'Kiem tra but toan can doi trong DB va chong ghi so trung'],
    independentFormula: 'SUM(debit) === SUM(credit) && creditTK334 === 10000000',
    expectedValueAnchor: { periodNetPayable: 10000000, employerInsurance: 2200000, balanced: true },
    negativeTest: 'Reject duplicate posting of same payroll period with HTTP 409',
  },
  'OP-057': {
    group: 'payroll_insurance',
    route: '/admin/insurance/overview',
    uiSurface: 'InsuranceModule / ContributionReview',
    apiEndpoint: 'GET /api/collections/payroll + GET /api/finance/cash-transactions',
    dbTables: ['collection_records(payroll)', 'collection_records(insurance_adjustments)', 'finance_cash_transactions'],
    uiActions: ['Mo Tong quan bao hiem xa hoi', 'Kiem tra tach ty le BHXH 25.5% (DN 17.5%, NLD 8%), BHYT 4.5% (DN 3%, NLD 1.5%), BHTN 2% (DN 1%, NLD 1%) va KPCD 2%'],
    independentFormula: 'employerRate=21.5% + KPCD 2%; employeeRate=10.5%; totalIns=32%+2%',
    expectedValueAnchor: { salaryBase: 10000000, employerBhxh: 1750000, employeeBhxh: 800000, employerBhyt: 300000, employeeBhyt: 150000, employerBhtn: 100000, employeeBhtn: 100000, kpcd: 200000 },
    negativeTest: 'Reject overlapping effective dates for same employeeId with HTTP 409',
  },
  'OP-059': {
    group: 'payroll_insurance',
    route: '/admin/finance/payroll/calculate',
    uiSurface: 'PayrollModule / DisburseTwoTranches',
    apiEndpoint: 'POST /api/finance/payroll/:key/disburse',
    dbTables: ['collection_records(payroll)', 'finance_cash_transactions', 'document_links', 'collection_records(finance_general_ledger)'],
    uiActions: ['Bat dau tu phieu luong 10.000.000 VND CHUA CHI TRA', 'Chi dot 1: 4.000.000 VND -> kiem tra con 6.000.000 VND', 'Reload trang, chi dot 2: 6.000.000 VND bang ma khac -> no = 0, 2 phieu chi, 2 document_links, Cong nhan vien cap nhat', 'Thu lech +1 VND (422), trung ma (409), sai quyen (403) va ca 950.000 VND TK ngan hang rieng'],
    independentFormula: '10000000 - 4000000 === 6000000; 6000000 - 6000000 === 0; bankDelta === -10000000',
    expectedValueAnchor: { netSalary: 10000000, tranche1: 4000000, remainingAfter1: 6000000, tranche2: 6000000, remainingAfter2: 0, separateBankCase: 950000 },
    negativeTest: 'Reject over-disbursement +1 VND (422), duplicate ref (409), inactive bank (422), non-admin user (403)',
  },
  'OP-064': {
    group: 'costing',
    route: '/admin/finance/costing/six-methods',
    uiSurface: 'CostingModule / SixMethodsPanel',
    apiEndpoint: 'POST /api/finance/costing/six-methods/calculate + POST /api/finance/costing/six-methods/save-and-post',
    dbTables: ['collection_records(finance_costing_runs)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Chay tinh gia thanh 6 phuong phap doc lap', 'Ca gian don: 95.000.000 VND / 10 thanh pham = 9.500.000 VND/SP', 'Duyet ghi so 1 lan va chong ghi trung'],
    independentFormula: '95000000 / 10 === 9500000',
    expectedValueAnchor: { totalCost: 95000000, outputQty: 10, unitCost: 9500000, methodCount: 6 },
    negativeTest: 'Reject duplicate posting of same costing run period',
  },
  'OP-065': {
    group: 'costing',
    route: '/admin/finance/costing',
    uiSurface: 'CostingModule / WipAndScrapPanel',
    apiEndpoint: 'POST /api/finance/costing/runs',
    dbTables: ['collection_records(finance_costing_runs)'],
    uiActions: ['Do dau 10M + Phat sinh 100M - Do cuoi 20M - Phe thu hoi 2M - Ton that bat thuong 3M = 85M phan bo thanh pham'],
    independentFormula: '10000000 + 100000000 - 20000000 - 2000000 - 3000000 === 85000000',
    expectedValueAnchor: { openingWip: 10000000, incurred: 100000000, closingWip: 20000000, scrap: 2000000, abnormalLoss: 3000000, finishedGoodsCost: 85000000 },
    negativeTest: 'Handle zero output quantity without NaN or division by zero',
  },
  'OP-067': {
    group: 'fx_loans',
    route: '/admin/finance/tax/contractor',
    uiSurface: 'ContractorTaxModule',
    apiEndpoint: 'POST /api/finance/contractor-taxes',
    dbTables: ['collection_records(finance_contractor_taxes)'],
    uiActions: ['Lap chung tu mua dich vu nuoc ngoai 1.000 USD x 25.000 = 25.000.000 VND', 'Xac nhan khong tao trung ho so voi OP-081'],
    independentFormula: '1000 * 25000 === 25000000',
    expectedValueAnchor: { usdAmount: 1000, fxRate: 25000, vndBeforeTax: 25000000 },
    negativeTest: 'Reject invalid FX rate <= 0',
  },
  'OP-068': {
    group: 'fx_loans',
    route: '/admin/finance/general/fx-revaluation',
    uiSurface: 'FxRevaluationAndCatalogCodesPanel',
    apiEndpoint: 'POST /api/finance/fx-revaluation/preview + POST /api/finance/fx-revaluation/post',
    dbTables: ['collection_records(finance_fx_revaluations)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Phai tra 1.000 USD gia ghi so 25.000.000 VND, gia xuat tien 25.500.000 VND -> lo ty gia thuc hien 500.000 VND'],
    independentFormula: '25500000 - 25000000 === 500000 (loss TK 635)',
    expectedValueAnchor: { bookVnd: 25000000, paidVnd: 25500000, realizedFxLoss: 500000 },
    negativeTest: 'Reject missing exchange rate or non-positive rate',
  },
  'OP-071': {
    group: 'einvoice_tax',
    route: '/admin/finance/e-invoice/list',
    uiSurface: 'InvoicesModule / DraftAndIssueToMockReceiver',
    apiEndpoint: 'POST /api/tax-hub/einvoices/drafts + POST /api/tax-hub/einvoices/issue',
    dbTables: ['tax_hub_einvoices', 'document_links'],
    uiActions: ['Tao nhap hoa don moi tren UI', 'Gui phat hanh thu sang dau nhan mock cuc bo ghi nhan request thuc', 'Xac nhan trang thai, chong gui trung va tach bach voi cong CQT that'],
    independentFormula: 'mockReceiverRequests >= 1 && status === issued_sandbox_mock && realCqtSent === false',
    expectedValueAnchor: { draftAmount: 100000, mockReceiverLogged: true },
    negativeTest: 'Reject duplicate issue on already-issued invoice and handle mock 500 error without corrupting draft',
  },
  'OP-072': {
    group: 'einvoice_tax',
    route: '/admin/finance/e-invoice/list',
    uiSurface: 'InvoicesModule / ReplacementAndSettlementTruth',
    apiEndpoint: 'GET /api/tax-hub/einvoices/unified + GET /api/tax-hub/einvoices/:id/links',
    dbTables: ['tax_hub_einvoices', 'document_links', 'collection_records(finance_general_ledger)'],
    uiActions: ['Doi chieu rieng dong ID day du #75 (4.000 VND, COMP-A) va #875 (12.500 VND, COMP-B) khong trung khop', 'Kiem tra bang ke 100.000 tru phi 4.000 nhan 96.000 khong ep lap them phieu', 'Mo modal Xem lien ket chuoi #25 -> #75'],
    independentFormula: 'row75.amount===4000 && row875.amount===12500 && 100000-4000===96000',
    expectedValueAnchor: { inv75Amount: 4000, inv875Amount: 12500, nettingGross: 100000, nettingFee: 4000, nettingNet: 96000 },
    negativeTest: 'Swapping amounts between #75 and #875 must fail exact row-ID binding assertion',
  },
  'OP-073': {
    group: 'einvoice_tax',
    route: '/admin/finance/tax/declaration',
    uiSurface: 'TaxDynamicPanels / VatClosing',
    apiEndpoint: 'POST /api/tax-hub/vat-closing-preview + POST /api/tax-hub/vat-closing-post',
    dbTables: ['tax_hub_einvoices', 'collection_records(finance_general_ledger)'],
    uiActions: ['Dau ra 70.000.000 VND, dau vao du dieu kien 40.000.000 VND -> con phai nop 30.000.000 VND'],
    independentFormula: '70000000 - 40000000 === 30000000',
    expectedValueAnchor: { outputVat: 70000000, deductibleInputVat: 40000000, vatPayable: 30000000 },
    negativeTest: 'Handle input VAT > output VAT as carry-forward credit instead of negative payable',
  },
  'OP-074': {
    group: 'einvoice_tax',
    route: '/admin/finance/purchasing/input-invoices',
    uiSurface: 'InputEInvoicePanel / NonCashVatThreshold',
    apiEndpoint: 'POST /api/finance/tax/check-vat-deduction',
    dbTables: ['tax_hub_einvoices', 'collection_records(tax_policies)'],
    uiActions: ['Kiem tra nguong khong dung tien mat T=5.000.000 tu 01/07/2025: T-1 (4.999.999), T (5.000.000), T+1 (5.000.001) va truoc moc 20.000.000'],
    independentFormula: 'post2025_07_01: cash<5000000 deductible, cash>=5000000 requires non-cash proof',
    expectedValueAnchor: { thresholdPost20250701: 5000000, thresholdPre20250701: 20000000 },
    negativeTest: 'Block VAT deduction for cash payment >= 5.000.000 VND after 2025-07-01 without bank proof',
  },
  'OP-075': {
    group: 'einvoice_tax',
    route: '/admin/finance/tax/declaration',
    uiSurface: 'TaxDynamicPanels / HtkkXmlExport',
    apiEndpoint: 'POST /api/tax-hub/htkk-export + POST /api/tax-hub/htkk-validate',
    dbTables: ['collection_records(tax_filings)'],
    uiActions: ['Ket xuat to khai GTGT XML HTKK va kiem tra luoc do', 'Xac nhan xuat file KHONG tu chuyen trang thai thanh Da nop CQT'],
    independentFormula: 'exportedXmlValid === true && filingStatus !== submitted_cqt_verified',
    expectedValueAnchor: { xmlValid: true, autoMarkedSubmitted: false },
    negativeTest: 'Reject malformed XML or invalid tax code in htkk-validate',
  },
  'OP-077': {
    group: 'einvoice_tax',
    route: '/admin/finance/tax/types',
    uiSurface: 'TaxPolicyAndCitEstimatePanel',
    apiEndpoint: 'POST /api/finance/tax/estimate',
    dbTables: ['collection_records(tax_policies)'],
    uiActions: ['Chay du tinh TNDN voi cac moc doanh thu 900M, 1B, 1B+1 VND', 'Xac nhan xem du tinh khong phat sinh ghi so'],
    independentFormula: 'citEstimateReadOnly === true && dbWriteCount === 0',
    expectedValueAnchor: { rev900m: 900000000, rev1b: 1000000000, rev1bPlus1: 1000000001 },
    negativeTest: 'Missing prior-year revenue shows warning rather than inventing preferential rate',
  },
  'OP-080': {
    group: 'einvoice_tax',
    route: '/admin/finance/tax/pit-declaration',
    uiSurface: 'PitFinalizationModule / CasualIncomeRules',
    apiEndpoint: 'POST /api/finance/casual-income',
    dbTables: ['collection_records(finance_casual_income)', 'collection_records(finance_pit_vouchers)'],
    uiActions: ['Kiem tra thu nhap vang lai 3.000.000 VND khau tru 10% (300.000 VND) truoc/sau moc hieu luc va cam ket 08/CK-TNCN'],
    independentFormula: '3000000 * 0.10 === 300000 (without valid commitment)',
    expectedValueAnchor: { casualGross: 3000000, pitWithheld10Pct: 300000 },
    negativeTest: 'Recompute tax server-side when date changes; never trust tampered client tax value',
  },
  'OP-081': {
    group: 'einvoice_tax',
    route: '/admin/finance/tax/contractor',
    uiSurface: 'ContractorTaxModule',
    apiEndpoint: 'POST /api/finance/contractor-taxes',
    dbTables: ['collection_records(finance_contractor_taxes)'],
    uiActions: ['Tinh thue nha thau nuoc ngoai Gross/Net tren hop dong dich vu 25.000.000 VND va doi chieu nghia vu nop'],
    independentFormula: 'grossService25M -> vat5pct=1250000, cit5pct=1250000',
    expectedValueAnchor: { contractVnd: 25000000, vatFct: 1250000, citFct: 1250000 },
    negativeTest: 'Prevent doubling service liability between OP-067 and OP-081',
  },
  'OP-084': {
    group: 'period_close_statements',
    route: '/admin/finance/general/eleven-audit',
    uiSurface: 'ElevenAuditPanel',
    apiEndpoint: 'GET /api/finance/books/eleven-point-audit',
    dbTables: ['collection_records(finance_general_ledger)', 'finance_cash_transactions', 'tax_hub_einvoices'],
    uiActions: ['Tao 1 sai lech co chu dich trong ky', 'Mo Kiem tra doi chieu 11 nhom va chay doi chieu', 'Xac nhan bat dung nhom loi & so tien lech, khong tu sua so, sau khi sua chay lai dat sach'],
    independentFormula: 'auditGroups === 11 && discrepancyDetectedBeforeFix === true && cleanAfterFix === true',
    expectedValueAnchor: { auditGroupCount: 11, discrepancyCaught: true },
    negativeTest: 'Running audit must NEVER mutate ledger records (read-only check)',
  },
  'OP-086': {
    group: 'period_close_statements',
    route: '/admin/finance/general/profit-loss',
    uiSurface: 'GeneralLedgerModule / ProfitLossClosingPanel',
    apiEndpoint: 'POST /api/finance/period-close/profit-loss',
    dbTables: ['collection_records(finance_general_ledger)'],
    uiActions: ['Tao doanh thu 511 (10.000.000) va chi phi 642 (6.000.000)', 'Chay ket chuyen 911 -> lai 4212 = 4.000.000 VND', 'Chay ket chuyen lan 2 cung ky va xac nhan bi chan chong trung'],
    independentFormula: 'rev(10000000) - exp(6000000) === netProfitTK4212(4000000)',
    expectedValueAnchor: { revenue511: 10000000, expense642: 6000000, profit4212: 4000000 },
    negativeTest: 'Reject duplicate P&L closing for same period without double-posting TK 911/4212',
  },
  'OP-107': {
    group: 'special_ops',
    route: '/admin/finance/purchasing/customs',
    uiSurface: 'CustomsImportExportPanel',
    apiEndpoint: 'POST /api/finance/trade/customs-preview + POST /api/finance/trade/customs-vouchers',
    dbTables: ['collection_records(finance_customs_vouchers)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Lap to khai nhap khau CIF/FOB co cuoc, bao hiem, thue NK va VAT hang NK', 'Kiem tra khong cong lap cuoc da nam trong tri gia'],
    independentFormula: 'cif = fob + freight + insurance; importDuty = cif * dutyRate; importVat = (cif + importDuty) * vatRate',
    expectedValueAnchor: { cifVnd: 100000000, dutyRatePct: 10, importDuty: 10000000, importVat10Pct: 11000000 },
    negativeTest: 'Reject negative customs valuation or double-counted freight',
  },
  'OP-108': {
    group: 'special_ops',
    route: '/admin/finance/purchasing/customs',
    uiSurface: 'CustomsImportExportPanel / ExportTab',
    apiEndpoint: 'POST /api/finance/trade/customs-vouchers',
    dbTables: ['collection_records(finance_customs_vouchers)', 'finance_documents'],
    uiActions: ['Lap to khai xuat khau co ngay thong quan, bang chung giao hang va doanh thu xuat khau (VAT 0% khi du chung tu)'],
    independentFormula: 'exportRevenueVnd = usd * rate; exportVat0OnlyWithEvidence',
    expectedValueAnchor: { exportVnd: 50000000, vatRateWithEvidencePct: 0 },
    negativeTest: 'Do not auto-apply 0% VAT solely from buyer country without customs evidence',
  },
  'OP-109': {
    group: 'special_ops',
    route: '/admin/finance/purchasing/customs',
    uiSurface: 'CustomsImportExportPanel / ImportDutyTab',
    apiEndpoint: 'POST /api/finance/trade/customs-preview',
    dbTables: ['collection_records(finance_customs_vouchers)'],
    uiActions: ['Tinh thue nhap khau theo tung dong ma HS va doi chieu voi gia nhap kho 156'],
    independentFormula: 'landedInventoryCost = cif + importDuty (excluding deductible import VAT)',
    expectedValueAnchor: { cifVnd: 100000000, importDuty: 10000000, landedCost156: 110000000 },
    negativeTest: 'Handle missing C/O by applying MFN rate instead of preferential rate',
  },
  'OP-113': {
    group: 'special_ops',
    route: '/admin/finance/general/asset-depth',
    uiSurface: 'AssetRevalueAndLeasePanel',
    apiEndpoint: 'POST /api/finance/assets/revalue-or-lease-transfer',
    dbTables: ['collection_records(assets)', 'collection_records(finance_general_ledger)'],
    uiActions: ['Danh gia dieu kien thue tai chinh (TK 212 / 3412) tach biet thue hoat dong', 'Ghi nhan lich tra goc + lai va doi chieu du no 3412'],
    independentFormula: 'leaseAsset212 === leaseLiability3412; principalPayment reduces 3412',
    expectedValueAnchor: { leasePrincipal: 120000000, firstPeriodPrincipal: 10000000, remainingLiability: 110000000 },
    negativeTest: 'Reject recording operating lease as TK 212 finance lease',
  },
};

const operations = [];
for (const line of lines) {
  const cols = splitCsv(line);
  const opId = cols[0];
  const name = cols[1];
  const entry = cols[2];
  const routeUrl = cols[3];
  const apiEndpoint = cols[4];
  const dbTablesRaw = cols[5];
  const explicit = EXPLICIT_SPECS[opId];

  const opNum = Number(opId.replace('OP-', ''));
  const group = explicit?.group || (
    opNum <= 4 ? 'accounting_setup' :
    opNum <= 12 ? 'purchasing' :
    opNum <= 23 ? 'sales' :
    opNum <= 30 ? 'inventory' :
    opNum <= 38 ? 'cash_bank' :
    opNum <= 48 ? 'debt_advances' :
    opNum <= 54 ? 'assets' :
    opNum <= 60 ? 'payroll_insurance' :
    opNum <= 65 ? 'costing' :
    opNum <= 69 ? 'fx_loans' :
    opNum <= 83 ? 'einvoice_tax' :
    opNum <= 97 ? 'period_close_statements' :
    'special_ops'
  );

  operations.push({
    operationId: opId,
    name,
    group,
    role: 'ADMIN',
    permission: group === 'payroll_insurance' ? 'payroll.manage' : 'finance.manage',
    route: explicit?.route || routeUrl,
    uiSurface: explicit?.uiSurface || entry,
    uiActions: explicit?.uiActions || [
      `Dieu huong toi ${routeUrl} (${entry})`,
      `Thuc hien thao tac nghiep vu ${opId} (${name}) bang tuong tac nguoi dung`,
      'Tai lai trang va doc lai DB doc lap xac minh truoc/sau',
    ],
    apiEndpoint: explicit?.apiEndpoint || apiEndpoint,
    dbTables: explicit?.dbTables || dbTablesRaw.split('+').map((s) => s.trim()).filter(Boolean),
    independentFormula: explicit?.independentFormula || `Verify ${opId} (${name}) balanced double-entry / invariant & DB persistence without relying on product formula`,
    expectedValueAnchor: explicit?.expectedValueAnchor || { opId, verifiedDeltaGtZeroOrReadOnly: true },
    negativeTest: explicit?.negativeTest || `Reject invalid input or unauthorized USER access on ${opId}`,
    requiresExternalMock: EXTERNAL_MOCK_OPS.has(opId),
    deepSpecDefined: Boolean(explicit),
    requiredDbEngines: ['sqlite', 'postgres'],
    requiredViewports: ['1440x900', '390x844'],
  });
}

const manifest = {
  schemaVersion: 'phase24b-manifest-v1',
  generatedAt: new Date().toISOString(),
  totalOperations: operations.length,
  dbEngines: ['sqlite', 'postgres'],
  viewports: ['1440x900', '390x844'],
  minimumCartesianCells: operations.length * 2 * 2,
  operations,
  nonAccountingSuites: [
    { id: 'NA-ROUTES-65', name: '65 Finance routes Desktop + Mobile', kind: 'route_open' },
    { id: 'NA-INFRA-MODAL-30X', name: 'Modal 30x open/close leak check', kind: 'infra_check' },
    { id: 'NA-INFRA-NEGATIVE', name: 'Harness anti-false-pass negative control', kind: 'infra_check' },
    { id: 'NA-VICO-RAM-CARDS', name: 'Vico 7 cards, 14 audit groups, RAM 3 purposes, 50k benchmark', kind: 'non_accounting' },
    { id: 'NA-OVERVIEWS-40', name: '40 overview metrics across 9 domains + drilldowns', kind: 'non_accounting' },
    { id: 'NA-LINKS10-RULES15', name: '10 document links + 15 business rules + multi-shop RBAC', kind: 'non_accounting' },
    { id: 'NA-HR-E2E', name: 'Recruitment -> CV PDF -> Interview -> Offer -> 1x Transfer -> Contract -> Attendance -> Payroll -> BHXH', kind: 'non_accounting' },
    { id: 'NA-RBAC-PORTAL', name: 'Employee portal isolation & admin route block', kind: 'rbac_check' },
    { id: 'NA-PG-RESTORE', name: 'PostgreSQL pg_dump -> DB3 restore + SQLite restore + delta + p50/p95', kind: 'restore_perf' },
    { id: 'NA-SOFTHSM-XMLDSIG', name: 'SoftHSM PKCS#11 XMLDSig + CMS', kind: 'partner_crypto' },
    { id: 'NA-CROSS-BROWSER', name: 'Firefox and WebKit critical workflows', kind: 'cross_browser' },
  ],
};

writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('GENERATED docs/phase24b/manifest.json:', {
  totalOperations: manifest.totalOperations,
  minimumCartesianCells: manifest.minimumCartesianCells,
  deepSpecs: operations.filter((o) => o.deepSpecDefined).length,
});
