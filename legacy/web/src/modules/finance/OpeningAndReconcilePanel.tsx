import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Input, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import {
  financeDocumentsApi,
  financePaymentAccountsApi,
  generalLedgerApi,
  type FinanceDocument,
  type FinancePaymentAccount,
} from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import {
  computeSubLedgerReconciliation,
  validateOpeningBalanceLines,
  type OpeningBalanceRow,
} from './accountingVoucherRules.mts';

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
  { value: '1111', label: '1111 · Tiền Việt Nam (Tiền mặt)' },
  { value: '1121', label: '1121 · Tiền Việt Nam (Ngân hàng)' },
  { value: '131', label: '131 · Phải thu của khách hàng' },
  { value: '1331', label: '1331 · Thuế GTGT được khấu trừ' },
  { value: '141', label: '141 · Tạm ứng nhân viên' },
  { value: '1561', label: '1561 · Hàng hóa tồn kho' },
  { value: '211', label: '211 · Tài sản cố định hữu hình' },
  { value: '214', label: '214 · Hao mòn tài sản cố định' },
  { value: '242', label: '242 · Chi phí trả trước' },
  { value: '331', label: '331 · Phải trả cho người bán' },
  { value: '33311', label: '33311 · Thuế GTGT đầu ra phải nộp' },
  { value: '334', label: '334 · Phải trả người lao động' },
  { value: '3387', label: '3387 · Doanh thu chưa thực hiện' },
  { value: '3388', label: '3388 · Phải trả hộ, phải nộp khác' },
  { value: '4111', label: '4111 · Vốn góp của chủ sở hữu' },
  { value: '4211', label: '4211 · Lợi nhuận sau thuế chưa phân phối năm trước' },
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

  const accountOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const def of DEFAULT_OPENING_ACCOUNTS) map.set(def.value, def.label);
    for (const acc of chartAccounts) {
      if (acc.code) map.set(acc.code, `${acc.code} · ${acc.name}`);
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
        message="Nhập số dư đầu kỳ chuẩn kế toán: Tổng Nợ đầu kỳ bắt buộc bằng Tổng Có đầu kỳ trước khi ghi vào Sổ Cái. Các chi tiết ngân hàng, công nợ và tồn kho mở trực tiếp tại các phân hệ liên kết bên dưới."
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
            <div style={{ fontSize: 13.5, color: '#0F172A', marginBottom: 4 }}>{tile.title}</div>
            <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{tile.desc}</div>
            <Button onClick={() => navigate(tile.path)}>Mở phân hệ</Button>
          </Card>
        ))}
      </div>

      <Card title="Bảng nhập số dư tài khoản đầu kỳ (ghi Sổ Cái)" style={{ borderRadius: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Năm tài chính</div>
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
            <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Ngày mở sổ</div>
            <Input type="date" value={entryDate} style={{ width: 170 }} onChange={(e) => setEntryDate(e.target.value)} />
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Tag color={check.diff === 0 && check.totalDebit > 0 ? 'success' : 'warning'}>
              Tổng Nợ {formatMoney(check.totalDebit)} · Tổng Có {formatMoney(check.totalCredit)}
              {check.diff !== 0 ? ` · Lệch ${formatMoney(Math.abs(check.diff))}` : ''}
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
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 40px', gap: 8, fontSize: 12, color: '#64748B' }}>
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
          <div style={{ marginTop: 12, fontSize: 12.5, color: '#D97706' }}>{check.error}</div>
        )}
      </Card>
    </div>
  );
};

export const SubLedgerReconciliationTab: React.FC<{
  glEntries: Array<{ status?: string; debitAccount?: string; creditAccount?: string; amount?: number; lines?: Array<{ account: string; debit: number; credit: number }> }>;
}> = ({ glEntries }) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<FinancePaymentAccount[]>([]);
  const [salesDocs, setSalesDocs] = useState<FinanceDocument[]>([]);
  const [purchaseDocs, setPurchaseDocs] = useState<FinanceDocument[]>([]);
  const [inventoryItems, setInventoryItems] = useState<Array<{ stockQty?: number; unitPrice?: number }>>([]);
  const [depreciationItems, setDepreciationItems] = useState<Array<{ netBookValue?: number }>>([]);

  const loadSubLedgers = async () => {
    setLoading(true);
    try {
      const [accRes, salesRes, purchRes] = await Promise.all([
        financePaymentAccountsApi.getAccounts(),
        financeDocumentsApi.getAll({ documentType: 'sale' }),
        financeDocumentsApi.getAll({ documentType: 'purchase' }),
      ]);
      setAccounts(accRes.data?.accounts || []);
      setSalesDocs(salesRes.data?.data || []);
      setPurchaseDocs(purchRes.data?.data || []);
      await Promise.allSettled([
        dataService.refreshGenericData('finance_inventory'),
        dataService.refreshGenericData('asset_depreciations'),
      ]);
      setInventoryItems((dataService.getGenericData('finance_inventory') as Array<{ stockQty?: number; unitPrice?: number }>) || []);
      setDepreciationItems((dataService.getGenericData('asset_depreciations') as Array<{ netBookValue?: number }>) || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải đủ dữ liệu phân hệ để đối chiếu.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubLedgers();
  }, []);

  const reconciliationRows = useMemo(() => {
    const cashAndBankBookBalance = accounts.reduce((sum, a) => sum + (Number((a as any).balance) || 0), 0);
    const activeSales = salesDocs.filter((d) => d.status !== 'Đã hủy');
    const activePurchases = purchaseDocs.filter((d) => d.status !== 'Đã hủy');
    const receivableSubLedger = activeSales.reduce((sum, d) => sum + (Number(d.remainingAmount) || 0), 0);
    const payableSubLedger = activePurchases.reduce((sum, d) => sum + (Number(d.remainingAmount) || 0), 0);
    const vatOutputSubLedger = activeSales.reduce((sum, d) => sum + (Number(d.vatAmount) || 0), 0);
    const inventorySubLedger = inventoryItems.reduce((sum, i) => sum + (Number(i.stockQty) || 0) * (Number(i.unitPrice) || 0), 0);
    const fixedAssetNetBookValue = depreciationItems.reduce((sum, d) => sum + (Number(d.netBookValue) || 0), 0);

    return computeSubLedgerReconciliation({
      glEntries,
      cashAndBankBookBalance,
      receivableSubLedger,
      payableSubLedger,
      inventorySubLedger,
      vatOutputSubLedger,
      fixedAssetNetBookValue,
    });
  }, [glEntries, accounts, salesDocs, purchaseDocs, inventoryItems, depreciationItems]);

  const mismatchCount = reconciliationRows.filter((r) => r.status === 'mismatch').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 15, color: '#0F172A' }}>Đối chiếu Sổ Cái với các sổ chi tiết phân hệ</div>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>
            {mismatchCount === 0
              ? 'Toàn bộ 6 chỉ tiêu sổ cái và phân hệ đang khớp.'
              : `Phát hiện ${mismatchCount} chỉ tiêu đang chênh lệch giữa Sổ Cái và sổ chi tiết (thường do chứng từ chưa ghi sổ cái hoặc chưa nhập số dư đầu kỳ).`}
          </div>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadSubLedgers()}>Chạy đối chiếu lại</Button>
      </div>

      <div className="transparent-table-card">
        <KTable
          dataSource={reconciliationRows}
          rowKey="key"
          loading={loading}
          pagination={false}
          columns={[
            {
              title: 'Chỉ tiêu đối chiếu',
              key: 'label',
              render: (_: unknown, row: any) => (
                <div>
                  <div style={{ color: '#0F172A' }}>{row.label}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{row.accounts} · {row.note}</div>
                </div>
              ),
            },
            { title: 'Số dư Sổ Cái', dataIndex: 'glBalance', key: 'glBalance', width: 160, render: (v: number) => formatMoney(v) },
            { title: 'Số dư phân hệ', dataIndex: 'subLedgerBalance', key: 'subLedgerBalance', width: 160, render: (v: number) => formatMoney(v) },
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
