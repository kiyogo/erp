import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReloadOutlined, CheckCircleOutlined, EyeOutlined } from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Alert, Button, Card, Input, Modal, Segmented, Select, Tag, message } from '../../custom-ui';
import { generalLedgerApi } from '../../api/endpoints';

const fmtVnd = (n?: number) => `${Math.round(Number(n || 0)).toLocaleString('vi-VN')} đ`;

const STATUS_META: Record<string, { label: string; color: string }> = {
  ERROR: { label: 'Lỗi', color: 'error' },
  WARNING: { label: 'Cảnh báo', color: 'warning' },
  REVIEW: { label: 'Cần xác minh', color: 'processing' },
  INFO: { label: 'Đề xuất', color: 'blue' },
  PASS: { label: 'Đạt', color: 'success' },
  NOT_CHECKED: { label: 'Chưa kiểm tra', color: 'default' },
};

const TONE_COLOR: Record<string, string> = {
  error: '#DC2626',
  warning: '#D97706',
  success: '#16A34A',
  primary: '#009688',
};

type InnerTab = 'checks' | 'ar131' | 'wallets' | 'prepaid242' | 'bom' | 'rules';

export const AccountingCompilerPanel: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<InnerTab>('checks');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<any>(null);
  const [wallets, setWallets] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [components, setComponents] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);

  // Plain-Vietnamese service-usage dialog for prepaid/331 items (with dry-run preview)
  const [reclassOpen, setReclassOpen] = useState(false);
  const [reclassAmount, setReclassAmount] = useState('');
  const [reclassDate, setReclassDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reclassSupplier, setReclassSupplier] = useState('');
  const [reclassNote, setReclassNote] = useState('');
  const [usageChoice, setUsageChoice] = useState<'not_used_yet' | 'used_now' | 'multi_month'>('not_used_yet');
  const [reclassPreview, setReclassPreview] = useState<any>(null);
  const [reclassBusy, setReclassBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cRes, wRes, sRes, bRes, rRes] = await Promise.allSettled([
        generalLedgerApi.getAccountingCompiler(),
        generalLedgerApi.listSupplierWallets(),
        generalLedgerApi.listPrepaidSchedules(),
        generalLedgerApi.listAssetComponents(),
        generalLedgerApi.listTaxRuleVersions(),
      ]);
      if (cRes.status === 'fulfilled') setReport(cRes.value.data);
      else message.error('Không tải được báo cáo kiểm tra tự động.');
      if (wRes.status === 'fulfilled') setWallets(wRes.value.data.wallets || []);
      if (sRes.status === 'fulfilled') setSchedules(sRes.value.data.items || []);
      if (bRes.status === 'fulfilled') setComponents(bRes.value.data.items || []);
      if (rRes.status === 'fulfilled') setRules(rRes.value.data.items || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handlePreviewReclass = async () => {
    const amt = Math.round(Number(reclassAmount.replace(/[^0-9]/g, '')));
    if (!(amt > 0)) {
      message.warning('Vui lòng nhập số tiền hợp lệ.');
      return;
    }
    setReclassBusy(true);
    try {
      const { data } = await generalLedgerApi.reclassify331({
        amount: amt,
        usageChoice,
        entryDate: reclassDate,
        supplierName: reclassSupplier,
        description: reclassNote || 'Xác nhận sử dụng dịch vụ trả trước',
        dryRun: true,
      });
      setReclassPreview(data.preview);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xem trước được thay đổi.');
    } finally {
      setReclassBusy(false);
    }
  };

  const handleApplyReclass = async () => {
    const amt = Math.round(Number(reclassAmount.replace(/[^0-9]/g, '')));
    if (!(amt > 0) || !reclassPreview?.postsGl) return;
    setReclassBusy(true);
    try {
      await generalLedgerApi.reclassify331({
        amount: amt,
        usageChoice,
        entryDate: reclassDate,
        supplierName: reclassSupplier,
        description: reclassNote || 'Xác nhận sử dụng dịch vụ trả trước',
        dryRun: false,
      });
      message.success('Đã ghi nhận kết chuyển theo lựa chọn của bạn.');
      setReclassOpen(false);
      setReclassPreview(null);
      await loadAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được điều chỉnh.');
    } finally {
      setReclassBusy(false);
    }
  };

  const counts = report?.counts || { ERROR: 0, WARNING: 0, REVIEW: 0, INFO: 0, PASS: 0, NOT_CHECKED: 0 };
  const proj = report?.taxProjection;
  const trace131 = report?.receivable131Trace;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Tag color={counts.ERROR > 0 ? 'error' : 'success'}>Lỗi: {counts.ERROR}</Tag>
          <Tag color={counts.WARNING > 0 ? 'warning' : 'default'}>Cảnh báo: {counts.WARNING}</Tag>
          <Tag color={counts.REVIEW > 0 ? 'processing' : 'default'}>Cần xác minh: {counts.REVIEW}</Tag>
          <Tag color="blue">Đề xuất: {counts.INFO}</Tag>
          <Tag color="success">Đạt: {counts.PASS}</Tag>
          <Tag color="default">Chưa kiểm tra: {counts.NOT_CHECKED}</Tag>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button icon={<CheckCircleOutlined />} onClick={() => { setReclassPreview(null); setReclassOpen(true); }}>
            Xác nhận dịch vụ trả trước
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => void loadAll()} loading={loading}>
            Kiểm tra lại
          </Button>
        </div>
      </div>

      {report && (
        <Alert
          type={report.preCloseReady ? (report.fullyVerified ? 'success' : 'warning') : 'error'}
          showIcon
          message={
            report.preCloseReady
              ? (report.fullyVerified
                ? 'Sổ sách đã kiểm tra đầy đủ và sẵn sàng khóa sổ.'
                : 'Không còn lỗi chặn khóa sổ, nhưng vẫn còn mục Cần xác minh hoặc Chưa kiểm tra. Không được xem là đã chính xác hoàn toàn.')
              : `Đang chặn khóa sổ do còn ${counts.ERROR} lỗi nghiêm trọng cần xử lý trước.`
          }
        />
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        {(report?.cards || []).map((c: any) => (
          <Card key={c.key} style={{ borderColor: '#E2E8F0' }}>
            <div style={{ fontSize: 13, color: '#64748B', marginBottom: 4 }}>{c.label}</div>
            <div style={{ fontSize: 18, color: TONE_COLOR[c.tone] || '#0F172A' }}>
              {c.amount > 0 ? fmtVnd(c.amount) : `${c.count} mục`}
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
              {c.note || (c.amount > 0 ? `${c.count} mục liên quan` : 'Cập nhật trực tiếp từ sổ sách')}
            </div>
          </Card>
        ))}
      </div>

      <Segmented
        value={tab}
        onChange={(v) => setTab(v as InnerTab)}
        options={[
          { label: 'Tổng quan lỗi', value: 'checks' },
          { label: 'Truy xuất công nợ 131', value: 'ar131' },
          { label: 'Ví nhà cung cấp', value: 'wallets' },
          { label: 'Lịch phân bổ trả trước', value: 'prepaid242' },
          { label: 'Cụm máy chủ', value: 'bom' },
          { label: 'Quy định thuế', value: 'rules' },
        ]}
      />

      {tab === 'checks' && (
        <KTable
          rowKey="code"
          loading={loading}
          dataSource={report?.checks || []}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: 'Mã', dataIndex: 'code', width: 135 },
            {
              title: 'Mức độ',
              dataIndex: 'status',
              width: 125,
              render: (v: string) => {
                const m = STATUS_META[v] || { label: v, color: 'default' };
                return <Tag color={m.color}>{m.label}</Tag>;
              },
            },
            {
              title: 'Nội dung và hướng xử lý',
              dataIndex: 'title',
              render: (t: string, row: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ color: '#0F172A' }}>{t}</div>
                  {row.cause && <div style={{ fontSize: 12, color: '#475569' }}>Nguyên nhân: {row.cause}</div>}
                  {row.legalBasis && <div style={{ fontSize: 12, color: '#009688' }}>Căn cứ: {row.legalBasis}</div>}
                </div>
              ),
            },
            {
              title: 'Số tiền',
              dataIndex: 'affectedAmount',
              width: 135,
              align: 'right' as const,
              render: (v: number) => (v ? fmtVnd(v) : '-'),
            },
            {
              title: 'Thao tác',
              key: 'action',
              width: 160,
              render: (_: unknown, row: any) => (
                row.status === 'PASS'
                  ? <span style={{ color: '#16A34A' }}>Ổn định</span>
                  : (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => {
                        if (row.code === 'PURCHASE-331-004') {
                          setReclassAmount(String(row.affectedAmount || ''));
                          setReclassPreview(null);
                          setReclassOpen(true);
                        } else if (row.actionRoute) {
                          navigate(row.actionRoute);
                        }
                      }}
                    >
                      {row.actionLabel || 'Mở xử lý'}
                    </Button>
                  )
              ),
            },
          ]}
        />
      )}

      {tab === 'ar131' && trace131 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Alert
            type={trace131.unexplainedTotal === 0 ? 'info' : 'error'}
            showIcon
            message={`Tổng số dư 131: ${fmtVnd(trace131.total131)} | Phí gạch thẻ: ${fmtVnd(trace131.cardDiscountFeeTotal)} (${trace131.cardDiscountCount} GD) | Hóa đơn nháp chờ phát hành: ${fmtVnd(trace131.draftOffsetTotal)} | Làm tròn VAT: ${fmtVnd(trace131.roundingDiffTotal)} | Chưa xác định: ${fmtVnd(trace131.unexplainedTotal)}`}
          />
          <KTable
            rowKey="bucket"
            dataSource={trace131.cardDiscountItems || []}
            pagination={{ pageSize: 15 }}
            columns={[
              { title: 'Ngày', dataIndex: 'date', width: 110 },
              { title: 'Chứng từ', dataIndex: 'voucher', width: 190 },
              { title: 'Chênh lệch phí gạch thẻ', dataIndex: 'amount', width: 160, align: 'right' as const, render: (v: number) => fmtVnd(v) },
              { title: 'Diễn giải', dataIndex: 'note' },
            ]}
          />
        </div>
      )}

      {tab === 'wallets' && (
        <KTable
          rowKey="walletKey"
          dataSource={wallets}
          locale={{ emptyText: 'Chưa phát sinh sổ ví nhà cung cấp. Các khoản nạp quỹ mới sẽ hiển thị tại đây.' }}
          columns={[
            { title: 'Nhà cung cấp', dataIndex: 'supplierName' },
            { title: 'MST', dataIndex: 'supplierTaxCode', width: 130 },
            { title: 'Đầu kỳ', dataIndex: 'opening', align: 'right' as const, render: fmtVnd },
            { title: 'Tiền nạp', dataIndex: 'topup', align: 'right' as const, render: fmtVnd },
            { title: 'Tiền hoàn', dataIndex: 'refund', align: 'right' as const, render: fmtVnd },
            { title: 'Đã sử dụng', dataIndex: 'usage', align: 'right' as const, render: fmtVnd },
            { title: 'Đã rút', dataIndex: 'withdrawal', align: 'right' as const, render: fmtVnd },
            { title: 'Cuối kỳ', dataIndex: 'closing', align: 'right' as const, render: fmtVnd },
          ]}
        />
      )}

      {tab === 'prepaid242' && (
        <KTable
          rowKey="id"
          dataSource={schedules}
          locale={{ emptyText: 'Chưa có lịch phân bổ tự động. Chỉ tạo lịch sau khi đã xác minh ngày bắt đầu sử dụng và thời hạn dịch vụ thực tế.' }}
          columns={[
            { title: 'Mã chi phí', dataIndex: 'prepaid_key', width: 180 },
            { title: 'Kỳ', dataIndex: 'period', width: 100 },
            { title: 'Từ ngày', dataIndex: 'from_date', width: 110 },
            { title: 'Đến ngày', dataIndex: 'to_date', width: 110 },
            { title: 'Số ngày', dataIndex: 'days_in_slice', width: 90, align: 'right' as const },
            { title: 'Cách tính', dataIndex: 'mode', width: 100, render: (m: string) => (m === 'daily' ? 'Theo ngày' : 'Theo tháng') },
            { title: 'Số tiền', dataIndex: 'amount', width: 130, align: 'right' as const, render: fmtVnd },
            { title: 'Trạng thái', dataIndex: 'status', width: 110, render: (s: string) => (s === 'posted' ? <Tag color="success">Đã phân bổ</Tag> : <Tag color="processing">Chờ phân bổ</Tag>) },
          ]}
        />
      )}

      {tab === 'bom' && (
        <KTable
          rowKey="id"
          dataSource={components}
          locale={{ emptyText: 'Chưa gắn linh kiện con vào máy chủ. Hỗ trợ gom CPU, RAM, Mainboard, SSD, PSU thành Server Node mà không cộng trùng giá trị.' }}
          columns={[
            { title: 'Mã linh kiện', dataIndex: 'component_code', width: 130 },
            { title: 'Tên linh kiện', dataIndex: 'name' },
            { title: 'Máy chủ / Node', dataIndex: 'node_name', width: 140 },
            { title: 'Serial', dataIndex: 'serial_number', width: 130 },
            { title: 'Nhà cung cấp', dataIndex: 'supplier_name', width: 170 },
            { title: 'Nguyên giá', dataIndex: 'original_cost', width: 130, align: 'right' as const, render: fmtVnd },
            { title: 'Tình trạng', dataIndex: 'status', width: 130 },
          ]}
        />
      )}

      {tab === 'rules' && (
        <KTable
          rowKey={(r: any) => `${r.rule_code || r.ruleCode}-${r.version}`}
          dataSource={rules}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: 'Mã quy tắc', dataIndex: 'rule_code', width: 180, render: (v: string, r: any) => v || r.ruleCode },
            { title: 'Nội dung', dataIndex: 'title' },
            { title: 'Văn bản pháp lý', dataIndex: 'legal_document', render: (v: string, r: any) => v || r.legalDocument },
            { title: 'Hiệu lực từ', dataIndex: 'effective_from', width: 110, render: (v: string, r: any) => v || r.effectiveFrom },
            { title: 'Đến ngày', dataIndex: 'effective_to', width: 110, render: (v: string, r: any) => (v || r.effectiveTo || 'Hiện hành') },
          ]}
        />
      )}

      {proj && (
        <Alert
          type="info"
          showIcon
          message={`Dự kiến kỳ này: Lợi nhuận kế toán trước phân bổ ${fmtVnd(proj.accountingProfitBeforeAlloc)} | GTGT đầu ra ${fmtVnd(proj.vatOutput)} - đầu vào ${fmtVnd(proj.vatInputDeductible)} = phải nộp ${fmtVnd(proj.vatPayable)} | Hạn Q4/2026: ${String(proj.nextFilingDeadline || '').split('-').reverse().join('/')}`}
          description={`TNDN dự kiến theo kịch bản: 0 đ (nếu miễn 3 năm DNNVV), ${fmtVnd(proj.citEstimateIfSmall15)} (15% nếu doanh thu dưới 3 tỷ), ${fmtVnd(proj.citEstimateIfStandard20)} (20% tạm tính). ${proj.citNote}`}
        />
      )}

      <Modal
        open={reclassOpen}
        title="Xác nhận sử dụng dịch vụ trả trước"
        onCancel={() => setReclassOpen(false)}
        footer={null}
        width={620}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 13, color: '#475569' }}>Bạn đã sử dụng dịch vụ này chưa?</label>
            <Select
              value={usageChoice}
              onChange={(v) => { setUsageChoice(v); setReclassPreview(null); }}
              options={[
                { value: 'not_used_yet', label: 'Chưa sử dụng (giữ khoản trả trước)' },
                { value: 'used_now', label: 'Đã sử dụng (tính chi phí kỳ này)' },
                { value: 'multi_month', label: 'Sử dụng nhiều tháng (tự phân bổ)' },
              ]}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#475569' }}>Số tiền</label>
              <Input value={reclassAmount} onChange={(e) => setReclassAmount(e.target.value)} placeholder="450000" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 13, color: '#475569' }}>Ngày hạch toán</label>
              <Input value={reclassDate} onChange={(e) => setReclassDate(e.target.value)} placeholder="2026-12-30" />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 13, color: '#475569' }}>Nhà cung cấp</label>
            <Input value={reclassSupplier} onChange={(e) => setReclassSupplier(e.target.value)} placeholder="Tên nhà cung cấp" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label style={{ fontSize: 13, color: '#475569' }}>Ghi chú dịch vụ</label>
            <Input value={reclassNote} onChange={(e) => setReclassNote(e.target.value)} placeholder="Mô tả ngắn gọn nội dung sử dụng" />
          </div>

          {reclassPreview && (
            <Alert
              type={reclassPreview.postsGl ? 'info' : 'success'}
              showIcon
              message={`Xem trước: ${reclassPreview.label}`}
              description={
                reclassPreview.postsGl
                  ? `Bút toán tự động: ${(reclassPreview.lines || []).map((l: any) => `${l.debit > 0 ? 'Nợ' : 'Có'} ${l.account}: ${fmtVnd(l.debit || l.credit)}`).join(' | ')}`
                  : 'Không phát sinh bút toán chi phí mới; giữ nguyên khoản trả trước chờ hóa đơn hoặc ngày sử dụng.'
              }
            />
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReclassOpen(false)}>Hủy</Button>
            <Button onClick={() => void handlePreviewReclass()} loading={reclassBusy}>Xem trước thay đổi</Button>
            {reclassPreview?.postsGl && (
              <Button type="primary" style={{ backgroundColor: '#009688', borderColor: '#009688' }} onClick={() => void handleApplyReclass()} loading={reclassBusy}>
                Áp dụng
              </Button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
