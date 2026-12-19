import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircleOutlined, DownloadOutlined, EyeOutlined, FilePdfOutlined, SaveOutlined, WarningOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Segmented, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { downloadFile, generateMultiSheetXlsxBlob, generateValidPdfBlob, generateValidXlsxBlob } from '../../utils/fileExporter';
import { accountingDepthApi, generalLedgerApi } from '../../api/endpoints';
import {
  buildVietnameseFinancialStatements,
  type BalanceSheetLine,
  type CashFlowLine,
  type IncomeStatementLine,
  type LedgerEntryInput,
  type DepositTerm,
  type TrialBalanceRow,
} from './financialStatementsRules.mts';

const formatMoney = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const vietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function currentYearRange() {
  const today = vietnamToday();
  const y = today.slice(0, 4);
  return { from: `${y}-01-01`, to: today };
}

function currentQuarterRange() {
  const today = vietnamToday();
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
  const start = `${y}-${String(qStartMonth).padStart(2, '0')}-01`;
  return { from: start, to: today };
}

function currentMonthRange() {
  const today = vietnamToday();
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

type StatementTab = 'b01' | 'b02' | 'b03' | 'b09' | 'trial';

interface DrillDownTarget {
  title: string;
  code: string;
  accountsSpec: string;
  scopeMode: 'cumulative' | 'period';
}

function parseAccountPrefixes(spec: string): string[] {
  const matches = String(spec || '').match(/\b\d{3,6}\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Báo cáo tài chính đối chiếu Thông tư (TT 133/2016, TT 99/2025, TT 200):
 * - B01-DN: Bảng cân đối kế toán (tự kiểm tra Tài sản [270] = Nguồn vốn [440])
 * - B02-DN: Báo cáo kết quả hoạt động kinh doanh (loại trừ bút toán kết chuyển 911)
 * - B03-DN: Báo cáo lưu chuyển tiền tệ phương pháp trực tiếp (đối chiếu TK 111 và 112)
 * - Bảng cân đối phát sinh tài khoản (Đầu kỳ, Phát sinh, Cuối kỳ)
 */
export const FinancialStatementsPanel: React.FC<{
  entries: LedgerEntryInput[];
  accountingRegime?: string;
}> = ({ entries, accountingRegime }) => {
  const initialRange = useMemo(() => currentYearRange(), []);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [activeTab, setActiveTab] = useState<StatementTab>('b01');
  const [drillTarget, setDrillTarget] = useState<DrillDownTarget | null>(null);
  const [b09Notes, setB09Notes] = useState<Record<string, string>>({});
  const [b09SavedNotes, setB09SavedNotes] = useState<Record<string, string>>({});
  const [b09Version, setB09Version] = useState<number>(0);
  const [b09Saving, setB09Saving] = useState(false);

  const reportYear = (toDate || fromDate || vietnamToday()).slice(0, 4);

  const B09_QUALITATIVE_FIELDS = useMemo(() => [
    { key: 'I_01_ownership', label: 'I.1 Hình thức sở hữu vốn và lĩnh vực kinh doanh chính', placeholder: 'Công ty cổ phần / TNHH, lĩnh vực cung cấp dịch vụ công nghệ, phần mềm...' },
    { key: 'II_01_period', label: 'II.1 Kỳ kế toán và đơn vị tiền tệ sử dụng trong kế toán', placeholder: 'Năm tài chính bắt đầu từ 01/01 đến 31/12; đơn vị tiền tệ là Đồng Việt Nam (VND).' },
    { key: 'III_01_policy', label: 'III.1 Chuẩn mực và chế độ kế toán áp dụng, nguyên tắc ghi nhận doanh thu và chi phí', placeholder: 'Áp dụng chế độ kế toán doanh nghiệp Việt Nam; khấu hao đường thẳng; tồn kho bình quân gia quyền.' },
    { key: 'VI_01_contingent', label: 'VI.1 Nợ tiềm tàng, khoản cam kết và nghĩa vụ bảo hành', placeholder: 'Ghi rõ nếu không phát sinh nợ tiềm tàng trọng yếu tại ngày kết thúc kỳ báo cáo.' },
    { key: 'VII_01_subsequent', label: 'VII.1 Sự kiện phát sinh sau ngày kết thúc kỳ kế toán năm', placeholder: 'Ghi rõ các sự kiện trọng yếu phát sinh sau ngày khóa sổ (hoặc xác nhận không có).' },
    { key: 'VIII_01_related', label: 'VIII.1 Giao dịch với các bên liên quan và thông tin bổ sung khác', placeholder: 'Thuyết minh giao dịch với cổ đông sáng lập, người quản lý chủ chốt hoặc công ty liên kết.' },
  ], []);

  useEffect(() => {
    let active = true;
    generalLedgerApi.getB09Notes(reportYear)
      .then(({ data }) => {
        if (!active) return;
        const loaded = data?.fields || {};
        setB09Notes(loaded);
        setB09SavedNotes(loaded);
        setB09Version(Number(data?.version || 0));
      })
      .catch(() => {
        if (!active) return;
        setB09Notes({});
        setB09SavedNotes({});
        setB09Version(0);
      });
    return () => { active = false; };
  }, [reportYear]);

  const b09Dirty = useMemo(
    () => B09_QUALITATIVE_FIELDS.some((f) => String(b09Notes[f.key] || '').trim() !== String(b09SavedNotes[f.key] || '').trim()),
    [b09Notes, b09SavedNotes, B09_QUALITATIVE_FIELDS],
  );

  const b09MissingCount = useMemo(
    () => B09_QUALITATIVE_FIELDS.filter((f) => !String(b09Notes[f.key] || '').trim()).length,
    [b09Notes, B09_QUALITATIVE_FIELDS],
  );

  const saveB09QualitativeNotes = async () => {
    setB09Saving(true);
    try {
      const { data } = await generalLedgerApi.saveB09Notes({
        year: reportYear,
        version: b09Version,
        fields: b09Notes,
      });
      setB09Version(Number(data.version || 0));
      setB09SavedNotes(data.fields || b09Notes);
      message.success(`Đã lưu Thuyết minh B09-DN năm ${reportYear}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được Thuyết minh B09-DN.');
    } finally {
      setB09Saving(false);
    }
  };

  const regimeLabel = accountingRegime === 'TT99' || accountingRegime === 'TT99_2025'
    ? 'Thông tư 99/2025/TT-BTC'
    : accountingRegime === 'TT200'
      ? 'Thông tư 200/2014/TT-BTC'
      : accountingRegime === 'TT133' ? 'Thông tư 133/2016/TT-BTC' : accountingRegime || 'Chưa cấu hình';

  const [depositTerms, setDepositTerms] = useState<DepositTerm[] | null>(null);
  const [termError, setTermError] = useState(false);
  useEffect(() => {
    let active = true;
    setTermError(false);
    setDepositTerms(null);
    const modules = new Set(entries.map(entry => entry.sourceModule));
    const requests = [];
    if (modules.has('term_deposit_1281')) requests.push(accountingDepthApi.listTermDeposits());
    if (modules.has('deposits_escrow')) requests.push(accountingDepthApi.listDepositsEscrow());
    Promise.all(requests).then(results => {
      if (active) setDepositTerms(results.flatMap(result => result.data.data));
    }).catch(() => { if (active) setTermError(true); });
    return () => { active = false; };
  }, [entries]);

  const missingTerms = useMemo(() => {
    const known = new Set(depositTerms?.filter(term => term.dueDate || term.maturityDate).map(term => term.key));
    return entries.some(entry => entry.entryDate <= toDate && !entry.reversed
      && !known.has(String(entry.sourceReference || '').split(':')[0])
      && [entry.debitAccount, entry.creditAccount, ...(entry.lines || []).map(line => line.account)]
        .some(account => /^(128|244|344)/.test(String(account || '').replace(/^TK\s*/i, ''))))
      || depositTerms?.some(term => term.events?.some(event => event.action === 'rollover' && event.date >= fromDate && !event.previousMaturityDate));
  }, [entries, depositTerms, fromDate, toDate]);

  const bundle = useMemo(
    () => buildVietnameseFinancialStatements({ glEntries: entries, depositTerms: depositTerms ?? [], fromDate, toDate }),
    [entries, depositTerms, fromDate, toDate],
  );

  // Build statutory B09-DN Footnotes from live ledger bundle
  const b09Sections = useMemo(() => {
    const byAccPrefix = (prefixes: string[]) =>
      bundle.trialBalance.filter((r) => prefixes.some((p) => String(r.account || '').startsWith(p)));
    const mapAccounts = (rows: TrialBalanceRow[]) =>
      rows.map((r) => ({
        key: r.account,
        item: `TK ${r.account}`,
        opening: r.openingDebit - r.openingCredit,
        periodDr: r.periodDebit,
        periodCr: r.periodCredit,
        closing: r.closingDebit - r.closingCredit,
        accounts: r.account,
      }));
    return [
      {
        id: 'sec1',
        title: 'I. Chính sách kế toán và kỳ lập báo cáo',
        description: `Chế độ kế toán áp dụng: ${regimeLabel}. Kỳ báo cáo từ ${fromDate} đến ${toDate}. Đơn vị tiền tệ ghi sổ: Đồng Việt Nam (VND). Tổng số bút toán đã ghi sổ cái: ${bundle.postedEntryCount}.`,
        rows: [],
      },
      {
        id: 'sec2',
        title: 'II. Tiền và các khoản tương đương tiền (TK 111, 112, 113)',
        description: `Tổng tiền cuối kỳ: ${formatMoney(bundle.b03Summary.closingCash)} (đối chiếu B03-DN [70]: ${bundle.b03Summary.cashReconciled ? 'Khớp Sổ Cái' : 'Có chênh lệch'}).`,
        rows: mapAccounts(byAccPrefix(['111', '112', '113'])),
      },
      {
        id: 'sec3',
        title: 'III. Phải thu khách hàng, Tồn kho, Trả trước và TSCĐ (TK 131, 133, 15x, 211, 214, 242)',
        description: 'Chi tiết biến động tài sản ngắn hạn và dài hạn từ đầu kỳ đến cuối kỳ.',
        rows: mapAccounts(byAccPrefix(['131', '133', '138', '141', '152', '153', '155', '156', '211', '213', '214', '241', '242'])),
      },
      {
        id: 'sec4',
        title: 'IV. Nợ phải trả, Thuế và Vốn chủ sở hữu (TK 331, 333, 334, 338, 341, 411, 421)',
        description: 'Số dư âm thể hiện số dư Có (nguồn vốn / nợ phải trả).',
        rows: mapAccounts(byAccPrefix(['331', '333', '334', '335', '338', '341', '411', '421'])),
      },
      {
        id: 'sec5',
        title: 'V. Chi tiết Doanh thu, Giá vốn và Chi phí (TK 511, 515, 632, 641, 642, 711, 811, 821)',
        description: `Doanh thu thuần: ${formatMoney(bundle.b02Summary.netRevenue)} - Lợi nhuận trước thuế: ${formatMoney(bundle.b02Summary.profitBeforeTax)} - Lợi nhuận sau thuế: ${formatMoney(bundle.b02Summary.profitAfterTax)}.`,
        rows: mapAccounts(byAccPrefix(['511', '515', '521', '632', '635', '641', '642', '711', '811', '821'])),
      },
    ];
  }, [bundle, fromDate, toDate, regimeLabel]);

  const drillRows = useMemo(() => {
    if (!drillTarget) return [];
    const prefixes = parseAccountPrefixes(drillTarget.accountsSpec);
    if (!prefixes.length) return [];
    const out: Array<{ key: string; entryDate: string; voucherCode: string; description: string; account: string; debit: number; credit: number }> = [];
    let idx = 0;
    for (const entry of entries || []) {
      if (entry.status && entry.status !== 'Đã ghi sổ cái') continue;
      const d = String(entry.entryDate || '').slice(0, 10);
      if (!d) continue;
      if (drillTarget.scopeMode === 'period') {
        if (d < fromDate || d > toDate) continue;
      } else if (d > toDate) {
        continue;
      }
      const lines = Array.isArray(entry.lines) && entry.lines.length > 0
        ? entry.lines
        : [
          ...(entry.debitAccount ? [{ account: entry.debitAccount, debit: Number(entry.amount || 0), credit: 0 }] : []),
          ...(entry.creditAccount ? [{ account: entry.creditAccount, debit: 0, credit: Number(entry.amount || 0) }] : []),
        ];
      for (const l of lines) {
        const acc = String(l.account || '').replace(/^TK\s*/i, '').trim();
        if (!prefixes.some((p) => acc.startsWith(p))) continue;
        idx += 1;
        out.push({
          key: `${entry.key || entry.voucherCode || 'gl'}-${idx}`,
          entryDate: d,
          voucherCode: String(entry.voucherCode || entry.key || ''),
          description: String(entry.description || ''),
          account: acc,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
        });
      }
    }
    return out.sort((a, b) => b.entryDate.localeCompare(a.entryDate));
  }, [drillTarget, entries, fromDate, toDate]);

  const applyPreset = (preset: 'month' | 'quarter' | 'year') => {
    const r = preset === 'month' ? currentMonthRange() : preset === 'quarter' ? currentQuarterRange() : currentYearRange();
    setFromDate(r.from);
    setToDate(r.to);
  };

  const exportCurrentExcel = () => {
    if (activeTab === 'b01') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Số đầu kỳ (VNĐ)', 'Số cuối kỳ (VNĐ)'];
      const rows = bundle.b01.map((line) => [line.code, line.name, line.accounts, line.opening, line.closing]);
      downloadFile(`B01-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Bảng cân đối kế toán B01-DN (Excel).');
      return;
    }
    if (activeTab === 'b02') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Kỳ báo cáo (VNĐ)', 'Kỳ trước (VNĐ)'];
      const rows = bundle.b02.map((line) => [line.code, line.name, line.accounts, line.amount, line.priorAmount ?? 0]);
      downloadFile(`B02-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Báo cáo kết quả hoạt động kinh doanh B02-DN (Excel).');
      return;
    }
    if (activeTab === 'b03') {
      const headers = ['Mã số', 'Chỉ tiêu', 'Kỳ báo cáo (VNĐ)', 'Kỳ trước (VNĐ)'];
      const rows = bundle.b03.map((line) => [line.code, line.name, line.amount, line.priorAmount ?? 0]);
      downloadFile(`B03-DN-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Báo cáo lưu chuyển tiền tệ B03-DN (Excel).');
      return;
    }
    if (activeTab === 'b09') {
      const headers = ['Mục thuyết minh', 'Tài khoản / Chỉ tiêu', 'Đầu kỳ (VNĐ)', 'Phát sinh Nợ (VNĐ)', 'Phát sinh Có (VNĐ)', 'Cuối kỳ (VNĐ)'];
      const rows: any[][] = [];
      for (const sec of b09Sections) {
        rows.push([sec.title, sec.description, '', '', '', '']);
        for (const r of sec.rows) {
          rows.push(['', r.item, r.opening, r.periodDr, r.periodCr, r.closing]);
        }
      }
      downloadFile(`B09-DN-Thuyet-minh-BCTC-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
      message.success('Đã xuất Thuyết minh Báo cáo tài chính B09-DN (Excel).');
      return;
    }
    const headers = ['Tài khoản', 'Đầu kỳ Nợ', 'Đầu kỳ Có', 'Phát sinh Nợ', 'Phát sinh Có', 'Cuối kỳ Nợ', 'Cuối kỳ Có'];
    const rows = bundle.trialBalance.map((row) => [
      row.account,
      row.openingDebit,
      row.openingCredit,
      row.periodDebit,
      row.periodCredit,
      row.closingDebit,
      row.closingCredit,
    ]);
    downloadFile(`bang-can-doi-phat-sinh-${fromDate}-${toDate}.xlsx`, generateValidXlsxBlob([headers, ...rows]));
    message.success('Đã xuất Bảng cân đối phát sinh tài khoản (Excel).');
  };

  const exportCurrentPdf = () => {
    const subtitle = `Che do ke toan: ${regimeLabel} | Ky bao cao: ${fromDate} den ${toDate} | So but toan: ${bundle.postedEntryCount}`;
    if (activeTab === 'b01') {
      const lines = [
        `Kiem tra can doi: Tai san [270] = ${formatMoney(bundle.b01Summary.totalAssetsClosing)} | Nguon von [440] = ${formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesClosing)} (${bundle.b01Summary.balanced ? 'CAN DOI' : `LECH ${formatMoney(bundle.b01Summary.diffClosing)}`})`,
        '---',
        ...bundle.b01.map((l) => `[${l.code}] ${l.name} | Dau ky: ${formatMoney(l.opening)} | Cuoi ky: ${formatMoney(l.closing)}`),
      ];
      downloadFile(`B01-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BANG CAN DOI KE TOAN (MAU B01-DN)', subtitle, lines));
      message.success('Đã xuất Bảng cân đối kế toán B01-DN (PDF).');
      return;
    }
    if (activeTab === 'b02') {
      const lines = [
        `Doanh thu thuan: ${formatMoney(bundle.b02Summary.netRevenue)} | Loi nhuan gop: ${formatMoney(bundle.b02Summary.grossProfit)} | LN sau thue: ${formatMoney(bundle.b02Summary.profitAfterTax)}`,
        '---',
        ...bundle.b02.map((l) => `[${l.code}] ${l.name} | Ky bao cao: ${formatMoney(l.amount)}`),
      ];
      downloadFile(`B02-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BAO CAO KET QUA HOAT DONG KINH DOANH (MAU B02-DN)', subtitle, lines));
      message.success('Đã xuất Báo cáo kết quả kinh doanh B02-DN (PDF).');
      return;
    }
    if (activeTab === 'b03') {
      const lines = [
        `Doi chieu tien cuoi ky: B03 [70] = ${formatMoney(bundle.b03Summary.closingCash)} | So cai TK 111+112 = ${formatMoney(bundle.b03Summary.glClosingCash)} (${bundle.b03Summary.cashReconciled ? 'KHOP' : 'CAN KIEM TRA'})`,
        '---',
        ...bundle.b03.map((l) => `[${l.code}] ${l.name} | So tien: ${formatMoney(l.amount)}`),
      ];
      downloadFile(`B03-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BAO CAO LUU CHUYEN TIEN TE TRUC TIEP (MAU B03-DN)', subtitle, lines));
      message.success('Đã xuất Báo cáo lưu chuyển tiền tệ B03-DN (PDF).');
      return;
    }
    if (activeTab === 'b09') {
      const lines: string[] = [];
      for (const sec of b09Sections) {
        lines.push(sec.title);
        lines.push(sec.description);
        for (const r of sec.rows) {
          lines.push(`  - ${r.item}: Dau ky ${formatMoney(r.opening)} | PS No ${formatMoney(r.periodDr)} | PS Co ${formatMoney(r.periodCr)} | Cuoi ky ${formatMoney(r.closing)}`);
        }
        lines.push('---');
      }
      downloadFile(`B09-DN-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('THUYET MINH BAO CAO TAI CHINH (MAU B09-DN)', subtitle, lines));
      message.success('Đã xuất Thuyết minh BCTC B09-DN (PDF).');
      return;
    }
    const lines = [
      `Tong cong phat sinh: No ${formatMoney(bundle.trialTotals.periodDebit)} | Co ${formatMoney(bundle.trialTotals.periodCredit)} (${bundle.trialTotals.balanced ? 'CAN DOI' : 'LECH'})`,
      '---',
      ...bundle.trialBalance.map(
        (r) =>
          `TK ${r.account} | DK No ${formatMoney(r.openingDebit)} Co ${formatMoney(r.openingCredit)} | PS No ${formatMoney(r.periodDebit)} Co ${formatMoney(r.periodCredit)} | CK No ${formatMoney(r.closingDebit)} Co ${formatMoney(r.closingCredit)}`,
      ),
    ];
    downloadFile(`bang-can-doi-phat-sinh-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BANG CAN DOI PHAT SINH TAI KHOAN', subtitle, lines));
    message.success('Đã xuất Bảng cân đối phát sinh tài khoản (PDF).');
  };

  const b09CrossChecks = useMemo(() => {
    const checks = [
      { label: 'B01 Tài sản [270] = Nguồn vốn [440]', matched: bundle.b01Summary.balanced },
      { label: 'B03 Tiền cuối kỳ [70] = Sổ Cái 111+112', matched: bundle.b03Summary.cashReconciled },
      { label: 'Cân đối phát sinh Nợ = Có', matched: bundle.trialTotals.balanced },
    ];
    return {
      total: checks.length,
      matchedCount: checks.filter((c) => c.matched).length,
      mismatchCount: checks.filter((c) => !c.matched).length,
      checks,
    };
  }, [bundle]);

  const exportFullBundleExcel = () => {
    const b09Rows: Array<Array<string | number | boolean | null>> = [
      ['Mục thuyết minh', 'Tài khoản / Nội dung', 'Đầu kỳ (VNĐ)', 'Phát sinh Nợ (VNĐ)', 'Phát sinh Có (VNĐ)', 'Cuối kỳ (VNĐ)'],
    ];
    for (const f of B09_QUALITATIVE_FIELDS) {
      b09Rows.push([f.label, b09Notes[f.key] || '(Chưa điền)', '', '', '', '']);
    }
    for (const sec of b09Sections) {
      b09Rows.push([sec.title, sec.description, '', '', '', '']);
      for (const r of sec.rows) {
        b09Rows.push(['', r.item, r.opening, r.periodDr, r.periodCr, r.closing]);
      }
    }
    const blob = generateMultiSheetXlsxBlob([
      {
        name: 'B01-DN Can doi KT',
        rows: [
          ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Số cuối kỳ (VNĐ)', 'Số đầu năm (VNĐ)'],
          ...bundle.b01.map((l) => [l.code, l.name, l.accounts || '', l.closing, l.opening]),
        ],
      },
      {
        name: 'B02-DN Ket qua KD',
        rows: [
          ['Mã số', 'Chỉ tiêu', 'Tài khoản', 'Kỳ này (VNĐ)', 'Kỳ trước (VNĐ)'],
          ...bundle.b02.map((l) => [l.code, l.name, l.accounts || '', l.amount, l.priorAmount ?? 0]),
        ],
      },
      {
        name: 'B03-DN Luu chuyen TT',
        rows: [
          ['Mã số', 'Chỉ tiêu', 'Kỳ báo cáo (VNĐ)', 'Kỳ trước (VNĐ)'],
          ...bundle.b03.map((l) => [l.code, l.name, l.amount, l.priorAmount ?? 0]),
        ],
      },
      {
        name: 'B09-DN Thuyet minh',
        rows: b09Rows,
      },
      {
        name: 'F01-DN Can doi PS',
        rows: [
          ['Tài khoản', 'Đầu kỳ Nợ', 'Đầu kỳ Có', 'Phát sinh Nợ', 'Phát sinh Có', 'Cuối kỳ Nợ', 'Cuối kỳ Có'],
          ...bundle.trialBalance.map((r) => [r.account, r.openingDebit, r.openingCredit, r.periodDebit, r.periodCredit, r.closingDebit, r.closingCredit]),
        ],
      },
    ]);
    downloadFile(`Bo-BCTC-Day-Du-${fromDate}-${toDate}.xlsx`, blob);
    message.success('Đã xuất trọn bộ Báo cáo Tài chính (5 sheet Excel: B01, B02, B03, B09, F01).');
  };

  const exportFullBundlePdf = () => {
    const subtitle = `Che do ke toan: ${regimeLabel} | Ky bao cao: ${fromDate} den ${toDate} | So but toan: ${bundle.postedEntryCount}`;
    const lines: string[] = [
      'PHAN 1: BANG CAN DOI KE TOAN (MAU B01-DN)',
      `Tai san [270] = ${formatMoney(bundle.b01Summary.totalAssetsClosing)} | Nguon von [440] = ${formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesClosing)} (${bundle.b01Summary.balanced ? 'CAN DOI' : 'LECH'})`,
      ...bundle.b01.map((l) => `[${l.code}] ${l.name} | Dau ky: ${formatMoney(l.opening)} | Cuoi ky: ${formatMoney(l.closing)}`),
      '---',
      'PHAN 2: BAO CAO KET QUA HOAT DONG KINH DOANH (MAU B02-DN)',
      ...bundle.b02.map((l) => `[${l.code}] ${l.name} | Ky bao cao: ${formatMoney(l.amount)}`),
      '---',
      'PHAN 3: BAO CAO LUU CHUYEN TIEN TE TRUC TIEP (MAU B03-DN)',
      ...bundle.b03.map((l) => `[${l.code}] ${l.name} | So tien: ${formatMoney(l.amount)}`),
      '---',
      'PHAN 4: THUYET MINH BAO CAO TAI CHINH (MAU B09-DN)',
      ...B09_QUALITATIVE_FIELDS.map((f) => `${f.label}: ${b09Notes[f.key] || 'Chua dien'}`),
      ...b09Sections.flatMap((sec) => [sec.title, sec.description]),
      '---',
      'PHAN 5: BANG CAN DOI PHAT SINH TAI KHOAN (MAU F01-DN)',
      ...bundle.trialBalance.map((r) => `TK ${r.account} | PS No ${formatMoney(r.periodDebit)} Co ${formatMoney(r.periodCredit)} | CK No ${formatMoney(r.closingDebit)} Co ${formatMoney(r.closingCredit)}`),
    ];
    downloadFile(`Bo-BCTC-Day-Du-${fromDate}-${toDate}.pdf`, generateValidPdfBlob('BO BAO CAO TAI CHINH DAY DU (B01 - B02 - B03 - B09 - F01)', subtitle, lines));
    message.success('Đã xuất trọn bộ Báo cáo Tài chính (PDF gộp 5 báo cáo).');
  };

  if (termError) return <div role="alert">Không tải được kỳ hạn tiền gửi và ký quỹ. Vui lòng tải lại báo cáo.</div>;
  if (!depositTerms) return <div role="status">Đang đối chiếu kỳ hạn tiền gửi và ký quỹ...</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ fontSize: 15.5, color: 'var(--text-primary, #0F172A)' }}>Báo cáo tài chính đối chiếu ({regimeLabel})</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
              {missingTerms && <div role="alert">Thiếu kỳ hạn hoặc lịch sử tái tục. Kiểm tra lại các khoản tạm xếp TK 128, 344 ngắn hạn và TK 244 dài hạn.</div>}
              Tổng hợp trực tiếp từ {bundle.postedEntryCount} bút toán đã ghi Sổ Cái trong kỳ. Cần kế toán trưởng đối chiếu số dư và thuyết minh trước khi nộp HTKK.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<DownloadOutlined />} onClick={exportCurrentExcel}>Xuất Excel tab này</Button>
            <Button icon={<FilePdfOutlined />} onClick={exportCurrentPdf}>Xuất PDF tab này</Button>
            <Button icon={<DownloadOutlined />} onClick={exportFullBundleExcel}>Bộ BCTC Excel</Button>
            <Button
              type="primary"
              icon={<FilePdfOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={exportFullBundlePdf}
            >
              Bộ BCTC PDF
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Từ ngày:</span>
            <Input type="date" value={fromDate} style={{ width: 155 }} onChange={(e) => setFromDate(e.target.value || initialRange.from)} />
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đến ngày:</span>
            <Input type="date" value={toDate} style={{ width: 155 }} onChange={(e) => setToDate(e.target.value || initialRange.to)} />
            <Button onClick={() => applyPreset('month')}>Tháng này</Button>
            <Button onClick={() => applyPreset('quarter')}>Quý này</Button>
            <Button onClick={() => applyPreset('year')}>Từ đầu năm</Button>
          </div>
          <Segmented
            value={activeTab}
            onChange={(val) => setActiveTab(val as StatementTab)}
            options={[
              { value: 'b01', label: 'B01-DN Cân đối kế toán' },
              { value: 'b02', label: 'B02-DN Kết quả kinh doanh' },
              { value: 'b03', label: 'B03-DN Lưu chuyển tiền tệ' },
              { value: 'b09', label: 'B09-DN Thuyết minh' },
              { value: 'trial', label: 'Cân đối phát sinh TK' },
            ]}
          />
        </div>
      </div>

      {activeTab === 'b01' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng Tài sản [270] cuối kỳ</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b01Summary.totalAssetsClosing)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tổng Nguồn vốn [440] cuối kỳ</div>
              <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(bundle.b01Summary.totalEquityAndLiabilitiesClosing)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Kiểm tra cân đối Kế toán</div>
              <div style={{ marginTop: 6 }}>
                <Tag color={bundle.b01Summary.balanced ? 'success' : 'error'}>
                  {bundle.b01Summary.balanced ? (
                    <span><CheckCircleOutlined /> Tài sản [270] = Nguồn vốn [440]</span>
                  ) : (
                    <span><WarningOutlined /> Lệch {formatMoney(bundle.b01Summary.diffClosing)}</span>
                  )}
                </Tag>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                {bundle.b01Summary.balanced
                  ? 'Bảng cân đối kế toán cân bằng.'
                  : 'Kiểm tra lại bút toán số dư đầu kỳ hoặc các tài khoản ngoài danh mục chuẩn.'}
              </div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              dataSource={bundle.b01}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Bảng cân đối kế toán',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: BalanceSheetLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : row.isSection ? '#0F172A' : '#334155' }}>
                      {val}
                    </span>
                  ),
                },
                { title: 'Tài khoản tổng hợp', dataIndex: 'accounts', key: 'accounts', width: 170, render: (v: string) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{v || '-'}</span> },
                { title: 'Số đầu kỳ', dataIndex: 'opening', key: 'opening', width: 165, render: (v: number) => <span>{formatMoney(v)}</span> },
                { title: 'Số cuối kỳ', dataIndex: 'closing', key: 'closing', width: 165, render: (v: number, row: BalanceSheetLine) => <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{formatMoney(v)}</span> },
                {
                  title: 'Chi tiết',
                  key: 'drill',
                  width: 96,
                  render: (_: unknown, row: BalanceSheetLine) => parseAccountPrefixes(row.accounts).length > 0 ? (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => setDrillTarget({ title: `[${row.code}] ${row.name}`, code: row.code, accountsSpec: row.accounts, scopeMode: 'cumulative' })}
                    >
                      Sổ
                    </Button>
                  ) : null,
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'b02' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Doanh thu thuần [10]</div>
              <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b02Summary.netRevenue)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lợi nhuận gộp [20]</div>
              <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(bundle.b02Summary.grossProfit)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lợi nhuận trước thuế [50]</div>
              <div style={{ fontSize: 20, color: bundle.b02Summary.profitBeforeTax >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b02Summary.profitBeforeTax)}
              </div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lợi nhuận sau thuế [60]</div>
              <div style={{ fontSize: 20, color: bundle.b02Summary.profitAfterTax >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b02Summary.profitAfterTax)}
              </div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              dataSource={bundle.b02}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Kết quả hoạt động kinh doanh',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: IncomeStatementLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{val}</span>
                  ),
                },
                { title: 'Tài khoản nguồn', dataIndex: 'accounts', key: 'accounts', width: 170, render: (v: string) => <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{v || '-'}</span> },
                {
                  title: 'Kỳ báo cáo',
                  dataIndex: 'amount',
                  key: 'amount',
                  width: 165,
                  render: (v: number, row: IncomeStatementLine) => (
                    <span style={{ color: row.isTotal ? (v >= 0 ? '#009688' : '#DC2626') : '#0F172A' }}>
                      {formatMoney(v)}
                    </span>
                  ),
                },
                {
                  title: 'Kỳ trước',
                  dataIndex: 'priorAmount',
                  key: 'priorAmount',
                  width: 165,
                  render: (v: number = 0) => <span style={{ color: 'var(--text-muted, #64748B)' }}>{formatMoney(v)}</span>,
                },
                {
                  title: 'Chi tiết',
                  key: 'drill',
                  width: 96,
                  render: (_: unknown, row: IncomeStatementLine) => parseAccountPrefixes(row.accounts).length > 0 ? (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => setDrillTarget({ title: `[${row.code}] ${row.name}`, code: row.code, accountsSpec: row.accounts, scopeMode: 'period' })}
                    >
                      Sổ
                    </Button>
                  ) : null,
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'b03' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type={bundle.b03Summary.cashReconciled ? 'success' : 'warning'}
            showIcon
            message={
              bundle.b03Summary.cashReconciled
                ? `Tiền cuối kỳ B03-DN [70] (${formatMoney(bundle.b03Summary.closingCash)}) khớp hoàn toàn với Sổ cái TK 111, 112 và 113.`
                : `Chênh lệch đối chiếu dòng tiền: B03 [70] = ${formatMoney(bundle.b03Summary.closingCash)} so với Sổ cái TK 111, 112 và 113 = ${formatMoney(bundle.b03Summary.glClosingCash)}.`
            }
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lưu chuyển tiền kinh doanh [20]</div>
              <div style={{ fontSize: 19, color: bundle.b03Summary.operatingCashFlow >= 0 ? '#16A34A' : '#DC2626', marginTop: 4 }}>
                {formatMoney(bundle.b03Summary.operatingCashFlow)}
              </div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lưu chuyển tiền đầu tư [30]</div>
              <div style={{ fontSize: 19, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(bundle.b03Summary.investingCashFlow)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Lưu chuyển tiền tài chính [40]</div>
              <div style={{ fontSize: 19, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(bundle.b03Summary.financingCashFlow)}</div>
            </div>
            <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Tiền cuối kỳ [70]</div>
              <div style={{ fontSize: 19, color: '#009688', marginTop: 4 }}>{formatMoney(bundle.b03Summary.closingCash)}</div>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              dataSource={bundle.b03}
              rowKey="code"
              pagination={false}
              columns={[
                { title: 'Mã số', dataIndex: 'code', key: 'code', width: 90 },
                {
                  title: 'Chỉ tiêu Lưu chuyển tiền tệ (Phương pháp trực tiếp)',
                  dataIndex: 'name',
                  key: 'name',
                  render: (val: string, row: CashFlowLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : '#0F172A' }}>{val}</span>
                  ),
                },
                {
                  title: 'Số tiền kỳ báo cáo',
                  dataIndex: 'amount',
                  key: 'amount',
                  width: 165,
                  render: (v: number, row: CashFlowLine) => (
                    <span style={{ color: row.isTotal ? '#009688' : v < 0 ? '#DC2626' : '#0F172A' }}>
                      {formatMoney(v)}
                    </span>
                  ),
                },
                {
                  title: 'Kỳ trước',
                  dataIndex: 'priorAmount',
                  key: 'priorAmount',
                  width: 165,
                  render: (v: number = 0) => <span style={{ color: 'var(--text-muted, #64748B)' }}>{formatMoney(v)}</span>,
                },
                {
                  title: 'Chi tiết',
                  key: 'drill',
                  width: 96,
                  render: (_: unknown, row: CashFlowLine) => (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => setDrillTarget({ title: `[${row.code}] ${row.name}`, code: row.code, accountsSpec: '111, 112, 113', scopeMode: 'period' })}
                    >
                      Sổ
                    </Button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {activeTab === 'b09' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Thuyết minh định tính B09-DN năm {reportYear}</span>
                <Tag color="success">Khớp chéo {b09CrossChecks.matchedCount}/{b09CrossChecks.total}</Tag>
                <Tag color={b09CrossChecks.mismatchCount === 0 ? 'default' : 'error'}>Lệch {b09CrossChecks.mismatchCount}</Tag>
                <Tag color={b09MissingCount === 0 ? 'success' : 'warning'}>
                  {b09MissingCount === 0 ? 'Đã điền đủ mục bắt buộc' : `Còn ${b09MissingCount} mục thuyết minh chưa điền`}
                </Tag>
                {b09Dirty && <Tag color="processing">Có thay đổi chưa lưu</Tag>}
              </div>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                loading={b09Saving}
                onClick={() => void saveB09QualitativeNotes()}
              >
                Lưu thuyết minh B09-DN
              </Button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 12 }}>
              {B09_QUALITATIVE_FIELDS.map((field) => (
                <div key={field.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>{field.label}</span>
                  <Input.TextArea
                    rows={2}
                    value={b09Notes[field.key] || ''}
                    placeholder={field.placeholder}
                    onChange={(e: any) => setB09Notes((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </div>

          {b09Sections.map((sec) => (
            <div key={sec.id} style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>{sec.title}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>{sec.description}</div>
              {sec.rows.length > 0 && (
                <div className="transparent-table-card">
                  <KTable
                    enableExport={false}
                    rowKey="key"
                    pagination={false}
                    dataSource={sec.rows}
                    columns={[
                      { title: 'Tài khoản', dataIndex: 'item', key: 'item', width: 140 },
                      { title: 'Số đầu kỳ', dataIndex: 'opening', key: 'opening', render: (v: number) => formatMoney(v) },
                      { title: 'Phát sinh Nợ', dataIndex: 'periodDr', key: 'periodDr', render: (v: number) => formatMoney(v) },
                      { title: 'Phát sinh Có', dataIndex: 'periodCr', key: 'periodCr', render: (v: number) => formatMoney(v) },
                      { title: 'Số cuối kỳ', dataIndex: 'closing', key: 'closing', render: (v: number) => <span style={{ color: '#009688' }}>{formatMoney(v)}</span> },
                      {
                        title: 'Chi tiết',
                        key: 'drill',
                        width: 96,
                        render: (_: unknown, r: any) => (
                          <Button
                            icon={<EyeOutlined />}
                            onClick={() => setDrillTarget({ title: `${sec.title} - ${r.item}`, code: r.accounts, accountsSpec: r.accounts, scopeMode: 'cumulative' })}
                          >
                            Sổ
                          </Button>
                        ),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {activeTab === 'trial' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Tag color={bundle.trialTotals.balanced ? 'success' : 'error'}>
              {bundle.trialTotals.balanced
                ? `Cân đối Nợ - Có khớp (Phát sinh ${formatMoney(bundle.trialTotals.periodDebit)})`
                : `Phát sinh Nợ ${formatMoney(bundle.trialTotals.periodDebit)} khác Có ${formatMoney(bundle.trialTotals.periodCredit)}`}
            </Tag>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
              Cuối kỳ Nợ: {formatMoney(bundle.trialTotals.closingDebit)} - Cuối kỳ Có: {formatMoney(bundle.trialTotals.closingCredit)}
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              enableExport={false}
              dataSource={bundle.trialBalance}
              rowKey="key"
              pagination={{ pageSize: 15 }}
              locale={{ emptyText: `Chưa có bút toán đã ghi Sổ Cái đến ngày ${toDate}.` }}
              columns={[
                { title: 'Tài khoản', dataIndex: 'account', key: 'account', width: 110, render: (v: string) => <span style={{ color: '#009688' }}>{v}</span> },
                { title: 'Đầu kỳ Nợ', dataIndex: 'openingDebit', key: 'openingDebit', render: (v: number) => formatMoney(v) },
                { title: 'Đầu kỳ Có', dataIndex: 'openingCredit', key: 'openingCredit', render: (v: number) => formatMoney(v) },
                { title: 'Phát sinh Nợ', dataIndex: 'periodDebit', key: 'periodDebit', render: (v: number) => formatMoney(v) },
                { title: 'Phát sinh Có', dataIndex: 'periodCredit', key: 'periodCredit', render: (v: number) => formatMoney(v) },
                { title: 'Cuối kỳ Nợ', dataIndex: 'closingDebit', key: 'closingDebit', render: (v: number, _r: TrialBalanceRow) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(v)}</span> },
                { title: 'Cuối kỳ Có', dataIndex: 'closingCredit', key: 'closingCredit', render: (v: number, _r: TrialBalanceRow) => <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(v)}</span> },
                {
                  title: 'Chi tiết',
                  key: 'drill',
                  width: 96,
                  render: (_: unknown, row: TrialBalanceRow) => (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => setDrillTarget({ title: `Sổ chi tiết TK ${row.account}`, code: row.account, accountsSpec: row.account, scopeMode: 'period' })}
                    >
                      Sổ
                    </Button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      <Modal
        title={drillTarget ? `Chi tiết bút toán: ${drillTarget.title}` : 'Chi tiết bút toán Sổ Cái'}
        open={Boolean(drillTarget)}
        onCancel={() => setDrillTarget(null)}
        footer={null}
        width={920}
      >
        {drillTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              <span>
                Tài khoản đối chiếu: {drillTarget.accountsSpec} - Phạm vi: {drillTarget.scopeMode === 'period' ? `${fromDate} đến ${toDate}` : `Lũy kế đến ${toDate}`}
              </span>
              <span>
                {drillRows.length} dòng - Tổng Nợ {formatMoney(drillRows.reduce((s, r) => s + r.debit, 0))} - Tổng Có {formatMoney(drillRows.reduce((s, r) => s + r.credit, 0))}
              </span>
            </div>
            <div className="transparent-table-card">
              <KTable
                enableExport={false}
                rowKey="key"
                dataSource={drillRows}
                pagination={{ pageSize: 10 }}
                locale={{ emptyText: 'Không có bút toán Sổ Cái phát sinh cho chỉ tiêu này trong kỳ.' }}
                columns={[
                  { title: 'Ngày', dataIndex: 'entryDate', key: 'entryDate', width: 110 },
                  { title: 'Số chứng từ', dataIndex: 'voucherCode', key: 'voucherCode', width: 165 },
                  { title: 'TK', dataIndex: 'account', key: 'account', width: 85 },
                  { title: 'Diễn giải', dataIndex: 'description', key: 'description' },
                  { title: 'Phát sinh Nợ', dataIndex: 'debit', key: 'debit', width: 135, render: (v: number) => v ? formatMoney(v) : '-' },
                  { title: 'Phát sinh Có', dataIndex: 'credit', key: 'credit', width: 135, render: (v: number) => v ? formatMoney(v) : '-' },
                ]}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => setDrillTarget(null)}>Đóng</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
