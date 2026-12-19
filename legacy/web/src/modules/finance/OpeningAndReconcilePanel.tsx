import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, SwapOutlined } from '@ant-design/icons';
import { Alert, Button, Card, DatePicker, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import {
  financeDocumentsApi,
  financePaymentAccountsApi,
  fiscalYearsApi,
  generalLedgerApi,
  taxHubApi,
  type FinanceDocument,
  type FinancePaymentAccount,
} from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import {
  computeSubLedgerReconciliation,
  validateOpeningBalanceLines,
  type OpeningBalanceRow,
} from './accountingVoucherRules.mts';
import { ExcelMigrationBundleCard } from './TradeAndLoanDepthModals';

interface OpeningDraftRow extends OpeningBalanceRow {
  rowId: string;
}

const formatMoney = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const vietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const createRow = (account = '', debit = 0, credit = 0): OpeningDraftRow => ({
  rowId: crypto.randomUUID(),
  account,
  debit,
  credit,
});

const DEFAULT_OPENING_ACCOUNTS = [
  { value: '1111', label: '1111 - Tiền Việt Nam (Tiền mặt)' },
  { value: '1121', label: '1121 - Tiền Việt Nam (Ngân hàng)' },
  { value: '131', label: '131 - Phải thu của khách hàng' },
  { value: '1331', label: '1331 - Thuế GTGT được khấu trừ' },
  { value: '141', label: '141 - Tạm ứng nhân viên' },
  { value: '1561', label: '1561 - Hàng hóa tồn kho' },
  { value: '211', label: '211 - Tài sản cố định hữu hình' },
  { value: '214', label: '214 - Hao mòn tài sản cố định' },
  { value: '242', label: '242 - Chi phí trả trước' },
  { value: '331', label: '331 - Phải trả cho người bán' },
  { value: '33311', label: '33311 - Thuế GTGT đầu ra phải nộp' },
  { value: '334', label: '334 - Phải trả người lao động' },
  { value: '3387', label: '3387 - Doanh thu chưa thực hiện' },
  { value: '3388', label: '3388 - Phải trả hộ, phải nộp khác' },
  { value: '4111', label: '4111 - Vốn góp của chủ sở hữu' },
  { value: '4211', label: '4211 - Lợi nhuận sau thuế chưa phân phối năm trước' },
];

export const OpeningBalancesTab: React.FC<{
  chartAccounts: Array<{ code: string; name: string }>;
  onSaved: () => Promise<void> | void;
}> = ({ chartAccounts, onSaved }) => {
  const navigate = useNavigate();
  const currentYear = Number(vietnamToday().slice(0, 4)) || 2026;
  const [fiscalYear, setFiscalYear] = useState(currentYear);
  const [entryDate, setEntryDate] = useState(`${currentYear}-01-01`);
  const [rows, setRows] = useState<OpeningDraftRow[]>([
    createRow('1121', 0, 0),
    createRow('4111', 0, 0),
  ]);
  const [saving, setSaving] = useState(false);
  const [fiscalYears, setFiscalYears] = useState<any[]>([]);
  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [newFyYear, setNewFyYear] = useState(String(currentYear + 1));
  const [newFyRegime, setNewFyRegime] = useState('TT99');
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [rolloverFromYear, setRolloverFromYear] = useState(currentYear);
  const [rolloverPreview, setRolloverPreview] = useState<any>(null);
  const [rolloverLoading, setRolloverLoading] = useState(false);
  const [rolloverExecuting, setRolloverExecuting] = useState(false);

  const loadFiscalYears = async () => {
    try {
      const { data } = await fiscalYearsApi.list();
      setFiscalYears(Array.isArray(data?.data) ? data.data : []);
    } catch {
      // ignore if user lacks permission
    }
  };

  useEffect(() => {
    void loadFiscalYears();
  }, []);

  const loadRolloverPreview = async (fromY: number) => {
    setRolloverLoading(true);
    try {
      const { data } = await fiscalYearsApi.previewRollover(fromY, fromY + 1);
      setRolloverPreview(data);
    } catch (err: any) {
      setRolloverPreview(null);
      message.error(err?.response?.data?.message || 'Không tính được số dư kết chuyển năm.');
    } finally {
      setRolloverLoading(false);
    }
  };

  const handleSaveFiscalYear = async () => {
    if (!/^\d{4}$/.test(newFyYear.trim())) {
      message.error('Năm tài chính phải gồm 4 chữ số.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await fiscalYearsApi.upsert({ year: newFyYear.trim(), accountingRegime: newFyRegime });
      setFiscalYears(Array.isArray(data?.data) ? data.data : []);
      setFyModalOpen(false);
      message.success(`Đã lưu năm tài chính ${newFyYear.trim()} (${newFyRegime}).`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được năm tài chính.');
    } finally {
      setSaving(false);
    }
  };

  const handleExecuteRollover = async () => {
    if (!rolloverPreview || rolloverExecuting) return;
    setRolloverExecuting(true);
    try {
      await fiscalYearsApi.executeRollover({ fromYear: rolloverFromYear, toYear: rolloverFromYear + 1 });
      message.success(`Đã kết chuyển số dư cuối năm ${rolloverFromYear} sang đầu năm ${rolloverFromYear + 1} vào Sổ Cái.`);
      setRolloverOpen(false);
      await loadFiscalYears();
      await onSaved();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thực hiện được chuyển số dư năm tài chính.');
    } finally {
      setRolloverExecuting(false);
    }
  };

  const accountOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const def of DEFAULT_OPENING_ACCOUNTS) map.set(def.value, def.label);
    for (const acc of chartAccounts) {
      if (acc.code) map.set(acc.code, `${acc.code} - ${acc.name}`);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, label]) => ({ value, label }));
  }, [chartAccounts]);

  const check = useMemo(() => validateOpeningBalanceLines(rows, fiscalYear, entryDate), [rows, fiscalYear, entryDate]);

  const updateRow = (rowId: string, patch: Partial<OpeningDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const handleSubmit = async () => {
    if (!check.valid || !check.payload) {
      message.error(check.error || 'Bảng số dư đầu kỳ chưa hợp lệ.');
      return;
    }
    setSaving(true);
    try {
      await generalLedgerApi.createEntry(check.payload);
      message.success(`Đã ghi bút toán số dư ban đầu ${check.payload.voucherCode} vào Sổ Cái.`);
      await onSaved();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không ghi được bút toán số dư đầu kỳ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Alert
        type="info"
        showIcon
        message="Nhập số dư đầu kỳ: Tổng Nợ đầu kỳ phải bằng Tổng Có đầu kỳ trước khi ghi vào Sổ Cái. Các chi tiết ngân hàng, công nợ và tồn kho mở trực tiếp tại các phân hệ liên kết bên dưới."
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        {[
          { title: 'Số dư tài khoản ngân hàng', desc: 'Cập nhật số dư đầu kỳ từng TK ngân hàng (TK 112)', path: '/admin/finance/cash/bank/accounts' },
          { title: 'Công nợ khách hàng đầu kỳ', desc: 'Quản lý danh bạ và công nợ phải thu (TK 131)', path: '/admin/crm/customers' },
          { title: 'Công nợ nhà cung cấp đầu kỳ', desc: 'Quản lý danh bạ và công nợ phải trả (TK 331)', path: '/admin/crm/suppliers' },
          { title: 'Tồn kho vật tư, hàng hóa', desc: 'Nhập tồn kho và đơn giá vốn đầu kỳ (TK 156)', path: '/admin/finance/inventory/catalog' },
          { title: 'Tài sản cố định đầu kỳ', desc: 'Nguyên giá và hao mòn lũy kế đầu kỳ (TK 211/214)', path: '/admin/assets/depreciation' },
          { title: 'Chi phí trả trước đầu kỳ', desc: 'Số dư cần phân bổ còn lại (TK 242)', path: '/admin/finance/prepaid-expenses' },
        ].map((tile) => (
          <Card key={tile.path} style={{ borderRadius: 8 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', marginBottom: 4 }}>{tile.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 10 }}>{tile.desc}</div>
            <Button onClick={() => navigate(tile.path)}>Mở phân hệ</Button>
          </Card>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Bảng nhập số dư tài khoản đầu kỳ (ghi Sổ Cái)</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Năm tài chính</div>
            <Input
              type="number"
              value={fiscalYear}
              style={{ width: 120 }}
              onChange={(e) => {
                const yr = Number(e.target.value) || currentYear;
                setFiscalYear(yr);
                setEntryDate(`${yr}-01-01`);
              }}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Ngày mở sổ</div>
            <DatePicker value={entryDate} style={{ width: 170 }} onChange={(val) => setEntryDate(val)} />
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Tag color={check.diff === 0 && check.totalDebit > 0 ? 'success' : 'warning'}>
              Tổng Nợ {formatMoney(check.totalDebit)} - Tổng Có {formatMoney(check.totalCredit)}
              {check.diff !== 0 ? ` - Lệch ${formatMoney(Math.abs(check.diff))}` : ''}
            </Tag>
            <Button icon={<PlusOutlined />} onClick={() => setRows((prev) => [...prev, createRow()])}>Thêm tài khoản</Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={!check.valid}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleSubmit()}
            >
              Ghi số dư đầu kỳ
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 40px', gap: 8, fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
            <span>Tài khoản kế toán</span>
            <span>Dư Nợ đầu kỳ</span>
            <span>Dư Có đầu kỳ</span>
            <span />
          </div>
          {rows.map((row) => (
            <div key={row.rowId} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 40px', gap: 8, alignItems: 'center' }}>
              <Select
                showSearch
                value={row.account || undefined}
                placeholder="Chọn tài khoản"
                options={accountOptions}
                onChange={(val) => updateRow(row.rowId, { account: String(val || '') })}
              />
              <Input
                type="number"
                min={0}
                value={row.debit}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateRow(row.rowId, { debit: val, credit: val > 0 ? 0 : row.credit });
                }}
              />
              <Input
                type="number"
                min={0}
                value={row.credit}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  updateRow(row.rowId, { credit: val, debit: val > 0 ? 0 : row.debit });
                }}
              />
              <Button
                icon={<DeleteOutlined />}
                aria-label="Xóa dòng"
                onClick={() => setRows((prev) => (prev.length > 2 ? prev.filter((item) => item.rowId !== row.rowId) : prev))}
              />
            </div>
          ))}
        </div>

        {check.error && (
          <div style={{ fontSize: 12.5, color: '#D97706' }}>{check.error}</div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Quản lý nhiều năm tài chính và Chuyển số dư sang năm mới</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
            Thiết lập chế độ kế toán theo từng năm (TT99, TT133, TT132) và tự động kết chuyển số dư cuối năm N sang đầu năm N+1.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<PlusOutlined />} onClick={() => setFyModalOpen(true)}>Thêm năm tài chính</Button>
            <Button
              type="primary"
              icon={<SwapOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => {
                setRolloverFromYear(fiscalYear);
                setRolloverOpen(true);
                void loadRolloverPreview(fiscalYear);
              }}
            >
              Chuyển số dư sang năm mới
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="year"
            pagination={false}
            dataSource={fiscalYears}
            locale={{ emptyText: 'Chưa cấu hình danh sách năm tài chính.' }}
            columns={[
              { title: 'Năm tài chính', dataIndex: 'year', key: 'year', width: 130, render: (y: string) => `Năm ${y}` },
              { title: 'Chế độ kế toán', dataIndex: 'accountingRegime', key: 'accountingRegime', width: 140, render: (r: string) => <Tag color="cyan">{r}</Tag> },
              { title: 'Kỳ hoạt động', key: 'range', render: (_: unknown, r: any) => `${r.startDate} đến ${r.endDate}` },
              {
                title: 'Trạng thái',
                dataIndex: 'status',
                key: 'status',
                width: 150,
                render: (s: string, r: any) => (
                  <Tag color={s === 'closed' ? 'default' : 'success'}>
                    {r.rolledOverTo ? `Đã chuyển sang ${r.rolledOverTo}` : s === 'closed' ? 'Đã đóng' : 'Đang hoạt động'}
                  </Tag>
                ),
              },
              { title: 'Chứng từ mở sổ', dataIndex: 'openingVoucherCode', key: 'openingVoucherCode', width: 170, render: (v: string) => v || '-' },
            ]}
          />
        </div>
      </div>

      <ExcelMigrationBundleCard onCommitted={() => void onSaved()} />

      <Modal
        title="Thêm hoặc cập nhật năm tài chính"
        open={fyModalOpen}
        onCancel={() => !saving && setFyModalOpen(false)}
        footer={null}
        width={480}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Năm tài chính</div>
            <Input value={newFyYear} onChange={(e: any) => setNewFyYear(e.target.value)} placeholder="2027" />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Chế độ kế toán áp dụng</div>
            <Select
              value={newFyRegime}
              style={{ width: '100%' }}
              onChange={(val: string) => setNewFyRegime(val)}
              options={[
                { value: 'TT99', label: 'TT99/2025/TT-BTC (Doanh nghiệp từ 2026)' },
                { value: 'TT133', label: 'TT133/2016/TT-BTC (Doanh nghiệp nhỏ và vừa)' },
                { value: 'TT132', label: 'TT132/2018/TT-BTC (Doanh nghiệp siêu nhỏ)' },
                { value: 'TT200', label: 'TT200/2014/TT-BTC (Đối chiếu kỳ trước 2026)' },
              ]}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={saving} onClick={() => setFyModalOpen(false)}>Hủy</Button>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} loading={saving} onClick={() => void handleSaveFiscalYear()}>
              Lưu năm tài chính
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        title={`Kết chuyển số dư từ năm ${rolloverFromYear} sang năm ${rolloverFromYear + 1}`}
        open={rolloverOpen}
        onCancel={() => !rolloverExecuting && setRolloverOpen(false)}
        footer={null}
        width={760}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13 }}>Năm nguồn:</span>
            <Select
              value={rolloverFromYear}
              style={{ width: 130 }}
              onChange={(yr: number) => {
                setRolloverFromYear(Number(yr));
                void loadRolloverPreview(Number(yr));
              }}
              options={[currentYear - 1, currentYear, currentYear + 1].map((y) => ({ value: y, label: `Năm ${y}` }))}
            />
            <span style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              Chuyển sang đầu năm {rolloverFromYear + 1} ({rolloverFromYear + 1}-01-01)
            </span>
          </div>

          {rolloverPreview && (
            <>
              <Alert
                type={rolloverPreview.alreadyRolledOver ? 'warning' : rolloverPreview.balanced ? 'success' : 'warning'}
                showIcon
                message={
                  rolloverPreview.alreadyRolledOver
                    ? `Đã kết chuyển năm ${rolloverPreview.fromYear} sang ${rolloverPreview.toYear}.`
                    : rolloverPreview.balanced
                      ? `Cân đối Nợ = Có (${formatMoney(rolloverPreview.totalDebit)}) - TK 4211: ${formatMoney(rolloverPreview.retainedEarnings4211NetCredit)}.`
                      : 'Chưa cân đối để kết chuyển sang năm mới.'
                }
              />
              <div className="transparent-table-card">
                <KTable
                  rowKey="account"
                  loading={rolloverLoading}
                  pagination={{ pageSize: 10 }}
                  dataSource={rolloverPreview.lines || []}
                  columns={[
                    { title: 'Tài khoản', dataIndex: 'account', key: 'account', width: 130, render: (a: string) => `TK ${a}` },
                    { title: 'Dư Nợ đầu năm mới', dataIndex: 'debit', key: 'debit', render: (v: number) => v ? formatMoney(v) : '-' },
                    { title: 'Dư Có đầu năm mới', dataIndex: 'credit', key: 'credit', render: (v: number) => v ? formatMoney(v) : '-' },
                  ]}
                />
              </div>
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={rolloverExecuting} onClick={() => setRolloverOpen(false)}>Đóng</Button>
            <Button
              type="primary"
              loading={rolloverExecuting}
              disabled={!rolloverPreview?.balanced || rolloverPreview?.alreadyRolledOver}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => void handleExecuteRollover()}
            >
              Xác nhận chuyển số dư sang năm {rolloverFromYear + 1}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const SubLedgerReconciliationTab: React.FC<{
  glEntries: Array<{ status?: string; debitAccount?: string; creditAccount?: string; amount?: number; lines?: Array<{ account: string; debit: number; credit: number }> }>;
  glLoading?: boolean;
}> = ({ glEntries, glLoading = false }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<FinancePaymentAccount[]>([]);
  const [salesDocs, setSalesDocs] = useState<FinanceDocument[]>([]);
  const [purchaseDocs, setPurchaseDocs] = useState<FinanceDocument[]>([]);
  const [inventoryItems, setInventoryItems] = useState<Array<{ stockQty?: number; unitPrice?: number }>>([]);
  const [depreciationItems, setDepreciationItems] = useState<Array<{ netBookValue?: number }>>([]);
  const [issuedEInvoiceVatTotal, setIssuedEInvoiceVatTotal] = useState<number | null>(null);

  const loadSubLedgers = async (forceRefreshGl = false) => {
    setLoading(true);
    setIssuedEInvoiceVatTotal(null);
    try {
      const [accRes, salesRes, purchRes, einvRes] = await Promise.all([
        financePaymentAccountsApi.getAccounts(),
        financeDocumentsApi.getAll({ documentType: 'sale' }),
        financeDocumentsApi.getAll({ documentType: 'purchase' }),
        taxHubApi.getVatThreeWayReconcile(),
      ]);
      const vat = einvRes.data?.output?.portal?.vatAmount;
      if (!Number.isFinite(vat) || !Array.isArray(accRes.data?.accounts)
        || !Array.isArray(salesRes.data?.data) || !Array.isArray(purchRes.data?.data)) {
        throw new Error('Thiếu dữ liệu đối chiếu.');
      }
      await Promise.all([
        ...(forceRefreshGl ? [dataService.refreshGenericData('finance_general_ledger')] : []),
        dataService.refreshGenericData('finance_inventory'),
        dataService.refreshGenericData('asset_depreciations'),
      ]);
      setAccounts(accRes.data.accounts);
      setSalesDocs(salesRes.data.data);
      setPurchaseDocs(purchRes.data.data);
      setIssuedEInvoiceVatTotal(vat);
      setInventoryItems((dataService.getGenericData('finance_inventory') as Array<{ stockQty?: number; unitPrice?: number }>) || []);
      setDepreciationItems((dataService.getGenericData('asset_depreciations') as Array<{ netBookValue?: number }>) || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải đủ dữ liệu phân hệ để đối chiếu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubLedgers(false);
  }, []);

  const reconciliationRows = useMemo(() => {
    if (issuedEInvoiceVatTotal === null) return [];
    const cashAndBankBookBalance = accounts.reduce((sum, a) => sum + (Number((a as any).balance) || 0), 0);
    const activeSales = salesDocs.filter((d) => d.status !== 'Đã hủy');
    const activePurchases = purchaseDocs.filter((d) => d.status !== 'Đã hủy');
    const receivableSubLedger = activeSales.reduce((sum, d) => sum + (Number(d.remainingAmount) || 0), 0);
    const payableSubLedger = activePurchases.reduce((sum, d) => sum + (Number(d.remainingAmount) || 0), 0);
    const inventorySubLedger = inventoryItems.reduce((sum, i) => sum + (Number(i.stockQty) || 0) * (Number(i.unitPrice) || 0), 0);
    const fixedAssetNetBookValue = depreciationItems.reduce((sum, d) => sum + (Number(d.netBookValue) || 0), 0);

    return computeSubLedgerReconciliation({
      glEntries,
      cashAndBankBookBalance,
      receivableSubLedger,
      payableSubLedger,
      inventorySubLedger,
      vatOutputSubLedger: issuedEInvoiceVatTotal,
      fixedAssetNetBookValue,
    });
  }, [glEntries, accounts, salesDocs, purchaseDocs, inventoryItems, depreciationItems, issuedEInvoiceVatTotal]);

  const mismatchCount = reconciliationRows.filter((r) => r.status === 'mismatch').length;
  const isBusy = loading || glLoading;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Đối chiếu Sổ Cái với các sổ chi tiết phân hệ</div>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            {isBusy
              ? 'Đang tải dữ liệu Sổ Cái và các phân hệ để đối chiếu...'
              : issuedEInvoiceVatTotal === null
                ? 'Chưa đủ dữ liệu để kết luận. Vui lòng chạy đối chiếu lại.'
                : mismatchCount === 0
                ? 'Cả 6 chỉ tiêu đối chiếu đều khớp.'
                : `Phát hiện ${mismatchCount} chỉ tiêu đang chênh lệch giữa Sổ Cái và sổ chi tiết.`}
          </div>
        </div>
        <Button icon={<ReloadOutlined />} loading={isBusy} onClick={() => void loadSubLedgers(true)}>Chạy đối chiếu lại</Button>
      </div>

      <div className="transparent-table-card">
        <KTable
          dataSource={reconciliationRows}
          rowKey="key"
          loading={isBusy}
          pagination={false}
          columns={[
            {
              title: 'Chỉ tiêu đối chiếu',
              key: 'label',
              render: (_: unknown, row: any) => (
                <div>
                  <div style={{ color: 'var(--text-primary, #0F172A)' }}>{row.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{row.accounts} - {row.note}</div>
                </div>
              ),
            },
            { title: 'Sổ Cái', dataIndex: 'glBalance', key: 'glBalance', width: 160, render: (v: number) => formatMoney(v) },
            { title: 'Phân hệ', dataIndex: 'subLedgerBalance', key: 'subLedgerBalance', width: 160, render: (v: number) => formatMoney(v) },
            {
              title: 'Chênh lệch',
              dataIndex: 'diff',
              key: 'diff',
              width: 150,
              render: (v: number) => <span style={{ color: Math.abs(v) <= 1 ? '#16A34A' : '#DC2626' }}>{formatMoney(v)}</span>,
            },
            {
              title: 'Kết quả',
              dataIndex: 'status',
              key: 'status',
              width: 120,
              render: (s: string) => <Tag color={s === 'matched' ? 'success' : 'error'}>{s === 'matched' ? 'Đang khớp' : 'Có lệch'}</Tag>,
            },
            {
              title: 'Kiểm tra',
              key: 'action',
              width: 130,
              render: (_: unknown, row: any) => <Button onClick={() => navigate(row.route)}>Mở sổ chi tiết</Button>,
            },
          ]}
        />
      </div>
    </div>
  );
};
