import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { CoaAccountSelect, DepartmentSelect, PartnerNameField } from './FinanceMasterSelects';
import { EmployeeSelect } from '../hr/EmployeeSelect';
import { Cip241Panel } from './AccountingDepthPanels';

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const RecurringAndAiVoucherPanel: React.FC<{ mode: 'recurringAndAi' | 'assetDepth' }> = ({ mode }) => {
  // Recurring Entries & AI Extractor
  const [recurringList, setRecurringList] = useState<any[]>([]);
  const [loadingRec, setLoadingRec] = useState(false);
  const [recModal, setRecModal] = useState(false);
  const [savingRec, setSavingRec] = useState(false);
  const [recDraft, setRecDraft] = useState({ name: '', debitAccount: '6427', creditAccount: '331', amount: 0, frequency: 'monthly', dayOfMonth: 28, description: '' });

  const [ocrText, setOcrText] = useState('');
  const [extracted, setExtracted] = useState<any | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [postingDraft, setPostingDraft] = useState(false);

  // Asset Revaluation / Lease Transfer (212 -> 211) & Stocktake
  const [assets, setAssets] = useState<any[]>([]);
  const [stocktakes, setStocktakes] = useState<any[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [assetActionModal, setAssetActionModal] = useState<{ asset: any; actionType: 'revalue' | 'lease_to_owned' } | null>(null);
  const [assetEffDate, setAssetEffDate] = useState(todayIso);
  const [assetNewCost, setAssetNewCost] = useState(0);
  const [assetNewDepr, setAssetNewDepr] = useState(0);
  const [assetReason, setAssetReason] = useState('');
  const [stocktakeModal, setStocktakeModal] = useState(false);
  const [stDraft, setStDraft] = useState({ scopeType: 'asset' as 'asset' | 'ccdc_242', stocktakeDate: todayIso(), department: 'Toàn doanh nghiệp', bookCount: 0, actualCount: 0, committeeIds: [] as string[], committee: '', conclusion: '' });

  const loadRecurring = useCallback(async () => {
    setLoadingRec(true);
    try {
      const { data } = await generalLedgerApi.listRecurringEntries();
      setRecurringList(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setRecurringList([]);
    } finally {
      setLoadingRec(false);
    }
  }, []);

  const loadAssetDepth = useCallback(async () => {
    setLoadingAssets(true);
    try {
      const [aList, stRes] = await Promise.all([
        dataService.refreshGenericData('asset_items').catch(() => []),
        generalLedgerApi.listAssetStocktakes().catch(() => ({ data: { items: [] } })),
      ]);
      setAssets(Array.isArray(aList) ? aList : []);
      setStocktakes(Array.isArray(stRes.data?.items) ? stRes.data.items : []);
    } finally {
      setLoadingAssets(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'recurringAndAi') void loadRecurring();
    else void loadAssetDepth();
  }, [mode, loadRecurring, loadAssetDepth]);

  if (mode === 'recurringAndAi') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <RobotOutlined style={{ color: '#009688' }} />
            <span>1. Thêm chứng từ nhanh bằng AI (Đọc nội dung hóa đơn, biên lai hoặc tệp văn bản XML)</span>
          </div>
          <Input.TextArea
            rows={4}
            value={ocrText}
            onChange={(e: any) => setOcrText(e.target.value)}
            placeholder="Dán nội dung hóa đơn điện tử, tin nhắn chuyển khoản, hoặc văn bản OCR chứng từ (MST, Số hóa đơn, Ngày, Tổng tiền thanh toán, Thuế suất GTGT)..."
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button
              type="primary"
              icon={<RobotOutlined />}
              loading={extracting}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                if (!ocrText.trim()) { message.warning('Nhập hoặc dán nội dung chứng từ trước khi trích xuất.'); return; }
                setExtracting(true);
                try {
                  const { data } = await generalLedgerApi.extractAiVoucherDraft(ocrText);
                  setExtracted(data.draft);
                  message.success('Đã trích xuất dữ liệu chứng từ tự động. Kiểm tra lại trước khi ghi Sổ Cái.');
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không trích xuất được nội dung chứng từ.');
                } finally {
                  setExtracting(false);
                }
              }}
            >
              Trích xuất nháp chứng từ
            </Button>
          </div>

          {extracted && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>Ngày hạch toán</div>
                  <Input type="date" value={extracted.entryDate} onChange={(e: any) => setExtracted((p: any) => ({ ...p, entryDate: e.target.value }))} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>Đối tượng / Đơn vị</div>
                  <PartnerNameField
                    type="supplier"
                    allowWalkIn
                    value={extracted.partnerName}
                    onChange={(name, contact) =>
                      setExtracted((p: any) => ({ ...p, partnerName: name, taxCode: contact?.taxCode || p.taxCode }))
                    }
                    placeholder="Chọn đối tượng"
                  />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>Mã số thuế</div>
                  <Input value={extracted.taxCode} onChange={(e: any) => setExtracted((p: any) => ({ ...p, taxCode: e.target.value }))} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>Số tiền (VND)</div>
                  <Input type="number" min={0} value={extracted.amount} onChange={(e: any) => setExtracted((p: any) => ({ ...p, amount: Math.max(0, Number(e.target.value) || 0) }))} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>TK Nợ</div>
                  <CoaAccountSelect value={extracted.debitAccount} onChange={(val) => setExtracted((p: any) => ({ ...p, debitAccount: val }))} />
                </div>
                <div>
                  <div style={{ fontSize: 12.5, marginBottom: 4 }}>TK Có</div>
                  <CoaAccountSelect value={extracted.creditAccount} onChange={(val) => setExtracted((p: any) => ({ ...p, creditAccount: val }))} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 12.5, marginBottom: 4 }}>Diễn giải bút toán</div>
                <Input value={extracted.description} onChange={(e: any) => setExtracted((p: any) => ({ ...p, description: e.target.value }))} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button onClick={() => setExtracted(null)}>Bỏ nháp</Button>
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  loading={postingDraft}
                  disabled={!extracted.amount || extracted.amount <= 0}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={async () => {
                    setPostingDraft(true);
                    try {
                      await generalLedgerApi.createEntry({
                        voucherCode: `AI-${String(extracted.entryDate || todayIso()).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
                        entryDate: extracted.entryDate,
                        description: extracted.description || `Bút toán trích xuất từ chứng từ ${extracted.invoiceNumber || ''}`,
                        amount: Number(extracted.amount),
                        lines: [
                          { account: extracted.debitAccount, debit: Number(extracted.amount), credit: 0 },
                          { account: extracted.creditAccount, debit: 0, credit: Number(extracted.amount) },
                        ],
                      });
                      message.success('Đã ghi bút toán trích xuất từ AI vào Sổ Cái thành công.');
                      setExtracted(null);
                      setOcrText('');
                    } catch (err: any) {
                      message.error(err?.response?.data?.message || 'Không ghi được bút toán vào Sổ Cái.');
                    } finally {
                      setPostingDraft(false);
                    }
                  }}
                >
                  Xác nhận ghi Sổ Cái
                </Button>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontSize: 15 }}>2. Mẫu Bút toán định kỳ tự động (Hàng tháng / Hàng quý / Hàng năm)</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<ReloadOutlined />} loading={loadingRec} onClick={() => void loadRecurring()}>Làm mới</Button>
              <ExportMenuButton
                fileName={`But_toan_dinh_ky_${todayIso()}`}
                title="Danh mục Mẫu bút toán định kỳ"
                disabled={recurringList.length === 0}
                getMatrix={() => ({
                  headers: ['Tên bút toán', 'TK Nợ', 'TK Có', 'Số tiền', 'Chu kỳ', 'Số lần đã chạy', 'Chứng từ gần nhất'],
                  rows: recurringList.map((r) => [r.name, r.debitAccount, r.creditAccount, r.amount, r.frequency, r.runCount || 0, r.lastVoucherCode || '']),
                })}
              />
              <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setRecModal(true)}>
                Thêm mẫu định kỳ
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable
              rowKey="key"
              loading={loadingRec}
              dataSource={recurringList}
              pagination={{ pageSize: 8 }}
              exportFileName={`But_toan_dinh_ky_${todayIso()}`}
              locale={{ emptyText: 'Chưa có mẫu bút toán định kỳ nào.' }}
              columns={[
                { title: 'Tên mẫu bút toán', dataIndex: 'name', key: 'name' },
                { title: 'Định khoản', key: 'acc', width: 155, render: (_: unknown, r: any) => `Nợ ${r.debitAccount} / Có ${r.creditAccount}` },
                { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 135, render: (v: number) => fmtVnd(v) },
                { title: 'Chu kỳ', dataIndex: 'frequency', key: 'frequency', width: 110, render: (f: string) => <Tag color="cyan">{f === 'monthly' ? 'Hàng tháng' : f === 'quarterly' ? 'Hàng quý' : 'Hàng năm'}</Tag> },
                { title: 'Đã chạy', dataIndex: 'runCount', key: 'runCount', width: 95, render: (c: number) => `${c || 0} kỳ` },
                {
                  title: 'Thao tác',
                  key: 'actions',
                  width: 200,
                  render: (_: unknown, row: any) => (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button
                        type="primary"
                        icon={<PlayCircleOutlined />}
                        style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                        onClick={async () => {
                          try {
                            const { data } = await generalLedgerApi.runRecurringEntry(row.key, { entryDate: todayIso() });
                            message.success(`Đã ghi Sổ Cái bút toán định kỳ ${data.glRecord.voucherCode}.`);
                            await loadRecurring();
                          } catch (err: any) {
                            message.error(err?.response?.data?.message || 'Không chạy được bút toán định kỳ.');
                          }
                        }}
                      >
                        Chạy ghi sổ
                      </Button>
                      <Button
                        danger
                        icon={<DeleteOutlined />}
                        onClick={async () => {
                          await generalLedgerApi.deleteRecurringEntry(row.key);
                          setRecurringList((prev) => prev.filter((it) => it.key !== row.key));
                        }}
                      />
                    </div>
                  ),
                },
              ]}
            />
          </div>
        </div>

        <Modal title="Thêm mẫu Bút toán định kỳ tự động" open={recModal} onCancel={() => setRecModal(false)} footer={null} width={600}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Tên mẫu bút toán định kỳ</div>
              <Input value={recDraft.name} onChange={(e: any) => setRecDraft((p) => ({ ...p, name: e.target.value }))} placeholder="Trích trước chi phí thuê văn phòng hàng tháng" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>TK Nợ</div>
                <CoaAccountSelect value={recDraft.debitAccount} onChange={(val) => setRecDraft((p) => ({ ...p, debitAccount: val }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>TK Có</div>
                <CoaAccountSelect value={recDraft.creditAccount} onChange={(val) => setRecDraft((p) => ({ ...p, creditAccount: val }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền (VND)</div>
                <Input type="number" min={0} value={recDraft.amount} onChange={(e: any) => setRecDraft((p) => ({ ...p, amount: Math.max(0, Number(e.target.value) || 0) }))} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Chu kỳ</div>
                <Select
                  value={recDraft.frequency}
                  style={{ width: '100%' }}
                  onChange={(val: string) => setRecDraft((p) => ({ ...p, frequency: val }))}
                  options={[
                    { value: 'monthly', label: 'Hàng tháng' },
                    { value: 'quarterly', label: 'Hàng quý' },
                    { value: 'yearly', label: 'Hàng năm' },
                  ]}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày chạy trong tháng (1-28)</div>
                <Input type="number" min={1} max={28} value={recDraft.dayOfMonth} onChange={(e: any) => setRecDraft((p) => ({ ...p, dayOfMonth: Math.min(28, Math.max(1, Number(e.target.value) || 28)) }))} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setRecModal(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={savingRec}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={async () => {
                  if (!recDraft.name.trim() || recDraft.amount <= 0) { message.error('Nhập tên mẫu và số tiền lớn hơn 0.'); return; }
                  setSavingRec(true);
                  try {
                    await generalLedgerApi.createRecurringEntry(recDraft);
                    message.success('Đã tạo mẫu bút toán định kỳ.');
                    setRecModal(false);
                    await loadRecurring();
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không lưu được mẫu bút toán.');
                  } finally {
                    setSavingRec(false);
                  }
                }}
              >
                Lưu mẫu định kỳ
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // Asset Revaluation (412), Lease Transfer (212 -> 211), & Stocktakes
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Alert
        type="info"
        showIcon
        message="Nghiệp vụ TSCĐ chuyên sâu: Đánh giá lại (TK 412), Chuyển TSCĐ thuê tài chính (TK 212 sang 211) và Kiểm kê định kỳ"
        description="Hỗ trợ hạch toán tự động chênh lệch đánh giá lại nguyên giá/hao mòn vào TK 412, chuyển tài sản thuê tài chính hết hạn sang tài sản sở hữu và lưu biên bản kiểm kê TSCĐ/CCDC."
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 15 }}>1. Danh sách Tài sản cố định áp dụng Đánh giá lại hoặc Chuyển 212 sang 211</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loadingAssets} onClick={() => void loadAssetDepth()}>Làm mới</Button>
          <ExportMenuButton
            fileName={`TSCD_Danh_gia_va_212_${todayIso()}`}
            title="Danh sách Tài sản cố định"
            disabled={assets.length === 0}
            getMatrix={() => ({
              headers: ['Mã TS', 'Tên tài sản', 'Bộ phận', 'Nguyên giá', 'Hao mòn lũy kế', 'Giá trị còn lại', 'Trạng thái'],
              rows: assets.map((a) => {
                const c = Number(a.originalCost || a.purchasePrice || a.value || 0);
                const d = Number(a.accumulatedDepreciation || 0);
                return [a.code || '', a.name || '', a.department || '', c, d, Math.max(0, c - d), a.status || ''];
              }),
            })}
          />
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          loading={loadingAssets}
          dataSource={assets}
          pagination={{ pageSize: 8 }}
          exportFileName={`TSCD_Chuyen_sau_${todayIso()}`}
          locale={{ emptyText: 'Chưa có Tài sản cố định nào trong hệ thống.' }}
          columns={[
            { title: 'Mã TS', dataIndex: 'code', key: 'code', width: 120 },
            { title: 'Tên tài sản cố định', dataIndex: 'name', key: 'name' },
            { title: 'Nguyên giá', key: 'cost', width: 135, render: (_: unknown, r: any) => fmtVnd(r.originalCost || r.purchasePrice || r.value || 0) },
            { title: 'Hao mòn lũy kế', dataIndex: 'accumulatedDepreciation', key: 'accumulatedDepreciation', width: 135, render: (v: number) => fmtVnd(v || 0) },
            {
              title: 'Thao tác nghiệp vụ',
              key: 'actions',
              width: 280,
              render: (_: unknown, row: any) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    onClick={() => {
                      setAssetActionModal({ asset: row, actionType: 'revalue' });
                      setAssetNewCost(Number(row.originalCost || row.purchasePrice || row.value || 0));
                      setAssetNewDepr(Number(row.accumulatedDepreciation || 0));
                      setAssetReason('');
                    }}
                  >
                    Đánh giá lại (412)
                  </Button>
                  <Button
                    icon={<SwapOutlined />}
                    onClick={() => {
                      setAssetActionModal({ asset: row, actionType: 'lease_to_owned' });
                      setAssetReason('Kết thúc hợp đồng thuê tài chính, chuyển sang sở hữu TK 211');
                    }}
                  >
                    Chuyển 212 -&gt; 211
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 15 }}>2. Biên bản Kiểm kê định kỳ Tài sản cố định và CCDC (TK 242)</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <ExportMenuButton
            fileName={`Bien_ban_kiem_ke_TSCD_CCDC_${todayIso()}`}
            title="Biên bản Kiểm kê TSCĐ và CCDC"
            disabled={stocktakes.length === 0}
            getMatrix={() => ({
              headers: ['Mã biên bản', 'Loại kiểm kê', 'Ngày kiểm kê', 'Bộ phận', 'SL sổ sách', 'SL thực tế', 'Chênh lệch', 'Ban kiểm kê', 'Kết luận'],
              rows: stocktakes.map((s) => [s.code, s.scopeType === 'asset' ? 'TSCĐ' : 'CCDC 242', s.stocktakeDate, s.department, s.bookCount, s.actualCount, s.diffCount, s.committee, s.conclusion]),
            })}
          />
          <Button type="primary" icon={<PlusOutlined />} style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => setStocktakeModal(true)}>
            Lập biên bản kiểm kê
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="key"
          dataSource={stocktakes}
          pagination={{ pageSize: 8 }}
          exportFileName={`Kiem_ke_TSCD_CCDC_${todayIso()}`}
          locale={{ emptyText: 'Chưa có biên bản kiểm kê TSCĐ hoặc CCDC nào.' }}
          columns={[
            { title: 'Mã biên bản', dataIndex: 'code', key: 'code', width: 155 },
            { title: 'Phạm vi', dataIndex: 'scopeType', key: 'scopeType', width: 115, render: (t: string) => <Tag color="cyan">{t === 'asset' ? 'TSCĐ' : 'CCDC 242'}</Tag> },
            { title: 'Ngày KK', dataIndex: 'stocktakeDate', key: 'stocktakeDate', width: 105 },
            { title: 'Bộ phận', dataIndex: 'department', key: 'department', width: 165 },
            { title: 'Sổ sách / Thực tế', key: 'cnt', width: 135, render: (_: unknown, r: any) => `${r.bookCount} / ${r.actualCount}` },
            { title: 'Chênh lệch', dataIndex: 'diffCount', key: 'diffCount', width: 105, render: (d: number) => <span style={{ color: d === 0 ? '#16A34A' : '#DC2626' }}>{d}</span> },
            { title: 'Kết luận', dataIndex: 'conclusion', key: 'conclusion' },
          ]}
        />
      </div>

      <Modal
        title={assetActionModal?.actionType === 'revalue' ? `Đánh giá lại TSCĐ (TK 412) · ${assetActionModal.asset.code || ''}` : `Chuyển TSCĐ thuê tài chính (TK 212 sang 211) · ${assetActionModal?.asset.code || ''}`}
        open={Boolean(assetActionModal)}
        onCancel={() => setAssetActionModal(null)}
        footer={null}
        width={580}
      >
        {assetActionModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày hiệu lực hạch toán</div>
              <Input type="date" value={assetEffDate} onChange={(e: any) => setAssetEffDate(e.target.value)} />
            </div>
            {assetActionModal.actionType === 'revalue' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Nguyên giá mới sau đánh giá (VND)</div>
                  <Input type="number" min={0} value={assetNewCost} onChange={(e: any) => setAssetNewCost(Math.max(0, Number(e.target.value) || 0))} />
                </div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>Hao mòn lũy kế mới (VND)</div>
                  <Input type="number" min={0} value={assetNewDepr} onChange={(e: any) => setAssetNewDepr(Math.max(0, Number(e.target.value) || 0))} />
                </div>
              </div>
            )}
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Lý do và căn cứ biên bản</div>
              <Input value={assetReason} onChange={(e: any) => setAssetReason(e.target.value)} placeholder="Biên bản đánh giá lại hoặc thanh lý hợp đồng thuê tài chính" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setAssetActionModal(null)}>Hủy</Button>
              <Button
                type="primary"
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={async () => {
                  if (!assetReason.trim()) { message.error('Nhập lý do thực hiện.'); return; }
                  try {
                    const { data } = await generalLedgerApi.revalueOrTransferAsset({
                      actionType: assetActionModal.actionType,
                      assetKey: assetActionModal.asset.key,
                      effectiveDate: assetEffDate,
                      reason: assetReason.trim(),
                      newCost: assetNewCost,
                      newDepr: assetNewDepr,
                    });
                    message.success(`Đã cập nhật TSCĐ${data.glRecord ? ` và ghi Sổ Cái ${data.glRecord.voucherCode}` : ''}.`);
                    setAssetActionModal(null);
                    await loadAssetDepth();
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không thực hiện được nghiệp vụ TSCĐ.');
                  }
                }}
              >
                Xác nhận và ghi Sổ Cái
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title="Lập biên bản kiểm kê TSCĐ và CCDC" open={stocktakeModal} onCancel={() => setStocktakeModal(false)} footer={null} width={580}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Đối tượng kiểm kê</div>
              <Select
                value={stDraft.scopeType}
                style={{ width: '100%' }}
                onChange={(val: any) => setStDraft((p) => ({ ...p, scopeType: val }))}
                options={[
                  { value: 'asset', label: 'Tài sản cố định (TK 211/214)' },
                  { value: 'ccdc_242', label: 'CCDC và CPTT (TK 242)' },
                ]}
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày kiểm kê</div>
              <Input type="date" value={stDraft.stocktakeDate} onChange={(e: any) => setStDraft((p) => ({ ...p, stocktakeDate: e.target.value }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Bộ phận kiểm kê</div>
              <DepartmentSelect value={stDraft.department} onChange={(val) => setStDraft((p) => ({ ...p, department: String(val || '') }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Thành phần Ban kiểm kê</div>
              <EmployeeSelect
                multiple
                valueKey="id"
                value={stDraft.committeeIds}
                onChange={(ids) => setStDraft((p) => ({ ...p, committeeIds: Array.isArray(ids) ? ids : [] }))}
                onSelectEmployees={(emps) => setStDraft((p) => ({
                  ...p,
                  committeeIds: emps.map((e) => String(e.id || e.key || '')).filter(Boolean),
                  committee: emps.map((e) => String(e.name || e.fullName || '').trim()).filter(Boolean).join(', '),
                }))}
                placeholder="Chọn thành viên ban kiểm kê"
              />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng theo sổ sách</div>
              <Input type="number" min={0} value={stDraft.bookCount} onChange={(e: any) => setStDraft((p) => ({ ...p, bookCount: Math.max(0, Number(e.target.value) || 0) }))} />
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Số lượng thực tế kiểm đếm</div>
              <Input type="number" min={0} value={stDraft.actualCount} onChange={(e: any) => setStDraft((p) => ({ ...p, actualCount: Math.max(0, Number(e.target.value) || 0) }))} />
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Kết luận xử lý chênh lệch</div>
            <Input value={stDraft.conclusion} onChange={(e: any) => setStDraft((p) => ({ ...p, conclusion: e.target.value }))} placeholder="Khớp sổ sách hoặc đề xuất xử lý thiếu hụt" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setStocktakeModal(false)}>Hủy</Button>
            <Button
              type="primary"
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={async () => {
                try {
                  await generalLedgerApi.createAssetStocktake(stDraft);
                  message.success('Đã lưu biên bản kiểm kê TSCĐ / CCDC.');
                  setStocktakeModal(false);
                  await loadAssetDepth();
                } catch (err: any) {
                  message.error(err?.response?.data?.message || 'Không lưu được biên bản kiểm kê.');
                }
              }}
            >
              Lưu biên bản kiểm kê
            </Button>
          </div>
        </div>
      </Modal>
      <div style={{ marginTop: 18 }}>
        <Cip241Panel />
      </div>
    </div>
  );
};
