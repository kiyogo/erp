import { CoaAccountSelect } from './FinanceMasterSelects';
import React, { useCallback, useEffect, useState } from 'react';
import { BankOutlined, PlusOutlined, ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { generalLedgerApi } from '../../api/endpoints';

const fmtVnd = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const TaxRiskyAndTreasuryPanel: React.FC<{ mode: 'treasury' | 'riskyScan' }> = ({ mode }) => {
  const [subItems, setSubItems] = useState<Array<{ subItem: string; chapter: string; label: string; account: string }>>([]);
  const [treasuryItems, setTreasuryItems] = useState<any[]>([]);
  const [loadingTreasury, setLoadingTreasury] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({
    paymentDate: todayIso(),
    subItem: '1701',
    chapter: '754',
    taxAccount: '33311',
    creditAccount: '1121',
    amount: 0,
    treasuryName: 'Kho bạc Nhà nước khu vực',
    taxAuthority: '',
    taxPeriod: todayIso().slice(0, 7),
    bankRef: '',
    note: '',
  });

  const [exposure, setExposure] = useState<{ riskyCount: number; matchedCount: number; totalExposureVnd: number; totalVatAtRiskVnd: number; matches: any[] } | null>(null);
  const [loadingExposure, setLoadingExposure] = useState(false);

  const loadTreasury = useCallback(async () => {
    setLoadingTreasury(true);
    try {
      const { data } = await generalLedgerApi.listTreasuryPayments();
      setSubItems(Array.isArray(data?.subItemsCatalog) ? data.subItemsCatalog : []);
      setTreasuryItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách Giấy nộp tiền NSNN C1-02/NS.');
    } finally {
      setLoadingTreasury(false);
    }
  }, []);

  const loadExposure = useCallback(async () => {
    setLoadingExposure(true);
    try {
      const { data } = await generalLedgerApi.getRiskySupplierExposure();
      setExposure(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không quét được đối chiếu rủi ro nhà cung cấp.');
    } finally {
      setLoadingExposure(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'treasury') void loadTreasury();
    else void loadExposure();
  }, [mode, loadTreasury, loadExposure]);

  if (mode === 'treasury') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BankOutlined style={{ color: '#009688' }} />
            <span>Giấy nộp tiền vào Ngân sách Nhà nước (Mẫu C1-02/NS)</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<ReloadOutlined />} loading={loadingTreasury} onClick={() => void loadTreasury()}>
              Làm mới
            </Button>
            <ExportMenuButton
              label="Xuất GNT C1-02/NS"
              fileName={`Giay_nop_tien_NSNN_C1_02_${todayIso()}`}
              title="Danh sách Giấy nộp tiền vào Ngân sách Nhà nước (C1-02/NS)"
              disabled={treasuryItems.length === 0}
              getMatrix={() => ({
                headers: ['Số CT', 'Ngày nộp', 'Chương', 'Tiểu mục', 'Sắc thuế / Nội dung', 'Kỳ thuế', 'TK Nợ', 'TK Có', 'Số tiền (VND)', 'Kho bạc / Ngân hàng', 'Mã GD'],
                rows: treasuryItems.map((i) => [
                  i.voucherCode, i.paymentDate, i.chapter, i.subItem, i.subItemLabel, i.taxPeriod, i.taxAccount, i.creditAccount, i.amount, i.treasuryName, i.bankRef || '',
                ]),
              })}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              onClick={() => setCreateOpen(true)}
            >
              Lập Giấy nộp tiền C1-02/NS
            </Button>
          </div>
        </div>

        <div className="transparent-table-card">
          <KTable
            rowKey="key"
            loading={loadingTreasury}
            dataSource={treasuryItems}
            pagination={{ pageSize: 8 }}
            exportFileName={`GNT_C102_NS_${todayIso()}`}
            locale={{ emptyText: 'Chưa có Giấy nộp tiền NSNN (Mẫu C1-02/NS) nào được lập.' }}
            columns={[
              { title: 'Số CT', dataIndex: 'voucherCode', key: 'voucherCode', width: 150 },
              { title: 'Ngày nộp', dataIndex: 'paymentDate', key: 'paymentDate', width: 105 },
              { title: 'Chương / Tiểu mục', key: 'nsnn', width: 150, render: (_: unknown, r: any) => <Tag color="cyan">{`C.${r.chapter} - TM.${r.subItem}`}</Tag> },
              { title: 'Nội dung sắc thuế', dataIndex: 'subItemLabel', key: 'subItemLabel' },
              { title: 'Kỳ thuế', dataIndex: 'taxPeriod', key: 'taxPeriod', width: 95 },
              { title: 'Định khoản', key: 'gl', width: 130, render: (_: unknown, r: any) => `Nợ ${r.taxAccount} / Có ${r.creditAccount}` },
              { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 135, render: (v: number) => fmtVnd(v) },
              { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 125, render: (s: string) => <Tag color="success">{s}</Tag> },
            ]}
          />
        </div>

        <Modal title="Lập Giấy nộp tiền vào NSNN (Mẫu C1-02/NS)" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} width={680}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Mã tiểu mục nộp ngân sách nhà nước</div>
                <Select
                  value={draft.subItem}
                  style={{ width: '100%' }}
                  onChange={(val: string) => {
                    const hit = subItems.find((s) => s.subItem === val);
                    setDraft((p) => ({
                      ...p,
                      subItem: val,
                      chapter: hit?.chapter || p.chapter,
                      taxAccount: hit?.account || p.taxAccount,
                    }));
                  }}
                  options={subItems.map((s) => ({
                    value: s.subItem,
                    label: `${s.subItem} - ${s.label} (TK ${s.account})`,
                  }))}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Ngày nộp tiền</div>
                <Input type="date" value={draft.paymentDate} onChange={(e: any) => setDraft((p) => ({ ...p, paymentDate: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Mã chương</div>
                <Select
                  showSearch
                  value={draft.chapter}
                  style={{ width: '100%' }}
                  placeholder="Chọn mã chương"
                  onChange={(val: string) => setDraft((p) => ({ ...p, chapter: val }))}
                  options={[
                    { value: '754', label: '754 - Kinh tế ngoài QD (Chi cục Thuế)' },
                    { value: '554', label: '554 - Kinh tế ngoài QD (Cục Thuế)' },
                    { value: '755', label: '755 - Hộ kinh doanh, cá nhân' },
                    { value: '555', label: '555 - Hợp tác xã' },
                    { value: '154', label: '154 - Doanh nghiệp FDI' },
                    { value: '155', label: '155 - Doanh nghiệp nhà nước TW' },
                    { value: '014', label: '014 - Cơ quan hành chính sự nghiệp' },
                  ]}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>TK Nợ thuế</div>
                <CoaAccountSelect value={draft.taxAccount} onChange={(taxAccount) => setDraft((p) => ({ ...p, taxAccount }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>TK Có nguồn tiền</div>
                <Select
                  value={draft.creditAccount}
                  style={{ width: '100%' }}
                  onChange={(val: string) => setDraft((p) => ({ ...p, creditAccount: val }))}
                  options={[
                    { value: '1121', label: '1121 - Tiền gửi NH' },
                    { value: '1111', label: '1111 - Tiền mặt' },
                  ]}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Kỳ tính thuế</div>
                <Input type="month" value={draft.taxPeriod} onChange={(e: any) => setDraft((p) => ({ ...p, taxPeriod: e.target.value }))} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số tiền nộp NSNN (VND)</div>
                <Input type="number" min={0} value={draft.amount} onChange={(e: any) => setDraft((p) => ({ ...p, amount: Math.max(0, Number(e.target.value) || 0) }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Số tham chiếu ngân hàng / eTax</div>
                <Input value={draft.bankRef} placeholder="Mã giao dịch chuyển tiền thuế" onChange={(e: any) => setDraft((p) => ({ ...p, bankRef: e.target.value }))} />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Kho bạc Nhà nước tiếp nhận</div>
                <Select
                  showSearch
                  value={draft.treasuryName}
                  style={{ width: '100%' }}
                  placeholder="Chọn Kho bạc Nhà nước"
                  onChange={(val: string) => setDraft((p) => ({ ...p, treasuryName: val }))}
                  options={[
                    { value: 'Kho bạc Nhà nước khu vực', label: 'Kho bạc Nhà nước khu vực' },
                    { value: 'Kho bạc Nhà nước Khu vực I (Hà Nội)', label: 'Kho bạc Nhà nước Khu vực I (Hà Nội)' },
                    { value: 'Kho bạc Nhà nước Khu vực II (TP. Hồ Chí Minh)', label: 'Kho bạc Nhà nước Khu vực II (TP. Hồ Chí Minh)' },
                    { value: 'Kho bạc Nhà nước Khu vực III (Hải Phòng - Quảng Ninh)', label: 'Kho bạc Nhà nước Khu vực III (Hải Phòng - Quảng Ninh)' },
                    { value: 'Kho bạc Nhà nước Khu vực XII (Đà Nẵng - Quảng Nam)', label: 'Kho bạc Nhà nước Khu vực XII (Đà Nẵng - Quảng Nam)' },
                    { value: 'Kho bạc Nhà nước Khu vực XV (Bình Dương - Đồng Nai)', label: 'Kho bạc Nhà nước Khu vực XV (Bình Dương - Đồng Nai)' },
                    { value: 'Kho bạc Nhà nước Khu vực XIX (Cần Thơ)', label: 'Kho bạc Nhà nước Khu vực XIX (Cần Thơ)' },
                  ]}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Cơ quan thuế quản lý thu</div>
                <Select
                  showSearch
                  allowClear
                  value={draft.taxAuthority || undefined}
                  style={{ width: '100%' }}
                  placeholder="Chọn Chi cục Thuế / Cục Thuế quản lý"
                  onChange={(val: string) => setDraft((p) => ({ ...p, taxAuthority: val || '' }))}
                  options={[
                    { value: 'Chi cục Thuế Khu vực I (Hà Nội)', label: 'Chi cục Thuế Khu vực I (Hà Nội)' },
                    { value: 'Chi cục Thuế Khu vực II (TP. Hồ Chí Minh)', label: 'Chi cục Thuế Khu vực II (TP. Hồ Chí Minh)' },
                    { value: 'Chi cục Thuế Khu vực III (Hải Phòng - Quảng Ninh)', label: 'Chi cục Thuế Khu vực III (Hải Phòng - Quảng Ninh)' },
                    { value: 'Chi cục Thuế Khu vực XII (Đà Nẵng - Huế - Quảng Nam)', label: 'Chi cục Thuế Khu vực XII (Đà Nẵng - Huế - Quảng Nam)' },
                    { value: 'Chi cục Thuế Khu vực XV (Đồng Nai - Bình Dương)', label: 'Chi cục Thuế Khu vực XV (Đồng Nai - Bình Dương)' },
                    { value: 'Chi cục Thuế Doanh nghiệp lớn', label: 'Chi cục Thuế Doanh nghiệp lớn' },
                  ]}
                />
              </div>
            </div>
            <div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>Ghi chú nội dung khoản nộp</div>
              <Input value={draft.note} placeholder="Nộp thuế theo tờ khai quý hoặc tháng" onChange={(e: any) => setDraft((p) => ({ ...p, note: e.target.value }))} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setCreateOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                loading={saving}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={async () => {
                  if (draft.amount <= 0) {
                    message.error('Nhập số tiền nộp ngân sách lớn hơn 0.');
                    return;
                  }
                  setSaving(true);
                  try {
                    const { data } = await generalLedgerApi.createTreasuryPayment(draft);
                    message.success(`Đã lập Giấy nộp tiền C1-02/NS ${data.item.voucherCode} và ghi Sổ Cái.`);
                    setCreateOpen(false);
                    setDraft((p) => ({ ...p, amount: 0, bankRef: '', note: '' }));
                    await loadTreasury();
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không lưu được Giấy nộp tiền NSNN.');
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Lưu và ghi Sổ Cái
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
          <SafetyCertificateOutlined style={{ color: '#D97706' }} />
          <span>Quét đối chiếu tự động NCC rủi ro với Chứng từ mua hàng và HĐĐT đầu vào</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<ReloadOutlined />} loading={loadingExposure} onClick={() => void loadExposure()}>
            Quét lại toàn bộ chứng từ
          </Button>
          <ExportMenuButton
            label="Xuất cảnh báo rủi ro"
            fileName={`Quet_rui_ro_NCC_${todayIso()}`}
            title="Báo cáo đối chiếu chứng từ phát sinh với Nhà cung cấp rủi ro thuế"
            disabled={!exposure || exposure.matches.length === 0}
            getMatrix={() => ({
              headers: ['Nguồn chứng từ', 'Số chứng từ/HĐ', 'Ngày', 'Nhà cung cấp', 'MST', 'Tổng tiền (VND)', 'Thuế GTGT rủi ro', 'Mức độ', 'Dấu hiệu rủi ro'],
              rows: (exposure?.matches || []).map((m) => [m.source, m.refCode, m.date, m.supplierName, m.taxCode, m.amount, m.vatAmount, m.riskLevel, m.riskReason]),
            })}
          />
        </div>
      </div>

      {exposure && (
        <Alert
          type={exposure.matchedCount > 0 ? 'error' : 'success'}
          showIcon
          message={
            exposure.matchedCount > 0
              ? `Phát hiện ${exposure.matchedCount} chứng từ hoặc hóa đơn đầu vào liên quan tới NCC thuộc danh sách theo dõi rủi ro`
              : `Chưa phát hiện chứng từ mua hàng hoặc HĐĐT đầu vào nào trùng MST/tên với ${exposure.riskyCount} hồ sơ NCC đang theo dõi`
          }
          description={`Tổng giá trị giao dịch liên quan: ${fmtVnd(exposure.totalExposureVnd)} - Thuế GTGT cần rà soát điều kiện khấu trừ: ${fmtVnd(exposure.totalVatAtRiskVnd)}.`}
        />
      )}

      {exposure && exposure.matches.length > 0 && (
        <div className="transparent-table-card">
          <KTable
            rowKey={(r: any, idx?: number) => `${r.source}-${r.refCode}-${idx ?? 0}`}
            dataSource={exposure.matches}
            pagination={{ pageSize: 8 }}
            exportFileName={`Chung_tu_NCC_rui_ro_${todayIso()}`}
            columns={[
              { title: 'Nguồn', dataIndex: 'source', key: 'source', width: 165 },
              { title: 'Số CT / HĐ', dataIndex: 'refCode', key: 'refCode', width: 150 },
              { title: 'Ngày', dataIndex: 'date', key: 'date', width: 105 },
              { title: 'Nhà cung cấp', dataIndex: 'supplierName', key: 'supplierName' },
              { title: 'MST', dataIndex: 'taxCode', key: 'taxCode', width: 120 },
              { title: 'Tổng tiền', dataIndex: 'amount', key: 'amount', width: 130, render: (v: number) => fmtVnd(v) },
              { title: 'Thuế GTGT', dataIndex: 'vatAmount', key: 'vatAmount', width: 120, render: (v: number) => <span style={{ color: '#DC2626' }}>{fmtVnd(v)}</span> },
              { title: 'Mức độ', dataIndex: 'riskLevel', key: 'riskLevel', width: 105, render: (lv: string) => <Tag color="error">{lv}</Tag> },
            ]}
          />
        </div>
      )}
    </div>
  );
};
