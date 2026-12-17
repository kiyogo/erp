import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { accountingDepthApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { BankAccountSelect, CoaAccountSelect, DepartmentSelect, InventoryItemSelect, PartnerNameField, ProjectSelect } from './FinanceMasterSelects';

const fmtVnd = (n: unknown) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// ============================================================================
// #10 Goods in Transit (TK 151) & #12 Purchase Discount Split Calculator
// ============================================================================
export const GoodsInTransit151Panel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState<any | null>(null);
  const [receiveQty, setReceiveQty] = useState('1');
  const [receiveDate, setReceiveDate] = useState(todayIso());
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountDraft, setDiscountDraft] = useState({ netDiscountVnd: 0, vatDiscountVnd: 0, inStockQty: 1, soldQty: 0, usedQty: 0, usedAccount: '154' });
  const [discountPreview, setDiscountPreview] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    invoiceNo: '',
    invoiceDate: todayIso(),
    supplierId: '',
    supplierName: '',
    itemId: '',
    itemName: '',
    unit: 'Cái',
    quantity: 1,
    amountVnd: 0,
    vatVnd: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await accountingDepthApi.listGoodsInTransit();
      setItems(res.data?.data || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createGoodsInTransit(draft);
      message.success('Đã ghi nhận hàng đang đi đường TK 151.');
      setCreateOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu hàng đi đường TK 151.');
    } finally {
      setSaving(false);
    }
  };

  const handleReceive = async () => {
    if (!receiveTarget) return;
    setSaving(true);
    try {
      await accountingDepthApi.receiveGoodsInTransit(receiveTarget.key, {
        receiveQty: Number(receiveQty || 0),
        receiveDate,
      });
      message.success('Đã hạch toán nhập kho từ hàng đi đường (Nợ 156 / Có 151).');
      setReceiveTarget(null);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể nhập kho hàng đi đường.');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscountPreview = async () => {
    try {
      const res = await accountingDepthApi.previewPurchaseDiscountSplit({
        netDiscountVnd: discountDraft.netDiscountVnd,
        vatDiscountVnd: discountDraft.vatDiscountVnd,
        lines: [
          {
            inStockQty: discountDraft.inStockQty,
            soldQty: discountDraft.soldQty,
            usedQty: discountDraft.usedQty,
            usedAccount: discountDraft.usedAccount,
          },
        ],
      });
      setDiscountPreview(res.data);
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không tính được phân bổ giảm giá hàng mua.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Hàng mua đang đi đường (TK 151) và Phân bổ giảm giá hàng mua</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          <Button onClick={() => { setDiscountPreview(null); setDiscountOpen(true); }}>Phân bổ giảm giá hàng mua</Button>
          <ExportMenuButton
            fileName="Hang_di_duong_TK151"
            title="Sổ theo dõi hàng mua đang đi đường TK 151"
            getMatrix={() => ({
              headers: ['Mã chứng từ', 'Nhà cung cấp', 'Hàng hóa', 'Số lượng gốc', 'Đã nhập kho', 'Còn đi đường', 'Giá trị còn đi đường', 'Trạng thái'],
              rows: items.map((r) => [r.code, r.supplierName, r.itemName, r.quantity, r.receivedQty, r.remainingQty, r.remainingAmountVnd, r.status]),
            })}
          />
          {isAdmin && (
            <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setCreateOpen(true)}>
              Ghi nhận hàng đi đường
            </Button>
          )}
        </div>
      </div>

      <KTable
        loading={loading}
        rowKey="key"
        dataSource={items}
        pagination={{ pageSize: 10 }}
        columns={[
          { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
          { title: 'Ngày HĐ', dataIndex: 'invoiceDate', key: 'invoiceDate', width: 110 },
          { title: 'Nhà cung cấp', dataIndex: 'supplierName', key: 'supplierName' },
          { title: 'Hàng hóa', dataIndex: 'itemName', key: 'itemName' },
          { title: 'SL còn đi đường', key: 'rem', width: 130, render: (_: any, r: any) => `${r.remainingQty} / ${r.quantity} ${r.unit || ''}` },
          { title: 'Giá trị còn (151)', dataIndex: 'remainingAmountVnd', key: 'remainingAmountVnd', width: 150, render: fmtVnd },
          { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 150, render: (s: string) => <Tag color={s === 'Đã nhập kho đủ' ? 'success' : 'processing'}>{s}</Tag> },
          {
            title: 'Thao tác',
            key: 'act',
            width: 140,
            render: (_: any, r: any) => (
              isAdmin && Number(r.remainingQty || 0) > 0 ? (
                <Button onClick={() => { setReceiveTarget(r); setReceiveQty(String(r.remainingQty)); setReceiveDate(todayIso()); }}>
                  Nhập kho
                </Button>
              ) : null
            ),
          },
        ]}
      />

      <Modal title="Ghi nhận hàng mua đang đi đường (TK 151)" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số hóa đơn / vận đơn</div>
              <Input value={draft.invoiceNo} onChange={(e: any) => setDraft((p) => ({ ...p, invoiceNo: e.target.value }))} placeholder="VD: HD-001234" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hóa đơn</div>
              <Input type="date" value={draft.invoiceDate} onChange={(e: any) => setDraft((p) => ({ ...p, invoiceDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Nhà cung cấp</div>
              <PartnerNameField
                type="supplier"
                allowWalkIn
                value={draft.supplierName}
                onChange={(name, c) => setDraft((p) => ({ ...p, supplierName: name, supplierId: c ? String(c.id || c.key || '') : '' }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hàng hóa</div>
              <InventoryItemSelect
                valueKey="key"
                value={draft.itemId || draft.itemName}
                onChange={(val) => setDraft((p) => ({ ...p, itemId: val }))}
                onSelectItem={(inv) => setDraft((p) => ({
                  ...p,
                  itemId: inv?.key || '',
                  itemName: inv?.name || '',
                  unit: inv?.unit || p.unit,
                }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng</div>
              <Input type="number" min={0.001} value={draft.quantity} onChange={(e: any) => setDraft((p) => ({ ...p, quantity: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị tính</div>
              <Input value={draft.unit} onChange={(e: any) => setDraft((p) => ({ ...p, unit: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị trước thuế (VND)</div>
              <Input type="number" min={0} value={draft.amountVnd} onChange={(e: any) => setDraft((p) => ({ ...p, amountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế GTGT đầu vào (VND)</div>
              <Input type="number" min={0} value={draft.vatVnd} onChange={(e: any) => setDraft((p) => ({ ...p, vatVnd: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setCreateOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreate()}>Lưu và ghi sổ 151</Button>
          </div>
        </div>
      </Modal>

      <Modal title={`Nhập kho hàng đi đường ${receiveTarget?.code || ''}`} open={Boolean(receiveTarget)} onCancel={() => setReceiveTarget(null)} footer={null} width={480}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>Còn đang đi đường: {receiveTarget?.remainingQty} {receiveTarget?.unit} ({fmtVnd(receiveTarget?.remainingAmountVnd)})</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng nhập kho</div>
              <Input type="number" min={0.001} value={receiveQty} onChange={(e: any) => setReceiveQty(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày nhập kho</div>
              <Input type="date" value={receiveDate} onChange={(e: any) => setReceiveDate(e.target.value)} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setReceiveTarget(null)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleReceive()}>Xác nhận nhập kho</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Tính phân bổ giảm giá hàng mua (156, 632, đã xuất dùng)" open={discountOpen} onCancel={() => setDiscountOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tiền giảm giá trước thuế (VND)</div>
              <Input type="number" min={0} value={discountDraft.netDiscountVnd} onChange={(e: any) => setDiscountDraft((p) => ({ ...p, netDiscountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thuế GTGT điều chỉnh giảm (VND)</div>
              <Input type="number" min={0} value={discountDraft.vatDiscountVnd} onChange={(e: any) => setDiscountDraft((p) => ({ ...p, vatDiscountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>SL còn tồn kho (TK 1561)</div>
              <Input type="number" min={0} value={discountDraft.inStockQty} onChange={(e: any) => setDiscountDraft((p) => ({ ...p, inStockQty: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>SL đã bán (TK 632)</div>
              <Input type="number" min={0} value={discountDraft.soldQty} onChange={(e: any) => setDiscountDraft((p) => ({ ...p, soldQty: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>SL đã xuất dùng / sản xuất</div>
              <Input type="number" min={0} value={discountDraft.usedQty} onChange={(e: any) => setDiscountDraft((p) => ({ ...p, usedQty: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>TK hàng đã xuất dùng</div>
              <CoaAccountSelect value={discountDraft.usedAccount} onChange={(v) => setDiscountDraft((p) => ({ ...p, usedAccount: String(v || '154') }))} />
            </div>
          </div>
          {discountPreview && (
            <Alert
              type="info"
              showIcon
              message={`Tổng giảm công nợ TK 331: ${fmtVnd(discountPreview.grossDiscountVnd)}`}
              description={(discountPreview.glLines || []).map((l: any) => `${l.debit ? 'Nợ' : 'Có'} ${l.account}: ${fmtVnd(l.debit || l.credit)}`).join(' | ')}
            />
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setDiscountOpen(false)}>Đóng</Button>
            <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleDiscountPreview()}>Tính phân bổ</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #43 Bad Debt Allowance (TK 2293) & #105-#106 Security Deposits/Escrow (244/344)
// ============================================================================
export const BadDebtAndEscrowPanel: React.FC<{ initialTab?: 'bad_debt' | 'escrow'; hideBadDebt?: boolean }> = ({ initialTab = 'bad_debt', hideBadDebt = false }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [tab, setTab] = useState<'bad_debt' | 'escrow'>(hideBadDebt ? 'escrow' : initialTab);
  const [badDebts, setBadDebts] = useState<any[]>([]);
  const [escrows, setEscrows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [bdOpen, setBdOpen] = useState(false);
  const [bdDraft, setBdDraft] = useState({
    partnerName: '',
    invoiceReference: '',
    grossReceivableVnd: 0,
    collateralValueVnd: 0,
    overdueDays: 200,
    hasContract: true,
    hasDebtConfirmation: true,
    hasDemandNotice: true,
  });

  const [escOpen, setEscOpen] = useState(false);
  const [escDraft, setEscDraft] = useState({
    direction: 'paid_244',
    partnerName: '',
    contractNo: '',
    depositDate: todayIso(),
    dueDate: '',
    amountVnd: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [bdRes, escRes] = await Promise.all([
        accountingDepthApi.listBadDebtDossiers(),
        accountingDepthApi.listDepositsEscrow(),
      ]);
      setBadDebts(bdRes.data?.data || []);
      setEscrows(escRes.data?.data || []);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreateBadDebt = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createBadDebtDossier({
        partnerName: bdDraft.partnerName,
        invoiceReference: bdDraft.invoiceReference,
        grossReceivableVnd: bdDraft.grossReceivableVnd,
        collateralValueVnd: bdDraft.collateralValueVnd,
        overdueDays: bdDraft.overdueDays,
        evidence: {
          hasContract: bdDraft.hasContract,
          hasDebtConfirmation: bdDraft.hasDebtConfirmation,
          hasDemandNotice: bdDraft.hasDemandNotice,
        },
      });
      message.success('Đã lập hồ sơ nợ khó đòi TK 2293.');
      setBdOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lập hồ sơ nợ khó đòi.');
    } finally {
      setSaving(false);
    }
  };

  const handleBadDebtAction = async (key: string, action: 'provision' | 'write_off') => {
    try {
      await accountingDepthApi.actionBadDebtDossier(key, { action, entryDate: todayIso() });
      message.success(action === 'provision' ? 'Đã trích lập / hoàn nhập dự phòng TK 2293.' : 'Đã xóa sổ nợ khó đòi sang theo dõi ngoài bảng.');
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể xử lý hồ sơ nợ khó đòi.');
    }
  };

  const handleCreateEscrow = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createDepositEscrow(escDraft);
      message.success('Đã ghi nhận khoản đặt cọc, ký quỹ (không ghi nhận nhầm doanh thu 511).');
      setEscOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu khoản ký quỹ.');
    } finally {
      setSaving(false);
    }
  };

  const handleEscrowAction = async (row: any, action: 'refund' | 'offset_debt') => {
    try {
      await accountingDepthApi.actionDepositEscrow(row.key, {
        action,
        amountVnd: row.remainingBalanceVnd,
        actionDate: todayIso(),
      });
      message.success(action === 'refund' ? 'Đã hoàn trả toàn bộ tiền cọc, ký quỹ.' : 'Đã cấn trừ tiền cọc sang công nợ.');
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể xử lý ký quỹ.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Segmented
          value={hideBadDebt ? 'escrow' : tab}
          onChange={(v: any) => setTab(hideBadDebt ? 'escrow' : v)}
          options={[
            ...(!hideBadDebt ? [{ value: 'bad_debt', label: 'Nợ khó đòi và Dự phòng (TK 2293)' }] : []),
            { value: 'escrow', label: 'Đặt cọc, Ký cược và Ký quỹ (TK 244 / 344)' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          {tab === 'bad_debt' ? (
            <>
              <ExportMenuButton
                fileName="Du_phong_no_kho_doi_2293"
                title="Hồ sơ nợ khó đòi và dự phòng TK 2293"
                getMatrix={() => ({
                  headers: ['Mã hồ sơ', 'Khách hàng', 'Nợ gốc', 'Ngày quá hạn', 'Tỷ lệ TT 48 (%)', 'Dự phòng cần trích', 'Được trừ TNDN', 'Trạng thái'],
                  rows: badDebts.map((r) => [r.code, r.partnerName, r.grossReceivableVnd, r.overdueDays, r.statutoryRatePct, r.requiredAccountingVnd, r.taxDeductibleVnd, r.status]),
                })}
              />
              {isAdmin && (
                <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setBdOpen(true)}>
                  Thêm hồ sơ nợ khó đòi
                </Button>
              )}
            </>
          ) : (
            <>
              <ExportMenuButton
                fileName="Dat_coc_ky_quy_244_344"
                title="Sổ theo dõi đặt cọc và ký quỹ TK 244 / 344"
                getMatrix={() => ({
                  headers: ['Mã', 'Tài khoản', 'Đối tác', 'Số hợp đồng', 'Số tiền gốc', 'Số dư còn lại', 'Trạng thái'],
                  rows: escrows.map((r) => [r.code, r.escrowAccount, r.partnerName, r.contractNo, r.originalAmountVnd, r.remainingBalanceVnd, r.status]),
                })}
              />
              {isAdmin && (
                <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setEscOpen(true)}>
                  Ghi nhận đặt cọc / ký quỹ
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {tab === 'bad_debt' ? (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={badDebts}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Khách hàng', dataIndex: 'partnerName', key: 'partnerName' },
            { title: 'Nợ gốc', dataIndex: 'grossReceivableVnd', key: 'gross', width: 140, render: fmtVnd },
            { title: 'Quá hạn', key: 'days', width: 130, render: (_: any, r: any) => `${r.overdueDays} ngày (${r.statutoryRatePct}%)` },
            { title: 'Dự phòng cần lập', dataIndex: 'requiredAccountingVnd', key: 'req', width: 145, render: fmtVnd },
            { title: 'Đã trích 2293', dataIndex: 'currentAllowanceVnd', key: 'cur', width: 135, render: fmtVnd },
            { title: 'Thuế TNDN', key: 'tax', width: 150, render: (_: any, r: any) => <Tag color={r.taxEligible ? 'success' : 'warning'}>{r.taxEligible ? 'Đủ hồ sơ khấu trừ' : 'Loại trừ khi tính thuế'}</Tag> },
            {
              title: 'Thao tác',
              key: 'act',
              width: 210,
              render: (_: any, r: any) => (
                isAdmin && r.status === 'Đang theo dõi' ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button onClick={() => void handleBadDebtAction(r.key, 'provision')}>Trích 2293</Button>
                    <Button danger onClick={() => void handleBadDebtAction(r.key, 'write_off')}>Xóa sổ</Button>
                  </div>
                ) : <Tag>{r.status}</Tag>
              ),
            },
          ]}
        />
      ) : (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={escrows}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Tài khoản', dataIndex: 'escrowAccount', key: 'acc', width: 110, render: (a: string) => <Tag color={a === '244' ? 'processing' : 'warning'}>TK {a}</Tag> },
            { title: 'Đối tác', dataIndex: 'partnerName', key: 'partner' },
            { title: 'Hợp đồng', dataIndex: 'contractNo', key: 'cno', width: 140 },
            { title: 'Số tiền gốc', dataIndex: 'originalAmountVnd', key: 'orig', width: 145, render: fmtVnd },
            { title: 'Còn lại', dataIndex: 'remainingBalanceVnd', key: 'rem', width: 145, render: fmtVnd },
            { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (s: string) => <Tag color={s === 'Đã tất toán' ? 'success' : 'processing'}>{s}</Tag> },
            {
              title: 'Thao tác',
              key: 'act',
              width: 210,
              render: (_: any, r: any) => (
                isAdmin && Number(r.remainingBalanceVnd || 0) > 0 ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button onClick={() => void handleEscrowAction(r, 'refund')}>Hoàn trả</Button>
                    <Button onClick={() => void handleEscrowAction(r, 'offset_debt')}>Bù trừ CN</Button>
                  </div>
                ) : null
              ),
            },
          ]}
        />
      )}

      <Modal title="Lập hồ sơ nợ khó đòi và Dự phòng TK 2293 (TT 48/2019)" open={bdOpen} onCancel={() => setBdOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Khách hàng</div>
              <PartnerNameField type="customer" allowWalkIn value={bdDraft.partnerName} onChange={(name) => setBdDraft((p) => ({ ...p, partnerName: name }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Chứng từ / Hóa đơn gốc</div>
              <Input value={bdDraft.invoiceReference} onChange={(e: any) => setBdDraft((p) => ({ ...p, invoiceReference: e.target.value }))} placeholder="VD: HD-000123" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Nợ gốc quá hạn (VND)</div>
              <Input type="number" min={0} value={bdDraft.grossReceivableVnd} onChange={(e: any) => setBdDraft((p) => ({ ...p, grossReceivableVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị tài sản bảo đảm (VND)</div>
              <Input type="number" min={0} value={bdDraft.collateralValueVnd} onChange={(e: any) => setBdDraft((p) => ({ ...p, collateralValueVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số ngày quá hạn</div>
              <Input type="number" min={0} value={bdDraft.overdueDays} onChange={(e: any) => setBdDraft((p) => ({ ...p, overdueDays: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <Checkbox checked={bdDraft.hasContract} onChange={(e: any) => setBdDraft((p) => ({ ...p, hasContract: Boolean(e.target.checked) }))}>Có hợp đồng / hóa đơn</Checkbox>
            <Checkbox checked={bdDraft.hasDebtConfirmation} onChange={(e: any) => setBdDraft((p) => ({ ...p, hasDebtConfirmation: Boolean(e.target.checked) }))}>Có biên bản đối chiếu nợ</Checkbox>
            <Checkbox checked={bdDraft.hasDemandNotice} onChange={(e: any) => setBdDraft((p) => ({ ...p, hasDemandNotice: Boolean(e.target.checked) }))}>Có văn bản đòi nợ</Checkbox>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setBdOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateBadDebt()}>Lưu hồ sơ</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Ghi nhận Đặt cọc, Ký cược và Ký quỹ (TK 244 / 344)" open={escOpen} onCancel={() => setEscOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại nghiệp vụ</div>
              <Select
                value={escDraft.direction}
                onChange={(v: string) => setEscDraft((p) => ({ ...p, direction: v }))}
                options={[
                  { value: 'paid_244', label: 'Đi đặt cọc, ký quỹ (TK 244)' },
                  { value: 'received_344', label: 'Nhận đặt cọc, ký quỹ (TK 344)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tác</div>
              <PartnerNameField type="partner" allowWalkIn value={escDraft.partnerName} onChange={(name) => setEscDraft((p) => ({ ...p, partnerName: name }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số hợp đồng</div>
              <Input value={escDraft.contractNo} onChange={(e: any) => setEscDraft((p) => ({ ...p, contractNo: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền (VND)</div>
              <Input type="number" min={0} value={escDraft.amountVnd} onChange={(e: any) => setEscDraft((p) => ({ ...p, amountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày đặt cọc</div>
              <Input type="date" value={escDraft.depositDate} onChange={(e: any) => setEscDraft((p) => ({ ...p, depositDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hạn hoàn trả dự kiến</div>
              <Input type="date" value={escDraft.dueDate} onChange={(e: any) => setEscDraft((p) => ({ ...p, dueDate: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setEscOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreateEscrow()}>Lưu và ghi sổ</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #69 Term Deposits (TK 1281)
// ============================================================================
export const TermDeposits1281Panel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    bankAccountKey: '',
    bankName: '',
    contractNo: '',
    principalVnd: 0,
    annualRatePct: 5.5,
    startDate: todayIso(),
    maturityDate: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await accountingDepthApi.listTermDeposits();
      setItems(res.data?.data || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createTermDeposit(draft);
      message.success('Đã mở sổ tiền gửi có kỳ hạn TK 1281.');
      setOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể mở sổ tiền gửi kỳ hạn.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (row: any, action: 'accrue_interest' | 'rollover' | 'mature' | 'early_withdraw') => {
    try {
      await accountingDepthApi.actionTermDeposit(row.key, { action, actionDate: todayIso() });
      message.success('Đã ghi nhận nghiệp vụ tiền gửi kỳ hạn TK 1281.');
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể thực hiện thao tác tiền gửi kỳ hạn.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Sổ theo dõi Tiền gửi có kỳ hạn (TK 1281)</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          <ExportMenuButton
            fileName="Tien_gui_ky_han_1281"
            title="Sổ tiền gửi có kỳ hạn TK 1281"
            getMatrix={() => ({
              headers: ['Số hợp đồng', 'Ngân hàng', 'Tiền gốc', 'Lãi suất (%/năm)', 'Ngày mở', 'Ngày đáo hạn', 'Lãi dự thu', 'Trạng thái'],
              rows: items.map((r) => [r.code, r.bankName, r.principalVnd, r.annualRatePct, r.startDate, r.maturityDate, r.accruedInterestVnd, r.status]),
            })}
          />
          {isAdmin && (
            <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setOpen(true)}>
              Mở sổ tiền gửi 1281
            </Button>
          )}
        </div>
      </div>

      <KTable
        loading={loading}
        rowKey="key"
        dataSource={items}
        pagination={{ pageSize: 10 }}
        columns={[
          { title: 'Số sổ', dataIndex: 'code', key: 'code', width: 150 },
          { title: 'Ngân hàng', dataIndex: 'bankName', key: 'bankName' },
          { title: 'Số dư gốc (1281)', dataIndex: 'principalVnd', key: 'principalVnd', width: 150, render: fmtVnd },
          { title: 'Lãi suất', dataIndex: 'annualRatePct', key: 'rate', width: 100, render: (r: number) => `${r}%/năm` },
          { title: 'Kỳ hạn', key: 'dates', width: 190, render: (_: any, r: any) => `${r.startDate} -> ${r.maturityDate}` },
          { title: 'Lãi dự thu (1388)', dataIndex: 'accruedInterestVnd', key: 'acc', width: 140, render: fmtVnd },
          { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (s: string) => <Tag color={s === 'Đang gửi' ? 'processing' : 'success'}>{s}</Tag> },
          {
            title: 'Thao tác',
            key: 'act',
            width: 280,
            render: (_: any, r: any) => (
              isAdmin && r.status === 'Đang gửi' ? (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <Button onClick={() => void handleAction(r, 'accrue_interest')}>Dự thu lãi</Button>
                  <Button onClick={() => void handleAction(r, 'rollover')}>Tái tục</Button>
                  <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleAction(r, 'mature')}>Tất toán</Button>
                </div>
              ) : null
            ),
          },
        ]}
      />

      <Modal title="Mở sổ Tiền gửi có kỳ hạn (TK 1281)" open={open} onCancel={() => setOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngân hàng nhận gửi</div>
              <BankAccountSelect
                value={draft.bankAccountKey}
                placeholder="Chọn tài khoản ngân hàng nhận gửi"
                onChange={(k) => setDraft((p) => ({ ...p, bankAccountKey: k }))}
                onSelectAccount={(acc) => setDraft((p) => ({
                  ...p,
                  bankAccountKey: acc?.key || '',
                  bankName: acc ? `${acc.bankName}${acc.accountNumber ? ` (${acc.accountNumber})` : ''}` : '',
                }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số hợp đồng tiền gửi</div>
              <Input value={draft.contractNo} onChange={(e: any) => setDraft((p) => ({ ...p, contractNo: e.target.value }))} placeholder="Để trống hệ thống tự sinh" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền gốc (VND)</div>
              <Input type="number" min={0} value={draft.principalVnd} onChange={(e: any) => setDraft((p) => ({ ...p, principalVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Lãi suất (%/năm)</div>
              <Input type="number" step="0.1" min={0} value={draft.annualRatePct} onChange={(e: any) => setDraft((p) => ({ ...p, annualRatePct: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày gửi</div>
              <Input type="date" value={draft.startDate} onChange={(e: any) => setDraft((p) => ({ ...p, startDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày đáo hạn</div>
              <Input type="date" value={draft.maturityDate} onChange={(e: any) => setDraft((p) => ({ ...p, maturityDate: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreate()}>Lưu và ghi sổ 1281</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #124 Equity Investments (221/222/2281) & #125-#126 Share Transfer / Capital Actions
// ============================================================================
export const EquityInvestmentsAndActionsPanel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [sub, setSub] = useState<'actions' | 'investments'>('actions');
  const [actions, setActions] = useState<any[]>([]);
  const [investments, setInvestments] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actOpen, setActOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false);

  const [actDraft, setActDraft] = useState({
    eventType: 'shareholder_transfer',
    companyType: 'JSC',
    eventDate: todayIso(),
    fromHolderId: '',
    fromHolder: '',
    toHolderId: '',
    toHolder: '',
    amountVnd: 0,
    parValueVnd: 0,
    costBasisVnd: 0,
    description: '',
  });
  const [invDraft, setInvDraft] = useState({
    investeeId: '',
    investeeName: '',
    taxCode: '',
    votingPct: 25,
    costBasisVnd: 0,
    investmentDate: todayIso(),
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, iRes] = await Promise.all([
        accountingDepthApi.listEquityCorporateActions(),
        accountingDepthApi.listEquityInvestments(),
      ]);
      setActions(aRes.data?.data || []);
      setInvestments(iRes.data?.data || []);
    } catch {
      // keep state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleSaveAction = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createEquityCorporateAction(actDraft);
      message.success('Đã ghi nhận nghiệp vụ vốn chủ sở hữu.');
      setActOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể ghi nhận nghiệp vụ vốn.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInvestment = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createEquityInvestment(invDraft);
      message.success('Đã ghi nhận khoản đầu tư góp vốn.');
      setInvOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu khoản đầu tư.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Segmented
          value={sub}
          onChange={(v: any) => setSub(v)}
          options={[
            { value: 'actions', label: 'Chuyển nhượng, Tăng giảm vốn và Cổ tức' },
            { value: 'investments', label: 'Đầu tư góp vốn vào đơn vị khác (221 / 222 / 2281)' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          {isAdmin && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => (sub === 'actions' ? setActOpen(true) : setInvOpen(true))}
            >
              {sub === 'actions' ? 'Ghi nhận nghiệp vụ vốn' : 'Thêm khoản đầu tư'}
            </Button>
          )}
        </div>
      </div>

      {sub === 'actions' ? (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={actions}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'Ngày', dataIndex: 'eventDate', key: 'date', width: 110 },
            { title: 'Loại nghiệp vụ', dataIndex: 'eventType', key: 'type', width: 180 },
            { title: 'Bên chuyển / nhận', key: 'holders', render: (_: any, r: any) => [r.fromHolder, r.toHolder].filter(Boolean).join(' -> ') || r.description },
            { title: 'Giá trị', dataIndex: 'amountVnd', key: 'amt', width: 145, render: fmtVnd },
            { title: 'Thuế TNCN dự tính', dataIndex: 'pitObligationVnd', key: 'pit', width: 145, render: fmtVnd },
            { title: 'Ảnh hưởng quỹ DN', key: 'cash', width: 140, render: (_: any, r: any) => <Tag color={r.impactsCompanyCash ? 'warning' : 'default'}>{r.impactsCompanyCash ? 'Có biến động quỹ' : 'Không qua quỹ DN'}</Tag> },
          ]}
        />
      ) : (
        <KTable
          loading={loading}
          rowKey="key"
          dataSource={investments}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
            { title: 'TK', dataIndex: 'account', key: 'acc', width: 85, render: (a: string) => <Tag color="processing">TK {a}</Tag> },
            { title: 'Đơn vị nhận góp vốn', dataIndex: 'investeeName', key: 'name' },
            { title: 'Quyền biểu quyết', dataIndex: 'votingPct', key: 'pct', width: 130, render: (p: number) => `${p}%` },
            { title: 'Giá gốc đầu tư', dataIndex: 'costBasisVnd', key: 'cost', width: 150, render: fmtVnd },
            { title: 'Cổ tức đã nhận', dataIndex: 'dividendsReceivedVnd', key: 'div', width: 145, render: fmtVnd },
            { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 130, render: (s: string) => <Tag color={s === 'Đang nắm giữ' ? 'success' : 'default'}>{s}</Tag> },
          ]}
        />
      )}

      <Modal title="Ghi nhận Chuyển nhượng vốn, Tăng giảm vốn hoặc Chia cổ tức" open={actOpen} onCancel={() => setActOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại nghiệp vụ</div>
              <Select
                value={actDraft.eventType}
                onChange={(v: string) => setActDraft((p) => ({ ...p, eventType: v }))}
                options={[
                  { value: 'shareholder_transfer', label: 'Chuyển nhượng giữa cổ đông (không qua quỹ DN)' },
                  { value: 'capital_increase', label: 'Tăng vốn điều lệ (4111 / 4112)' },
                  { value: 'capital_decrease', label: 'Giảm vốn / hoàn trả vốn góp (4111)' },
                  { value: 'dividend_distribution', label: 'Chia cổ tức / lợi nhuận (421 -> 3388, 3335)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Loại hình doanh nghiệp</div>
              <Select
                value={actDraft.companyType}
                onChange={(v: string) => setActDraft((p) => ({ ...p, companyType: v }))}
                options={[
                  { value: 'JSC', label: 'Công ty Cổ phần (TNCN 0,1%)' },
                  { value: 'LLC', label: 'Công ty TNHH (TNCN 20% trên lãi)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Bên chuyển / Cổ đông</div>
              <PartnerNameField
                type="partner"
                allowWalkIn
                value={actDraft.fromHolder}
                placeholder="Chọn cổ đông hoặc đối tác"
                onChange={(name, c) => setActDraft((p) => ({ ...p, fromHolder: name, fromHolderId: c ? String(c.id || c.key || '') : '' }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Bên nhận chuyển nhượng</div>
              <PartnerNameField
                type="partner"
                allowWalkIn
                value={actDraft.toHolder}
                placeholder="Chọn bên nhận chuyển nhượng"
                onChange={(name, c) => setActDraft((p) => ({ ...p, toHolder: name, toHolderId: c ? String(c.id || c.key || '') : '' }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị giao dịch (VND)</div>
              <Input type="number" min={0} value={actDraft.amountVnd} onChange={(e: any) => setActDraft((p) => ({ ...p, amountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá gốc / Mệnh giá (VND)</div>
              <Input type="number" min={0} value={actDraft.parValueVnd} onChange={(e: any) => setActDraft((p) => ({ ...p, parValueVnd: Number(e.target.value) || 0, costBasisVnd: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải và căn cứ nghị quyết</div>
            <Input value={actDraft.description} onChange={(e: any) => setActDraft((p) => ({ ...p, description: e.target.value }))} placeholder="Số nghị quyết ĐHĐCĐ / HĐTV..." />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setActOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSaveAction()}>Lưu nghiệp vụ</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Thêm khoản đầu tư góp vốn (TK 221 / 222 / 2281)" open={invOpen} onCancel={() => setInvOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đơn vị nhận đầu tư</div>
              <PartnerNameField type="partner" allowWalkIn value={invDraft.investeeName} onChange={(name, c) => setInvDraft((p) => ({ ...p, investeeName: name, investeeId: c ? String(c.id || c.key || '') : '', taxCode: c?.taxCode || p.taxCode }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Mã số thuế</div>
              <Input value={invDraft.taxCode} onChange={(e: any) => setInvDraft((p) => ({ ...p, taxCode: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tỷ lệ quyền biểu quyết (%)</div>
              <Input type="number" min={0} max={100} value={invDraft.votingPct} onChange={(e: any) => setInvDraft((p) => ({ ...p, votingPct: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá gốc đầu tư (VND)</div>
              <Input type="number" min={0} value={invDraft.costBasisVnd} onChange={(e: any) => setInvDraft((p) => ({ ...p, costBasisVnd: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setInvOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleSaveInvestment()}>Lưu và ghi sổ</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #101-#104 Third-Party Stock (Consignment / Agency / Custody / Samples)
// ============================================================================
export const ThirdPartyStockPanel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    bucketType: 'consignment_out',
    partnerId: '',
    partnerName: '',
    itemId: '',
    itemName: '',
    sku: '',
    unit: 'Cái',
    quantity: 1,
    valueVnd: 0,
    commissionRatePct: 5,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await accountingDepthApi.listThirdPartyStock();
      setItems(res.data?.data || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createThirdPartyStock(draft);
      message.success('Đã ghi nhận sổ theo dõi hàng bên thứ ba tách biệt khỏi tồn kho sở hữu.');
      setOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể lưu hàng bên thứ ba.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Hàng bên thứ ba (Gửi bán 157, Nhận ký gửi, Đại lý, Giữ hộ, Hàng mẫu)</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          <ExportMenuButton
            fileName="Hang_ben_thu_ba"
            title="Sổ theo dõi hàng gửi bán, ký gửi, giữ hộ và hàng mẫu"
            getMatrix={() => ({
              headers: ['Mã', 'Phân loại', 'Đối tác', 'Hàng hóa', 'SL còn lại', 'Giá trị', 'Trạng thái'],
              rows: items.map((r) => [r.code, r.bucketType, r.partnerName, r.itemName, r.remainingQty, r.valueVnd, r.status]),
            })}
          />
          {isAdmin && (
            <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setOpen(true)}>
              Thêm phiếu theo dõi
            </Button>
          )}
        </div>
      </div>

      <KTable
        loading={loading}
        rowKey="key"
        dataSource={items}
        pagination={{ pageSize: 10 }}
        columns={[
          { title: 'Mã', dataIndex: 'code', key: 'code', width: 150 },
          { title: 'Phân loại', dataIndex: 'bucketType', key: 'bucket', width: 160 },
          { title: 'Đối tác / Chủ hàng', dataIndex: 'partnerName', key: 'partner' },
          { title: 'Hàng hóa', dataIndex: 'itemName', key: 'item' },
          { title: 'SL còn theo dõi', key: 'qty', width: 130, render: (_: any, r: any) => `${r.remainingQty} / ${r.quantity} ${r.unit || ''}` },
          { title: 'Giá trị', dataIndex: 'valueVnd', key: 'val', width: 140, render: fmtVnd },
          { title: 'Tách định giá tồn', key: 'excl', width: 150, render: (_: any, r: any) => <Tag color={r.excludedFromOwnedValuation ? 'warning' : 'processing'}>{r.excludedFromOwnedValuation ? 'Ngoài tồn sở hữu' : 'Hàng gửi bán 157'}</Tag> },
        ]}
      />

      <Modal title="Ghi nhận Hàng gửi bán, Ký gửi, Giữ hộ hoặc Hàng mẫu" open={open} onCancel={() => setOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Phân loại theo dõi</div>
              <Select
                value={draft.bucketType}
                onChange={(v: string) => setDraft((p) => ({ ...p, bucketType: v }))}
                options={[
                  { value: 'consignment_out', label: 'Hàng gửi bán đại lý (TK 157)' },
                  { value: 'consignment_in', label: 'Nhận bán ký gửi (ngoài bảng)' },
                  { value: 'agency_in', label: 'Nhận bán đại lý hưởng hoa hồng' },
                  { value: 'custody_in', label: 'Nhận giữ hộ, gia công' },
                  { value: 'custody_warranty', label: 'Thiết bị khách gửi bảo hành' },
                  { value: 'sample_promo', label: 'Hàng mẫu, hàng khuyến mại' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tác / Chủ hàng</div>
              <PartnerNameField type="partner" allowWalkIn value={draft.partnerName} onChange={(name, c) => setDraft((p) => ({ ...p, partnerName: name, partnerId: c ? String(c.id || c.key || '') : '' }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hàng hóa</div>
              <InventoryItemSelect
                valueKey="key"
                value={draft.itemId || draft.itemName}
                onChange={(val) => setDraft((p) => ({ ...p, itemId: val }))}
                onSelectItem={(inv) => setDraft((p) => ({
                  ...p,
                  itemId: inv?.key || '',
                  itemName: inv?.name || '',
                  sku: inv?.sku || p.sku,
                  unit: inv?.unit || p.unit,
                }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng</div>
              <Input type="number" min={0.001} value={draft.quantity} onChange={(e: any) => setDraft((p) => ({ ...p, quantity: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Giá trị theo dõi (VND)</div>
              <Input type="number" min={0} value={draft.valueVnd} onChange={(e: any) => setDraft((p) => ({ ...p, valueVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Hoa hồng đại lý (%)</div>
              <Input type="number" min={0} max={100} value={draft.commissionRatePct} onChange={(e: any) => setDraft((p) => ({ ...p, commissionRatePct: Number(e.target.value) || 0 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreate()}>Lưu theo dõi</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

// ============================================================================
// #111 Construction in Progress (TK 2412) -> Acceptance -> Capitalization (211/242)
// ============================================================================
export const Cip241Panel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [costTarget, setCostTarget] = useState<any | null>(null);
  const [capTarget, setCapTarget] = useState<any | null>(null);

  const [draft, setDraft] = useState({ projectKey: '', projectCode: '', projectName: '', departmentKey: '', department: '', contractorId: '', contractorName: '', budgetVnd: 0 });
  const [costDraft, setCostDraft] = useState({ amountVnd: 0, creditAccount: '331', isInterestCapitalization: false, description: '' });
  const [capDraft, setCapDraft] = useState({ acceptanceMinutesNo: '', acceptanceDate: todayIso(), depreciationMonths: 60 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await accountingDepthApi.listCip241();
      setItems(res.data?.data || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    setSaving(true);
    try {
      await accountingDepthApi.createCip241(draft);
      message.success('Đã mở hồ sơ XDCB dở dang TK 241.');
      setCreateOpen(false);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể mở hồ sơ XDCB.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCost = async () => {
    if (!costTarget) return;
    setSaving(true);
    try {
      await accountingDepthApi.addCip241Cost(costTarget.key, { ...costDraft, entryDate: todayIso() });
      message.success('Đã tập hợp chi phí vào TK 2412.');
      setCostTarget(null);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể ghi chi phí XDCB.');
    } finally {
      setSaving(false);
    }
  };

  const handleCapitalize = async () => {
    if (!capTarget) return;
    setSaving(true);
    try {
      const res = await accountingDepthApi.capitalizeCip241(capTarget.key, capDraft);
      message.success(res.data?.createdAsset ? 'Đã nghiệm thu kết chuyển sang TSCĐ TK 211 và tạo thẻ tài sản.' : 'Đã nghiệm thu kết chuyển sang TK 242.');
      setCapTarget(null);
      await load();
    } catch (e: any) {
      message.error(e?.response?.data?.message || 'Không thể nghiệm thu kết chuyển.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>Xây dựng cơ bản dở dang (TK 2412) và Nghiệm thu ghi tăng TSCĐ (TK 211)</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>Làm mới</Button>
          {isAdmin && (
            <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setCreateOpen(true)}>
              Mở dự án XDCB 241
            </Button>
          )}
        </div>
      </div>

      <KTable
        loading={loading}
        rowKey="key"
        dataSource={items}
        pagination={{ pageSize: 10 }}
        columns={[
          { title: 'Mã dự án', dataIndex: 'projectCode', key: 'code', width: 150 },
          { title: 'Tên công trình / hạng mục XDCB', dataIndex: 'projectName', key: 'name' },
          { title: 'Nhà thầu', dataIndex: 'contractorName', key: 'contractor', width: 170 },
          { title: 'Chi phí lũy kế (2412)', dataIndex: 'accumulatedCostVnd', key: 'cost', width: 160, render: fmtVnd },
          { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 180, render: (s: string) => <Tag color={s === 'Đã nghiệm thu kết chuyển' ? 'success' : 'processing'}>{s}</Tag> },
          {
            title: 'Thao tác',
            key: 'act',
            width: 220,
            render: (_: any, r: any) => (
              isAdmin && r.status !== 'Đã nghiệm thu kết chuyển' ? (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button onClick={() => { setCostTarget(r); setCostDraft({ amountVnd: 0, creditAccount: '331', isInterestCapitalization: false, description: '' }); }}>Ghi chi phí</Button>
                  <Button type="primary" icon={<CheckCircleOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => { setCapTarget(r); setCapDraft({ acceptanceMinutesNo: '', acceptanceDate: todayIso(), depreciationMonths: 60 }); }}>
                    Nghiệm thu
                  </Button>
                </div>
              ) : null
            ),
          },
        ]}
      />

      <Modal title="Mở hồ sơ Xây dựng cơ bản dở dang (TK 241)" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Công trình / dự án đầu tư TSCĐ</div>
            <ProjectSelect
              valueKey="key"
              value={draft.projectKey}
              placeholder="Chọn dự án hoặc công trình (bấm + để thêm mới)"
              onChange={(k) => setDraft((p) => ({ ...p, projectKey: k }))}
              onSelectProject={(proj) => setDraft((p) => ({
                ...p,
                projectKey: proj?.key || '',
                projectCode: proj?.code || '',
                projectName: proj?.projectName || proj?.name || '',
              }))}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Phòng ban phụ trách</div>
              <DepartmentSelect
                value={draft.department}
                onChange={(v) => setDraft((p) => ({ ...p, department: String(v || '') }))}
                onSelectDepartment={(unit) => setDraft((p) => ({ ...p, departmentKey: unit?.key || '', department: unit?.name || unit?.unitName || p.department }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Nhà thầu chính</div>
              <PartnerNameField
                type="supplier"
                allowWalkIn
                value={draft.contractorName}
                onChange={(name, c) => setDraft((p) => ({ ...p, contractorName: name, contractorId: c ? String(c.id || c.key || '') : '' }))}
              />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Dự toán ngân sách (VND)</div>
            <Input type="number" min={0} value={draft.budgetVnd} onChange={(e: any) => setDraft((p) => ({ ...p, budgetVnd: Number(e.target.value) || 0 }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setCreateOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCreate()}>Lưu dự án 241</Button>
          </div>
        </div>
      </Modal>

      <Modal title={`Tập hợp chi phí TK 2412: ${costTarget?.projectCode || ''}`} open={Boolean(costTarget)} onCancel={() => setCostTarget(null)} footer={null} width={540}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền chi phí (VND)</div>
              <Input type="number" min={0} value={costDraft.amountVnd} onChange={(e: any) => setCostDraft((p) => ({ ...p, amountVnd: Number(e.target.value) || 0 }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>TK đối ứng (Có)</div>
              <CoaAccountSelect value={costDraft.creditAccount} onChange={(v) => setCostDraft((p) => ({ ...p, creditAccount: String(v || '331') }))} />
            </div>
          </div>
          <Checkbox checked={costDraft.isInterestCapitalization} onChange={(e: any) => setCostDraft((p) => ({ ...p, isInterestCapitalization: Boolean(e.target.checked) }))}>
            Đây là chi phí đi vay đủ điều kiện vốn hóa (VAS 16)
          </Checkbox>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Diễn giải chi phí</div>
            <Input value={costDraft.description} onChange={(e: any) => setCostDraft((p) => ({ ...p, description: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setCostTarget(null)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleAddCost()}>Ghi sổ 2412</Button>
          </div>
        </div>
      </Modal>

      <Modal title={`Nghiệm thu kết chuyển XDCB: ${capTarget?.projectCode || ''}`} open={Boolean(capTarget)} onCancel={() => setCapTarget(null)} footer={null} width={520}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>Tổng chi phí lũy kế TK 2412: {fmtVnd(capTarget?.accumulatedCostVnd)}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số biên bản nghiệm thu</div>
              <Input value={capDraft.acceptanceMinutesNo} onChange={(e: any) => setCapDraft((p) => ({ ...p, acceptanceMinutesNo: e.target.value }))} placeholder="VD: BBNT-2026-01" />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày nghiệm thu</div>
              <Input type="date" value={capDraft.acceptanceDate} onChange={(e: any) => setCapDraft((p) => ({ ...p, acceptanceDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số tháng khấu hao dự kiến</div>
              <Input type="number" min={1} value={capDraft.depreciationMonths} onChange={(e: any) => setCapDraft((p) => ({ ...p, depreciationMonths: Number(e.target.value) || 60 }))} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
            <Button onClick={() => setCapTarget(null)}>Hủy</Button>
            <Button type="primary" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleCapitalize()}>Nghiệm thu và kết chuyển</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
